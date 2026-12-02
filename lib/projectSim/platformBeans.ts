import { validateOpenApiRequest } from './openApiValidator';
import type { VirtualMockServer } from './mockServer';
import type { ProjectStateStore } from './stateStore';
import type {
  LoadedFeatureMeta,
  LoadedMockPluginFile,
  LoadedOpenApiOperation,
  TrafficLogEntry,
  ValidationErrorItem,
} from './types';

export type ServiceMethodHandler = (...args: any[]) => Promise<unknown> | unknown;

export interface ServiceCallMetadata {
  trafficLog?: TrafficLogEntry;
  externalOpId?: string;
  matchedMockRuleIndex?: number | null;
  httpStatus?: number;
}

export interface ServiceExecutionContext {
  correlationId?: string;
  executionId?: string;
  machineName?: string;
  stateName?: string;
  onCallMeta?: (meta: ServiceCallMetadata) => void;
}

export class ProjectServiceRegistry {
  private services = new Map<string, Record<string, ServiceMethodHandler>>();
  private pluginBeans = new Set<string>();

  register(serviceName: string, methods: Record<string, ServiceMethodHandler>): void {
    const existing = this.services.get(serviceName) ?? {};
    this.services.set(serviceName, { ...existing, ...methods });
  }

  replace(serviceName: string, methods: Record<string, ServiceMethodHandler>): void {
    this.services.set(serviceName, { ...methods });
  }

  unregister(serviceName: string): boolean {
    return this.services.delete(serviceName);
  }

  get(serviceName: string, methodName: string): ServiceMethodHandler | undefined {
    return this.services.get(serviceName)?.[methodName];
  }

  has(serviceName: string, methodName?: string): boolean {
    const svc = this.services.get(serviceName);
    if (!svc) return false;
    return methodName ? typeof svc[methodName] === 'function' : true;
  }

  markPluginBean(name: string): void {
    this.pluginBeans.add(name);
  }

  clearPluginBeans(): void {
    for (const name of this.pluginBeans) {
      this.services.delete(name);
    }
    this.pluginBeans.clear();
  }

  listServiceNames(): string[] {
    return [...this.services.keys()].sort();
  }
}

export type FeatureBusinessRuleValidatorFn = (
  payload: Record<string, unknown>
) => Array<{ field: string; error_code: string; message: string }>;

export class PlatformBeanContext {
  public readonly customValidators = new Map<string, FeatureBusinessRuleValidatorFn[]>();

  registerBusinessRuleValidator(workflowId: string, fn: FeatureBusinessRuleValidatorFn): void {
    const list = this.customValidators.get(workflowId) ?? [];
    list.push(fn);
    this.customValidators.set(workflowId, list);
  }

  clearCustomValidators(): void {
    this.customValidators.clear();
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const HEALTHY_STRING_STATUSES = new Set([
  '0',
  'OK',
  'SUCCESS',
  'SUCCEEDED',
  'CONFIRMED',
  'APPROVED',
  'COMPLETED',
  'ACTIVE',
  'CREATED',
  'ACCEPTED',
  'PAID',
  'PASS',
  'PASSED',
  'TRUE',
]);

/**
 * Normalize an external HTTP response while preserving native REST JSON payloads.
 * Compatible with both Seata/seata-mock (`status: 0 / code: '100'`) and standard REST APIs.
 */
export function normalizeExternalResponse(
  statusCode: number,
  rawBody: unknown,
  successCodes: string[] = ['100', '0', '200', '201', 'OK', 'SUCCESS', '0000'],
  parseFailed = false
): Record<string, unknown> {
  const okCodes = new Set(
    (successCodes.length > 0 ? successCodes : ['100', '0', '200', '201', 'OK', 'SUCCESS', '0000']).map(
      (c) => String(c).toUpperCase()
    )
  );
  const isOkCodeVal = (val: unknown) => okCodes.has(String(val ?? '').toUpperCase());
  const isHealthyStatusVal = (val: unknown): boolean => {
    if (val === 0 || val === true) return true;
    if (typeof val === 'string') return HEALTHY_STRING_STATUSES.has(val.trim().toUpperCase());
    return false;
  };

  let result: Record<string, unknown>;
  let businessCodeFromBody = false;
  let statusFromBody = false;

  if (parseFailed) {
    result = {
      rawResponse: typeof rawBody === 'string' ? rawBody : String(rawBody ?? ''),
      code: '999',
      status: 1,
      message: 'JSON 解析錯誤',
    };
  } else if (statusCode === 204 || rawBody === null || rawBody === undefined || rawBody === '') {
    result = {
      code: statusCode >= 400 ? '999' : '100',
      status: statusCode >= 400 ? 1 : 0,
      message: statusCode >= 400 ? `HTTP 錯誤: ${statusCode}` : '成功',
    };
  } else if (Array.isArray(rawBody)) {
    result = {
      data: rawBody,
      code: statusCode >= 400 ? '999' : '100',
      status: statusCode >= 400 ? 1 : 0,
      message: statusCode >= 400 ? `HTTP 狀態碼: ${statusCode}` : '成功',
    };
  } else if (typeof rawBody === 'object') {
    result = { ...(rawBody as Record<string, unknown>) };
    if (result.code !== undefined && result.code !== null) {
      businessCodeFromBody = true;
    } else {
      result.code = statusCode >= 400 ? '999' : '100';
    }
    if (result.status !== undefined && result.status !== null) {
      statusFromBody = true;
    } else {
      result.status = isOkCodeVal(result.code) && statusCode < 400 ? 0 : 1;
    }
    if (result.message === undefined || result.message === null) {
      result.message = statusCode >= 400 ? `HTTP ${statusCode}` : 'OK';
    }
  } else {
    result = {
      rawResponse: String(rawBody),
      code: statusCode >= 400 ? '999' : '100',
      status: statusCode >= 400 ? 1 : 0,
      message: `HTTP 狀態碼: ${statusCode}`,
    };
  }

  const healthyStatus = isHealthyStatusVal(result.status);
  const healthyCode = isOkCodeVal(result.code);
  const isFailure =
    parseFailed ||
    statusCode >= 400 ||
    (statusFromBody && !healthyStatus) ||
    (businessCodeFromBody && !healthyCode);

  if (isFailure) {
    if (!result.errorType) {
      if (parseFailed) {
        result.errorType = statusCode >= 500 ? 'HTTP_5XX' : 'PARSE_ERROR';
      } else if (statusCode >= 500) {
        result.errorType = 'HTTP_5XX';
      } else if (statusCode >= 400) {
        result.errorType = 'HTTP_4XX';
      } else if (businessCodeFromBody || !healthyStatus) {
        result.errorType = 'BUSINESS';
      } else {
        result.errorType = 'HTTP_4XX';
      }
    }
  }

  result._httpStatus = statusCode;
  result.httpStatus = statusCode;
  return result;
}

function buildTransportError(
  message: string,
  errorType: 'TRANSPORT' | 'CONFIG_ERROR' = 'TRANSPORT'
): Record<string, unknown> {
  return {
    code: '999',
    status: 1,
    message,
    errorType,
    _httpStatus: 0,
    httpStatus: 0,
    errors: [{ error_code: 'E9503', message }],
    result: null,
  };
}

export const BUILTIN_PLATFORM_BEAN_METHODS: Record<string, string[]> = {
  myOpenApiService: ['callOpenApi', 'callOpenApiAsync'],
  openApiSchemaValidator: ['validate'],
  sagaInject: ['apply'],
  auditLogService: ['findLatestExecution', 'extractFailureDiagnostics', 'saveLog'],
  workflowBusinessLockService: [
    'acquire',
    'commit',
    'release',
    'releaseByHolderBusinessKey',
    'isLocked',
    'forceRelease',
  ],
  opsAlertService: ['raise'],
  parallelOpenApiAggregator: ['callAll'],
  workflowTerminalAssembler: ['assembleChildResult'],
};

export interface RegisterPlatformBeansDeps {
  feature: LoadedFeatureMeta;
  internalOps: LoadedOpenApiOperation[];
  mockServer: VirtualMockServer;
  stateStore: ProjectStateStore;
  beanCtx: PlatformBeanContext;
  getSuccessCodes: () => string[];
  getRemoteMockUrl: () => string;
  getCallContext: () => ServiceExecutionContext | undefined;
}

export function registerPlatformBeans(
  registry: ProjectServiceRegistry,
  deps: RegisterPlatformBeansDeps
): void {
  const { feature, internalOps, mockServer, stateStore, beanCtx } = deps;

  const callOpenApiImpl = async (
    arg0: unknown,
    arg1?: unknown,
    arg2?: unknown,
    arg3?: unknown
  ) => {
    // Support both standard 3-arg `(mode, specRef, payload, options)` and shorthand 2-arg `(specRef, payload, options)`
    let specRef: string;
    let payload: Record<string, unknown>;
    let options:
      | {
          headers?: Record<string, string>;
          timeoutSeconds?: number;
          retryMaxAttempts?: number;
          retryDelayMs?: number;
        }
      | undefined;

    if (
      typeof arg0 === 'string' &&
      (arg0.includes('#') || mockServer.getOperation(arg0.trim())) &&
      (arg1 === undefined || typeof arg1 === 'object')
    ) {
      specRef = arg0;
      payload = (arg1 && typeof arg1 === 'object' ? (arg1 as Record<string, unknown>) : {});
      options = arg2 as typeof options;
    } else {
      specRef = String(arg1 ?? '');
      payload = (arg2 && typeof arg2 === 'object' ? (arg2 as Record<string, unknown>) : {});
      options = arg3 as typeof options;
    }

    const rawRef = specRef.trim();
    if (!rawRef) {
      return buildTransportError(`schemaRef 格式錯誤: [${specRef}]`, 'CONFIG_ERROR');
    }
    const target = mockServer.getOperation(rawRef);
    const successCodes = deps.getSuccessCodes();
    const callCtx = deps.getCallContext();

    if (!target) {
      return buildTransportError(`External OpenAPI operation '${rawRef}' not mounted`, 'CONFIG_ERROR');
    }

    const pathParams: Record<string, string> = {};
    const pathParamKeys = new Set<string>();
    let resolvedPath = target.path;
    for (const m of target.path.matchAll(/\{([^}]+)\}/g)) {
      const key = m[1];
      pathParamKeys.add(key);
      const val = payload?.[key] !== undefined && payload[key] !== null ? String(payload[key]) : 'default';
      pathParams[key] = val;
      resolvedPath = resolvedPath.replace(`{${key}}`, encodeURIComponent(val));
    }

    const noBodyMethods = new Set(['GET', 'DELETE', 'HEAD', 'OPTIONS']);
    const queryParams: Record<string, string> = {};
    if (noBodyMethods.has(target.method.toUpperCase()) && payload && typeof payload === 'object') {
      for (const [k, v] of Object.entries(payload)) {
        if (!pathParamKeys.has(k) && v !== undefined && v !== null) {
          queryParams[k] = String(v);
        }
      }
    }

    const remoteUrl = deps.getRemoteMockUrl().trim();
    if (remoteUrl) {
      const maxAttempts = Math.max(1, Math.min(5, Number(options?.retryMaxAttempts ?? 1)));
      const baseDelayMs = Math.max(0, Number(options?.retryDelayMs ?? 300));
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const t0 = performance.now();
        try {
          const qs = new URLSearchParams(queryParams).toString();
          const url = `${remoteUrl.replace(/\/+$/, '')}${resolvedPath}${qs ? `?${qs}` : ''}`;
          const controller = new AbortController();
          const timeoutMs = Math.max(1000, (options?.timeoutSeconds ?? 10) * 1000);
          const timer = setTimeout(() => controller.abort(), timeoutMs);
          const res = await fetch(url, {
            method: target.method,
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              ...(callCtx?.correlationId ? { 'X-Correlation-Id': callCtx.correlationId } : {}),
              ...(options?.headers ?? {}),
            },
            body: noBodyMethods.has(target.method.toUpperCase())
              ? undefined
              : JSON.stringify(payload ?? {}),
            signal: controller.signal,
          }).finally(() => clearTimeout(timer));

          const text = await res.text();
          const trimmed = text.trim();
          let parsed: unknown = text;
          let parseFailed = false;
          if (!trimmed) {
            parsed = '';
          } else if (
            (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
            (trimmed.startsWith('[') && trimmed.endsWith(']'))
          ) {
            try {
              parsed = JSON.parse(trimmed);
            } catch {
              parseFailed = true;
              parsed = trimmed;
            }
          }
          const logEntry = mockServer.recordTraffic({
            method: target.method,
            path: resolvedPath,
            opId: target.opId,
            origin: 'saga-internal',
            requestHeaders: options?.headers,
            requestBody: payload,
            pathParams,
            queryParams,
            responseStatus: res.status,
            responseBody: parsed,
            matchedRuleIndex: null,
            overrideApplied: `REMOTE:${remoteUrl}`,
            latencyMs: Math.max(1, Math.round(performance.now() - t0)),
            correlationId: callCtx?.correlationId,
            executionId: callCtx?.executionId,
            sagaMachineName: callCtx?.machineName,
            sagaStateName: callCtx?.stateName,
          });
          callCtx?.onCallMeta?.({
            trafficLog: logEntry,
            externalOpId: target.opId,
            matchedMockRuleIndex: null,
            httpStatus: res.status,
          });
          return normalizeExternalResponse(res.status, parsed, successCodes, parseFailed);
        } catch (err) {
          if (attempt < maxAttempts) {
            await sleep(Math.round(baseDelayMs * Math.pow(2, attempt - 1)));
            continue;
          }
          return buildTransportError(
            `Remote API 呼叫錯誤: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
    }

    const targetRefKey = `${target.specFile}#${target.opId}`;
    const res = await mockServer.execute(targetRefKey, {
      method: target.method,
      path: resolvedPath,
      body: noBodyMethods.has(target.method.toUpperCase()) ? {} : (payload ?? {}),
      pathParams,
      queryParams,
      headers: {
        ...(callCtx?.correlationId ? { 'X-Correlation-Id': callCtx.correlationId } : {}),
        ...(options?.headers ?? {}),
      },
      origin: 'saga-internal',
      correlationId: callCtx?.correlationId,
      executionId: callCtx?.executionId,
      sagaMachineName: callCtx?.machineName,
      sagaStateName: callCtx?.stateName,
    });

    callCtx?.onCallMeta?.({
      trafficLog: res.logEntry,
      externalOpId: target.opId,
      matchedMockRuleIndex: res.matchedRuleIndex,
      httpStatus: res.status,
    });

    return normalizeExternalResponse(res.status, res.body, successCodes);
  };

  // 1. myOpenApiService
  registry.register('myOpenApiService', {
    callOpenApi: callOpenApiImpl,
    callOpenApiAsync: callOpenApiImpl,
  });

  // 2. openApiSchemaValidator
  registry.register('openApiSchemaValidator', {
    validate(workflowId: string, root: Record<string, unknown> = {}, opId?: string) {
      if (root === null || root === undefined || typeof root !== 'object' || Array.isArray(root)) {
        return {
          isValid: false,
          errors: [{ field: 'payload', error_code: 'E0001', message: '輸入資料不可為空' }],
          message: '輸入資料為空',
        };
      }
      if (!workflowId || !String(workflowId).trim()) {
        return {
          isValid: false,
          errors: [{ field: 'workflowId', error_code: 'E0003', message: 'workflowId 必填' }],
          message: 'workflowId 必填',
        };
      }
      if (root._preflight_validated === true) {
        return {
          isValid: true,
          skipped: true,
          errors: [],
          message: '已於 Pre-Flight 驗證通過',
        };
      }

      const entry =
        (opId ? internalOps.find((o) => o.opId === opId) : undefined) ??
        internalOps.find(
          (o) => o.workflowId === workflowId && o.queryMode !== 'by-business-key'
        );
      const errors: ValidationErrorItem[] = [];

      if (entry && !entry.isSyntheticDirect) {
        const pathParams: Record<string, string> = {};
        const queryParams: Record<string, string> = {};
        for (const p of entry.parameters ?? []) {
          const pName = String((p as any)?.name ?? '');
          const pIn = String((p as any)?.in ?? '');
          if (pName && root[pName] !== undefined && root[pName] !== null) {
            if (pIn === 'path') pathParams[pName] = String(root[pName]);
            else if (pIn === 'query') queryParams[pName] = String(root[pName]);
          }
        }
        const res = validateOpenApiRequest(entry.spec, entry.operation, root, pathParams, queryParams);
        for (const err of res.errors) {
          errors.push({ ...err, error_code: 'E0001' });
        }
      }

      const customFns = beanCtx.customValidators.get(workflowId) ?? [];
      for (const fn of customFns) {
        try {
          const extraErrors = fn(root);
          if (Array.isArray(extraErrors)) {
            errors.push(...extraErrors);
          }
        } catch {
          // Non-fatal validator error
        }
      }

      return {
        isValid: errors.length === 0,
        errors,
        message: errors.length === 0 ? '驗證通過' : '輸入欄位格式錯誤，請檢查 errors 內容',
      };
    },
  });

  // 3. sagaInject
  registry.register('sagaInject', {
    apply(map: Record<string, unknown> = {}) {
      return { ...map };
    },
  });

  // 4. auditLogService
  registry.register('auditLogService', {
    findLatestExecution(workflowId: string, businessKey: string) {
      if (!workflowId || !businessKey) return { found: false };
      const bk = String(businessKey).trim();
      if (!bk) return { found: false };

      const inst = stateStore.findLatestByBusinessKey(workflowId, bk);
      if (!inst) return { found: false };

      const wfData = (inst.endParams?.workflowdata ?? inst.endParams ?? inst.context) as Record<
        string,
        unknown
      >;
      const resultObj =
        wfData?.result && typeof wfData.result === 'object' && !Array.isArray(wfData.result)
          ? (wfData.result as Record<string, unknown>)
          : {};
      const alreadyCancelled = stateStore.hasBeenCancelled(workflowId, bk);

      // Spread all domain-specific fields dynamically (startParams takes precedence over resultObj)
      const dynamicFields: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(resultObj)) {
        if (!k.startsWith('_')) dynamicFields[k] = v;
      }
      for (const [k, v] of Object.entries(inst.startParams)) {
        if (!k.startsWith('_')) dynamicFields[k] = v;
      }

      return {
        ...dynamicFields,
        found: true,
        instanceId: inst.id,
        processInstanceId: inst.id,
        workflowId: inst.machineName,
        businessKey: inst.businessKey,
        status: wfData?.status ?? inst.context.status ?? (inst.status === 'SU' ? 0 : 1),
        finalStatus: wfData?.finalStatus ?? inst.context.finalStatus ?? inst.status,
        engineStatus: inst.status,
        compensationStatus: inst.compensationStatus,
        alreadyCancelled,
        inputData: inst.startParams,
        outputData: wfData,
      };
    },

    extractFailureDiagnostics(
      businessKey: string,
      finalStatus: string,
      ctx: Record<string, unknown> = {}
    ) {
      const collectedErrors: Array<Record<string, unknown>> = [];
      const summaryParts: string[] = [];
      const candidates: Array<Record<string, unknown>> = [];

      const pushDynamic = (src: Record<string, unknown> | undefined) => {
        if (!src || typeof src !== 'object') return;
        for (const [k, v] of Object.entries(src)) {
          if (k === 'errors' || !v || typeof v !== 'object' || Array.isArray(v)) continue;
          if (!candidates.includes(v as Record<string, unknown>)) {
            candidates.push(v as Record<string, unknown>);
          }
        }
      };

      pushDynamic(ctx);
      if (businessKey) {
        const related = stateStore
          .listInstances()
          .filter((i) => i.businessKey === businessKey && i.parentId !== null);
        for (const child of related) {
          pushDynamic(child.context);
        }
      }

      const seen = new Set<string>();
      for (const c of candidates) {
        if (Array.isArray(c.errors)) {
          for (const item of c.errors) {
            if (item && typeof item === 'object') {
              const em = item as Record<string, unknown>;
              const clean: Record<string, unknown> = {};
              if (em.error_code !== undefined) clean.error_code = String(em.error_code);
              if (em.message !== undefined) clean.message = String(em.message);
              if (Object.keys(clean).length > 0) {
                const dk = `${clean.error_code ?? ''}|${clean.message ?? ''}`;
                if (seen.has(dk)) continue;
                seen.add(dk);
                collectedErrors.push(clean);
                summaryParts.push(
                  `${clean.error_code ? `[${clean.error_code}] ` : ''}${clean.message ?? ''}`
                );
              }
            }
          }
        }
      }

      // Fallback: inspect L3 step journal outputs for this businessKey
      if (collectedErrors.length === 0 && businessKey) {
        const steps = stateStore.getStepsByBusinessKey(businessKey);
        for (const st of steps) {
          const out = st.outputData as Record<string, unknown> | undefined;
          if (out && Array.isArray(out.errors)) {
            for (const item of out.errors) {
              if (item && typeof item === 'object') {
                const em = item as Record<string, unknown>;
                const clean: Record<string, unknown> = { step: st.stepName };
                if (em.error_code !== undefined) clean.error_code = String(em.error_code);
                if (em.message !== undefined) clean.message = String(em.message);
                const dk = `${clean.error_code ?? ''}|${clean.message ?? ''}`;
                if (seen.has(dk)) continue;
                seen.add(dk);
                collectedErrors.push(clean);
                summaryParts.push(
                  `${st.stepName}: ${clean.error_code ? `[${clean.error_code}] ` : ''}${clean.message ?? ''}`
                );
              }
            }
          }
        }
      }

      const existingMsg = ctx.finalMessage ? String(ctx.finalMessage).trim() : '';
      const defaultMsg =
        finalStatus === 'ROLLBACK_FAILED'
          ? '核心回沖補償失敗，已記錄異常工單需人工介入'
          : finalStatus === 'CANCEL_ROLLBACK_FAILED'
            ? '取消回補核心補償失敗，已記錄異常工單需人工介入'
            : finalStatus === 'PENDING_RECONCILIATION'
              ? '下游主機通訊逾時且反查未果，已轉入待查證平帳佇列'
              : '交易執行失敗';
      const message = existingMsg
        ? existingMsg
        : summaryParts.length === 0
          ? defaultMsg
          : `${defaultMsg} (${summaryParts.join('; ')})`;

      return {
        message,
        errors:
          collectedErrors.length > 0
            ? collectedErrors
            : (ctx.errors ?? [{ error_code: finalStatus || 'FAILED', message }]),
      };
    },

    saveLog(workflowId: string) {
      return { saved: true, workflowId, status: 'RECORDED' };
    },
  });

  // 5. workflowBusinessLockService
  registry.register('workflowBusinessLockService', {
    acquire(
      workflowId: string,
      lockType: string,
      targetKey: string,
      businessKey: string,
      ownerSeq: string
    ) {
      return stateStore.acquireLock(
        String(workflowId ?? ''),
        String(lockType ?? ''),
        String(targetKey ?? ''),
        String(businessKey ?? ''),
        String(ownerSeq ?? '')
      );
    },
    commit(workflowId: string, lockType: string, targetKey: string, ownerSeq: string) {
      const committed = stateStore.commitLock(
        String(workflowId ?? ''),
        String(lockType ?? ''),
        String(targetKey ?? ''),
        String(ownerSeq ?? '')
      );
      return { committed };
    },
    release(workflowId: string, lockType: string, targetKey: string, ownerSeq: string) {
      const released = stateStore.releaseLock(
        String(workflowId ?? ''),
        String(lockType ?? ''),
        String(targetKey ?? ''),
        String(ownerSeq ?? '')
      );
      return { released };
    },
    releaseByHolderBusinessKey(holderBusinessKey: string) {
      return stateStore.releaseLocksByHolder(String(holderBusinessKey ?? ''));
    },
    isLocked(workflowId: string, lockType: string, targetKey: string) {
      return stateStore.isBusinessLocked(
        String(workflowId ?? ''),
        String(lockType ?? ''),
        String(targetKey ?? '')
      );
    },
    forceRelease(workflowId: string, lockType: string, targetKey: string) {
      return stateStore.forceReleaseLock(
        String(workflowId ?? ''),
        String(lockType ?? ''),
        String(targetKey ?? '')
      )
        ? 1
        : 0;
    },
  });

  // 6. opsAlertService
  registry.register('opsAlertService', {
    raise(
      workflowIdOrObj: unknown,
      businessKey?: string,
      sequenceNumber?: string,
      finalStatus?: string,
      message?: string,
      extra?: unknown
    ) {
      let wfId: string;
      let bk: string;
      let seq: string;
      let fs: string;
      let msg: string;
      let ext: unknown;

      if (workflowIdOrObj && typeof workflowIdOrObj === 'object' && !Array.isArray(workflowIdOrObj)) {
        const obj = workflowIdOrObj as Record<string, unknown>;
        wfId = String(obj.workflowId ?? feature.id ?? '');
        bk = String(obj.businessKey ?? obj.sequenceNumber ?? '');
        seq = String(obj.sequenceNumber ?? obj.businessKey ?? '');
        fs = String(obj.finalStatus ?? '').trim();
        msg = String(obj.message ?? '');
        ext = obj.extra ?? obj;
      } else {
        wfId = String(workflowIdOrObj ?? '');
        bk = String(businessKey ?? sequenceNumber ?? '');
        seq = String(sequenceNumber ?? businessKey ?? '');
        fs = String(finalStatus ?? '').trim();
        msg = String(message ?? '');
        ext = extra;
      }

      const configuredStatuses =
        feature.alertStatuses.length > 0
          ? feature.alertStatuses
          : ['ROLLBACK_FAILED', 'CANCEL_ROLLBACK_FAILED', 'PENDING_RECONCILIATION', 'SYSTEM_ERROR'];
      const alertStatuses = new Set(configuredStatuses);
      if (!fs || !alertStatuses.has(fs)) {
        return { raised: false, alerted: false, reason: 'Status does not require ops alert' };
      }
      const { alert, exceptionCase } = stateStore.recordAlertAndCase({
        workflowId: wfId,
        businessKey: bk,
        sequenceNumber: seq,
        finalStatus: fs,
        message: msg,
        extra: ext,
      });
      return {
        raised: true,
        alerted: true,
        severity: alert.severity,
        alertId: alert.id,
        caseId: exceptionCase.id,
      };
    },
  });

  // 7. parallelOpenApiAggregator
  registry.register('parallelOpenApiAggregator', {
    async callAll(
      branches: Array<{
        key?: string;
        functionName?: string;
        schemaRef?: string;
        specRef?: string;
        operationRef?: string;
        payload?: Record<string, unknown>;
        params?: Record<string, unknown>;
        body?: Record<string, unknown>;
        options?: {
          headers?: Record<string, string>;
          timeoutSeconds?: number;
          retryMaxAttempts?: number;
          retryDelayMs?: number;
        };
      }> = []
    ): Promise<Record<string, unknown>> {
      if (!Array.isArray(branches) || branches.length === 0) return {};
      const resolved = await Promise.all(
        branches.map(async (b, idx) => {
          const key =
            b?.key !== undefined && b?.key !== null && String(b.key).trim() !== ''
              ? String(b.key)
              : `branch_${idx}`;
          const ref = String(b?.schemaRef ?? b?.specRef ?? b?.operationRef ?? '');
          const fnName = b?.functionName ? String(b.functionName) : 'callApiViaOpenAPI';
          const payload = b?.payload ?? b?.params ?? b?.body ?? {};
          try {
            const val = await callOpenApiImpl(fnName, ref, payload, b?.options);
            return [key, val] as const;
          } catch (err) {
            return [
              key,
              {
                code: '999',
                status: 1,
                errorType: 'TRANSPORT',
                message: `併發分支呼叫異常: ${err instanceof Error ? err.message : String(err)}`,
              },
            ] as const;
          }
        })
      );
      return Object.fromEntries(resolved);
    },
  });

  // 8. workflowTerminalAssembler
  registry.register('workflowTerminalAssembler', {
    assembleChildResult(finalStatus: string, finalMessage?: string, status?: number) {
      return {
        finalStatus,
        finalMessage: finalMessage !== undefined && finalMessage !== null ? String(finalMessage) : '',
        status: status !== undefined && status !== null ? Number(status) : 1,
      };
    },
  });
}

/**
 * Evaluate feature-local `services/*.mock.js` plugins inside a hardened strict-mode wrapper
 * that shadows browser globals (`window`, `document`, `fetch`, `localStorage`, etc.).
 */
export function loadSandboxedMockJsPlugins(
  pluginFiles: LoadedMockPluginFile[],
  registry: ProjectServiceRegistry,
  beanCtx: PlatformBeanContext
): { loadedFiles: string[]; registeredBeans: string[]; errors: Array<{ file: string; error: string }> } {
  const loadedFiles: string[] = [];
  const registeredBeans: string[] = [];
  const errors: Array<{ file: string; error: string }> = [];

  const trackingRegistry = {
    register(name: string, methods: Record<string, ServiceMethodHandler>) {
      registry.replace(name, methods);
      registry.markPluginBean(name);
      if (!registeredBeans.includes(name)) registeredBeans.push(name);
    },
    replace(name: string, methods: Record<string, ServiceMethodHandler>) {
      registry.replace(name, methods);
      registry.markPluginBean(name);
      if (!registeredBeans.includes(name)) registeredBeans.push(name);
    },
    get: registry.get.bind(registry),
    listServiceNames: registry.listServiceNames.bind(registry),
  };

  for (const plugin of pluginFiles) {
    try {
      const moduleObj: { exports: any } = { exports: {} };
      const wrappedSource = `"use strict";\n${plugin.content}`;
      // Shadow sensitive browser/host globals so project mock.js plugins stay pure & isolated
      const fn = new Function(
        'module',
        'exports',
        'require',
        'window',
        'document',
        'globalThis',
        'self',
        'fetch',
        'XMLHttpRequest',
        'WebSocket',
        'localStorage',
        'sessionStorage',
        'indexedDB',
        'process',
        wrappedSource
      );
      const safeRequire = (specifier: string) => {
        throw new Error(`require('${specifier}') is not available inside browser mock plugin sandbox`);
      };
      fn(
        moduleObj,
        moduleObj.exports,
        safeRequire,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined
      );

      const exported = moduleObj.exports;
      if (typeof exported?.register === 'function') {
        exported.register(trackingRegistry, beanCtx);
        loadedFiles.push(plugin.file);
      } else if (exported && typeof exported === 'object') {
        for (const [beanName, methods] of Object.entries(exported)) {
          if (methods && typeof methods === 'object') {
            trackingRegistry.register(beanName, methods as Record<string, ServiceMethodHandler>);
            const mObj = methods as Record<string, unknown>;
            if (typeof mObj.workflowId === 'function' && typeof mObj.validate === 'function') {
              const wfId = String((mObj.workflowId as () => string)());
              beanCtx.registerBusinessRuleValidator(wfId, mObj.validate as FeatureBusinessRuleValidatorFn);
            }
          }
        }
        loadedFiles.push(plugin.file);
      }
    } catch (err) {
      errors.push({
        file: plugin.file,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { loadedFiles, registeredBeans, errors };
}
