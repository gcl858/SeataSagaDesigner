'use client';

import React, { useMemo, useState } from 'react';
import {
  Play,
  ListChecks,
  CheckCircle2,
  XCircle,
  Download,
  Eye,
  Loader2,
  Search,
  ChevronDown,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type { ProjectSimulatorSession } from '@/lib/projectSim/projectSession';
import { exportScenarioMatrixMarkdown } from '@/lib/projectSim/scenarioRunner';
import type {
  EntryExecutionResponse,
  ScenarioDefinition,
  ScenarioMatrixSummary,
  ScenarioRunResult,
} from '@/lib/projectSim/types';
import DataSourceChip from './DataSourceChip';

interface ProjectScenariosPanelProps {
  session: ProjectSimulatorSession;
  locale: Locale;
  onReplayExecutionOnCanvas: (exec: EntryExecutionResponse) => void;
  onInspectSourceFile?: (filePath: string) => void;
  onStateMutated: () => void;
}

export default function ProjectScenariosPanel({
  session,
  locale,
  onReplayExecutionOnCanvas,
  onInspectSourceFile,
  onStateMutated,
}: ProjectScenariosPanelProps) {
  const isZh = locale === 'zh-TW';
  const scenarios = session.scenarios;

  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [includeSetup, setIncludeSetup] = useState(true);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [runsById, setRunsById] = useState<Record<string, ScenarioRunResult>>({});
  const [matrix, setMatrix] = useState<ScenarioMatrixSummary | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const sc of scenarios) {
      for (const t of sc.tags) s.add(t);
    }
    return [...s].sort();
  }, [scenarios]);

  const filteredScenarios = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scenarios.filter((sc) => {
      if (selectedTag && !sc.tags.includes(selectedTag)) return false;
      if (!q) return true;
      return (
        sc.id.toLowerCase().includes(q) ||
        sc.name.toLowerCase().includes(q) ||
        sc.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [scenarios, search, selectedTag]);

  const handleRunSingle = async (sc: ScenarioDefinition) => {
    if (runningId || runningAll) return;
    setRunningId(sc.id);
    try {
      const res = await session.runScenario(sc, { includeSetupSteps: includeSetup });
      setRunsById((prev) => ({ ...prev, [sc.id]: res }));
      setExpandedId(sc.id);
      onStateMutated();
    } finally {
      setRunningId(null);
    }
  };

  const handleRunAll = async () => {
    if (runningAll || runningId) return;
    setRunningAll(true);
    try {
      const summary = await session.runAllScenarios(filteredScenarios);
      setMatrix(summary);
      const map: Record<string, ScenarioRunResult> = {};
      for (const r of summary.runs) {
        map[r.scenarioId] = r;
      }
      setRunsById((prev) => ({ ...prev, ...map }));
      onStateMutated();
    } finally {
      setRunningAll(false);
    }
  };

  const handleDownloadReport = (format: 'md' | 'json') => {
    if (!matrix) return;
    const content =
      format === 'md'
        ? exportScenarioMatrixMarkdown(session.bundle.feature.name, matrix)
        : JSON.stringify(matrix, null, 2);
    const mime = format === 'md' ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${session.bundle.feature.id}-e2e-report.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50/50 dark:bg-slate-950 p-4 space-y-4">
      {/* Top Matrix Control Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>{isZh ? '專案劇本與 E2E 自動化驗證矩陣' : 'Project Scenarios & E2E Matrix Runner'}</span>
              <span className="text-xs font-mono text-slate-500">({scenarios.length})</span>
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              {session.bundle.scenariosFile ? (
                <>
                  <span>{isZh ? '資料來源：' : 'Source:'}</span>
                  <DataSourceChip
                    locale={locale}
                    path={session.bundle.scenariosFile.path}
                    onInspectFile={onInspectSourceFile}
                  />
                </>
              ) : (
                <DataSourceChip
                  locale={locale}
                  kind="synthetic"
                  label={
                    isZh
                      ? '自動由外部 Mock 規則哨兵合成（專案未含 tests/scenarios.yaml）'
                      : 'Auto-synthesized from External Mock rule sentinels (no tests/scenarios.yaml)'
                  }
                />
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSetup}
                onChange={(e) => setIncludeSetup(e.target.checked)}
                className="rounded"
              />
              <span>{isZh ? '自動執行前置 setup 步驟' : 'Auto-run setup steps'}</span>
            </label>

            {matrix && (
              <>
                <button
                  type="button"
                  onClick={() => handleDownloadReport('md')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Markdown</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadReport('json')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>JSON</span>
                </button>
              </>
            )}

            <button
              type="button"
              disabled={runningAll || filteredScenarios.length === 0}
              onClick={handleRunAll}
              data-testid="btn-run-all-project-scenarios"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {runningAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>
                {isZh
                  ? `全部執行 (${filteredScenarios.length})`
                  : `Run All (${filteredScenarios.length})`}
              </span>
            </button>
          </div>
        </div>

        {/* Search & Tag Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isZh ? '搜尋劇本 ID 或名稱…' : 'Filter scenario ID or name…'}
              className="h-7 pl-7 pr-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md w-56"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedTag('')}
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer ${
                selectedTag === ''
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              All
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(tag === selectedTag ? '' : tag)}
                className={`px-2 py-0.5 rounded-full text-[11px] font-mono cursor-pointer ${
                  selectedTag === tag
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                #{tag}
              </button>
            ))}
          </div>
        </div>

        {/* Matrix KPI & Coverage Strip */}
        {matrix && (
          <div
            data-testid="project-scenario-matrix-summary"
            className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800"
          >
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-500">{isZh ? '驗證結果' : 'Pass / Fail'}</span>
              <span className="font-mono text-sm font-bold tabular-nums">
                <span className="text-emerald-600 dark:text-emerald-400">{matrix.passed} PASS</span>
                <span className="mx-1.5 text-slate-400">/</span>
                <span className={matrix.failed > 0 ? 'text-red-600' : 'text-slate-400'}>
                  {matrix.failed} FAIL
                </span>
              </span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-500">{isZh ? '節點覆蓋率' : 'Node Coverage'}</span>
              <span className="font-mono text-sm font-bold tabular-nums text-blue-700 dark:text-blue-400">
                {matrix.coverage.coveredNodes}/{matrix.coverage.totalNodes} (
                {matrix.coverage.totalNodes > 0
                  ? Math.round((matrix.coverage.coveredNodes / matrix.coverage.totalNodes) * 100)
                  : 0}
                %)
              </span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-500">{isZh ? '分支覆蓋與耗時' : 'Branches & Time'}</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                {matrix.coverage.coveredBranches}/{matrix.coverage.totalBranches} · {matrix.durationMs}ms
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Scenarios List */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
        {filteredScenarios.map((sc) => {
          const run = runsById[sc.id];
          const isRunning = runningId === sc.id;
          const isExpanded = expandedId === sc.id;
          return (
            <div key={sc.id} className="text-xs">
              <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedId(isExpanded ? null : sc.id)}
                    className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    {run ? (
                      run.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                      )
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600 shrink-0 ml-1" />
                    )}
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100 shrink-0">
                      {sc.id}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200 truncate">{sc.name}</span>
                    {sc.source === 'synthesized-sentinel' && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[10px] shrink-0">
                        <Sparkles className="w-2.5 h-2.5" />
                        Auto
                      </span>
                    )}
                  </button>
                  {sc.sourceFile && sc.source === 'synthesized-sentinel' && (
                    <DataSourceChip
                      locale={locale}
                      path={sc.sourceFile}
                      compact
                      onInspectFile={onInspectSourceFile}
                      className="hidden md:inline-flex shrink-0"
                    />
                  )}
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    {sc.steps.length} {isZh ? '步' : 'steps'}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {run && (
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {run.durationMs}ms
                    </span>
                  )}
                  {run?.lastExecution && (
                    <button
                      type="button"
                      onClick={() => onReplayExecutionOnCanvas(run.lastExecution!)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 hover:bg-sky-100 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                      <span>{isZh ? '畫布回放' : 'Replay'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isRunning || runningAll}
                    onClick={() => handleRunSingle(sc)}
                    data-testid={`btn-run-scenario-${sc.id}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-700 hover:text-white dark:hover:bg-blue-600 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    {isRunning ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Play className="w-3 h-3" />
                    )}
                    <span>{isZh ? '執行' : 'Run'}</span>
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div className="px-6 pb-3.5 pt-1 bg-slate-50/60 dark:bg-slate-950/50 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {sc.sourceFile && (
                      <DataSourceChip
                        locale={locale}
                        prefix={isZh ? '劇本來源' : 'Source'}
                        path={sc.sourceFile}
                        onInspectFile={onInspectSourceFile}
                      />
                    )}
                    {sc.machine && (() => {
                      const sl = session.bundle.stateLangs.find((s) => s.id === sc.machine);
                      return sl ? (
                        <DataSourceChip
                          locale={locale}
                          prefix={isZh ? '目標流程' : 'Machine'}
                          path={sl.file}
                          compact
                          onInspectFile={onInspectSourceFile}
                        />
                      ) : null;
                    })()}
                  </div>
                  {sc.description && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {sc.description}
                    </p>
                  )}
                  {run ? (
                    <div className="space-y-1.5">
                      {run.steps.map((st) => (
                        <div
                          key={st.stepId}
                          className={`p-2.5 rounded-lg border text-[11px] ${
                            st.passed
                              ? 'border-emerald-200/80 dark:border-emerald-900/60 bg-white dark:bg-slate-900'
                              : 'border-red-300 dark:border-red-900 bg-red-50/40 dark:bg-red-950/20'
                          }`}
                        >
                          <div className="flex items-center justify-between font-mono">
                            <div className="flex items-center gap-2">
                              <span
                                className={
                                  st.passed
                                    ? 'text-emerald-600 font-bold'
                                    : 'text-red-600 font-bold'
                                }
                              >
                                {st.passed ? 'PASS' : 'FAIL'}
                              </span>
                              <span className="font-semibold text-slate-800 dark:text-slate-100">
                                {st.stepId}
                              </span>
                              <span className="text-slate-400">({st.type})</span>
                              {st.httpStatus !== undefined && (
                                <span className="px-1.5 rounded bg-slate-100 dark:bg-slate-800">
                                  HTTP {st.httpStatus}
                                </span>
                              )}
                            </div>
                            <span className="text-slate-400 tabular-nums">{st.latencyMs}ms</span>
                          </div>
                          {st.error && (
                            <div className="mt-1 font-mono text-red-600 dark:text-red-400">
                              Error: {st.error}
                            </div>
                          )}
                          {st.assertions.length > 0 && (
                            <div className="mt-1.5 space-y-0.5 pl-2 border-l-2 border-slate-200 dark:border-slate-700 font-mono">
                              {st.assertions.map((a, idx) => (
                                <div
                                  key={idx}
                                  className={
                                    a.passed
                                      ? 'text-slate-600 dark:text-slate-400'
                                      : 'text-red-600 dark:text-red-400 font-semibold'
                                  }
                                >
                                  [{a.passed ? '✓' : '✗'}] {a.label}: actual={JSON.stringify(a.actual)}
                                  {!a.passed && ` (expected ${JSON.stringify(a.expected)})`}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] font-mono text-slate-500">
                      {sc.steps
                        .map((s) => `${s.id} (${s.type}${s.role ? `/${s.role}` : ''})`)
                        .join(' → ')}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
