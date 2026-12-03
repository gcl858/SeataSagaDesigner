import YAML from 'yaml';
import {
  evalSpelBoolean,
  explainSpel,
  inspectSpelRule,
  renderSpelTemplate,
  type SpelEvalVariables,
} from './spelEngine';
import { synthesizeFromSchema, validateOpenApiRequest } from './openApiValidator';
import type {
  ChaosOverride,
  DryRunRuleResult,
  LoadedOpenApiOperation,
  MockRule,
  SpelRuleInspection,
  TrafficLogEntry,
  ValidationErrorItem,
  ValidationMode,
} from './types';

export interface MockGatewayRequest {
  method: string;
  path: string;
  body: Record<string, unknown>;
  pathParams?: Record<string, string>;
  queryParams?: Record<string, string>;
  headers?: Record<string, string>;
  origin?: TrafficLogEntry['origin'];
  correlationId?: string;
  executionId?: string;
  sagaMachineName?: string;
  sagaStateName?: string;
}

export interface MockGatewayResponse {
  status: number;
  body: unknown;
  headers: Record<string, string>;
  matchedRuleIndex: number | null;
  matchedRuleName?: string;
  overrideApplied?: string;
  latencyMs: number;
  validationWarnings: ValidationErrorItem[];
  logEntry: TrafficLogEntry;
}

const PII_KEYS = new Set([
  'idnumber',
  'partyid',
  'nationalid',
  'ssn',
  'creditcardid',
  'cardno',
  'cardnumber',
  'pan',
  'cvv',
  'pin',
  'password',
  'secret',
  'token',
  'authorization',
  'account',
  'accountno',
  'phone',
  'mobile',
  'email',
]);

const CREDENTIAL_KEYS = new Set([
  'authorization',
  'proxyauthorization',
  'cookie',
  'setcookie',
  'xinternaltoken',
  'xapikey',
  'apikey',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'password',
  'passwd',
  'secret',
  'clientsecret',
  'privatekey',
]);

const URI_PII_PATTERN = /(?<![A-Za-z0-9])(?:[0-9]{13,19}|[A-Z][0-9]{9})(?![A-Za-z0-9])/g;

export function maskSensitiveString(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  const len = trimmed.length;
  if (len <= 4) return '****';
  if (len <= 8) return `${trimmed.slice(0, 2)}****${trimmed.slice(len - 2)}`;
  return `${trimmed.slice(0, 4)}****${trimmed.slice(len - 4)}`;
}

export function maskUri(uri: string): string {
  if (!uri) return uri;
  return uri.replace(URI_PII_PATTERN, (match) => maskSensitiveString(match));
}

function isCredentialKey(key: string): boolean {
  return CREDENTIAL_KEYS.has(key.toLowerCase().replace(/[-_]/g, ''));
}

export function maskPiiObject(obj: unknown, maskPii: boolean): unknown {
  if (obj === null || obj === undefined || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map((item) => maskPiiObject(item, maskPii));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (isCredentialKey(k) && v !== null && v !== undefined) {
      out[k] = '****';
    } else if (
      maskPii &&
      PII_KEYS.has(k.toLowerCase()) &&
      (typeof v === 'string' || typeof v === 'number')
    ) {
      out[k] = maskSensitiveString(String(v));
    } else {
      out[k] = maskPiiObject(v, maskPii);
    }
  }
  return out;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function defaultFallbackResponse(loaded: LoadedOpenApiOperation): {
  status: number;
  body: unknown;
} {
  const responses = ((loaded.operation as any)?.responses ?? {}) as Record<string, any>;
  for (const [codeStr, resp] of Object.entries(responses)) {
    if (!/^2\d\d$/.test(codeStr)) continue;
    const code = Number(codeStr);
    if (code === 204 && !resp?.content) {
      return { status: 204, body: '' };
    }
    const media = resp?.content?.['application/json'] ?? (resp?.content ? Object.values<any>(resp.content)[0] : undefined);
    if (media) {
      if (media.examples && typeof media.examples === 'object') {
        const firstEx = Object.values<any>(media.examples).find((x) => x?.value !== undefined);
        if (firstEx) return { status: code, body: structuredClone(firstEx.value) };
      }
      if (media.example !== undefined) {
        return { status: code, body: structuredClone(media.example) };
      }
      if (media.schema) {
        return {
          status: code,
          body: synthesizeFromSchema(loaded.spec, media.schema),
        };
      }
    }
  }

  return {
    status: 200,
    body: {
      track_id: `${loaded.opId}_${Date.now().toString(36)}`,
      status: 0,
      errors: null,
      result: {},
    },
  };
}

function parsePerRequestOverride(
  headers: Record<string, string>,
  bodyMockToken: unknown
): { scenario?: string; delayMs?: number } {
  const lower: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = v;

  const scenario =
    (typeof bodyMockToken === 'string' && bodyMockToken.trim()) ||
    lower['x-mock-scenario']?.trim() ||
    undefined;
  const delayRaw = lower['x-mock-delay-ms'];
  const delayMs = delayRaw && !Number.isNaN(Number(delayRaw)) ? Number(delayRaw) : undefined;
  return { scenario, delayMs };
}

function buildRuleResponse(
  rule: MockRule,
  mergedRoot: Record<string, unknown>,
  vars: SpelEvalVariables
): { status: number; body: unknown; headers: Record<string, string> } {
  const status = Number(rule.httpcode ?? rule.statusCode ?? rule.status ?? 200);
  const body =
    rule.body !== undefined
      ? renderSpelTemplate(rule.body, mergedRoot, vars)
      : { status: status >= 200 && status < 300 ? 0 : 1 };
  const headers: Record<string, string> = {};
  if (rule.headers && typeof rule.headers === 'object') {
    for (const [k, v] of Object.entries(rule.headers)) {
      headers[k] = String(renderSpelTemplate(v, mergedRoot, vars) ?? '');
    }
  }
  return { status, body, headers };
}

export class VirtualMockServer {
  private originalOps: LoadedOpenApiOperation[];
  private editableRules = new Map<string, MockRule[]>();
  private ruleInspections = new Map<string, SpelRuleInspection[]>();
  private chaosOverrides = new Map<string, ChaosOverride>();
  private attemptCounters = new Map<string, number>();
  private logs: TrafficLogEntry[] = [];
  private validationMode: ValidationMode = 'WARN';
  private maskPiiInLogs = false;
  private maxLogs = 500;
  private logSeq = 0;
  private businessKeyFields: string[];
  /** Cap simulated delay in browser so tests stay snappy if desired, default true for interactive UX */
  public simulateDelayEnabled = true;

  constructor(
    externalOps: LoadedOpenApiOperation[],
    options?: {
      validationMode?: ValidationMode;
      maskPiiInLogs?: boolean;
      maxLogs?: number;
      businessKeyFields?: string[];
    }
  ) {
    this.originalOps = externalOps;
    this.validationMode = options?.validationMode ?? 'WARN';
    this.maskPiiInLogs = options?.maskPiiInLogs ?? false;
    this.maxLogs = options?.maxLogs ?? 500;
    this.businessKeyFields = options?.businessKeyFields ?? [];

    for (const op of externalOps) {
      const key = `${op.specFile}#${op.opId}`;
      const cloned = op.rules.map((r) => structuredClone(r));
      this.editableRules.set(key, cloned);
      this.recomputeInspections(key);
    }
  }

  private resolveBaseOperation(refOrOpId: string): LoadedOpenApiOperation | undefined {
    const trimmed = String(refOrOpId ?? '').trim();
    if (!trimmed) return undefined;
    if (trimmed.includes('#')) {
      const [rawSpec, rawOp] = trimmed.split('#', 2);
      const specPart = rawSpec.replace(/\\/g, '/').replace(/^\.\/+/, '').trim();
      const opPart = rawOp.trim();
      const exact = this.originalOps.find(
        (o) => o.opId === opPart && o.specFile === specPart
      );
      if (exact) return exact;
      const suffix = this.originalOps.find(
        (o) =>
          o.opId === opPart &&
          (o.specFile.endsWith(`/${specPart}`) || o.specFile.endsWith(specPart))
      );
      if (suffix) return suffix;
      return this.originalOps.find((o) => o.opId === opPart);
    }
    return this.originalOps.find((o) => o.opId === trimmed);
  }

  private storageKeyFor(refOrOpId: string): string {
    const base = this.resolveBaseOperation(refOrOpId);
    return base ? `${base.specFile}#${base.opId}` : refOrOpId;
  }

  private recomputeInspections(storageKey: string): void {
    const rules = this.editableRules.get(storageKey) ?? [];
    this.ruleInspections.set(
      storageKey,
      rules.map((r) => inspectSpelRule(String(r.when ?? '')))
    );
  }

  getValidationMode(): ValidationMode {
    return this.validationMode;
  }

  setValidationMode(mode: ValidationMode): void {
    this.validationMode = mode;
  }

  getMaskPiiInLogs(): boolean {
    return this.maskPiiInLogs;
  }

  setMaskPiiInLogs(mask: boolean): void {
    this.maskPiiInLogs = mask;
  }

  setMaxLogs(maxLogs: number): void {
    this.maxLogs = Math.max(10, Math.min(5000, maxLogs));
    if (this.logs.length > this.maxLogs) {
      this.logs.length = this.maxLogs;
    }
  }

  getExternalOps(): LoadedOpenApiOperation[] {
    return this.originalOps.map((op) => ({
      ...op,
      rules: this.editableRules.get(`${op.specFile}#${op.opId}`) ?? op.rules,
    }));
  }

  getOperation(refOrOpId: string): LoadedOpenApiOperation | undefined {
    const base = this.resolveBaseOperation(refOrOpId);
    if (!base) return undefined;
    const key = `${base.specFile}#${base.opId}`;
    return {
      ...base,
      rules: this.editableRules.get(key) ?? base.rules,
    };
  }

  getRulesForOp(refOrOpId: string): MockRule[] {
    return this.editableRules.get(this.storageKeyFor(refOrOpId)) ?? [];
  }

  getRuleInspections(refOrOpId: string): SpelRuleInspection[] {
    return this.ruleInspections.get(this.storageKeyFor(refOrOpId)) ?? [];
  }

  setRulesForOp(refOrOpId: string, nextRules: MockRule[]): void {
    const key = this.storageKeyFor(refOrOpId);
    this.editableRules.set(
      key,
      nextRules.map((r, idx) => ({
        ...structuredClone(r),
        id: r.id || `${refOrOpId}#custom-${idx}`,
        enabled: r.enabled !== false,
      }))
    );
    this.recomputeInspections(key);
  }

  resetRulesForOp(refOrOpId: string): void {
    const orig = this.resolveBaseOperation(refOrOpId);
    if (!orig) return;
    const key = `${orig.specFile}#${orig.opId}`;
    this.editableRules.set(
      key,
      orig.rules.map((r) => structuredClone(r))
    );
    this.recomputeInspections(key);
  }

  exportRulesAsYaml(opId: string): string {
    const rules = this.getRulesForOp(opId).map((r) => {
      const clean: Record<string, unknown> = {};
      if (r.name) clean.name = r.name;
      clean.when = r.when;
      clean.httpcode = Number(r.httpcode ?? r.statusCode ?? r.status ?? 200);
      if (r.delayMs && Number(r.delayMs) > 0) clean.delayMs = Number(r.delayMs);
      if (r.headers && Object.keys(r.headers).length > 0) clean.headers = r.headers;
      if (r.body !== undefined) clean.body = r.body;
      return clean;
    });
    return YAML.stringify(rules);
  }

  // ---- Chaos Overrides ----

  setChaosOverride(override: ChaosOverride): void {
    if (override.mode === 'NORMAL') {
      this.chaosOverrides.delete(override.key);
    } else {
      this.chaosOverrides.set(override.key, { ...override });
    }
  }

  clearChaosOverride(key: string): void {
    this.chaosOverrides.delete(key);
  }

  clearAllChaosOverrides(): void {
    this.chaosOverrides.clear();
  }

  listChaosOverrides(): ChaosOverride[] {
    return [...this.chaosOverrides.values()];
  }

  getEffectiveChaos(refOrOpId: string, methodPathKey: string): ChaosOverride | undefined {
    const key = this.storageKeyFor(refOrOpId);
    const base = this.resolveBaseOperation(refOrOpId);
    return (
      this.chaosOverrides.get(key) ??
      (base ? this.chaosOverrides.get(base.opId) : undefined) ??
      this.chaosOverrides.get(refOrOpId) ??
      this.chaosOverrides.get(methodPathKey) ??
      this.chaosOverrides.get('*')
    );
  }

  // ---- Attempt Counters ----

  nextAttempt(refOrOpId: string, bizKey?: string): number {
    const key = this.storageKeyFor(refOrOpId);
    const k = bizKey ? `${key}::${bizKey}` : key;
    const next = (this.attemptCounters.get(k) ?? 0) + 1;
    this.attemptCounters.set(k, next);
    return next;
  }

  getAttemptCount(refOrOpId: string): number {
    const key = this.storageKeyFor(refOrOpId);
    let total = 0;
    for (const [k, v] of this.attemptCounters.entries()) {
      if (k === key || k.startsWith(`${key}::`)) total += v;
    }
    return total;
  }

  resetAttemptCounters(): void {
    this.attemptCounters.clear();
  }

  // ---- Traffic Journal ----

  recordTraffic(entry: Omit<TrafficLogEntry, 'id' | 'timestamp'>): TrafficLogEntry {
    this.logSeq += 1;
    const raw: TrafficLogEntry = {
      ...entry,
      id: `log_${Date.now().toString(36)}_${this.logSeq}`,
      timestamp: new Date().toISOString(),
    };

    const stored: TrafficLogEntry = {
      ...raw,
      path: this.maskPiiInLogs ? maskUri(raw.path) : raw.path,
      requestHeaders: maskPiiObject(raw.requestHeaders, this.maskPiiInLogs) as
        | Record<string, string>
        | undefined,
      requestBody: maskPiiObject(raw.requestBody, this.maskPiiInLogs),
      pathParams: maskPiiObject(raw.pathParams, this.maskPiiInLogs) as
        | Record<string, string>
        | undefined,
      queryParams: maskPiiObject(raw.queryParams, this.maskPiiInLogs) as
        | Record<string, string>
        | undefined,
      responseBody: maskPiiObject(raw.responseBody, this.maskPiiInLogs),
    };

    this.logs.unshift(stored);
    if (this.logs.length > this.maxLogs) {
      this.logs.length = this.maxLogs;
    }
    return stored;
  }

  getLogs(): TrafficLogEntry[] {
    return this.logs;
  }

  getLogsByExecutionId(executionId: string): TrafficLogEntry[] {
    return this.logs.filter((l) => l.executionId === executionId).reverse();
  }

  clearLogs(): void {
    this.logs = [];
  }

  resetRuntimeState(): void {
    this.chaosOverrides.clear();
    this.attemptCounters.clear();
    this.logs = [];
  }

  /**
   * Execute an External Mock Operation with 100% seata-mock 4-tier priority:
   * 1. Global / Per-Operation Chaos Override
   * 2. Per-Request Override (X-Mock-Scenario / X-Mock-Delay-Ms / body.__mock)
   * 3. SpringEL Rule Chain (_mocks/*.rules.yaml)
   * 4. OpenAPI 3.0 2xx Example / Schema Fallback
   */
  async execute(opId: string, req: MockGatewayRequest): Promise<MockGatewayResponse> {
    const loaded = this.getOperation(opId);
    if (!loaded) {
      throw new Error(`External OpenAPI operation '${opId}' is not mounted`);
    }

    const started = performance.now();
    const cleanBody: Record<string, unknown> = { ...(req.body ?? {}) };
    const bodyMockToken = cleanBody.__mock;
    delete cleanBody.__mock;

    const headers = req.headers ?? {};
    const mergedRoot: Record<string, unknown> = {
      ...(req.queryParams ?? {}),
      ...(req.pathParams ?? {}),
      ...cleanBody,
    };

    // OpenAPI Request Contract Validation
    let validationWarnings: ValidationErrorItem[] = [];
    if (this.validationMode !== 'OFF') {
      const valRes = validateOpenApiRequest(
        loaded.spec,
        loaded.operation,
        cleanBody,
        req.pathParams,
        req.queryParams
      );
      validationWarnings = valRes.errors;
      if (!valRes.isValid && this.validationMode === 'STRICT') {
        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        const body = {
          track_id: `val_${Date.now().toString(36)}`,
          status: 1,
          errorType: 'VALIDATION_ERROR',
          message: 'OpenAPI 3.0 request contract validation failed (STRICT mode)',
          errors: valRes.errors,
        };
        const logEntry = this.recordTraffic({
          method: req.method,
          path: req.path,
          opId: loaded.opId,
          origin: req.origin ?? 'saga-internal',
          requestHeaders: headers,
          requestBody: cleanBody,
          pathParams: req.pathParams,
          queryParams: req.queryParams,
          responseStatus: 422,
          responseBody: body,
          matchedRuleIndex: null,
          latencyMs,
          validationWarnings,
          correlationId: req.correlationId,
          executionId: req.executionId,
          sagaMachineName: req.sagaMachineName,
          sagaStateName: req.sagaStateName,
        });
        return {
          status: 422,
          body,
          headers: {},
          matchedRuleIndex: null,
          latencyMs,
          validationWarnings,
          logEntry,
        };
      }
    }

    // Attempt counter keyed by opId + businessKey
    let rawBizKey: unknown;
    for (const f of this.businessKeyFields) {
      const v = cleanBody[f] ?? req.pathParams?.[f] ?? mergedRoot[f];
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        rawBizKey = v;
        break;
      }
    }
    if (rawBizKey === undefined) {
      const genericCandidates = [
        'businessKey',
        'sequenceNumber',
        'requestId',
        'orderId',
        'bookingId',
        'transactionId',
        'correlationId',
        'id',
      ];
      for (const f of genericCandidates) {
        const v = cleanBody[f] ?? req.pathParams?.[f] ?? req.queryParams?.[f] ?? mergedRoot[f];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          rawBizKey = v;
          break;
        }
      }
    }
    const bizKey =
      rawBizKey !== undefined && rawBizKey !== null && String(rawBizKey).trim() !== ''
        ? String(rawBizKey).trim()
        : undefined;
    const storageKey = `${loaded.specFile}#${loaded.opId}`;
    const attempt = this.nextAttempt(storageKey, bizKey);

    const vars: SpelEvalVariables = {
      path: req.pathParams ?? {},
      query: req.queryParams ?? {},
      headers,
      body: cleanBody,
      operationId: loaded.opId,
      method: req.method.toUpperCase(),
      attempt,
    };

    let extraDelayMs = 0;
    let finalRes: {
      status: number;
      body: unknown;
      headers: Record<string, string>;
      matchedRuleIndex: number | null;
      matchedRuleName?: string;
      overrideApplied?: string;
    } | null = null;

    // Tier 1: Global / Per-Operation Chaos Override
    const opKey = `${loaded.method} ${loaded.path}`;
    const activeChaos = this.getEffectiveChaos(storageKey, opKey);
    if (activeChaos && activeChaos.mode !== 'NORMAL') {
      if (activeChaos.delayMs && activeChaos.delayMs > 0) {
        extraDelayMs = Math.max(extraDelayMs, activeChaos.delayMs);
      }
      if (activeChaos.mode === 'FORCE_HTTP') {
        const code = activeChaos.httpCode ?? 500;
        const customBody =
          activeChaos.body !== undefined
            ? renderSpelTemplate(activeChaos.body, mergedRoot, vars)
            : undefined;
        finalRes = {
          status: code,
          body: customBody ?? {
            track_id: `chaos_${Date.now().toString(36)}`,
            status: code >= 400 ? 1 : 0,
            errorType: code >= 500 ? 'HTTP_5XX' : 'BUSINESS',
            errors: [
              {
                error_code: `MOCK_HTTP_${code}`,
                message: activeChaos.message ?? `Chaos override FORCE_HTTP (${code})`,
              },
            ],
            result: null,
          },
          headers: { 'X-Mock-Override': `FORCE_HTTP:${code}`, ...(activeChaos.headers ?? {}) },
          matchedRuleIndex: null,
          overrideApplied: `FORCE_HTTP:${code}`,
        };
      } else if (activeChaos.mode === 'FORCE_BUSINESS_FAIL') {
        const customBody =
          activeChaos.body !== undefined
            ? renderSpelTemplate(activeChaos.body, mergedRoot, vars)
            : undefined;
        finalRes = {
          status: activeChaos.httpCode ?? 200,
          body: customBody ?? {
            track_id: `chaos_biz_${Date.now().toString(36)}`,
            status: 1,
            errors: [
              {
                error_code: 'MOCK_BIZ_FAIL',
                message: activeChaos.message ?? `${loaded.opId} forced business failure`,
              },
            ],
            result: null,
          },
          headers: { 'X-Mock-Override': 'FORCE_BUSINESS_FAIL', ...(activeChaos.headers ?? {}) },
          matchedRuleIndex: null,
          overrideApplied: 'FORCE_BUSINESS_FAIL',
        };
      } else if (activeChaos.mode === 'FORCE_RULE') {
        const idx = activeChaos.ruleIndex ?? 0;
        const targetRule = loaded.rules[idx];
        if (targetRule) {
          const built = buildRuleResponse(targetRule, mergedRoot, vars);
          if (targetRule.delayMs && Number(targetRule.delayMs) > 0) {
            extraDelayMs = Math.max(extraDelayMs, Number(targetRule.delayMs));
          }
          finalRes = {
            ...built,
            matchedRuleIndex: idx,
            matchedRuleName: targetRule.name,
            overrideApplied: `FORCE_RULE:${idx}`,
          };
        }
      } else if (activeChaos.mode === 'FORCE_DELAY') {
        extraDelayMs = Math.max(extraDelayMs, activeChaos.delayMs ?? 1500);
      }
    }

    // Tier 2: Per-Request Override
    const perReq = parsePerRequestOverride(headers, bodyMockToken);
    if (perReq.delayMs && perReq.delayMs > 0) {
      extraDelayMs = Math.max(extraDelayMs, perReq.delayMs);
    }
    if (!finalRes && perReq.scenario) {
      const token = perReq.scenario.trim();
      const lowerToken = token.toLowerCase();
      if (lowerToken === '500' || lowerToken.startsWith('http:')) {
        const code = lowerToken === '500' ? 500 : Number(lowerToken.slice(5)) || 500;
        finalRes = {
          status: code,
          body: {
            track_id: `req_chaos_${Date.now().toString(36)}`,
            status: code >= 400 ? 1 : 0,
            errorType: code >= 500 ? 'HTTP_5XX' : 'BUSINESS',
            errors: [{ error_code: `HTTP_${code}`, message: `Per-request override ${token}` }],
            result: null,
          },
          headers: { 'X-Mock-Override': token },
          matchedRuleIndex: null,
          overrideApplied: token,
        };
      } else if (lowerToken === 'transport') {
        finalRes = {
          status: 500,
          body: {
            track_id: `req_transport_${Date.now().toString(36)}`,
            status: 1,
            errorType: 'TRANSPORT',
            errors: [{ error_code: 'MOCK_500', message: 'Simulated transport error / host timeout' }],
            result: null,
          },
          headers: { 'X-Mock-Override': 'transport' },
          matchedRuleIndex: null,
          overrideApplied: 'transport',
        };
      } else if (lowerToken === 'business') {
        finalRes = {
          status: 200,
          body: {
            track_id: `req_biz_${Date.now().toString(36)}`,
            status: 1,
            errors: [{ error_code: 'E0403', message: `${loaded.opId} business rejected (override)` }],
            result: null,
          },
          headers: { 'X-Mock-Override': 'business' },
          matchedRuleIndex: null,
          overrideApplied: 'business',
        };
      } else if (lowerToken === 'success') {
        const fb = defaultFallbackResponse(loaded);
        finalRes = {
          status: fb.status,
          body: fb.body,
          headers: { 'X-Mock-Override': 'success' },
          matchedRuleIndex: null,
          overrideApplied: 'success',
        };
      } else if (lowerToken.startsWith('rule:')) {
        const idx = Number(lowerToken.slice(5));
        const targetRule = loaded.rules[idx];
        if (targetRule) {
          const built = buildRuleResponse(targetRule, mergedRoot, vars);
          finalRes = {
            ...built,
            matchedRuleIndex: idx,
            matchedRuleName: targetRule.name,
            overrideApplied: token,
          };
        }
      }
    }

    // Tier 3: SpringEL Rule Chain
    if (!finalRes) {
      for (let i = 0; i < loaded.rules.length; i += 1) {
        const rule = loaded.rules[i];
        if (!rule || rule.enabled === false || !rule.when) continue;
        try {
          if (evalSpelBoolean(String(rule.when), mergedRoot, vars)) {
            if (rule.delayMs && Number(rule.delayMs) > 0) {
              extraDelayMs = Math.max(extraDelayMs, Number(rule.delayMs));
            }
            const built = buildRuleResponse(rule, mergedRoot, vars);
            finalRes = {
              ...built,
              matchedRuleIndex: i,
              matchedRuleName: rule.name,
              overrideApplied: activeChaos?.mode === 'FORCE_DELAY' ? `FORCE_DELAY:${extraDelayMs}ms` : undefined,
            };
            break;
          }
        } catch {
          // Rule syntax/eval error; continue to next rule
        }
      }
    }

    // Tier 4: OpenAPI 2xx Example / Schema Fallback
    if (!finalRes) {
      const fb = defaultFallbackResponse(loaded);
      finalRes = {
        status: fb.status,
        body: fb.body,
        headers: {},
        matchedRuleIndex: null,
        overrideApplied: activeChaos?.mode === 'FORCE_DELAY' ? `FORCE_DELAY:${extraDelayMs}ms` : undefined,
      };
    }

    if (this.simulateDelayEnabled && extraDelayMs > 0) {
      await sleep(Math.min(extraDelayMs, 10_000));
    }

    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const logEntry = this.recordTraffic({
      method: req.method,
      path: req.path,
      opId: loaded.opId,
      origin: req.origin ?? 'saga-internal',
      requestHeaders: headers,
      requestBody: cleanBody,
      pathParams: req.pathParams,
      queryParams: req.queryParams,
      responseStatus: finalRes.status,
      responseBody: finalRes.body,
      responseHeaders: finalRes.headers,
      matchedRuleIndex: finalRes.matchedRuleIndex,
      matchedRuleName: finalRes.matchedRuleName,
      overrideApplied: finalRes.overrideApplied,
      latencyMs,
      validationWarnings,
      correlationId: req.correlationId,
      executionId: req.executionId,
      sagaMachineName: req.sagaMachineName,
      sagaStateName: req.sagaStateName,
    });

    return {
      ...finalRes,
      latencyMs,
      validationWarnings,
      logEntry,
    };
  }

  /**
   * Evaluate every rule in an operation without mutating attempt counters or traffic logs,
   * returning full AST `explain()` traces and rendered previews.
   */
  dryRun(
    opId: string,
    payload: Record<string, unknown>,
    options?: {
      pathParams?: Record<string, string>;
      queryParams?: Record<string, string>;
      headers?: Record<string, string>;
      adHocSpel?: string;
    }
  ): {
    results: DryRunRuleResult[];
    winningIndex: number | null;
    validationWarnings: ValidationErrorItem[];
    adHocResult?: { value: unknown; booleanValue: boolean; trace: ReturnType<typeof explainSpel>['trace']; error?: string };
  } {
    const loaded = this.getOperation(opId);
    if (!loaded) {
      return { results: [], winningIndex: null, validationWarnings: [] };
    }

    const mergedRoot: Record<string, unknown> = {
      ...(options?.queryParams ?? {}),
      ...(options?.pathParams ?? {}),
      ...(payload ?? {}),
    };
    const vars: SpelEvalVariables = {
      path: options?.pathParams ?? {},
      query: options?.queryParams ?? {},
      headers: options?.headers ?? {},
      body: payload ?? {},
      operationId: loaded.opId,
      method: loaded.method,
      attempt: 1,
    };

    const valRes = validateOpenApiRequest(
      loaded.spec,
      loaded.operation,
      payload ?? {},
      options?.pathParams,
      options?.queryParams
    );

    const results: DryRunRuleResult[] = [];
    let winningIndex: number | null = null;

    loaded.rules.forEach((rule, index) => {
      const httpcode = Number(rule.httpcode ?? rule.statusCode ?? rule.status ?? 200);
      const delayMs = Number(rule.delayMs ?? 0);
      if (rule.enabled === false) {
        results.push({
          index,
          ruleId: rule.id,
          name: rule.name,
          when: String(rule.when ?? ''),
          enabled: false,
          status: 'DISABLED',
          httpcode,
          delayMs,
        });
        return;
      }

      const explained = explainSpel(String(rule.when ?? ''), mergedRoot, vars);
      if (explained.error) {
        results.push({
          index,
          ruleId: rule.id,
          name: rule.name,
          when: String(rule.when ?? ''),
          enabled: true,
          status: 'ERROR',
          httpcode,
          delayMs,
          error: explained.error,
          explainTrace: explained.trace,
        });
        return;
      }

      const matched = explained.booleanValue;
      if (matched && winningIndex === null) {
        winningIndex = index;
      }
      const built = matched ? buildRuleResponse(rule, mergedRoot, vars) : undefined;
      results.push({
        index,
        ruleId: rule.id,
        name: rule.name,
        when: String(rule.when ?? ''),
        enabled: true,
        status: matched ? 'MATCHED' : 'MISS',
        httpcode,
        delayMs,
        renderedBody: built?.body,
        explainTrace: explained.trace,
      });
    });

    const adHocResult =
      options?.adHocSpel && options.adHocSpel.trim()
        ? explainSpel(options.adHocSpel.trim(), mergedRoot, vars)
        : undefined;

    return {
      results,
      winningIndex,
      validationWarnings: valRes.errors,
      adHocResult,
    };
  }

  // ---- Live Server Two-Way Sync Helpers ----

  exportEditableRulesMap(): Record<string, MockRule[]> {
    const out: Record<string, MockRule[]> = {};
    for (const [k, rules] of this.editableRules.entries()) {
      out[k] = rules.map((r) => structuredClone(r));
    }
    return out;
  }

  importEditableRulesMap(rulesByKey: Record<string, MockRule[]>): void {
    for (const [key, rules] of Object.entries(rulesByKey)) {
      if (Array.isArray(rules)) {
        this.setRulesForOp(key, rules);
      }
    }
  }

  mergeExternalTrafficLogs(entries: TrafficLogEntry[]): number {
    if (!Array.isArray(entries) || entries.length === 0) return 0;
    const existingIds = new Set(this.logs.map((l) => l.id));
    let added = 0;
    // Incoming logs are newest-first; merge new ones and sort newest-first by timestamp
    for (const entry of entries) {
      if (!entry?.id || existingIds.has(entry.id)) continue;
      this.logs.push(structuredClone(entry));
      existingIds.add(entry.id);
      added += 1;
    }
    if (added > 0) {
      this.logs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      if (this.logs.length > this.maxLogs) {
        this.logs.length = this.maxLogs;
      }
    }
    return added;
  }
}

export function buildCurlSnippet(
  shell: 'bash' | 'cmd' | 'powershell',
  req: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: unknown;
  }
): string {
  const method = req.method.toUpperCase();
  const hasBody = !['GET', 'HEAD', 'OPTIONS'].includes(method) && req.body !== undefined;
  const bodyJson = hasBody ? JSON.stringify(req.body) : '';
  const headers: Record<string, string> = {
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    ...(req.headers ?? {}),
  };

  if (shell === 'cmd') {
    const parts = [`curl -i -X ${method} "${req.url}"`];
    for (const [k, v] of Object.entries(headers)) {
      parts.push(`  -H "${k}: ${v.replace(/"/g, '\\"')}"`);
    }
    if (hasBody) {
      parts.push(`  -d "${bodyJson.replace(/"/g, '\\"')}"`);
    }
    return parts.join(' ^\n');
  }

  if (shell === 'powershell') {
    const parts = [`curl.exe -i -X ${method} "${req.url}"`];
    for (const [k, v] of Object.entries(headers)) {
      parts.push(`  -H "${k}: ${v.replace(/"/g, '`"')}"`);
    }
    if (hasBody) {
      parts.push(`  -d '${bodyJson.replace(/'/g, "''")}'`);
    }
    return parts.join(' `\n');
  }

  const parts = [`curl -i -X ${method} '${req.url}'`];
  for (const [k, v] of Object.entries(headers)) {
    parts.push(`  -H '${k}: ${v.replace(/'/g, "'\\''")}'`);
  }
  if (hasBody) {
    parts.push(`  -d '${bodyJson.replace(/'/g, "'\\''")}'`);
  }
  return parts.join(' \\\n');
}
