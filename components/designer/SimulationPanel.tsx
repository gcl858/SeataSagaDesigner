'use client';

import React, { useMemo, useState } from 'react';
import {
  Play,
  Pause,
  StepForward,
  StepBack,
  RotateCcw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Undo2,
  Layers,
  Code2,
  Download,
  Sparkles,
  ChevronDown,
  ChevronRight,
  Search,
  Plus,
  Trash2,
  CircleDot,
  Eye,
  EyeOff,
  Compass,
  SlidersHorizontal,
  Copy,
  ListChecks,
} from 'lucide-react';
import {
  MockOutcome,
  NodeSimulationOverride,
  SagaGraph,
  SagaNode,
  ScenarioMatrixReport,
  SimulationAssertion,
  SimulationResult,
  SimulationScenario,
  SimulationStep,
} from '@/lib/saga/types';
import { makeScopedNodeKey } from '@/lib/saga/simulator';
import { getSmartMockPresetsForNode } from '@/lib/saga/simulationScenarios';
import { Locale, UI_COPY } from '@/lib/saga/i18n';

export type SimPanelTab = 'scenarios' | 'config' | 'trace';
export type SimPlaySpeed = 0.5 | 1 | 2;
type TraceFilter = 'all' | 'decisions' | 'exceptions' | 'compensation';

interface SimulationPanelProps {
  rootGraph: SagaGraph;
  activeGraph: SagaGraph;
  machineRegistry: Record<string, SagaGraph>;
  reachableMachineNames: string[];
  inputContextText: string;
  inputContextError: string | null;
  overrides: Record<string, NodeSimulationOverride>;
  breakpoints: ReadonlySet<string>;
  result: SimulationResult | null;
  activeStepIndex: number | null;
  activeTab: SimPanelTab;
  onChangeTab: (tab: SimPanelTab) => void;
  focusedMockNodeKey: string | null;
  autoFollowCanvas: boolean;
  onToggleAutoFollowCanvas: () => void;
  dimUnvisitedNodes: boolean;
  onToggleDimUnvisitedNodes: () => void;
  isPlaying: boolean;
  playSpeed: SimPlaySpeed;
  onTogglePlay: () => void;
  onChangePlaySpeed: (speed: SimPlaySpeed) => void;
  pausedAtBreakpoint: boolean;
  isStale: boolean;
  scenarios: SimulationScenario[];
  activeScenarioId: string | null;
  matrixReport: ScenarioMatrixReport | null;
  locale: Locale;
  onChangeInputContext: (text: string) => void;
  onAutoInferContext: () => void;
  onChangeScopedOverride: (
    scopedKey: string,
    override: NodeSimulationOverride | null
  ) => void;
  onClearAllOverrides: () => void;
  onToggleBreakpoint: (scopedKey: string) => void;
  onRunOrContinue: () => void;
  onStepPrev: () => void;
  onStepNext: () => void;
  onReset: () => void;
  onSelectStep: (idx: number) => void;
  onLocateStepInSource: (step: SimulationStep) => void;
  onApplyScenario: (scenario: SimulationScenario, runImmediately: boolean) => void;
  onRunAllScenarios: () => void;
  onSaveCustomScenario: (
    name: string,
    description: string,
    assertions: SimulationAssertion[]
  ) => void;
  onDeleteCustomScenario: (scenarioId: string) => void;
  onExportReport: (format: 'markdown' | 'json' | 'copy') => void;
}

export default function SimulationPanel({
  rootGraph,
  machineRegistry,
  reachableMachineNames,
  inputContextText,
  inputContextError,
  overrides,
  breakpoints,
  result,
  activeStepIndex,
  activeTab,
  onChangeTab,
  focusedMockNodeKey,
  autoFollowCanvas,
  onToggleAutoFollowCanvas,
  dimUnvisitedNodes,
  onToggleDimUnvisitedNodes,
  isPlaying,
  playSpeed,
  onTogglePlay,
  onChangePlaySpeed,
  pausedAtBreakpoint,
  isStale,
  scenarios,
  activeScenarioId,
  matrixReport,
  locale,
  onChangeInputContext,
  onAutoInferContext,
  onChangeScopedOverride,
  onClearAllOverrides,
  onToggleBreakpoint,
  onRunOrContinue,
  onStepPrev,
  onStepNext,
  onReset,
  onSelectStep,
  onLocateStepInSource,
  onApplyScenario,
  onRunAllScenarios,
  onSaveCustomScenario,
  onDeleteCustomScenario,
  onExportReport,
}: SimulationPanelProps) {
  const t = UI_COPY[locale];
  const isZh = locale === 'zh-TW';

  const [mockSearch, setMockSearch] = useState('');
  const [onlyModifiedMocks, setOnlyModifiedMocks] = useState(false);
  const [collapsedMachines, setCollapsedMachines] = useState<Record<string, boolean>>({});
  const [expandedJsonNodeKey, setExpandedJsonNodeKey] = useState<string | null>(null);
  const [customJsonDrafts, setCustomJsonDrafts] = useState<Record<string, string>>({});
  const [customJsonErrors, setCustomJsonErrors] = useState<Record<string, string>>({});
  const [traceFilter, setTraceFilter] = useState<TraceFilter>('all');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [creatingScenario, setCreatingScenario] = useState(false);
  const [newScenarioName, setNewScenarioName] = useState('');
  const [newScenarioDesc, setNewScenarioDesc] = useState('');
  const [newAssertPath, setNewAssertPath] = useState('workflowdata._finalHttpCode');
  const [newAssertExpected, setNewAssertExpected] = useState('200');

  // Collect root + linked sub-machines in deterministic order
  const orderedMachines = useMemo(() => {
    const list: SagaGraph[] = [];
    const seen = new Set<string>();
    const add = (name: string) => {
      if (seen.has(name)) return;
      const g = machineRegistry[name];
      if (!g) return;
      seen.add(name);
      list.push(g);
    };
    add(rootGraph.meta.name);
    for (const name of reachableMachineNames) {
      add(name);
    }
    return list;
  }, [rootGraph.meta.name, machineRegistry, reachableMachineNames]);

  const modifiedOverrideCount = useMemo(() => {
    return Object.values(overrides).filter(
      (o) =>
        o.outcome !== 'SU' ||
        o.mockResult !== undefined ||
        (o.presetId && !o.presetId.startsWith('default'))
    ).length;
  }, [overrides]);

  const visibleSteps = useMemo(() => {
    if (!result) return [];
    return result.steps
      .map((step, idx) => ({ step, idx }))
      .filter(({ step }) => {
        if (traceFilter === 'all') return true;
        if (traceFilter === 'decisions') {
          return step.nodeType === 'Choice' || step.nodeType === 'SubStateMachine';
        }
        if (traceFilter === 'exceptions') {
          return (
            step.status === 'FA' ||
            step.status === 'UN' ||
            Boolean(step.matchedStatusRule && step.matchedStatusRule.status !== 'SU')
          );
        }
        return step.phase === 'compensation' || step.status === 'COMPENSATED';
      });
  }, [result, traceFilter]);

  const workflowSummary = useMemo(() => {
    if (!result) return null;
    const wf = result.finalContext.workflowdata as Record<string, unknown> | undefined;
    if (wf && typeof wf === 'object') {
      return {
        httpCode: wf._finalHttpCode,
        finalStatus: wf.finalStatus,
      };
    }
    if (typeof result.finalContext.finalStatus === 'string') {
      return {
        httpCode: undefined,
        finalStatus: result.finalContext.finalStatus,
      };
    }
    return null;
  }, [result]);

  const handleToggleMachineCollapse = (machineName: string) => {
    setCollapsedMachines((prev) => ({
      ...prev,
      [machineName]: !prev[machineName],
    }));
  };

  const handleSelectPreset = (
    scopedKey: string,
    node: SagaNode,
    graph: SagaGraph,
    presetId: string
  ) => {
    const presets = getSmartMockPresetsForNode(node, graph);
    const chosen = presets.find((p) => p.id === presetId);
    if (!chosen) return;
    if (
      chosen.outcome === 'SU' &&
      chosen.mockResult === undefined &&
      (chosen.id === 'su' ||
        chosen.id === 'default_run_child' ||
        chosen.id === 'script_eval')
    ) {
      onChangeScopedOverride(scopedKey, null);
      return;
    }
    onChangeScopedOverride(scopedKey, {
      outcome: chosen.outcome,
      presetId: chosen.id,
      mockResult: chosen.mockResult,
      exceptionClass: chosen.exceptionClass,
    });
    if (chosen.mockResult !== undefined) {
      setCustomJsonDrafts((prev) => ({
        ...prev,
        [scopedKey]: JSON.stringify(chosen.mockResult, null, 2),
      }));
      setCustomJsonErrors((prev) => {
        const next = { ...prev };
        delete next[scopedKey];
        return next;
      });
    }
  };

  const handleApplyCustomJson = (scopedKey: string, currentOverride?: NodeSimulationOverride) => {
    const raw = (customJsonDrafts[scopedKey] ?? '').trim();
    if (!raw) {
      if (currentOverride) {
        const { mockResult: _removed, ...rest } = currentOverride;
        onChangeScopedOverride(scopedKey, rest);
      }
      setCustomJsonErrors((prev) => {
        const next = { ...prev };
        delete next[scopedKey];
        return next;
      });
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      onChangeScopedOverride(scopedKey, {
        outcome: currentOverride?.outcome ?? 'SU',
        presetId: 'custom_json',
        mockResult: parsed,
        exceptionClass: currentOverride?.exceptionClass,
      });
      setCustomJsonErrors((prev) => {
        const next = { ...prev };
        delete next[scopedKey];
        return next;
      });
    } catch (err) {
      setCustomJsonErrors((prev) => ({
        ...prev,
        [scopedKey]: err instanceof Error ? err.message : 'Invalid JSON',
      }));
    }
  };

  const handleConfirmSaveScenario = () => {
    const cleanName = newScenarioName.trim();
    if (!cleanName) return;
    const assertions: SimulationAssertion[] = [];
    if (newAssertPath.trim() && newAssertExpected.trim()) {
      const rawExp = newAssertExpected.trim();
      const parsedExp =
        /^-?\d+(\.\d+)?$/.test(rawExp)
          ? Number(rawExp)
          : rawExp === 'true'
            ? true
            : rawExp === 'false'
              ? false
              : rawExp;
      assertions.push({
        id: `assert_${Date.now()}`,
        kind: 'contextPath',
        path: newAssertPath.trim(),
        expected: parsedExp,
        label: `${newAssertPath.trim()} == ${rawExp}`,
      });
    }
    onSaveCustomScenario(cleanName, newScenarioDesc.trim(), assertions);
    setNewScenarioName('');
    setNewScenarioDesc('');
    setCreatingScenario(false);
  };

  return (
    <aside
      aria-label={t.simulationTitle}
      className="w-full h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
    >
      {/* Top Sticky Playback & Execution Header */}
      <div className="px-3.5 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {isZh ? 'Saga 模擬與除錯工作台' : 'Saga Simulation & Debugger'}
            </h2>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
              <span className="truncate">{rootGraph.meta.name}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {orderedMachines.length} {isZh ? '狀態機' : 'machines'}
              </span>
              {breakpoints.size > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-600 dark:text-red-400 tabular-nums">
                    {breakpoints.size} BP
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Export Report Dropdown */}
          <div className="relative shrink-0">
            <button
              type="button"
              disabled={!result && !matrixReport}
              onClick={() => setExportMenuOpen((o) => !o)}
              title={isZh ? '匯出問題追蹤報告' : 'Export diagnostic report'}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 rounded-md transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isZh ? '報告' : 'Report'}</span>
            </button>
            {exportMenuOpen && (result || matrixReport) && (
              <div
                onMouseLeave={() => setExportMenuOpen(false)}
                className="absolute right-0 top-full mt-1 w-44 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg z-40 text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExportReport('markdown');
                  }}
                  className="w-full px-3 py-1.5 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isZh ? '下載 Markdown 報告' : 'Download Markdown'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExportReport('json');
                  }}
                  className="w-full px-3 py-1.5 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isZh ? '下載 JSON 追蹤檔' : 'Download JSON Trace'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExportReport('copy');
                  }}
                  className="w-full px-3 py-1.5 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{isZh ? '複製 Markdown 摘要' : 'Copy Markdown'}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Playback & Step Control Bar */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onRunOrContinue}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>
              {pausedAtBreakpoint
                ? isZh
                  ? '繼續執行'
                  : 'Continue'
                : isZh
                  ? '執行模擬'
                  : 'Run'}
            </span>
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            title={isPlaying ? (isZh ? '暫停播放' : 'Pause playback') : isZh ? '自動播放步進' : 'Auto-play trace'}
            aria-label={isPlaying ? 'Pause' : 'Auto-play'}
            className={`inline-flex items-center justify-center px-2 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isPlaying
                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
          </button>

          <select
            aria-label={isZh ? '自動播放速度' : 'Playback speed'}
            value={playSpeed}
            onChange={(e) => onChangePlaySpeed(Number(e.target.value) as SimPlaySpeed)}
            className="h-7 px-1.5 text-[11px] font-mono tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-md border border-transparent focus:border-blue-600 focus:outline-none cursor-pointer shrink-0"
          >
            <option value={0.5}>0.5x</option>
            <option value={1}>1x</option>
            <option value={2}>2x</option>
          </select>

          <button
            type="button"
            onClick={onStepPrev}
            disabled={!result || (activeStepIndex ?? 0) <= 0}
            title={isZh ? '單步後退' : 'Step back'}
            aria-label={isZh ? '單步後退' : 'Step back'}
            className="p-1.5 text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-35 rounded-md transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
          >
            <StepBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onStepNext}
            title={t.simulationStep}
            aria-label={t.simulationStep}
            className="p-1.5 text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors cursor-pointer shrink-0"
          >
            <StepForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onReset}
            aria-label={t.simulationReset}
            title={t.simulationReset}
            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Canvas Sync Toggles & Live Outcome Strip */}
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleAutoFollowCanvas}
              title={
                isZh
                  ? '步進進入子狀態機時自動切換畫布跟隨'
                  : 'Automatically switch canvas when stepping into sub-machines'
              }
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                autoFollowCanvas
                  ? 'text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 font-medium'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Compass className="w-3 h-3" />
              <span>{isZh ? '自動跟隨畫布' : 'Auto-follow'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleDimUnvisitedNodes}
              title={
                isZh
                  ? '淡化未經過節點以突顯大型流程實際路徑'
                  : 'Dim unvisited nodes to highlight execution path'
              }
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                dimUnvisitedNodes
                  ? 'text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 font-medium'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {dimUnvisitedNodes ? (
                <Eye className="w-3 h-3" />
              ) : (
                <EyeOff className="w-3 h-3" />
              )}
              <span>{isZh ? '降噪路徑' : 'Focus path'}</span>
            </button>
          </div>

          {result && (
            <div
              data-testid="sim-final-status"
              className="font-mono font-semibold truncate text-right tabular-nums"
            >
              <span
                className={
                  result.finalStatus === 'SU'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : result.finalStatus === 'COMPENSATED'
                      ? 'text-indigo-700 dark:text-indigo-400'
                      : 'text-red-700 dark:text-red-400'
                }
              >
                {workflowSummary?.httpCode !== undefined
                  ? `HTTP ${String(workflowSummary.httpCode)}`
                  : result.finalStatus}
              </span>
              {workflowSummary?.finalStatus ? (
                <span className="text-slate-500 dark:text-slate-400 font-normal ml-1">
                  · {String(workflowSummary.finalStatus)}
                </span>
              ) : null}
            </div>
          )}
        </div>

        {isStale && result && (
          <div className="px-2.5 py-1.5 rounded-md border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
            <span>
              {isZh
                ? '流程或 Mock 設定已變更，軌跡可能過期。'
                : 'Graph or mock config changed; trace may be stale.'}
            </span>
            <button
              type="button"
              onClick={onRunOrContinue}
              className="font-semibold underline hover:no-underline cursor-pointer whitespace-nowrap shrink-0"
            >
              {isZh ? '重跑' : 'Rerun'}
            </button>
          </div>
        )}

        {/* 3-Tab Segmented Navigation */}
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
          {(
            [
              {
                id: 'scenarios',
                zh: `劇本 (${scenarios.length})`,
                en: `Scenarios (${scenarios.length})`,
              },
              {
                id: 'config',
                zh:
                  modifiedOverrideCount > 0
                    ? `輸入/Mock (${modifiedOverrideCount})`
                    : '輸入與 Mock',
                en:
                  modifiedOverrideCount > 0
                    ? `Mocks (${modifiedOverrideCount})`
                    : 'Inputs & Mocks',
              },
              {
                id: 'trace',
                zh: result ? `軌跡 (${result.steps.length})` : '執行軌跡',
                en: result ? `Trace (${result.steps.length})` : 'Trace',
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap truncate ${
                activeTab === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {isZh ? tab.zh : tab.en}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Tab Content */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* ================= TAB 1: SCENARIOS & BATCH MATRIX ================= */}
        {activeTab === 'scenarios' && (
          <div className="space-y-3.5">
            {/* Batch Matrix Runner Header */}
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <ListChecks className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>{isZh ? '批次情境矩陣驗證' : 'Batch Scenario Matrix'}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCreatingScenario((v) => !v)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{isZh ? '儲存目前設定' : 'Save Current'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onRunAllScenarios}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3 h-3" />
                    <span>{isZh ? '全部執行' : 'Run All'}</span>
                  </button>
                </div>
              </div>

              {/* Matrix Summary & Coverage Readout */}
              {matrixReport ? (
                <div className="space-y-2 pt-1 border-t border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span>
                      <strong className="text-emerald-700 dark:text-emerald-400">
                        {matrixReport.passedCount} PASS
                      </strong>
                      <span className="mx-1.5 text-slate-400">/</span>
                      <strong
                        className={
                          matrixReport.failedCount > 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {matrixReport.failedCount} FAIL
                      </strong>
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isZh ? '節點覆蓋' : 'Nodes'}{' '}
                      {matrixReport.coverage.totalNodes > 0
                        ? Math.round(
                            (matrixReport.coverage.coveredNodes /
                              matrixReport.coverage.totalNodes) *
                              100
                          )
                        : 0}
                      % · {isZh ? '分支' : 'Branches'}{' '}
                      {matrixReport.coverage.totalBranches > 0
                        ? Math.round(
                            (matrixReport.coverage.coveredBranches /
                              matrixReport.coverage.totalBranches) *
                              100
                          )
                        : 0}
                      %
                    </span>
                  </div>

                  {/* Per-Machine Coverage Breakdown */}
                  <div className="space-y-1">
                    {Object.entries(matrixReport.coverage.byMachine).map(
                      ([mName, cov]) => {
                        const pct =
                          cov.totalNodes > 0
                            ? Math.round((cov.coveredNodes / cov.totalNodes) * 100)
                            : 0;
                        return (
                          <div key={mName} className="space-y-0.5">
                            <div className="flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-300">
                              <span className="truncate">{mName}</span>
                              <span className="tabular-nums shrink-0">
                                {cov.coveredNodes}/{cov.totalNodes} ({pct}%)
                              </span>
                            </div>
                            <div className="h-1 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-blue-600 dark:bg-blue-400 transition-all duration-200"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      }
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  {isZh
                    ? '一鍵執行所有情境劇本，自動驗證 HTTP 狀態碼、業務結果、LIFO 補償與跨狀態機覆蓋率。'
                    : 'Run all scenarios in one click to verify assertions, LIFO compensations, and cross-machine coverage.'}
                </p>
              )}
            </div>

            {/* Inline Save Custom Scenario Form */}
            {creatingScenario && (
              <div className="p-3 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 space-y-2">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {isZh ? '將目前參數與 Mock 存為自訂劇本' : 'Save Current Setup as Scenario'}
                </div>
                <input
                  type="text"
                  value={newScenarioName}
                  onChange={(e) => setNewScenarioName(e.target.value)}
                  placeholder={isZh ? '劇本名稱（例如：沖正核心逾時）' : 'Scenario name'}
                  className="w-full h-7 px-2 text-xs bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
                <input
                  type="text"
                  value={newScenarioDesc}
                  onChange={(e) => setNewScenarioDesc(e.target.value)}
                  placeholder={isZh ? '簡要說明（選填）' : 'Description (optional)'}
                  className="w-full h-7 px-2 text-xs bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={newAssertPath}
                    onChange={(e) => setNewAssertPath(e.target.value)}
                    placeholder="Assert path (e.g. finalStatus)"
                    className="h-7 px-2 text-[11px] font-mono bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    value={newAssertExpected}
                    onChange={(e) => setNewAssertExpected(e.target.value)}
                    placeholder="Expected value"
                    className="h-7 px-2 text-[11px] font-mono bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                  />
                </div>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCreatingScenario(false)}
                    className="px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded cursor-pointer"
                  >
                    {isZh ? '取消' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    disabled={!newScenarioName.trim()}
                    onClick={handleConfirmSaveScenario}
                    className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-40 rounded cursor-pointer"
                  >
                    {isZh ? '儲存劇本' : 'Save'}
                  </button>
                </div>
              </div>
            )}

            {/* Scenario Cards List */}
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              {scenarios.map((scenario) => {
                const runReport = matrixReport?.runs.find(
                  (r) => r.scenario.id === scenario.id
                );
                const isSelected = activeScenarioId === scenario.id;
                const wf = runReport?.result.finalContext.workflowdata as
                  | Record<string, unknown>
                  | undefined;
                const overrideCount = Object.keys(scenario.scopedOverrides).length;

                return (
                  <div
                    key={scenario.id}
                    className={`p-3 transition-colors ${
                      isSelected
                        ? 'bg-blue-50/50 dark:bg-blue-950/25'
                        : 'bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onApplyScenario(scenario, true)}
                        className="text-left min-w-0 flex-1 cursor-pointer group"
                      >
                        <div className="flex items-center gap-1.5">
                          {runReport ? (
                            runReport.passed ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                            )
                          ) : null}
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400 truncate">
                            {isZh ? scenario.name : scenario.nameEn || scenario.name}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                          {isZh
                            ? scenario.description
                            : scenario.descriptionEn || scenario.description}
                        </p>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onApplyScenario(scenario, true)}
                          title={isZh ? '載入並立即執行此劇本' : 'Load & run scenario'}
                          className="p-1.5 rounded text-blue-700 dark:text-blue-400 hover:bg-blue-100/70 dark:hover:bg-blue-950/60 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                        {!scenario.builtIn && (
                          <button
                            type="button"
                            onClick={() => onDeleteCustomScenario(scenario.id)}
                            title={isZh ? '刪除此自訂劇本' : 'Delete scenario'}
                            className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Clean unboxed metadata row */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>
                        {overrideCount} {isZh ? '項 Mock' : 'mock(s)'}
                      </span>
                      {runReport && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {runReport.result.steps.length}{' '}
                            {isZh ? '步' : 'steps'}
                          </span>
                          {wf && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-700 dark:text-slate-200">
                                HTTP {String(wf._finalHttpCode ?? '-')} /{' '}
                                {String(wf.finalStatus ?? '-')}
                              </span>
                            </>
                          )}
                          {runReport.result.allCompensatedStates.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-indigo-600 dark:text-indigo-400">
                                {isZh ? '補償' : 'Comp'}:{' '}
                                {runReport.result.allCompensatedStates
                                  .map((c) => c.stateName)
                                  .join(', ')}
                              </span>
                            </>
                          )}
                        </>
                      )}
                    </div>

                    {/* Failed Assertions Details */}
                    {runReport &&
                      runReport.assertions.some((a) => !a.passed) && (
                        <div className="mt-1.5 space-y-0.5 text-[11px] font-mono text-red-600 dark:text-red-400">
                          {runReport.assertions
                            .filter((a) => !a.passed)
                            .map((a) => (
                              <div key={a.assertion.id}>
                                ✕ {isZh ? a.message : a.messageEn}
                              </div>
                            ))}
                        </div>
                      )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= TAB 2: INITIAL CONTEXT & SCOPED MOCKS ================= */}
        {activeTab === 'config' && (
          <div className="space-y-4">
            {/* Initial Context JSON */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="sim-context-input"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  {t.simulationInput}
                </label>
                <button
                  type="button"
                  onClick={onAutoInferContext}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{isZh ? '自動推導參數' : 'Auto-Infer Context'}</span>
                </button>
              </div>
              <textarea
                id="sim-context-input"
                rows={6}
                spellCheck={false}
                value={inputContextText}
                onChange={(e) => onChangeInputContext(e.target.value)}
                className="w-full p-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {inputContextError && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400 font-mono">
                  {inputContextError}
                </p>
              )}
            </div>

            {/* Grouped Cross-Machine Mock Overrides */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isZh ? '跨狀態機節點 Mock 與斷點' : 'Cross-Machine Mocks & Breakpoints'}
                </h3>
                {modifiedOverrideCount > 0 && (
                  <button
                    type="button"
                    onClick={onClearAllOverrides}
                    className="text-[11px] text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer whitespace-nowrap"
                  >
                    {isZh ? '全部還原預設' : 'Reset all'}
                  </button>
                )}
              </div>

              {/* Search & Modified Filter */}
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={mockSearch}
                    onChange={(e) => setMockSearch(e.target.value)}
                    placeholder={isZh ? '搜尋節點名稱或服務...' : 'Search state or service...'}
                    className="w-full h-7 pl-7 pr-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setOnlyModifiedMocks((v) => !v)}
                  className={`h-7 px-2 text-[11px] font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    onlyModifiedMocks
                      ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isZh ? '僅已覆寫' : 'Modified'}
                </button>
              </div>

              {/* Machine Accordions */}
              <div className="space-y-2.5">
                {orderedMachines.map((machineGraph) => {
                  const mName = machineGraph.meta.name;
                  const isRoot = mName === rootGraph.meta.name;
                  const q = mockSearch.trim().toLowerCase();

                  const tasks = machineGraph.nodes.filter((n) => {
                    if (
                      n.type !== 'ServiceTask' &&
                      n.type !== 'SubStateMachine' &&
                      n.type !== 'ScriptTask'
                    ) {
                      return false;
                    }
                    // Hide pure sagaInject helper tasks unless searched or modified so real external/business tasks stay scannable
                    const scopedKey = makeScopedNodeKey(mName, n.id);
                    const hasOv = Boolean(overrides[scopedKey]);
                    const hasBp = breakpoints.has(scopedKey);
                    if (onlyModifiedMocks && !hasOv && !hasBp) return false;
                    if (!q && n.serviceName === 'sagaInject' && !hasOv && !hasBp) {
                      return false;
                    }
                    if (q) {
                      return (
                        n.name.toLowerCase().includes(q) ||
                        (n.serviceName ?? '').toLowerCase().includes(q) ||
                        (n.stateMachineName ?? '').toLowerCase().includes(q)
                      );
                    }
                    return true;
                  });

                  if (tasks.length === 0 && (q || onlyModifiedMocks)) return null;

                  const isCollapsed = Boolean(collapsedMachines[mName]);
                  const machineOvCount = tasks.filter((n) =>
                    Boolean(overrides[makeScopedNodeKey(mName, n.id)])
                  ).length;

                  return (
                    <div
                      key={mName}
                      className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleMachineCollapse(mName)}
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-slate-100/80 dark:hover:bg-slate-900"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                          <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                          <span className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {mName}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
                          {isRoot ? (isZh ? '父' : 'Root') : isZh ? '子' : 'Sub'} ·{' '}
                          {tasks.length}
                          {machineOvCount > 0 ? ` (${machineOvCount} Mock)` : ''}
                        </span>
                      </button>

                      {!isCollapsed && (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {tasks.map((task) => {
                            const scopedKey = makeScopedNodeKey(mName, task.id);
                            const currentOverride = overrides[scopedKey];
                            const hasBp = breakpoints.has(scopedKey);
                            const isFocused = focusedMockNodeKey === scopedKey;
                            const presets = getSmartMockPresetsForNode(
                              task,
                              machineGraph
                            );
                            const activePresetId =
                              currentOverride?.presetId &&
                              presets.some((p) => p.id === currentOverride.presetId)
                                ? currentOverride.presetId
                                : currentOverride
                                  ? presets.find(
                                      (p) => p.outcome === currentOverride.outcome
                                    )?.id ?? presets[0].id
                                  : presets[0].id;
                            const isExpanded = expandedJsonNodeKey === scopedKey;
                            const draftJson =
                              customJsonDrafts[scopedKey] ??
                              (currentOverride?.mockResult !== undefined
                                ? JSON.stringify(currentOverride.mockResult, null, 2)
                                : '');

                            return (
                              <div
                                key={scopedKey}
                                className={`px-3 py-2 space-y-1.5 transition-colors ${
                                  isFocused
                                    ? 'bg-blue-50/70 dark:bg-blue-950/35'
                                    : 'bg-white dark:bg-slate-900'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <button
                                      type="button"
                                      onClick={() => onToggleBreakpoint(scopedKey)}
                                      title={
                                        hasBp
                                          ? isZh
                                            ? '移除斷點'
                                            : 'Remove breakpoint'
                                          : isZh
                                            ? '在此節點設定斷點'
                                            : 'Set breakpoint on this state'
                                      }
                                      aria-label={`Breakpoint ${task.name}`}
                                      className={`p-0.5 rounded transition-colors cursor-pointer shrink-0 ${
                                        hasBp
                                          ? 'text-red-600 dark:text-red-400'
                                          : 'text-slate-300 dark:text-slate-600 hover:text-red-500'
                                      }`}
                                    >
                                      <CircleDot className="w-3.5 h-3.5" />
                                    </button>
                                    <div className="min-w-0">
                                      <div className="text-xs font-semibold font-mono text-slate-800 dark:text-slate-100 truncate">
                                        {task.name}
                                      </div>
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        {task.isForCompensation
                                          ? isZh
                                            ? '補償任務'
                                            : 'Compensation'
                                          : task.type}
                                        {task.serviceName
                                          ? ` · ${task.serviceName}`
                                          : task.stateMachineName
                                            ? ` · ${task.stateMachineName}`
                                            : ''}
                                      </div>
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedJsonNodeKey((prev) =>
                                        prev === scopedKey ? null : scopedKey
                                      )
                                    }
                                    title={
                                      isZh
                                        ? '展開自訂 JSON 回傳與例外設定'
                                        : 'Expand custom JSON payload / exception'
                                    }
                                    className={`p-1 rounded transition-colors cursor-pointer shrink-0 ${
                                      isExpanded ||
                                      currentOverride?.mockResult !== undefined
                                        ? 'text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40'
                                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    <SlidersHorizontal className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                {/* Smart Preset Selector */}
                                <select
                                  aria-label={`Outcome for ${mName} ${task.name}`}
                                  value={activePresetId}
                                  onChange={(e) =>
                                    handleSelectPreset(
                                      scopedKey,
                                      task,
                                      machineGraph,
                                      e.target.value
                                    )
                                  }
                                  className={`w-full h-7 px-2 text-[11px] font-mono rounded-md border focus:outline-none focus:ring-1 focus:ring-blue-600 ${
                                    currentOverride
                                      ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700 text-slate-900 dark:text-slate-100'
                                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  {presets.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {isZh ? p.labelZh : p.labelEn}
                                    </option>
                                  ))}
                                </select>

                                {/* Expandable Custom JSON Payload & Exception Class */}
                                {isExpanded && (
                                  <div className="pt-1.5 space-y-2">
                                    {currentOverride?.outcome === 'EXCEPTION' ? (
                                      <div className="space-y-1">
                                        <label className="block text-[11px] text-slate-500 dark:text-slate-400">
                                          {isZh ? '例外類別 (Exception Class)' : 'Exception Class'}
                                        </label>
                                        <input
                                          type="text"
                                          value={
                                            currentOverride.exceptionClass ??
                                            'java.lang.RuntimeException'
                                          }
                                          onChange={(e) =>
                                            onChangeScopedOverride(scopedKey, {
                                              ...currentOverride,
                                              exceptionClass: e.target.value,
                                            })
                                          }
                                          className="w-full h-7 px-2 text-[11px] font-mono bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded"
                                        />
                                      </div>
                                    ) : (
                                      <div className="space-y-1">
                                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                                          <span>
                                            {isZh
                                              ? '自訂 #root 回傳 JSON'
                                              : 'Custom #root JSON Payload'}
                                          </span>
                                          <select
                                            value={currentOverride?.outcome ?? 'SU'}
                                            onChange={(e) =>
                                              onChangeScopedOverride(scopedKey, {
                                                ...(currentOverride ?? { outcome: 'SU' }),
                                                outcome: e.target.value as MockOutcome,
                                              })
                                            }
                                            className="h-5 px-1 text-[10px] font-mono bg-slate-100 dark:bg-slate-800 rounded"
                                          >
                                            <option value="SU">SU</option>
                                            <option value="FA">FA</option>
                                            <option value="UN">UN</option>
                                            <option value="EXCEPTION">EXCEPTION</option>
                                          </select>
                                        </div>
                                        <textarea
                                          rows={4}
                                          spellCheck={false}
                                          value={draftJson}
                                          onChange={(e) =>
                                            setCustomJsonDrafts((prev) => ({
                                              ...prev,
                                              [scopedKey]: e.target.value,
                                            }))
                                          }
                                          placeholder='{"status": 0}'
                                          className="w-full p-2 text-[11px] font-mono bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                                        />
                                        {customJsonErrors[scopedKey] && (
                                          <p className="text-[11px] text-red-600 dark:text-red-400 font-mono">
                                            {customJsonErrors[scopedKey]}
                                          </p>
                                        )}
                                        <div className="flex justify-end gap-1.5">
                                          {currentOverride && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                onChangeScopedOverride(scopedKey, null);
                                                setCustomJsonDrafts((prev) => {
                                                  const n = { ...prev };
                                                  delete n[scopedKey];
                                                  return n;
                                                });
                                              }}
                                              className="px-2 py-0.5 text-[11px] text-slate-500 hover:text-red-600 cursor-pointer"
                                            >
                                              {isZh ? '重設' : 'Clear'}
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleApplyCustomJson(
                                                scopedKey,
                                                currentOverride
                                              )
                                            }
                                            className="px-2.5 py-0.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
                                          >
                                            {isZh ? '套用 JSON' : 'Apply JSON'}
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 3: HIERARCHICAL EXECUTION TRACE ================= */}
        {activeTab === 'trace' && (
          <div className="space-y-3">
            {/* Trace Filter Buttons */}
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  { id: 'all', zh: '全部', en: 'All' },
                  { id: 'decisions', zh: '分支 / 子流程', en: 'Branches' },
                  { id: 'exceptions', zh: '異常 / UN', en: 'Errors / UN' },
                  { id: 'compensation', zh: '補償', en: 'Comp' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTraceFilter(f.id)}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    traceFilter === f.id
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {isZh ? f.zh : f.en}
                </button>
              ))}
            </div>

            {!result ? (
              <div className="p-5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400 text-center space-y-2">
                <p>
                  {isZh
                    ? '尚未執行模擬。點擊上方「執行模擬」或前往「劇本」頁籤一鍵執行實戰案例。'
                    : 'No trace yet. Click "Run" above or pick a preset from Scenarios.'}
                </p>
              </div>
            ) : visibleSteps.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
                {isZh ? '目前篩選條件無符合步驟。' : 'No steps match this filter.'}
              </p>
            ) : (
              <ol data-testid="sim-trace-list" className="space-y-1.5">
                {visibleSteps.map(({ step, idx }) => {
                  const isSelected = activeStepIndex === idx;
                  const depth = step.depth ?? 0;
                  const diffCount = step.contextDiff?.length ?? 0;

                  return (
                    <li
                      key={step.stepNumber}
                      style={
                        depth > 0
                          ? { marginLeft: Math.min(depth, 3) * 14 }
                          : undefined
                      }
                    >
                      <div
                        className={`rounded-lg border transition-colors ${
                          isSelected
                            ? 'bg-blue-50/75 dark:bg-blue-950/40 border-blue-400 dark:border-blue-600'
                            : 'bg-slate-50/60 dark:bg-slate-950/45 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="p-2.5 flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectStep(idx)}
                            className="flex-1 text-left min-w-0 cursor-pointer"
                          >
                            {depth > 0 && (
                              <div className="flex items-center gap-1 text-[10px] font-mono text-sky-700 dark:text-sky-400 mb-0.5">
                                <Layers className="w-3 h-3 shrink-0" />
                                <span className="truncate">{step.machineName}</span>
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-2 mb-0.5">
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold font-mono text-slate-900 dark:text-slate-100 min-w-0">
                                {step.status === 'COMPENSATED' ? (
                                  <Undo2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                ) : step.status === 'SU' ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                ) : step.status === 'FA' ? (
                                  <XCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                                ) : (
                                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                )}
                                <span className="tabular-nums shrink-0">
                                  {step.stepNumber}.
                                </span>
                                <span className="truncate">{step.nodeName}</span>
                                {step.hitBreakpoint && (
                                  <CircleDot
                                    aria-label="Breakpoint hit"
                                    className="w-3 h-3 text-red-600 dark:text-red-400 shrink-0"
                                  />
                                )}
                              </span>
                              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                                {step.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                              {isZh ? step.detail : step.detailEn}
                            </p>
                            {diffCount > 0 && (
                              <div className="mt-1 text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                                Δ {diffCount} {isZh ? 'Context 欄位異動' : 'context change(s)'}
                                {step.matchedStatusRule
                                  ? ` · Status → ${step.matchedStatusRule.status}`
                                  : ''}
                              </div>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => onLocateStepInSource(step)}
                            title={isZh ? '定位至 YAML 原始碼' : 'Locate in YAML source'}
                            aria-label={`Locate ${step.nodeName} in source`}
                            className="p-1 rounded text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-blue-100/60 dark:hover:bg-blue-950/60 cursor-pointer shrink-0"
                          >
                            <Code2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
