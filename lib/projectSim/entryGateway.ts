import { generateUuid } from './spelEngine';
import { computeCanonicalPayloadHash, type ProjectStateStore } from './stateStore';
import type { VirtualMockServer } from './mockServer';
import type { ProjectServiceRegistry } from './platformBeans';
import type { ProjectSagaRuntime } from './sagaRuntime';
import type {
  EntryExecutionOrigin,
  EntryExecutionResponse,
  EntryExecutionScenarioMeta,
  LoadedFeatureMeta,
  LoadedOpenApiOperation,
  ValidationErrorItem,
} from './types';

const RESERVED_INTERNAL_KEYS = [
  '_preflight_validated',
  '_business_key_',
  '_seata_internal_',
];

export function extractAndStripFinalHttpCode(
  raw: unknown,
  defaultSuccessCode = 200
): {
  httpCode: number;
  hasExplicitCode: boolean;
  cleaned: unknown;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { httpCode: defaultSuccessCode, hasExplicitCode: false, cleaned: raw };
  }
  const obj = structuredClone(raw) as Record<string, unknown>;
  const rawCode = obj._finalHttpCode;
  delete obj._finalHttpCode;
  for (const rk of RESERVED_INTERNAL_KEYS) {
    delete obj[rk];
  }
  const num = Number(rawCode);
  const hasExplicitCode = Number.isInteger(num) && num >= 200 && num <= 599;
  const httpCode = hasExplicitCode ? num : defaultSuccessCode;
  return { httpCode, hasExplicitCode, cleaned: obj };
}

function getPrimaryOpenApiSuccessCode(op: LoadedOpenApiOperation): number {
  const responses = (op.operation as Record<string, any>)?.responses;
  if (responses && typeof responses === 'object') {
    for (const codeStr of Object.keys(responses)) {
      if (/^2\d\d$/.test(codeStr)) {
        return Number(codeStr);
      }
    }
  }
  return 200;
}

export function resolveOperationPath(
  pathTemplate: string,
  pathParams: Record<string, string>,
  queryParams?: Record<string, string>
): string {
  let resolved = pathTemplate.replace(/\{([^}]+)\}/g, (_m, name: string) => {
    const val = pathParams[name] ?? 'default';
    return encodeURIComponent(val);
  });
  if (queryParams && Object.keys(queryParams).length > 0) {
    const qs = new URLSearchParams(queryParams).toString();
    if (qs) resolved = `${resolved}?${qs}`;
  }
  return resolved;
}

export interface EntryGatewayRequest {
  op: LoadedOpenApiOperation;
  pathParams?: Record<string, string>;
  queryParams?: Record<string, string>;
  headers?: Record<string, string>;
  body?: unknown;
  rawBodyText?: string;
  crashAtNode?: string;
  origin?: EntryExecutionOrigin;
  scenarioMeta?: EntryExecutionScenarioMeta;
}

export interface EntryGatewayDeps {
  feature: LoadedFeatureMeta;
  rootMachineName?: string | null;
  mockServer: VirtualMockServer;
  stateStore: ProjectStateStore;
  services: ProjectServiceRegistry;
  sagaRuntime: ProjectSagaRuntime;
}

/**
 * Full Virtual Internal Entry API Gateway aligned with `seata-mock/src/internalEntryHandler.ts`:
 * - Supports Execute (`x-workflow-id`) and Query (`x-query-mode: by-business-key`) operations
 * - Enforces Content-Type, JSON parse, Pre-Flight OpenAPI + custom BusinessRuleValidator (400 does not burn lock)
 * - Enforces BusinessKey modes: `unique`, `idempotent-replay`, `append-uuid`, `none`
 * - Strips `_finalHttpCode` into HTTP Status + `X-Final-Http-Code` + `X-Correlation-Id`
 */
export async function executeEntryApiRequest(
  req: EntryGatewayRequest,
  deps: EntryGatewayDeps
): Promise<EntryExecutionResponse> {
  const { op } = req;
  const { feature, mockServer, stateStore, services, sagaRuntime } = deps;
  const started = performance.now();
  const executionId = `exec_${generateUuid().slice(0, 8)}`;
  const timestamp = new Date().toISOString();

  const lowerHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers ?? {})) {
    lowerHeaders[k.toLowerCase()] = String(v);
  }
  const pathParams: Record<string, string> = { ...(req.pathParams ?? {}) };
  const queryParams: Record<string, string> = { ...(req.queryParams ?? {}) };
  const resolvedPath = resolveOperationPath(op.path, pathParams, queryParams);

  const correlationId =
    lowerHeaders['x-correlation-id']?.trim() ||
    `corr-${Date.now().toString(36)}-${generateUuid().slice(0, 6)}`;
  const workflowId = op.workflowId || deps.rootMachineName || feature.id;

  const buildResponse = (params: {
    httpStatus: number;
    responseBody: unknown;
    responseHeaders?: Record<string, string>;
    businessKey?: string;
    instanceId?: string;
    idempotentReplay?: boolean;
    simulationResult?: EntryExecutionResponse['simulationResult'];
    validationErrors?: ValidationErrorItem[];
  }): EntryExecutionResponse => {
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const responseHeaders: Record<string, string> = {
      'X-Correlation-Id': correlationId,
      'X-Final-Http-Code': String(params.httpStatus),
      ...(params.responseHeaders ?? {}),
    };
    const externalTraffic = mockServer.getLogsByExecutionId(executionId);

    const trafficOrigin: 'entry-api' | 'scenario-runner' =
      req.origin === 'scenario-runner' ? 'scenario-runner' : 'entry-api';

    mockServer.recordTraffic({
      method: op.method,
      path: resolvedPath,
      opId: op.opId,
      origin: trafficOrigin,
      requestHeaders: req.headers,
      requestBody: req.body,
      pathParams,
      queryParams,
      responseStatus: params.httpStatus,
      responseBody: params.responseBody,
      responseHeaders,
      matchedRuleIndex: null,
      latencyMs,
      validationWarnings: params.validationErrors,
      correlationId,
      executionId,
    });

    return {
      executionId,
      timestamp,
      origin: req.origin ?? 'entry-api',
      ...(req.crashAtNode ? { crashAtNode: req.crashAtNode } : {}),
      ...(req.scenarioMeta ? { scenarioMeta: req.scenarioMeta } : {}),
      operation: {
        opId: op.opId,
        method: op.method,
        path: op.path,
        resolvedPath,
        workflowId,
        queryMode: op.queryMode,
      },
      request: {
        pathParams,
        queryParams,
        headers: req.headers ?? {},
        body: req.body,
      },
      httpStatus: params.httpStatus,
      responseHeaders,
      responseBody: params.responseBody,
      latencyMs,
      correlationId,
      businessKey: params.businessKey,
      instanceId: params.instanceId,
      idempotentReplay: params.idempotentReplay,
      simulationResult: params.simulationResult,
      externalTraffic,
      validationErrors: params.validationErrors,
    };
  };

  // ---- Mode A: GET Query by BusinessKey ----
  if (op.queryMode === 'by-business-key') {
    const pathParamNames = [...op.path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
    const bkParam =
      op.businessKeyParam ??
      op.businessKeyField ??
      feature.businessKeyField ??
      pathParamNames[pathParamNames.length - 1] ??
      'businessKey';
    const bk = (pathParams[bkParam] ?? queryParams[bkParam] ?? '').trim();
    const idemKeyQ = bk ? `${workflowId}:${bk}` : '';

    if (idemKeyQ && stateStore.inFlightKeys.has(idemKeyQ)) {
      return buildResponse({
        httpStatus: 200,
        businessKey: bk,
        responseBody: {
          found: true,
          status: 0,
          finalStatus: 'PROCESSING',
          businessKey: bk,
          message: '交易執行中',
        },
      });
    }

    const found = bk ? stateStore.findLatestByBusinessKey(workflowId, bk) : undefined;
    if (!found) {
      return buildResponse({
        httpStatus: 404,
        businessKey: bk || undefined,
        responseBody: {
          found: false,
          status: 1,
          finalStatus: 'NOT_FOUND',
          businessKey: bk || null,
          message: '查無此筆交易紀錄',
        },
      });
    }

    if (found.isRunning && found.crashedAtNode) {
      return buildResponse({
        httpStatus: 409,
        businessKey: bk,
        instanceId: found.id,
        responseBody: {
          found: true,
          status: 1,
          finalStatus: 'OUTCOME_UNKNOWN',
          businessKey: bk,
          instanceId: found.id,
          message: '程序中斷時交易尚未完成，副作用可能已發生，請先查核或於稽核工作台執行恢復',
        },
      });
    }

    if (found.isRunning) {
      return buildResponse({
        httpStatus: 200,
        businessKey: bk,
        instanceId: found.id,
        responseBody: {
          found: true,
          status: 0,
          finalStatus: 'PROCESSING',
          businessKey: bk,
          instanceId: found.id,
          message: '交易執行中',
        },
      });
    }

    if (found.status === 'UN' || found.status === 'FA') {
      const unknown = found.status === 'UN';
      return buildResponse({
        httpStatus: unknown ? 409 : 500,
        businessKey: bk,
        instanceId: found.id,
        responseBody: {
          found: true,
          status: 1,
          finalStatus: unknown
            ? 'OUTCOME_UNKNOWN'
            : (found.simulationResult?.finalStatus && found.simulationResult.finalStatus !== 'FA'
                ? found.simulationResult.finalStatus
                : 'SYSTEM_ERROR'),
          engineStatus: found.status,
          instanceId: found.id,
          ...(found.error?.code ? { errorCode: found.error.code } : {}),
          ...(found.error?.message ? { errorMessage: found.error.message } : {}),
        },
      });
    }

    const wfData = found.endParams?.workflowdata ?? found.endParams ?? found.context;
    const { httpCode, cleaned } = extractAndStripFinalHttpCode(wfData);
    const payload =
      cleaned && typeof cleaned === 'object' && !Array.isArray(cleaned)
        ? { found: true, ...(cleaned as Record<string, unknown>) }
        : { found: true, data: cleaned };
    return buildResponse({
      httpStatus: httpCode,
      businessKey: bk,
      instanceId: found.id,
      responseBody: payload,
      simulationResult: found.simulationResult,
    });
  }

  // ---- Mode B: Execute Saga Workflow ----
  // Content-Type & Raw JSON syntax guard
  if (op.method === 'POST' || op.method === 'PUT' || op.method === 'PATCH') {
    const ct = lowerHeaders['content-type'] ?? '';
    if (
      req.rawBodyText &&
      req.rawBodyText.trim().length > 0 &&
      ct &&
      !ct.includes('json') &&
      !ct.includes('application/x-www-form-urlencoded')
    ) {
      return buildResponse({
        httpStatus: 415,
        responseBody: {
          status: 1,
          finalStatus: 'UNSUPPORTED_MEDIA_TYPE',
          message: `不支援的 Content-Type: ${ct}`,
        },
      });
    }

    if (req.rawBodyText !== undefined && req.rawBodyText.trim().length > 0 && req.body === undefined) {
      const errItem: ValidationErrorItem = {
        field: '$body',
        error_code: 'E0007',
        message: '請求 JSON 格式錯誤',
      };
      stateStore.recordRejected({
        workflowId,
        businessKey: lowerHeaders['x-business-key']?.trim() || null,
        correlationId,
        inputData: { _raw: req.rawBodyText },
        errors: [errItem],
        httpCode: 400,
        errorCode: 'E0007',
        message: '請求 JSON 格式錯誤',
      });
      return buildResponse({
        httpStatus: 400,
        validationErrors: [errItem],
        responseBody: {
          status: 1,
          finalStatus: 'REJECTED_VALIDATION',
          message: '請求 JSON 格式錯誤',
          errors: [errItem],
        },
      });
    }
  }

  // Merge params: Path > Body > Query, and strip reserved internal keys (anti-spoofing!)
  const startParams: Record<string, unknown> = {
    ...queryParams,
    ...(req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {}),
    ...pathParams,
  };
  for (const rk of RESERVED_INTERNAL_KEYS) {
    delete startParams[rk];
  }

  // Extract BusinessKey
  // Only enforce strict `unique` 409 lock when explicitly configured on op/feature or via X-Idempotency-Mode header;
  // otherwise record the businessKey for audit/query while allowing iterative re-runs in generic projects.
  const idempHeaderRaw = (lowerHeaders['x-idempotency-mode'] ?? '').toLowerCase();
  const bkMode = String(
    idempHeaderRaw === 'unique'
      ? 'unique'
      : (op.businessKeyMode ?? feature.businessKeyMode ?? 'allow')
  ).toLowerCase();
  let bk: string | undefined;
  if (bkMode !== 'none') {
    const headerBk = lowerHeaders['x-business-key']?.trim();
    if (headerBk) {
      bk = headerBk;
    } else {
      const candidates = [
        ...(op.businessKeyField ? [op.businessKeyField] : []),
        ...feature.businessKeyFields,
        'businessKey',
        'sequenceNumber',
        'requestId',
        'orderId',
        'bookingId',
        'transactionId',
        'id',
      ];
      for (const fName of candidates) {
        const val = startParams[fName];
        if (typeof val === 'string' && val.trim() !== '') {
          bk = val.trim();
          break;
        }
      }
    }
    if (bkMode === 'append-uuid') {
      const suffix = generateUuid().slice(0, 8);
      bk = bk ? `${bk}-${suffix}` : suffix;
    }
  }
  if (bk) {
    startParams._business_key_ = bk;
  }

  // Pre-Flight Validation (400 does NOT consume unique businessKey lock)
  const validatorFn = services.get('openApiSchemaValidator', 'validate');
  if (validatorFn) {
    const valRes = (await Promise.resolve(validatorFn(workflowId, startParams, op.opId))) as {
      isValid?: boolean;
      message?: string;
      errors?: ValidationErrorItem[];
    };
    if (valRes && valRes.isValid === false) {
      const errs = valRes.errors ?? [];
      const firstCode = errs[0]?.error_code || 'E0001';
      const rejectedBody = {
        track_id: bk ?? '',
        workflow: workflowId,
        status: 1,
        finalStatus: 'REJECTED_VALIDATION',
        message: valRes.message ?? '輸入欄位格式錯誤或條件必填不符',
        errors: errs,
      };
      stateStore.recordRejected({
        workflowId,
        businessKey: bk ?? null,
        correlationId,
        inputData: startParams,
        errors: errs,
        httpCode: 400,
        errorCode: firstCode,
        message: rejectedBody.message,
      });
      return buildResponse({
        httpStatus: 400,
        businessKey: bk,
        validationErrors: errs,
        responseBody: rejectedBody,
      });
    }
    startParams._preflight_validated = true;
  }

  // Idempotency Replay / Unique BusinessKey Enforcement
  const idempHeader = (lowerHeaders['x-idempotency-mode'] ?? '').toLowerCase();
  const isReplayMode =
    Boolean(bk) &&
    (bkMode === 'idempotent-replay' || bkMode === 'idempotent' || idempHeader === 'replay');
  const idemKey = bk ? `${workflowId}:${bk}` : '';
  const reqHash = isReplayMode ? computeCanonicalPayloadHash(startParams) : '';

  if (idemKey && bk) {
    if (stateStore.inFlightKeys.has(idemKey)) {
      return buildResponse({
        httpStatus: 409,
        businessKey: bk,
        responseBody: {
          status: 1,
          finalStatus: 'TRANSACTION_IN_PROGRESS',
          businessKey: bk,
          message: '相同業務鍵交易仍在執行中，請稍後查詢',
        },
      });
    }

    if (isReplayMode) {
      const cached = stateStore.idempotencyCache.get(idemKey);
      if (cached) {
        if (cached.reqHash !== reqHash) {
          return buildResponse({
            httpStatus: 409,
            businessKey: bk,
            responseBody: {
              track_id: bk,
              workflow: workflowId,
              status: 1,
              finalStatus: 'IDEMPOTENCY_CONFLICT',
              message: '相同業務鍵重複請求但請求內容與先前不一致',
            },
          });
        }
        return buildResponse({
          httpStatus: cached.httpCode,
          businessKey: bk,
          idempotentReplay: true,
          responseHeaders: { 'X-Idempotent-Replay': 'true' },
          responseBody: cached.body,
        });
      }
    } else if (bkMode === 'unique') {
      const existing = stateStore.findLatestByBusinessKey(workflowId, bk);
      if (existing) {
        return buildResponse({
          httpStatus: 409,
          businessKey: bk,
          instanceId: existing.id,
          responseBody: {
            track_id: bk,
            workflow: workflowId,
            status: 1,
            finalStatus: 'DUPLICATE_BUSINESS_KEY',
            message: `交易序號 (${bk}) 重複提交，違反唯一性約束`,
          },
        });
      }
    }
  }

  // Execute Saga Workflow
  if (idemKey) stateStore.inFlightKeys.add(idemKey);
  try {
    const { instance, simulationResult } = await sagaRuntime.execute(workflowId, startParams, {
      businessKey: bk ?? null,
      correlationId,
      executionId,
      crashAtNode: req.crashAtNode,
    });

    if (instance.crashedAtNode) {
      return buildResponse({
        httpStatus: 500,
        businessKey: bk,
        instanceId: instance.id,
        simulationResult,
        responseBody: {
          track_id: bk ?? instance.id,
          workflow: workflowId,
          status: 1,
          finalStatus: 'OUTCOME_UNKNOWN',
          instanceId: instance.id,
          message: instance.error?.message ?? 'Simulated process crash during workflow execution',
        },
      });
    }

    const rawOutput = instance.endParams?.workflowdata ?? instance.endParams ?? instance.context;
    const defaultSuccessCode = getPrimaryOpenApiSuccessCode(op);
    const extracted = extractAndStripFinalHttpCode(rawOutput, defaultSuccessCode);
    let httpCode = extracted.httpCode;
    let cleaned = extracted.cleaned;

    // When a standard Seata Saga terminates at a `Fail` state (or uncaught error) without setting `_finalHttpCode`,
    // surface HTTP 500 with structured failure metadata instead of silently returning 200 OK.
    if (instance.status === 'FA' && !extracted.hasExplicitCode) {
      httpCode = 500;
      if (cleaned && typeof cleaned === 'object' && !Array.isArray(cleaned)) {
        const rec = cleaned as Record<string, unknown>;
        cleaned = {
          ...rec,
          engineStatus: 'FA',
          finalStatus: rec.finalStatus ?? simulationResult.finalStatus,
          ...(instance.error?.code && !rec.errorCode ? { errorCode: instance.error.code } : {}),
          ...(instance.error?.message && !rec.errorMessage
            ? { errorMessage: instance.error.message }
            : {}),
        };
      }
    }

    if (isReplayMode && idemKey) {
      stateStore.idempotencyCache.set(idemKey, {
        reqHash,
        httpCode,
        body: cleaned,
      });
    }

    return buildResponse({
      httpStatus: httpCode,
      businessKey: bk,
      instanceId: instance.id,
      simulationResult,
      responseBody: cleaned,
    });
  } catch (err) {
    return buildResponse({
      httpStatus: 500,
      businessKey: bk,
      responseBody: {
        track_id: bk ?? '',
        workflow: workflowId,
        status: 1,
        finalStatus: 'SYSTEM_ERROR',
        message: err instanceof Error ? err.message : String(err),
      },
    });
  } finally {
    if (idemKey) stateStore.inFlightKeys.delete(idemKey);
  }
}
