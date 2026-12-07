'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  History,
  Search,
  Pin,
  PinOff,
  Play,
  Dice5,
  ArrowUpRight,
  Trash2,
  Download,
  Upload,
  GitCompare,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Pencil,
  Check,
  X,
  Copy,
  ExternalLink,
  RotateCcw,
  Loader2,
  Crosshair,
  FileCode2,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type {
  EntryExecutionOrigin,
  ExecutionHistoryEntry,
  ExecutionHistorySnapshotFile,
  TrafficLogEntry,
} from '@/lib/projectSim/types';
import {
  findFirstErrorStepIndex,
  parseAndValidateHistorySnapshot,
} from '@/lib/projectSim/executionHistory';

export interface ExecutionHistoryPanelProps {
  entries: ExecutionHistoryEntry[];
  selectedExecutionId: string | null;
  hydrating: boolean;
  isExecuting: boolean;
  locale: Locale;
  projectId: string;
  projectName: string;
  sourceLabel?: string;
  compareIds: [string | null, string | null];
  onSelectEntry: (executionId: string, jumpToStepIdx?: number | null) => void;
  onTogglePin: (executionId: string) => void;
  onUpdateAnnotation: (executionId: string, patch: { label?: string; note?: string }) => void;
  onDeleteEntry: (executionId: string) => void;
  onClearUnpinned: () => void;
  onClearAll: () => void;
  onLoadToForm: (entry: ExecutionHistoryEntry) => void;
  onResendEntry: (entry: ExecutionHistoryEntry, opts?: { newBusinessKey?: boolean }) => void;
  onToggleCompareId: (executionId: string) => void;
  onClearCompareIds: () => void;
  onOpenCompareDialog: (baseId: string, targetId: string) => void;
  onExportSnapshot: (entries: ExecutionHistoryEntry[], suffix?: string) => void;
  onImportSnapshot: (
    snapshot: ExecutionHistorySnapshotFile,
    mode: 'merge' | 'replace'
  ) => { added: number; updated: number; skipped: number; total: number };
  onInspectExternalOp: (opId: string, ruleIndex?: number | null) => void;
  onBuildCurlForEntry: (entry: ExecutionHistoryEntry) => string;
  onSwitchToBuilder: () => void;
}

type OriginFilter = 'all' | EntryExecutionOrigin;
type StatusFilter = 'all' | 'ok' | 'error' | 'spel' | 'pinned';

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(11, 19);
    return d.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return iso.slice(11, 19);
  }
}

function originLabel(origin: EntryExecutionOrigin, isZh: boolean): string {
  switch (origin) {
    case 'entry-api':
      return isZh ? '手動' : 'Manual';
    case 'scenario-runner':
      return isZh ? '劇本' : 'Scenario';
    case 'live-server':
      return 'Live Port';
    case 'imported':
      return isZh ? '匯入' : 'Imported';
  }
}

function httpToneText(code: number): string {
  if (code >= 200 && code < 300) {
    return code === 202
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-emerald-700 dark:text-emerald-400';
  }
  if (code >= 400 && code < 500) {
    return 'text-orange-700 dark:text-orange-400';
  }
  return 'text-red-700 dark:text-red-400';
}

export default function ExecutionHistoryPanel({
  entries,
  selectedExecutionId,
  hydrating,
  isExecuting,
  locale,
  projectId,
  compareIds,
  onSelectEntry,
  onTogglePin,
  onUpdateAnnotation,
  onDeleteEntry,
  onClearUnpinned,
  onClearAll,
  onLoadToForm,
  onResendEntry,
  onToggleCompareId,
  onClearCompareIds,
  onOpenCompareDialog,
  onExportSnapshot,
  onImportSnapshot,
  onInspectExternalOp,
  onBuildCurlForEntry,
  onSwitchToBuilder,
}: ExecutionHistoryPanelProps) {
  const isZh = locale === 'zh-TW';
  const [search, setSearch] = useState('');
  const [originFilter, setOriginFilter] = useState<OriginFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [endpointFilter, setEndpointFilter] = useState<string>('');
  const [sortPinnedFirst, setSortPinnedFirst] = useState(true);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftLabel, setDraftLabel] = useState('');
  const [draftNote, setDraftNote] = useState('');

  const [detailTab, setDetailTab] = useState<'response' | 'request' | 'external'>('response');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [clearConfirmMode, setClearConfirmMode] = useState<'unpinned' | 'all' | null>(null);

  // Import snapshot preview state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    snapshot: ExecutionHistorySnapshotFile;
    warning?: string;
  } | null>(null);
  const [importFeedback, setImportFeedback] = useState<{
    tone: 'ok' | 'err';
    message: string;
  } | null>(null);

  const uniqueEndpoints = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of entries) {
      const key = e.execution.operation.opId;
      if (!map.has(key)) {
        map.set(key, `${e.execution.operation.method} ${e.execution.operation.path}`);
      }
    }
    return [...map.entries()];
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = entries.filter((entry) => {
      if (originFilter !== 'all' && entry.origin !== originFilter) return false;
      if (endpointFilter && entry.execution.operation.opId !== endpointFilter) return false;
      if (statusFilter === 'ok' && (entry.hasError || entry.execution.httpStatus >= 400)) {
        return false;
      }
      if (statusFilter === 'error' && !entry.hasError) return false;
      if (statusFilter === 'spel' && entry.spelErrorCount === 0) return false;
      if (statusFilter === 'pinned' && !entry.pinned) return false;

      if (!q) return true;
      const exec = entry.execution;
      const haystack = [
        `#${entry.seqNo}`,
        entry.label ?? '',
        entry.note ?? '',
        exec.operation.opId,
        exec.operation.method,
        exec.operation.resolvedPath,
        exec.businessKey ?? '',
        exec.correlationId ?? '',
        String(exec.httpStatus),
        entry.finalStatus,
        entry.scenarioMeta?.scenarioId ?? '',
        entry.scenarioMeta?.scenarioName ?? '',
        exec.simulationResult?.error ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    if (!sortPinnedFirst) return list;
    return [...list].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return 0;
    });
  }, [entries, originFilter, endpointFilter, statusFilter, search, sortPinnedFirst]);

  const selectedEntry = useMemo(
    () => entries.find((e) => e.executionId === selectedExecutionId) ?? null,
    [entries, selectedExecutionId]
  );

  const pinnedCount = useMemo(() => entries.filter((e) => e.pinned).length, [entries]);
  const errorCount = useMemo(() => entries.filter((e) => e.hasError).length, [entries]);
  const spelErrTotalCount = useMemo(
    () => entries.filter((e) => e.spelErrorCount > 0).length,
    [entries]
  );

  const selectedCompareCount = (compareIds[0] ? 1 : 0) + (compareIds[1] ? 1 : 0);

  const startEditAnnotation = (entry: ExecutionHistoryEntry) => {
    setEditingId(entry.executionId);
    setDraftLabel(entry.label ?? '');
    setDraftNote(entry.note ?? '');
  };

  const commitEditAnnotation = (executionId: string) => {
    onUpdateAnnotation(executionId, { label: draftLabel, note: draftNote });
    setEditingId(null);
  };

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1400);
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportFeedback(null);
    try {
      const text = await file.text();
      const parsed = parseAndValidateHistorySnapshot(text, projectId);
      if (!parsed.ok || !parsed.snapshot) {
        setImportFeedback({
          tone: 'err',
          message: parsed.error || (isZh ? '快照格式無效' : 'Invalid snapshot file'),
        });
        return;
      }
      setPendingImport({
        fileName: file.name,
        snapshot: parsed.snapshot,
        warning: parsed.warning,
      });
    } catch (err) {
      setImportFeedback({
        tone: 'err',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const executePendingImport = (mode: 'merge' | 'replace') => {
    if (!pendingImport) return;
    const res = onImportSnapshot(pendingImport.snapshot, mode);
    setPendingImport(null);
    setImportFeedback({
      tone: 'ok',
      message: isZh
        ? `已匯入 ${res.added} 筆新紀錄${res.updated > 0 ? `，更新 ${res.updated} 筆` : ''}（共 ${res.total} 筆）。`
        : `Imported ${res.added} new record(s)${res.updated > 0 ? `, updated ${res.updated}` : ''} (${res.total} total).`,
    });
  };

  const findPreviousEntryId = (currentId: string): string | null => {
    const idx = entries.findIndex((e) => e.executionId === currentId);
    if (idx < 0) return null;
    if (idx + 1 < entries.length) return entries[idx + 1].executionId;
    if (idx - 1 >= 0) return entries[idx - 1].executionId;
    return null;
  };

  if (hydrating) {
    return (
      <div className="flex-1 p-3 space-y-2.5">
        <div className="h-7 rounded-md bg-slate-100 dark:bg-slate-800 animate-pulse" />
        <div className="h-14 rounded-md bg-slate-100 dark:bg-slate-800 animate-pulse" />
        <div className="h-14 rounded-md bg-slate-100 dark:bg-slate-800 animate-pulse" />
        <div className="h-14 rounded-md bg-slate-100 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Top Search & Multi-Dimensional Filters */}
      <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2 shrink-0 bg-slate-50/50 dark:bg-slate-950/40">
        {/* Search + Export / Import / Clear actions */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              data-testid="input-history-search"
              placeholder={
                isZh
                  ? '搜尋業務鍵、關聯 ID、端點、備註…'
                  : 'Search key, corrId, path, label…'
              }
              className="w-full h-7 pl-7 pr-2 text-xs bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            data-testid="btn-history-import"
            title={isZh ? '匯入除錯快照 JSON' : 'Import debug snapshot JSON'}
            className="h-7 px-2 inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="w-3 h-3" />
            <span>{isZh ? '匯入' : 'Import'}</span>
          </button>

          <button
            type="button"
            disabled={filteredEntries.length === 0}
            onClick={() =>
              onExportSnapshot(
                filteredEntries,
                originFilter !== 'all' || statusFilter !== 'all' || search.trim()
                  ? 'filtered'
                  : 'all'
              )
            }
            data-testid="btn-history-export"
            title={
              isZh
                ? `匯出目前顯示的 ${filteredEntries.length} 筆除錯快照 JSON`
                : `Export ${filteredEntries.length} visible record(s) as JSON snapshot`
            }
            className="h-7 px-2 inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3 h-3" />
            <span>{isZh ? '匯出' : 'Export'}</span>
          </button>
        </div>

        {/* Origin Filter Segmented Control */}
        <div className="flex items-center justify-between gap-1.5">
          <div
            role="group"
            aria-label={isZh ? '來源篩選' : 'Filter by origin'}
            className="inline-flex items-center p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md overflow-x-auto no-scrollbar"
          >
            {(
              [
                { id: 'all', label: isZh ? '全部' : 'All' },
                { id: 'entry-api', label: isZh ? '手動' : 'Manual' },
                { id: 'scenario-runner', label: isZh ? '劇本' : 'E2E' },
                { id: 'live-server', label: 'Live' },
                { id: 'imported', label: isZh ? '匯入' : 'Import' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setOriginFilter(opt.id)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  originFilter === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {uniqueEndpoints.length > 1 && (
            <select
              aria-label={isZh ? '篩選端點' : 'Filter endpoint'}
              value={endpointFilter}
              onChange={(e) => setEndpointFilter(e.target.value)}
              className="h-6 max-w-[130px] px-1.5 text-[11px] font-mono bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-600"
            >
              <option value="">{isZh ? '所有端點' : 'All ops'}</option>
              {uniqueEndpoints.map(([opId, label]) => (
                <option key={opId} value={opId}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Status / Error / Pinned Filter Row + Clear Controls */}
        <div className="flex items-center justify-between gap-1.5">
          <div
            role="group"
            aria-label={isZh ? '結果篩選' : 'Filter by outcome'}
            className="flex items-center gap-1 overflow-x-auto no-scrollbar"
          >
            {(
              [
                { id: 'all', label: isZh ? '不限' : 'Any' },
                { id: 'ok', label: '2xx' },
                {
                  id: 'error',
                  label: isZh ? `異常(${errorCount})` : `Err(${errorCount})`,
                },
                {
                  id: 'spel',
                  label: `SpEL(${spelErrTotalCount})`,
                },
                {
                  id: 'pinned',
                  label: isZh ? `釘選(${pinnedCount})` : `Pin(${pinnedCount})`,
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`px-1.5 py-0.5 text-[11px] font-mono tabular-nums rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  statusFilter === opt.id
                    ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300 font-semibold'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setSortPinnedFirst((v) => !v)}
              title={isZh ? '釘選置頂排序' : 'Sort pinned first'}
              className={`p-1 rounded transition-colors cursor-pointer ${
                sortPinnedFirst
                  ? 'text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50'
                  : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Pin className="w-3 h-3" />
            </button>
            {entries.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setClearConfirmMode((m) => (m === null ? 'unpinned' : null))
                }
                title={isZh ? '清除歷史紀錄' : 'Clear history'}
                className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Inline Two-Step Clear Confirmation (No window.confirm) */}
        {clearConfirmMode && (
          <div className="p-2 rounded-md border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
            <span className="text-red-800 dark:text-red-200 font-medium">
              {isZh ? '清除歷史紀錄：' : 'Clear history:'}
            </span>
            <div className="flex items-center gap-1.5">
              {pinnedCount > 0 && entries.length > pinnedCount && (
                <button
                  type="button"
                  onClick={() => {
                    onClearUnpinned();
                    setClearConfirmMode(null);
                  }}
                  className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950 font-medium cursor-pointer whitespace-nowrap"
                >
                  {isZh
                    ? `僅清未釘選 (${entries.length - pinnedCount})`
                    : `Unpinned (${entries.length - pinnedCount})`}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onClearAll();
                  setClearConfirmMode(null);
                }}
                className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer whitespace-nowrap"
              >
                {isZh ? `全部清空 (${entries.length})` : `Clear All (${entries.length})`}
              </button>
              <button
                type="button"
                onClick={() => setClearConfirmMode(null)}
                className="p-0.5 rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                aria-label={isZh ? '取消清除' : 'Cancel clear'}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Import Snapshot Preview Confirmation */}
        {pendingImport && (
          <div className="p-2.5 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/35 space-y-2 text-[11px]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {pendingImport.fileName}
                </div>
                <div className="text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                  {pendingImport.snapshot.entries.length}{' '}
                  {isZh ? '筆紀錄' : 'entries'} · {pendingImport.snapshot.projectId}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="p-0.5 rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {pendingImport.warning && (
              <div className="text-amber-700 dark:text-amber-300 flex items-start gap-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{pendingImport.warning}</span>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => executePendingImport('merge')}
                className="flex-1 py-1 px-2 rounded bg-blue-700 hover:bg-blue-800 text-white font-semibold cursor-pointer whitespace-nowrap"
              >
                {isZh ? '合併匯入' : 'Merge'}
              </button>
              <button
                type="button"
                onClick={() => executePendingImport('replace')}
                className="py-1 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium cursor-pointer whitespace-nowrap"
              >
                {isZh ? '覆蓋現有' : 'Replace'}
              </button>
            </div>
          </div>
        )}

        {importFeedback && (
          <div
            role="status"
            className={`px-2.5 py-1.5 rounded-md border text-[11px] flex items-center justify-between gap-2 ${
              importFeedback.tone === 'ok'
                ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                : 'border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-200'
            }`}
          >
            <span className="truncate">{importFeedback.message}</span>
            <button
              type="button"
              onClick={() => setImportFeedback(null)}
              className="p-0.5 cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Dual-Run Compare Selection Strip */}
        {selectedCompareCount > 0 && (
          <div
            data-testid="history-compare-bar"
            className="px-2.5 py-1.5 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 flex items-center justify-between gap-2 text-[11px]"
          >
            <div className="flex items-center gap-1.5 min-w-0 font-mono text-slate-800 dark:text-slate-200">
              <GitCompare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="truncate">
                {selectedCompareCount === 1
                  ? isZh
                    ? '已選基準 A，請再勾選 1 筆對照 B'
                    : 'Base A selected — pick target B'
                  : isZh
                    ? '已選定 2 筆紀錄準備比對'
                    : '2 runs ready to diff'}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={selectedCompareCount < 2}
                onClick={() => {
                  if (compareIds[0] && compareIds[1]) {
                    onOpenCompareDialog(compareIds[0], compareIds[1]);
                  }
                }}
                data-testid="btn-launch-compare"
                className="px-2 py-0.5 rounded bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white font-semibold cursor-pointer whitespace-nowrap"
              >
                {isZh ? '開始比對' : 'Compare'}
              </button>
              <button
                type="button"
                onClick={onClearCompareIds}
                className="p-0.5 rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                title={isZh ? '取消勾選' : 'Clear selection'}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Scrollable History List + Selected Entry Detail Inspector */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {entries.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
            <History className="w-8 h-8 text-slate-300 dark:text-slate-700" />
            <div className="space-y-1 max-w-[260px]">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {isZh ? '尚未錄製任何歷史請求' : 'No Execution History Yet'}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {isZh
                  ? '無論從「請求建構」送出、執行「劇本 E2E」或由本機 Live Port 接收請求，都會自動保存至此並支援完整除錯。'
                  : 'Every Entry API send, Scenario E2E run, or Live Port hit is automatically captured here for time-travel debugging.'}
              </p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onSwitchToBuilder}
                className="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-700 hover:bg-blue-800 text-white cursor-pointer whitespace-nowrap"
              >
                {isZh ? '前往送出請求' : 'Go to Builder'}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                {isZh ? '匯入快照' : 'Import JSON'}
              </button>
            </div>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isZh ? '沒有符合目前篩選條件的歷史紀錄。' : 'No history records match current filters.'}
            </div>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setOriginFilter('all');
                setStatusFilter('all');
                setEndpointFilter('');
              }}
              className="text-xs text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {isZh ? '重設篩選條件' : 'Reset filters'}
            </button>
          </div>
        ) : (
          <div
            data-testid="execution-history-list"
            className={`divide-y divide-slate-100 dark:divide-slate-800/90 overflow-y-auto ${
              selectedEntry ? 'max-h-[46%] shrink-0 border-b border-slate-200 dark:border-slate-800' : 'flex-1'
            }`}
          >
            {filteredEntries.map((entry) => {
              const isSelected = entry.executionId === selectedExecutionId;
              const compareSlot =
                compareIds[0] === entry.executionId
                  ? 'A'
                  : compareIds[1] === entry.executionId
                    ? 'B'
                    : null;
              const isEditing = editingId === entry.executionId;
              const exec = entry.execution;

              return (
                <div
                  key={entry.executionId}
                  data-testid={`history-row-${entry.executionId}`}
                  className={`px-2.5 py-2 transition-colors ${
                    isSelected
                      ? 'bg-blue-50/75 dark:bg-blue-950/40'
                      : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {/* Compare Checkbox */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleCompareId(entry.executionId);
                      }}
                      title={
                        compareSlot
                          ? isZh
                            ? `取消比對槽位 ${compareSlot}`
                            : `Remove from compare slot ${compareSlot}`
                          : isZh
                            ? '加入雙筆差異比對'
                            : 'Select for side-by-side diff'
                      }
                      aria-pressed={Boolean(compareSlot)}
                      className={`mt-0.5 w-4 h-4 rounded border text-[10px] font-mono font-bold flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        compareSlot
                          ? 'bg-blue-700 border-blue-700 text-white'
                          : 'border-slate-300 dark:border-slate-700 text-transparent hover:border-blue-500'
                      }`}
                    >
                      {compareSlot ?? '·'}
                    </button>

                    {/* Primary Clickable Row Body */}
                    <button
                      type="button"
                      onClick={() => onSelectEntry(entry.executionId)}
                      className="flex-1 min-w-0 text-left space-y-0.5 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-600 rounded"
                    >
                      {/* Line 1: Seq + Status Icon + HTTP + Method + Path/Label */}
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0 text-xs">
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                            #{entry.seqNo}
                          </span>
                          {entry.hasError ? (
                            entry.engineStatus === 'UN' ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                            )
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          )}
                          <span
                            className={`font-mono text-[11px] font-bold tabular-nums shrink-0 ${httpToneText(
                              exec.httpStatus
                            )}`}
                          >
                            {exec.httpStatus}
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {entry.label || `${exec.operation.method} ${exec.operation.resolvedPath}`}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                          {formatShortTime(entry.timestamp)}
                        </span>
                      </div>

                      {/* Line 2: Zero-pill clean metadata separated by middot */}
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                        <span
                          className={
                            entry.hasError
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : 'text-slate-700 dark:text-slate-300'
                          }
                        >
                          {entry.finalStatus}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans">{originLabel(entry.origin, isZh)}</span>
                        {entry.scenarioMeta?.scenarioId && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[90px]">
                              {entry.scenarioMeta.scenarioId}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{exec.latencyMs}ms</span>
                        {entry.hasSimulationTrace ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {entry.stepCount} {isZh ? '步' : 'st'}
                            </span>
                          </>
                        ) : (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans text-amber-700 dark:text-amber-400">
                              Gateway
                            </span>
                          </>
                        )}
                        {entry.spelErrorCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-red-600 dark:text-red-400 font-semibold">
                              SpEL×{entry.spelErrorCount}
                            </span>
                          </>
                        )}
                      </div>

                      {exec.businessKey && (
                        <div className="text-[10px] font-mono text-slate-400 dark:text-slate-500 truncate">
                          key: {exec.businessKey}
                          {entry.note ? ` · ${entry.note}` : ''}
                        </div>
                      )}
                    </button>

                    {/* Row Compact Action Icons */}
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTogglePin(entry.executionId);
                        }}
                        title={entry.pinned ? (isZh ? '取消釘選' : 'Unpin') : isZh ? '釘選置頂' : 'Pin'}
                        className={`p-1 rounded transition-colors cursor-pointer ${
                          entry.pinned
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {entry.pinned ? <Pin className="w-3 h-3" /> : <PinOff className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isEditing) setEditingId(null);
                          else startEditAnnotation(entry);
                        }}
                        title={isZh ? '命名或備註' : 'Rename / Note'}
                        className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteEntry(entry.executionId);
                        }}
                        title={isZh ? '刪除此筆紀錄' : 'Delete entry'}
                        className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Inline Label & Note Editor */}
                  {isEditing && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5"
                    >
                      <input
                        type="text"
                        value={draftLabel}
                        onChange={(e) => setDraftLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitEditAnnotation(entry.executionId);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        placeholder={isZh ? '自訂名稱（例：修復前 SpEL 錯誤）' : 'Custom label…'}
                        className="w-full h-6 px-2 text-xs bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                        autoFocus
                      />
                      <input
                        type="text"
                        value={draftNote}
                        onChange={(e) => setDraftNote(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitEditAnnotation(entry.executionId);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        placeholder={isZh ? '除錯備註（選填）' : 'Debug note (optional)…'}
                        className="w-full h-6 px-2 text-xs bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-2 py-0.5 text-[11px] rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {isZh ? '取消' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          onClick={() => commitEditAnnotation(entry.executionId)}
                          className="px-2.5 py-0.5 text-[11px] font-semibold rounded bg-blue-700 hover:bg-blue-800 text-white cursor-pointer"
                        >
                          {isZh ? '儲存' : 'Save'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Selected Historical Entry Full Inspector & Actions */}
        {selectedEntry && (
          <div
            data-testid="history-detail-inspector"
            className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50/40 dark:bg-slate-950/40"
          >
            {/* Inspector Header + Action Bar */}
            <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 text-xs">
                  <span className="font-mono font-bold text-blue-700 dark:text-blue-400 tabular-nums shrink-0">
                    #{selectedEntry.seqNo}
                  </span>
                  <span
                    className={`font-mono font-bold tabular-nums shrink-0 ${httpToneText(
                      selectedEntry.execution.httpStatus
                    )}`}
                  >
                    HTTP {selectedEntry.execution.httpStatus}
                  </span>
                  <span className="font-mono text-slate-700 dark:text-slate-200 truncate">
                    {selectedEntry.finalStatus}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {selectedEntry.hasError && selectedEntry.hasSimulationTrace && (
                    <button
                      type="button"
                      onClick={() => {
                        const errIdx = findFirstErrorStepIndex(selectedEntry);
                        onSelectEntry(selectedEntry.executionId, errIdx);
                      }}
                      title={isZh ? '跳轉至首筆異常步驟' : 'Jump to first error step'}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 hover:bg-red-100 dark:hover:bg-red-900/60 rounded cursor-pointer whitespace-nowrap"
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>{isZh ? '錯誤點' : 'Error'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onExportSnapshot([selectedEntry], `run-${selectedEntry.seqNo}`)}
                    title={isZh ? '匯出此筆快照 JSON' : 'Export this entry JSON'}
                    className="p-1 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Action Row: Load to Form / Resend / Clone+New Key / Compare Prev */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onLoadToForm(selectedEntry)}
                  data-testid="btn-history-load-form"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer whitespace-nowrap"
                >
                  <ArrowUpRight className="w-3 h-3" />
                  <span>{isZh ? '載入表單' : 'Load Form'}</span>
                </button>
                <button
                  type="button"
                  disabled={isExecuting}
                  onClick={() => onResendEntry(selectedEntry, { newBusinessKey: false })}
                  data-testid="btn-history-resend"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white cursor-pointer whitespace-nowrap"
                >
                  {isExecuting ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3 h-3" />
                  )}
                  <span>{isZh ? '原樣重送' : 'Resend'}</span>
                </button>
                {selectedEntry.execution.operation.queryMode !== 'by-business-key' && (
                  <button
                    type="button"
                    disabled={isExecuting}
                    onClick={() => onResendEntry(selectedEntry, { newBusinessKey: true })}
                    data-testid="btn-history-clone-new-key"
                    title={
                      isZh
                        ? '自動產生全新業務鍵並立即送出執行'
                        : 'Generate a fresh business key and execute immediately'
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    <Dice5 className="w-3 h-3" />
                    <span>{isZh ? '換鍵重測' : 'New Key Run'}</span>
                  </button>
                )}
                {(() => {
                  const prevId = findPreviousEntryId(selectedEntry.executionId);
                  if (!prevId) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => onOpenCompareDialog(prevId, selectedEntry.executionId)}
                      data-testid="btn-history-compare-prev"
                      title={isZh ? '與相鄰前筆紀錄進行差異比對' : 'Compare with previous run'}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      <GitCompare className="w-3 h-3" />
                      <span>{isZh ? '比對前筆' : 'Diff Prev'}</span>
                    </button>
                  );
                })()}
              </div>

              {/* Inspector Sub-Tabs */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                  {(
                    [
                      { id: 'response', label: isZh ? '回應與診斷' : 'Response' },
                      { id: 'request', label: isZh ? '請求載荷' : 'Request' },
                      {
                        id: 'external',
                        label: `${isZh ? '外部呼叫' : 'HTTP'} (${selectedEntry.execution.externalTraffic.length})`,
                      },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        detailTab === t.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <span className="font-mono text-[10px] text-slate-400 tabular-nums truncate">
                  {selectedEntry.execution.latencyMs}ms · {selectedEntry.execution.correlationId}
                </span>
              </div>
            </div>

            {/* Inspector Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5 text-xs">
              {detailTab === 'response' && (
                <>
                  {/* Validation Errors (Gateway 400 etc.) */}
                  {selectedEntry.execution.validationErrors &&
                    selectedEntry.execution.validationErrors.length > 0 && (
                      <div className="p-2 rounded-md border border-orange-200 dark:border-orange-900 bg-orange-50/70 dark:bg-orange-950/30 space-y-1">
                        <div className="text-[11px] font-semibold text-orange-800 dark:text-orange-200 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {isZh
                              ? `Entry Gateway 檢核失敗 (${selectedEntry.execution.validationErrors.length})`
                              : `Gateway Validation Errors (${selectedEntry.execution.validationErrors.length})`}
                          </span>
                        </div>
                        <div className="space-y-1 font-mono text-[11px]">
                          {selectedEntry.execution.validationErrors.map((ve, idx) => (
                            <div key={idx} className="text-orange-900 dark:text-orange-200 break-words">
                              <span className="font-semibold">{ve.field}</span> [{ve.error_code}]:{' '}
                              {ve.message}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* SpEL Errors List with direct jump-to-step */}
                  {selectedEntry.execution.simulationResult?.spelErrors &&
                    selectedEntry.execution.simulationResult.spelErrors.length > 0 && (
                      <div className="p-2 rounded-md border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 space-y-1.5">
                        <div className="text-[11px] font-semibold text-red-800 dark:text-red-200 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {isZh
                              ? `SpringEL 錯誤 (${selectedEntry.execution.simulationResult.spelErrors.length})`
                              : `SpringEL Errors (${selectedEntry.execution.simulationResult.spelErrors.length})`}
                          </span>
                        </div>
                        <div className="space-y-1">
                          {selectedEntry.execution.simulationResult.spelErrors.map((err, idx) => (
                            <button
                              key={`${err.stepNumber}-${idx}`}
                              type="button"
                              onClick={() => {
                                const stepIdx =
                                  selectedEntry.execution.simulationResult?.steps.findIndex(
                                    (s) => s.stepNumber === err.stepNumber
                                  ) ?? -1;
                                if (stepIdx >= 0) {
                                  onSelectEntry(selectedEntry.executionId, stepIdx);
                                }
                              }}
                              className="w-full text-left p-1.5 rounded bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 hover:border-red-400 cursor-pointer space-y-0.5"
                            >
                              <div className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                                #{err.stepNumber} {err.nodeName} · {err.path}
                              </div>
                              <div className="text-[11px] text-red-700 dark:text-red-300 break-words">
                                {err.message}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-medium">{isZh ? 'HTTP 回應內容' : 'Response Body'}</span>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(
                            'resp',
                            JSON.stringify(selectedEntry.execution.responseBody, null, 2)
                          )
                        }
                        className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        {copiedKey === 'resp' ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedKey === 'resp' ? (isZh ? '已複製' : 'Copied') : isZh ? '複製' : 'Copy'}</span>
                      </button>
                    </div>
                    <pre className="p-2 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-800 dark:text-slate-200 overflow-x-auto max-h-52">
                      {JSON.stringify(selectedEntry.execution.responseBody, null, 2)}
                    </pre>
                  </div>
                </>
              )}

              {detailTab === 'request' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-slate-700 dark:text-slate-200 truncate">
                      {selectedEntry.execution.operation.method}{' '}
                      {selectedEntry.execution.operation.resolvedPath}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('curl', onBuildCurlForEntry(selectedEntry))}
                      className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedKey === 'curl' ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <FileCode2 className="w-3 h-3" />
                      )}
                      <span>
                        {copiedKey === 'curl'
                          ? isZh
                            ? '已複製 cURL'
                            : 'Copied cURL'
                          : isZh
                            ? '複製 cURL'
                            : 'Copy cURL'}
                      </span>
                    </button>
                  </div>

                  {selectedEntry.crashAtNode && (
                    <div className="px-2 py-1 rounded border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] font-mono text-amber-800 dark:text-amber-300">
                      {isZh ? '崩潰注入節點：' : 'Crash injected at: '}
                      {selectedEntry.crashAtNode}
                    </div>
                  )}

                  {Object.keys(selectedEntry.execution.request.headers).length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Headers
                      </div>
                      <pre className="p-2 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto max-h-28">
                        {JSON.stringify(selectedEntry.execution.request.headers, null, 2)}
                      </pre>
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-medium">Request Body</span>
                      {selectedEntry.execution.request.body !== undefined && (
                        <button
                          type="button"
                          onClick={() =>
                            copyText(
                              'req',
                              JSON.stringify(selectedEntry.execution.request.body, null, 2)
                            )
                          }
                          className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          {copiedKey === 'req' ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{isZh ? '複製' : 'Copy'}</span>
                        </button>
                      )}
                    </div>
                    <pre className="p-2 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-800 dark:text-slate-200 overflow-x-auto max-h-48">
                      {selectedEntry.execution.request.body !== undefined
                        ? JSON.stringify(selectedEntry.execution.request.body, null, 2)
                        : isZh
                          ? '（無 Body 載荷）'
                          : '(No request body)'}
                    </pre>
                  </div>
                </div>
              )}

              {detailTab === 'external' && (
                <div className="space-y-1.5">
                  {selectedEntry.execution.externalTraffic.length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-slate-400">
                      {isZh
                        ? '此筆請求未觸發外部 Mock 呼叫。'
                        : 'No external Mock HTTP calls were triggered.'}
                    </div>
                  ) : (
                    selectedEntry.execution.externalTraffic.map((log: TrafficLogEntry) => (
                      <button
                        key={log.id}
                        type="button"
                        onClick={() => onInspectExternalOp(log.opId, log.matchedRuleIndex)}
                        className="w-full px-2.5 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 text-left flex items-center justify-between gap-2 text-[11px] font-mono cursor-pointer transition-colors"
                      >
                        <span className="truncate text-slate-800 dark:text-slate-100">
                          {log.sagaStateName ? `${log.sagaStateName} → ` : ''}
                          {log.opId}
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0 tabular-nums">
                          <span className={`font-semibold ${httpToneText(log.responseStatus)}`}>
                            {log.responseStatus}
                          </span>
                          {log.matchedRuleIndex !== null && (
                            <span className="text-slate-400">R#{log.matchedRuleIndex + 1}</span>
                          )}
                          <span className="text-slate-400">{log.latencyMs}ms</span>
                          <ExternalLink className="w-3 h-3 text-slate-400" />
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
