'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  RotateCcw,
  Settings,
  Globe,
  Server,
  ListChecks,
  Activity,
  ShieldCheck,
  RefreshCw,
  ArrowUpRight,
  X,
  Sparkles,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type { SagaGraph, SimulationResult } from '@/lib/saga/types';
import { ProjectSimulatorSession } from '@/lib/projectSim/projectSession';
import {
  fetchBuiltinProjectExample,
  listBuiltinProjectExamples,
  pickDirectoryWithFsAccess,
  readProjectFilesFromFileList,
  type BuiltinExampleSummary,
} from '@/lib/projectSim/browserFileLoader';
import type {
  EntryExecutionResponse,
  ValidationMode,
  VirtualProjectFile,
} from '@/lib/projectSim/types';
import ProjectOnboarding from './ProjectOnboarding';
import EntryApiFlowWorkspace from './EntryApiFlowWorkspace';
import ExternalMockServerPanel from './ExternalMockServerPanel';
import ProjectScenariosPanel from './ProjectScenariosPanel';
import ProjectAuditPanel from './ProjectAuditPanel';
import ProjectValidatorPanel from './ProjectValidatorPanel';

export type ProjectSimTab = 'api-flow' | 'mocks' | 'scenarios' | 'audit' | 'validator';

interface ProjectSimulatorViewProps {
  locale: Locale;
  designerRegistry: Record<string, SagaGraph>;
  onOpenProjectMachinesInDesigner: (
    graphs: Record<string, SagaGraph>,
    rootMachineName: string
  ) => void;
}

export default function ProjectSimulatorView({
  locale,
  designerRegistry,
  onOpenProjectMachinesInDesigner,
}: ProjectSimulatorViewProps) {
  const isZh = locale === 'zh-TW';
  const [examples, setExamples] = useState<BuiltinExampleSummary[]>([]);
  const [loadingExampleId, setLoadingExampleId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [session, setSession] = useState<ProjectSimulatorSession | null>(null);
  const [activeTab, setActiveTab] = useState<ProjectSimTab>('api-flow');
  const [revision, setRevision] = useState(0);
  const [syncWithDesigner, setSyncWithDesigner] = useState(false);

  const [activeExecution, setActiveExecution] = useState<EntryExecutionResponse | null>(null);
  const [activeSimResult, setActiveSimResult] = useState<SimulationResult | null>(null);
  const [focusedMockOp, setFocusedMockOp] = useState<{
    opId: string;
    ruleIndex?: number | null;
  } | null>(null);

  // Native <dialog> for Runtime Settings
  const settingsDialogRef = useRef<HTMLDialogElement>(null);
  const settingsHeadingId = useId();
  const folderFallbackRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Settings form state
  const [cfgValidationMode, setCfgValidationMode] = useState<ValidationMode>('WARN');
  const [cfgMaskPii, setCfgMaskPii] = useState(false);
  const [cfgSuccessCodes, setCfgSuccessCodes] = useState('100,0,200,201,OK,SUCCESS,0000');
  const [cfgRemoteMockUrl, setCfgRemoteMockUrl] = useState('');
  const [cfgEnableMockJs, setCfgEnableMockJs] = useState(true);

  useEffect(() => {
    void listBuiltinProjectExamples().then(setExamples);
  }, []);

  // Keep Designer live-sync bridge updated whenever designerRegistry or toggle changes
  useEffect(() => {
    if (!session) return;
    session.setDesignerSync(syncWithDesigner, designerRegistry);
  }, [session, syncWithDesigner, designerRegistry]);

  // Light-dismiss fallback for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dlg = settingsDialogRef.current;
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
  }, [session]);

  const bumpState = () => setRevision((r) => r + 1);

  const initializeSessionFromFiles = (label: string, files: VirtualProjectFile[]) => {
    try {
      setLoadError(null);
      const nextSession = new ProjectSimulatorSession(files, { sourceLabel: label });
      nextSession.setDesignerSync(syncWithDesigner, designerRegistry);
      setSession(nextSession);
      setActiveExecution(null);
      setActiveSimResult(null);
      setFocusedMockOp(null);
      setActiveTab('api-flow');
      const cfg = nextSession.getConfig();
      setCfgValidationMode(cfg.validationMode);
      setCfgMaskPii(cfg.maskPiiInLogs);
      setCfgSuccessCodes(cfg.openApiSuccessCodes.join(', '));
      setCfgRemoteMockUrl(cfg.remoteMockUrl);
      setCfgEnableMockJs(cfg.enableMockJsPlugins);
      bumpState();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLoadBuiltinExample = async (exampleId: string) => {
    setLoadingExampleId(exampleId);
    setLoadError(null);
    try {
      const data = await fetchBuiltinProjectExample(exampleId);
      initializeSessionFromFiles(data.id, data.files);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingExampleId(null);
    }
  };

  const handleSwitchFolder = async () => {
    if (typeof window !== 'undefined' && 'showDirectoryPicker' in window) {
      try {
        const picked = await pickDirectoryWithFsAccess();
        if (picked && picked.files.length > 0) {
          initializeSessionFromFiles(picked.label, picked.files);
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    folderFallbackRef.current?.click();
  };

  const handleFallbackFolderChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0) return;
    const res = await readProjectFilesFromFileList(fileList);
    if (res.files.length > 0) {
      initializeSessionFromFiles(res.label, res.files);
    }
  };

  const openSettingsDialog = () => {
    if (!session) return;
    const cfg = session.getConfig();
    setCfgValidationMode(cfg.validationMode);
    setCfgMaskPii(cfg.maskPiiInLogs);
    setCfgSuccessCodes(cfg.openApiSuccessCodes.join(', '));
    setCfgRemoteMockUrl(cfg.remoteMockUrl);
    setCfgEnableMockJs(cfg.enableMockJsPlugins);
    settingsDialogRef.current?.showModal();
  };

  const saveSettings = () => {
    if (!session) return;
    const codes = cfgSuccessCodes
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    session.updateConfig({
      validationMode: cfgValidationMode,
      maskPiiInLogs: cfgMaskPii,
      openApiSuccessCodes:
        codes.length > 0 ? codes : ['100', '0', '200', '201', 'OK', 'SUCCESS', '0000'],
      remoteMockUrl: cfgRemoteMockUrl.trim(),
      enableMockJsPlugins: cfgEnableMockJs,
    });
    settingsDialogRef.current?.close();
    bumpState();
  };

  const validationReport = useMemo(() => {
    if (!session) return null;
    void revision;
    return session.validateContracts();
  }, [session, revision]);

  if (!session) {
    return (
      <ProjectOnboarding
        locale={locale}
        examples={examples}
        loadingExampleId={loadingExampleId}
        errorMessage={loadError}
        onLoadProjectFiles={initializeSessionFromFiles}
        onLoadBuiltinExample={handleLoadBuiltinExample}
      />
    );
  }

  void revision;
  const activeChaosCount = session.mockServer.listChaosOverrides().length;
  const instanceCount = session.stateStore.listRootInstances().length;
  const lockCount = session.stateStore.locks.size;
  const openCaseCount = session.stateStore.exceptionCases.filter(
    (c) => c.status !== 'RESOLVED'
  ).length;
  const cfg = session.getConfig();

  const tabs: Array<{
    id: ProjectSimTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string | number;
    badgeTone?: string;
    /** Explains what the badge counts, e.g. "16 實例 · 16 待處理". */
    badgeHint?: string;
  }> = [
    {
      id: 'api-flow',
      label: isZh ? 'API 與流程模擬' : 'API & Flow',
      icon: Globe,
      badgeHint: isZh
        ? `${session.bundle.internalOps.length} 個 Entry API 端點 · 綁定 ${session.bundle.rootMachineName ?? '—'}`
        : `${session.bundle.internalOps.length} Entry API endpoint(s) · bound to ${session.bundle.rootMachineName ?? '—'}`,
    },
    {
      id: 'mocks',
      label: isZh ? 'Mock Server' : 'Mock Server',
      icon: Server,
      badge:
        activeChaosCount > 0
          ? `⚡${activeChaosCount}`
          : session.bundle.externalOps.length,
      badgeTone: activeChaosCount > 0 ? 'text-amber-600 dark:text-amber-400 font-bold' : undefined,
      badgeHint:
        activeChaosCount > 0
          ? isZh
            ? `${activeChaosCount} 條 Chaos 覆寫生效中 · 另有 ${session.bundle.externalOps.length} 個外部操作`
            : `${activeChaosCount} active chaos override(s) · ${session.bundle.externalOps.length} external operation(s)`
          : isZh
            ? `${session.bundle.externalOps.length} 個外部 OpenAPI 操作`
            : `${session.bundle.externalOps.length} external OpenAPI operation(s)`,
    },
    {
      id: 'scenarios',
      label: isZh ? '劇本 E2E' : 'Scenarios',
      icon: ListChecks,
      badge: session.scenarios.length,
      badgeHint: isZh
        ? `${session.scenarios.length} 個 E2E 情境劇本`
        : `${session.scenarios.length} E2E scenario(s)`,
    },
    {
      id: 'audit',
      label: isZh ? '狀態與稽核' : 'State & Audit',
      icon: Activity,
      badge: openCaseCount > 0 ? `!${openCaseCount}` : instanceCount || undefined,
      badgeTone: openCaseCount > 0 ? 'text-red-600 dark:text-red-400 font-bold' : undefined,
      badgeHint: isZh
        ? `${instanceCount} 實例 · ${openCaseCount} 待處理`
        : `${instanceCount} instance(s) · ${openCaseCount} open`,
    },
    {
      id: 'validator',
      label: isZh ? '契約診斷' : 'Validator',
      icon: ShieldCheck,
      badge: validationReport
        ? validationReport.errorCount > 0
          ? `${validationReport.errorCount}E`
          : validationReport.warningCount > 0
            ? `${validationReport.warningCount}W`
            : '✓'
        : undefined,
      badgeTone:
        validationReport && validationReport.errorCount > 0
          ? 'text-red-600 font-bold'
          : validationReport && validationReport.warningCount > 0
            ? 'text-amber-600 font-bold'
            : 'text-emerald-600 font-bold',
      badgeHint: validationReport
        ? isZh
          ? `${validationReport.errorCount} 錯誤 · ${validationReport.warningCount} 警告 · ${validationReport.infoCount} 資訊`
          : `${validationReport.errorCount} error(s) · ${validationReport.warningCount} warning(s) · ${validationReport.infoCount} info`
        : undefined,
    },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      setActiveTab(tabs[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Project Context Ribbon */}
      <div className="h-11 px-3.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
        {/* Left: Loaded Project Identity + Actions */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800 font-mono text-xs font-semibold text-blue-700 dark:text-blue-300 truncate max-w-[200px]">
              <Sparkles className="w-3 h-3 shrink-0" />
              <span className="truncate" title={session.bundle.feature.name}>
                {session.bundle.feature.id}
              </span>
            </span>
            <span
              className="hidden xl:inline text-[11px] font-mono text-slate-400"
              title={
                isZh
                  ? `Feature 版本（來自 ${session.bundle.feature.featureYamlPath ?? 'feature.yaml'}）；狀態機版本請見各狀態機分頁`
                  : `Feature version (from ${session.bundle.feature.featureYamlPath ?? 'feature.yaml'}); state machine versions are shown per machine`
              }
            >
              v{session.bundle.feature.version}
            </span>
          </div>

          <button
            type="button"
            onClick={handleSwitchFolder}
            title={isZh ? '切換或重新載入本機專案資料夾' : 'Load another local project folder'}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{isZh ? '換資料夾' : 'Open'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSession(null)}
            title={isZh ? '返回專案啟動頁' : 'Back to project launcher'}
            className="hidden sm:inline-flex items-center px-1.5 py-1 text-[11px] text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer whitespace-nowrap shrink-0"
          >
            {isZh ? '範例庫' : 'Launcher'}
          </button>

          <input
            ref={folderFallbackRef}
            type="file"
            multiple
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            className="hidden"
            onChange={handleFallbackFolderChange}
          />
        </div>

        {/* Center: Accessible 5-Tab Workspace Navigation */}
        <div
          role="tablist"
          aria-label={isZh ? '專案模擬分頁' : 'Project simulator sections'}
          className="flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          {tabs.map((tab, idx) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`proj-sim-tab-${tab.id}`}
                role="tab"
                type="button"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                data-testid={`proj-sim-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                title={tab.badgeHint}
                aria-label={
                  tab.badgeHint
                    ? tab.badge !== undefined
                      ? `${tab.label} (${tab.badge}) — ${tab.badgeHint}`
                      : `${tab.label} — ${tab.badgeHint}`
                    : tab.label
                }
                className={`relative px-2.5 h-11 inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
                  selected
                    ? 'text-blue-700 dark:text-blue-400 after:content-[""] after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-blue-700 dark:after:border-blue-400'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      tab.badgeTone ?? 'text-slate-400'
                    }`}
                  >
                    ({tab.badge})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Right: Designer Sync, Reset State & Settings */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSyncWithDesigner((v) => !v)}
            title={
              isZh
                ? '啟用後，於「畫布設計」修改同名狀態機將即時套用至此專案模擬'
                : 'Live-apply edits from Designer Canvas for matching state machines'
            }
            className={`hidden xl:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
              syncWithDesigner
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <RefreshCw className="w-3 h-3" />
            <span>{isZh ? '熱套用畫布' : 'Live Canvas'}</span>
          </button>

          {session.bundle.rootMachineName && (
            <button
              type="button"
              onClick={() =>
                onOpenProjectMachinesInDesigner(
                  session.bundle.machineGraphs,
                  session.bundle.rootMachineName!
                )
              }
              title={isZh ? '將此專案狀態機推送至「畫布設計」進行編輯' : 'Open project state machines in Designer'}
              className="hidden lg:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <span>{isZh ? '畫布編輯' : 'Edit'}</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          )}

          <span className="hidden 2xl:inline text-[11px] font-mono text-slate-400 tabular-nums px-1">
            {cfg.validationMode} · {lockCount}L
          </span>

          <button
            type="button"
            onClick={() => {
              session.resetSessionState();
              setActiveExecution(null);
              setActiveSimResult(null);
              bumpState();
            }}
            title={isZh ? '重設所有交易實例、鎖、告警與流量日誌' : 'Reset session state, locks, alerts & logs'}
            data-testid="btn-project-sim-reset"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-md cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{isZh ? '重設狀態' : 'Reset'}</span>
          </button>

          <button
            type="button"
            onClick={openSettingsDialog}
            aria-label={isZh ? '專案模擬器設定' : 'Project Simulator Settings'}
            title={isZh ? '執行環境設定' : 'Runtime Settings'}
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tab Panels */}
      <div
        role="tabpanel"
        aria-labelledby={`proj-sim-tab-${activeTab}`}
        className="flex-1 flex min-h-0 overflow-hidden"
      >
        {activeTab === 'api-flow' && (
          <EntryApiFlowWorkspace
            session={session}
            locale={locale}
            activeExecution={activeExecution}
            activeSimResult={activeSimResult}
            onExecutionComplete={(res) => {
              setActiveExecution(res);
              if (res.simulationResult) setActiveSimResult(res.simulationResult);
            }}
            onInspectExternalOp={(opId, ruleIndex) => {
              setFocusedMockOp({ opId, ruleIndex });
              setActiveTab('mocks');
            }}
            onStateMutated={bumpState}
          />
        )}

        {activeTab === 'mocks' && (
          <ExternalMockServerPanel
            key={focusedMockOp ? `${focusedMockOp.opId}:${focusedMockOp.ruleIndex ?? ''}` : 'mocks'}
            session={session}
            locale={locale}
            focusedOpId={focusedMockOp?.opId}
            focusedRuleIndex={focusedMockOp?.ruleIndex}
            onStateMutated={bumpState}
          />
        )}

        {activeTab === 'scenarios' && (
          <ProjectScenariosPanel
            session={session}
            locale={locale}
            onReplayExecutionOnCanvas={(exec) => {
              setActiveExecution(exec);
              if (exec.simulationResult) setActiveSimResult(exec.simulationResult);
              setActiveTab('api-flow');
            }}
            onStateMutated={bumpState}
          />
        )}

        {activeTab === 'audit' && (
          <ProjectAuditPanel
            session={session}
            locale={locale}
            onReplaySimulationOnCanvas={(sim) => {
              setActiveSimResult(sim);
              setActiveTab('api-flow');
            }}
            onStateMutated={bumpState}
          />
        )}

        {activeTab === 'validator' && validationReport && (
          <ProjectValidatorPanel
            session={session}
            report={validationReport}
            locale={locale}
            onStateMutated={bumpState}
          />
        )}
      </div>

      {/* Native <dialog> for Project Simulator Runtime Settings */}
      <dialog
        ref={settingsDialogRef}
        aria-labelledby={settingsHeadingId}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto w-full max-w-lg rounded-2xl p-0 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-2xl backdrop:bg-slate-950/50 backdrop:backdrop-blur-[1px]"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h1 id={settingsHeadingId} className="text-sm font-semibold">
            {isZh ? '專案模擬器執行設定' : 'Project Simulator Runtime Settings'}
          </h1>
          <button
            type="button"
            onClick={() => settingsDialogRef.current?.close()}
            aria-label={isZh ? '關閉設定' : 'Close settings'}
            className="p-1 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {isZh ? 'External OpenAPI 驗證模式' : 'OpenAPI Validation Mode'}
              </span>
              <select
                value={cfgValidationMode}
                onChange={(e) => setCfgValidationMode(e.target.value as ValidationMode)}
                className="w-full h-8 px-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              >
                <option value="OFF">OFF</option>
                <option value="WARN">WARN (Log Warnings)</option>
                <option value="STRICT">STRICT (HTTP 422 on Violation)</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {isZh ? '業務成功碼 (Success Codes)' : 'OpenAPI Success Codes'}
              </span>
              <input
                type="text"
                value={cfgSuccessCodes}
                onChange={(e) => setCfgSuccessCodes(e.target.value)}
                placeholder="100, 0000"
                className="w-full h-8 px-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {isZh
                ? '選填 Remote Mock Server URL（留空則使用內建瀏覽器 Virtual Mock Server）'
                : 'Optional Remote Mock Server URL (leave blank for built-in Virtual Mock Server)'}
            </span>
            <input
              type="url"
              value={cfgRemoteMockUrl}
              onChange={(e) => setCfgRemoteMockUrl(e.target.value)}
              placeholder="http://localhost:8091"
              className="w-full h-8 px-2.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            />
          </label>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfgMaskPii}
                onChange={(e) => setCfgMaskPii(e.target.checked)}
                className="rounded"
              />
              <span>
                {isZh
                  ? '於流量日誌自動遮罩 PII 敏感欄位（email / phone / card / token / partyId 等）'
                  : 'Mask PII fields in Traffic Journal (email, phone, card, token, partyId, etc.)'}
              </span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfgEnableMockJs}
                onChange={(e) => setCfgEnableMockJs(e.target.checked)}
                className="rounded"
              />
              <span>
                {isZh
                  ? '啟用沙箱式專案自訂 Mock Bean 插件（services/*.mock.js）'
                  : 'Enable sandboxed feature mock bean plugins (services/*.mock.js)'}
              </span>
            </label>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2 bg-slate-50/60 dark:bg-slate-950/60">
          <button
            type="button"
            onClick={() => settingsDialogRef.current?.close()}
            className="px-3 py-1.5 text-xs font-medium rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            {isZh ? '取消' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={saveSettings}
            className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
          >
            {isZh ? '套用設定' : 'Apply Settings'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
