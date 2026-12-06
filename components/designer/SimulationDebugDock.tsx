'use client';

import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  SkipBack,
  SkipForward,
  Code2,
  Crosshair,
  Layers,
  GitBranch,
  Undo2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Search,
  CircleDot,
  Globe,
  ExternalLink,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import {
  SimulationResult,
  SimulationStep,
} from '@/lib/saga/types';
import type { TrafficLogEntry } from '@/lib/projectSim/types';
import { Locale } from '@/lib/saga/i18n';

type DockTab = 'context' | 'evaluation' | 'stack' | 'http';

interface SimulationDebugDockProps {
  result: SimulationResult | null;
  activeStepIndex: number | null;
  open: boolean;
  height: number;
  isFullscreen?: boolean;
  locale: Locale;
  externalTrafficLogs?: TrafficLogEntry[];
  onInspectExternalOp?: (opId: string, ruleIndex?: number | null) => void;
  onToggleOpen: () => void;
  onToggleFullscreen?: () => void;
  onStartResize: (e: React.PointerEvent<HTMLDivElement>) => void;
  onSelectStep: (idx: number) => void;
  onStepPrev: () => void;
  onStepNext: () => void;
  onLocateStepInSource: (step: SimulationStep) => void;
  onFocusStepOnCanvas: (step: SimulationStep) => void;
}

function formatCompactValue(val: unknown): string {
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';
  if (typeof val === 'string') return `"${val}"`;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  try {
    const s = JSON.stringify(val);
    return s.length > 96 ? `${s.slice(0, 96)}…` : s;
  } catch {
    return String(val);
  }
}

function formatPrettyJson(val: unknown): string {
  if (val === undefined) return 'undefined';
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

export default function SimulationDebugDock({
  result,
  activeStepIndex,
  open,
  height,
  isFullscreen = false,
  locale,
  externalTrafficLogs,
  onInspectExternalOp,
  onToggleOpen,
  onToggleFullscreen,
  onStartResize,
  onSelectStep,
  onStepPrev,
  onStepNext,
  onLocateStepInSource,
  onFocusStepOnCanvas,
}: SimulationDebugDockProps) {
  const [activeTab, setActiveTab] = useState<DockTab>('context');
  const [contextSearch, setContextSearch] = useState('');
  const [showFullSnapshot, setShowFullSnapshot] = useState(false);

  const steps = useMemo(() => result?.steps ?? [], [result]);
  const safeIndex =
    steps.length > 0
      ? Math.max(
          0,
          Math.min(
            steps.length - 1,
            activeStepIndex !== null ? activeStepIndex : steps.length - 1
          )
        )
      : null;
  const activeStep = safeIndex !== null ? steps[safeIndex] : null;

  const filteredDiffs = useMemo(() => {
    if (!activeStep?.contextDiff) return [];
    const q = contextSearch.trim().toLowerCase();
    if (!q) return activeStep.contextDiff;
    return activeStep.contextDiff.filter(
      (d) =>
        d.key.toLowerCase().includes(q) ||
        formatCompactValue(d.before).toLowerCase().includes(q) ||
        formatCompactValue(d.after).toLowerCase().includes(q)
    );
  }, [activeStep, contextSearch]);

  const filteredContextEntries = useMemo(() => {
    if (!activeStep?.contextSnapshot) return [];
    const q = contextSearch.trim().toLowerCase();
    const entries = Object.entries(activeStep.contextSnapshot);
    if (!q) return entries;
    return entries.filter(
      ([k, v]) =>
        k.toLowerCase().includes(q) ||
        formatCompactValue(v).toLowerCase().includes(q)
    );
  }, [activeStep, contextSearch]);

  const isZh = locale === 'zh-TW';
  const isExpanded = open || isFullscreen;

  const firstSpelErrorStepIdx = useMemo(
    () => steps.findIndex((s) => (s.spelErrors?.length ?? 0) > 0),
    [steps]
  );
  const totalRunSpelErrors = useMemo(() => {
    if (result?.spelErrors) return result.spelErrors.length;
    return steps.reduce((acc, s) => acc + (s.spelErrors?.length ?? 0), 0);
  }, [result, steps]);
  const activeStepSpelErrors = activeStep?.spelErrors ?? [];

  return (
    <section
      aria-label={isZh ? '模擬除錯檢視器' : 'Simulation Debugger Dock'}
      style={!isFullscreen && open ? { height } : undefined}
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-white dark:bg-slate-900 flex flex-col select-none'
          : 'relative shrink-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-col select-none'
      }
    >
      {/* Top Drag Resize Handle (only when expanded and not fullscreen) */}
      {open && !isFullscreen && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={isZh ? '調整除錯面板高度' : 'Resize debugger dock height'}
          onPointerDown={onStartResize}
          className="absolute -top-1.5 inset-x-0 h-3 cursor-row-resize z-20 group flex items-center justify-center"
        >
          <div className="h-0.5 w-full bg-transparent group-hover:bg-blue-500/70 transition-colors" />
        </div>
      )}

      {/* Dock Header Bar */}
      <div className="h-9 px-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-slate-50/70 dark:bg-slate-950/60">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={isFullscreen && onToggleFullscreen ? onToggleFullscreen : onToggleOpen}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
            <span>{isZh ? '除錯時間軸與診斷' : 'Debug Timeline & Inspector'}</span>
          </button>

          {totalRunSpelErrors > 0 && (
            <button
              type="button"
              data-testid="btn-jump-spel-error"
              onClick={() => {
                if (!open) onToggleOpen();
                if (firstSpelErrorStepIdx >= 0) onSelectStep(firstSpelErrorStepIdx);
                setActiveTab('evaluation');
              }}
              title={
                isZh
                  ? '跳轉至發生 SpringEL 解析錯誤的步驟'
                  : 'Jump to the first step with SpringEL errors'
              }
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/70 border border-red-300 dark:border-red-800 text-[11px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-200/80 dark:hover:bg-red-900/70 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span>
                {isZh
                  ? `SpEL 錯誤 (${totalRunSpelErrors})`
                  : `SpEL Errors (${totalRunSpelErrors})`}
              </span>
            </button>
          )}

          {activeStep && safeIndex !== null && (
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-slate-700 dark:text-slate-200">
                #{activeStep.stepNumber}/{steps.length}
              </span>
              <span aria-hidden="true">/</span>
              <span className="text-sky-700 dark:text-sky-400 truncate max-w-[180px]">
                {activeStep.machineName}
              </span>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100 truncate max-w-[180px]">
                {activeStep.nodeName}
              </span>
              {activeStep.hitBreakpoint && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-600 dark:text-red-400 font-sans font-medium">
                    {isZh ? '斷點暫停' : 'Breakpoint'}
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Right Controls: Step Prev/Next + Locate YAML + Tab Switcher */}
        <div className="flex items-center gap-2 shrink-0">
          {activeStep && safeIndex !== null && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={safeIndex <= 0}
                onClick={onStepPrev}
                title={isZh ? '上一步' : 'Previous step'}
                aria-label={isZh ? '上一步' : 'Previous step'}
                className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={safeIndex >= steps.length - 1}
                onClick={onStepNext}
                title={isZh ? '下一步' : 'Next step'}
                aria-label={isZh ? '下一步' : 'Next step'}
                className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onFocusStepOnCanvas(activeStep)}
                title={isZh ? '聚焦畫布節點' : 'Focus node on canvas'}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Crosshair className="w-3 h-3" />
                <span className="hidden md:inline">{isZh ? '聚焦節點' : 'Focus'}</span>
              </button>
              <button
                type="button"
                onClick={() => onLocateStepInSource(activeStep)}
                title={isZh ? '跳轉至對應 YAML 原始碼（保留模擬現場）' : 'Jump to YAML source (keeps simulation trace)'}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Code2 className="w-3 h-3" />
                <span>{isZh ? '定位原始碼' : 'YAML Source'}</span>
              </button>
            </div>
          )}

          {isExpanded && (
            <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md">
              {(
                [
                  { id: 'context', zh: 'Context 差異', en: 'Context Diff' },
                  {
                    id: 'evaluation',
                    zh:
                      activeStepSpelErrors.length > 0
                        ? `決策與求值 (${activeStepSpelErrors.length} 錯誤)`
                        : '決策與求值',
                    en:
                      activeStepSpelErrors.length > 0
                        ? `Evaluation (${activeStepSpelErrors.length} err)`
                        : 'Evaluation',
                  },
                  { id: 'stack', zh: '補償與堆疊', en: 'Comp & Stack' },
                  ...(externalTrafficLogs !== undefined
                    ? [
                        {
                          id: 'http' as const,
                          zh: `外部 HTTP (${externalTrafficLogs.length})`,
                          en: `HTTP Calls (${externalTrafficLogs.length})`,
                        },
                      ]
                    : []),
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {isZh ? tab.zh : tab.en}
                </button>
              ))}
            </div>
          )}

          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              data-testid="btn-toggle-dock-fullscreen"
              title={
                isFullscreen
                  ? isZh
                    ? '退出全螢幕 (Esc)'
                    : 'Exit fullscreen (Esc)'
                  : isZh
                    ? '放大至全螢幕'
                    : 'Expand to fullscreen'
              }
              aria-label={
                isFullscreen
                  ? isZh
                    ? '退出全螢幕'
                    : 'Exit fullscreen'
                  : isZh
                    ? '放大至全螢幕'
                    : 'Expand to fullscreen'
              }
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isFullscreen
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{isZh ? '退出全螢幕' : 'Exit'}</span>
                </>
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Expanded Body */}
      {isExpanded && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden select-text">
          {/* Interactive Horizontal Timeline Bar */}
          {steps.length > 0 && (
            <div className="px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0 bg-white dark:bg-slate-900">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                {isZh ? '時間軸' : 'Timeline'}
              </span>
              <div
                className="flex-1 flex items-center gap-0.5 overflow-x-auto py-0.5"
                role="tablist"
                aria-label={isZh ? '模擬步驟時間軸' : 'Simulation step timeline'}
              >
                {steps.map((s, idx) => {
                  const isCurrent = idx === safeIndex;
                  const isSub = (s.depth ?? 0) > 0;
                  const tone =
                    s.status === 'COMPENSATED'
                      ? 'bg-indigo-500 dark:bg-indigo-400'
                      : s.status === 'FA'
                        ? 'bg-red-500 dark:bg-red-400'
                        : s.status === 'UN'
                          ? 'bg-amber-500 dark:bg-amber-400'
                          : isSub
                            ? 'bg-sky-500 dark:bg-sky-400'
                            : 'bg-emerald-500 dark:bg-emerald-400';

                  const hasSpelErr = (s.spelErrors?.length ?? 0) > 0;
                  return (
                    <button
                      key={s.stepNumber}
                      type="button"
                      onClick={() => onSelectStep(idx)}
                      title={`#${s.stepNumber} [${s.machineName}] ${s.nodeName} (${s.status})${
                        hasSpelErr ? ` · ${s.spelErrors!.length} SpEL error(s)` : ''
                      }`}
                      className={`relative h-5 min-w-[14px] flex-1 max-w-[44px] rounded-[3px] transition-all cursor-pointer flex items-center justify-center ${
                        isCurrent
                          ? 'ring-2 ring-blue-600 dark:ring-blue-400 ring-offset-1 dark:ring-offset-slate-900 z-10 opacity-100'
                          : idx < (safeIndex ?? 0)
                            ? 'opacity-80 hover:opacity-100'
                            : 'opacity-35 hover:opacity-75'
                      } ${tone}`}
                    >
                      <span className="text-[10px] font-mono font-semibold text-white tabular-nums leading-none">
                        {s.stepNumber}
                      </span>
                      {hasSpelErr && (
                        <span
                          aria-label="SpEL Error"
                          className="absolute -top-1 -left-0.5 w-2 h-2 rounded-full bg-red-600 border border-white dark:border-slate-900"
                        />
                      )}
                      {s.hitBreakpoint && (
                        <span
                          aria-label="Breakpoint"
                          className="absolute -top-1 -right-0.5 w-2 h-2 rounded-full bg-red-600 border border-white dark:border-slate-900"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                {(safeIndex ?? 0) + 1} / {steps.length}
              </span>
            </div>
          )}

          {/* Inspector Content Area */}
          {!activeStep ? (
            <div className="flex-1 flex items-center justify-center p-4 text-xs text-slate-500 dark:text-slate-400">
              {isZh
                ? '尚未產生模擬軌跡。請於右側點選「執行」或選擇情境劇本開始追蹤。'
                : 'No active simulation trace. Run a simulation or select a scenario on the right panel.'}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-3">
              {/* TAB 1: CONTEXT DIFF & SNAPSHOT */}
              {activeTab === 'context' && (
                <div className="space-y-2.5">
                  {activeStepSpelErrors.length > 0 && (
                    <div className="p-2.5 rounded-md border border-red-300 dark:border-red-800 bg-red-50/80 dark:bg-red-950/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-start gap-2 min-w-0">
                        <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="font-semibold text-red-800 dark:text-red-200">
                            {isZh
                              ? `本步驟有 ${activeStepSpelErrors.length} 筆 SpringEL 解析／執行錯誤`
                              : `${activeStepSpelErrors.length} SpringEL parse/eval error(s) in this step`}
                          </div>
                          <div className="font-mono text-[11px] text-red-700 dark:text-red-300 truncate">
                            {activeStepSpelErrors[0].path}: {activeStepSpelErrors[0].message}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('evaluation')}
                        className="px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {isZh ? '檢視詳細錯誤' : 'Inspect Details'}
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {isZh ? '本步驟 Context 異動' : 'Step Context Changes'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {activeStep.contextDiff?.length ?? 0}{' '}
                        {isZh ? '項變更' : 'change(s)'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {Object.keys(activeStep.contextSnapshot).length}{' '}
                        {isZh ? '總欄位' : 'total keys'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="relative">
                        <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={contextSearch}
                          onChange={(e) => setContextSearch(e.target.value)}
                          placeholder={isZh ? '篩選欄位...' : 'Filter keys...'}
                          className="h-6 pl-6 pr-2 w-40 text-[11px] font-mono bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowFullSnapshot((v) => !v)}
                        className={`h-6 px-2 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          showFullSnapshot
                            ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {showFullSnapshot
                          ? isZh
                            ? '檢視僅異動'
                            : 'Diff Only'
                          : isZh
                            ? '檢視完整快照'
                            : 'Full Snapshot'}
                      </button>
                    </div>
                  </div>

                  {!showFullSnapshot ? (
                    filteredDiffs.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                        {isZh
                          ? '此步驟未異動任何 Context 欄位（可點右上「檢視完整快照」查閱所有變數）。'
                          : 'No context variables changed in this step. Toggle "Full Snapshot" to inspect all keys.'}
                      </p>
                    ) : (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                              <th className="py-1.5 px-2.5 font-medium w-40">
                                {isZh ? '欄位名稱' : 'Key'}
                              </th>
                              <th className="py-1.5 px-2.5 font-medium w-20">
                                {isZh ? '異動' : 'Kind'}
                              </th>
                              <th className="py-1.5 px-2.5 font-medium">
                                {isZh ? '變更前 (Before)' : 'Before'}
                              </th>
                              <th className="py-1.5 px-2.5 font-medium">
                                {isZh ? '變更後 (After)' : 'After'}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono text-[11px]">
                            {filteredDiffs.map((diff) => (
                              <tr
                                key={diff.key}
                                className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top"
                              >
                                <td className="py-1.5 px-2.5 font-semibold text-slate-800 dark:text-slate-100 break-all">
                                  {diff.key}
                                </td>
                                <td className="py-1.5 px-2.5 whitespace-nowrap">
                                  <span
                                    className={
                                      diff.kind === 'added'
                                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                        : diff.kind === 'removed'
                                          ? 'text-red-700 dark:text-red-400 font-semibold'
                                          : 'text-amber-700 dark:text-amber-400 font-semibold'
                                    }
                                  >
                                    {diff.kind === 'added'
                                      ? '+ ADD'
                                      : diff.kind === 'removed'
                                        ? '- DEL'
                                        : '~ MOD'}
                                  </span>
                                </td>
                                <td className="py-1.5 px-2.5 text-slate-500 dark:text-slate-400 break-all">
                                  {diff.kind === 'added'
                                    ? '—'
                                    : formatCompactValue(diff.before)}
                                </td>
                                <td className="py-1.5 px-2.5 text-slate-800 dark:text-slate-200 break-all">
                                  {diff.kind === 'removed' ? (
                                    '—'
                                  ) : typeof diff.after === 'object' &&
                                    diff.after !== null ? (
                                    <pre className="whitespace-pre-wrap text-[11px] bg-slate-50 dark:bg-slate-950 p-1.5 rounded border border-slate-200/80 dark:border-slate-800 overflow-x-auto">
                                      {formatPrettyJson(diff.after)}
                                    </pre>
                                  ) : (
                                    formatCompactValue(diff.after)
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )
                  ) : (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                            <th className="py-1.5 px-2.5 font-medium w-48">
                              {isZh ? '欄位名稱' : 'Key'}
                            </th>
                            <th className="py-1.5 px-2.5 font-medium">
                              {isZh ? '當前值 (Snapshot)' : 'Current Value'}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono text-[11px]">
                          {filteredContextEntries.map(([k, v]) => (
                            <tr key={k} className="align-top">
                              <td className="py-1.5 px-2.5 font-semibold text-slate-800 dark:text-slate-100 break-all">
                                {k}
                              </td>
                              <td className="py-1.5 px-2.5 text-slate-700 dark:text-slate-300 break-all">
                                {typeof v === 'object' && v !== null ? (
                                  <pre className="whitespace-pre-wrap text-[11px] bg-slate-50 dark:bg-slate-950 p-1.5 rounded border border-slate-200/80 dark:border-slate-800 overflow-x-auto">
                                    {formatPrettyJson(v)}
                                  </pre>
                                ) : (
                                  formatCompactValue(v)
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

              {/* TAB 2: CHOICE / STATUS / INPUT-OUTPUT EVALUATION */}
              {activeTab === 'evaluation' && (
                <div className="space-y-3">
                  {/* Detailed SpringEL Parse / Evaluation Errors */}
                  {activeStepSpelErrors.length > 0 && (
                    <div
                      data-testid="spel-error-diagnostics"
                      className="space-y-2 rounded-md border border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/35 p-2.5"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-red-800 dark:text-red-200">
                        <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                        <span>
                          {isZh
                            ? `SpringEL 解析／執行錯誤詳細資訊 (${activeStepSpelErrors.length})`
                            : `SpringEL Parse / Evaluation Errors (${activeStepSpelErrors.length})`}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {activeStepSpelErrors.map((err, eIdx) => (
                          <div
                            key={`${err.scope}-${err.path}-${eIdx}`}
                            className="rounded border border-red-200 dark:border-red-900/80 bg-white dark:bg-slate-900 p-2 space-y-1.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 font-mono text-[10px] font-bold">
                                {err.scope}
                              </span>
                              <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100 break-all">
                                {err.path}
                              </span>
                              {err.position !== undefined && (
                                <span className="font-mono text-[10px] text-red-600 dark:text-red-400">
                                  {isZh ? `位置 ${err.position}` : `pos ${err.position}`}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-medium text-red-700 dark:text-red-300 break-words">
                              {err.message}
                            </div>
                            <div className="space-y-1.5 font-mono text-[11px]">
                              <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 overflow-x-auto">
                                <div className="font-sans text-[10px] text-slate-400 select-none mb-0.5">
                                  {isZh ? '原始表達式' : 'Raw Expression'}
                                </div>
                                <div className="whitespace-pre">{err.expression}</div>
                                {!err.normalizedExpression &&
                                  err.position !== undefined &&
                                  err.position >= 0 &&
                                  err.position <= err.expression.length && (
                                    <div className="whitespace-pre text-red-600 dark:text-red-400 font-bold">
                                      {' '.repeat(err.position)}^
                                    </div>
                                  )}
                              </div>
                              {err.normalizedExpression && (
                                <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 overflow-x-auto">
                                  <div className="font-sans text-[10px] text-slate-400 select-none mb-0.5">
                                    {isZh ? '正規化 SpEL' : 'Normalized SpEL'}
                                  </div>
                                  <div className="whitespace-pre">{err.normalizedExpression}</div>
                                  {err.position !== undefined &&
                                    err.position >= 0 &&
                                    err.position <= err.normalizedExpression.length && (
                                      <div className="whitespace-pre text-red-600 dark:text-red-400 font-bold">
                                        {' '.repeat(err.position)}^
                                      </div>
                                    )}
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Choice Branch Evaluation Table */}
                  {activeStep.choiceEvaluations &&
                  activeStep.choiceEvaluations.length > 0 ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                        <GitBranch className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>
                          {isZh
                            ? 'Choice 條件逐條求值追蹤'
                            : 'Choice Condition Evaluation Trace'}
                        </span>
                      </div>

                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                        {activeStep.choiceEvaluations.map((branch, bIdx) => (
                          <div
                            key={`${branch.edgeId}-${bIdx}`}
                            className={`p-2.5 text-xs ${
                              branch.error
                                ? 'bg-red-50/70 dark:bg-red-950/30'
                                : branch.matched
                                  ? 'bg-emerald-50/60 dark:bg-emerald-950/25'
                                  : 'bg-white dark:bg-slate-900'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0 font-mono">
                                {branch.error ? (
                                  <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                                ) : branch.matched ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                ) : (
                                  <XCircle className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                                )}
                                <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                  {branch.isDefault
                                    ? 'Default'
                                    : branch.expression || '(empty)'}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 font-mono text-[11px] shrink-0">
                                <span
                                  className={
                                    branch.error
                                      ? 'text-red-700 dark:text-red-400 font-semibold'
                                      : branch.matched
                                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                        : 'text-slate-400 dark:text-slate-500'
                                  }
                                >
                                  {branch.error ? 'ERROR' : branch.matched ? 'MATCHED' : 'FALSE'}
                                </span>
                                <span aria-hidden="true" className="text-slate-400">
                                  →
                                </span>
                                <span className="text-slate-700 dark:text-slate-200">
                                  {branch.target}
                                </span>
                              </div>
                            </div>

                            {branch.error && (
                              <div className="mt-1.5 pl-5 text-[11px] font-mono text-red-700 dark:text-red-300 break-words">
                                {branch.error}
                              </div>
                            )}

                            {/* Atomic sub-clauses with resolved runtime operand values */}
                            {branch.clauses.length > 0 && (
                              <div className="mt-2 pl-5 space-y-1">
                                {branch.clauses.map((clause, cIdx) => (
                                  <div
                                    key={cIdx}
                                    className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-slate-600 dark:text-slate-300"
                                  >
                                    <span
                                      className={
                                        clause.result
                                          ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                          : 'text-red-600 dark:text-red-400 font-semibold'
                                      }
                                    >
                                      [{clause.result ? 'TRUE' : 'FALSE'}]
                                    </span>
                                    <span>{clause.expression}</span>
                                    {clause.resolvedOperands.length > 0 && (
                                      <span className="text-slate-400 dark:text-slate-500">
                                        (
                                        {clause.resolvedOperands
                                          .map(
                                            (op) =>
                                              `${op.token} = ${formatCompactValue(op.value)}`
                                          )
                                          .join(', ')}
                                        )
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {/* Seata Status Matrix Rules */}
                  {activeStep.statusRuleEvaluations &&
                  activeStep.statusRuleEvaluations.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {isZh ? 'Seata Status 狀態矩陣判定' : 'Seata Status Matrix Evaluation'}
                      </div>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden font-mono text-[11px]">
                        {activeStep.statusRuleEvaluations.map((rule, idx) => (
                          <div
                            key={idx}
                            className={`px-2.5 py-1.5 space-y-1 ${
                              rule.error
                                ? 'bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-200'
                                : rule.matched
                                  ? 'bg-blue-50/70 dark:bg-blue-950/30 text-slate-900 dark:text-slate-100 font-semibold'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate">{rule.expression}</span>
                              <span className="shrink-0">
                                → {rule.targetStatus}{' '}
                                {rule.error
                                  ? '(ERROR)'
                                  : rule.matched
                                    ? isZh
                                      ? '(命中)'
                                      : '(HIT)'
                                    : ''}
                              </span>
                            </div>
                            {rule.error && (
                              <div className="text-[11px] text-red-700 dark:text-red-300 break-words">
                                {rule.error}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {/* Resolved Input & Raw Result Side-by-Side */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        {isZh ? '解析後 Input 參數' : 'Resolved Input'}
                      </div>
                      <pre className={`p-2 text-[11px] font-mono bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto ${isFullscreen ? 'max-h-[45vh]' : 'max-h-36'}`}>
                        {activeStep.resolvedInput !== undefined
                          ? formatPrettyJson(activeStep.resolvedInput)
                          : isZh
                            ? '（無 Input 定義）'
                            : '(No Input defined)'}
                      </pre>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        {isZh ? '任務回傳值 (#root)' : 'Task Return Value (#root)'}
                      </div>
                      <pre className={`p-2 text-[11px] font-mono bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto ${isFullscreen ? 'max-h-[45vh]' : 'max-h-36'}`}>
                        {activeStep.rawResult !== undefined
                          ? formatPrettyJson(activeStep.rawResult)
                          : isZh
                            ? '（無回傳載荷）'
                            : '(No return payload)'}
                      </pre>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: LIFO COMPENSATION STACK & CALL STACK */}
              {activeTab === 'stack' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* LIFO Compensation Stack */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                        <Undo2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span>
                          {isZh
                            ? 'LIFO 補償堆疊（由頂端優先逆序執行）'
                            : 'LIFO Compensation Stack (Top Unwinds First)'}
                        </span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {activeStep.compensationStackSnapshot?.length ?? 0}
                      </span>
                    </div>

                    {!activeStep.compensationStackSnapshot ||
                    activeStep.compensationStackSnapshot.length === 0 ? (
                      <div className="p-3 rounded-md border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                        {isZh
                          ? '此時點尚無已註冊的待補償任務。'
                          : 'No compensable tasks registered on the LIFO stack at this step.'}
                      </div>
                    ) : (
                      <ol className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                        {[...activeStep.compensationStackSnapshot]
                          .reverse()
                          .map((entry, idx) => (
                            <li
                              key={entry.id}
                              className="px-2.5 py-2 text-xs flex items-center justify-between gap-2 bg-white dark:bg-slate-900"
                            >
                              <div className="min-w-0">
                                <div className="font-mono font-semibold text-slate-800 dark:text-slate-100 truncate">
                                  <span className="text-slate-400 mr-1.5 tabular-nums">
                                    {idx + 1}.
                                  </span>
                                  {entry.sourceNodeName} → {entry.compNodeName}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                  {entry.machineName}
                                </div>
                              </div>
                              <span
                                className={`text-[11px] font-mono font-semibold shrink-0 ${
                                  entry.state === 'compensated'
                                    ? 'text-indigo-600 dark:text-indigo-400'
                                    : entry.state === 'failed'
                                      ? 'text-red-600 dark:text-red-400'
                                      : entry.state === 'unwinding'
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {entry.state === 'registered'
                                  ? isZh
                                    ? '已註冊待機'
                                    : 'REGISTERED'
                                  : entry.state === 'unwinding'
                                    ? isZh
                                      ? '回滾中'
                                      : 'UNWINDING'
                                    : entry.state === 'compensated'
                                      ? isZh
                                        ? '已補償'
                                        : 'COMPENSATED'
                                      : isZh
                                        ? '補償失敗'
                                        : 'FAILED'}
                              </span>
                            </li>
                          ))}
                      </ol>
                    )}
                  </div>

                  {/* Cross-Machine Call Stack */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                      <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      <span>
                        {isZh ? '父子狀態機呼叫堆疊' : 'State Machine Call Stack'}
                      </span>
                    </div>

                    <ol className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                      {activeStep.callStack.map((frame, fIdx) => {
                        const isTop = fIdx === activeStep.callStack.length - 1;
                        return (
                          <li
                            key={`${frame.machineName}-${fIdx}`}
                            className={`px-2.5 py-2 text-xs flex items-center justify-between gap-2 ${
                              isTop
                                ? 'bg-sky-50/60 dark:bg-sky-950/30'
                                : 'bg-white dark:bg-slate-900'
                            }`}
                          >
                            <div className="min-w-0 font-mono">
                              <div className="flex items-center gap-1.5">
                                <CircleDot
                                  className={`w-3 h-3 shrink-0 ${
                                    isTop
                                      ? 'text-blue-600 dark:text-blue-400'
                                      : 'text-slate-400'
                                  }`}
                                />
                                <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                  {frame.machineName}
                                </span>
                              </div>
                              {frame.viaNodeName && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 pl-4.5 truncate">
                                  via {frame.viaNodeName}
                                </div>
                              )}
                            </div>
                            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                              L{fIdx + 1}
                              {isTop ? ` · ${activeStep.nodeName}` : ''}
                            </span>
                          </li>
                        );
                      })}
                    </ol>

                    {result?.error && (
                      <div className="p-2.5 rounded-md border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span className="font-mono break-all">{result.error}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: EXTERNAL MOCK HTTP CALLS (Project Simulator mode) */}
              {activeTab === 'http' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                    <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>
                      {isZh
                        ? '本次交易觸發之外部 Mock API 呼叫軌跡'
                        : 'External Mock HTTP Calls Triggered by This Execution'}
                    </span>
                  </div>
                  {!externalTrafficLogs || externalTrafficLogs.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                      {isZh
                        ? '此筆執行未呼叫任何外部 Mock API。'
                        : 'No external Mock API calls recorded for this run.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                      {externalTrafficLogs.map((log) => (
                        <div
                          key={log.id}
                          className="p-2.5 text-xs bg-white dark:bg-slate-900 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  log.responseStatus >= 200 && log.responseStatus < 300
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                }`}
                              >
                                HTTP {log.responseStatus}
                              </span>
                              <span className="font-semibold text-blue-700 dark:text-blue-400">
                                {log.method}
                              </span>
                              <span className="truncate text-slate-800 dark:text-slate-100">
                                {log.path}
                              </span>
                              {log.sagaStateName && (
                                <span className="text-[11px] text-sky-600 dark:text-sky-400">
                                  @{log.sagaStateName}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-slate-500 shrink-0">
                              {log.matchedRuleIndex !== null && (
                                <span>Rule #{log.matchedRuleIndex + 1}</span>
                              )}
                              <span>{log.latencyMs}ms</span>
                              {onInspectExternalOp && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onInspectExternalOp(log.opId, log.matchedRuleIndex)
                                  }
                                  className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  <span>{isZh ? '檢視規則' : 'Rule'}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            <pre className={`p-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[10px] font-mono overflow-x-auto ${isFullscreen ? 'max-h-[40vh]' : 'max-h-24'}`}>
                              {formatPrettyJson(log.requestBody)}
                            </pre>
                            <pre className={`p-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[10px] font-mono overflow-x-auto ${isFullscreen ? 'max-h-[40vh]' : 'max-h-24'}`}>
                              {formatPrettyJson(log.responseBody)}
                            </pre>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
