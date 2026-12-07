'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  X,
  ArrowLeftRight,
  GitCompare,
  AlertTriangle,
  Crosshair,
  CheckCircle2,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type {
  ExecutionHistoryEntry,
  StructuredDiffEntry,
} from '@/lib/projectSim/types';
import { computeExecutionDiff } from '@/lib/projectSim/executionHistory';

interface ExecutionDiffDialogProps {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  entries: ExecutionHistoryEntry[];
  baseId: string | null;
  targetId: string | null;
  locale: Locale;
  onChangePair: (baseId: string, targetId: string) => void;
  onJumpToEntryStep: (executionId: string, stepIndex: number) => void;
}

type DiffTab = 'steps' | 'request' | 'response-context' | 'external';

function formatCompact(val: unknown): string {
  if (val === undefined) return '—';
  if (val === null) return 'null';
  if (typeof val === 'string') return `"${val}"`;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  try {
    const s = JSON.stringify(val);
    return s.length > 140 ? `${s.slice(0, 140)}…` : s;
  } catch {
    return String(val);
  }
}

function formatDelta(n: number, unit = ''): string {
  if (n === 0) return `0${unit}`;
  return `${n > 0 ? '+' : ''}${n}${unit}`;
}

function StructuredDiffTable({
  title,
  rows,
  showUnchanged,
  isZh,
}: {
  title: string;
  rows: StructuredDiffEntry[];
  showUnchanged: boolean;
  isZh: boolean;
}) {
  const visible = useMemo(
    () => (showUnchanged ? rows : rows.filter((r) => r.kind !== 'unchanged')),
    [rows, showUnchanged]
  );
  const changedCount = useMemo(
    () => rows.filter((r) => r.kind !== 'unchanged').length,
    [rows]
  );

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-800 dark:text-slate-100">{title}</span>
        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          {changedCount} {isZh ? '項差異' : 'diff(s)'} / {rows.length} {isZh ? '總欄位' : 'keys'}
        </span>
      </div>
      {visible.length === 0 ? (
        <div className="px-3 py-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-xs text-slate-500 dark:text-slate-400">
          {isZh ? '兩筆紀錄此區塊內容完全一致。' : 'Identical between Base A and Target B.'}
        </div>
      ) : (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                <th className="py-1.5 px-2.5 font-medium w-48">{isZh ? '欄位路徑' : 'Field'}</th>
                <th className="py-1.5 px-2.5 font-medium w-20">{isZh ? '異動' : 'Kind'}</th>
                <th className="py-1.5 px-2.5 font-medium">{isZh ? '基準 A (Base)' : 'Base A'}</th>
                <th className="py-1.5 px-2.5 font-medium">{isZh ? '對照 B (Target)' : 'Target B'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
              {visible.map((row) => (
                <tr
                  key={row.path}
                  className={
                    row.kind === 'unchanged'
                      ? 'text-slate-500 dark:text-slate-400'
                      : row.kind === 'added'
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                        : row.kind === 'removed'
                          ? 'bg-red-50/40 dark:bg-red-950/20'
                          : 'bg-amber-50/40 dark:bg-amber-950/20'
                  }
                >
                  <td className="py-1.5 px-2.5 font-semibold text-slate-800 dark:text-slate-100 break-all align-top">
                    {row.path}
                  </td>
                  <td className="py-1.5 px-2.5 whitespace-nowrap align-top">
                    <span
                      className={
                        row.kind === 'added'
                          ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                          : row.kind === 'removed'
                            ? 'text-red-700 dark:text-red-400 font-semibold'
                            : row.kind === 'changed'
                              ? 'text-amber-700 dark:text-amber-400 font-semibold'
                              : 'text-slate-400'
                      }
                    >
                      {row.kind === 'added'
                        ? '+ ADD'
                        : row.kind === 'removed'
                          ? '- DEL'
                          : row.kind === 'changed'
                            ? '~ MOD'
                            : '= SAME'}
                    </span>
                  </td>
                  <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300 break-all align-top">
                    {formatCompact(row.before)}
                  </td>
                  <td className="py-1.5 px-2.5 text-slate-900 dark:text-slate-100 break-all align-top">
                    {formatCompact(row.after)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function ExecutionDiffDialog({
  dialogRef,
  entries,
  baseId,
  targetId,
  locale,
  onChangePair,
  onJumpToEntryStep,
}: ExecutionDiffDialogProps) {
  const isZh = locale === 'zh-TW';
  const headingId = useId();
  const [activeTab, setActiveTab] = useState<DiffTab>('steps');
  const [showUnchanged, setShowUnchanged] = useState(false);

  // Light-dismiss fallback for browsers without native closedby="any"
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || typeof window === 'undefined') return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dlg.close();
    };
    dlg.addEventListener('pointerdown', onDown);
    dlg.addEventListener('pointerup', onUp);
    return () => {
      dlg.removeEventListener('pointerdown', onDown);
      dlg.removeEventListener('pointerup', onUp);
    };
  }, [dialogRef]);

  const baseEntry = useMemo(
    () => entries.find((e) => e.executionId === baseId) ?? entries[1] ?? entries[0] ?? null,
    [entries, baseId]
  );
  const targetEntry = useMemo(
    () => entries.find((e) => e.executionId === targetId) ?? entries[0] ?? null,
    [entries, targetId]
  );

  const report = useMemo(() => {
    if (!baseEntry || !targetEntry) return null;
    return computeExecutionDiff(baseEntry, targetEntry);
  }, [baseEntry, targetEntry]);

  const entryOptionLabel = (e: ExecutionHistoryEntry) =>
    `#${e.seqNo} · HTTP ${e.execution.httpStatus} · ${e.label || e.finalStatus} · ${e.execution.operation.method} ${e.execution.operation.resolvedPath}`;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      {...({ closedby: 'any' } as Record<string, string>)}
      data-testid="execution-diff-dialog"
      className="m-auto w-[96vw] max-w-6xl h-[88vh] rounded-xl p-0 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-2xl backdrop:bg-slate-950/55 backdrop:backdrop-blur-[1px] overflow-hidden"
    >
      <div className="h-full flex flex-col overflow-hidden">
        {/* Header Bar */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-slate-50/70 dark:bg-slate-950/60">
          <div className="flex items-center gap-2 min-w-0">
            <GitCompare className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2 id={headingId} className="text-sm font-semibold truncate">
              {isZh ? '雙筆歷史請求差異比對' : 'Side-by-Side Execution Diff'}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={isZh ? '關閉差異比對' : 'Close diff dialog'}
            className="p-1 rounded-md text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selector Row: Base A vs Target B */}
        {baseEntry && targetEntry && report ? (
          <>
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 shrink-0 bg-white dark:bg-slate-900">
              <label className="flex-1 min-w-[220px] flex items-center gap-2 text-xs">
                <span className="font-mono font-bold text-slate-500 dark:text-slate-400 shrink-0">
                  A ({isZh ? '基準' : 'Base'})
                </span>
                <select
                  value={baseEntry.executionId}
                  onChange={(e) => onChangePair(e.target.value, targetEntry.executionId)}
                  className="flex-1 h-7 px-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-600"
                >
                  {entries.map((e) => (
                    <option key={e.executionId} value={e.executionId}>
                      {entryOptionLabel(e)}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={() => onChangePair(targetEntry.executionId, baseEntry.executionId)}
                title={isZh ? '對調基準 A 與對照 B' : 'Swap Base A and Target B'}
                className="h-7 px-2 inline-flex items-center gap-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>{isZh ? '對調' : 'Swap'}</span>
              </button>

              <label className="flex-1 min-w-[220px] flex items-center gap-2 text-xs">
                <span className="font-mono font-bold text-blue-700 dark:text-blue-400 shrink-0">
                  B ({isZh ? '對照' : 'Target'})
                </span>
                <select
                  value={targetEntry.executionId}
                  onChange={(e) => onChangePair(baseEntry.executionId, e.target.value)}
                  className="flex-1 h-7 px-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-600"
                >
                  {entries.map((e) => (
                    <option key={e.executionId} value={e.executionId}>
                      {entryOptionLabel(e)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* KPI Comparison Strip */}
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 shrink-0 bg-slate-50/50 dark:bg-slate-950/50">
              {[
                {
                  label: 'HTTP Status',
                  value: `${baseEntry.execution.httpStatus} → ${targetEntry.execution.httpStatus}`,
                  changed: report.metrics.httpStatusChanged,
                },
                {
                  label: isZh ? '最終狀態' : 'Final Status',
                  value: `${baseEntry.finalStatus} → ${targetEntry.finalStatus}`,
                  changed: report.metrics.finalStatusChanged,
                },
                {
                  label: isZh ? '延遲差' : 'Latency Δ',
                  value: `${formatDelta(report.metrics.latencyDeltaMs, 'ms')} (${baseEntry.execution.latencyMs}→${targetEntry.execution.latencyMs})`,
                  changed: Math.abs(report.metrics.latencyDeltaMs) >= 50,
                },
                {
                  label: isZh ? '步驟數差' : 'Steps Δ',
                  value: `${formatDelta(report.metrics.stepCountDelta)} (${baseEntry.stepCount}→${targetEntry.stepCount})`,
                  changed: report.metrics.stepCountDelta !== 0,
                },
                {
                  label: isZh ? 'SpEL 錯誤差' : 'SpEL Err Δ',
                  value: `${formatDelta(report.metrics.spelErrorDelta)} (${baseEntry.spelErrorCount}→${targetEntry.spelErrorCount})`,
                  changed: report.metrics.spelErrorDelta !== 0,
                },
                {
                  label: isZh ? '外部呼叫差' : 'HTTP Calls Δ',
                  value: `${formatDelta(report.metrics.externalCallDelta)} (${baseEntry.execution.externalTraffic.length}→${targetEntry.execution.externalTraffic.length})`,
                  changed: report.metrics.externalCallDelta !== 0,
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className={`px-2.5 py-1.5 rounded-md border ${
                    kpi.changed
                      ? 'border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/25'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                  }`}
                >
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">{kpi.label}</div>
                  <div className="font-mono text-xs font-semibold tabular-nums truncate mt-0.5">
                    {kpi.value}
                  </div>
                </div>
              ))}
            </div>

            {/* Tab Navigation Bar */}
            <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-white dark:bg-slate-900">
              <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                {(
                  [
                    {
                      id: 'steps',
                      label: isZh
                        ? `執行路徑分歧 (${report.stepRows.length})`
                        : `Step Path (${report.stepRows.length})`,
                    },
                    { id: 'request', label: isZh ? '請求差異' : 'Request Diff' },
                    {
                      id: 'response-context',
                      label: isZh ? '回應與 Context 差異' : 'Response & Context',
                    },
                    {
                      id: 'external',
                      label: isZh
                        ? `外部呼叫差異 (${report.externalCallRows.length})`
                        : `External Calls (${report.externalCallRows.length})`,
                    },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === t.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {(activeTab === 'request' || activeTab === 'response-context') && (
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showUnchanged}
                    onChange={(e) => setShowUnchanged(e.target.checked)}
                    className="rounded"
                  />
                  <span>{isZh ? '顯示未異動欄位' : 'Show unchanged keys'}</span>
                </label>
              )}
            </div>

            {/* Tab Content Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* TAB 1: STEP PATH & FIRST DIVERGENCE */}
              {activeTab === 'steps' && (
                <div className="space-y-3">
                  {report.firstDivergenceIndex !== null ? (
                    <div className="px-3 py-2 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>
                          {isZh
                            ? `偵測到兩筆執行軌跡於第 #${report.firstDivergenceIndex + 1} 步首次發生分歧`
                            : `First execution path divergence detected at Step #${report.firstDivergenceIndex + 1}`}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {report.stepRows[report.firstDivergenceIndex]?.baseStep && (
                          <button
                            type="button"
                            onClick={() => {
                              dialogRef.current?.close();
                              onJumpToEntryStep(
                                baseEntry.executionId,
                                report.stepRows[report.firstDivergenceIndex!]!.baseStep!.stepIndex
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-[11px] font-medium hover:bg-amber-100/70 dark:hover:bg-amber-900/40 cursor-pointer whitespace-nowrap"
                          >
                            <Crosshair className="w-3 h-3" />
                            <span>{isZh ? '檢視 A 分歧點' : 'Inspect A'}</span>
                          </button>
                        )}
                        {report.stepRows[report.firstDivergenceIndex]?.targetStep && (
                          <button
                            type="button"
                            onClick={() => {
                              dialogRef.current?.close();
                              onJumpToEntryStep(
                                targetEntry.executionId,
                                report.stepRows[report.firstDivergenceIndex!]!.targetStep!.stepIndex
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                          >
                            <Crosshair className="w-3 h-3" />
                            <span>{isZh ? '檢視 B 分歧點' : 'Inspect B'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : report.stepRows.length > 0 ? (
                    <div className="px-3 py-2 rounded-md border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/25 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-200">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        {isZh
                          ? `兩筆執行的 ${report.stepRows.length} 個 Saga 步驟路徑與節點狀態完全一致。`
                          : `All ${report.stepRows.length} Saga steps followed the identical path and statuses.`}
                      </span>
                    </div>
                  ) : (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      {isZh
                        ? '兩筆請求皆未產生 Saga 執行步驟（可能於 Entry Gateway 階段攔截或為查詢模式）。'
                        : 'Neither execution has Saga simulation steps (e.g. Gateway rejected or query-only).'}
                    </div>
                  )}

                  {report.stepRows.length > 0 && (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                            <th className="py-2 px-2.5 font-medium w-14">#</th>
                            <th className="py-2 px-2.5 font-medium">
                              {isZh ? `基準 A (#${baseEntry.seqNo})` : `Base A (#${baseEntry.seqNo})`}
                            </th>
                            <th className="py-2 px-2.5 font-medium">
                              {isZh
                                ? `對照 B (#${targetEntry.seqNo})`
                                : `Target B (#${targetEntry.seqNo})`}
                            </th>
                            <th className="py-2 px-2.5 font-medium w-56">
                              {isZh ? '差異摘要' : 'Differences'}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
                          {report.stepRows.map((row) => (
                            <tr
                              key={row.index}
                              className={
                                row.isFirstDivergence
                                  ? 'bg-amber-50/75 dark:bg-amber-950/35'
                                  : row.status === 'diverged' ||
                                      row.status === 'only-base' ||
                                      row.status === 'only-target'
                                    ? 'bg-red-50/35 dark:bg-red-950/15'
                                    : row.status === 'modified'
                                      ? 'bg-amber-50/35 dark:bg-amber-950/15'
                                      : ''
                              }
                            >
                              <td className="py-1.5 px-2.5 tabular-nums text-slate-500 align-top">
                                <span>#{row.index + 1}</span>
                                {row.isFirstDivergence && (
                                  <div className="font-sans text-[10px] font-bold text-amber-700 dark:text-amber-400">
                                    {isZh ? '首分歧' : '1st Diff'}
                                  </div>
                                )}
                              </td>
                              <td className="py-1.5 px-2.5 align-top">
                                {row.baseStep ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      dialogRef.current?.close();
                                      onJumpToEntryStep(
                                        baseEntry.executionId,
                                        row.baseStep!.stepIndex
                                      );
                                    }}
                                    className="text-left hover:underline cursor-pointer space-y-0.5"
                                  >
                                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                                      {row.baseStep.machineName} / {row.baseStep.nodeName}
                                    </div>
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                      {row.baseStep.phase} · {row.baseStep.status}
                                      {row.baseStep.httpStatus !== undefined
                                        ? ` · HTTP ${row.baseStep.httpStatus}`
                                        : ''}
                                      {row.baseStep.spelErrorCount > 0
                                        ? ` · SpEL×${row.baseStep.spelErrorCount}`
                                        : ''}
                                    </div>
                                  </button>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-1.5 px-2.5 align-top">
                                {row.targetStep ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      dialogRef.current?.close();
                                      onJumpToEntryStep(
                                        targetEntry.executionId,
                                        row.targetStep!.stepIndex
                                      );
                                    }}
                                    className="text-left hover:underline cursor-pointer space-y-0.5"
                                  >
                                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                                      {row.targetStep.machineName} / {row.targetStep.nodeName}
                                    </div>
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                      {row.targetStep.phase} · {row.targetStep.status}
                                      {row.targetStep.httpStatus !== undefined
                                        ? ` · HTTP ${row.targetStep.httpStatus}`
                                        : ''}
                                      {row.targetStep.spelErrorCount > 0
                                        ? ` · SpEL×${row.targetStep.spelErrorCount}`
                                        : ''}
                                    </div>
                                  </button>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-1.5 px-2.5 align-top text-slate-600 dark:text-slate-300">
                                {row.differences.length === 0 ? (
                                  <span className="text-slate-400">
                                    {isZh ? '一致' : 'Same'}
                                  </span>
                                ) : (
                                  <div className="space-y-0.5">
                                    {row.differences.map((d, idx) => (
                                      <div key={idx} className="break-words">
                                        {d}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: REQUEST DIFF */}
              {activeTab === 'request' && (
                <div className="space-y-4">
                  <StructuredDiffTable
                    title={isZh ? '請求 Body 差異' : 'Request Body Diff'}
                    rows={report.requestBodyDiff}
                    showUnchanged={showUnchanged}
                    isZh={isZh}
                  />
                  <StructuredDiffTable
                    title={isZh ? '路徑參數差異 (Path Params)' : 'Path Parameters Diff'}
                    rows={report.requestPathDiff}
                    showUnchanged={showUnchanged}
                    isZh={isZh}
                  />
                  <StructuredDiffTable
                    title={isZh ? '查詢參數差異 (Query Params)' : 'Query Parameters Diff'}
                    rows={report.requestQueryDiff}
                    showUnchanged={showUnchanged}
                    isZh={isZh}
                  />
                  <StructuredDiffTable
                    title={isZh ? 'HTTP 標頭差異 (Headers)' : 'Request Headers Diff'}
                    rows={report.requestHeadersDiff}
                    showUnchanged={showUnchanged}
                    isZh={isZh}
                  />
                </div>
              )}

              {/* TAB 3: RESPONSE & FINAL CONTEXT DIFF */}
              {activeTab === 'response-context' && (
                <div className="space-y-4">
                  <StructuredDiffTable
                    title={isZh ? 'HTTP 回應 Body 差異' : 'HTTP Response Body Diff'}
                    rows={report.responseBodyDiff}
                    showUnchanged={showUnchanged}
                    isZh={isZh}
                  />
                  <StructuredDiffTable
                    title={isZh ? '最終 Saga Context 變數差異' : 'Final Saga Context Diff'}
                    rows={report.finalContextDiff}
                    showUnchanged={showUnchanged}
                    isZh={isZh}
                  />
                </div>
              )}

              {/* TAB 4: EXTERNAL MOCK CALLS DIFF */}
              {activeTab === 'external' && (
                <div>
                  {report.externalCallRows.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      {isZh
                        ? '兩筆請求皆未觸發外部 Mock HTTP 呼叫。'
                        : 'Neither run triggered external Mock HTTP calls.'}
                    </div>
                  ) : (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                            <th className="py-2 px-2.5 font-medium w-12">#</th>
                            <th className="py-2 px-2.5 font-medium">
                              {isZh ? `基準 A (#${baseEntry.seqNo})` : `Base A (#${baseEntry.seqNo})`}
                            </th>
                            <th className="py-2 px-2.5 font-medium">
                              {isZh
                                ? `對照 B (#${targetEntry.seqNo})`
                                : `Target B (#${targetEntry.seqNo})`}
                            </th>
                            <th className="py-2 px-2.5 font-medium w-52">
                              {isZh ? '差異' : 'Diff'}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
                          {report.externalCallRows.map((row) => (
                            <tr
                              key={row.index}
                              className={
                                row.status === 'same'
                                  ? ''
                                  : row.status === 'changed'
                                    ? 'bg-amber-50/40 dark:bg-amber-950/20'
                                    : 'bg-red-50/35 dark:bg-red-950/15'
                              }
                            >
                              <td className="py-1.5 px-2.5 tabular-nums text-slate-500">
                                #{row.index + 1}
                              </td>
                              <td className="py-1.5 px-2.5">
                                {row.base ? (
                                  <div>
                                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                                      {row.base.sagaStateName ? `${row.base.sagaStateName} → ` : ''}
                                      {row.base.opId}
                                    </div>
                                    <div className="text-[10px] text-slate-500">
                                      HTTP {row.base.responseStatus}
                                      {row.base.matchedRuleIndex !== null
                                        ? ` · R#${row.base.matchedRuleIndex + 1}`
                                        : ''}
                                      {` · ${row.base.latencyMs}ms`}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-1.5 px-2.5">
                                {row.target ? (
                                  <div>
                                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                                      {row.target.sagaStateName
                                        ? `${row.target.sagaStateName} → `
                                        : ''}
                                      {row.target.opId}
                                    </div>
                                    <div className="text-[10px] text-slate-500">
                                      HTTP {row.target.responseStatus}
                                      {row.target.matchedRuleIndex !== null
                                        ? ` · R#${row.target.matchedRuleIndex + 1}`
                                        : ''}
                                      {` · ${row.target.latencyMs}ms`}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300">
                                {row.differences.length === 0
                                  ? isZh
                                    ? '一致'
                                    : 'Same'
                                  : row.differences.join(' · ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-xs text-slate-500">
            {isZh ? '至少需要兩筆歷史請求才能進行差異比對。' : 'At least two executions are required to compare.'}
          </div>
        )}
      </div>
    </dialog>
  );
}
