'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  History,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Pin,
  Search,
  GitCompare,
  Crosshair,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ArrowUpToLine,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type { ExecutionHistoryEntry } from '@/lib/projectSim/types';
import { findFirstErrorStepIndex } from '@/lib/projectSim/executionHistory';

interface ExecutionHistoryQuickSwitcherProps {
  entries: ExecutionHistoryEntry[];
  selectedExecutionId: string | null;
  pendingNewCount: number;
  locale: Locale;
  onSelectEntry: (executionId: string, jumpToStepIdx?: number | null) => void;
  onOpenHistoryTab: () => void;
  onOpenCompareDialog: (baseId: string, targetId: string) => void;
  onDismissPendingNew: () => void;
}

function statusTone(code: number): string {
  if (code >= 200 && code < 300) {
    return code === 202
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-emerald-700 dark:text-emerald-400';
  }
  if (code >= 400 && code < 500) return 'text-orange-700 dark:text-orange-400';
  return 'text-red-700 dark:text-red-400';
}

export default function ExecutionHistoryQuickSwitcher({
  entries,
  selectedExecutionId,
  pendingNewCount,
  locale,
  onSelectEntry,
  onOpenHistoryTab,
  onOpenCompareDialog,
  onDismissPendingNew,
}: ExecutionHistoryQuickSwitcherProps) {
  const isZh = locale === 'zh-TW';
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const selectedIndex = useMemo(
    () => entries.findIndex((e) => e.executionId === selectedExecutionId),
    [entries, selectedExecutionId]
  );
  const currentEntry = selectedIndex >= 0 ? entries[selectedIndex] : null;
  const isViewingOlder = selectedIndex > 0;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => {
      const text = [
        `#${e.seqNo}`,
        e.label ?? '',
        e.execution.operation.method,
        e.execution.operation.resolvedPath,
        e.execution.businessKey ?? '',
        e.finalStatus,
        String(e.execution.httpStatus),
      ]
        .join(' ')
        .toLowerCase();
      return text.includes(q);
    });
  }, [entries, query]);

  if (entries.length === 0) {
    return null;
  }

  // Older = index + 1 (since entries are newest-first), Newer = index - 1
  const canGoOlder = selectedIndex >= 0 && selectedIndex < entries.length - 1;
  const canGoNewer = selectedIndex > 0;

  const comparePeerId =
    selectedIndex >= 0
      ? entries[selectedIndex + 1]?.executionId ?? entries[selectedIndex - 1]?.executionId ?? null
      : null;

  return (
    <div
      ref={containerRef}
      data-testid="canvas-history-quick-switcher"
      className="relative flex items-center gap-1 shrink-0"
    >
      {/* Prev (Older) / Next (Newer) arrows */}
      <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 overflow-hidden">
        <button
          type="button"
          disabled={!canGoOlder}
          onClick={() => {
            if (canGoOlder) onSelectEntry(entries[selectedIndex + 1].executionId);
          }}
          title={isZh ? '切換至較早一筆歷史請求' : 'Previous (older) execution'}
          aria-label={isZh ? '較早一筆歷史請求' : 'Previous execution'}
          className="h-6 px-1 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          data-testid="btn-history-quick-dropdown"
          aria-expanded={open}
          title={
            currentEntry
              ? `#${currentEntry.seqNo} · ${currentEntry.execution.operation.method} ${currentEntry.execution.operation.resolvedPath} · ${currentEntry.finalStatus}`
              : isZh
                ? '選擇歷史請求除錯'
                : 'Pick historical request to debug'
          }
          className="h-6 px-2 inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-800 dark:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer max-w-[240px]"
        >
          <History className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
          {currentEntry ? (
            <>
              <span className="font-bold tabular-nums shrink-0">#{currentEntry.seqNo}</span>
              <span className={`font-bold tabular-nums shrink-0 ${statusTone(currentEntry.execution.httpStatus)}`}>
                {currentEntry.execution.httpStatus}
              </span>
              <span className="truncate text-slate-600 dark:text-slate-300">
                {currentEntry.label || currentEntry.finalStatus}
              </span>
            </>
          ) : (
            <span className="font-sans text-slate-500">
              {isZh ? `歷史 (${entries.length})` : `History (${entries.length})`}
            </span>
          )}
          <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          disabled={!canGoNewer}
          onClick={() => {
            if (canGoNewer) onSelectEntry(entries[selectedIndex - 1].executionId);
          }}
          title={isZh ? '切換至較新一筆歷史請求' : 'Next (newer) execution'}
          aria-label={isZh ? '較新一筆歷史請求' : 'Next execution'}
          className="h-6 px-1 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Back to Latest / Background Live Arrival indicator */}
      {(isViewingOlder || pendingNewCount > 0) && (
        <button
          type="button"
          onClick={() => {
            onDismissPendingNew();
            if (entries[0]) onSelectEntry(entries[0].executionId);
          }}
          title={isZh ? '切換至最新一筆執行紀錄' : 'Jump to latest execution'}
          className="h-6 px-1.5 inline-flex items-center gap-1 rounded text-[11px] font-medium bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowUpToLine className="w-3 h-3" />
          <span>
            {pendingNewCount > 0
              ? isZh
                ? `+${pendingNewCount} 新請求`
                : `+${pendingNewCount} New`
              : isZh
                ? '回最新'
                : 'Latest'}
          </span>
        </button>
      )}

      {/* Quick Jump to First Error Step */}
      {currentEntry && currentEntry.hasError && currentEntry.hasSimulationTrace && (
        <button
          type="button"
          onClick={() => {
            const errIdx = findFirstErrorStepIndex(currentEntry);
            onSelectEntry(currentEntry.executionId, errIdx);
          }}
          title={isZh ? '定位至此筆請求的第一個異常步驟' : 'Jump to first error step'}
          className="h-6 px-1.5 inline-flex items-center gap-1 rounded text-[11px] font-semibold bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 hover:bg-red-100 dark:hover:bg-red-900/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Crosshair className="w-3 h-3" />
          <span className="hidden lg:inline">{isZh ? '錯誤點' : 'Error'}</span>
        </button>
      )}

      {/* Quick Compare with Previous */}
      {currentEntry && comparePeerId && (
        <button
          type="button"
          onClick={() => onOpenCompareDialog(comparePeerId, currentEntry.executionId)}
          title={isZh ? '與相鄰紀錄進行差異比對' : 'Diff against previous run'}
          className="h-6 px-1.5 inline-flex items-center gap-1 rounded text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <GitCompare className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">{isZh ? '比對' : 'Diff'}</span>
        </button>
      )}

      {/* Searchable Dropdown Popover */}
      {open && (
        <div
          role="listbox"
          aria-label={isZh ? '歷史請求快速切換清單' : 'Execution history switcher'}
          className="absolute left-0 top-8 z-40 w-80 max-h-96 flex flex-col rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden"
        >
          <div className="p-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isZh ? '快速篩選歷史紀錄…' : 'Filter executions…'}
                autoFocus
                className="w-full h-7 pl-6 pr-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenHistoryTab();
              }}
              className="px-2 h-7 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              {isZh ? '開啟清單' : 'Full List'}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400">
                {isZh ? '無符合條件的紀錄' : 'No matching executions'}
              </div>
            ) : (
              filtered.map((entry) => {
                const active = entry.executionId === selectedExecutionId;
                return (
                  <button
                    key={entry.executionId}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onSelectEntry(entry.executionId);
                      setOpen(false);
                    }}
                    className={`w-full px-3 py-2 text-left transition-colors cursor-pointer space-y-0.5 ${
                      active
                        ? 'bg-blue-50/80 dark:bg-blue-950/50'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {entry.pinned && (
                          <Pin className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                        )}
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
                          className={`font-mono text-[11px] font-bold tabular-nums shrink-0 ${statusTone(
                            entry.execution.httpStatus
                          )}`}
                        >
                          {entry.execution.httpStatus}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {entry.label ||
                            `${entry.execution.operation.method} ${entry.execution.operation.resolvedPath}`}
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                        {entry.execution.latencyMs}ms
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      <span>{entry.finalStatus}</span>
                      {entry.execution.businessKey && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{entry.execution.businessKey}</span>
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
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
