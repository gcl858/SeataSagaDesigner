'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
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
  Radio,
  Package,
  PlayCircle,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type { SagaGraph, SimulationResult } from '@/lib/saga/types';
import { withBasePath } from '@/lib/basePath';
import { ProjectSimulatorSession } from '@/lib/projectSim/projectSession';
import { planLiveServerListeners } from '@/lib/projectSim/liveServerPlanner';
import {
  loadProjectHistoryFromBrowser,
  saveProjectHistoryToBrowser,
} from '@/lib/projectSim/executionHistory';
import {
  canUseShowDirectoryPicker,
  fetchBuiltinProjectExample,
  isDirectoryPickerSecurityError,
  listBuiltinProjectExamples,
  pickDirectoryWithFsAccess,
  readProjectFilesFromFileList,
  type BuiltinExampleSummary,
} from '@/lib/projectSim/browserFileLoader';
import type {
  EntryExecutionResponse,
  FileUsageJumpAction,
  LiveServerStatusSnapshot,
  SkippedProjectFile,
  ValidationMode,
  VirtualProjectFile,
} from '@/lib/projectSim/types';
import DataSourceChip from './DataSourceChip';
import ProjectOnboarding from './ProjectOnboarding';
import EntryApiFlowWorkspace from './EntryApiFlowWorkspace';
import ExternalMockServerPanel from './ExternalMockServerPanel';
import ProjectScenariosPanel from './ProjectScenariosPanel';
import ProjectAuditPanel from './ProjectAuditPanel';
import ProjectValidatorPanel from './ProjectValidatorPanel';
import LiveServerControlDialog from './LiveServerControlDialog';
import ProjectExportStudioDialog from './codegen/ProjectExportStudioDialog';

const IS_STATIC_EXPORT = process.env.NEXT_PUBLIC_IS_STATIC_EXPORT === 'true';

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
  const [sessionNonce, setSessionNonce] = useState(0);
  const [activeTab, setActiveTab] = useState<ProjectSimTab>('api-flow');
  const [revision, setRevision] = useState(0);
  const [syncWithDesigner, setSyncWithDesigner] = useState(false);

  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(null);
  const [manualSimResult, setManualSimResult] = useState<SimulationResult | null>(null);
  const [hydratedSession, setHydratedSession] = useState<ProjectSimulatorSession | null>(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [pendingNewHistoryCount, setPendingNewHistoryCount] = useState(0);
  const [externalStepJump, setExternalStepJump] = useState<{
    executionId: string;
    stepIndex: number;
    nonce: number;
  } | null>(null);
  const selectedExecutionIdRef = useRef<string | null>(null);
  const historyHydrating = Boolean(session && hydratedSession !== session);

  useEffect(() => {
    selectedExecutionIdRef.current = selectedExecutionId;
  }, [selectedExecutionId]);

  const [focusedMockOp, setFocusedMockOp] = useState<{
    opId: string;
    ruleIndex?: number | null;
  } | null>(null);
  const [focusedValidatorFile, setFocusedValidatorFile] = useState<{
    path: string;
    nonce: number;
  } | null>(null);
  const [focusedEntryTarget, setFocusedEntryTarget] = useState<{
    opId?: string;
    machineName?: string;
    nonce: number;
  } | null>(null);

  // Native <dialog> refs for Runtime Settings, Live HTTP Servers & Code Export Studio
  const settingsDialogRef = useRef<HTMLDialogElement>(null);
  const liveServerDialogRef = useRef<HTMLDialogElement>(null);
  const exportStudioDialogRef = useRef<HTMLDialogElement>(null);
  const settingsHeadingId = useId();
  const folderFallbackRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Live Local HTTP Server state (Opt-in, disabled automatically in static export / unsupported runtimes)
  const [liveServerSupported, setLiveServerSupported] = useState<boolean>(false);
  const [liveStatus, setLiveStatus] = useState<LiveServerStatusSnapshot | null>(null);
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [portOverrides, setPortOverrides] = useState<Record<number, number>>({});
  const [latestExternalExecution, setLatestExternalExecution] =
    useState<EntryExecutionResponse | null>(null);
  const lastLiveSyncSeqRef = useRef<number>(0);

  // Settings form state
  const [cfgValidationMode, setCfgValidationMode] = useState<ValidationMode>('WARN');
  const [cfgMaskPii, setCfgMaskPii] = useState(false);
  const [cfgSuccessCodes, setCfgSuccessCodes] = useState('100,0,200,201,OK,SUCCESS,0000');
  const [cfgRemoteMockUrl, setCfgRemoteMockUrl] = useState('');
  const [cfgEnableMockJs, setCfgEnableMockJs] = useState(true);

  useEffect(() => {
    void listBuiltinProjectExamples().then(setExamples);
  }, []);

  // Capability probe for Node.js Live HTTP Server API (completely skipped on GitHub Pages static export!)
  useEffect(() => {
    if (IS_STATIC_EXPORT) return;
    let cancelled = false;
    void fetch(withBasePath('/api/project-sim/live-servers'), { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as LiveServerStatusSnapshot;
        if (!cancelled && data?.supported === true) {
          setLiveServerSupported(true);
          if (data.running) {
            setLiveStatus(data);
            lastLiveSyncSeqRef.current = data.syncSeq;
          }
        }
      })
      .catch(() => {
        // Silently stay in pure browser mode
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep Designer live-sync bridge updated whenever designerRegistry or toggle changes
  useEffect(() => {
    if (!session) return;
    session.setDesignerSync(syncWithDesigner, designerRegistry);
    if (liveStatus?.running && liveServerSupported) {
      void fetch(withBasePath('/api/project-sim/live-servers'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          designerSyncEnabled: syncWithDesigner,
          designerGraphs: designerRegistry,
        }),
      }).catch(() => {});
    }
  }, [session, syncWithDesigner, designerRegistry, liveStatus?.running, liveServerSupported]);

  // Hydrate per-project execution history from browser IndexedDB when switching projects
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const storageKey = session.getHistoryStorageKey();
    void loadProjectHistoryFromBrowser(storageKey)
      .then((saved) => {
        if (cancelled) return;
        if (saved.length > 0) {
          session.executionHistory.hydrate(saved);
          setHistoryRevision((r) => r + 1);
          setSelectedExecutionId((prev) => prev ?? session.executionHistory.list()[0]?.executionId ?? null);
        }
        setHydratedSession(session);
      })
      .catch(() => {
        if (!cancelled) setHydratedSession(session);
      });
    return () => {
      cancelled = true;
    };
  }, [session]);

  // Debounced per-project persistence whenever history mutates (guarded until hydration completes)
  useEffect(() => {
    if (!session || hydratedSession !== session) return;
    const storageKey = session.getHistoryStorageKey();
    const timer = window.setTimeout(() => {
      void saveProjectHistoryToBrowser(storageKey, session.executionHistory.list());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [session, hydratedSession, historyRevision]);

  // Delta polling when Live HTTP Servers are running so external curl/Postman traffic shows up in UI
  useEffect(() => {
    if (!session || !liveServerSupported || !liveStatus?.running) return;
    let cancelled = false;

    const poll = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      try {
        const res = await fetch(
          withBasePath(`/api/project-sim/live-servers?sinceSeq=${lastLiveSyncSeqRef.current}`),
          { cache: 'no-store' }
        );
        if (!res.ok || cancelled) return;
        const snap = (await res.json()) as LiveServerStatusSnapshot;
        if (cancelled) return;
        setLiveStatus(snap);
        if (snap.delta && snap.delta.syncSeq > lastLiveSyncSeqRef.current) {
          lastLiveSyncSeqRef.current = snap.delta.syncSeq;
          const logsAdded = session.mockServer.mergeExternalTrafficLogs(snap.delta.trafficLogs);
          const stateChanged = session.stateStore.mergeSnapshot(snap.delta.stateSnapshot);
          const incomingExecs =
            snap.delta.entryExecutions && snap.delta.entryExecutions.length > 0
              ? snap.delta.entryExecutions
              : snap.delta.latestEntryExecution
                ? [snap.delta.latestEntryExecution]
                : [];
          if (snap.delta.latestEntryExecution) {
            setLatestExternalExecution(snap.delta.latestEntryExecution);
          }
          let historyAdded = 0;
          if (incomingExecs.length > 0) {
            historyAdded = session.executionHistory.mergeExternalExecutions(incomingExecs).length;
            if (historyAdded > 0) {
              setHistoryRevision((r) => r + 1);
              if (selectedExecutionIdRef.current === null) {
                const newestId = session.executionHistory.list()[0]?.executionId ?? null;
                if (newestId) setSelectedExecutionId(newestId);
              } else {
                // Non-intrusive arrival indicator so we never rip canvas focus while debugging an older run
                setPendingNewHistoryCount((c) => c + historyAdded);
              }
            }
          }
          if (logsAdded > 0 || stateChanged || historyAdded > 0) {
            setRevision((r) => r + 1);
          }
        }
      } catch {
        // Ignore transient polling errors
      }
    };

    const timer = window.setInterval(() => {
      void poll();
    }, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [session, liveServerSupported, liveStatus?.running]);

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

  const syncMutationsToLiveServer = useCallback(
    (targetSession: ProjectSimulatorSession | null, extra?: { action?: 'reset-state' }) => {
      if (!targetSession || !liveServerSupported || !liveStatus?.running) return;
      void fetch(withBasePath('/api/project-sim/live-servers'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          config: targetSession.getConfig(),
          rulesByOp: targetSession.mockServer.exportEditableRulesMap(),
          chaosOverrides: targetSession.mockServer.listChaosOverrides(),
          designerSyncEnabled: syncWithDesigner,
          designerGraphs: designerRegistry,
          ...(extra ?? {}),
        }),
      }).catch(() => {});
    },
    [liveServerSupported, liveStatus?.running, syncWithDesigner, designerRegistry]
  );

  const bumpState = () => {
    setRevision((r) => r + 1);
    setHistoryRevision((r) => r + 1);
    syncMutationsToLiveServer(session);
  };

  const handleSelectHistoryEntry = useCallback(
    (executionId: string | null, jumpToStepIdx?: number | null) => {
      setManualSimResult(null);
      setSelectedExecutionId(executionId);
      if (executionId && session && executionId === session.executionHistory.list()[0]?.executionId) {
        setPendingNewHistoryCount(0);
      }
      if (executionId && typeof jumpToStepIdx === 'number' && jumpToStepIdx >= 0) {
        setExternalStepJump((prev) => ({
          executionId,
          stepIndex: jumpToStepIdx,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      }
    },
    [session]
  );

  const stopLiveServersSilently = useCallback(async () => {
    if (!liveServerSupported) return;
    try {
      const res = await fetch(withBasePath('/api/project-sim/live-servers'), {
        method: 'DELETE',
      });
      if (res.ok) {
        const snap = (await res.json()) as LiveServerStatusSnapshot;
        setLiveStatus(snap);
      } else {
        setLiveStatus(null);
      }
    } catch {
      setLiveStatus(null);
    }
    setLatestExternalExecution(null);
    lastLiveSyncSeqRef.current = 0;
  }, [liveServerSupported]);

  const handleStartLiveServers = async () => {
    if (!session || !liveServerSupported || liveBusy) return;
    setLiveBusy(true);
    setLiveError(null);
    try {
      const res = await fetch(withBasePath('/api/project-sim/live-servers'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: session.bundle.feature.id,
          sourceLabel: session.bundle.sourceLabel,
          files: session.bundle.files,
          config: session.getConfig(),
          rulesByOp: session.mockServer.exportEditableRulesMap(),
          chaosOverrides: session.mockServer.listChaosOverrides(),
          designerSyncEnabled: syncWithDesigner,
          designerGraphs: designerRegistry,
          portOverrides,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLiveError(data?.message || `HTTP ${res.status}`);
      } else {
        const snap = data as LiveServerStatusSnapshot;
        setLiveStatus(snap);
        lastLiveSyncSeqRef.current = snap.syncSeq;
      }
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : String(err));
    } finally {
      setLiveBusy(false);
    }
  };

  const handleStopLiveServers = async () => {
    if (!liveServerSupported || liveBusy) return;
    setLiveBusy(true);
    setLiveError(null);
    try {
      await stopLiveServersSilently();
    } finally {
      setLiveBusy(false);
    }
  };

  const handleInspectSourceFile = useCallback((filePath: string) => {
    const clean = filePath.includes('#') ? filePath.split('#')[0] : filePath;
    setFocusedValidatorFile((prev) => ({ path: clean, nonce: (prev?.nonce ?? 0) + 1 }));
    setActiveTab('validator');
  }, []);

  const handleNavigateToUsage = useCallback((action: FileUsageJumpAction) => {
    if (action.tab === 'api-flow' && (action.opId || action.machineName)) {
      setFocusedEntryTarget((prev) => ({
        opId: action.opId,
        machineName: action.machineName,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
    } else if (action.tab === 'mocks' && action.opId) {
      setFocusedMockOp({ opId: action.opId });
    }
    setActiveTab(action.tab);
  }, []);

  const initializeSessionFromFiles = (
    label: string,
    files: VirtualProjectFile[],
    skippedFiles?: SkippedProjectFile[]
  ) => {
    try {
      setLoadError(null);
      if (liveStatus?.running) {
        void stopLiveServersSilently();
      }
      const nextSession = new ProjectSimulatorSession(files, {
        sourceLabel: label,
        skippedFiles,
      });
      nextSession.setDesignerSync(syncWithDesigner, designerRegistry);
      setSession(nextSession);
      setSessionNonce((n) => n + 1);
      setSelectedExecutionId(null);
      setManualSimResult(null);
      setPendingNewHistoryCount(0);
      setExternalStepJump(null);
      setFocusedMockOp(null);
      setFocusedValidatorFile(null);
      setFocusedEntryTarget(null);
      setLatestExternalExecution(null);
      setPortOverrides({});
      setLiveError(null);
      setActiveTab('api-flow');
      const cfg = nextSession.getConfig();
      setCfgValidationMode(cfg.validationMode);
      setCfgMaskPii(cfg.maskPiiInLogs);
      setCfgSuccessCodes(cfg.openApiSuccessCodes.join(', '));
      setCfgRemoteMockUrl(cfg.remoteMockUrl);
      setCfgEnableMockJs(cfg.enableMockJsPlugins);
      setRevision((r) => r + 1);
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
    if (canUseShowDirectoryPicker()) {
      try {
        const picked = await pickDirectoryWithFsAccess();
        if (picked && picked.files.length > 0) {
          initializeSessionFromFiles(picked.label, picked.files, picked.skippedFiles);
        }
        return;
      } catch (err) {
        if (isDirectoryPickerSecurityError(err)) {
          folderFallbackRef.current?.click();
          return;
        }
        setLoadError(err instanceof Error ? err.message : String(err));
        return;
      }
    }
    folderFallbackRef.current?.click();
  };

  const handleFallbackFolderChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0) return;
    try {
      const res = await readProjectFilesFromFileList(fileList);
      if (res.files.length > 0) {
        initializeSessionFromFiles(res.label, res.files, res.skippedFiles);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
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

  const plannedListeners = useMemo(() => {
    if (!session) return [];
    return planLiveServerListeners(
      session.getEffectiveEntryOps(),
      session.mockServer.getExternalOps(),
      portOverrides
    );
  }, [session, portOverrides]);

  const livePortMap = useMemo(() => {
    const map: Record<number, number> = {};
    if (liveStatus?.running) {
      for (const l of liveStatus.listeners) {
        if (l.status === 'LISTENING') {
          map[l.specPort] = l.port;
        }
      }
    }
    return map;
  }, [liveStatus]);

  const historyEntries = useMemo(() => {
    if (!session) return [];
    void historyRevision;
    void revision;
    return session.executionHistory.list();
  }, [session, historyRevision, revision]);

  const selectedHistoryEntry = useMemo(
    () =>
      selectedExecutionId
        ? historyEntries.find((e) => e.executionId === selectedExecutionId) ?? null
        : null,
    [historyEntries, selectedExecutionId]
  );

  // Derive activeExecution and activeSimResult strictly from the selected historical entry
  // so selecting a Gateway-halted request (without simulationResult) clears any stale canvas trace.
  const activeExecution: EntryExecutionResponse | null = selectedHistoryEntry?.execution ?? null;
  const activeSimResult: SimulationResult | null = selectedHistoryEntry
    ? (selectedHistoryEntry.execution.simulationResult ?? null)
    : manualSimResult;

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
      badge: historyEntries.length > 0 ? historyEntries.length : undefined,
      badgeHint: isZh
        ? `${historyEntries.length} 筆歷史請求 · ${session.bundle.internalOps.length} 個 Entry API 端點 · 綁定 ${session.bundle.rootMachineName ?? '—'}`
        : `${historyEntries.length} recorded run(s) · ${session.bundle.internalOps.length} Entry API endpoint(s) · bound to ${session.bundle.rootMachineName ?? '—'}`,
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
            {session.bundle.feature.featureYamlPath ? (
              <DataSourceChip
                locale={locale}
                path={session.bundle.feature.featureYamlPath}
                compact
                onInspectFile={handleInspectSourceFile}
                className="hidden 2xl:inline-flex"
              />
            ) : (
              <DataSourceChip
                locale={locale}
                kind="synthetic"
                label={isZh ? '無 feature.yaml' : 'Auto-inferred'}
                detail={
                  isZh
                    ? '資料夾未含 feature.yaml，專案資訊由目錄自動推導'
                    : 'No feature.yaml; project metadata inferred automatically'
                }
                className="hidden 2xl:inline-flex"
              />
            )}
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
            onClick={() => {
              if (liveStatus?.running) {
                void stopLiveServersSilently();
              }
              setSession(null);
            }}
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
                className={`relative px-2 h-11 inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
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

        {/* Right: Live HTTP Ports Toggle, Designer Sync, Reset State & Settings */}
        <div className="flex items-center gap-1.5 shrink-0">
          {(() => {
            const isLiveRunning = Boolean(liveStatus?.running);
            const hasConflict = Boolean(
              liveStatus?.listeners.some(
                (l) => l.status === 'PORT_IN_USE' || l.status === 'ERROR'
              )
            );
            const activePortsLabel = (liveStatus?.listeners ?? [])
              .filter((l) => l.status === 'LISTENING')
              .map((l) => `:${l.port}`)
              .join(' · ');
            const plannedPortsLabel = plannedListeners.map((p) => `:${p.port}`).join(' · ');

            return (
              <button
                type="button"
                onClick={() => liveServerDialogRef.current?.showModal()}
                data-testid="btn-live-http-servers"
                title={
                  !liveServerSupported
                    ? isZh
                      ? '純靜態模式維持純瀏覽器模擬（於本機執行 npm run dev / start 可開啟真實 Port 供 curl / Postman 實測）'
                      : 'Static mode uses in-browser simulation (run npm run dev/start locally for real TCP ports)'
                    : isLiveRunning
                      ? isZh
                        ? `本機實機監聽中 (${activePortsLabel}) — 點擊管理或停止`
                        : `Listening locally (${activePortsLabel}) — click to manage or stop`
                      : isZh
                        ? `依 OpenAPI 規格啟停本機 HTTP 監聽（預計 ${plannedPortsLabel}）`
                        : `Start/stop local HTTP listeners (${plannedPortsLabel})`
                }
                className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                  !liveServerSupported
                    ? 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                    : hasConflict
                      ? 'bg-red-50 dark:bg-red-950/50 border-red-300 dark:border-red-800 text-red-700 dark:text-red-300'
                      : isLiveRunning
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Radio className={`w-3 h-3 shrink-0 ${isLiveRunning ? 'animate-pulse' : ''}`} />
                <span className="font-mono">
                  {!liveServerSupported
                    ? isZh
                      ? '瀏覽器模式'
                      : 'Browser Only'
                    : hasConflict
                      ? isZh
                        ? 'Port 衝突'
                        : 'Port Conflict'
                      : isLiveRunning
                        ? activePortsLabel || (isZh ? '本機監聽中' : 'Live')
                        : isZh
                          ? '本機 Port'
                          : 'Live Ports'}
                </span>
              </button>
            );
          })()}

          <button
            type="button"
            onClick={() => exportStudioDialogRef.current?.showModal()}
            data-testid="btn-open-export-studio"
            title={
              isZh
                ? '將此 Feature 專案轉換為獨立可編譯執行的純 Java Spring Boot 專案（基底與 Feature 分離）'
                : 'Export this Feature as a standalone pure Java Spring Boot project (Base + Feature separated)'
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Package className="w-3.5 h-3.5 shrink-0" />
            <span>{isZh ? '匯出專案' : 'Export Code'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSyncWithDesigner((v) => !v)}
            title={
              isZh
                ? '啟用後，於「畫布設計」修改同名狀態機將即時套用至此專案模擬'
                : 'Live-apply edits from Designer Canvas for matching state machines'
            }
            className={`hidden 2xl:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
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

          <Link
            href="/showcase/project-simulator"
            data-testid="link-project-sim-showcase-toolbar"
            title={isZh ? '開啟「專案模擬」8 章即時渲染動畫導覽' : 'Open 8-chapter Project Simulator animated walkthrough'}
            className="hidden xl:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors whitespace-nowrap shrink-0"
          >
            <PlayCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{isZh ? '動畫導覽' : 'Tour'}</span>
          </Link>

          <span className="hidden 2xl:inline text-[11px] font-mono text-slate-400 tabular-nums px-1">
            {cfg.validationMode} · {lockCount}L
          </span>

          <button
            type="button"
            onClick={() => {
              session.resetSessionState();
              setManualSimResult(null);
              setLatestExternalExecution(null);
              syncMutationsToLiveServer(session, { action: 'reset-state' });
              setRevision((r) => r + 1);
            }}
            title={
              isZh
                ? '重設執行期交易實例、鎖、告警與流量日誌（保留已保存的歷史除錯紀錄）'
                : 'Reset runtime instances, locks, alerts & logs (preserves saved debug history)'
            }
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
        <div
          className={
            activeTab === 'api-flow'
              ? 'flex-1 flex min-w-0 min-h-0 overflow-hidden'
              : 'hidden'
          }
          aria-hidden={activeTab !== 'api-flow'}
        >
          <EntryApiFlowWorkspace
            key={sessionNonce}
            session={session}
            locale={locale}
            isActive={activeTab === 'api-flow'}
            activeExecution={activeExecution}
            activeSimResult={activeSimResult}
            historyEntries={historyEntries}
            selectedExecutionId={selectedExecutionId}
            historyHydrating={historyHydrating}
            pendingNewHistoryCount={pendingNewHistoryCount}
            externalStepJump={externalStepJump}
            livePortMap={livePortMap}
            focusedOpId={focusedEntryTarget?.opId}
            focusedMachineName={focusedEntryTarget?.machineName}
            focusedTargetNonce={focusedEntryTarget?.nonce}
            onExecutionComplete={(res) => {
              const entry = session.executionHistory.record(res);
              setManualSimResult(null);
              setSelectedExecutionId(entry.executionId);
              setPendingNewHistoryCount(0);
              setHistoryRevision((r) => r + 1);
            }}
            onSelectHistoryEntry={handleSelectHistoryEntry}
            onHistoryMutated={() => setHistoryRevision((r) => r + 1)}
            onDismissPendingNewHistory={() => setPendingNewHistoryCount(0)}
            onInspectExternalOp={(opId, ruleIndex) => {
              setFocusedMockOp({ opId, ruleIndex });
              setActiveTab('mocks');
            }}
            onInspectSourceFile={handleInspectSourceFile}
            onStateMutated={bumpState}
          />
        </div>

        {activeTab === 'mocks' && (
          <ExternalMockServerPanel
            key={focusedMockOp ? `${focusedMockOp.opId}:${focusedMockOp.ruleIndex ?? ''}` : 'mocks'}
            session={session}
            locale={locale}
            focusedOpId={focusedMockOp?.opId}
            focusedRuleIndex={focusedMockOp?.ruleIndex}
            livePortMap={livePortMap}
            onInspectSourceFile={handleInspectSourceFile}
            onStateMutated={bumpState}
          />
        )}

        {activeTab === 'scenarios' && (
          <ProjectScenariosPanel
            session={session}
            locale={locale}
            onReplayExecutionOnCanvas={(exec) => {
              const entry = session.executionHistory.record(exec);
              setManualSimResult(null);
              setSelectedExecutionId(entry.executionId);
              setPendingNewHistoryCount(0);
              setHistoryRevision((r) => r + 1);
              setActiveTab('api-flow');
            }}
            onInspectSourceFile={handleInspectSourceFile}
            onStateMutated={bumpState}
          />
        )}

        {activeTab === 'audit' && (
          <ProjectAuditPanel
            session={session}
            locale={locale}
            onReplaySimulationOnCanvas={(sim, meta) => {
              const matched =
                (meta?.instanceId
                  ? session.executionHistory.findByInstanceId(meta.instanceId)
                  : undefined) ??
                (meta?.businessKey
                  ? session.executionHistory.findByBusinessKey(meta.businessKey)
                  : undefined);
              if (matched) {
                setManualSimResult(null);
                setSelectedExecutionId(matched.executionId);
              } else {
                setSelectedExecutionId(null);
                setManualSimResult(sim);
              }
              setActiveTab('api-flow');
            }}
            onInspectSourceFile={handleInspectSourceFile}
            onStateMutated={bumpState}
          />
        )}

        {activeTab === 'validator' && validationReport && (
          <ProjectValidatorPanel
            session={session}
            report={validationReport}
            locale={locale}
            focusedFilePath={focusedValidatorFile?.path}
            focusedFileNonce={focusedValidatorFile?.nonce}
            onNavigateToUsage={handleNavigateToUsage}
            onOpenExportStudio={() => exportStudioDialogRef.current?.showModal()}
            onStateMutated={bumpState}
          />
        )}
      </div>

      {/* Pure Java Spring Boot Project Export Studio Dialog */}
      <ProjectExportStudioDialog
        key={session.bundle.feature.id}
        dialogRef={exportStudioDialogRef}
        session={session}
        locale={locale}
        isStaticExport={IS_STATIC_EXPORT}
      />

      {/* Live Local HTTP Server Control Dialog */}
      <LiveServerControlDialog
        dialogRef={liveServerDialogRef}
        locale={locale}
        session={session}
        supported={liveServerSupported}
        isStaticExport={IS_STATIC_EXPORT}
        busy={liveBusy}
        error={liveError}
        liveStatus={liveStatus}
        plannedListeners={plannedListeners}
        portOverrides={portOverrides}
        latestExternalExecution={latestExternalExecution}
        onChangePortOverride={(specPort, nextPort) => {
          setPortOverrides((prev) => {
            const copy = { ...prev };
            if (nextPort === null) delete copy[specPort];
            else copy[specPort] = nextPort;
            return copy;
          });
        }}
        onStart={handleStartLiveServers}
        onStop={handleStopLiveServers}
        onReplayExecution={(exec) => {
          const entry = session.executionHistory.record(exec);
          setManualSimResult(null);
          setSelectedExecutionId(entry.executionId);
          setPendingNewHistoryCount(0);
          setHistoryRevision((r) => r + 1);
          setActiveTab('api-flow');
        }}
        onInspectSourceFile={(filePath) => {
          liveServerDialogRef.current?.close();
          handleInspectSourceFile(filePath);
        }}
      />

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
            <div className="pl-6 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
              {session.bundle.mockPluginFiles.length > 0 ? (
                session.bundle.mockPluginFiles.map((pf) => (
                  <DataSourceChip
                    key={pf.file}
                    locale={locale}
                    path={pf.file}
                    onInspectFile={(p) => {
                      settingsDialogRef.current?.close();
                      handleInspectSourceFile(p);
                    }}
                  />
                ))
              ) : (
                <span className="italic text-[10px]">
                  {isZh ? '此專案未偵測到 services/*.mock.js 插件檔' : 'No services/*.mock.js files detected in this project'}
                </span>
              )}
            </div>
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
