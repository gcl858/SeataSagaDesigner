import { generateUuid } from './spelEngine';
import type {
  BusinessLockEntry,
  ExceptionCaseRecord,
  ExecutionStatusCode,
  L2RejectedRecord,
  L3StepJournalEntry,
  OpsAlertRecord,
  ProjectStateStoreSnapshot,
  ReconciliationProfile,
  ReconciliationRow,
  SagaInstanceRecord,
  ValidationErrorItem,
} from './types';

export interface CachedIdempotencyEntry {
  reqHash: string;
  httpCode: number;
  body: unknown;
  expiresAt: number;
}

export class BoundedIdempotencyCache {
  private map = new Map<string, CachedIdempotencyEntry>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries = 2000, ttlMs = 24 * 60 * 60 * 1000) {
    this.maxEntries = Math.max(10, maxEntries);
    this.ttlMs = Math.max(1000, ttlMs);
  }

  get(key: string): CachedIdempotencyEntry | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  set(key: string, val: { reqHash: string; httpCode: number; body: unknown }): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, {
      ...val,
      expiresAt: Date.now() + this.ttlMs,
    });
  }

  clear(): void {
    this.map.clear();
  }
}

const RESERVED_INTERNAL_KEYS = new Set([
  '_preflight_validated',
  '_business_key_',
  '_seata_internal_',
]);

/**
 * Pure isomorphic canonical hash (FNV-1a 64-bit hex pair) for idempotency payload comparison.
 */
export function computeCanonicalPayloadHash(obj: Record<string, unknown>): string {
  const canonical = (val: unknown): unknown => {
    if (val === null || val === undefined || typeof val !== 'object') return val;
    if (Array.isArray(val)) return val.map(canonical);
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      if (RESERVED_INTERNAL_KEYS.has(k)) continue;
      sorted[k] = canonical((val as Record<string, unknown>)[k]);
    }
    return sorted;
  };
  const str = JSON.stringify(canonical(obj));
  let h1 = 0x811c9dc5;
  let h2 = 0xdeadbeef;
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export class ProjectStateStore {
  public readonly instances: SagaInstanceRecord[] = [];
  public readonly stepJournals: L3StepJournalEntry[] = [];
  public readonly rejectedRecords: L2RejectedRecord[] = [];
  public readonly locks = new Map<string, BusinessLockEntry>();
  public readonly alerts: OpsAlertRecord[] = [];
  public readonly exceptionCases: ExceptionCaseRecord[] = [];
  public readonly idempotencyCache = new BoundedIdempotencyCache();
  public readonly inFlightKeys = new Set<string>();
  private cancelledKeys = new Set<string>();
  private caseSeq = 0;

  reset(): void {
    this.instances.length = 0;
    this.stepJournals.length = 0;
    this.rejectedRecords.length = 0;
    this.locks.clear();
    this.alerts.length = 0;
    this.exceptionCases.length = 0;
    this.idempotencyCache.clear();
    this.inFlightKeys.clear();
    this.cancelledKeys.clear();
    this.caseSeq = 0;
  }

  // ---- Instances (L1) ----

  recordInstanceStarted(params: {
    machineName: string;
    businessKey: string | null;
    parentId: string | null;
    correlationId: string | null;
    startParams: Record<string, unknown>;
  }): SagaInstanceRecord {
    const rec: SagaInstanceRecord = {
      id: `inst_${generateUuid().slice(0, 8)}`,
      machineName: params.machineName,
      businessKey: params.businessKey,
      parentId: params.parentId,
      correlationId: params.correlationId,
      status: 'RU',
      compensationStatus: null,
      isRunning: true,
      startedAt: new Date().toISOString(),
      endedAt: null,
      durationMs: 0,
      startParams: structuredClone(params.startParams),
      endParams: {},
      context: structuredClone(params.startParams),
    };
    this.instances.unshift(rec);
    return rec;
  }

  getInstance(instanceId: string): SagaInstanceRecord | undefined {
    return this.instances.find((i) => i.id === instanceId);
  }

  listInstances(): SagaInstanceRecord[] {
    return this.instances;
  }

  listRootInstances(): SagaInstanceRecord[] {
    return this.instances.filter((i) => i.parentId === null);
  }

  findLatestByBusinessKey(machineName: string, businessKey: string): SagaInstanceRecord | undefined {
    const bk = businessKey.trim();
    if (!bk) return undefined;
    return this.instances.find(
      (i) => i.machineName === machineName && i.businessKey === bk && i.parentId === null
    );
  }

  // ---- L2 Rejected (Pre-Flight 400) ----

  recordRejected(params: {
    workflowId: string;
    businessKey: string | null;
    correlationId: string | null;
    inputData: Record<string, unknown>;
    errors: ValidationErrorItem[];
    httpCode: number;
    errorCode: string;
    message: string;
  }): L2RejectedRecord {
    const rec: L2RejectedRecord = {
      id: `rej_${generateUuid().slice(0, 8)}`,
      ...params,
      inputData: structuredClone(params.inputData),
      timestamp: new Date().toISOString(),
    };
    this.rejectedRecords.unshift(rec);
    return rec;
  }

  // ---- L3 Step Journal ----

  appendStepJournal(entry: Omit<L3StepJournalEntry, 'id' | 'timestamp'>): L3StepJournalEntry {
    const rec: L3StepJournalEntry = {
      ...entry,
      id: `step_${generateUuid().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
    };
    this.stepJournals.push(rec);
    return rec;
  }

  getStepsByBusinessKey(businessKey: string): L3StepJournalEntry[] {
    return this.stepJournals.filter((s) => s.businessKey === businessKey);
  }

  getStepsByCorrelationId(correlationId: string): L3StepJournalEntry[] {
    return this.stepJournals.filter((s) => s.correlationId === correlationId);
  }

  getStepsByInstanceId(instanceId: string): L3StepJournalEntry[] {
    return this.stepJournals.filter((s) => s.instanceId === instanceId);
  }

  // ---- Business Locks ----

  acquireLock(
    workflowId: string,
    lockType: string,
    targetKey: string,
    businessKey: string,
    ownerSeq: string
  ): { acquired: boolean; reason?: string; message?: string; lockScope?: string; lockKey?: string } {
    const wfId = workflowId.trim();
    const scope = lockType.trim();
    const keyStr = targetKey.trim();
    const holderBk = (ownerSeq || businessKey || '').trim();
    if (!wfId || !scope || !keyStr) {
      return { acquired: false, reason: 'INVALID_LOCK_PARAMS' };
    }
    const key = `${wfId}:${scope}:${keyStr}`;
    if (this.locks.has(key)) {
      return {
        acquired: false,
        reason: 'LOCK_HELD',
        message: '目標業務鍵已有進行中或已完成之相同作業，禁止重複操作',
      };
    }
    const now = new Date().toISOString();
    this.locks.set(key, {
      key,
      workflowId: wfId,
      lockType: scope,
      targetKey: keyStr,
      businessKey: holderBk,
      ownerSeq: holderBk,
      status: 'LOCKED',
      createdAt: now,
      updatedAt: now,
    });
    return { acquired: true, lockScope: scope, lockKey: keyStr };
  }

  commitLock(workflowId: string, lockType: string, targetKey: string, ownerSeq: string): boolean {
    const key = `${workflowId.trim()}:${lockType.trim()}:${targetKey.trim()}`;
    const existing = this.locks.get(key);
    if (!existing || existing.ownerSeq !== ownerSeq.trim()) return false;
    existing.status = 'COMMITTED';
    existing.updatedAt = new Date().toISOString();
    if (lockType.trim().toUpperCase() === 'CANCEL') {
      this.cancelledKeys.add(`${workflowId.trim()}:${targetKey.trim()}`);
    }
    return true;
  }

  releaseLock(workflowId: string, lockType: string, targetKey: string, ownerSeq: string): boolean {
    const key = `${workflowId.trim()}:${lockType.trim()}:${targetKey.trim()}`;
    const existing = this.locks.get(key);
    if (!existing || existing.status !== 'LOCKED' || existing.ownerSeq !== ownerSeq.trim()) {
      return false;
    }
    this.locks.delete(key);
    return true;
  }

  releaseLocksByHolder(holderBusinessKey: string): number {
    const holder = holderBusinessKey.trim();
    let count = 0;
    for (const [k, v] of this.locks.entries()) {
      if (v.status === 'LOCKED' && v.ownerSeq === holder) {
        this.locks.delete(k);
        count += 1;
      }
    }
    return count;
  }

  isBusinessLocked(workflowId: string, lockType: string, targetKey: string): boolean {
    const key = `${workflowId.trim()}:${lockType.trim()}:${targetKey.trim()}`;
    return this.locks.has(key);
  }

  getLock(workflowId: string, lockType: string, targetKey: string): BusinessLockEntry | undefined {
    return this.locks.get(`${workflowId.trim()}:${lockType.trim()}:${targetKey.trim()}`);
  }

  forceReleaseLock(keyOrWorkflowId: string, lockType?: string, targetKey?: string): boolean {
    const key =
      lockType !== undefined && targetKey !== undefined
        ? `${keyOrWorkflowId.trim()}:${lockType.trim()}:${targetKey.trim()}`
        : keyOrWorkflowId;
    return this.locks.delete(key);
  }

  hasBeenCancelled(workflowId: string, targetKey: string): boolean {
    return (
      this.cancelledKeys.has(`${workflowId.trim()}:${targetKey.trim()}`) ||
      this.locks.has(`${workflowId.trim()}:CANCEL:${targetKey.trim()}`)
    );
  }

  // ---- Alerts & Four-Eyes Exception Cases ----

  recordAlertAndCase(params: {
    workflowId: string;
    businessKey: string;
    sequenceNumber: string;
    finalStatus: string;
    message: string;
    extra?: unknown;
  }): { alert: OpsAlertRecord; exceptionCase: ExceptionCaseRecord } {
    const fsUpper = String(params.finalStatus ?? '').toUpperCase();
    const severity: 'P0' | 'P1' | 'P2' =
      /ROLLBACK_FAIL|COMPENSAT.*FAIL|CRITICAL|FATAL/.test(fsUpper)
        ? 'P0'
        : /RECONCIL|TIMEOUT|MANUAL|REVIEW|UNKNOWN/.test(fsUpper)
          ? 'P1'
          : 'P2';
    const now = new Date().toISOString();
    const alert: OpsAlertRecord = {
      id: `alert_${generateUuid().slice(0, 8)}`,
      workflowId: params.workflowId,
      businessKey: params.businessKey,
      sequenceNumber: params.sequenceNumber,
      finalStatus: params.finalStatus,
      severity,
      message: params.message,
      extra: params.extra,
      createdAt: now,
    };
    this.alerts.unshift(alert);

    const existingCase = this.exceptionCases.find(
      (c) =>
        c.workflowId === params.workflowId &&
        c.businessKey === params.businessKey &&
        c.status !== 'RESOLVED'
    );
    if (existingCase) {
      return { alert, exceptionCase: existingCase };
    }

    this.caseSeq += 1;
    const exceptionCase: ExceptionCaseRecord = {
      id: `CASE-${String(this.caseSeq).padStart(4, '0')}`,
      workflowId: params.workflowId,
      businessKey: params.businessKey,
      sequenceNumber: params.sequenceNumber,
      finalStatus: params.finalStatus,
      severity,
      status: 'OPEN',
      message: params.message,
      createdAt: now,
      updatedAt: now,
      history: [
        {
          timestamp: now,
          actor: 'system',
          action: 'CASE_OPENED',
          note: `${params.finalStatus}: ${params.message}`,
        },
      ],
    };
    this.exceptionCases.unshift(exceptionCase);
    return { alert, exceptionCase };
  }

  proposeExceptionCaseAction(
    caseId: string,
    makerId: string,
    action: 'COMPENSATE' | 'FORWARD' | 'MANUAL_CLOSE',
    note?: string
  ): { ok: boolean; error?: string; record?: ExceptionCaseRecord } {
    const rec = this.exceptionCases.find((c) => c.id === caseId || c.businessKey === caseId);
    if (!rec) return { ok: false, error: `Exception case '${caseId}' not found` };
    if (rec.status !== 'OPEN' && rec.status !== 'REJECTED') {
      return { ok: false, error: `Case '${rec.id}' is in status '${rec.status}' and cannot be proposed` };
    }
    const cleanMaker = makerId.trim();
    if (!cleanMaker) return { ok: false, error: 'Maker operator ID is required' };
    const now = new Date().toISOString();
    rec.status = 'PENDING_APPROVAL';
    rec.proposedAction = action;
    rec.makerId = cleanMaker;
    rec.makerNote = note;
    rec.updatedAt = now;
    rec.history.push({
      timestamp: now,
      actor: cleanMaker,
      action: `PROPOSE_${action}`,
      note,
    });
    return { ok: true, record: rec };
  }

  decideExceptionCase(
    caseId: string,
    checkerId: string,
    decision: 'APPROVE' | 'REJECT',
    note?: string
  ): { ok: boolean; error?: string; record?: ExceptionCaseRecord } {
    const rec = this.exceptionCases.find((c) => c.id === caseId || c.businessKey === caseId);
    if (!rec) return { ok: false, error: `Exception case '${caseId}' not found` };
    if (rec.status !== 'PENDING_APPROVAL') {
      return { ok: false, error: `Case '${rec.id}' is not pending approval (${rec.status})` };
    }
    const cleanChecker = checkerId.trim();
    if (!cleanChecker) return { ok: false, error: 'Checker operator ID is required' };
    if (rec.makerId && rec.makerId.toLowerCase() === cleanChecker.toLowerCase()) {
      return {
        ok: false,
        error: `Four-Eyes violation: checker '${cleanChecker}' cannot be the same as maker '${rec.makerId}'`,
      };
    }
    const now = new Date().toISOString();
    rec.checkerId = cleanChecker;
    rec.checkerNote = note;
    rec.status = decision === 'APPROVE' ? 'RESOLVED' : 'REJECTED';
    rec.updatedAt = now;
    rec.history.push({
      timestamp: now,
      actor: cleanChecker,
      action: decision === 'APPROVE' ? `APPROVED_${rec.proposedAction ?? 'RESOLVE'}` : 'REJECTED',
      note,
    });
    return { ok: true, record: rec };
  }

  // ---- Reconciliation View ----

  buildReconciliationRows(profiles: ReconciliationProfile[]): ReconciliationRow[] {
    const primaryProfile = profiles[0];
    const rows: ReconciliationRow[] = [];

    // Determine dynamic summary column keys from reconciliation profile or observed startParams
    const summaryKeys = new Set<string>();
    if (primaryProfile) {
      for (const host of primaryProfile.hosts) {
        if (host.amountColumn) summaryKeys.add(host.amountColumn);
      }
    }

    for (const inst of this.listRootInstances()) {
      for (const [k, v] of Object.entries(inst.startParams)) {
        if (summaryKeys.size >= 4) break;
        if (k.startsWith('_') || k === primaryProfile?.businessKeyField) continue;
        if (typeof v === 'string' || typeof v === 'number') {
          summaryKeys.add(k);
        }
      }
    }

    const orderedSummaryKeys = [...summaryKeys].slice(0, 4);

    for (const inst of this.listRootInstances()) {
      const wfData = (inst.endParams?.workflowdata ?? inst.endParams ?? inst.context) as Record<
        string,
        unknown
      >;
      const bk = inst.businessKey || inst.id;
      const steps = this.stepJournals.filter(
        (s) => s.businessKey === bk || s.instanceId === inst.id
      );
      const hostStatuses: Record<string, string> = {};

      if (primaryProfile && primaryProfile.hosts.length > 0) {
        const stopTokens = new Set(['host', 'service', 'api', 'system', 'gateway', 'client', 'server']);
        for (const host of primaryProfile.hosts) {
          // Match generically by splitting hostId + label into lowercase tokens (ignoring generic filler words)
          const rawTokens = `${host.hostId} ${host.label ?? ''}`
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter((t) => t.length >= 3);
          const specificTokens = rawTokens.filter((t) => !stopTokens.has(t));
          const tokens = specificTokens.length > 0 ? specificTokens : rawTokens;
          const matching = steps.filter((s) => {
            const haystack = `${s.stepName} ${s.externalOpId ?? ''}`.toLowerCase();
            return tokens.some((tok) => haystack.includes(tok));
          });
          const last = matching[matching.length - 1];
          if (!last) {
            hostStatuses[host.hostId] = 'NOT_CALLED';
          } else if (last.phase === 'compensation') {
            hostStatuses[host.hostId] = last.status === 'COMMITTED' ? 'ROLLED_BACK' : 'ROLLBACK_FAILED';
          } else {
            hostStatuses[host.hostId] = last.status === 'COMMITTED' ? 'SUCCESS' : last.status;
          }
        }
      }

      const summaryFields: Record<string, string> = {};
      for (const key of orderedSummaryKeys) {
        const val = inst.startParams[key];
        summaryFields[key] = val === undefined || val === null ? '' : String(val);
      }

      rows.push({
        businessKey: bk,
        workflowId: inst.machineName,
        finalStatus: String(wfData?.finalStatus ?? inst.context.finalStatus ?? inst.status),
        engineStatus: inst.status,
        correlationId: inst.correlationId ?? '',
        summaryFields,
        hostStatuses,
        hasCompensation: steps.some((s) => s.phase === 'compensation'),
        hasExceptionCase: this.exceptionCases.some((c) => c.businessKey === bk),
        timestamp: inst.startedAt,
      });
    }

    return rows;
  }

  exportReconciliationCsv(profiles: ReconciliationProfile[]): string {
    const rows = this.buildReconciliationRows(profiles);
    const hostIds = profiles[0]?.hosts.map((h) => h.hostId) ?? [];
    const summaryKeys = rows[0] ? Object.keys(rows[0].summaryFields) : [];
    const header = [
      'businessKey',
      'workflowId',
      'finalStatus',
      'engineStatus',
      ...summaryKeys,
      'correlationId',
      ...hostIds,
      'hasCompensation',
      'hasExceptionCase',
      'timestamp',
    ];
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      header.map(esc).join(','),
      ...rows.map((r) =>
        [
          r.businessKey,
          r.workflowId,
          r.finalStatus,
          r.engineStatus,
          ...summaryKeys.map((k) => r.summaryFields[k] ?? ''),
          r.correlationId,
          ...hostIds.map((h) => r.hostStatuses[h] ?? ''),
          r.hasCompensation,
          r.hasExceptionCase,
          r.timestamp,
        ]
          .map(esc)
          .join(',')
      ),
    ];
    return `\uFEFF${lines.join('\r\n')}`;
  }

  // ---- Live Server Two-Way Sync Helpers ----

  exportSnapshot(): ProjectStateStoreSnapshot {
    return {
      instances: structuredClone(this.instances),
      stepJournals: structuredClone(this.stepJournals),
      rejectedRecords: structuredClone(this.rejectedRecords),
      locks: structuredClone([...this.locks.values()]),
      alerts: structuredClone(this.alerts),
      exceptionCases: structuredClone(this.exceptionCases),
    };
  }

  mergeSnapshot(snapshot: ProjectStateStoreSnapshot): boolean {
    let changed = false;

    const instIndexById = new Map(this.instances.map((inst, idx) => [inst.id, idx]));
    for (const incoming of snapshot.instances ?? []) {
      const idx = instIndexById.get(incoming.id);
      if (idx === undefined) {
        this.instances.push(structuredClone(incoming));
        instIndexById.set(incoming.id, this.instances.length - 1);
        changed = true;
      } else {
        const cur = this.instances[idx];
        if (
          cur.status !== incoming.status ||
          cur.isRunning !== incoming.isRunning ||
          cur.endedAt !== incoming.endedAt ||
          cur.compensationStatus !== incoming.compensationStatus
        ) {
          this.instances[idx] = structuredClone(incoming);
          changed = true;
        }
      }
    }

    const stepIds = new Set(this.stepJournals.map((s) => s.id));
    for (const s of snapshot.stepJournals ?? []) {
      if (!stepIds.has(s.id)) {
        this.stepJournals.push(structuredClone(s));
        stepIds.add(s.id);
        changed = true;
      }
    }

    const rejIds = new Set(this.rejectedRecords.map((r) => r.id));
    for (const r of snapshot.rejectedRecords ?? []) {
      if (!rejIds.has(r.id)) {
        this.rejectedRecords.push(structuredClone(r));
        rejIds.add(r.id);
        changed = true;
      }
    }

    for (const lk of snapshot.locks ?? []) {
      const prev = this.locks.get(lk.key);
      if (!prev || prev.status !== lk.status || prev.updatedAt !== lk.updatedAt) {
        this.locks.set(lk.key, structuredClone(lk));
        changed = true;
      }
    }

    const alertIds = new Set(this.alerts.map((a) => a.id));
    for (const a of snapshot.alerts ?? []) {
      if (!alertIds.has(a.id)) {
        this.alerts.push(structuredClone(a));
        alertIds.add(a.id);
        changed = true;
      }
    }

    const caseIdxById = new Map(this.exceptionCases.map((c, idx) => [c.id, idx]));
    for (const c of snapshot.exceptionCases ?? []) {
      const idx = caseIdxById.get(c.id);
      if (idx === undefined) {
        this.exceptionCases.push(structuredClone(c));
        caseIdxById.set(c.id, this.exceptionCases.length - 1);
        changed = true;
      } else if (
        this.exceptionCases[idx].status !== c.status ||
        this.exceptionCases[idx].updatedAt !== c.updatedAt
      ) {
        this.exceptionCases[idx] = structuredClone(c);
        changed = true;
      }
    }

    return changed;
  }
}
