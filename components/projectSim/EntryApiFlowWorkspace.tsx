'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  StepBack,
  StepForward,
  RotateCcw,
  Dice5,
  Copy,
  Check,
  Code2,
  FormInput,
  Compass,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronRight,
  Zap,
  Globe,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Loader2,
  Plus,
  Trash2,
  PanelLeftClose,
  PanelLeftOpen,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type { SagaGraph, SimulationResult, SimulationStep } from '@/lib/saga/types';
import { makeScopedNodeKey } from '@/lib/saga/simulator';
import SagaCanvas, { type CanvasFocusRequest } from '@/components/designer/SagaCanvas';
import SubMachineBreadcrumb from '@/components/designer/SubMachineBreadcrumb';
import SimulationDebugDock from '@/components/designer/SimulationDebugDock';
import type { ProjectSimulatorSession } from '@/lib/projectSim/projectSession';
import {
  buildOperationSampleRequest,
  extractOperationFieldDescriptors,
} from '@/lib/projectSim/openApiValidator';
import { buildCurlSnippet } from '@/lib/projectSim/mockServer';
import {
  DEFAULT_LIVE_ENTRY_PORT,
  joinOpenApiPath,
  parseOperationServerTarget,
} from '@/lib/projectSim/liveServerPlanner';
import { resolveOperationPath } from '@/lib/projectSim/entryGateway';
import { nextScenarioSeq } from '@/lib/projectSim/scenarioRunner';
import type {
  EntryExecutionResponse,
  LoadedOpenApiOperation,
  ScenarioDefinition,
  TrafficLogEntry,
} from '@/lib/projectSim/types';
import DataSourceChip from './DataSourceChip';

interface EntryApiFlowWorkspaceProps {
  session: ProjectSimulatorSession;
  locale: Locale;
  isActive?: boolean;
  activeExecution: EntryExecutionResponse | null;
  activeSimResult: SimulationResult | null;
  livePortMap?: Record<number, number>;
  focusedOpId?: string;
  focusedMachineName?: string;
  focusedTargetNonce?: number;
  onExecutionComplete: (res: EntryExecutionResponse) => void;
  onInspectExternalOp: (opId: string, ruleIndex?: number | null) => void;
  onInspectSourceFile?: (filePath: string) => void;
  onStateMutated: () => void;
}

const HTTP_METHOD_BADGE: Record<string, string> = {
  GET: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  POST: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300',
  PUT: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  PATCH: 'bg-violet-100 text-violet-800 dark:bg-violet-950/70 dark:text-violet-300',
  DELETE: 'bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-300',
};

function httpStatusBadgeClass(code: number): string {
  if (code >= 200 && code < 300) {
    return code === 202
      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
  }
  if (code >= 400 && code < 500) {
    return 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300';
  }
  return 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300';
}

export default function EntryApiFlowWorkspace({
  session,
  locale,
  isActive = true,
  activeExecution,
  activeSimResult,
  livePortMap,
  focusedOpId,
  focusedMachineName,
  focusedTargetNonce,
  onExecutionComplete,
  onInspectExternalOp,
  onInspectSourceFile,
  onStateMutated,
}: EntryApiFlowWorkspaceProps) {
  const isZh = locale === 'zh-TW';
  const internalOps = session.getEffectiveEntryOps();
  const machineGraphs = session.getEffectiveMachineGraphs();
  const availableMachineNames = useMemo(() => Object.keys(machineGraphs), [machineGraphs]);
  const availableMachineNameSet = useMemo(
    () => new Set(availableMachineNames),
    [availableMachineNames]
  );

  const resolveBusinessKeyField = (
    op: LoadedOpenApiOperation | undefined,
    payloadObj?: Record<string, unknown>
  ): string => {
    if (op?.businessKeyField) return op.businessKeyField;
    if (session.bundle.feature.businessKeyField) return session.bundle.feature.businessKeyField;
    const candidates = [
      ...(session.bundle.feature.businessKeyFields ?? []),
      'businessKey',
      'sequenceNumber',
      'requestId',
      'orderId',
      'bookingId',
      'transactionId',
      'id',
    ];
    if (payloadObj) {
      for (const c of candidates) {
        if (c in payloadObj) return c;
      }
    }
    return candidates[0] || 'businessKey';
  };

  const buildInitialFormForOp = (op: LoadedOpenApiOperation | undefined, lastBizKey?: string) => {
    if (!op) {
      return { pathParams: {}, queryParams: {}, body: {} as Record<string, unknown> };
    }
    const sample = buildOperationSampleRequest(op);
    const bkField = resolveBusinessKeyField(op, sample.body);
    if (op.queryMode !== 'by-business-key' && bkField in sample.body) {
      sample.body[bkField] = nextScenarioSeq('SEQAPI');
    } else if (op.queryMode === 'by-business-key' && lastBizKey) {
      const pathKeys = Object.keys(sample.pathParams);
      const paramName =
        op.businessKeyParam ||
        (pathKeys.includes(bkField) ? bkField : pathKeys[pathKeys.length - 1]) ||
        bkField;
      sample.pathParams[paramName] = lastBizKey;
    }
    return sample;
  };

  const [selectedOpId, setSelectedOpId] = useState<string>(
    internalOps[0]?.opId ?? ''
  );
  const selectedOp: LoadedOpenApiOperation | undefined = useMemo(
    () => internalOps.find((o) => o.opId === selectedOpId) ?? internalOps[0],
    [internalOps, selectedOpId]
  );

  const initialSample = useMemo(
    () => buildInitialFormForOp(internalOps[0]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session]
  );

  const [editorMode, setEditorMode] = useState<'form' | 'json'>('form');
  const [pathParams, setPathParams] = useState<Record<string, string>>(initialSample.pathParams);
  const [queryParams, setQueryParams] = useState<Record<string, string>>(initialSample.queryParams);
  const [bodyObj, setBodyObj] = useState<Record<string, unknown>>(initialSample.body);
  const [bodyText, setBodyText] = useState<string>(() =>
    JSON.stringify(initialSample.body, null, 2)
  );
  const [bodyJsonError, setBodyJsonError] = useState<string | null>(null);
  const [nestedFieldDrafts, setNestedFieldDrafts] = useState<Record<string, string>>({});
  const [customHeaders, setCustomHeaders] = useState<Array<{ key: string; value: string }>>([]);
  const [correlationIdHeader, setCorrelationIdHeader] = useState<string>('');
  const [idempotencyMode, setIdempotencyMode] = useState<'default' | 'unique' | 'replay'>('default');
  const [crashAtNode, setCrashAtNode] = useState<string>('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [curlShell, setCurlShell] = useState<'bash' | 'cmd' | 'powershell'>('bash');
  const [showCurl, setShowCurl] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copiedResp, setCopiedResp] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);

  // Left panel visibility & resize state
  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [leftWidth, setLeftWidth] = useState(430);
  const resizingLeftRef = useRef<{ startX: number; startW: number } | null>(null);

  // Fullscreen states: right workspace (canvas + debug dock together) and optional dock-only fullscreen
  const [workspaceFullscreen, setWorkspaceFullscreen] = useState(false);
  const [dockFullscreen, setDockFullscreen] = useState(false);

  useEffect(() => {
    if (!isActive || (!workspaceFullscreen && !dockFullscreen)) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (dockFullscreen) {
          setDockFullscreen(false);
        } else {
          setWorkspaceFullscreen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, workspaceFullscreen, dockFullscreen]);

  // Canvas navigation & simulation playback state
  const [navStack, setNavStack] = useState<Array<{ machineName: string; viaNodeName?: string }>>(() =>
    session.bundle.rootMachineName ? [{ machineName: session.bundle.rootMachineName }] : []
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<CanvasFocusRequest | null>(null);
  const [stepSelection, setStepSelection] = useState<{
    sim: SimulationResult | null;
    idx: number | null;
  }>({ sim: null, idx: null });
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState<0.5 | 1 | 2>(1);
  const [autoFollow, setAutoFollow] = useState(true);
  const [dimUnvisited, setDimUnvisited] = useState(true);
  const [dockOpen, setDockOpen] = useState(true);
  const [dockHeight, setDockHeight] = useState(235);
  const resizingDockRef = useRef<{ startY: number; startH: number } | null>(null);

  const fieldDescriptors = useMemo(
    () => (selectedOp ? extractOperationFieldDescriptors(selectedOp) : []),
    [selectedOp]
  );

  const activeStepIdx: number | null =
    activeSimResult && activeSimResult.steps.length > 0
      ? stepSelection.sim === activeSimResult && stepSelection.idx !== null
        ? Math.max(0, Math.min(activeSimResult.steps.length - 1, stepSelection.idx))
        : activeSimResult.steps.length - 1
      : null;

  const selectStepWithFollow = (idx: number) => {
    if (!activeSimResult || activeSimResult.steps.length === 0) return;
    const clamped = Math.max(0, Math.min(activeSimResult.steps.length - 1, idx));
    setStepSelection({ sim: activeSimResult, idx: clamped });
    if (autoFollow) {
      const step = activeSimResult.steps[clamped];
      if (step) {
        const stack = step.callStack.map((f) => ({
          machineName: f.machineName,
          viaNodeName: f.viaNodeName,
        }));
        if (stack.length > 0 && machineGraphs[stack[stack.length - 1].machineName]) {
          setNavStack(stack);
          setSelectedNodeId(step.targetNodeId);
        }
      }
    }
  };

  const handleSelectEntryOp = (nextOpId: string) => {
    setSelectedOpId(nextOpId);
    const nextOp = internalOps.find((o) => o.opId === nextOpId);
    const sample = buildInitialFormForOp(nextOp, activeExecution?.businessKey);
    setPathParams(sample.pathParams);
    setQueryParams(sample.queryParams);
    setBodyObj(sample.body);
    setBodyText(JSON.stringify(sample.body, null, 2));
    setBodyJsonError(null);
    setNestedFieldDrafts({});
  };

  // Sync root machine view when an external simulation replay is loaded from another tab
  const [prevActiveSimResult, setPrevActiveSimResult] =
    useState<SimulationResult | null>(activeSimResult);
  if (activeSimResult !== prevActiveSimResult) {
    setPrevActiveSimResult(activeSimResult);
    if (isPlaying) {
      setIsPlaying(false);
    }
    if (
      activeSimResult?.rootMachineName &&
      machineGraphs[activeSimResult.rootMachineName]
    ) {
      const curName = navStack[navStack.length - 1]?.machineName;
      if (navStack.length !== 1 || curName !== activeSimResult.rootMachineName) {
        setNavStack([{ machineName: activeSimResult.rootMachineName }]);
      }
    }
  }

  // Pause playback when leaving the API & Flow tab
  const [prevIsActive, setPrevIsActive] = useState<boolean>(isActive);
  if (isActive !== prevIsActive) {
    setPrevIsActive(isActive);
    if (!isActive && isPlaying) {
      setIsPlaying(false);
    }
  }

  // Auto-play timer (automatically paused while tab is hidden)
  useEffect(() => {
    if (!isActive || !isPlaying || !activeSimResult || activeSimResult.steps.length === 0) return;
    const intervalMs = Math.round(700 / playSpeed);
    const timer = window.setInterval(() => {
      setStepSelection((prev) => {
        const cur = prev.sim === activeSimResult && prev.idx !== null ? prev.idx : -1;
        if (cur >= activeSimResult.steps.length - 1) {
          setIsPlaying(false);
          return { sim: activeSimResult, idx: cur };
        }
        const nextIdx = cur + 1;
        if (autoFollow) {
          const step = activeSimResult.steps[nextIdx];
          if (step) {
            const stack = step.callStack.map((f) => ({
              machineName: f.machineName,
              viaNodeName: f.viaNodeName,
            }));
            if (stack.length > 0 && machineGraphs[stack[stack.length - 1].machineName]) {
              setNavStack(stack);
              setSelectedNodeId(step.targetNodeId);
            }
          }
        }
        return { sim: activeSimResult, idx: nextIdx };
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isActive, isPlaying, playSpeed, activeSimResult, autoFollow, machineGraphs]);

  const activeMachineName =
    navStack[navStack.length - 1]?.machineName ??
    session.bundle.rootMachineName ??
    availableMachineNames[0] ??
    '';
  const activeGraph: SagaGraph | undefined = machineGraphs[activeMachineName];

  const stateLangFileById = useMemo(
    () => new Map(session.bundle.stateLangs.map((s) => [s.id, s])),
    [session.bundle.stateLangs]
  );
  const activeMachineEntry = activeMachineName ? stateLangFileById.get(activeMachineName) : undefined;
  const activeMachineOverridden = Boolean(
    activeMachineName && session.getDesignerOverriddenMachineNames().includes(activeMachineName)
  );
  const selectedOpWorkflowEntry = selectedOp?.workflowId
    ? stateLangFileById.get(selectedOp.workflowId)
    : undefined;

  // Respond to reverse jumps from Contract Diagnostics ("用到哪裡 -> 前往查看")
  useEffect(() => {
    if (!focusedTargetNonce) return;
    const raf = window.requestAnimationFrame(() => {
      if (focusedOpId && internalOps.some((o) => o.opId === focusedOpId)) {
        handleSelectEntryOp(focusedOpId);
      }
      if (focusedMachineName && machineGraphs[focusedMachineName]) {
        setNavStack([{ machineName: focusedMachineName }]);
      }
    });
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedOpId, focusedMachineName, focusedTargetNonce]);

  // Collect all selectable crash-injection targets across project machines
  const crashTargetOptions = useMemo(() => {
    const list: Array<{ key: string; label: string }> = [];
    for (const [mName, g] of Object.entries(machineGraphs)) {
      for (const n of g.nodes) {
        if (n.type === 'ServiceTask' || n.type === 'SubStateMachine' || n.type === 'ScriptTask') {
          list.push({
            key: makeScopedNodeKey(mName, n.id),
            label: `${mName} :: ${n.name}`,
          });
        }
      }
    }
    return list;
  }, [machineGraphs]);

  // Quick Fill presets from scenarios.yaml / synthesized sentinels
  const quickPresets = useMemo(() => {
    return session.scenarios.slice(0, 10);
  }, [session.scenarios]);

  const applyQuickPreset = (sc: ScenarioDefinition) => {
    const mainStep =
      sc.steps.find((s) => s.role === 'main' && s.type === 'http') ??
      sc.steps.find((s) => s.type === 'http');
    if (!mainStep) return;

    const targetOp =
      internalOps.find((o) => o.opId === (mainStep.operationId ?? session.scenarioDefaults.entryOperationId)) ??
      internalOps.find((o) => o.queryMode !== 'by-business-key');
    if (!targetOp) return;
    if (targetOp.opId !== selectedOp?.opId) {
      setSelectedOpId(targetOp.opId);
    }

    const base = structuredClone(session.scenarioDefaults.basePayload ?? {});
    const merged: Record<string, unknown> = { ...base };
    for (const [k, v] of Object.entries(mainStep.payload ?? {})) {
      if (v === '__UNSET__') {
        delete merged[k];
      } else if (typeof v === 'string' && v.includes('{{')) {
        // Fill template with last executed businessKey for reference/original fields, or fresh key otherwise
        if (/(^orig|^original|^target|^ref)/i.test(k) && activeExecution?.businessKey) {
          merged[k] = activeExecution.businessKey;
        } else {
          merged[k] = nextScenarioSeq('SEQPRE');
        }
      } else {
        merged[k] = v;
      }
    }
    const bkField = resolveBusinessKeyField(targetOp, merged);
    const shouldEnsureBk =
      Boolean(targetOp.businessKeyField || session.bundle.feature.businessKeyField) ||
      bkField in merged;
    if (shouldEnsureBk && (!merged[bkField] || String(merged[bkField]).includes('{{'))) {
      merged[bkField] = nextScenarioSeq('SEQPRE');
    }

    const nextPathParams: Record<string, string> = {
      ...(session.scenarioDefaults.pathParams ?? {}),
      ...(mainStep.pathParams ?? {}),
    };
    const nextQueryParams: Record<string, string> = {
      ...(mainStep.queryParams ?? {}),
    };
    setPathParams(nextPathParams);
    setQueryParams(nextQueryParams);
    setBodyObj(merged);
    setBodyText(JSON.stringify(merged, null, 2));
    setBodyJsonError(null);
    setNestedFieldDrafts({});
  };

  const handleRegenerateBizKey = () => {
    const bkField = resolveBusinessKeyField(selectedOp, bodyObj);
    const keyPrefix = bkField
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase()
      .slice(0, 6) || 'KEY';
    const fresh = nextScenarioSeq(keyPrefix);
    if (bkField in pathParams && !(bkField in bodyObj)) {
      setPathParams((p) => ({ ...p, [bkField]: fresh }));
      return;
    }
    const next = { ...bodyObj, [bkField]: fresh };
    setBodyObj(next);
    setBodyText(JSON.stringify(next, null, 2));
    setBodyJsonError(null);
  };

  const handleNestedFieldChange = (fieldName: string, rawJson: string) => {
    setNestedFieldDrafts((prev) => ({ ...prev, [fieldName]: rawJson }));
    try {
      const parsed = JSON.parse(rawJson);
      const next = { ...bodyObj, [fieldName]: parsed };
      setBodyObj(next);
      setBodyText(JSON.stringify(next, null, 2));
      setBodyJsonError(null);
    } catch {
      // Keep draft text until user finishes editing valid JSON
    }
  };

  const handleFormFieldChange = (fieldName: string, rawVal: string, fieldType: string, nullable?: boolean) => {
    let val: unknown = rawVal;
    if (nullable && rawVal === '') {
      val = null;
    } else if (fieldType === 'integer' || fieldType === 'number') {
      val = rawVal === '' ? '' : Number(rawVal);
    } else if (fieldType === 'boolean') {
      val = rawVal === 'true';
    }
    const next = { ...bodyObj, [fieldName]: val };
    setBodyObj(next);
    setBodyText(JSON.stringify(next, null, 2));
    setBodyJsonError(null);
  };

  const handleJsonChange = (text: string) => {
    setBodyText(text);
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        setBodyObj(parsed as Record<string, unknown>);
        setBodyJsonError(null);
      } else {
        setBodyJsonError(isZh ? '請求 Body 須為 JSON 物件' : 'Request body must be a JSON object');
      }
    } catch (err) {
      setBodyJsonError(err instanceof Error ? err.message : 'Invalid JSON');
    }
  };

  const handleExecuteRequest = async () => {
    if (!selectedOp || isExecuting) return;
    setIsExecuting(true);
    try {
      let parsedBody: unknown = undefined;
      let rawBodyText: string | undefined = undefined;
      if (selectedOp.queryMode !== 'by-business-key' && selectedOp.method !== 'GET') {
        rawBodyText = bodyText;
        try {
          parsedBody = JSON.parse(bodyText);
        } catch {
          parsedBody = undefined;
        }
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      for (const h of customHeaders) {
        const k = h.key.trim();
        if (k) headers[k] = h.value;
      }
      if (correlationIdHeader.trim()) {
        headers['X-Correlation-Id'] = correlationIdHeader.trim();
      }
      if (idempotencyMode === 'replay' || idempotencyMode === 'unique') {
        headers['X-Idempotency-Mode'] = idempotencyMode;
      }

      const res = await session.executeEntry({
        op: selectedOp,
        pathParams,
        queryParams,
        headers,
        body: parsedBody,
        rawBodyText,
        crashAtNode: crashAtNode || undefined,
        origin: 'entry-api',
      });
      setIsPlaying(false);
      if (res.simulationResult && res.simulationResult.steps.length > 0) {
        setStepSelection({
          sim: res.simulationResult,
          idx: res.simulationResult.steps.length - 1,
        });
        if (
          res.simulationResult.rootMachineName &&
          machineGraphs[res.simulationResult.rootMachineName]
        ) {
          setNavStack([{ machineName: res.simulationResult.rootMachineName }]);
        }
      }
      onExecutionComplete(res);
      onStateMutated();
    } finally {
      setIsExecuting(false);
    }
  };

  // Drag resize handlers
  const handleStartLeftResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    resizingLeftRef.current = { startX: e.clientX, startW: leftWidth };
    const onMove = (ev: PointerEvent) => {
      if (!resizingLeftRef.current) return;
      const delta = ev.clientX - resizingLeftRef.current.startX;
      setLeftWidth(Math.max(340, Math.min(680, resizingLeftRef.current.startW + delta)));
    };
    const onUp = () => {
      resizingLeftRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleStartDockResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    resizingDockRef.current = { startY: e.clientY, startH: dockHeight };
    const onMove = (ev: PointerEvent) => {
      if (!resizingDockRef.current) return;
      const delta = resizingDockRef.current.startY - ev.clientY;
      const maxH = workspaceFullscreen
        ? Math.max(440, Math.floor(window.innerHeight * 0.75))
        : 440;
      setDockHeight(Math.max(150, Math.min(maxH, resizingDockRef.current.startH + delta)));
    };
    const onUp = () => {
      resizingDockRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const curlPreview = useMemo(() => {
    if (!selectedOp) return '';
    const target = parseOperationServerTarget(selectedOp, DEFAULT_LIVE_ENTRY_PORT);
    const liveBoundPort = livePortMap?.[target.port];
    const baseUrl = liveBoundPort
      ? `http://localhost:${liveBoundPort}`
      : (selectedOp.spec?.servers as Array<{ url?: string }> | undefined)?.[0]?.url?.replace(
          /\/+$/,
          ''
        ) || `http://localhost:${target.port}`;
    const fullPath = liveBoundPort
      ? joinOpenApiPath(target.basePath, selectedOp.path)
      : selectedOp.path;
    const resolved = resolveOperationPath(fullPath, pathParams, queryParams);
    const headers: Record<string, string> = {};
    for (const h of customHeaders) {
      const k = h.key.trim();
      if (k) headers[k] = h.value;
    }
    if (correlationIdHeader.trim()) headers['X-Correlation-Id'] = correlationIdHeader.trim();
    if (idempotencyMode === 'replay' || idempotencyMode === 'unique') {
      headers['X-Idempotency-Mode'] = idempotencyMode;
    }
    return buildCurlSnippet(curlShell, {
      method: selectedOp.method,
      url: `${baseUrl}${resolved}`,
      headers,
      body: selectedOp.method === 'GET' ? undefined : bodyObj,
    });
  }, [
    selectedOp,
    livePortMap,
    pathParams,
    queryParams,
    customHeaders,
    correlationIdHeader,
    idempotencyMode,
    bodyObj,
    curlShell,
  ]);

  const handleFocusStepOnCanvas = (step: SimulationStep) => {
    if (dockFullscreen) {
      setDockFullscreen(false);
    }
    const stack = step.callStack.map((f) => ({
      machineName: f.machineName,
      viaNodeName: f.viaNodeName,
    }));
    if (stack.length > 0 && machineGraphs[stack[stack.length - 1].machineName]) {
      setNavStack(stack);
    }
    setSelectedNodeId(step.targetNodeId);
    setFocusRequest((prev) => ({
      kind: 'node',
      id: step.targetNodeId,
      forceCenter: true,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  };

  const noop = () => {};

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* LEFT PANE: Entry API Request Studio + Response Card (collapsible) */}
      {leftPanelOpen && (
        <>
          <aside
            id="entry-api-request-studio"
            style={{ width: leftWidth }}
            className="shrink-0 h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
          >
            {/* Endpoint Picker Header */}
            <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 min-w-0">
                  <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="truncate">
                    {isZh ? 'Entry API 入口請求工作台' : 'Entry API Request Studio'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {internalOps.length} {isZh ? '端點' : 'endpoints'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLeftPanelOpen(false)}
                    data-testid="btn-hide-entry-panel"
                    aria-controls="entry-api-request-studio"
                    aria-expanded={true}
                    aria-label={isZh ? '隱藏入口請求工作台' : 'Hide Entry API Request Studio'}
                    title={isZh ? '隱藏 Entry API 入口請求工作台' : 'Hide Entry API Request Studio'}
                    className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <PanelLeftClose className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

          {internalOps.length === 0 ? (
            <div className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
              {isZh
                ? '此專案未偵測到任何 Entry API 規格或 Saga 狀態機定義。'
                : 'No Entry API specs or Saga state machines found in this project.'}
            </div>
          ) : (
            <div className="space-y-1.5">
              {selectedOp?.isSyntheticDirect && (
                <div className="px-2.5 py-1.5 rounded-md bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900 text-[11px] text-sky-800 dark:text-sky-300">
                  {isZh
                    ? '未包含 specs/internal/*.yaml — 已自動切換為「直接工作流程入口」模式，載荷由狀態機變數推導產生。'
                    : 'No specs/internal/*.yaml — using auto-synthesized Direct Workflow Entrypoint inferred from state machine variables.'}
                </div>
              )}
              <select
                aria-label={isZh ? '選擇 Entry API 端點' : 'Select Entry API Endpoint'}
                value={selectedOp?.opId ?? ''}
                onChange={(e) => handleSelectEntryOp(e.target.value)}
                data-testid="select-entry-api-op"
                className="w-full h-8 px-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {internalOps.map((op) => (
                  <option key={op.opId} value={op.opId}>
                    {op.method} {op.path} ({op.opId})
                  </option>
                ))}
              </select>

              {selectedOp && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono font-semibold ${
                      HTTP_METHOD_BADGE[selectedOp.method] ?? 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {selectedOp.method}
                  </span>
                  {selectedOp.workflowId && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-mono">
                      workflow: {selectedOp.workflowId}
                    </span>
                  )}
                  {selectedOp.queryMode === 'by-business-key' ? (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-mono">
                      query-mode
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono">
                      key: {selectedOp.businessKeyMode ?? session.bundle.feature.businessKeyMode ?? 'allow'}
                    </span>
                  )}
                </div>
              )}

              {selectedOp && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  {selectedOp.isSyntheticDirect ? (
                    <DataSourceChip
                      locale={locale}
                      kind="synthetic"
                      prefix={isZh ? '入口規格' : 'Spec'}
                      label={isZh ? '自動合成 Direct 入口' : 'Auto Direct Entry'}
                      detail={
                        isZh
                          ? '未包含 specs/internal/*.yaml，由狀態機變數自動推導'
                          : 'No specs/internal/*.yaml; inferred from state machine variables'
                      }
                    />
                  ) : (
                    <DataSourceChip
                      locale={locale}
                      prefix={isZh ? '規格' : 'Spec'}
                      path={selectedOp.specFile}
                      onInspectFile={onInspectSourceFile}
                    />
                  )}
                  {selectedOpWorkflowEntry && (
                    <DataSourceChip
                      locale={locale}
                      prefix={isZh ? '流程' : 'Saga'}
                      path={selectedOpWorkflowEntry.file}
                      compact
                      onInspectFile={onInspectSourceFile}
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Scrollable Request Builder + Response Inspector */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3.5">
          {selectedOp && (
            <>
              {/* Quick Fill Presets Strip */}
              {quickPresets.length > 0 && selectedOp.queryMode !== 'by-business-key' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <span className="font-medium shrink-0">
                        {isZh ? '快速帶入情境載荷' : 'Quick Fill Presets'}
                      </span>
                      {session.bundle.scenariosFile ? (
                        <DataSourceChip
                          locale={locale}
                          path={session.bundle.scenariosFile.path}
                          compact
                          onInspectFile={onInspectSourceFile}
                        />
                      ) : (
                        <DataSourceChip
                          locale={locale}
                          kind="synthetic"
                          label={isZh ? '_mocks 哨兵合成' : 'Mock Sentinels'}
                        />
                      )}
                    </span>
                      <button
                        type="button"
                        onClick={handleRegenerateBizKey}
                        title={isZh ? '重新產生唯一業務鍵' : 'Generate new unique business key'}
                        className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        <Dice5 className="w-3 h-3" />
                        <span>{isZh ? '換新業務鍵' : 'New Key'}</span>
                      </button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {quickPresets.map((sc) => (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => applyQuickPreset(sc)}
                        title={sc.name}
                        className="px-2 py-0.5 text-[11px] font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:border-blue-400 dark:hover:border-blue-500 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        {sc.id}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Path & Query Parameters */}
              {fieldDescriptors.some((f) => f.in === 'path' || f.in === 'query') && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {isZh ? '路徑與查詢參數 (Path / Query)' : 'Path & Query Parameters'}
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {fieldDescriptors
                      .filter((f) => f.in === 'path' || f.in === 'query')
                      .map((f) => {
                        const val = f.in === 'path' ? (pathParams[f.name] ?? '') : (queryParams[f.name] ?? '');
                        return (
                          <label key={`${f.in}-${f.name}`} className="block space-y-0.5">
                            <span className="flex items-center justify-between text-[11px]">
                              <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
                                {f.name}
                                {f.required && <span className="text-red-500 ml-0.5">*</span>}
                              </span>
                              <span className="text-[10px] font-mono uppercase text-slate-400">
                                {f.in}
                              </span>
                            </span>
                            <input
                              type="text"
                              value={val}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                if (f.in === 'path') {
                                  setPathParams((p) => ({ ...p, [f.name]: nextVal }));
                                } else {
                                  setQueryParams((q) => ({ ...q, [f.name]: nextVal }));
                                }
                              }}
                              placeholder={f.description || String(f.example ?? '')}
                              className="w-full h-7 px-2 text-xs font-mono bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                            />
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* Request Body (Form / JSON dual mode) */}
              {selectedOp.queryMode !== 'by-business-key' && selectedOp.method !== 'GET' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 min-w-0">
                      <span>{isZh ? '請求載荷 (Request Body)' : 'Request Body'}</span>
                      {!selectedOp.isSyntheticDirect ? (
                        <DataSourceChip
                          locale={locale}
                          prefix="Schema"
                          path={selectedOp.specFile}
                          compact
                          onInspectFile={onInspectSourceFile}
                        />
                      ) : selectedOpWorkflowEntry ? (
                        <DataSourceChip
                          locale={locale}
                          kind="synthetic"
                          label={isZh ? `推導自 ${selectedOpWorkflowEntry.id}` : `Inferred from ${selectedOpWorkflowEntry.id}`}
                        />
                      ) : null}
                    </span>
                    <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                      <button
                        type="button"
                        onClick={() => setEditorMode('form')}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                          editorMode === 'form'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <FormInput className="w-3 h-3" />
                        <span>{isZh ? '表單' : 'Form'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditorMode('json')}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                          editorMode === 'json'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <Code2 className="w-3 h-3" />
                        <span>JSON</span>
                      </button>
                    </div>
                  </div>

                  {editorMode === 'form' && fieldDescriptors.some((f) => f.in === 'body') ? (
                    <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
                      {fieldDescriptors
                        .filter((f) => f.in === 'body')
                        .map((f) => {
                          const rawVal = bodyObj[f.name];
                          const isNested =
                            f.type === 'object' ||
                            f.type === 'array' ||
                            (rawVal !== null && typeof rawVal === 'object');
                          const strVal =
                            rawVal === null || rawVal === undefined
                              ? ''
                              : isNested
                                ? (nestedFieldDrafts[f.name] ?? JSON.stringify(rawVal, null, 2))
                                : String(rawVal);
                          const isWide =
                            isNested ||
                            f.name.toLowerCase().includes('sequence') ||
                            f.name.toLowerCase().includes('description') ||
                            f.name.toLowerCase().includes('message');
                          return (
                            <label
                              key={f.name}
                              className={`block space-y-0.5 ${isWide ? 'col-span-2' : ''}`}
                              title={f.description || f.pattern || ''}
                            >
                              <span className="flex items-center justify-between text-[11px]">
                                <span className="font-mono text-slate-700 dark:text-slate-200 truncate">
                                  {f.name}
                                  {f.required && <span className="text-red-500 ml-0.5">*</span>}
                                </span>
                                {isNested ? (
                                  <span className="text-[10px] font-mono text-slate-400">
                                    JSON {f.type}
                                  </span>
                                ) : f.pattern ? (
                                  <span className="text-[10px] font-mono text-slate-400 truncate max-w-[90px]">
                                    {f.pattern}
                                  </span>
                                ) : null}
                              </span>
                              {isNested ? (
                                <textarea
                                  rows={3}
                                  spellCheck={false}
                                  value={strVal}
                                  onChange={(e) => handleNestedFieldChange(f.name, e.target.value)}
                                  className="w-full p-1.5 text-xs font-mono bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                                />
                              ) : f.enum && f.enum.length > 0 ? (
                                <select
                                  value={strVal}
                                  onChange={(e) =>
                                    handleFormFieldChange(f.name, e.target.value, f.type, f.nullable)
                                  }
                                  className="w-full h-7 px-1.5 text-xs font-mono bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                                >
                                  {f.enum.map((opt) => (
                                    <option key={String(opt)} value={String(opt)}>
                                      {String(opt)}
                                    </option>
                                  ))}
                                </select>
                              ) : f.type === 'boolean' ? (
                                <select
                                  value={strVal || 'true'}
                                  onChange={(e) =>
                                    handleFormFieldChange(f.name, e.target.value, 'boolean', f.nullable)
                                  }
                                  className="w-full h-7 px-1.5 text-xs font-mono bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                                >
                                  <option value="true">true</option>
                                  <option value="false">false</option>
                                </select>
                              ) : (
                                <input
                                  type="text"
                                  value={strVal}
                                  onChange={(e) =>
                                    handleFormFieldChange(f.name, e.target.value, f.type, f.nullable)
                                  }
                                  placeholder={f.nullable ? 'null' : String(f.example ?? '')}
                                  className="w-full h-7 px-2 text-xs font-mono bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                                />
                              )}
                            </label>
                          );
                        })}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <textarea
                        rows={9}
                        spellCheck={false}
                        value={bodyText}
                        onChange={(e) => handleJsonChange(e.target.value)}
                        className="w-full p-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600"
                      />
                      {bodyJsonError && (
                        <p className="text-[11px] text-red-600 dark:text-red-400 font-mono">
                          {bodyJsonError}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Collapsible Advanced Options (Headers + Crash Injection) */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => setAdvancedOpen((v) => !v)}
                  className="w-full px-2.5 py-1.5 flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-950/50 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    {advancedOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isZh ? '進階標頭與 Crash 故障注入' : 'Headers & Crash Injection'}
                    </span>
                  </span>
                  {crashAtNode && (
                    <span className="text-[10px] font-mono text-amber-700 dark:text-amber-400">
                      ⚡ Crash armed
                    </span>
                  )}
                </button>
                {advancedOpen && (
                  <div className="p-2.5 space-y-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-0.5">
                        <span className="text-[11px] font-mono text-slate-500">X-Correlation-Id</span>
                        <input
                          type="text"
                          value={correlationIdHeader}
                          onChange={(e) => setCorrelationIdHeader(e.target.value)}
                          placeholder={isZh ? '自動產生' : 'Auto-generated'}
                          className="w-full h-7 px-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                        />
                      </label>
                      <label className="block space-y-0.5">
                        <span className="text-[11px] font-mono text-slate-500">X-Idempotency-Mode</span>
                        <select
                          value={idempotencyMode}
                          onChange={(e) =>
                            setIdempotencyMode(e.target.value as 'default' | 'unique' | 'replay')
                          }
                          className="w-full h-7 px-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                        >
                          <option value="default">
                            default ({selectedOp.businessKeyMode ?? session.bundle.feature.businessKeyMode ?? 'allow'})
                          </option>
                          <option value="unique">unique (409 on duplicate key)</option>
                          <option value="replay">replay (Idempotent Replay)</option>
                        </select>
                      </label>
                    </div>
                    {/* Custom HTTP Headers */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          {isZh ? '自訂 HTTP 標頭 (Custom Headers)' : 'Custom HTTP Headers'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCustomHeaders((prev) => [...prev, { key: '', value: '' }])
                          }
                          className="inline-flex items-center gap-0.5 text-[11px] text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{isZh ? '新增標頭' : 'Add'}</span>
                        </button>
                      </div>
                      {customHeaders.map((hdr, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={hdr.key}
                            onChange={(e) => {
                              const nextKey = e.target.value;
                              setCustomHeaders((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, key: nextKey } : item))
                              );
                            }}
                            placeholder="X-Tenant-Id"
                            className="w-1/2 h-6 px-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          />
                          <input
                            type="text"
                            value={hdr.value}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setCustomHeaders((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, value: nextVal } : item
                                )
                              );
                            }}
                            placeholder="value"
                            className="flex-1 h-6 px-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setCustomHeaders((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Remove header"
                            className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <label className="block space-y-0.5">
                      <span className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1">
                        <Zap className="w-3 h-3 text-amber-500" />
                        <span>{isZh ? '模擬崩潰節點（Crash Injection）' : 'Crash Injection Node'}</span>
                      </span>
                      <select
                        value={crashAtNode}
                        onChange={(e) => setCrashAtNode(e.target.value)}
                        className="w-full h-7 px-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                      >
                        <option value="">{isZh ? '（不注入崩潰 — 正常執行）' : '(None — run normally)'}</option>
                        {crashTargetOptions.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </div>

              {/* Primary Execute Action Row */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isExecuting}
                  onClick={handleExecuteRequest}
                  data-testid="btn-execute-entry-api"
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  {isExecuting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {selectedOp.queryMode === 'by-business-key'
                      ? isZh
                        ? '送出狀態查詢 (GET)'
                        : 'Send Status Query'
                      : isZh
                        ? '送出 Entry API 請求'
                        : 'Send Entry API Request'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCurl((v) => !v)}
                  className="px-2.5 py-2 text-xs font-mono text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                >
                  cURL
                </button>
              </div>

              {/* Optional cURL Preview */}
              {showCurl && (
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex gap-1 text-[11px]">
                      {(['bash', 'cmd', 'powershell'] as const).map((sh) => (
                        <button
                          key={sh}
                          type="button"
                          onClick={() => setCurlShell(sh)}
                          className={`px-1.5 py-0.5 rounded font-mono cursor-pointer ${
                            curlShell === sh
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          {sh}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(curlPreview);
                        setCopiedCurl(true);
                        setTimeout(() => setCopiedCurl(false), 1500);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-blue-700 dark:text-blue-400 cursor-pointer"
                    >
                      {copiedCurl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedCurl ? (isZh ? '已複製' : 'Copied') : isZh ? '複製' : 'Copy'}</span>
                    </button>
                  </div>
                  <pre className="text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-all max-h-32 overflow-y-auto">
                    {curlPreview}
                  </pre>
                </div>
              )}

              {/* HTTP Response Card */}
              {activeExecution && (
                <div
                  data-testid="entry-api-response-card"
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden"
                >
                  <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-slate-900">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        data-testid="entry-api-http-status"
                        className={`px-2 py-0.5 rounded font-mono text-xs font-bold tabular-nums ${httpStatusBadgeClass(
                          activeExecution.httpStatus
                        )}`}
                      >
                        HTTP {activeExecution.httpStatus}
                      </span>
                      <span className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {String(
                          (activeExecution.responseBody as Record<string, unknown> | undefined)
                            ?.finalStatus ?? ''
                        )}
                      </span>
                      {activeExecution.idempotentReplay && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                          REPLAY
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                      <span>{activeExecution.latencyMs}ms</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(
                            JSON.stringify(activeExecution.responseBody, null, 2)
                          );
                          setCopiedResp(true);
                          setTimeout(() => setCopiedResp(false), 1500);
                        }}
                        className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title={isZh ? '複製回應 JSON' : 'Copy Response JSON'}
                      >
                        {copiedResp ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      </button>
                    </div>
                  </div>

                  <div className="p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span>{activeExecution.operation.method} {activeExecution.operation.resolvedPath}</span>
                      <span>corr: {activeExecution.correlationId}</span>
                    </div>

                    <pre className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-800 dark:text-slate-200 overflow-x-auto max-h-56">
                      {JSON.stringify(activeExecution.responseBody, null, 2)}
                    </pre>

                    {/* SpringEL Parse / Evaluation Errors Summary */}
                    {activeSimResult?.spelErrors && activeSimResult.spelErrors.length > 0 && (
                      <div
                        data-testid="entry-api-spel-errors"
                        className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50/80 dark:bg-red-950/40 p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-red-800 dark:text-red-200">
                          <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                          <span>
                            {isZh
                              ? `偵測到 ${activeSimResult.spelErrors.length} 筆 SpringEL 解析／執行錯誤`
                              : `${activeSimResult.spelErrors.length} SpringEL Parse / Eval Error(s)`}
                          </span>
                        </div>
                        <div className="space-y-1.5 max-h-48 overflow-y-auto">
                          {activeSimResult.spelErrors.map((err, idx) => (
                            <button
                              key={`${err.stepNumber}-${err.path}-${idx}`}
                              type="button"
                              onClick={() => {
                                const stepIdx = activeSimResult.steps.findIndex(
                                  (s) => s.stepNumber === err.stepNumber
                                );
                                if (stepIdx >= 0) {
                                  setIsPlaying(false);
                                  selectStepWithFollow(stepIdx);
                                  setDockOpen(true);
                                }
                              }}
                              className="w-full text-left p-2 rounded bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/80 hover:border-red-400 transition-colors cursor-pointer space-y-0.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                                <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                  #{err.stepNumber} {err.nodeName} · {err.path}
                                </span>
                                <span className="px-1 py-0.2 rounded bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 text-[10px] font-bold shrink-0">
                                  {err.scope}
                                </span>
                              </div>
                              <div className="text-[11px] text-red-700 dark:text-red-300 break-words">
                                {err.message}
                              </div>
                              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                {err.expression}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Triggered External Mock Calls Summary */}
                    {activeExecution.externalTraffic.length > 0 && (
                      <div className="space-y-1 pt-1">
                        <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          {isZh
                            ? `觸發外部 Mock 呼叫 (${activeExecution.externalTraffic.length})`
                            : `External Mock Calls (${activeExecution.externalTraffic.length})`}
                        </div>
                        <div className="space-y-1">
                          {activeExecution.externalTraffic.map((log: TrafficLogEntry) => (
                            <button
                              key={log.id}
                              type="button"
                              onClick={() => onInspectExternalOp(log.opId, log.matchedRuleIndex)}
                              className="w-full px-2 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 text-left flex items-center justify-between gap-2 text-[11px] font-mono cursor-pointer transition-colors"
                            >
                              <span className="truncate text-slate-700 dark:text-slate-200">
                                {log.sagaStateName ? `${log.sagaStateName} → ` : ''}
                                {log.opId}
                              </span>
                              <span className="flex items-center gap-1.5 shrink-0">
                                <span
                                  className={`px-1.5 py-0.2 rounded font-semibold ${httpStatusBadgeClass(
                                    log.responseStatus
                                  )}`}
                                >
                                  {log.responseStatus}
                                </span>
                                {log.matchedRuleIndex !== null && (
                                  <span className="text-slate-400">R#{log.matchedRuleIndex + 1}</span>
                                )}
                                <ExternalLink className="w-3 h-3 text-slate-400" />
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </aside>

      {/* VERTICAL RESIZE HANDLE */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={isZh ? '調整左右面板寬度' : 'Resize panels'}
        onPointerDown={handleStartLeftResize}
        className="w-1.5 shrink-0 cursor-col-resize bg-transparent hover:bg-blue-500/40 transition-colors"
      />
        </>
      )}

      {/* RIGHT PANE: Live Saga Canvas + Playback Toolbar + Debug Dock (supports combined fullscreen) */}
      <div
        className={
          workspaceFullscreen
            ? 'fixed inset-0 z-50 flex flex-col bg-white dark:bg-slate-950 overflow-hidden'
            : 'flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden'
        }
      >
        {/* Canvas Top Control Strip */}
        <div className="h-10 px-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0 overflow-x-auto">
            {!leftPanelOpen && !workspaceFullscreen && (
              <button
                type="button"
                onClick={() => setLeftPanelOpen(true)}
                data-testid="btn-show-entry-panel"
                aria-controls="entry-api-request-studio"
                aria-expanded={false}
                aria-label={isZh ? '顯示入口請求工作台' : 'Show Entry API Request Studio'}
                title={isZh ? '顯示 Entry API 入口請求工作台' : 'Show Entry API Request Studio'}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <PanelLeftOpen className="w-3.5 h-3.5" />
                <span>{isZh ? '請求工作台' : 'Entry API'}</span>
              </button>
            )}
            {/* Quick machine tabs */}
            {availableMachineNames.length > 0 && (
              <div className="flex items-center gap-1">
                {availableMachineNames.map((mName) => {
                  const visitedCount = activeSimResult?.visitedByMachine[mName]?.nodeIds.length ?? 0;
                  const slEntry = stateLangFileById.get(mName);
                  return (
                    <button
                      key={mName}
                      type="button"
                      onClick={() => setNavStack([{ machineName: mName }])}
                      title={slEntry ? `${mName} (${slEntry.file})` : mName}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap ${
                        activeMachineName === mName
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold'
                          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {mName}
                      {visitedCount > 0 && (
                        <span className="ml-1 text-[10px] text-emerald-600 dark:text-emerald-400">
                          ●
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            {activeMachineEntry && (
              <div className="hidden xl:flex items-center gap-1 shrink-0">
                <DataSourceChip
                  locale={locale}
                  path={activeMachineEntry.file}
                  compact
                  detail={
                    activeMachineEntry.layoutFile
                      ? `${isZh ? '配對座標檔' : 'Paired layout'}: ${activeMachineEntry.layoutFile}`
                      : undefined
                  }
                  onInspectFile={onInspectSourceFile}
                />
                {activeMachineOverridden && (
                  <DataSourceChip
                    locale={locale}
                    kind="override"
                    label={isZh ? '畫布熱套用' : 'Live Canvas'}
                    detail={
                      isZh
                        ? '目前由「畫布設計」記憶體版本即時覆寫檔案定義'
                        : 'Overridden in-memory by Designer Canvas Live Sync'
                    }
                  />
                )}
              </div>
            )}
          </div>

          {/* Playback & Canvas Sync Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={!activeSimResult || activeSimResult.steps.length === 0}
              onClick={() => {
                if (!activeSimResult) return;
                if (
                  !isPlaying &&
                  (activeStepIdx === null || activeStepIdx >= activeSimResult.steps.length - 1)
                ) {
                  selectStepWithFollow(0);
                }
                setIsPlaying((p) => !p);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{isPlaying ? (isZh ? '暫停' : 'Pause') : isZh ? '回放' : 'Replay'}</span>
            </button>

            <select
              aria-label={isZh ? '播放速度' : 'Playback speed'}
              value={playSpeed}
              onChange={(e) => setPlaySpeed(Number(e.target.value) as 0.5 | 1 | 2)}
              className="h-6 px-1 text-[11px] font-mono bg-slate-100 dark:bg-slate-800 rounded border-0"
            >
              <option value={0.5}>0.5x</option>
              <option value={1}>1x</option>
              <option value={2}>2x</option>
            </select>

            <button
              type="button"
              disabled={!activeSimResult || (activeStepIdx ?? 0) <= 0}
              onClick={() => {
                setIsPlaying(false);
                selectStepWithFollow((activeStepIdx ?? 0) - 1);
              }}
              aria-label={isZh ? '上一步' : 'Step back'}
              className="p-1 rounded bg-slate-100 dark:bg-slate-800 disabled:opacity-35 cursor-pointer"
            >
              <StepBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={
                !activeSimResult ||
                (activeStepIdx ?? 0) >= activeSimResult.steps.length - 1
              }
              onClick={() => {
                setIsPlaying(false);
                selectStepWithFollow((activeStepIdx ?? -1) + 1);
              }}
              aria-label={isZh ? '下一步' : 'Step forward'}
              className="p-1 rounded bg-slate-100 dark:bg-slate-800 disabled:opacity-35 cursor-pointer"
            >
              <StepForward className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setAutoFollow((v) => !v)}
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded text-[11px] cursor-pointer ${
                autoFollow
                  ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-400 font-medium'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={isZh ? '自動跟隨進入子狀態機' : 'Auto-follow sub-machines'}
            >
              <Compass className="w-3 h-3" />
              <span className="hidden md:inline">{isZh ? '跟隨' : 'Follow'}</span>
            </button>

            <button
              type="button"
              onClick={() => setDimUnvisited((v) => !v)}
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded text-[11px] cursor-pointer ${
                dimUnvisited
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={isZh ? '淡化未經過節點' : 'Dim unvisited nodes'}
            >
              {dimUnvisited ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              <span className="hidden md:inline">{isZh ? '降噪' : 'Focus'}</span>
            </button>

            {activeSimResult && (
              <span className="inline-flex items-center gap-1 pl-1 text-[11px] font-mono">
                {activeSimResult.finalStatus === 'SU' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                ) : activeSimResult.finalStatus === 'UN' ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-red-500" />
                )}
                <span>{activeSimResult.finalStatus}</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => setWorkspaceFullscreen((v) => !v)}
              data-testid="btn-toggle-workspace-fullscreen"
              title={
                workspaceFullscreen
                  ? isZh
                    ? '退出全螢幕 (Esc)'
                    : 'Exit fullscreen (Esc)'
                  : isZh
                    ? '畫布與除錯區放大至全螢幕'
                    : 'Expand canvas & debugger to fullscreen'
              }
              aria-label={
                workspaceFullscreen
                  ? isZh
                    ? '退出全螢幕'
                    : 'Exit fullscreen'
                  : isZh
                    ? '畫布與除錯區放大至全螢幕'
                    : 'Expand canvas & debugger to fullscreen'
              }
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                workspaceFullscreen
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {workspaceFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{isZh ? '退出全螢幕' : 'Exit'}</span>
                </>
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Sub-Machine Breadcrumb (shown when drilled into child state machine) */}
        <SubMachineBreadcrumb
          navStack={navStack}
          locale={locale}
          onNavigateToIndex={(idx) => setNavStack((s) => s.slice(0, idx + 1))}
          onReturnToParent={() => setNavStack((s) => (s.length > 1 ? s.slice(0, -1) : s))}
        />

        {/* Live SagaCanvas */}
        <div className="flex-1 min-h-0 relative flex flex-col">
          {activeGraph ? (
            <SagaCanvas
              graph={activeGraph}
              activeMachineKey={`project-sim:${activeMachineName}`}
              availableMachineNames={availableMachineNameSet}
              selectedNodeId={selectedNodeId}
              selectedEdgeId={selectedEdgeId}
              focusRequest={focusRequest}
              mode="select"
              validationIssues={[]}
              simulationResult={activeSimResult}
              activeSimStepIndex={activeStepIdx}
              locale={locale}
              onSelectNode={(id) => {
                setSelectedNodeId(id);
                setSelectedEdgeId(null);
              }}
              onSelectEdge={(id) => {
                setSelectedEdgeId(id);
                setSelectedNodeId(null);
              }}
              onMoveNode={noop}
              onUpdateEdgeAnchor={noop}
              onDropNewNode={noop}
              onConnectNodes={noop}
              onQuickAppendNode={noop}
              onDeleteNode={noop}
              onChangeMode={noop}
              onOpenSubStateMachine={(viaNodeId) => {
                const viaNode = activeGraph.nodes.find((n) => n.id === viaNodeId);
                const targetName = viaNode?.stateMachineName?.trim();
                if (targetName && machineGraphs[targetName]) {
                  setNavStack((prev) => [
                    ...prev,
                    { machineName: targetName, viaNodeId, viaNodeName: viaNode?.name },
                  ]);
                }
              }}
              isSimulationMode
              simDimUnvisited={dimUnvisited}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              {isZh
                ? '此專案未載入任何 Saga 狀態機定義檔。'
                : 'No Saga state machine definitions loaded in this project.'}
            </div>
          )}
        </div>

        {/* Unified Bottom Debug Dock with External HTTP Calls Tab */}
        <SimulationDebugDock
          result={activeSimResult}
          activeStepIndex={activeStepIdx}
          open={dockOpen}
          height={dockHeight}
          isFullscreen={dockFullscreen}
          locale={locale}
          externalTrafficLogs={activeExecution?.externalTraffic}
          onInspectExternalOp={onInspectExternalOp}
          onToggleOpen={() => setDockOpen((v) => !v)}
          onToggleFullscreen={() => {
            if (dockFullscreen) {
              setDockFullscreen(false);
            } else {
              setDockOpen(true);
              setDockFullscreen(true);
            }
          }}
          onStartResize={handleStartDockResize}
          onSelectStep={(idx) => {
            setIsPlaying(false);
            selectStepWithFollow(idx);
          }}
          onStepPrev={() => {
            setIsPlaying(false);
            selectStepWithFollow((activeStepIdx ?? 0) - 1);
          }}
          onStepNext={() => {
            setIsPlaying(false);
            selectStepWithFollow((activeStepIdx ?? -1) + 1);
          }}
          onLocateStepInSource={handleFocusStepOnCanvas}
          onFocusStepOnCanvas={handleFocusStepOnCanvas}
        />
      </div>
    </div>
  );
}
