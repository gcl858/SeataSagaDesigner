import type { SimulationStep } from '../saga/types';
import type {
  EntryExecutionOrigin,
  EntryExecutionResponse,
  EntryExecutionScenarioMeta,
  ExecutionDiffReport,
  ExecutionHistoryEntry,
  ExecutionHistorySnapshotFile,
  ExternalCallDiffRow,
  StepPathDiffRow,
  StructuredDiffEntry,
} from './types';

export const DEFAULT_MAX_UNPINNED_HISTORY = 150;
export const HISTORY_SNAPSHOT_SCHEMA_VERSION = 1;

const IDB_DB_NAME = 'seata-saga-sim-history-v1';
const IDB_STORE_NAME = 'project_histories';
const FALLBACK_LS_PREFIX = 'seata_saga_sim_history_v1:';
const FALLBACK_LS_MAX_ENTRIES = 35;

export interface ParsedSnapshotValidationResult {
  ok: boolean;
  error?: string;
  snapshot?: ExecutionHistorySnapshotFile;
  warning?: string;
}

export interface SnapshotImportResult {
  added: number;
  updated: number;
  skipped: number;
  total: number;
}

export function buildProjectHistoryStorageKey(projectId: string, sourceLabel?: string): string {
  const cleanId = (projectId || 'default-project').trim();
  const cleanLabel = (sourceLabel || '').trim();
  if (!cleanLabel || cleanLabel === cleanId) return cleanId;
  return `${cleanId}::${cleanLabel}`;
}

function extractFinalStatus(exec: EntryExecutionResponse): string {
  const body = exec.responseBody;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const rec = body as Record<string, unknown>;
    if (typeof rec.finalStatus === 'string' && rec.finalStatus.trim()) {
      return rec.finalStatus.trim();
    }
    if (typeof rec.status === 'string' && rec.status.trim()) {
      return rec.status.trim();
    }
  }
  if (exec.simulationResult?.finalStatus) {
    return exec.simulationResult.finalStatus;
  }
  return `HTTP_${exec.httpStatus}`;
}

export function deriveHistorySummary(exec: EntryExecutionResponse): {
  finalStatus: string;
  engineStatus?: string;
  spelErrorCount: number;
  stepCount: number;
  hasError: boolean;
  hasCompensation: boolean;
  hasSimulationTrace: boolean;
} {
  const sim = exec.simulationResult;
  const finalStatus = extractFinalStatus(exec);
  const engineStatus = sim?.finalStatus;
  const spelErrorCount = sim?.spelErrors?.length ?? 0;
  const stepCount = sim?.steps.length ?? 0;
  const hasSimulationTrace = Boolean(sim && sim.steps.length > 0);
  const hasCompensation = Boolean(
    sim &&
      ((sim.compensatedStates && sim.compensatedStates.length > 0) ||
        (sim.allCompensatedStates && sim.allCompensatedStates.length > 0) ||
        sim.steps.some((s) => s.phase === 'compensation'))
  );
  const hasValidationErrors = Boolean(exec.validationErrors && exec.validationErrors.length > 0);
  const hasError =
    exec.httpStatus >= 400 ||
    spelErrorCount > 0 ||
    hasValidationErrors ||
    engineStatus === 'FA' ||
    engineStatus === 'UN' ||
    Boolean(sim?.error);

  return {
    finalStatus,
    engineStatus,
    spelErrorCount,
    stepCount,
    hasError,
    hasCompensation,
    hasSimulationTrace,
  };
}

/**
 * Finds the best step index to jump to when debugging an error in a historical execution.
 * Priority: first SpEL error step -> first FA/UN/breakpoint step -> last step.
 */
export function findFirstErrorStepIndex(entry: ExecutionHistoryEntry): number | null {
  const steps = entry.execution.simulationResult?.steps;
  if (!steps || steps.length === 0) return null;

  const spelIdx = steps.findIndex((s) => (s.spelErrors?.length ?? 0) > 0);
  if (spelIdx >= 0) return spelIdx;

  const failIdx = steps.findIndex(
    (s) => s.status === 'FA' || s.status === 'UN' || s.nodeType === 'Fail'
  );
  if (failIdx >= 0) return failIdx;

  const compIdx = steps.findIndex((s) => s.phase === 'compensation');
  if (compIdx >= 0) return compIdx;

  return steps.length - 1;
}

export class ExecutionHistoryStore {
  private entries: ExecutionHistoryEntry[] = [];
  private nextSeqNo = 1;
  private readonly maxUnpinned: number;

  constructor(maxUnpinned = DEFAULT_MAX_UNPINNED_HISTORY) {
    this.maxUnpinned = Math.max(20, maxUnpinned);
  }

  list(): ExecutionHistoryEntry[] {
    return this.entries;
  }

  size(): number {
    return this.entries.length;
  }

  getById(executionId: string): ExecutionHistoryEntry | undefined {
    return this.entries.find((e) => e.executionId === executionId);
  }

  findByInstanceId(instanceId: string): ExecutionHistoryEntry | undefined {
    return this.entries.find((e) => e.execution.instanceId === instanceId);
  }

  findByBusinessKey(businessKey: string): ExecutionHistoryEntry | undefined {
    const clean = businessKey.trim();
    if (!clean) return undefined;
    return this.entries.find((e) => e.execution.businessKey === clean);
  }

  record(
    exec: EntryExecutionResponse,
    opts?: {
      origin?: EntryExecutionOrigin;
      scenarioMeta?: EntryExecutionScenarioMeta;
      crashAtNode?: string;
      label?: string;
      note?: string;
      pinned?: boolean;
    }
  ): ExecutionHistoryEntry {
    const existingIdx = this.entries.findIndex((e) => e.executionId === exec.executionId);
    const clonedExec = structuredClone(exec);
    const resolvedOrigin: EntryExecutionOrigin =
      opts?.origin ?? clonedExec.origin ?? 'entry-api';
    clonedExec.origin = resolvedOrigin;
    if (opts?.scenarioMeta && !clonedExec.scenarioMeta) {
      clonedExec.scenarioMeta = { ...opts.scenarioMeta };
    }
    if (opts?.crashAtNode && !clonedExec.crashAtNode) {
      clonedExec.crashAtNode = opts.crashAtNode;
    }

    const summary = deriveHistorySummary(clonedExec);

    if (existingIdx >= 0) {
      const prev = this.entries[existingIdx];
      const updated: ExecutionHistoryEntry = {
        ...prev,
        ...summary,
        origin: resolvedOrigin,
        scenarioMeta: clonedExec.scenarioMeta ?? prev.scenarioMeta,
        crashAtNode: clonedExec.crashAtNode ?? prev.crashAtNode,
        execution: clonedExec,
      };
      this.entries[existingIdx] = updated;
      return updated;
    }

    const entry: ExecutionHistoryEntry = {
      executionId: clonedExec.executionId,
      seqNo: this.nextSeqNo++,
      timestamp: clonedExec.timestamp || new Date().toISOString(),
      origin: resolvedOrigin,
      pinned: Boolean(opts?.pinned),
      label: opts?.label,
      note: opts?.note,
      scenarioMeta: clonedExec.scenarioMeta,
      crashAtNode: clonedExec.crashAtNode,
      ...summary,
      execution: clonedExec,
    };

    this.entries.unshift(entry);
    this.enforceRetentionCap();
    return entry;
  }

  /**
   * Merges incoming Live HTTP Server executions (deduplicated by executionId), preserving chronological order.
   * Returns newly added entries (newest first).
   */
  mergeExternalExecutions(incoming: EntryExecutionResponse[]): ExecutionHistoryEntry[] {
    if (!Array.isArray(incoming) || incoming.length === 0) return [];
    const seen = new Set(this.entries.map((e) => e.executionId));
    // Process oldest -> newest so unshift produces newest-first ordering with ascending seqNo
    const ordered = [...incoming].sort((a, b) =>
      String(a.timestamp ?? '').localeCompare(String(b.timestamp ?? ''))
    );
    const added: ExecutionHistoryEntry[] = [];
    for (const exec of ordered) {
      if (!exec || !exec.executionId || seen.has(exec.executionId)) continue;
      seen.add(exec.executionId);
      const entry = this.record(exec, { origin: exec.origin ?? 'live-server' });
      added.unshift(entry);
    }
    return added;
  }

  togglePin(executionId: string): ExecutionHistoryEntry | undefined {
    const target = this.entries.find((e) => e.executionId === executionId);
    if (!target) return undefined;
    target.pinned = !target.pinned;
    return target;
  }

  updateAnnotation(
    executionId: string,
    patch: { label?: string; note?: string }
  ): ExecutionHistoryEntry | undefined {
    const target = this.entries.find((e) => e.executionId === executionId);
    if (!target) return undefined;
    if (patch.label !== undefined) {
      const clean = patch.label.trim();
      target.label = clean.length > 0 ? clean.slice(0, 80) : undefined;
    }
    if (patch.note !== undefined) {
      const clean = patch.note.trim();
      target.note = clean.length > 0 ? clean.slice(0, 300) : undefined;
    }
    return target;
  }

  remove(executionId: string): boolean {
    const idx = this.entries.findIndex((e) => e.executionId === executionId);
    if (idx < 0) return false;
    this.entries.splice(idx, 1);
    return true;
  }

  clearUnpinned(): number {
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.pinned);
    return before - this.entries.length;
  }

  clearAll(): number {
    const count = this.entries.length;
    this.entries = [];
    this.nextSeqNo = 1;
    return count;
  }

  /**
   * Hydrates entries loaded from local persistence, merging safely with any entries already captured
   * in the active session (preserving in-memory entries on collision).
   */
  hydrate(persistedEntries: ExecutionHistoryEntry[]): number {
    if (!Array.isArray(persistedEntries) || persistedEntries.length === 0) return 0;
    const seen = new Set(this.entries.map((e) => e.executionId));
    let added = 0;
    for (const raw of persistedEntries) {
      const normalized = normalizeHistoryEntry(raw, this.nextSeqNo);
      if (!normalized || seen.has(normalized.executionId)) continue;
      seen.add(normalized.executionId);
      this.entries.push(normalized);
      added += 1;
    }
    this.entries.sort((a, b) => {
      const cmp = String(b.timestamp ?? '').localeCompare(String(a.timestamp ?? ''));
      if (cmp !== 0) return cmp;
      return b.seqNo - a.seqNo;
    });
    const maxSeq = this.entries.reduce((m, e) => Math.max(m, e.seqNo || 0), 0);
    this.nextSeqNo = Math.max(this.nextSeqNo, maxSeq + 1);
    this.enforceRetentionCap();
    return added;
  }

  exportSnapshot(meta: {
    projectId: string;
    projectName: string;
    sourceLabel?: string;
    entries?: ExecutionHistoryEntry[];
  }): ExecutionHistorySnapshotFile {
    const source = meta.entries ?? this.entries;
    return {
      schemaVersion: HISTORY_SNAPSHOT_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      projectId: meta.projectId,
      projectName: meta.projectName,
      sourceLabel: meta.sourceLabel,
      entries: structuredClone(source),
    };
  }

  importSnapshot(
    snapshot: ExecutionHistorySnapshotFile,
    mode: 'merge' | 'replace' = 'merge'
  ): SnapshotImportResult {
    if (mode === 'replace') {
      this.entries = [];
      this.nextSeqNo = 1;
    }

    const byId = new Map(this.entries.map((e, i) => [e.executionId, i]));
    let added = 0;
    let updated = 0;
    let skipped = 0;

    // Sort oldest -> newest for deterministic seqNo assignment
    const ordered = [...snapshot.entries].sort((a, b) =>
      String(a.timestamp ?? '').localeCompare(String(b.timestamp ?? ''))
    );

    for (const raw of ordered) {
      const normalized = normalizeHistoryEntry(raw, this.nextSeqNo);
      if (!normalized) {
        skipped += 1;
        continue;
      }
      const existingIdx = byId.get(normalized.executionId);
      if (existingIdx !== undefined) {
        // Keep existing entry unless label/note/pinned metadata improved
        const prev = this.entries[existingIdx];
        if (!prev.label && normalized.label) prev.label = normalized.label;
        if (!prev.note && normalized.note) prev.note = normalized.note;
        if (!prev.pinned && normalized.pinned) prev.pinned = true;
        updated += 1;
      } else {
        normalized.seqNo = this.nextSeqNo++;
        if (!['entry-api', 'scenario-runner', 'live-server', 'imported'].includes(normalized.origin)) {
          normalized.origin = 'imported';
        }
        this.entries.unshift(normalized);
        byId.set(normalized.executionId, 0);
        added += 1;
      }
    }

    this.entries.sort((a, b) => {
      const cmp = String(b.timestamp ?? '').localeCompare(String(a.timestamp ?? ''));
      if (cmp !== 0) return cmp;
      return b.seqNo - a.seqNo;
    });
    this.enforceRetentionCap();

    return {
      added,
      updated,
      skipped,
      total: this.entries.length,
    };
  }

  private enforceRetentionCap(): void {
    let unpinnedSeen = 0;
    this.entries = this.entries.filter((entry) => {
      if (entry.pinned) return true;
      unpinnedSeen += 1;
      return unpinnedSeen <= this.maxUnpinned;
    });
  }
}

function normalizeHistoryEntry(
  raw: unknown,
  fallbackSeqNo: number
): ExecutionHistoryEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const execRaw = obj.execution as Record<string, unknown> | undefined;
  if (!execRaw || typeof execRaw !== 'object' || Array.isArray(execRaw)) return null;
  if (typeof execRaw.executionId !== 'string' || !execRaw.executionId.trim()) return null;
  const opRaw = execRaw.operation as Record<string, unknown> | undefined;
  if (!opRaw || typeof opRaw.opId !== 'string' || typeof opRaw.method !== 'string') return null;

  const clonedExec = structuredClone(execRaw) as unknown as EntryExecutionResponse;
  clonedExec.request = {
    pathParams:
      clonedExec.request?.pathParams && typeof clonedExec.request.pathParams === 'object'
        ? clonedExec.request.pathParams
        : {},
    queryParams:
      clonedExec.request?.queryParams && typeof clonedExec.request.queryParams === 'object'
        ? clonedExec.request.queryParams
        : {},
    headers:
      clonedExec.request?.headers && typeof clonedExec.request.headers === 'object'
        ? clonedExec.request.headers
        : {},
    body: clonedExec.request?.body,
  };
  clonedExec.responseHeaders =
    clonedExec.responseHeaders && typeof clonedExec.responseHeaders === 'object'
      ? clonedExec.responseHeaders
      : {};
  clonedExec.externalTraffic = Array.isArray(clonedExec.externalTraffic)
    ? clonedExec.externalTraffic
    : [];
  clonedExec.httpStatus = Number.isFinite(Number(clonedExec.httpStatus))
    ? Number(clonedExec.httpStatus)
    : 200;
  clonedExec.latencyMs = Number.isFinite(Number(clonedExec.latencyMs))
    ? Number(clonedExec.latencyMs)
    : 0;
  clonedExec.correlationId =
    typeof clonedExec.correlationId === 'string' ? clonedExec.correlationId : '';

  const summary = deriveHistorySummary(clonedExec);
  const rawOrigin = String(obj.origin ?? clonedExec.origin ?? 'imported');
  const origin: EntryExecutionOrigin =
    rawOrigin === 'entry-api' ||
    rawOrigin === 'scenario-runner' ||
    rawOrigin === 'live-server' ||
    rawOrigin === 'imported'
      ? rawOrigin
      : 'imported';

  return {
    executionId: clonedExec.executionId,
    seqNo:
      typeof obj.seqNo === 'number' && Number.isInteger(obj.seqNo) && obj.seqNo > 0
        ? obj.seqNo
        : fallbackSeqNo,
    timestamp:
      typeof obj.timestamp === 'string' && obj.timestamp
        ? obj.timestamp
        : clonedExec.timestamp || new Date().toISOString(),
    origin,
    pinned: Boolean(obj.pinned),
    label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 80) : undefined,
    note: typeof obj.note === 'string' && obj.note.trim() ? obj.note.trim().slice(0, 300) : undefined,
    scenarioMeta:
      obj.scenarioMeta && typeof obj.scenarioMeta === 'object'
        ? (obj.scenarioMeta as EntryExecutionScenarioMeta)
        : clonedExec.scenarioMeta,
    crashAtNode:
      typeof obj.crashAtNode === 'string' && obj.crashAtNode.trim()
        ? obj.crashAtNode.trim()
        : clonedExec.crashAtNode,
    ...summary,
    execution: clonedExec,
  };
}

export function parseAndValidateHistorySnapshot(
  rawJsonText: string,
  currentProjectId?: string
): ParsedSnapshotValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Snapshot root must be a JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== HISTORY_SNAPSHOT_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported snapshot schemaVersion (${String(obj.schemaVersion ?? 'missing')}). Expected ${HISTORY_SNAPSHOT_SCHEMA_VERSION}.`,
    };
  }

  if (!Array.isArray(obj.entries)) {
    return { ok: false, error: 'Snapshot is missing a valid entries array.' };
  }

  const validEntries: ExecutionHistoryEntry[] = [];
  obj.entries.forEach((item, idx) => {
    const norm = normalizeHistoryEntry(item, idx + 1);
    if (norm) validEntries.push(norm);
  });

  if (validEntries.length === 0 && obj.entries.length > 0) {
    return {
      ok: false,
      error: 'No valid execution history entries were found in the snapshot.',
    };
  }

  const projectId = typeof obj.projectId === 'string' ? obj.projectId : 'unknown';
  const projectName = typeof obj.projectName === 'string' ? obj.projectName : projectId;
  const warning =
    currentProjectId && projectId !== 'unknown' && projectId !== currentProjectId
      ? `Snapshot originated from project "${projectId}", while the active project is "${currentProjectId}".`
      : undefined;

  return {
    ok: true,
    warning,
    snapshot: {
      schemaVersion: HISTORY_SNAPSHOT_SCHEMA_VERSION,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      projectId,
      projectName,
      sourceLabel: typeof obj.sourceLabel === 'string' ? obj.sourceLabel : undefined,
      entries: validEntries,
    },
  };
}

// ============================================================================
// Pure Dual-Run Diff Engine
// ============================================================================

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function stableEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!stableEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (!(k in b) || !stableEqual(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

export function computeStructuredDiff(
  beforeVal: unknown,
  afterVal: unknown,
  prefix = '',
  maxDepth = 5
): StructuredDiffEntry[] {
  const out: StructuredDiffEntry[] = [];

  const visit = (a: unknown, b: unknown, path: string, depth: number) => {
    if (a === undefined && b === undefined) return;
    if (a === undefined) {
      out.push({ path: path || '$', kind: 'added', after: b });
      return;
    }
    if (b === undefined) {
      out.push({ path: path || '$', kind: 'removed', before: a });
      return;
    }
    if (stableEqual(a, b)) {
      if (isPlainObject(a) && isPlainObject(b) && depth < maxDepth) {
        const keys = Object.keys(a).sort();
        if (keys.length === 0) {
          if (path) out.push({ path, kind: 'unchanged', before: a, after: b });
          return;
        }
        for (const k of keys) {
          const nextPath = path ? `${path}.${k}` : k;
          out.push({ path: nextPath, kind: 'unchanged', before: a[k], after: b[k] });
        }
        return;
      }
      out.push({ path: path || '$', kind: 'unchanged', before: a, after: b });
      return;
    }
    if (isPlainObject(a) && isPlainObject(b) && depth < maxDepth) {
      const allKeys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
      for (const k of allKeys) {
        const nextPath = path ? `${path}.${k}` : k;
        visit(a[k], b[k], nextPath, depth + 1);
      }
      return;
    }
    out.push({ path: path || '$', kind: 'changed', before: a, after: b });
  };

  visit(beforeVal, afterVal, prefix, 0);
  return out;
}

function summarizeStepForDiff(step: SimulationStep, stepIndex: number) {
  return {
    stepIndex,
    stepNumber: step.stepNumber,
    machineName: step.machineName,
    nodeId: step.nodeId,
    nodeName: step.nodeName,
    nodeType: step.nodeType,
    phase: step.phase,
    status: step.status,
    httpStatus: step.httpStatus,
    spelErrorCount: step.spelErrors?.length ?? 0,
    durationMs: step.durationMs,
  };
}

export function computeExecutionDiff(
  base: ExecutionHistoryEntry,
  target: ExecutionHistoryEntry
): ExecutionDiffReport {
  const baseExec = base.execution;
  const targetExec = target.execution;

  const requestPathDiff = computeStructuredDiff(
    baseExec.request.pathParams,
    targetExec.request.pathParams
  );
  const requestQueryDiff = computeStructuredDiff(
    baseExec.request.queryParams,
    targetExec.request.queryParams
  );
  const requestHeadersDiff = computeStructuredDiff(
    baseExec.request.headers,
    targetExec.request.headers
  );
  const requestBodyDiff = computeStructuredDiff(
    baseExec.request.body,
    targetExec.request.body
  );
  const responseBodyDiff = computeStructuredDiff(
    baseExec.responseBody,
    targetExec.responseBody
  );
  const finalContextDiff = computeStructuredDiff(
    baseExec.simulationResult?.finalContext ?? {},
    targetExec.simulationResult?.finalContext ?? {}
  );

  // Align step paths & detect first divergence
  const baseSteps = baseExec.simulationResult?.steps ?? [];
  const targetSteps = targetExec.simulationResult?.steps ?? [];
  const maxSteps = Math.max(baseSteps.length, targetSteps.length);
  const stepRows: StepPathDiffRow[] = [];
  let firstDivergenceIndex: number | null = null;

  for (let i = 0; i < maxSteps; i += 1) {
    const bs = baseSteps[i];
    const ts = targetSteps[i];
    const differences: string[] = [];

    if (bs && !ts) {
      differences.push('Missing in Target');
      const isFirst = firstDivergenceIndex === null;
      if (isFirst) firstDivergenceIndex = i;
      stepRows.push({
        index: i,
        status: 'only-base',
        isFirstDivergence: isFirst,
        baseStep: summarizeStepForDiff(bs, i),
        differences,
      });
      continue;
    }
    if (!bs && ts) {
      differences.push('Added in Target');
      const isFirst = firstDivergenceIndex === null;
      if (isFirst) firstDivergenceIndex = i;
      stepRows.push({
        index: i,
        status: 'only-target',
        isFirstDivergence: isFirst,
        targetStep: summarizeStepForDiff(ts, i),
        differences,
      });
      continue;
    }

    const sameNode = bs.machineName === ts.machineName && bs.nodeId === ts.nodeId;
    if (!sameNode) {
      differences.push(`Node: ${bs.machineName}.${bs.nodeName} → ${ts.machineName}.${ts.nodeName}`);
    }
    if (bs.phase !== ts.phase) {
      differences.push(`Phase: ${bs.phase} → ${ts.phase}`);
    }
    if (bs.status !== ts.status) {
      differences.push(`Status: ${bs.status} → ${ts.status}`);
    }
    if (bs.httpStatus !== ts.httpStatus) {
      differences.push(`HTTP: ${bs.httpStatus ?? '—'} → ${ts.httpStatus ?? '—'}`);
    }
    const baseSpel = bs.spelErrors?.length ?? 0;
    const targetSpel = ts.spelErrors?.length ?? 0;
    if (baseSpel !== targetSpel) {
      differences.push(`SpEL Errors: ${baseSpel} → ${targetSpel}`);
    }

    const rowStatus: StepPathDiffRow['status'] = !sameNode
      ? 'diverged'
      : differences.length > 0
        ? 'modified'
        : 'same';

    const isFirst = rowStatus !== 'same' && firstDivergenceIndex === null;
    if (isFirst) firstDivergenceIndex = i;

    stepRows.push({
      index: i,
      status: rowStatus,
      isFirstDivergence: isFirst,
      baseStep: summarizeStepForDiff(bs, i),
      targetStep: summarizeStepForDiff(ts, i),
      differences,
    });
  }

  // External HTTP Calls alignment
  const baseCalls = baseExec.externalTraffic ?? [];
  const targetCalls = targetExec.externalTraffic ?? [];
  const maxCalls = Math.max(baseCalls.length, targetCalls.length);
  const externalCallRows: ExternalCallDiffRow[] = [];

  for (let i = 0; i < maxCalls; i += 1) {
    const bc = baseCalls[i];
    const tc = targetCalls[i];
    if (bc && !tc) {
      externalCallRows.push({
        index: i,
        status: 'only-base',
        base: bc,
        differences: ['Only in Base'],
      });
      continue;
    }
    if (!bc && tc) {
      externalCallRows.push({
        index: i,
        status: 'only-target',
        target: tc,
        differences: ['Only in Target'],
      });
      continue;
    }
    const diffs: string[] = [];
    if (bc.opId !== tc.opId) diffs.push(`Op: ${bc.opId} → ${tc.opId}`);
    if (bc.responseStatus !== tc.responseStatus) {
      diffs.push(`HTTP: ${bc.responseStatus} → ${tc.responseStatus}`);
    }
    if (bc.matchedRuleIndex !== tc.matchedRuleIndex) {
      diffs.push(
        `Rule: ${bc.matchedRuleIndex !== null ? `R#${bc.matchedRuleIndex + 1}` : 'none'} → ${tc.matchedRuleIndex !== null ? `R#${tc.matchedRuleIndex + 1}` : 'none'}`
      );
    }
    if (!stableEqual(bc.responseBody, tc.responseBody)) {
      diffs.push('Response body changed');
    }
    externalCallRows.push({
      index: i,
      status: diffs.length > 0 ? 'changed' : 'same',
      base: bc,
      target: tc,
      differences: diffs,
    });
  }

  return {
    base,
    target,
    metrics: {
      httpStatusChanged: baseExec.httpStatus !== targetExec.httpStatus,
      finalStatusChanged: base.finalStatus !== target.finalStatus,
      engineStatusChanged: base.engineStatus !== target.engineStatus,
      latencyDeltaMs: targetExec.latencyMs - baseExec.latencyMs,
      stepCountDelta: target.stepCount - base.stepCount,
      spelErrorDelta: target.spelErrorCount - base.spelErrorCount,
      externalCallDelta: targetCalls.length - baseCalls.length,
    },
    requestPathDiff,
    requestQueryDiff,
    requestHeadersDiff,
    requestBodyDiff,
    responseBodyDiff,
    finalContextDiff,
    stepRows,
    firstDivergenceIndex,
    externalCallRows,
  };
}

// ============================================================================
// Per-Project Browser Persistence (IndexedDB with graceful localStorage fallback)
// ============================================================================

interface PersistedProjectHistoryRecord {
  storageKey: string;
  updatedAt: string;
  entries: ExecutionHistoryEntry[];
}

function openHistoryDatabase(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window) || !window.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME, { keyPath: 'storageKey' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadProjectHistoryFromBrowser(
  storageKey: string
): Promise<ExecutionHistoryEntry[]> {
  if (typeof window === 'undefined') return [];

  const db = await openHistoryDatabase();
  if (db) {
    const idbResult = await new Promise<ExecutionHistoryEntry[] | null>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readonly');
        const store = tx.objectStore(IDB_STORE_NAME);
        const getReq = store.get(storageKey);
        getReq.onsuccess = () => {
          const rec = getReq.result as PersistedProjectHistoryRecord | undefined;
          resolve(Array.isArray(rec?.entries) ? rec.entries : []);
        };
        getReq.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    try {
      db.close();
    } catch {
      // ignore close errors
    }
    if (idbResult !== null) return idbResult;
  }

  // Fallback to localStorage
  try {
    const raw = window.localStorage.getItem(`${FALLBACK_LS_PREFIX}${storageKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PersistedProjectHistoryRecord;
    return Array.isArray(parsed?.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
}

export async function saveProjectHistoryToBrowser(
  storageKey: string,
  entries: ExecutionHistoryEntry[]
): Promise<{ ok: boolean; backend: 'indexeddb' | 'localstorage' | 'memory'; error?: string }> {
  if (typeof window === 'undefined') {
    return { ok: false, backend: 'memory' };
  }

  const record: PersistedProjectHistoryRecord = {
    storageKey,
    updatedAt: new Date().toISOString(),
    entries,
  };

  const db = await openHistoryDatabase();
  if (db) {
    const saved = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        store.put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
    try {
      db.close();
    } catch {
      // ignore close errors
    }
    if (saved) {
      return { ok: true, backend: 'indexeddb' };
    }
  }

  // Graceful fallback to bounded localStorage (prioritize pinned + most recent)
  try {
    const pinned = entries.filter((e) => e.pinned);
    const unpinned = entries.filter((e) => !e.pinned);
    const trimmed = [...pinned, ...unpinned].slice(0, FALLBACK_LS_MAX_ENTRIES);
    window.localStorage.setItem(
      `${FALLBACK_LS_PREFIX}${storageKey}`,
      JSON.stringify({
        storageKey,
        updatedAt: record.updatedAt,
        entries: trimmed,
      })
    );
    return { ok: true, backend: 'localstorage' };
  } catch (err) {
    return {
      ok: false,
      backend: 'memory',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
