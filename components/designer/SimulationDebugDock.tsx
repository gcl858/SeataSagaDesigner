'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Columns2,
  Rows2,
  Download,
  Copy,
  Check,
  Braces,
  SlidersHorizontal,
  ArrowRight,
  X,
} from 'lucide-react';
import {
  SimulationResult,
  SimulationStep,
} from '@/lib/saga/types';
import type { TrafficLogEntry } from '@/lib/projectSim/types';
import { Locale } from '@/lib/saga/i18n';
import {
  buildTraceIoExportPayload,
  computeTimelineFilterCounts,
  matchesTimelineFilter,
  resolveStepIoPayloads,
  safeJsonStringify,
  type TimelineFilterKind,
} from '@/lib/saga/stepIo';
import JsonPayloadViewer from './JsonPayloadViewer';

type DockTab = 'io' | 'context' | 'evaluation' | 'stack' | 'http';
type IoLayoutMode = 'split' | 'stacked' | 'input' | 'output';

interface SimulationDebugDockProps {
  result: SimulationResult | null;
  activeStepIndex: number | null;
  open: boolean;
  height: number;
  isFullscreen?: boolean;
  locale: Locale;
  emptyStateMessage?: string;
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

function stepStatusBadgeTone(status: SimulationStep['status']): string {
  switch (status) {
    case 'SU':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'COMPENSATED':
      return 'text-indigo-700 dark:text-indigo-400';
    case 'UN':
      return 'text-amber-700 dark:text-amber-400';
    case 'FA':
      return 'text-red-700 dark:text-red-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

function stepTimelineCardTone(step: SimulationStep, isCurrent: boolean): string {
  const isSub = (step.depth ?? 0) > 0;
  if (isCurrent) {
    if (step.status === 'FA') {
      return 'bg-red-50 dark:bg-red-950/60 border-red-500 dark:border-red-400 text-red-900 dark:text-red-100 ring-1 ring-red-500/40';
    }
    if (step.status === 'UN') {
      return 'bg-amber-50 dark:bg-amber-950/60 border-amber-500 dark:border-amber-400 text-amber-900 dark:text-amber-100 ring-1 ring-amber-500/40';
    }
    if (step.status === 'COMPENSATED' || step.phase === 'compensation') {
      return 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 dark:border-indigo-400 text-indigo-900 dark:text-indigo-100 ring-1 ring-indigo-500/40';
    }
    return 'bg-blue-50 dark:bg-blue-950/60 border-blue-600 dark:border-blue-400 text-slate-900 dark:text-slate-100 ring-1 ring-blue-500/40';
  }
  if (step.status === 'FA') {
    return 'bg-white dark:bg-slate-900 border-red-200 dark:border-red-900/70 text-slate-700 dark:text-slate-200 hover:border-red-400';
  }
  if (step.status === 'UN') {
    return 'bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-900/70 text-slate-700 dark:text-slate-200 hover:border-amber-400';
  }
  if (step.status === 'COMPENSATED' || step.phase === 'compensation') {
    return 'bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-900/70 text-slate-700 dark:text-slate-200 hover:border-indigo-400';
  }
  if (isSub) {
    return 'bg-white dark:bg-slate-900 border-sky-200 dark:border-sky-900/70 text-slate-700 dark:text-slate-200 hover:border-sky-400';
  }
  return 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-600';
}

function stepCompactBarTone(step: SimulationStep): string {
  const isSub = (step.depth ?? 0) > 0;
  if (step.status === 'COMPENSATED' || step.phase === 'compensation') {
    return 'bg-indigo-500 dark:bg-indigo-400';
  }
  if (step.status === 'FA') return 'bg-red-500 dark:bg-red-400';
  if (step.status === 'UN') return 'bg-amber-500 dark:bg-amber-400';
  if (isSub) return 'bg-sky-500 dark:bg-sky-400';
  return 'bg-emerald-500 dark:bg-emerald-400';
}

function nodeTypeShortLabel(nodeType: SimulationStep['nodeType'], isZh: boolean): string {
  switch (nodeType) {
    case 'StartState':
      return isZh ? '起始' : 'Start';
    case 'ServiceTask':
      return isZh ? '服務任務' : 'Service';
    case 'ScriptTask':
      return isZh ? '腳本' : 'Script';
    case 'Choice':
      return isZh ? '條件分支' : 'Choice';
    case 'SubStateMachine':
      return isZh ? '子狀態機' : 'SubMachine';
    case 'CompensationTrigger':
      return isZh ? '補償觸發' : 'CompTrigger';
    case 'Succeed':
      return isZh ? '成功終止' : 'Succeed';
    case 'Fail':
      return isZh ? '失敗終止' : 'Fail';
    default:
      return nodeType;
  }
}

export default function SimulationDebugDock({
  result,
  activeStepIndex,
  open,
  height,
  isFullscreen = false,
  locale,
  emptyStateMessage,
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
  const [activeTab, setActiveTab] = useState<DockTab>('io');
  const [contextSearch, setContextSearch] = useState('');
  const [showFullSnapshot, setShowFullSnapshot] = useState(false);

  // Step I/O inspector controls
  const [ioSearch, setIoSearch] = useState('');
  const [ioLayout, setIoLayout] = useState<IoLayoutMode>('split');
  const [preferredInputLens, setPreferredInputLens] = useState<string | undefined>(undefined);
  const [preferredOutputLens, setPreferredOutputLens] = useState<string | undefined>(undefined);
  const [copiedStepIo, setCopiedStepIo] = useState(false);

  // Timeline view & filter controls
  const [timelineCompact, setTimelineCompact] = useState(false);
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilterKind>('all');
  const activeNodeBtnRef = useRef<HTMLButtonElement | null>(null);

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

  // Keep active timeline node scrolled smoothly into view
  useEffect(() => {
    activeNodeBtnRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'nearest',
      block: 'nearest',
    });
  }, [safeIndex, timelineCompact]);

  const filterCounts = useMemo(
    () => computeTimelineFilterCounts(steps),
    [steps]
  );

  // Auto-reset filter if current filter has zero items for a newly loaded run
  const effectiveFilter: TimelineFilterKind =
    timelineFilter !== 'all' && filterCounts[timelineFilter] === 0
      ? 'all'
      : timelineFilter;

  const visibleStepEntries = useMemo(() => {
    const out: Array<{ step: SimulationStep; idx: number }> = [];
    steps.forEach((step, idx) => {
      if (matchesTimelineFilter(step, effectiveFilter)) {
        out.push({ step, idx });
      }
    });
    return out;
  }, [steps, effectiveFilter]);

  const resolvedIo = useMemo(
    () => (activeStep ? resolveStepIoPayloads(activeStep, externalTrafficLogs) : null),
    [activeStep, externalTrafficLogs]
  );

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
  const activeStepSpelErrors = useMemo(
    () => activeStep?.spelErrors ?? [],
    [activeStep]
  );

  const activeInputSpelErrors = useMemo(
    () => activeStepSpelErrors.filter((e) => e.scope === 'Input' || e.scope === 'Choice'),
    [activeStepSpelErrors]
  );
  const activeOutputSpelErrors = useMemo(
    () => activeStepSpelErrors.filter((e) => e.scope === 'Output' || e.scope === 'Status'),
    [activeStepSpelErrors]
  );

  const handleCopyCurrentStepIo = () => {
    if (!activeStep || !resolvedIo) return;
    const activeIn =
      resolvedIo.inputLenses.find((l) => l.id === preferredInputLens) ??
      resolvedIo.inputLenses.find((l) => l.isPrimary) ??
      resolvedIo.inputLenses[0];
    const activeOut =
      resolvedIo.outputLenses.find((l) => l.id === preferredOutputLens) ??
      resolvedIo.outputLenses.find((l) => l.isPrimary) ??
      resolvedIo.outputLenses[0];
    const payload = {
      stepNumber: activeStep.stepNumber,
      machineName: activeStep.machineName,
      nodeName: activeStep.nodeName,
      nodeType: activeStep.nodeType,
      phase: activeStep.phase,
      status: activeStep.status,
      input: activeIn?.data ?? null,
      output: activeOut?.data ?? null,
    };
    navigator.clipboard?.writeText(safeJsonStringify(payload, true));
    setCopiedStepIo(true);
    window.setTimeout(() => setCopiedStepIo(false), 1500);
  };

  const handleExportTraceIo = () => {
    if (!result) return;
    const payload = buildTraceIoExportPayload(result, externalTrafficLogs);
    const blob = new Blob([safeJsonStringify(payload, true)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${result.rootMachineName || 'saga'}-timeline-io.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleTimelineKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (steps.length === 0) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onStepNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onStepPrev();
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSelectStep(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSelectStep(steps.length - 1);
    }
  };

  const findStepIndexForTrafficLog = (log: TrafficLogEntry): number => {
    const byId = steps.findIndex((s) => s.trafficLogId === log.id);
    if (byId >= 0) return byId;
    return steps.findIndex(
      (s) =>
        s.externalOpId === log.opId &&
        (!log.sagaStateName || s.nodeName === log.sagaStateName)
    );
  };

  const ioPaneBodyHeightClass = isFullscreen
    ? 'max-h-none'
    : ioLayout === 'stacked'
      ? 'max-h-[210px]'
      : 'max-h-none';

  return (
    <section
      data-testid="simulation-debug-dock"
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
      <div className="h-9 px-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-slate-50/70 dark:bg-slate-950/60">
        <div className="flex items-center gap-2 min-w-0">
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
            <div className="hidden lg:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-slate-700 dark:text-slate-200">
                #{activeStep.stepNumber}/{steps.length}
              </span>
              <span aria-hidden="true">/</span>
              <span className="text-sky-700 dark:text-sky-400 truncate max-w-[140px]">
                {activeStep.machineName}
              </span>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100 truncate max-w-[160px]">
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

        {/* Right Controls: Step Prev/Next + Locate YAML + Export + Tab Switcher */}
        <div className="flex items-center gap-1.5 shrink-0">
          {activeStep && safeIndex !== null && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                disabled={safeIndex <= 0}
                onClick={onStepPrev}
                title={isZh ? '上一步 (←)' : 'Previous step (←)'}
                aria-label={isZh ? '上一步' : 'Previous step'}
                className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={safeIndex >= steps.length - 1}
                onClick={onStepNext}
                title={isZh ? '下一步 (→)' : 'Next step (→)'}
                aria-label={isZh ? '下一步' : 'Next step'}
                className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onFocusStepOnCanvas(activeStep)}
                title={isZh ? '聚焦畫布節點' : 'Focus node on canvas'}
                className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Crosshair className="w-3 h-3" />
                <span className="hidden xl:inline">{isZh ? '聚焦' : 'Focus'}</span>
              </button>
              <button
                type="button"
                onClick={() => onLocateStepInSource(activeStep)}
                title={isZh ? '跳轉至對應 YAML 原始碼（保留模擬現場）' : 'Jump to YAML source (keeps simulation trace)'}
                className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Code2 className="w-3 h-3" />
                <span className="hidden xl:inline">{isZh ? '定位原始碼' : 'YAML'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportTraceIo}
                data-testid="btn-export-timeline-io"
                title={isZh ? '匯出整條時間軸所有節點的 Input / Output JSON' : 'Export full timeline Input / Output JSON'}
                aria-label={isZh ? '匯出時間軸 JSON' : 'Export timeline JSON'}
                className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3 h-3" />
                <span className="hidden 2xl:inline">{isZh ? '匯出 I/O' : 'Export I/O'}</span>
              </button>
            </div>
          )}

          {isExpanded && (
            <div
              role="tablist"
              aria-label={isZh ? '除錯診斷分頁' : 'Debugger inspection tabs'}
              className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md"
            >
              {(
                [
                  { id: 'io', zh: 'Input / Output', en: 'Input / Output' },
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
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  data-testid={`dock-tab-${tab.id}`}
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
          {/* Interactive Horizontal Timeline Strip with Node Names, Quick Filters & Density Toggle */}
          {steps.length > 0 && (
            <div className="px-3 py-1 border-b border-slate-200 dark:border-slate-800 flex flex-col gap-1 shrink-0 bg-white dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
                    {isZh ? '時間軸節點' : 'Timeline'}
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 shrink-0">
                    |
                  </span>
                  {/* Filter segmented buttons */}
                  <div
                    role="group"
                    aria-label={isZh ? '篩選時間軸節點' : 'Filter timeline nodes'}
                    className="flex items-center gap-0.5 flex-nowrap"
                  >
                    {(
                      [
                        { id: 'all', zh: '全部', en: 'All', count: filterCounts.all },
                        { id: 'http', zh: '外部 HTTP', en: 'HTTP', count: filterCounts.http },
                        { id: 'changed', zh: '有異動', en: 'Changed', count: filterCounts.changed },
                        { id: 'compensation', zh: '補償', en: 'Comp', count: filterCounts.compensation },
                        { id: 'errors', zh: '異常', en: 'Errors', count: filterCounts.errors },
                      ] as const
                    )
                      .filter((f) => f.id === 'all' || f.count > 0)
                      .map((f) => {
                        const active = effectiveFilter === f.id;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            data-testid={`timeline-filter-${f.id}`}
                            aria-pressed={active}
                            onClick={() => setTimelineFilter(f.id)}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${
                              active
                                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                          >
                            <span>{isZh ? f.zh : f.en}</span>
                            <span className="font-mono tabular-nums opacity-75">
                              {f.count}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setTimelineCompact((v) => !v)}
                    aria-pressed={timelineCompact}
                    title={
                      timelineCompact
                        ? isZh
                          ? '切換為節點標籤檢視'
                          : 'Switch to labeled node track'
                        : isZh
                          ? '切換為精簡縮圖時間軸'
                          : 'Switch to compact minimap timeline'
                    }
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>
                      {timelineCompact
                        ? isZh
                          ? '顯示名稱'
                          : 'Labels'
                        : isZh
                          ? '精簡條'
                          : 'Compact'}
                    </span>
                  </button>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                    {(safeIndex ?? 0) + 1} / {steps.length}
                  </span>
                </div>
              </div>

              {/* Timeline Track */}
              <div
                onKeyDown={handleTimelineKeyDown}
                className="flex items-center gap-1 overflow-x-auto pb-0.5"
                role="tablist"
                aria-label={isZh ? '模擬步驟時間軸' : 'Simulation step timeline'}
              >
                {visibleStepEntries.map(({ step: s, idx }) => {
                  const isCurrent = idx === safeIndex;
                  const hasSpelErr = (s.spelErrors?.length ?? 0) > 0;
                  const hasHttp = Boolean(s.trafficLogId || s.externalOpId || s.httpStatus !== undefined);
                  const diffCount = s.contextDiff?.length ?? 0;

                  if (timelineCompact) {
                    return (
                      <button
                        key={s.stepNumber}
                        ref={isCurrent ? activeNodeBtnRef : undefined}
                        type="button"
                        role="tab"
                        aria-selected={isCurrent}
                        data-testid={`timeline-node-${s.stepNumber}`}
                        onClick={() => onSelectStep(idx)}
                        title={`#${s.stepNumber} [${s.machineName}] ${s.nodeName} (${s.nodeType} · ${s.status})${
                          hasHttp ? ` · HTTP ${s.httpStatus ?? ''}` : ''
                        }${hasSpelErr ? ` · ${s.spelErrors!.length} SpEL error(s)` : ''}`}
                        className={`relative h-5 min-w-[18px] flex-1 max-w-[44px] rounded-[3px] transition-all cursor-pointer flex items-center justify-center ${
                          isCurrent
                            ? 'ring-2 ring-blue-600 dark:ring-blue-400 ring-offset-1 dark:ring-offset-slate-900 z-10 opacity-100'
                            : idx < (safeIndex ?? 0)
                              ? 'opacity-80 hover:opacity-100'
                              : 'opacity-40 hover:opacity-80'
                        } ${stepCompactBarTone(s)}`}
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
                      </button>
                    );
                  }

                  return (
                    <button
                      key={s.stepNumber}
                      ref={isCurrent ? activeNodeBtnRef : undefined}
                      type="button"
                      role="tab"
                      aria-selected={isCurrent}
                      data-testid={`timeline-node-${s.stepNumber}`}
                      onClick={() => onSelectStep(idx)}
                      title={`#${s.stepNumber} [${s.machineName}] ${s.nodeName} (${s.nodeType} · ${s.status})${
                        s.durationMs !== undefined ? ` · ${s.durationMs}ms` : ''
                      }`}
                      className={`group relative h-6 px-2 rounded border transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 text-[11px] ${stepTimelineCardTone(
                        s,
                        isCurrent
                      )}`}
                    >
                      <span className="font-mono text-[10px] font-bold text-slate-400 dark:text-slate-500 tabular-nums">
                        #{s.stepNumber}
                      </span>
                      <span className="font-mono font-medium max-w-[140px] truncate">
                        {s.nodeName}
                      </span>
                      <span
                        className={`font-mono text-[10px] font-bold ${stepStatusBadgeTone(
                          s.status
                        )}`}
                      >
                        {s.status === 'COMPENSATED' ? 'COMP' : s.status}
                      </span>
                      {hasHttp && (
                        <span className="font-mono text-[10px] text-sky-600 dark:text-sky-400 tabular-nums">
                          {s.httpStatus ?? 'HTTP'}
                        </span>
                      )}
                      {diffCount > 0 && !hasHttp && (
                        <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                          Δ{diffCount}
                        </span>
                      )}
                      {hasSpelErr && (
                        <AlertTriangle
                          aria-label="SpEL Error"
                          className="w-3 h-3 text-red-600 dark:text-red-400 shrink-0"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Inspector Content Area */}
          {!activeStep || !resolvedIo ? (
            <div className="flex-1 flex items-center justify-center p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
              {emptyStateMessage ??
                (isZh
                  ? '尚未產生模擬軌跡。請於左側送出 API 請求或選擇劇本開始追蹤，即可點選時間軸節點檢視 Input / Output JSON。'
                  : 'No active simulation trace. Run an API request or scenario to inspect Input / Output JSON for every timeline node.')}
            </div>
          ) : activeTab === 'io' ? (
            /* TAB 1 (PRIMARY): NODE INPUT / OUTPUT JSON INSPECTOR */
            <div
              data-testid="step-io-inspector"
              className={`flex-1 min-h-0 flex flex-col overflow-hidden ${
                isFullscreen ? 'p-3 gap-2' : 'px-2.5 py-1.5 gap-1.5'
              }`}
            >
              {/* Single-line Node Context & Controls Bar */}
              <div className="flex items-center justify-between gap-2 shrink-0 flex-nowrap min-w-0">
                <div className="flex items-center gap-1.5 text-xs min-w-0 overflow-hidden">
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                    #{activeStep.stepNumber}
                  </span>
                  <span
                    className="font-mono font-semibold text-slate-800 dark:text-slate-100 truncate max-w-[180px]"
                    title={activeStep.nodeName}
                  >
                    {activeStep.nodeName}
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 shrink-0">
                    ·
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                    {nodeTypeShortLabel(activeStep.nodeType, isZh)}
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 shrink-0">
                    ·
                  </span>
                  <span
                    className={`font-mono text-[11px] font-bold shrink-0 ${stepStatusBadgeTone(
                      activeStep.status
                    )}`}
                  >
                    {activeStep.status}
                  </span>
                  {activeStep.durationMs !== undefined && (
                    <>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 shrink-0">
                        ·
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {activeStep.durationMs}ms
                      </span>
                    </>
                  )}
                  {resolvedIo.linkedTrafficLog ? (
                    <>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 shrink-0 hidden sm:inline">
                        ·
                      </span>
                      <span
                        className="font-mono text-[11px] text-sky-700 dark:text-sky-400 truncate hidden sm:inline"
                        title={`${resolvedIo.linkedTrafficLog.method} ${resolvedIo.linkedTrafficLog.opId} [HTTP ${resolvedIo.linkedTrafficLog.responseStatus}]`}
                      >
                        {resolvedIo.linkedTrafficLog.method} {resolvedIo.linkedTrafficLog.opId} [{resolvedIo.linkedTrafficLog.responseStatus}]
                      </span>
                    </>
                  ) : activeStep.serviceName ? (
                    <>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 shrink-0 hidden sm:inline">
                        ·
                      </span>
                      <span
                        className="font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate hidden sm:inline"
                        title={`${activeStep.serviceName}.${activeStep.serviceMethod ?? ''}()`}
                      >
                        {activeStep.serviceName}.{activeStep.serviceMethod ?? ''}()
                      </span>
                    </>
                  ) : null}
                </div>

                {/* Right I/O Toolbar: Search, Layout Switch, Quick Diff Jump, Copy Node I/O */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {!isFullscreen && (activeStep.contextDiff?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('context')}
                      title={isZh ? '切換至 Context 差異頁籤' : 'Jump to Context Diff tab'}
                      className="hidden lg:inline-flex items-center gap-0.5 h-6 px-1.5 rounded text-[10px] font-mono font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer whitespace-nowrap"
                    >
                      <span>Δ{activeStep.contextDiff!.length}</span>
                      <ArrowRight className="w-2.5 h-2.5" />
                    </button>
                  )}

                  <div className="relative">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={ioSearch}
                      onChange={(e) => setIoSearch(e.target.value)}
                      data-testid="input-io-json-search"
                      aria-label={isZh ? '搜尋 Input / Output JSON 欄位或值' : 'Search Input / Output JSON'}
                      placeholder={isZh ? '搜尋 JSON...' : 'Search JSON...'}
                      className={`h-6 pl-6 pr-5 text-[11px] font-mono bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600 ${
                        isFullscreen ? 'w-48' : 'w-32 lg:w-40'
                      }`}
                    />
                    {ioSearch && (
                      <button
                        type="button"
                        onClick={() => setIoSearch('')}
                        aria-label={isZh ? '清除搜尋' : 'Clear search'}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {/* Layout Mode Toggle */}
                  <div
                    role="group"
                    aria-label={isZh ? 'Input/Output 檢視版面' : 'Input/Output layout'}
                    className="inline-flex items-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => setIoLayout('split')}
                      aria-pressed={ioLayout === 'split'}
                      title={isZh ? '左右並排顯示' : 'Side-by-side'}
                      aria-label={isZh ? '左右並排顯示' : 'Side-by-side layout'}
                      className={`p-0.5 rounded cursor-pointer ${
                        ioLayout === 'split'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      <Columns2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setIoLayout('stacked')}
                      aria-pressed={ioLayout === 'stacked'}
                      title={isZh ? '上下堆疊顯示' : 'Stacked'}
                      aria-label={isZh ? '上下堆疊顯示' : 'Stacked layout'}
                      className={`p-0.5 rounded cursor-pointer ${
                        ioLayout === 'stacked'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      <Rows2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setIoLayout('input')}
                      aria-pressed={ioLayout === 'input'}
                      title={isZh ? '專注檢視 Input' : 'Focus Input'}
                      className={`px-1 py-0.5 text-[10px] font-mono rounded cursor-pointer whitespace-nowrap leading-none ${
                        ioLayout === 'input'
                          ? 'bg-white dark:bg-slate-800 text-sky-700 dark:text-sky-300 font-semibold shadow-xs'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      IN
                    </button>
                    <button
                      type="button"
                      onClick={() => setIoLayout('output')}
                      aria-pressed={ioLayout === 'output'}
                      title={isZh ? '專注檢視 Output' : 'Focus Output'}
                      className={`px-1 py-0.5 text-[10px] font-mono rounded cursor-pointer whitespace-nowrap leading-none ${
                        ioLayout === 'output'
                          ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 font-semibold shadow-xs'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      OUT
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyCurrentStepIo}
                    title={isZh ? '複製本節點 Input + Output JSON' : 'Copy this step Input & Output JSON'}
                    aria-label={isZh ? '複製本節點 I/O JSON' : 'Copy step I/O JSON'}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 hover:border-blue-400 cursor-pointer whitespace-nowrap"
                  >
                    {copiedStepIo ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span className={isFullscreen ? 'inline' : 'hidden xl:inline'}>
                      {copiedStepIo
                        ? isZh
                          ? '已複製'
                          : 'Copied'
                        : isZh
                          ? '複製 I/O'
                          : 'Copy I/O'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Dual JSON Viewers */}
              <div
                className={`flex-1 min-h-0 grid gap-2 ${
                  ioLayout === 'split'
                    ? 'grid-cols-1 md:grid-cols-2'
                    : 'grid-cols-1'
                } ${ioLayout === 'stacked' ? 'overflow-y-auto' : 'overflow-hidden'}`}
              >
                {ioLayout !== 'output' && (
                  <JsonPayloadViewer
                    directionLabel="INPUT"
                    accent="input"
                    lenses={resolvedIo.inputLenses}
                    activeLensId={preferredInputLens}
                    onSelectLens={setPreferredInputLens}
                    searchQuery={ioSearch}
                    locale={locale}
                    compact={!isFullscreen}
                    bodyHeightClass={ioPaneBodyHeightClass}
                    testId="step-io-input-viewer"
                    alertBanner={
                      activeInputSpelErrors.length > 0 ? (
                        <div className="px-2.5 py-1 bg-red-50/90 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 flex items-center justify-between gap-2 text-[11px] shrink-0">
                          <span className="text-red-700 dark:text-red-300 font-mono truncate">
                            SpEL ({activeInputSpelErrors[0].path}): {activeInputSpelErrors[0].message}
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('evaluation')}
                            className="text-red-700 dark:text-red-300 font-semibold hover:underline shrink-0 cursor-pointer whitespace-nowrap"
                          >
                            {isZh ? '詳情' : 'Details'}
                          </button>
                        </div>
                      ) : undefined
                    }
                  />
                )}

                {ioLayout !== 'input' && (
                  <JsonPayloadViewer
                    directionLabel="OUTPUT"
                    accent="output"
                    lenses={resolvedIo.outputLenses}
                    activeLensId={preferredOutputLens}
                    onSelectLens={setPreferredOutputLens}
                    searchQuery={ioSearch}
                    locale={locale}
                    compact={!isFullscreen}
                    bodyHeightClass={ioPaneBodyHeightClass}
                    testId="step-io-output-viewer"
                    headerExtra={
                      resolvedIo.linkedTrafficLog && onInspectExternalOp ? (
                        <button
                          type="button"
                          onClick={() =>
                            onInspectExternalOp(
                              resolvedIo.linkedTrafficLog!.opId,
                              resolvedIo.linkedTrafficLog!.matchedRuleIndex
                            )
                          }
                          title={isZh ? '前往 External Mock Server 檢視命中的規則' : 'Inspect matched rule in Mock Server'}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <span>
                            {resolvedIo.linkedTrafficLog.matchedRuleIndex !== null
                              ? `Rule #${resolvedIo.linkedTrafficLog.matchedRuleIndex + 1}`
                              : isZh
                                ? 'Mock 規則'
                                : 'Mock Rule'}
                          </span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </button>
                      ) : undefined
                    }
                    alertBanner={
                      activeOutputSpelErrors.length > 0 ? (
                        <div className="px-2.5 py-1 bg-red-50/90 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 flex items-center justify-between gap-2 text-[11px] shrink-0">
                          <span className="text-red-700 dark:text-red-300 font-mono truncate">
                            SpEL ({activeOutputSpelErrors[0].path}): {activeOutputSpelErrors[0].message}
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('evaluation')}
                            className="text-red-700 dark:text-red-300 font-semibold hover:underline shrink-0 cursor-pointer whitespace-nowrap"
                          >
                            {isZh ? '詳情' : 'Details'}
                          </button>
                        </div>
                      ) : undefined
                    }
                  />
                )}
              </div>

              {/* Subtle 1-line Narrative + Quick Cross-Tab Links (Fullscreen) */}
              {isFullscreen && (
                <div className="flex items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400 shrink-0 pt-0.5">
                  <div className="truncate flex items-center gap-1.5 min-w-0">
                    <Braces className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{isZh ? activeStep.detail : activeStep.detailEn}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(activeStep.contextDiff?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('context')}
                        className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap font-mono"
                      >
                        <span>
                          {isZh
                            ? `Context 異動 (${activeStep.contextDiff!.length})`
                            : `Context Diff (${activeStep.contextDiff!.length})`}
                        </span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                    {(activeStep.choiceEvaluations?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('evaluation')}
                        className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                      >
                        <span>{isZh ? '查看分支求值' : 'Branch Trace'}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-3">
              {/* TAB 2: CONTEXT DIFF & SNAPSHOT */}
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

              {/* TAB 3: CHOICE / STATUS / SPEL EVALUATION */}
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

                  {/* Quick Interactive Input / Output JSON Preview */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <JsonPayloadViewer
                      directionLabel="INPUT"
                      accent="input"
                      lenses={resolvedIo.inputLenses}
                      activeLensId={preferredInputLens}
                      onSelectLens={setPreferredInputLens}
                      locale={locale}
                      bodyHeightClass={isFullscreen ? 'max-h-[42vh]' : 'max-h-40'}
                    />
                    <JsonPayloadViewer
                      directionLabel="OUTPUT"
                      accent="output"
                      lenses={resolvedIo.outputLenses}
                      activeLensId={preferredOutputLens}
                      onSelectLens={setPreferredOutputLens}
                      locale={locale}
                      bodyHeightClass={isFullscreen ? 'max-h-[42vh]' : 'max-h-40'}
                    />
                  </div>
                </div>
              )}

              {/* TAB 4: LIFO COMPENSATION STACK & CALL STACK */}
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

              {/* TAB 5: EXTERNAL MOCK HTTP CALLS (Project Simulator mode) */}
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
                      {externalTrafficLogs.map((log) => {
                        const matchedStepIdx = findStepIndexForTrafficLog(log);
                        return (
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
                                <span className="tabular-nums">{log.latencyMs}ms</span>
                                {matchedStepIdx >= 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onSelectStep(matchedStepIdx);
                                      setPreferredInputLens('http-request');
                                      setPreferredOutputLens('http-response');
                                      setActiveTab('io');
                                    }}
                                    className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
                                  >
                                    <span>{isZh ? '定位節點 I/O' : 'Inspect Step'}</span>
                                    <Crosshair className="w-3 h-3" />
                                  </button>
                                )}
                                {onInspectExternalOp && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onInspectExternalOp(log.opId, log.matchedRuleIndex)
                                    }
                                    className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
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
                        );
                      })}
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
