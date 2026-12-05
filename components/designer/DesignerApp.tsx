'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, ChevronLeft, ChevronRight, Layers, X } from 'lucide-react';
import {
  EdgeAnchorOverride,
  FileStorageMode,
  NODE_DIMENSIONS,
  NodeSimulationOverride,
  SagaEdge,
  SagaGraph,
  SagaMachineMeta,
  SagaNode,
  SeataEdgeType,
  SeataStateType,
  ScenarioMatrixReport,
  SimulationAssertion,
  SimulationResult,
  SimulationScenario,
  SimulationStep,
} from '@/lib/saga/types';
import { BUILTIN_SUB_MACHINES_JSON, SAGA_TEMPLATES } from '@/lib/saga/templates';
import {
  autoLayoutGraph,
  exportGraphToSvg,
  parseSeataJsonToGraph,
  renameStateInGraph,
  serializeGraphToSeataJson,
  START_NODE_ID,
} from '@/lib/saga/serializer';
import {
  parseSeataSourceToGraph,
  renameStateInYamlTemplate,
  serializeGraphToSeataYaml,
} from '@/lib/saga/yaml';
import {
  applyLayoutSidecarToGraph,
  buildSplitExportZip,
  collectReachableMachineNames,
  deriveLayoutFilename,
  extractLayoutSidecarFromGraph,
  parseLayoutSidecarSource,
  renameStateInLayoutYamlTemplate,
  serializeGraphToSplitJson,
  serializeGraphToSplitYaml,
} from '@/lib/saga/layoutSidecar';
import {
  commitActiveGraph,
  createWorkspaceFromTemplate,
  getActiveGraph,
  getActiveHistory,
  getActiveMachineName,
  getParentFrame,
  navigateToStackIndex,
  openSubStateMachine,
  redoActiveMachine,
  SubMachineWorkspaceState,
  undoActiveMachine,
  updateActiveGraphTransient,
} from '@/lib/saga/subMachines';
import { validateSagaGraph } from '@/lib/saga/validator';
import {
  applyImportedBundleToWorkspace,
  applyStandaloneLayoutsToWorkspace,
  ImportedBundleResult,
  ImportedSourceFile,
  parseSeataImportBundle,
} from '@/lib/saga/batchImport';
import { makeScopedNodeKey, runSagaSimulation } from '@/lib/saga/simulator';
import {
  buildDefaultScenariosForWorkspace,
  exportMatrixReportMarkdown,
  exportSingleSimulationMarkdown,
  inferInitialContextFromWorkspace,
  runScenarioMatrix,
} from '@/lib/saga/simulationScenarios';
import { Locale, UI_COPY } from '@/lib/saga/i18n';
import {
  parseDesignerLaunchParams,
  readStoredCanvasLocked,
  readStoredDarkMode,
  readStoredLocale,
  writeStoredCanvasLocked,
  writeStoredDarkMode,
  writeStoredLocale,
} from '@/lib/saga/uiPrefs';
import { AiLayoutStyle, formatAiLayoutDuration } from '@/lib/saga/aiLayout';
import {
  locateSelectionInSource,
  resolveSourceCursorToSelection,
  SourceCursorResolution,
  SourceLocateTarget,
} from '@/lib/saga/sourceLocator';
import {
  createHostBridge,
  HostBridgeClient,
  HostDiagnosticItem,
  parseInitialEmbedParams,
} from '@/lib/saga/hostBridge';
import {
  copyPngBlobToClipboard,
  copyTextToClipboard,
  downloadRawBlob,
  svgStringToPngBlob,
} from '@/lib/saga/diagramExportClient';
import TopHeader, { WorkspaceView } from './TopHeader';
import WorkspaceToolbar, { readSelectedImportFiles } from './WorkspaceToolbar';
import SubMachineBreadcrumb from './SubMachineBreadcrumb';
import ElementPalette, { InteractionMode } from './ElementPalette';
import SagaCanvas, { CanvasFocusRequest } from './SagaCanvas';
import PropertiesPanel from './PropertiesPanel';
import JsonEditorPanel, {
  SelectionSyncOrigin,
  SourceFormat,
} from './JsonEditorPanel';
import SimulationPanel, {
  SimPanelTab,
  SimPlaySpeed,
} from './SimulationPanel';
import SimulationDebugDock from './SimulationDebugDock';
import ValidationDrawer from './ValidationDrawer';
import AiLayoutModal from './AiLayoutModal';
import ProjectSimulatorView from '@/components/projectSim/ProjectSimulatorView';
import {
  RelationHighlightAnchor,
  RelationHighlightScope,
} from '@/lib/saga/relationHighlight';

const DEFAULT_SPLIT_PANEL_WIDTH = 480;
const MIN_SPLIT_PANEL_WIDTH = 340;
const MAX_SPLIT_PANEL_WIDTH = 780;
const SPLIT_WIDTH_STORAGE_KEY = 'seata_saga_split_panel_width';
const DEFAULT_SIM_PANEL_WIDTH = 432;
const MIN_SIM_PANEL_WIDTH = 360;
const MAX_SIM_PANEL_WIDTH = 680;
const SIM_WIDTH_STORAGE_KEY = 'seata_saga_sim_panel_width';
const DEFAULT_SIM_DOCK_HEIGHT = 240;
const MIN_SIM_DOCK_HEIGHT = 150;
const MAX_SIM_DOCK_HEIGHT = 420;
const SIM_CUSTOM_SCENARIOS_KEY = 'seata_saga_custom_scenarios_v1';
const DIAGRAM_HEADER_LEGEND_STORAGE_KEY = 'seata_saga_export_header_legend';
const RELATION_HIGHLIGHT_ENABLED_STORAGE_KEY = 'seata_saga_relation_highlight_enabled';
const RELATION_HIGHLIGHT_SCOPE_STORAGE_KEY = 'seata_saga_relation_highlight_scope';
const RELATION_FLOW_ANIMATED_STORAGE_KEY = 'seata_saga_relation_flow_animated';

function clampSplitPanelWidth(width: number): number {
  const viewportCap =
    typeof window !== 'undefined'
      ? Math.max(MIN_SPLIT_PANEL_WIDTH, Math.floor(window.innerWidth * 0.65))
      : MAX_SPLIT_PANEL_WIDTH;
  return Math.round(
    Math.min(Math.min(MAX_SPLIT_PANEL_WIDTH, viewportCap), Math.max(MIN_SPLIT_PANEL_WIDTH, width))
  );
}

function clampSimPanelWidth(width: number): number {
  const viewportCap =
    typeof window !== 'undefined'
      ? Math.max(MIN_SIM_PANEL_WIDTH, Math.floor(window.innerWidth * 0.55))
      : MAX_SIM_PANEL_WIDTH;
  return Math.round(
    Math.min(Math.min(MAX_SIM_PANEL_WIDTH, viewportCap), Math.max(MIN_SIM_PANEL_WIDTH, width))
  );
}

function clampSimDockHeight(height: number): number {
  const viewportCap =
    typeof window !== 'undefined'
      ? Math.max(MIN_SIM_DOCK_HEIGHT, Math.floor(window.innerHeight * 0.52))
      : MAX_SIM_DOCK_HEIGHT;
  return Math.round(
    Math.min(Math.min(MAX_SIM_DOCK_HEIGHT, viewportCap), Math.max(MIN_SIM_DOCK_HEIGHT, height))
  );
}

function generateUniqueStateName(
  nodes: SagaNode[],
  base: string
): string {
  const existing = new Set(nodes.map((n) => n.name));
  if (!existing.has(base)) return base;
  let counter = 1;
  while (existing.has(`${base}${counter}`)) {
    counter += 1;
  }
  return `${base}${counter}`;
}

function createDefaultNode(
  type: SeataStateType,
  nodes: SagaNode[],
  x: number,
  y: number,
  asCompensation = false
): SagaNode {
  const dim = NODE_DIMENSIONS[type];
  if (type === 'StartState') {
    return {
      id: START_NODE_ID,
      name: 'Start',
      type: 'StartState',
      x,
      y,
      width: dim.width,
      height: dim.height,
    };
  }

  const baseName = asCompensation
    ? 'CompensateTask'
    : type === 'ServiceTask'
      ? 'ServiceTask'
      : type === 'ScriptTask'
        ? 'ScriptTask'
        : type === 'Choice'
          ? 'ChoiceState'
          : type === 'SubStateMachine'
            ? 'SubMachine'
            : type === 'CompensationTrigger'
              ? 'CompensationTrigger'
              : type;

  const name = generateUniqueStateName(nodes, baseName);

  const node: SagaNode = {
    id: name,
    name,
    type,
    x,
    y,
    width: dim.width,
    height: dim.height,
  };

  if (type === 'ServiceTask') {
    node.serviceType = 'SpringBean';
    node.serviceName = asCompensation ? 'demoAction' : 'demoService';
    node.serviceMethod = asCompensation ? 'compensate' : 'execute';
    node.isForCompensation = asCompensation;
    node.inputJson = JSON.stringify(['$.[businessKey]'], null, 2);
    if (!asCompensation) {
      node.outputJson = JSON.stringify({ [`${name}Result`]: '$.#root' }, null, 2);
    }
  } else if (type === 'ScriptTask') {
    node.scriptType = 'groovy';
    node.scriptContent = 'return true';
    node.outputJson = JSON.stringify({ scriptResult: '$.#root' }, null, 2);
  } else if (type === 'SubStateMachine') {
    node.stateMachineName = 'subWorkflowSaga';
  } else if (type === 'Fail') {
    node.errorCode = 'SAGA_ERROR';
    node.message = 'State machine execution failed';
  }

  return node;
}

function downloadBlob(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadBinaryBlob(
  filename: string,
  bytes: Uint8Array,
  mimeType: string
) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function DesignerApp() {
  const initialTemplate = SAGA_TEMPLATES[0];
  const [workspace, setWorkspace] = useState<SubMachineWorkspaceState>(() =>
    createWorkspaceFromTemplate(
      initialTemplate.json,
      initialTemplate.subMachines,
      BUILTIN_SUB_MACHINES_JSON
    )
  );
  const [includeDiagramHeaderLegend, setIncludeDiagramHeaderLegend] =
    useState<boolean>(() => {
      if (typeof window === 'undefined') return true;
      try {
        const stored = window.localStorage.getItem(
          DIAGRAM_HEADER_LEGEND_STORAGE_KEY
        );
        return stored === '0' ? false : true;
      } catch {
        return true;
      }
    });
  const graph = getActiveGraph(workspace);
  const activeMachineName = getActiveMachineName(workspace);
  const { past, future } = getActiveHistory(workspace);
  const parentFrame = getParentFrame(workspace);

  const availableMachineNames = useMemo(
    () => new Set(Object.keys(workspace.registry)),
    [workspace.registry]
  );

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    initialTemplate.id
  );
  const [activeView, setActiveView] = useState<WorkspaceView>('canvas');
  const [mode, setMode] = useState<InteractionMode>('select');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectionNonce, setSelectionNonce] = useState<number>(0);
  const [selectionOrigin, setSelectionOrigin] =
    useState<SelectionSyncOrigin>('canvas');
  const [canvasFocusRequest, setCanvasFocusRequest] =
    useState<CanvasFocusRequest | null>(null);
  const [cursorSyncEnabled, setCursorSyncEnabled] = useState<boolean>(true);
  const [splitPanelWidth, setSplitPanelWidth] = useState<number>(
    DEFAULT_SPLIT_PANEL_WIDTH
  );
  const [isResizingSplit, setIsResizingSplit] = useState<boolean>(false);
  const [sourceFormat, setSourceFormat] = useState<SourceFormat>('json');
  const [fileMode, setFileMode] = useState<FileStorageMode>('split');
  const [paletteCollapsed, setPaletteCollapsed] = useState<boolean>(false);
  const [rightPanelCollapsed, setRightPanelCollapsed] = useState<boolean>(false);
  const [validationOpen, setValidationOpen] = useState<boolean>(false);
  const [locale, setLocale] = useState<Locale>('zh-TW');
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [aiLayoutOpen, setAiLayoutOpen] = useState<boolean>(false);
  const [layoutFitNonce, setLayoutFitNonce] = useState<number>(0);
  const [relationHighlightEnabled, setRelationHighlightEnabled] =
    useState<boolean>(true);
  const [relationHighlightScope, setRelationHighlightScope] =
    useState<RelationHighlightScope>('direct');
  const [relationFlowAnimated, setRelationFlowAnimated] =
    useState<boolean>(true);
  const [pinnedRelationAnchor, setPinnedRelationAnchor] =
    useState<RelationHighlightAnchor | null>(null);
  const [canvasLocked, setCanvasLocked] = useState<boolean>(false);
  const [isFileDragOver, setIsFileDragOver] = useState<boolean>(false);
  const [importedBundleSummary, setImportedBundleSummary] =
    useState<ImportedBundleResult | null>(null);
  const [embeddedFile, setEmbeddedFile] = useState<{
    uri: string;
    fileName: string;
    format: SourceFormat;
    layoutFileName?: string;
  } | null>(null);
  const hostBridgeRef = useRef<HostBridgeClient | null>(null);
  const lastHostPayloadRef = useRef<string | null>(null);
  const hasInitializedEmbeddedLayoutRef = useRef<boolean>(false);
  const hostCursorContextRef = useRef<{
    graph: SagaGraph;
    logicText: string;
    layoutText: string;
    format: SourceFormat;
    fileMode: FileStorageMode;
    cursorSyncEnabled: boolean;
  }>({
    graph,
    logicText: '',
    layoutText: '',
    format: 'json',
    fileMode: 'split',
    cursorSyncEnabled: true,
  });

  // Simulation state (persisted across parent/child navigation and split-view inspection)
  const [simInputText, setSimInputText] = useState<string>(() =>
    JSON.stringify(initialTemplate.defaultInputContext, null, 2)
  );
  const [simInputError, setSimInputError] = useState<string | null>(null);
  const [simOverrides, setSimOverrides] = useState<
    Record<string, NodeSimulationOverride>
  >({});
  const [simBreakpoints, setSimBreakpoints] = useState<string[]>([]);
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [activeSimStepIdx, setActiveSimStepIdx] = useState<number | null>(null);
  const [simTab, setSimTab] = useState<SimPanelTab>('scenarios');
  const [simAutoFollow, setSimAutoFollow] = useState<boolean>(true);
  const [simDimUnvisited, setSimDimUnvisited] = useState<boolean>(true);
  const [simIsPlaying, setSimIsPlaying] = useState<boolean>(false);
  const [simPlaySpeed, setSimPlaySpeed] = useState<SimPlaySpeed>(1);
  const [simPausedAtBreakpoint, setSimPausedAtBreakpoint] = useState<boolean>(false);
  const [simStale, setSimStale] = useState<boolean>(false);
  const [simFocusedMockKey, setSimFocusedMockKey] = useState<string | null>(null);
  const [simPanelWidth, setSimPanelWidth] = useState<number>(DEFAULT_SIM_PANEL_WIDTH);
  const [isResizingSimPanel, setIsResizingSimPanel] = useState<boolean>(false);
  const [simDockOpen, setSimDockOpen] = useState<boolean>(true);
  const [simDockHeight, setSimDockHeight] = useState<number>(DEFAULT_SIM_DOCK_HEIGHT);
  const [simCustomScenariosByRoot, setSimCustomScenariosByRoot] = useState<
    Record<string, SimulationScenario[]>
  >({});
  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(null);
  const [simMatrixReport, setSimMatrixReport] = useState<ScenarioMatrixReport | null>(
    null
  );

  // Restore saved Split View width, Relation Spotlight, shared Locale/Theme, and /docs launch params after hydration
  useEffect(() => {
    let cancelled = false;
    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      try {
        const saved = window.localStorage.getItem(SPLIT_WIDTH_STORAGE_KEY);
        if (saved) {
          const parsed = Number(saved);
          if (Number.isFinite(parsed) && parsed >= MIN_SPLIT_PANEL_WIDTH) {
            setSplitPanelWidth(clampSplitPanelWidth(parsed));
          }
        }
        const savedSimWidth = window.localStorage.getItem(SIM_WIDTH_STORAGE_KEY);
        if (savedSimWidth) {
          const parsed = Number(savedSimWidth);
          if (Number.isFinite(parsed) && parsed >= MIN_SIM_PANEL_WIDTH) {
            setSimPanelWidth(clampSimPanelWidth(parsed));
          }
        }
        const savedCustomScenarios = window.localStorage.getItem(
          SIM_CUSTOM_SCENARIOS_KEY
        );
        if (savedCustomScenarios) {
          // A truncated/partial write (e.g. another tab saving concurrently) must not
          // break the whole hydration — drop the corrupted entry and start clean.
          try {
            const parsedScenarios = JSON.parse(savedCustomScenarios) as Record<
              string,
              SimulationScenario[]
            >;
            if (parsedScenarios && typeof parsedScenarios === 'object') {
              setSimCustomScenariosByRoot(parsedScenarios);
            }
          } catch {
            window.localStorage.removeItem(SIM_CUSTOM_SCENARIOS_KEY);
          }
        }
        const savedRelEnabled = window.localStorage.getItem(
          RELATION_HIGHLIGHT_ENABLED_STORAGE_KEY
        );
        if (savedRelEnabled === '0') {
          setRelationHighlightEnabled(false);
        }
        const savedRelScope = window.localStorage.getItem(
          RELATION_HIGHLIGHT_SCOPE_STORAGE_KEY
        );
        if (savedRelScope === 'direct' || savedRelScope === 'lineage') {
          setRelationHighlightScope(savedRelScope);
        }
        const savedRelFlow = window.localStorage.getItem(
          RELATION_FLOW_ANIMATED_STORAGE_KEY
        );
        if (savedRelFlow === '0') {
          setRelationFlowAnimated(false);
        }
        const savedCanvasLocked = readStoredCanvasLocked();
        if (savedCanvasLocked !== null) {
          setCanvasLocked(savedCanvasLocked);
        }

        // Restore shared Locale & Dark Mode preferences (unless overridden by VS Code embed params)
        const initialEmbed = parseInitialEmbedParams();
        if (!initialEmbed.locale) {
          const storedLocale = readStoredLocale();
          if (storedLocale) {
            setLocale(storedLocale);
          }
        }
        if (!initialEmbed.theme) {
          const storedDark = readStoredDarkMode();
          if (storedDark !== null) {
            setDarkMode(storedDark);
          }
        }

        // Handle safe ?template=...&view=... launch links from /docs (ignored in embedded IDE mode)
        const searchStr = window.location.search;
        const isEmbeddedLaunch = new URLSearchParams(searchStr).has('embed');
        if (!isEmbeddedLaunch) {
          const allowedIds = new Set(SAGA_TEMPLATES.map((tpl) => tpl.id));
          const launch = parseDesignerLaunchParams(searchStr, allowedIds);
          if (launch.templateId) {
            const tpl = SAGA_TEMPLATES.find((item) => item.id === launch.templateId);
            if (tpl) {
              setSelectedTemplateId(tpl.id);
              setWorkspace(
                createWorkspaceFromTemplate(
                  tpl.json,
                  tpl.subMachines,
                  BUILTIN_SUB_MACHINES_JSON
                )
              );
              setSelectedNodeId(null);
              setSelectedEdgeId(null);
              setPinnedRelationAnchor(null);
              setSimInputText(JSON.stringify(tpl.defaultInputContext, null, 2));
              setSimOverrides({});
              setSimResult(null);
              setActiveSimStepIdx(null);
              setImportedBundleSummary(null);
            }
          }
          if (launch.view) {
            setActiveView(launch.view);
          }
        }
      } catch {
        // Ignore storage errors in sandboxed iframes
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  // Dual-runtime Host Bridge (VS Code Webview & Embedded Iframe)
  useEffect(() => {
    let cancelled = false;
    const initialEmbed = parseInitialEmbedParams();
    if (initialEmbed.theme || initialEmbed.locale) {
      queueMicrotask(() => {
        if (cancelled) return;
        if (initialEmbed.theme) {
          setDarkMode(initialEmbed.theme === 'dark');
        }
        if (initialEmbed.locale) {
          setLocale(initialEmbed.locale);
        }
      });
    }

    const bridge = createHostBridge();
    hostBridgeRef.current = bridge;
    if (!bridge.isEmbedded) {
      return () => {
        cancelled = true;
      };
    }

    const unsubscribe = bridge.subscribe((msg) => {
      if (msg.type === 'host:themeChanged') {
        setDarkMode(msg.theme === 'dark');
        return;
      }
      if (msg.type === 'host:localeChanged') {
        setLocale(msg.locale);
        return;
      }
      if (msg.type === 'host:cursorChanged') {
        const ctx = hostCursorContextRef.current;
        if (!ctx.cursorSyncEnabled) return;
        const paneKind =
          msg.fileKind === 'layout'
            ? 'layout'
            : ctx.fileMode === 'split'
              ? 'logic'
              : 'combined';
        const text =
          paneKind === 'layout' ? ctx.layoutText : ctx.logicText;
        const resolved = resolveSourceCursorToSelection(
          text,
          ctx.format,
          paneKind,
          msg.line,
          ctx.graph
        );
        if (!resolved || resolved.kind === 'unapplied') return;
        setSelectionOrigin('host');
        if (resolved.kind === 'node') {
          setSelectedNodeId(resolved.nodeId);
          setSelectedEdgeId(null);
          setCanvasFocusRequest((prev) => ({
            kind: 'node',
            id: resolved.nodeId,
            forceCenter: false,
            nonce: (prev?.nonce ?? 0) + 1,
          }));
        } else {
          setSelectedEdgeId(resolved.edgeId);
          setSelectedNodeId(null);
          setCanvasFocusRequest((prev) => ({
            kind: 'edge',
            id: resolved.edgeId,
            forceCenter: false,
            nonce: (prev?.nonce ?? 0) + 1,
          }));
        }
        return;
      }
      if (msg.type === 'host:loadDocument') {
        if (msg.theme) setDarkMode(msg.theme === 'dark');
        if (msg.locale) setLocale(msg.locale);
        if (msg.splitLayoutFile !== undefined) {
          setFileMode(msg.splitLayoutFile ? 'split' : 'combined');
        }
        if (!hasInitializedEmbeddedLayoutRef.current) {
          hasInitializedEmbeddedLayoutRef.current = true;
          if (typeof window !== 'undefined' && window.innerWidth < 1100) {
            setPaletteCollapsed(true);
          }
        }
        lastHostPayloadRef.current = `${msg.content}::${msg.layoutContent ?? ''}`;
        setSourceFormat(msg.format);
        setEmbeddedFile({
          uri: msg.uri,
          fileName: msg.fileName,
          format: msg.format,
          layoutFileName:
            msg.layoutFileName ?? deriveLayoutFilename(msg.fileName, msg.format),
        });

        try {
          const parsedRoot = parseSeataSourceToGraph(msg.content, msg.format);
          let rootGraph = parsedRoot.graph;
          if (msg.layoutContent && msg.layoutContent.trim()) {
            try {
              const parsedLayout = parseLayoutSidecarSource(
                msg.layoutContent,
                msg.layoutFormat
              );
              rootGraph = applyLayoutSidecarToGraph(
                rootGraph,
                parsedLayout.sidecar,
                parsedLayout.detectedFormat === 'yaml'
                  ? msg.layoutContent
                  : undefined
              ).graph;
            } catch {
              // Ignore malformed sidecar while user is editing it
            }
          }
          const rootName = rootGraph.meta.name || 'seataStateMachine';

          const nextRegistry: Record<string, SagaGraph> = {};
          for (const builtinJson of BUILTIN_SUB_MACHINES_JSON) {
            const g = parseSeataJsonToGraph(builtinJson);
            nextRegistry[g.meta.name] = g;
          }
          if (Array.isArray(msg.subMachines)) {
            for (const sub of msg.subMachines) {
              try {
                const subParsed = parseSeataSourceToGraph(
                  sub.content,
                  sub.format
                );
                let subGraph = subParsed.graph;
                if (sub.layoutContent && sub.layoutContent.trim()) {
                  try {
                    const subLayout = parseLayoutSidecarSource(
                      sub.layoutContent,
                      sub.layoutFormat
                    );
                    subGraph = applyLayoutSidecarToGraph(
                      subGraph,
                      subLayout.sidecar,
                      subLayout.detectedFormat === 'yaml'
                        ? sub.layoutContent
                        : undefined
                    ).graph;
                  } catch {
                    // Ignore malformed sub-machine layout sidecar
                  }
                }
                const subKey = subGraph.meta.name || sub.name;
                nextRegistry[subKey] = subGraph;
              } catch {
                // Skip invalid workspace sub-machine files cleanly
              }
            }
          }
          nextRegistry[rootName] = rootGraph;

          setWorkspace((prev) => {
            const mergedRegistry: Record<string, SagaGraph> = {
              ...prev.registry,
              ...nextRegistry,
            };
            const keepStack =
              prev.navStack.length > 0 &&
              prev.navStack[0].machineName === rootName &&
              prev.navStack.every((frame) =>
                Boolean(mergedRegistry[frame.machineName])
              );
            return {
              registry: mergedRegistry,
              historyByMachine: {
                ...prev.historyByMachine,
                [rootName]: prev.historyByMachine[rootName] ?? {
                  past: [],
                  future: [],
                },
              },
              navStack: keepStack
                ? prev.navStack
                : [{ machineName: rootName }],
            };
          });
        } catch {
          // Ignore transient syntax errors while user is actively typing in VS Code
        }
      }
    });

    bridge.send({ type: 'designer:ready' });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const dismissNotice = useCallback(() => {
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    setStatusMessage(null);
  }, []);

  const showNotice = useCallback((msg: string) => {
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
    }
    setStatusMessage(msg);
    statusTimerRef.current = setTimeout(() => {
      statusTimerRef.current = null;
      setStatusMessage((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const commitGraph = useCallback(
    (updater: (prev: SagaGraph) => SagaGraph) => {
      setWorkspace((prev) => commitActiveGraph(prev, updater));
      setSimStale(true);
    },
    []
  );

  const handleUndo = useCallback(() => {
    setWorkspace((prev) => undoActiveMachine(prev));
    setSimStale(true);
  }, []);

  const handleRedo = useCallback(() => {
    setWorkspace((prev) => redoActiveMachine(prev));
    setSimStale(true);
  }, []);

  const handleOpenSubStateMachine = useCallback(
    (nodeId: string) => {
      const result = openSubStateMachine(workspace, nodeId);
      if (!result.ok) {
        if (result.reason === 'cycle') {
          showNotice(
            locale === 'zh-TW'
              ? `偵測到循環參考：不可遞迴進入「${result.targetName}」。`
              : `Circular reference blocked: cannot recursively open "${result.targetName}".`
          );
        }
        return;
      }

      setWorkspace(result.workspace);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setPinnedRelationAnchor(null);
      if (activeView !== 'simulate') {
        setSimResult(null);
        setActiveSimStepIdx(null);
      }
      setMode('select');

      if (result.created && hostBridgeRef.current?.isEmbedded) {
        const createdGraph = result.workspace.registry[result.targetName];
        if (createdGraph) {
          if (fileMode === 'split') {
            const splitOut =
              sourceFormat === 'yaml'
                ? serializeGraphToSplitYaml(createdGraph)
                : serializeGraphToSplitJson(createdGraph);
            hostBridgeRef.current.send({
              type: 'designer:updateSubMachine',
              machineName: result.targetName,
              content: splitOut.logicText,
              format: sourceFormat,
              layoutContent: splitOut.layoutText,
              layoutFormat: sourceFormat,
              created: true,
            });
          } else {
            const createdContent =
              sourceFormat === 'yaml'
                ? serializeGraphToSeataYaml(createdGraph, {
                    includeLayout: true,
                  })
                : JSON.stringify(
                    serializeGraphToSeataJson(createdGraph, {
                      includeLayout: true,
                    }),
                    null,
                    2
                  );
            hostBridgeRef.current.send({
              type: 'designer:updateSubMachine',
              machineName: result.targetName,
              content: createdContent,
              format: sourceFormat,
              created: true,
            });
          }
        }
      }

      showNotice(
        result.created
          ? locale === 'zh-TW'
            ? `已自動建立並進入子狀態機「${result.targetName}」`
            : `Created and opened sub-state machine "${result.targetName}"`
          : locale === 'zh-TW'
            ? `已進入子狀態機「${result.targetName}」`
            : `Opened sub-state machine "${result.targetName}"`
      );
    },
    [workspace, activeView, locale, showNotice, sourceFormat, fileMode]
  );

  const handleNavigateToStackIndex = useCallback(
    (targetIndex: number) => {
      const { workspace: nextWs, restoredNodeId } = navigateToStackIndex(
        workspace,
        targetIndex
      );
      if (nextWs === workspace) return;
      setWorkspace(nextWs);
      setSelectedNodeId(restoredNodeId);
      setSelectedEdgeId(null);
      setPinnedRelationAnchor(null);
      if (restoredNodeId) {
        setSelectionNonce((n) => n + 1);
      }
      if (activeView !== 'simulate') {
        setSimResult(null);
        setActiveSimStepIdx(null);
      }
      setMode('select');
    },
    [workspace, activeView]
  );

  const handleReturnToParent = useCallback(() => {
    if (workspace.navStack.length <= 1) return;
    handleNavigateToStackIndex(workspace.navStack.length - 2);
  }, [workspace.navStack.length, handleNavigateToStackIndex]);

  const handleToggleRelationHighlight = useCallback(() => {
    setRelationHighlightEnabled((prev) => {
      const next = !prev;
      if (!next) {
        setPinnedRelationAnchor(null);
      }
      try {
        window.localStorage.setItem(
          RELATION_HIGHLIGHT_ENABLED_STORAGE_KEY,
          next ? '1' : '0'
        );
      } catch {
        // Ignore storage errors
      }
      showNotice(
        next
          ? locale === 'zh-TW'
            ? '已開啟畫布關聯高亮（按 H 切換）'
            : 'Canvas relation spotlight enabled (press H to toggle)'
          : locale === 'zh-TW'
            ? '已關閉畫布關聯高亮（按 H 切換）'
            : 'Canvas relation spotlight disabled (press H to toggle)'
      );
      return next;
    });
  }, [locale, showNotice]);

  const handleToggleCanvasLock = useCallback(() => {
    setCanvasLocked((prev) => {
      const next = !prev;
      writeStoredCanvasLocked(next);
      showNotice(
        next
          ? locale === 'zh-TW'
            ? '已鎖定畫布節點位置（點選節點與連線不會移動位置）'
            : 'Canvas node positions locked (clicking nodes & edges will not move them)'
          : locale === 'zh-TW'
            ? '已解除畫布節點鎖定（可拖曳調整節點與連線位置）'
            : 'Canvas nodes unlocked (drag nodes & catch anchors freely)'
      );
      return next;
    });
  }, [locale, showNotice]);

  const handleChangeRelationScope = useCallback(
    (nextScope: RelationHighlightScope) => {
      setRelationHighlightScope(nextScope);
      try {
        window.localStorage.setItem(
          RELATION_HIGHLIGHT_SCOPE_STORAGE_KEY,
          nextScope
        );
      } catch {
        // Ignore storage errors
      }
    },
    []
  );

  const handleToggleRelationFlow = useCallback(() => {
    setRelationFlowAnimated((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          RELATION_FLOW_ANIMATED_STORAGE_KEY,
          next ? '1' : '0'
        );
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleTogglePinRelation = useCallback(
    (anchor: RelationHighlightAnchor | null) => {
      setPinnedRelationAnchor(anchor);
      showNotice(
        anchor
          ? locale === 'zh-TW'
            ? '已釘選目前關聯高亮焦點（按 P 解除）'
            : 'Pinned current relation spotlight (press P to unpin)'
          : locale === 'zh-TW'
            ? '已解除關聯高亮釘選'
            : 'Unpinned relation spotlight'
      );
    },
    [locale, showNotice]
  );

  const handleJumpToRelationNode = useCallback((nodeId: string) => {
    setSelectionOrigin('canvas');
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
    setSelectionNonce((n) => n + 1);
    setCanvasFocusRequest((prev) => ({
      kind: 'node',
      id: nodeId,
      forceCenter: true,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleClearRelationFocus = useCallback(() => {
    setPinnedRelationAnchor(null);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  }, []);

  // Keyboard shortcuts (Undo / Redo / Escape / Alt+Left / H, L, P for Spotlight)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditingInput) return;

      const lowerKey = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && lowerKey === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && lowerKey === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.altKey && e.key === 'ArrowLeft') {
        if (workspace.navStack.length > 1) {
          e.preventDefault();
          handleReturnToParent();
        }
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && lowerKey === 'h') {
        e.preventDefault();
        handleToggleRelationHighlight();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.shiftKey && lowerKey === 'l') {
        e.preventDefault();
        handleToggleCanvasLock();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && lowerKey === 'l') {
        if (relationHighlightEnabled) {
          e.preventDefault();
          handleChangeRelationScope(
            relationHighlightScope === 'direct' ? 'lineage' : 'direct'
          );
        }
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && lowerKey === 'p') {
        if (relationHighlightEnabled) {
          e.preventDefault();
          if (pinnedRelationAnchor) {
            handleTogglePinRelation(null);
          } else if (selectedNodeId) {
            handleTogglePinRelation({ kind: 'node', id: selectedNodeId });
          } else if (selectedEdgeId) {
            handleTogglePinRelation({ kind: 'edge', id: selectedEdgeId });
          }
        }
      } else if (e.key === 'Escape') {
        if (mode !== 'select') {
          setMode('select');
        } else if (pinnedRelationAnchor || selectedNodeId || selectedEdgeId) {
          handleClearRelationFocus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleReturnToParent,
    workspace.navStack.length,
    handleToggleRelationHighlight,
    handleToggleCanvasLock,
    handleChangeRelationScope,
    handleTogglePinRelation,
    handleClearRelationFocus,
    relationHighlightEnabled,
    relationHighlightScope,
    pinnedRelationAnchor,
    selectedNodeId,
    selectedEdgeId,
    mode,
  ]);

  const validationIssues = useMemo(
    () => validateSagaGraph(graph, { availableMachineNames }),
    [graph, availableMachineNames]
  );
  const errorCount = useMemo(
    () => validationIssues.filter((i) => i.severity === 'error').length,
    [validationIssues]
  );
  const warningCount = useMemo(
    () => validationIssues.filter((i) => i.severity === 'warning').length,
    [validationIssues]
  );

  const splitJson = useMemo(() => serializeGraphToSplitJson(graph), [graph]);
  const splitYaml = useMemo(() => serializeGraphToSplitYaml(graph), [graph]);

  const combinedJsonText = useMemo(() => {
    const obj = serializeGraphToSeataJson(graph, { includeLayout: true });
    return JSON.stringify(obj, null, 2);
  }, [graph]);

  const combinedYamlText = useMemo(() => {
    return serializeGraphToSeataYaml(graph, { includeLayout: true });
  }, [graph]);

  const reachableMachineNames = useMemo(
    () => collectReachableMachineNames(workspace.registry, activeMachineName),
    [workspace.registry, activeMachineName]
  );

  const handleSelectTemplate = (templateId: string) => {
    const tpl = SAGA_TEMPLATES.find((item) => item.id === templateId);
    if (!tpl) return;
    setSelectedTemplateId(templateId);
    setWorkspace(
      createWorkspaceFromTemplate(
        tpl.json,
        tpl.subMachines,
        BUILTIN_SUB_MACHINES_JSON
      )
    );
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setPinnedRelationAnchor(null);
    setSimInputText(JSON.stringify(tpl.defaultInputContext, null, 2));
    setSimOverrides({});
    setSimBreakpoints([]);
    setSimResult(null);
    setActiveSimStepIdx(null);
    setSimMatrixReport(null);
    setActiveScenarioId(null);
    setSimIsPlaying(false);
    setSimPausedAtBreakpoint(false);
    setSimStale(false);
    setImportedBundleSummary(null);
  };

  const handleAddNode = useCallback(
    (type: SeataStateType, x?: number, y?: number) => {
      if (type === 'StartState' && graph.nodes.some((n) => n.type === 'StartState')) {
        showNotice(
          locale === 'zh-TW'
            ? '畫布上已存在 StartState 起始節點。'
            : 'A StartState node already exists on the canvas.'
        );
        return;
      }

      const posX = x ?? 180 + ((graph.nodes.length * 40) % 440);
      const posY = y ?? 100 + ((graph.nodes.length * 30) % 260);
      const newNode = createDefaultNode(type, graph.nodes, posX, posY);

      commitGraph((prev) => ({
        ...prev,
        nodes: [...prev.nodes, newNode],
      }));
      setSelectedNodeId(newNode.id);
      setSelectedEdgeId(null);
      setSelectedTemplateId('custom');
    },
    [graph.nodes, commitGraph, locale, showNotice]
  );

  const handleMoveNode = useCallback(
    (nodeId: string, x: number, y: number, commit: boolean) => {
      if (canvasLocked) return;
      if (commit) {
        commitGraph((prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n)),
        }));
      } else {
        setWorkspace((prev) =>
          updateActiveGraphTransient(prev, (g) => ({
            ...g,
            nodes: g.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n)),
          }))
        );
      }
    },
    [canvasLocked, commitGraph]
  );

  const handleConnectNodes = useCallback(
    (sourceId: string, targetId: string, forcedType?: SeataEdgeType) => {
      if (sourceId === targetId) return;
      commitGraph((prev) => {
        const src = prev.nodes.find((n) => n.id === sourceId);
        const tgt = prev.nodes.find((n) => n.id === targetId);
        if (!src || !tgt) return prev;
        if (tgt.type === 'StartState') return prev;

        let edgeType: SeataEdgeType = forcedType ?? 'Transition';
        if (!forcedType && src.type === 'Choice') {
          edgeType = 'Choice';
        }

        // Prevent exact duplicate edge
        if (
          prev.edges.some(
            (e) =>
              e.source === sourceId &&
              e.target === targetId &&
              e.type === edgeType
          )
        ) {
          return prev;
        }

        let nextEdges = [...prev.edges];
        // Transition / Compensation / Default are single-target per source
        if (
          edgeType === 'Transition' ||
          edgeType === 'Compensation' ||
          edgeType === 'Default'
        ) {
          nextEdges = nextEdges.filter(
            (e) => !(e.source === sourceId && e.type === edgeType)
          );
        }

        const newEdge: SagaEdge = {
          id: `edge_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          source: sourceId,
          target: targetId,
          type: edgeType,
          expression:
            edgeType === 'Choice' ? '[result] == true' : undefined,
          isDefault: edgeType === 'Default',
          exceptions:
            edgeType === 'Catch' ? ['java.lang.Throwable'] : undefined,
        };

        // Automatically flag compensation target as IsForCompensation
        const nextNodes =
          edgeType === 'Compensation'
            ? prev.nodes.map((n) =>
                n.id === targetId ? { ...n, isForCompensation: true } : n
              )
            : prev.nodes;

        return {
          ...prev,
          nodes: nextNodes,
          edges: [...nextEdges, newEdge],
        };
      });
      setSelectedTemplateId('custom');
    },
    [commitGraph]
  );

  const handleQuickAppendNode = useCallback(
    (sourceId: string, targetType: SeataStateType, asCompensation = false) => {
      commitGraph((prev) => {
        const src = prev.nodes.find((n) => n.id === sourceId);
        if (!src) return prev;
        const posX = asCompensation ? src.x : src.x + src.width + 84;
        const posY = asCompensation ? src.y + 148 : src.y;
        const newNode = createDefaultNode(
          targetType,
          prev.nodes,
          posX,
          posY,
          asCompensation
        );
        const edgeType: SeataEdgeType = asCompensation
          ? 'Compensation'
          : src.type === 'Choice'
            ? 'Choice'
            : 'Transition';

        let nextEdges = [...prev.edges];
        if (edgeType === 'Transition' || edgeType === 'Compensation') {
          nextEdges = nextEdges.filter(
            (e) => !(e.source === sourceId && e.type === edgeType)
          );
        }

        const newEdge: SagaEdge = {
          id: `edge_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          source: sourceId,
          target: newNode.id,
          type: edgeType,
          expression: edgeType === 'Choice' ? '[result] == true' : undefined,
        };

        setSelectedNodeId(newNode.id);
        setSelectedEdgeId(null);

        return {
          ...prev,
          nodes: [...prev.nodes, newNode],
          edges: [...nextEdges, newEdge],
        };
      });
      setSelectedTemplateId('custom');
    },
    [commitGraph]
  );

  const handleUpdateMeta = useCallback(
    (patch: Partial<SagaMachineMeta>) => {
      commitGraph((prev) => ({
        ...prev,
        meta: { ...prev.meta, ...patch },
      }));
    },
    [commitGraph]
  );

  const handleUpdateNode = useCallback(
    (nodeId: string, patch: Partial<SagaNode>) => {
      commitGraph((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
      }));
    },
    [commitGraph]
  );

  const handleRenameNode = useCallback(
    (nodeId: string, newName: string) => {
      const trimmed = newName.trim();
      commitGraph((prev) => {
        const renamed = renameStateInGraph(prev, nodeId, trimmed);
        if (renamed === prev) return prev;
        return {
          ...renamed,
          yamlTemplate: renameStateInYamlTemplate(
            prev.yamlTemplate,
            nodeId,
            trimmed
          ),
          layoutYamlTemplate: renameStateInLayoutYamlTemplate(
            prev.layoutYamlTemplate,
            nodeId,
            trimmed
          ),
        };
      });
      if (trimmed) {
        setSelectedNodeId(trimmed);
        setPinnedRelationAnchor((prev) =>
          prev && prev.kind === 'node' && prev.id === nodeId
            ? { kind: 'node', id: trimmed }
            : prev
        );
      }
    },
    [commitGraph]
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      commitGraph((prev) => ({
        ...prev,
        nodes: prev.nodes.filter((n) => n.id !== nodeId),
        edges: prev.edges.filter(
          (e) => e.source !== nodeId && e.target !== nodeId
        ),
      }));
      if (selectedNodeId === nodeId) setSelectedNodeId(null);
      setPinnedRelationAnchor((prev) =>
        prev && prev.kind === 'node' && prev.id === nodeId ? null : prev
      );
    },
    [commitGraph, selectedNodeId]
  );

  const handleUpdateEdge = useCallback(
    (edgeId: string, patch: Partial<SagaEdge>) => {
      commitGraph((prev) => ({
        ...prev,
        edges: prev.edges.map((e) => (e.id === edgeId ? { ...e, ...patch } : e)),
      }));
    },
    [commitGraph]
  );

  const handleUpdateEdgeAnchor = useCallback(
    (
      edgeId: string,
      anchor: EdgeAnchorOverride | undefined,
      commit: boolean
    ) => {
      if (canvasLocked) return;
      const applyAnchor = (g: SagaGraph): SagaGraph => ({
        ...g,
        edges: g.edges.map((e) => {
          if (e.id !== edgeId) return e;
          if (!anchor) {
            const { sourceAnchor: _removed, ...rest } = e;
            return rest;
          }
          return { ...e, sourceAnchor: anchor };
        }),
      });

      if (commit) {
        commitGraph(applyAnchor);
      } else {
        setWorkspace((prev) => updateActiveGraphTransient(prev, applyAnchor));
      }
    },
    [canvasLocked, commitGraph]
  );

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      commitGraph((prev) => ({
        ...prev,
        edges: prev.edges.filter((e) => e.id !== edgeId),
      }));
      if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
    },
    [commitGraph, selectedEdgeId]
  );

  const handleSetCompensateState = useCallback(
    (sourceNodeId: string, targetNodeId: string) => {
      commitGraph((prev) => {
        const filtered = prev.edges.filter(
          (e) => !(e.source === sourceNodeId && e.type === 'Compensation')
        );
        if (!targetNodeId) {
          return { ...prev, edges: filtered };
        }
        const newEdge: SagaEdge = {
          id: `edge_comp_${Date.now()}`,
          source: sourceNodeId,
          target: targetNodeId,
          type: 'Compensation',
        };
        return {
          ...prev,
          nodes: prev.nodes.map((n) =>
            n.id === targetNodeId ? { ...n, isForCompensation: true } : n
          ),
          edges: [...filtered, newEdge],
        };
      });
    },
    [commitGraph]
  );

  const [autoLayoutStyle, setAutoLayoutStyle] = useState<AiLayoutStyle>(
    'horizontal-swimlane'
  );

  const handleAutoLayout = useCallback(
    (requestedStyle?: AiLayoutStyle) => {
      const styleToUse = requestedStyle ?? autoLayoutStyle;
      setAutoLayoutStyle(styleToUse);
      commitGraph((prev) => autoLayoutGraph(prev, styleToUse));
      setLayoutFitNonce((n) => n + 1);
      const styleLabelZh =
        styleToUse === 'compact-executive'
          ? '精簡簡報排版'
          : styleToUse === 'vertical-flowchart'
            ? '縱向泳道流程'
            : '橫向主幹泳道';
      const styleLabelEn =
        styleToUse === 'compact-executive'
          ? 'Compact Presentation'
          : styleToUse === 'vertical-flowchart'
            ? 'Vertical Top-Down'
            : 'Horizontal Swimlane';
      showNotice(
        locale === 'zh-TW'
          ? `已完成自動拓樸排版（${styleLabelZh}）。`
          : `Applied automatic layout (${styleLabelEn}).`
      );
    },
    [autoLayoutStyle, commitGraph, locale, showNotice]
  );

  const handleApplyAiLayout = useCallback(
    (nextGraph: SagaGraph, summary: string, durationMs?: number) => {
      commitGraph(() => nextGraph);
      setLayoutFitNonce((n) => n + 1);
      const durationSuffixZh =
        durationMs !== undefined
          ? `，總耗時 ${formatAiLayoutDuration(durationMs, 'zh-TW')}`
          : '';
      const durationSuffixEn =
        durationMs !== undefined
          ? `, ${formatAiLayoutDuration(durationMs, 'en')}`
          : '';
      showNotice(
        locale === 'zh-TW'
          ? `已套用 AI 排版（Ctrl+Z 可復原${durationSuffixZh}）${summary ? `：${summary.slice(0, 48)}` : ''}`
          : `Applied AI Layout (Ctrl+Z to undo${durationSuffixEn})${summary ? `: ${summary.slice(0, 60)}` : ''}`
      );
    },
    [commitGraph, locale, showNotice]
  );

  // Apply edits from the pure State Machine Logic editor (preserving current canvas coordinates!)
  const handleApplyLogicSource = useCallback(
    (
      raw: string,
      hint?: SourceFormat
    ): { ok: boolean; error?: string; detectedFormat?: SourceFormat } => {
      try {
        const { graph: parsedGraph, detectedFormat } = parseSeataSourceToGraph(
          raw,
          hint
        );
        commitGraph((prev) => {
          const existingSidecar = extractLayoutSidecarFromGraph(prev);
          const merged = applyLayoutSidecarToGraph(
            parsedGraph,
            existingSidecar,
            prev.layoutYamlTemplate
          );
          return {
            ...merged.graph,
            yamlTemplate:
              detectedFormat === 'yaml'
                ? parsedGraph.yamlTemplate
                : prev.yamlTemplate,
          };
        });
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        setSelectedTemplateId('custom');
        showNotice(
          locale === 'zh-TW'
            ? `已同步狀態機定義 (${detectedFormat.toUpperCase()}) 並保留現有畫布座標。`
            : `Synced state machine (${detectedFormat.toUpperCase()}) while preserving canvas layout.`
        );
        return { ok: true, detectedFormat };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Invalid syntax',
        };
      }
    },
    [commitGraph, locale, showNotice]
  );

  // Apply edits from the standalone Canvas Layout Sidecar editor (preserving all business logic!)
  const handleApplyLayoutSource = useCallback(
    (
      raw: string,
      hint?: SourceFormat
    ): { ok: boolean; error?: string } => {
      try {
        const { sidecar, detectedFormat } = parseLayoutSidecarSource(raw, hint);
        let matchedCount = 0;
        commitGraph((prev) => {
          const applied = applyLayoutSidecarToGraph(
            prev,
            sidecar,
            detectedFormat === 'yaml' ? raw : prev.layoutYamlTemplate
          );
          matchedCount = applied.matchedStates;
          return applied.graph;
        });
        setSelectedTemplateId('custom');
        showNotice(
          locale === 'zh-TW'
            ? `已套用畫布座標檔 (${detectedFormat.toUpperCase()}，更新 ${matchedCount} 個節點座標)。`
            : `Applied layout sidecar (${detectedFormat.toUpperCase()}, ${matchedCount} state(s) updated).`
        );
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Invalid layout sidecar',
        };
      }
    },
    [commitGraph, locale, showNotice]
  );

  // Apply edits from Legacy Combined single-file editor
  const handleApplyCombinedSource = useCallback(
    (
      raw: string,
      hint?: SourceFormat
    ): { ok: boolean; error?: string; detectedFormat?: SourceFormat } => {
      try {
        const { graph: nextGraph, detectedFormat } = parseSeataSourceToGraph(
          raw,
          hint
        );
        commitGraph((prev) => ({
          ...nextGraph,
          yamlTemplate:
            detectedFormat === 'yaml'
              ? nextGraph.yamlTemplate
              : prev.yamlTemplate,
          layoutYamlTemplate: prev.layoutYamlTemplate,
        }));
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        setSelectedTemplateId('custom');
        showNotice(
          locale === 'zh-TW'
            ? `已成功同步 ${detectedFormat.toUpperCase()} 至視覺畫布。`
            : `Synced ${detectedFormat.toUpperCase()} to visual canvas.`
        );
        return { ok: true, detectedFormat };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Invalid syntax',
        };
      }
    },
    [commitGraph, locale, showNotice]
  );

  const handleImportFiles = useCallback(
    (files: ImportedSourceFile[]) => {
      if (files.length === 0) return;

      const bundle = parseSeataImportBundle(files, availableMachineNames);

      // Case 1: User imported standalone `.layout.json` / `.layout.yaml` file(s) onto existing workspace
      if (bundle.machines.length === 0 && bundle.unpairedLayouts.length > 0) {
        const { workspace: updatedWs, applied } =
          applyStandaloneLayoutsToWorkspace(
            workspace,
            bundle.unpairedLayouts,
            activeMachineName
          );
        if (applied.length > 0) {
          setWorkspace(updatedWs);
          setLayoutFitNonce((n) => n + 1);
          const first = applied[0];
          showNotice(
            applied.length === 1
              ? locale === 'zh-TW'
                ? `已自動套用畫布座標檔 ${first.layoutFilename} 至「${first.targetMachineName}」（匹配 ${first.matchedStates} 個節點）。`
                : `Applied layout file ${first.layoutFilename} to "${first.targetMachineName}" (${first.matchedStates} states matched).`
              : locale === 'zh-TW'
                ? `已套用 ${applied.length} 份畫布座標檔至對應狀態機。`
                : `Applied ${applied.length} layout sidecar file(s) to workspace machines.`
          );
          return;
        }
        showNotice(
          locale === 'zh-TW'
            ? `已讀取座標檔，但工作區中找不到對應狀態機（請連同狀態機定義檔一起匯入）。`
            : `Layout file parsed, but no matching state machine found in workspace. Import it together with the state machine file.`
        );
        return;
      }

      if (bundle.machines.length === 0 || !bundle.rootMachineName) {
        const firstErr = bundle.errors[0];
        showNotice(
          locale === 'zh-TW'
            ? `匯入失敗${firstErr ? `（${firstErr.filename}）：${firstErr.error}` : '：未找到有效的 Seata 狀態機定義。'}`
            : `Import failed${firstErr ? ` (${firstErr.filename}): ${firstErr.error}` : ': No valid Seata state machine found.'}`
        );
        return;
      }

      const nextWorkspace = applyImportedBundleToWorkspace(workspace, bundle);
      setWorkspace(nextWorkspace);
      const importedRootGraph = nextWorkspace.registry[bundle.rootMachineName];
      if (importedRootGraph) {
        const inferredCtx = inferInitialContextFromWorkspace(
          importedRootGraph,
          nextWorkspace.registry
        );
        setSimInputText(JSON.stringify(inferredCtx, null, 2));
        setSimInputError(null);
      }
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setSelectedTemplateId('custom');
      setSourceFormat(bundle.primaryFormat);
      setLayoutFitNonce((n) => n + 1);
      setSimOverrides({});
      setSimBreakpoints([]);
      setSimResult(null);
      setActiveSimStepIdx(null);
      setSimMatrixReport(null);
      setActiveScenarioId(null);
      setSimIsPlaying(false);
      setSimPausedAtBreakpoint(false);
      setSimStale(false);

      if (
        bundle.machines.length >= 2 ||
        bundle.pairedLayoutCount > 0 ||
        bundle.errors.length > 0 ||
        bundle.missingReferences.length > 0
      ) {
        setImportedBundleSummary(bundle);
      } else {
        setImportedBundleSummary(null);
      }

      if (bundle.machines.length === 1) {
        const only = bundle.machines[0];
        const layoutSuffixZh =
          only.layoutSource === 'sidecar' && only.layoutFilename
            ? `，並自動組合座標檔 ${only.layoutFilename}`
            : only.autoLaidOut
              ? '（無座標檔，已自動排版）'
              : '';
        const layoutSuffixEn =
          only.layoutSource === 'sidecar' && only.layoutFilename
            ? ` + paired layout ${only.layoutFilename}`
            : only.autoLaidOut
              ? ' (auto-laid out)'
              : '';
        showNotice(
          locale === 'zh-TW'
            ? `已匯入 ${only.graph.meta.name}（${only.detectedFormat.toUpperCase()}）${layoutSuffixZh}${bundle.errors.length > 0 ? `，另有 ${bundle.errors.length} 檔失敗` : ''}。`
            : `Imported ${only.graph.meta.name} (${only.detectedFormat.toUpperCase()})${layoutSuffixEn}${bundle.errors.length > 0 ? ` (${bundle.errors.length} error(s))` : ''}.`
        );
      } else {
        const childCount = bundle.linkedChildNames.length;
        const layoutPairNoteZh =
          bundle.pairedLayoutCount > 0
            ? `，自動組合 ${bundle.pairedLayoutCount} 份座標檔`
            : '';
        const layoutPairNoteEn =
          bundle.pairedLayoutCount > 0
            ? `, auto-combined ${bundle.pairedLayoutCount} layout file(s)`
            : '';
        showNotice(
          locale === 'zh-TW'
            ? `已匯入 ${bundle.machines.length} 個狀態機（父流程：${bundle.rootMachineName}${childCount > 0 ? `，已連結 ${childCount} 個子流程` : ''}${layoutPairNoteZh}）${bundle.errors.length > 0 ? `；${bundle.errors.length} 檔失敗` : ''}。`
            : `Imported ${bundle.machines.length} state machines (Root: ${bundle.rootMachineName}${childCount > 0 ? `, ${childCount} sub-machine(s)` : ''}${layoutPairNoteEn})${bundle.errors.length > 0 ? `; ${bundle.errors.length} error(s)` : ''}.`
        );
      }
    },
    [availableMachineNames, workspace, activeMachineName, locale, showNotice]
  );

  const handleSelectImportedMachine = useCallback((machineName: string) => {
    setWorkspace((prev) => {
      if (!prev.registry[machineName]) return prev;
      return {
        ...prev,
        navStack: [{ machineName }],
      };
    });
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setLayoutFitNonce((n) => n + 1);
  }, []);

  const getSplitOutputForFormat = useCallback(
    (fmt: SourceFormat) => (fmt === 'yaml' ? splitYaml : splitJson),
    [splitYaml, splitJson]
  );

  const handleExportSplitZip = useCallback(
    (fmt: SourceFormat) => {
      const splitOut = getSplitOutputForFormat(fmt);
      const mimeType =
        fmt === 'yaml'
          ? 'application/x-yaml;charset=utf-8'
          : 'application/json';

      if (hostBridgeRef.current?.isEmbedded) {
        hostBridgeRef.current.send({
          type: 'designer:exportSplitFiles',
          files: [
            {
              fileName: splitOut.logicFileName,
              content: splitOut.logicText,
              mimeType,
            },
            {
              fileName: splitOut.layoutFileName,
              content: splitOut.layoutText,
              mimeType,
            },
          ],
        });
      } else {
        const zipBytes = buildSplitExportZip([graph], fmt);
        const zipName = `${graph.meta.name || 'seata-saga-statemachine'}-${fmt}-split.zip`;
        downloadBinaryBlob(zipName, zipBytes, 'application/zip');
      }

      showNotice(
        locale === 'zh-TW'
          ? `已自動拆分匯出：${splitOut.logicFileName} + ${splitOut.layoutFileName}`
          : `Exported split pair: ${splitOut.logicFileName} + ${splitOut.layoutFileName}`
      );
    },
    [graph, getSplitOutputForFormat, locale, showNotice]
  );

  const handleExportSplitPairFiles = useCallback(
    (fmt: SourceFormat) => {
      const splitOut = getSplitOutputForFormat(fmt);
      const mimeType =
        fmt === 'yaml'
          ? 'application/x-yaml;charset=utf-8'
          : 'application/json';

      if (hostBridgeRef.current?.isEmbedded) {
        hostBridgeRef.current.send({
          type: 'designer:exportSplitFiles',
          files: [
            {
              fileName: splitOut.logicFileName,
              content: splitOut.logicText,
              mimeType,
            },
            {
              fileName: splitOut.layoutFileName,
              content: splitOut.layoutText,
              mimeType,
            },
          ],
        });
      } else {
        downloadBlob(splitOut.logicFileName, splitOut.logicText, mimeType);
        window.setTimeout(() => {
          downloadBlob(splitOut.layoutFileName, splitOut.layoutText, mimeType);
        }, 180);
      }

      showNotice(
        locale === 'zh-TW'
          ? `已分別下載：${splitOut.logicFileName} 與 ${splitOut.layoutFileName}`
          : `Downloaded ${splitOut.logicFileName} & ${splitOut.layoutFileName}`
      );
    },
    [getSplitOutputForFormat, locale, showNotice]
  );

  const handleExportProjectZip = useCallback(
    (fmt: SourceFormat) => {
      const graphs = reachableMachineNames
        .map((name) => workspace.registry[name])
        .filter((g): g is SagaGraph => Boolean(g));
      if (graphs.length === 0) return;

      const zipBytes = buildSplitExportZip(graphs, fmt);
      const zipName = `${graph.meta.name || 'seata-saga-project'}-bundle-${fmt}.zip`;
      downloadBinaryBlob(zipName, zipBytes, 'application/zip');

      showNotice(
        locale === 'zh-TW'
          ? `已打包完整專案 ${zipName}（${graphs.length} 個狀態機拆分共 ${graphs.length * 2} 檔）。`
          : `Exported project bundle ${zipName} (${graphs.length} machines split into ${graphs.length * 2} files).`
      );
    },
    [reachableMachineNames, workspace.registry, graph.meta.name, locale, showNotice]
  );

  const handleExportLogicOnly = useCallback(
    (fmt: SourceFormat) => {
      const splitOut = getSplitOutputForFormat(fmt);
      const mimeType =
        fmt === 'yaml'
          ? 'application/x-yaml;charset=utf-8'
          : 'application/json';
      if (hostBridgeRef.current?.isEmbedded) {
        hostBridgeRef.current.send({
          type: 'designer:exportFile',
          fileName: splitOut.logicFileName,
          content: splitOut.logicText,
          mimeType,
        });
      } else {
        downloadBlob(splitOut.logicFileName, splitOut.logicText, mimeType);
      }
      showNotice(
        locale === 'zh-TW'
          ? `已匯出純狀態機定義 ${splitOut.logicFileName}`
          : `Exported state machine ${splitOut.logicFileName}`
      );
    },
    [getSplitOutputForFormat, locale, showNotice]
  );

  const handleExportLayoutOnly = useCallback(
    (fmt: SourceFormat) => {
      const splitOut = getSplitOutputForFormat(fmt);
      const mimeType =
        fmt === 'yaml'
          ? 'application/x-yaml;charset=utf-8'
          : 'application/json';
      if (hostBridgeRef.current?.isEmbedded) {
        hostBridgeRef.current.send({
          type: 'designer:exportFile',
          fileName: splitOut.layoutFileName,
          content: splitOut.layoutText,
          mimeType,
        });
      } else {
        downloadBlob(splitOut.layoutFileName, splitOut.layoutText, mimeType);
      }
      showNotice(
        locale === 'zh-TW'
          ? `已匯出畫布座標檔 ${splitOut.layoutFileName}`
          : `Exported layout sidecar ${splitOut.layoutFileName}`
      );
    },
    [getSplitOutputForFormat, locale, showNotice]
  );

  const handleExportCombined = useCallback(
    (fmt: SourceFormat) => {
      const ext = fmt === 'yaml' ? 'yaml' : 'json';
      const content = fmt === 'yaml' ? combinedYamlText : combinedJsonText;
      const mimeType =
        fmt === 'yaml'
          ? 'application/x-yaml;charset=utf-8'
          : 'application/json';
      const filename = `${graph.meta.name || 'seata-saga-statemachine'}.${ext}`;
      if (hostBridgeRef.current?.isEmbedded) {
        hostBridgeRef.current.send({
          type: 'designer:exportFile',
          fileName: filename,
          content,
          mimeType,
        });
      } else {
        downloadBlob(filename, content, mimeType);
      }
      showNotice(
        locale === 'zh-TW'
          ? `已匯出相容單檔 ${filename}`
          : `Exported combined file ${filename}`
      );
    },
    [graph.meta.name, combinedYamlText, combinedJsonText, locale, showNotice]
  );

  const handlePrimaryExport = useCallback(() => {
    if (fileMode === 'combined') {
      handleExportCombined(sourceFormat);
    } else {
      handleExportSplitZip(sourceFormat);
    }
  }, [fileMode, sourceFormat, handleExportCombined, handleExportSplitZip]);

  const handleToggleDiagramHeaderLegend = useCallback(() => {
    setIncludeDiagramHeaderLegend((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          DIAGRAM_HEADER_LEGEND_STORAGE_KEY,
          next ? '1' : '0'
        );
      } catch {
        // ignore storage quota / privacy restrictions
      }
      return next;
    });
  }, []);

  const buildCurrentExportSvg = useCallback(() => {
    return exportGraphToSvg(graph, {
      includeHeader: includeDiagramHeaderLegend,
      includeLegend: includeDiagramHeaderLegend,
      locale,
    });
  }, [graph, includeDiagramHeaderLegend, locale]);

  const handleExportSvg = useCallback(() => {
    const svg = buildCurrentExportSvg();
    const filename = `${graph.meta.name || 'seata-saga-statemachine'}.svg`;
    if (hostBridgeRef.current?.isEmbedded) {
      hostBridgeRef.current.send({
        type: 'designer:exportFile',
        fileName: filename,
        content: svg,
        mimeType: 'image/svg+xml',
      });
    } else {
      downloadBlob(filename, svg, 'image/svg+xml;charset=utf-8');
    }
    showNotice(
      locale === 'zh-TW'
        ? `已匯出純白高對比向量圖 ${filename}`
        : `Exported white high-contrast SVG ${filename}`
    );
  }, [buildCurrentExportSvg, graph.meta.name, locale, showNotice]);

  const handleExportPng = useCallback(
    async (scale: 2 | 3) => {
      try {
        const svg = buildCurrentExportSvg();
        const { blob, width, height, effectiveScale } = await svgStringToPngBlob(
          svg,
          scale
        );
        const filename = `${graph.meta.name || 'seata-saga-statemachine'}@${scale}x.png`;
        downloadRawBlob(filename, blob);
        const clampedNote =
          effectiveScale < scale
            ? locale === 'zh-TW'
              ? `（已自動調整為 ${effectiveScale}x 以符合畫布上限）`
              : ` (clamped to ${effectiveScale}x for canvas limit)`
            : '';
        showNotice(
          locale === 'zh-TW'
            ? `已匯出純白高對比 PNG ${filename} (${width}×${height})${clampedNote}`
            : `Exported PNG ${filename} (${width}×${height})${clampedNote}`
        );
      } catch {
        showNotice(
          locale === 'zh-TW'
            ? 'PNG 轉繪失敗，建議改用「匯出 SVG」取得無損向量圖。'
            : 'PNG rasterization failed. Please export SVG instead.'
        );
      }
    },
    [buildCurrentExportSvg, graph.meta.name, locale, showNotice]
  );

  const handleCopySvg = useCallback(async () => {
    const svg = buildCurrentExportSvg();
    const ok = await copyTextToClipboard(svg);
    showNotice(
      ok
        ? locale === 'zh-TW'
          ? '已複製白底高對比 SVG 原始碼至剪貼簿'
          : 'Copied high-contrast SVG source to clipboard'
        : locale === 'zh-TW'
          ? '剪貼簿權限受限，請改用「匯出 SVG」下載檔案。'
          : 'Clipboard access blocked. Please download the SVG file instead.'
    );
  }, [buildCurrentExportSvg, locale, showNotice]);

  const handleCopyPng = useCallback(async () => {
    try {
      const svg = buildCurrentExportSvg();
      const { blob, width, height } = await svgStringToPngBlob(svg, 2);
      const status = await copyPngBlobToClipboard(blob);
      if (status === 'copied') {
        showNotice(
          locale === 'zh-TW'
            ? `已複製 2x 高解析度 PNG 圖片至剪貼簿 (${width}×${height})`
            : `Copied 2x PNG image to clipboard (${width}×${height})`
        );
      } else {
        showNotice(
          locale === 'zh-TW'
            ? '目前瀏覽器環境不支援直接寫入圖片剪貼簿，請改點「PNG 2x」下載或「複製 SVG」。'
            : 'Image clipboard is restricted in this browser context. Use PNG 2x download or Copy SVG.'
        );
      }
    } catch {
      showNotice(
        locale === 'zh-TW'
          ? '圖片複製失敗，請改點「PNG 2x」下載或「複製 SVG」。'
          : 'Failed to copy PNG image. Use PNG 2x download or Copy SVG.'
      );
    }
  }, [buildCurrentExportSvg, locale, showNotice]);

  // Simulation root & derived structures
  const simRootMachineName =
    workspace.navStack[0]?.machineName ?? activeMachineName;
  const simRootGraph = workspace.registry[simRootMachineName] ?? graph;
  const simReachableMachineNames = useMemo(
    () => collectReachableMachineNames(workspace.registry, simRootMachineName),
    [workspace.registry, simRootMachineName]
  );

  const simBreakpointSet = useMemo(
    () => new Set(simBreakpoints),
    [simBreakpoints]
  );

  const activeMachineBreakpoints = useMemo(() => {
    const prefix = `${activeMachineName}::`;
    const local = new Set<string>();
    for (const bp of simBreakpoints) {
      if (bp.startsWith(prefix)) {
        local.add(bp.slice(prefix.length));
      }
    }
    return local;
  }, [simBreakpoints, activeMachineName]);

  const activeMachineOverriddenNodes = useMemo(() => {
    const prefix = `${activeMachineName}::`;
    const local = new Set<string>();
    for (const [key, ov] of Object.entries(simOverrides)) {
      if (
        ov.outcome === 'SU' &&
        ov.mockResult === undefined &&
        (!ov.presetId || ov.presetId.startsWith('default'))
      ) {
        continue;
      }
      if (key.startsWith(prefix)) {
        local.add(key.slice(prefix.length));
      } else if (activeMachineName === simRootMachineName && !key.includes('::')) {
        local.add(key);
      }
    }
    return local;
  }, [simOverrides, activeMachineName, simRootMachineName]);

  const simScenarios = useMemo(() => {
    const builtIns = buildDefaultScenariosForWorkspace(
      simRootGraph,
      workspace.registry
    );
    const custom = simCustomScenariosByRoot[simRootMachineName] ?? [];
    return [...builtIns, ...custom];
  }, [simRootGraph, workspace.registry, simCustomScenariosByRoot, simRootMachineName]);

  // Helper: sync canvas navStack & focus to a specific simulation step
  const syncCanvasToStep = useCallback(
    (step: SimulationStep, forceCenter = false) => {
      if (
        step.machineName &&
        step.machineName !== activeMachineName &&
        workspace.registry[step.machineName]
      ) {
        const validFrames = step.callStack.filter(
          (f) => Boolean(workspace.registry[f.machineName])
        );
        const nextStack =
          validFrames.length > 0 &&
          validFrames[validFrames.length - 1].machineName === step.machineName
            ? validFrames
            : [{ machineName: step.machineName }];
        setWorkspace((prev) => ({
          ...prev,
          navStack: nextStack,
        }));
      }
      if (step.targetNodeId) {
        setCanvasFocusRequest((prev) => ({
          kind: 'node',
          id: step.targetNodeId,
          forceCenter,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      }
    },
    [activeMachineName, workspace.registry]
  );

  // Auto-follow parent/child canvas whenever activeSimStepIdx advances in Simulate view
  useEffect(() => {
    if (
      activeView !== 'simulate' ||
      !simAutoFollow ||
      !simResult ||
      activeSimStepIdx === null
    ) {
      return;
    }
    const step = simResult.steps[activeSimStepIdx];
    if (!step) return;
    const rafId = window.requestAnimationFrame(() => {
      syncCanvasToStep(step, false);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeView, simAutoFollow, simResult, activeSimStepIdx, syncCanvasToStep]);

  // Auto-play timer with breakpoint interception
  useEffect(() => {
    if (activeView !== 'simulate' || !simIsPlaying || !simResult) return;
    const delayMs = Math.round(850 / simPlaySpeed);
    const timer = window.setInterval(() => {
      setActiveSimStepIdx((prev) => {
        const curr = prev ?? -1;
        const nextIdx = curr + 1;
        if (nextIdx >= simResult.steps.length) {
          setSimIsPlaying(false);
          return simResult.steps.length - 1;
        }
        const nextStep = simResult.steps[nextIdx];
        if (nextStep?.hitBreakpoint) {
          setSimIsPlaying(false);
          setSimPausedAtBreakpoint(true);
          showNotice(
            locale === 'zh-TW'
              ? `已於斷點暫停：${nextStep.machineName} · ${nextStep.nodeName}`
              : `Paused at breakpoint: ${nextStep.machineName} · ${nextStep.nodeName}`
          );
        }
        return nextIdx;
      });
    }, delayMs);
    return () => window.clearInterval(timer);
  }, [activeView, simIsPlaying, simResult, simPlaySpeed, locale, showNotice]);

  // Simulation runners
  const parseSimContext = useCallback((): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(simInputText || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setSimInputError('Initial context must be a JSON object.');
        return null;
      }
      setSimInputError(null);
      return parsed as Record<string, unknown>;
    } catch (err) {
      setSimInputError(err instanceof Error ? err.message : 'Invalid JSON');
      return null;
    }
  }, [simInputText]);

  const executeSimulationFresh = useCallback(
    (
      ctx: Record<string, unknown>,
      overrideMap: Record<string, NodeSimulationOverride>,
      options?: { startAtStepZero?: boolean; switchToTrace?: boolean }
    ) => {
      const res = runSagaSimulation(simRootGraph, ctx, overrideMap, {
        subMachineGraphs: workspace.registry,
        breakpoints: simBreakpointSet,
      });
      setSimResult(res);
      setSimStale(false);
      setSimIsPlaying(false);
      setSimDockOpen(true);

      if (options?.startAtStepZero) {
        setActiveSimStepIdx(0);
        setSimPausedAtBreakpoint(Boolean(res.steps[0]?.hitBreakpoint));
      } else if (res.breakpointsHit.length > 0) {
        const firstBp = res.breakpointsHit[0];
        setActiveSimStepIdx(firstBp);
        setSimPausedAtBreakpoint(true);
        const bpStep = res.steps[firstBp];
        if (bpStep) {
          showNotice(
            locale === 'zh-TW'
              ? `已於斷點暫停（步驟 #${bpStep.stepNumber}：${bpStep.nodeName}）`
              : `Paused at breakpoint (Step #${bpStep.stepNumber}: ${bpStep.nodeName})`
          );
        }
      } else {
        setActiveSimStepIdx(Math.max(0, res.steps.length - 1));
        setSimPausedAtBreakpoint(false);
      }

      if (options?.switchToTrace) {
        setSimTab('trace');
      }
      return res;
    },
    [simRootGraph, workspace.registry, simBreakpointSet, locale, showNotice]
  );

  const handleRunOrContinueSimulation = useCallback(() => {
    if (
      simPausedAtBreakpoint &&
      simResult &&
      !simStale &&
      activeSimStepIdx !== null
    ) {
      const nextBp = simResult.breakpointsHit.find((idx) => idx > activeSimStepIdx);
      if (nextBp !== undefined) {
        setActiveSimStepIdx(nextBp);
        setSimPausedAtBreakpoint(true);
        const bpStep = simResult.steps[nextBp];
        if (bpStep) {
          showNotice(
            locale === 'zh-TW'
              ? `已於下一個斷點暫停（#${bpStep.stepNumber}：${bpStep.nodeName}）`
              : `Paused at next breakpoint (#${bpStep.stepNumber}: ${bpStep.nodeName})`
          );
        }
      } else {
        setActiveSimStepIdx(simResult.steps.length - 1);
        setSimPausedAtBreakpoint(false);
      }
      return;
    }

    const ctx = parseSimContext();
    if (!ctx) return;
    executeSimulationFresh(ctx, simOverrides, { switchToTrace: true });
  }, [
    simPausedAtBreakpoint,
    simResult,
    simStale,
    activeSimStepIdx,
    parseSimContext,
    executeSimulationFresh,
    simOverrides,
    locale,
    showNotice,
  ]);

  const handleStepNextSimulation = useCallback(() => {
    setSimIsPlaying(false);
    if (!simResult || simStale) {
      const ctx = parseSimContext();
      if (!ctx) return;
      executeSimulationFresh(ctx, simOverrides, {
        startAtStepZero: true,
        switchToTrace: true,
      });
      return;
    }
    setActiveSimStepIdx((prev) => {
      const curr = prev ?? -1;
      const nextIdx = Math.min(simResult.steps.length - 1, curr + 1);
      setSimPausedAtBreakpoint(Boolean(simResult.steps[nextIdx]?.hitBreakpoint));
      return nextIdx;
    });
  }, [simResult, simStale, parseSimContext, executeSimulationFresh, simOverrides]);

  const handleStepPrevSimulation = useCallback(() => {
    setSimIsPlaying(false);
    setSimPausedAtBreakpoint(false);
    setActiveSimStepIdx((prev) => {
      if (prev === null) return 0;
      return Math.max(0, prev - 1);
    });
  }, []);

  const handleTogglePlaySimulation = useCallback(() => {
    if (simIsPlaying) {
      setSimIsPlaying(false);
      return;
    }
    if (!simResult || simStale) {
      const ctx = parseSimContext();
      if (!ctx) return;
      executeSimulationFresh(ctx, simOverrides, {
        startAtStepZero: true,
        switchToTrace: true,
      });
      setSimIsPlaying(true);
      return;
    }
    if (activeSimStepIdx !== null && activeSimStepIdx >= simResult.steps.length - 1) {
      setActiveSimStepIdx(0);
    }
    setSimPausedAtBreakpoint(false);
    setSimIsPlaying(true);
  }, [
    simIsPlaying,
    simResult,
    simStale,
    activeSimStepIdx,
    parseSimContext,
    executeSimulationFresh,
    simOverrides,
  ]);

  const handleResetSimulation = useCallback(() => {
    setSimIsPlaying(false);
    setSimPausedAtBreakpoint(false);
    setSimResult(null);
    setActiveSimStepIdx(null);
    setSimStale(false);
    if (workspace.navStack.length > 1) {
      setWorkspace((prev) => ({
        ...prev,
        navStack: [prev.navStack[0]],
      }));
    }
  }, [workspace.navStack.length]);

  const handleChangeScopedOverride = useCallback(
    (scopedKey: string, override: NodeSimulationOverride | null) => {
      setSimOverrides((prev) => {
        const next = { ...prev };
        if (override === null) {
          delete next[scopedKey];
        } else {
          next[scopedKey] = override;
        }
        return next;
      });
      setSimStale(true);
    },
    []
  );

  const handleClearAllOverrides = useCallback(() => {
    setSimOverrides({});
    setSimStale(true);
  }, []);

  const handleToggleBreakpoint = useCallback((scopedKey: string) => {
    setSimBreakpoints((prev) =>
      prev.includes(scopedKey)
        ? prev.filter((k) => k !== scopedKey)
        : [...prev, scopedKey]
    );
    setSimStale(true);
  }, []);

  const handleAutoInferContext = useCallback(() => {
    const inferred = inferInitialContextFromWorkspace(
      simRootGraph,
      workspace.registry
    );
    setSimInputText(JSON.stringify(inferred, null, 2));
    setSimInputError(null);
    setSimStale(true);
    showNotice(
      locale === 'zh-TW'
        ? `已從 ${simRootGraph.meta.name} 及子狀態機自動推導 ${Object.keys(inferred).length} 個初始參數。`
        : `Auto-inferred ${Object.keys(inferred).length} context fields across workspace.`
    );
  }, [simRootGraph, workspace.registry, locale, showNotice]);

  const handleApplyScenario = useCallback(
    (scenario: SimulationScenario, runImmediately: boolean) => {
      setActiveScenarioId(scenario.id);
      const ctxText = JSON.stringify(scenario.initialContext, null, 2);
      setSimInputText(ctxText);
      setSimInputError(null);
      setSimOverrides({ ...scenario.scopedOverrides });
      if (runImmediately) {
        executeSimulationFresh(
          scenario.initialContext,
          scenario.scopedOverrides,
          { switchToTrace: false }
        );
      } else {
        setSimStale(true);
      }
    },
    [executeSimulationFresh]
  );

  const handleRunAllScenarios = useCallback(() => {
    const report = runScenarioMatrix(
      simRootGraph,
      simScenarios,
      workspace.registry
    );
    setSimMatrixReport(report);
    const firstFailed = report.runs.find((r) => !r.passed);
    const targetRun = firstFailed ?? report.runs[0];
    if (targetRun) {
      setActiveScenarioId(targetRun.scenario.id);
      setSimInputText(JSON.stringify(targetRun.scenario.initialContext, null, 2));
      setSimOverrides({ ...targetRun.scenario.scopedOverrides });
      setSimResult(targetRun.result);
      setActiveSimStepIdx(Math.max(0, targetRun.result.steps.length - 1));
      setSimStale(false);
      setSimDockOpen(true);
    }
    showNotice(
      locale === 'zh-TW'
        ? `情境矩陣完成：${report.passedCount}/${report.runs.length} 通過（節點覆蓋 ${report.coverage.coveredNodes}/${report.coverage.totalNodes}）`
        : `Matrix complete: ${report.passedCount}/${report.runs.length} passed (${report.coverage.coveredNodes}/${report.coverage.totalNodes} nodes covered)`
    );
  }, [simRootGraph, simScenarios, workspace.registry, locale, showNotice]);

  const handleSaveCustomScenario = useCallback(
    (
      name: string,
      description: string,
      assertions: SimulationAssertion[]
    ) => {
      const ctx = parseSimContext();
      if (!ctx) return;
      const created: SimulationScenario = {
        id: `custom_${Date.now()}`,
        name,
        description:
          description ||
          (locale === 'zh-TW' ? '使用者自訂模擬情境' : 'User-defined simulation scenario'),
        rootMachineName: simRootMachineName,
        initialContext: ctx,
        scopedOverrides: { ...simOverrides },
        assertions,
        builtIn: false,
      };
      setSimCustomScenariosByRoot((prev) => {
        const next = {
          ...prev,
          [simRootMachineName]: [...(prev[simRootMachineName] ?? []), created],
        };
        try {
          window.localStorage.setItem(
            SIM_CUSTOM_SCENARIOS_KEY,
            JSON.stringify(next)
          );
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
      setActiveScenarioId(created.id);
      showNotice(
        locale === 'zh-TW'
          ? `已儲存自訂情境劇本「${name}」`
          : `Saved custom scenario "${name}"`
      );
    },
    [parseSimContext, locale, simRootMachineName, simOverrides, showNotice]
  );

  const handleDeleteCustomScenario = useCallback(
    (scenarioId: string) => {
      setSimCustomScenariosByRoot((prev) => {
        const list = prev[simRootMachineName] ?? [];
        const next = {
          ...prev,
          [simRootMachineName]: list.filter((s) => s.id !== scenarioId),
        };
        try {
          window.localStorage.setItem(
            SIM_CUSTOM_SCENARIOS_KEY,
            JSON.stringify(next)
          );
        } catch {
          // ignore
        }
        return next;
      });
      if (activeScenarioId === scenarioId) setActiveScenarioId(null);
    },
    [simRootMachineName, activeScenarioId]
  );

  const handleLocateSimStepInSource = useCallback(
    (step: SimulationStep) => {
      setSimIsPlaying(false);
      syncCanvasToStep(step, true);
      setSelectionOrigin('canvas');
      setSelectedNodeId(step.targetNodeId);
      setSelectedEdgeId(null);
      setActiveView('split');
      setSelectionNonce((n) => n + 1);
      showNotice(
        locale === 'zh-TW'
          ? `已定位至 ${step.machineName} → ${step.nodeName}（模擬軌跡已保留）`
          : `Located ${step.machineName} -> ${step.nodeName} (simulation trace preserved)`
      );
    },
    [syncCanvasToStep, locale, showNotice]
  );

  const handleExportSimReport = useCallback(
    async (format: 'markdown' | 'json' | 'copy') => {
      const ctx = parseSimContext() ?? {};
      const activeScenario = simScenarios.find((s) => s.id === activeScenarioId);
      const useMatrix = simTab === 'scenarios' && simMatrixReport !== null;

      if (format === 'json') {
        const payload = useMatrix
          ? simMatrixReport
          : {
              exportedAt: new Date().toISOString(),
              rootMachineName: simRootMachineName,
              scenario: activeScenario?.name ?? null,
              initialContext: ctx,
              overrides: simOverrides,
              result: simResult,
            };
        downloadBlob(
          `${simRootMachineName}-simulation-report.json`,
          JSON.stringify(payload, null, 2),
          'application/json'
        );
        showNotice(
          locale === 'zh-TW'
            ? '已匯出模擬診斷報告 (JSON)'
            : 'Exported simulation report (JSON)'
        );
        return;
      }

      const md = useMatrix
        ? exportMatrixReportMarkdown(simMatrixReport!)
        : simResult
          ? exportSingleSimulationMarkdown(
              simResult,
              ctx,
              simOverrides,
              activeScenario?.name
            )
          : '';
      if (!md) return;

      if (format === 'copy') {
        const ok = await copyTextToClipboard(md);
        showNotice(
          ok
            ? locale === 'zh-TW'
              ? '已複製 Markdown 模擬報告至剪貼簿'
              : 'Copied Markdown report to clipboard'
            : locale === 'zh-TW'
              ? '剪貼簿權限受限，請改用下載 Markdown 報告。'
              : 'Clipboard blocked; please download Markdown instead.'
        );
        return;
      }

      downloadBlob(
        `${simRootMachineName}-simulation-report.md`,
        md,
        'text/markdown;charset=utf-8'
      );
      showNotice(
        locale === 'zh-TW'
          ? '已匯出模擬診斷報告 (Markdown)'
          : 'Exported simulation report (Markdown)'
      );
    },
    [
      parseSimContext,
      simScenarios,
      activeScenarioId,
      simTab,
      simMatrixReport,
      simRootMachineName,
      simOverrides,
      simResult,
      locale,
      showNotice,
    ]
  );

  const handleStartSimPanelResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = simPanelWidth;
      let latestWidth = startWidth;
      setIsResizingSimPanel(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onPointerMove = (moveEv: PointerEvent) => {
        const delta = startX - moveEv.clientX;
        latestWidth = clampSimPanelWidth(startWidth + delta);
        setSimPanelWidth(latestWidth);
      };

      const onPointerUp = () => {
        setIsResizingSimPanel(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        try {
          window.localStorage.setItem(
            SIM_WIDTH_STORAGE_KEY,
            String(latestWidth)
          );
        } catch {
          // ignore
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    },
    [simPanelWidth]
  );

  const handleStartSimDockResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startY = e.clientY;
      const startHeight = simDockHeight;
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';

      const onPointerMove = (moveEv: PointerEvent) => {
        const delta = startY - moveEv.clientY;
        setSimDockHeight(clampSimDockHeight(startHeight + delta));
      };

      const onPointerUp = () => {
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    },
    [simDockHeight]
  );

  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [graph.nodes, selectedNodeId]
  );

  const selectedEdge = useMemo(
    () => graph.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [graph.edges, selectedEdgeId]
  );

  const sourceLocateTarget = useMemo<SourceLocateTarget | null>(() => {
    if (selectedNode) {
      return {
        kind: 'node',
        nodeId: selectedNode.id,
        nodeName: selectedNode.name,
      };
    }
    if (selectedEdge) {
      return {
        kind: 'edge',
        edgeId: selectedEdge.id,
        source: selectedEdge.source,
        target: selectedEdge.target,
        edgeType: selectedEdge.type,
        expression: selectedEdge.expression,
      };
    }
    return null;
  }, [selectedNode, selectedEdge]);

  const activeSplitOutput = sourceFormat === 'yaml' ? splitYaml : splitJson;
  const activeCombinedText =
    sourceFormat === 'yaml' ? combinedYamlText : combinedJsonText;
  const activeLogicSourceText =
    fileMode === 'split' ? activeSplitOutput.logicText : activeCombinedText;
  const activeLayoutSourceText =
    fileMode === 'split' ? activeSplitOutput.layoutText : '';

  useEffect(() => {
    hostCursorContextRef.current = {
      graph,
      logicText: activeLogicSourceText,
      layoutText: activeLayoutSourceText,
      format: sourceFormat,
      fileMode,
      cursorSyncEnabled,
    };
  }, [
    graph,
    activeLogicSourceText,
    activeLayoutSourceText,
    sourceFormat,
    fileMode,
    cursorSyncEnabled,
  ]);

  const handleSourceCursorResolve = useCallback(
    (
      resolution: SourceCursorResolution,
      options: { forceCenter: boolean }
    ) => {
      if (resolution.kind === 'node') {
        setSelectionOrigin('source');
        setSelectedNodeId(resolution.nodeId);
        setSelectedEdgeId(null);
        setCanvasFocusRequest((prev) => ({
          kind: 'node',
          id: resolution.nodeId,
          forceCenter: options.forceCenter,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      } else if (resolution.kind === 'edge') {
        setSelectionOrigin('source');
        setSelectedEdgeId(resolution.edgeId);
        setSelectedNodeId(null);
        setCanvasFocusRequest((prev) => ({
          kind: 'edge',
          id: resolution.edgeId,
          forceCenter: options.forceCenter,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      }
    },
    []
  );

  const handleCenterTargetOnCanvas = useCallback(
    (target: SourceLocateTarget) => {
      setCanvasFocusRequest((prev) => ({
        kind: target.kind,
        id: target.kind === 'node' ? target.nodeId : target.edgeId,
        forceCenter: true,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
    },
    []
  );

  const handleJumpToNodeFromBreadcrumb = useCallback((nodeId: string) => {
    setSelectionOrigin('validation');
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
    setSelectionNonce((n) => n + 1);
    setCanvasFocusRequest((prev) => ({
      kind: 'node',
      id: nodeId,
      forceCenter: true,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleStartSplitResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = splitPanelWidth;
      let latestWidth = startWidth;
      setIsResizingSplit(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onPointerMove = (moveEv: PointerEvent) => {
        const delta = startX - moveEv.clientX;
        latestWidth = clampSplitPanelWidth(startWidth + delta);
        setSplitPanelWidth(latestWidth);
      };

      const onPointerUp = () => {
        setIsResizingSplit(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        try {
          window.localStorage.setItem(
            SPLIT_WIDTH_STORAGE_KEY,
            String(latestWidth)
          );
        } catch {
          // Ignore storage errors
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    },
    [splitPanelWidth]
  );

  const handleResetSplitWidth = useCallback(() => {
    const next = clampSplitPanelWidth(DEFAULT_SPLIT_PANEL_WIDTH);
    setSplitPanelWidth(next);
    try {
      window.localStorage.setItem(SPLIT_WIDTH_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Outbound VS Code Host sync: edited document / sub-machine + sidecar layout (debounced, loop-safe)
  useEffect(() => {
    if (!embeddedFile || !hostBridgeRef.current?.isEmbedded) return;
    const payloadKey = `${activeLogicSourceText}::${activeLayoutSourceText}`;
    if (payloadKey === lastHostPayloadRef.current) return;

    const isRootMachine = workspace.navStack.length === 1;
    const machineName = graph.meta.name || activeMachineName;
    const timer = window.setTimeout(() => {
      if (!hostBridgeRef.current?.isEmbedded) return;
      lastHostPayloadRef.current = payloadKey;
      const layoutExtras =
        fileMode === 'split'
          ? {
              layoutContent: activeLayoutSourceText,
              layoutFormat: sourceFormat,
              layoutFileName:
                embeddedFile.layoutFileName ?? activeSplitOutput.layoutFileName,
            }
          : {};
      if (isRootMachine) {
        hostBridgeRef.current.send({
          type: 'designer:updateDocument',
          content: activeLogicSourceText,
          format: sourceFormat,
          machineName,
          ...layoutExtras,
        });
      } else {
        hostBridgeRef.current.send({
          type: 'designer:updateSubMachine',
          machineName,
          content: activeLogicSourceText,
          format: sourceFormat,
          ...(fileMode === 'split'
            ? {
                layoutContent: activeLayoutSourceText,
                layoutFormat: sourceFormat,
              }
            : {}),
        });
      }
    }, 240);

    return () => window.clearTimeout(timer);
  }, [
    embeddedFile,
    activeLogicSourceText,
    activeLayoutSourceText,
    activeSplitOutput.layoutFileName,
    fileMode,
    sourceFormat,
    workspace.navStack.length,
    graph.meta.name,
    activeMachineName,
  ]);

  // Outbound VS Code Host sync: Problems panel diagnostics
  useEffect(() => {
    if (!embeddedFile || !hostBridgeRef.current?.isEmbedded) return;
    const diagnostics: HostDiagnosticItem[] = validationIssues.map((issue) => {
      let range = null;
      if (issue.nodeId) {
        const node = graph.nodes.find((n) => n.id === issue.nodeId);
        if (node) {
          range = locateSelectionInSource(activeLogicSourceText, sourceFormat, {
            kind: 'node',
            nodeId: node.id,
            nodeName: node.name,
          });
        }
      } else if (issue.edgeId) {
        const edge = graph.edges.find((e) => e.id === issue.edgeId);
        if (edge) {
          range = locateSelectionInSource(activeLogicSourceText, sourceFormat, {
            kind: 'edge',
            edgeId: edge.id,
            source: edge.source,
            target: edge.target,
            edgeType: edge.type,
            expression: edge.expression,
          });
        }
      }
      return {
        severity: issue.severity,
        code: issue.code,
        message: locale === 'zh-TW' ? issue.message : issue.messageEn,
        startLine: range?.startLine ?? 1,
        endLine: range?.endLine ?? 1,
      };
    });
    hostBridgeRef.current.send({
      type: 'designer:diagnostics',
      diagnostics,
    });
  }, [
    embeddedFile,
    validationIssues,
    graph.nodes,
    graph.edges,
    activeLogicSourceText,
    sourceFormat,
    locale,
  ]);

  // Outbound VS Code Host sync: reveal clicked node/edge in side-by-side text editor
  useEffect(() => {
    if (
      !embeddedFile ||
      !hostBridgeRef.current?.isEmbedded ||
      !sourceLocateTarget ||
      selectionNonce <= 0 ||
      (selectionOrigin !== 'canvas' && selectionOrigin !== 'validation')
    ) {
      return;
    }
    const range = locateSelectionInSource(
      activeLogicSourceText,
      sourceFormat,
      sourceLocateTarget
    );
    if (!range) return;
    hostBridgeRef.current.send({
      type: 'designer:revealSource',
      startLine: range.startLine,
      endLine: range.endLine,
      label: range.label,
    });
  }, [
    embeddedFile,
    sourceLocateTarget,
    selectionNonce,
    selectionOrigin,
    activeLogicSourceText,
    sourceFormat,
  ]);

  const [projectSimMounted, setProjectSimMounted] = useState(false);

  const handleOpenProjectMachinesInDesigner = useCallback(
    (graphs: Record<string, SagaGraph>, rootMachineName: string) => {
      setWorkspace((prev) => ({
        ...prev,
        registry: { ...prev.registry, ...graphs },
        navStack: [{ machineName: rootMachineName }],
      }));
      setActiveView('canvas');
      showNotice(
        locale === 'zh-TW'
          ? `已將專案狀態機（${Object.keys(graphs).length} 份）載入至畫布設計器，主流程：${rootMachineName}`
          : `Loaded ${Object.keys(graphs).length} project state machine(s) into Designer (${rootMachineName}).`
      );
    },
    [locale, showNotice]
  );

  const handleWorkspaceDragOver = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (activeView === 'project-simulate') return;
      const types = Array.from(e.dataTransfer.types);
      if (types.includes('Files') && !types.includes('application/seata-node-type')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setIsFileDragOver(true);
      }
    },
    [activeView]
  );

  const handleWorkspaceDragLeave = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (e.currentTarget === e.target) {
        setIsFileDragOver(false);
      }
    },
    []
  );

  const handleWorkspaceDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      if (activeView === 'project-simulate') return;
      const types = Array.from(e.dataTransfer.types);
      if (!types.includes('Files') || types.includes('application/seata-node-type')) {
        return;
      }
      e.preventDefault();
      setIsFileDragOver(false);
      const dropped = Array.from(e.dataTransfer.files);
      if (dropped.length === 0) return;
      const entries = await readSelectedImportFiles(dropped);
      if (entries.length > 0) {
        handleImportFiles(entries);
      }
    },
    [activeView, handleImportFiles]
  );

  const primaryExportLabel =
    fileMode === 'split'
      ? `${UI_COPY[locale].exportSplitBundle} (${sourceFormat.toUpperCase()})`
      : sourceFormat === 'yaml'
        ? UI_COPY[locale].exportYaml
        : UI_COPY[locale].exportJson;

  const primaryExportTitle =
    fileMode === 'split'
      ? locale === 'zh-TW'
        ? `自動拆分匯出 ${activeSplitOutput.logicFileName} + ${activeSplitOutput.layoutFileName}`
        : `Auto-split export: ${activeSplitOutput.logicFileName} + ${activeSplitOutput.layoutFileName}`
      : undefined;

  return (
    <div
      onDragOver={handleWorkspaceDragOver}
      onDragLeave={handleWorkspaceDragLeave}
      onDrop={handleWorkspaceDrop}
      className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 relative"
    >
      {isFileDragOver && (
        <div
          data-testid="file-drop-overlay"
          onDragLeave={() => setIsFileDragOver(false)}
          className="fixed inset-0 z-50 bg-blue-600/15 dark:bg-blue-500/20 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none"
        >
          <div className="px-6 py-4 rounded-xl bg-white dark:bg-slate-900 border-2 border-dashed border-blue-500 shadow-xl text-center">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {locale === 'zh-TW'
                ? '放開滑鼠以匯入並自動組合狀態機與畫布座標檔'
                : 'Drop files to import and auto-combine state machines & layout sidecars'}
            </p>
            <p className="mt-1 text-xs font-mono text-slate-500 dark:text-slate-400">
              .json · .yaml · .layout.json · .layout.yaml · .zip
            </p>
          </div>
        </div>
      )}

      <TopHeader
        activeView={activeView}
        onChangeView={(view) => {
          setActiveView(view);
          if (view === 'project-simulate') {
            setProjectSimMounted(true);
          }
          if (view !== 'simulate') {
            setSimIsPlaying(false);
          }
        }}
        onPrimaryExport={handlePrimaryExport}
        primaryExportLabel={primaryExportLabel}
        primaryExportTitle={primaryExportTitle}
        onNotify={showNotice}
        locale={locale}
      />

      {activeView !== 'project-simulate' && (
        <WorkspaceToolbar
        machineName={graph.meta.name}
        machineVersion={graph.meta.version}
        nodeCount={graph.nodes.filter((n) => n.type !== 'StartState').length}
        edgeCount={graph.edges.length}
        reachableMachineCount={reachableMachineNames.length}
        sourceFormat={sourceFormat}
        selectedTemplateId={selectedTemplateId}
        onSelectTemplate={handleSelectTemplate}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        autoLayoutStyle={autoLayoutStyle}
        onAutoLayout={handleAutoLayout}
        onOpenAiLayout={() => setAiLayoutOpen(true)}
        onImportFiles={handleImportFiles}
        onExportSplitZip={handleExportSplitZip}
        onExportSplitPairFiles={handleExportSplitPairFiles}
        onExportProjectZip={handleExportProjectZip}
        onExportLogicOnly={handleExportLogicOnly}
        onExportLayoutOnly={handleExportLayoutOnly}
        onExportCombined={handleExportCombined}
        onExportSvg={handleExportSvg}
        onExportPng={handleExportPng}
        onCopySvg={handleCopySvg}
        onCopyPng={handleCopyPng}
        includeDiagramHeaderLegend={includeDiagramHeaderLegend}
        onToggleDiagramHeaderLegend={handleToggleDiagramHeaderLegend}
        errorCount={errorCount}
        warningCount={warningCount}
        validationOpen={validationOpen}
        onToggleValidation={() => setValidationOpen((o) => !o)}
        locale={locale}
        onToggleLocale={() =>
          setLocale((prev) => {
            const next: Locale = prev === 'zh-TW' ? 'en' : 'zh-TW';
            writeStoredLocale(next);
            return next;
          })
        }
        darkMode={darkMode}
        onToggleDarkMode={() =>
          setDarkMode((d) => {
            const next = !d;
            writeStoredDarkMode(next);
            return next;
          })
        }
        embeddedFileName={embeddedFile?.fileName ?? null}
      />
      )}

      {activeView !== 'project-simulate' && (
        <SubMachineBreadcrumb
          navStack={workspace.navStack}
          locale={locale}
          onNavigateToIndex={handleNavigateToStackIndex}
          onReturnToParent={handleReturnToParent}
        />
      )}

      {activeView !== 'project-simulate' && importedBundleSummary && (
        <div
          data-testid="imported-bundle-bar"
          className="px-3 py-1.5 bg-sky-50/90 dark:bg-sky-950/40 border-b border-sky-200 dark:border-sky-900/70 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
        >
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-medium text-sky-900 dark:text-sky-200 shrink-0">
              <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>
                {locale === 'zh-TW'
                  ? `匯入摘要（${importedBundleSummary.machines.length} 狀態機${importedBundleSummary.pairedLayoutCount > 0 ? ` · 已組合 ${importedBundleSummary.pairedLayoutCount} 份座標檔` : ''}）：`
                  : `Imported (${importedBundleSummary.machines.length} machine${importedBundleSummary.machines.length > 1 ? 's' : ''}${importedBundleSummary.pairedLayoutCount > 0 ? ` · ${importedBundleSummary.pairedLayoutCount} paired layout` : ''}):`}
              </span>
            </span>

            {importedBundleSummary.machines.map((entry) => {
              const name = entry.graph.meta.name;
              const isRoot = name === importedBundleSummary.rootMachineName;
              const isChild = importedBundleSummary.linkedChildNames.includes(name);
              const isActive = activeMachineName === name;
              const layoutTip = entry.layoutFilename
                ? ` + ${entry.layoutFilename}`
                : entry.autoLaidOut
                  ? ' (auto-layout)'
                  : '';
              return (
                <button
                  key={name}
                  type="button"
                  data-testid={`imported-machine-${name}`}
                  onClick={() => handleSelectImportedMachine(name)}
                  title={`${entry.filename} (${entry.detectedFormat.toUpperCase()})${layoutTip}`}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-mono text-[11px] transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-sky-600 text-white border-sky-600 font-semibold'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-sky-200 dark:border-sky-800 hover:border-sky-400'
                  }`}
                >
                  <span className="font-sans text-[10px] opacity-85">
                    {isRoot
                      ? locale === 'zh-TW'
                        ? '父'
                        : 'Root'
                      : isChild
                        ? locale === 'zh-TW'
                          ? '子'
                          : 'Sub'
                        : locale === 'zh-TW'
                          ? '獨立'
                          : 'Flow'}
                  </span>
                  <span>{name}</span>
                  {entry.layoutSource === 'sidecar' && (
                    <span className="font-sans text-[10px] opacity-80">
                      +layout
                    </span>
                  )}
                </button>
              );
            })}

            {(importedBundleSummary.errors.length > 0 ||
              importedBundleSummary.missingReferences.length > 0) && (
              <span
                title={[
                  ...importedBundleSummary.errors.map(
                    (e) => `${e.filename}: ${e.error}`
                  ),
                  ...importedBundleSummary.missingReferences.map(
                    (r) =>
                      `${r.parentMachine}.${r.stateName} -> missing "${r.missingSubMachine}"`
                  ),
                ].join('\n')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100/90 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px]"
              >
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>
                  {importedBundleSummary.errors.length > 0
                    ? locale === 'zh-TW'
                      ? `${importedBundleSummary.errors.length} 檔失敗`
                      : `${importedBundleSummary.errors.length} failed`
                    : ''}
                  {importedBundleSummary.errors.length > 0 &&
                  importedBundleSummary.missingReferences.length > 0
                    ? ' · '
                    : ''}
                  {importedBundleSummary.missingReferences.length > 0
                    ? locale === 'zh-TW'
                      ? `${importedBundleSummary.missingReferences.length} 未找到子流程`
                      : `${importedBundleSummary.missingReferences.length} unresolved sub-flow`
                    : ''}
                </span>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setImportedBundleSummary(null)}
            aria-label={locale === 'zh-TW' ? '關閉匯入摘要' : 'Dismiss import summary'}
            className="p-1 rounded hover:bg-sky-200/70 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-300 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Workspace Area */}
      <main className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Project Simulator (kept mounted once opened so loaded project & session state persist across view switches) */}
        {(projectSimMounted || activeView === 'project-simulate') && (
          <div
            className={
              activeView === 'project-simulate'
                ? 'flex-1 flex min-w-0 min-h-0 overflow-hidden'
                : 'hidden'
            }
          >
            <ProjectSimulatorView
              locale={locale}
              designerRegistry={workspace.registry}
              onOpenProjectMachinesInDesigner={handleOpenProjectMachinesInDesigner}
            />
          </div>
        )}

        {/* Left Element Palette (visible in canvas, split, simulate) */}
        {activeView !== 'json' && activeView !== 'project-simulate' && (
          <ElementPalette
            mode={mode}
            collapsed={paletteCollapsed}
            onToggleCollapse={() => setPaletteCollapsed((prev) => !prev)}
            onChangeMode={setMode}
            onAddNode={(type) => handleAddNode(type)}
            locale={locale}
          />
        )}

        {/* Center Canvas (visible in canvas, split, simulate) */}
        {activeView !== 'json' && activeView !== 'project-simulate' && (
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            <SagaCanvas
              graph={graph}
              activeMachineKey={`${workspace.navStack.length}:${activeMachineName}:${layoutFitNonce}`}
              availableMachineNames={availableMachineNames}
              selectedNodeId={selectedNodeId}
              selectedEdgeId={selectedEdgeId}
              focusRequest={canvasFocusRequest}
              mode={mode}
              validationIssues={validationIssues}
              simulationResult={activeView === 'simulate' ? simResult : null}
              activeSimStepIndex={
                activeView === 'simulate' ? activeSimStepIdx : null
              }
              locale={locale}
              onSelectNode={(id) => {
                setSelectionOrigin('canvas');
                setCanvasFocusRequest(null);
                setSelectedNodeId(id);
                setSelectedEdgeId(null);
                if (id) setSelectionNonce((n) => n + 1);
                if (activeView === 'simulate' && id) {
                  setSimFocusedMockKey(makeScopedNodeKey(activeMachineName, id));
                }
              }}
              onSelectEdge={(id) => {
                setSelectionOrigin('canvas');
                setCanvasFocusRequest(null);
                setSelectedEdgeId(id);
                setSelectedNodeId(null);
                if (id) setSelectionNonce((n) => n + 1);
              }}
              onMoveNode={handleMoveNode}
              onUpdateEdgeAnchor={handleUpdateEdgeAnchor}
              onDropNewNode={(type, x, y) => handleAddNode(type, x, y)}
              onConnectNodes={handleConnectNodes}
              onQuickAppendNode={handleQuickAppendNode}
              onDeleteNode={handleDeleteNode}
              onChangeMode={setMode}
              onOpenSubStateMachine={handleOpenSubStateMachine}
              relationHighlightEnabled={relationHighlightEnabled}
              relationHighlightScope={relationHighlightScope}
              relationFlowAnimated={relationFlowAnimated}
              pinnedRelationAnchor={pinnedRelationAnchor}
              onToggleRelationHighlight={handleToggleRelationHighlight}
              onChangeRelationScope={handleChangeRelationScope}
              onToggleRelationFlow={handleToggleRelationFlow}
              onTogglePinRelation={handleTogglePinRelation}
              onJumpToRelationNode={handleJumpToRelationNode}
              onClearRelationFocus={handleClearRelationFocus}
              canvasLocked={canvasLocked}
              onToggleCanvasLock={handleToggleCanvasLock}
              isSimulationMode={activeView === 'simulate'}
              simDimUnvisited={simDimUnvisited}
              simBreakpoints={activeMachineBreakpoints}
              simOverriddenNodeIds={activeMachineOverriddenNodes}
              onToggleSimBreakpoint={(nodeId) =>
                handleToggleBreakpoint(makeScopedNodeKey(activeMachineName, nodeId))
              }
            />

            {activeView === 'simulate' && (
              <SimulationDebugDock
                result={simResult}
                activeStepIndex={activeSimStepIdx}
                open={simDockOpen}
                height={simDockHeight}
                locale={locale}
                onToggleOpen={() => setSimDockOpen((o) => !o)}
                onStartResize={handleStartSimDockResize}
                onSelectStep={(idx) => {
                  setSimIsPlaying(false);
                  setActiveSimStepIdx(idx);
                }}
                onStepPrev={handleStepPrevSimulation}
                onStepNext={handleStepNextSimulation}
                onLocateStepInSource={handleLocateSimStepInSource}
                onFocusStepOnCanvas={(step) => syncCanvasToStep(step, true)}
              />
            )}

            {validationOpen && (
              <ValidationDrawer
                issues={validationIssues}
                locale={locale}
                onFocusNode={(nodeId) => {
                  setSelectionOrigin('validation');
                  setSelectedNodeId(nodeId);
                  setSelectedEdgeId(null);
                  setSelectionNonce((n) => n + 1);
                  setCanvasFocusRequest((prev) => ({
                    kind: 'node',
                    id: nodeId,
                    forceCenter: true,
                    nonce: (prev?.nonce ?? 0) + 1,
                  }));
                }}
                onFocusEdge={(edgeId) => {
                  setSelectionOrigin('validation');
                  setSelectedEdgeId(edgeId);
                  setSelectedNodeId(null);
                  setSelectionNonce((n) => n + 1);
                  setCanvasFocusRequest((prev) => ({
                    kind: 'edge',
                    id: edgeId,
                    forceCenter: true,
                    nonce: (prev?.nonce ?? 0) + 1,
                  }));
                }}
                onClose={() => setValidationOpen(false)}
              />
            )}
          </div>
        )}

        {/* Right Panel per active view (collapsible via left-edge handle + resizable in Split View) */}
        {activeView !== 'json' && activeView !== 'project-simulate' && (
          <div className="relative flex shrink-0 h-full z-20">
            {(activeView === 'split' || activeView === 'simulate') &&
              !rightPanelCollapsed && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={UI_COPY[locale].resizeSplitDivider}
                aria-valuemin={
                  activeView === 'split'
                    ? MIN_SPLIT_PANEL_WIDTH
                    : MIN_SIM_PANEL_WIDTH
                }
                aria-valuemax={
                  activeView === 'split'
                    ? MAX_SPLIT_PANEL_WIDTH
                    : MAX_SIM_PANEL_WIDTH
                }
                aria-valuenow={
                  activeView === 'split' ? splitPanelWidth : simPanelWidth
                }
                tabIndex={0}
                data-testid={
                  activeView === 'split'
                    ? 'split-pane-resizer'
                    : 'sim-pane-resizer'
                }
                title={UI_COPY[locale].resizeSplitDivider}
                onPointerDown={
                  activeView === 'split'
                    ? handleStartSplitResize
                    : handleStartSimPanelResize
                }
                onDoubleClick={() => {
                  if (activeView === 'split') {
                    handleResetSplitWidth();
                  } else {
                    setSimPanelWidth(clampSimPanelWidth(DEFAULT_SIM_PANEL_WIDTH));
                  }
                }}
                onKeyDown={(e) => {
                  if (activeView === 'split') {
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      setSplitPanelWidth((w) => clampSplitPanelWidth(w + 24));
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      setSplitPanelWidth((w) => clampSplitPanelWidth(w - 24));
                    } else if (e.key === 'Home') {
                      e.preventDefault();
                      handleResetSplitWidth();
                    }
                  } else {
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      setSimPanelWidth((w) => clampSimPanelWidth(w + 24));
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      setSimPanelWidth((w) => clampSimPanelWidth(w - 24));
                    } else if (e.key === 'Home') {
                      e.preventDefault();
                      setSimPanelWidth(clampSimPanelWidth(DEFAULT_SIM_PANEL_WIDTH));
                    }
                  }
                }}
                className={`absolute inset-y-0 -left-1.5 w-3 z-20 cursor-col-resize group flex items-center justify-center focus-visible:outline-none ${
                  isResizingSplit || isResizingSimPanel ? 'bg-blue-500/15' : ''
                }`}
              >
                <div
                  className={`w-0.5 h-full transition-colors ${
                    isResizingSplit || isResizingSimPanel
                      ? 'bg-blue-600 dark:bg-blue-400'
                      : 'bg-transparent group-hover:bg-blue-500/70 group-focus-visible:bg-blue-600'
                  }`}
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => setRightPanelCollapsed((prev) => !prev)}
              aria-controls="saga-right-panel"
              aria-expanded={!rightPanelCollapsed}
              aria-label={
                rightPanelCollapsed
                  ? UI_COPY[locale].expandRightPanel
                  : UI_COPY[locale].collapseRightPanel
              }
              title={
                rightPanelCollapsed
                  ? UI_COPY[locale].expandRightPanel
                  : UI_COPY[locale].collapseRightPanel
              }
              className="absolute top-1/2 right-full -translate-y-1/2 z-30 w-6 h-14 flex items-center justify-center rounded-l-lg bg-white dark:bg-slate-900 border border-r-0 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {rightPanelCollapsed ? (
                <ChevronLeft className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>

            <div
              id="saga-right-panel"
              aria-hidden={rightPanelCollapsed}
              style={
                !rightPanelCollapsed && activeView === 'split'
                  ? { width: splitPanelWidth }
                  : !rightPanelCollapsed && activeView === 'simulate'
                    ? { width: simPanelWidth }
                    : undefined
              }
              className={`h-full overflow-hidden flex ${
                isResizingSplit || isResizingSimPanel
                  ? ''
                  : 'transition-[width] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]'
              } ${
                rightPanelCollapsed
                  ? 'w-0 pointer-events-none'
                  : activeView === 'canvas'
                    ? 'w-80'
                    : ''
              }`}
            >
              {activeView === 'canvas' && (
                <PropertiesPanel
                  graph={graph}
                  selectedNode={selectedNode}
                  selectedEdge={selectedEdge}
                  locale={locale}
                  machineRegistry={workspace.registry}
                  parentContext={parentFrame}
                  onUpdateMeta={handleUpdateMeta}
                  onUpdateNode={handleUpdateNode}
                  onRenameNode={handleRenameNode}
                  onDeleteNode={handleDeleteNode}
                  onUpdateEdge={handleUpdateEdge}
                  onDeleteEdge={handleDeleteEdge}
                  onSetCompensateState={handleSetCompensateState}
                  onOpenSubStateMachine={handleOpenSubStateMachine}
                  onReturnToParent={handleReturnToParent}
                />
              )}

              {activeView === 'split' && (
                <div className="w-full min-w-0 h-full">
                  <JsonEditorPanel
                    format={sourceFormat}
                    onChangeFormat={setSourceFormat}
                    fileMode={fileMode}
                    onChangeFileMode={setFileMode}
                    logicText={activeSplitOutput.logicText}
                    layoutText={activeSplitOutput.layoutText}
                    combinedText={activeCombinedText}
                    logicFileName={activeSplitOutput.logicFileName}
                    layoutFileName={activeSplitOutput.layoutFileName}
                    graph={graph}
                    onApplyLogicSource={handleApplyLogicSource}
                    onApplyLayoutSource={handleApplyLayoutSource}
                    onApplyCombinedSource={handleApplyCombinedSource}
                    onExportLogicOnly={() => handleExportLogicOnly(sourceFormat)}
                    onExportLayoutOnly={() =>
                      handleExportLayoutOnly(sourceFormat)
                    }
                    onExportSplitZip={() => handleExportSplitZip(sourceFormat)}
                    onExportCombined={() => handleExportCombined(sourceFormat)}
                    displayLayout="tabbed"
                    locateTarget={sourceLocateTarget}
                    locateNonce={selectionNonce}
                    selectionOrigin={selectionOrigin}
                    cursorSyncEnabled={cursorSyncEnabled}
                    onToggleCursorSync={() =>
                      setCursorSyncEnabled((prev) => !prev)
                    }
                    onCursorResolve={handleSourceCursorResolve}
                    onCenterTarget={handleCenterTargetOnCanvas}
                    onJumpToNode={handleJumpToNodeFromBreadcrumb}
                    onOpenSubStateMachine={handleOpenSubStateMachine}
                    locale={locale}
                  />
                </div>
              )}

              {activeView === 'simulate' && (
                <SimulationPanel
                  rootGraph={simRootGraph}
                  activeGraph={graph}
                  machineRegistry={workspace.registry}
                  reachableMachineNames={simReachableMachineNames}
                  inputContextText={simInputText}
                  inputContextError={simInputError}
                  overrides={simOverrides}
                  breakpoints={simBreakpointSet}
                  result={simResult}
                  activeStepIndex={activeSimStepIdx}
                  activeTab={simTab}
                  onChangeTab={setSimTab}
                  focusedMockNodeKey={simFocusedMockKey}
                  autoFollowCanvas={simAutoFollow}
                  onToggleAutoFollowCanvas={() => setSimAutoFollow((v) => !v)}
                  dimUnvisitedNodes={simDimUnvisited}
                  onToggleDimUnvisitedNodes={() => setSimDimUnvisited((v) => !v)}
                  isPlaying={simIsPlaying}
                  playSpeed={simPlaySpeed}
                  onTogglePlay={handleTogglePlaySimulation}
                  onChangePlaySpeed={setSimPlaySpeed}
                  pausedAtBreakpoint={simPausedAtBreakpoint}
                  isStale={simStale}
                  scenarios={simScenarios}
                  activeScenarioId={activeScenarioId}
                  matrixReport={simMatrixReport}
                  locale={locale}
                  onChangeInputContext={(text) => {
                    setSimInputText(text);
                    setSimStale(true);
                  }}
                  onAutoInferContext={handleAutoInferContext}
                  onChangeScopedOverride={handleChangeScopedOverride}
                  onClearAllOverrides={handleClearAllOverrides}
                  onToggleBreakpoint={handleToggleBreakpoint}
                  onRunOrContinue={handleRunOrContinueSimulation}
                  onStepPrev={handleStepPrevSimulation}
                  onStepNext={handleStepNextSimulation}
                  onReset={handleResetSimulation}
                  onSelectStep={(idx) => {
                    setSimIsPlaying(false);
                    setActiveSimStepIdx(idx);
                  }}
                  onLocateStepInSource={handleLocateSimStepInSource}
                  onApplyScenario={handleApplyScenario}
                  onRunAllScenarios={handleRunAllScenarios}
                  onSaveCustomScenario={handleSaveCustomScenario}
                  onDeleteCustomScenario={handleDeleteCustomScenario}
                  onExportReport={handleExportSimReport}
                />
              )}
            </div>
          </div>
        )}

        {activeView === 'json' && (
          <div className="flex-1 h-full min-w-0">
            <JsonEditorPanel
              format={sourceFormat}
              onChangeFormat={setSourceFormat}
              fileMode={fileMode}
              onChangeFileMode={setFileMode}
              logicText={activeSplitOutput.logicText}
              layoutText={activeSplitOutput.layoutText}
              combinedText={activeCombinedText}
              logicFileName={activeSplitOutput.logicFileName}
              layoutFileName={activeSplitOutput.layoutFileName}
              onApplyLogicSource={handleApplyLogicSource}
              onApplyLayoutSource={handleApplyLayoutSource}
              onApplyCombinedSource={handleApplyCombinedSource}
              onExportLogicOnly={() => handleExportLogicOnly(sourceFormat)}
              onExportLayoutOnly={() => handleExportLayoutOnly(sourceFormat)}
              onExportSplitZip={() => handleExportSplitZip(sourceFormat)}
              onExportCombined={() => handleExportCombined(sourceFormat)}
              displayLayout="side-by-side"
              locale={locale}
            />
          </div>
        )}

        {/* Transient subtle toast feedback */}
        <AnimatePresence>
          {statusMessage && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18 }}
              role="status"
              aria-live="polite"
              onClick={dismissNotice}
              title={locale === 'zh-TW' ? '點擊關閉提示' : 'Click to dismiss'}
              className="fixed bottom-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium shadow-lg cursor-pointer"
            >
              {statusMessage}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <AiLayoutModal
        open={aiLayoutOpen}
        onClose={() => setAiLayoutOpen(false)}
        graph={graph}
        locale={locale}
        onApplyLayout={handleApplyAiLayout}
        onRunBasicAutoLayout={() => {
          handleAutoLayout();
          setAiLayoutOpen(false);
        }}
      />
    </div>
  );
}
