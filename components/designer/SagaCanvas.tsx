'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  RotateCcw,
  Trash2,
  Plus,
  GitBranch,
  CheckCircle2,
  ArrowUpRight,
  Undo2,
  AlertOctagon,
  Cpu,
  Code2,
  Layers,
  XCircle,
  Play,
  CornerDownRight,
  FolderOpen,
  Pin,
  CircleDot,
  Lock,
  Unlock,
} from 'lucide-react';
import {
  EdgeAnchorOverride,
  Point,
  SagaEdge,
  SagaGraph,
  SagaNode,
  SeataEdgeType,
  SeataStateType,
  SimulationResult,
  ValidationIssue,
} from '@/lib/saga/types';
import {
  computeGraphEdgeRoutes,
  getNodeCenter,
  projectPointToNodePerimeter,
  RoutedCatchAnchor,
} from '@/lib/saga/edgeRouting';
import { InteractionMode } from './ElementPalette';
import { Locale, UI_COPY } from '@/lib/saga/i18n';
import { computeSmartPanForBounds, ViewportBounds } from '@/lib/saga/sourceLocator';
import {
  computeNodeRelationHighlight,
  RelationHighlightAnchor,
  RelationHighlightScope,
} from '@/lib/saga/relationHighlight';
import CanvasRelationBar from './CanvasRelationBar';
import CanvasSpotlightControl from './CanvasSpotlightControl';
import {
  canResetEdgeAnchor,
  canStartEdgeAnchorDrag,
  canStartNodeDrag,
  computeDraggedNodePosition,
} from '@/lib/saga/canvasInteraction';

export interface CanvasFocusRequest {
  kind: 'node' | 'edge';
  id: string;
  forceCenter: boolean;
  nonce: number;
}

interface SagaCanvasProps {
  graph: SagaGraph;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  mode: InteractionMode;
  validationIssues: ValidationIssue[];
  simulationResult: SimulationResult | null;
  activeSimStepIndex: number | null;
  locale: Locale;
  onSelectNode: (nodeId: string | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
  onMoveNode: (nodeId: string, x: number, y: number, commit: boolean) => void;
  onUpdateEdgeAnchor?: (
    edgeId: string,
    anchor: EdgeAnchorOverride | undefined,
    commit: boolean
  ) => void;
  onDropNewNode: (type: SeataStateType, x: number, y: number) => void;
  onConnectNodes: (sourceId: string, targetId: string, edgeType?: SeataEdgeType) => void;
  onQuickAppendNode: (sourceId: string, targetType: SeataStateType, asCompensation?: boolean) => void;
  onDeleteNode: (nodeId: string) => void;
  onChangeMode: (mode: InteractionMode) => void;
  activeMachineKey?: string;
  availableMachineNames?: ReadonlySet<string>;
  onOpenSubStateMachine?: (nodeId: string) => void;
  focusRequest?: CanvasFocusRequest | null;
  relationHighlightEnabled?: boolean;
  relationHighlightScope?: RelationHighlightScope;
  relationFlowAnimated?: boolean;
  pinnedRelationAnchor?: RelationHighlightAnchor | null;
  onToggleRelationHighlight?: () => void;
  onChangeRelationScope?: (scope: RelationHighlightScope) => void;
  onToggleRelationFlow?: () => void;
  onTogglePinRelation?: (anchor: RelationHighlightAnchor | null) => void;
  onJumpToRelationNode?: (nodeId: string) => void;
  onClearRelationFocus?: () => void;
  isSimulationMode?: boolean;
  simDimUnvisited?: boolean;
  simBreakpoints?: ReadonlySet<string>;
  simOverriddenNodeIds?: ReadonlySet<string>;
  onToggleSimBreakpoint?: (nodeId: string) => void;
  canvasLocked?: boolean;
  onToggleCanvasLock?: () => void;
}

export default function SagaCanvas({
  graph,
  selectedNodeId,
  selectedEdgeId,
  mode,
  validationIssues,
  simulationResult,
  activeSimStepIndex,
  locale,
  onSelectNode,
  onSelectEdge,
  onMoveNode,
  onUpdateEdgeAnchor,
  onDropNewNode,
  onConnectNodes,
  onQuickAppendNode,
  onDeleteNode,
  onChangeMode,
  activeMachineKey,
  availableMachineNames,
  onOpenSubStateMachine,
  focusRequest = null,
  relationHighlightEnabled = true,
  relationHighlightScope = 'direct',
  relationFlowAnimated = true,
  pinnedRelationAnchor = null,
  onToggleRelationHighlight,
  onChangeRelationScope,
  onToggleRelationFlow,
  onTogglePinRelation,
  onJumpToRelationNode,
  onClearRelationFocus,
  isSimulationMode = false,
  simDimUnvisited = true,
  simBreakpoints,
  simOverriddenNodeIds,
  onToggleSimBreakpoint,
  canvasLocked = false,
  onToggleCanvasLock,
}: SagaCanvasProps) {
  const t = UI_COPY[locale];
  const containerRef = useRef<HTMLDivElement>(null);

  const [pan, setPan] = useState<Point>({ x: 32, y: 24 });
  const [zoom, setZoom] = useState<number>(1);
  const panRef = useRef<Point>({ x: 32, y: 24 });
  const zoomRef = useRef<number>(1);
  const panAnimRafRef = useRef<number | null>(null);
  const lastHandledFocusNonceRef = useRef<number>(0);

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  const cancelPanAnimation = useCallback(() => {
    if (panAnimRafRef.current !== null) {
      cancelAnimationFrame(panAnimRafRef.current);
      panAnimRafRef.current = null;
    }
  }, []);

  useEffect(() => cancelPanAnimation, [cancelPanAnimation]);

  const [draggingNode, setDraggingNode] = useState<{
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const [panning, setPanning] = useState<{
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);

  const [connectingFrom, setConnectingFrom] = useState<{
    sourceId: string;
    edgeType?: SeataEdgeType;
    cursor: Point;
  } | null>(null);

  const [draggingCatchAnchor, setDraggingCatchAnchor] = useState<{
    edgeId: string;
    sourceId: string;
    startClientX: number;
    startClientY: number;
    moved: boolean;
  } | null>(null);

  const nodeMap = useMemo(
    () => new Map(graph.nodes.map((n) => [n.id, n])),
    [graph.nodes]
  );

  const nodeIssueSeverity = useMemo(() => {
    const map = new Map<string, 'error' | 'warning'>();
    validationIssues.forEach((issue) => {
      if (!issue.nodeId) return;
      const existing = map.get(issue.nodeId);
      if (issue.severity === 'error' || !existing) {
        map.set(issue.nodeId, issue.severity);
      }
    });
    return map;
  }, [validationIssues]);

  // Machine-scoped simulation highlights up to activeSimStepIndex
  const simHighlights = useMemo(() => {
    if (!simulationResult) {
      return {
        visitedNodes: new Set<string>(),
        visitedEdges: new Set<string>(),
        compensatedNodes: new Set<string>(),
        failedNodes: new Set<string>(),
        stepNumberByNode: new Map<string, number>(),
        activeNodeId: null as string | null,
      };
    }
    const maxIdx =
      activeSimStepIndex !== null
        ? Math.min(activeSimStepIndex, simulationResult.steps.length - 1)
        : simulationResult.steps.length - 1;
    const sliced = simulationResult.steps.slice(0, maxIdx + 1);
    const currentMachine = graph.meta.name;
    const visitedNodes = new Set<string>();
    const visitedEdges = new Set<string>();
    const compensatedNodes = new Set<string>();
    const failedNodes = new Set<string>();
    const stepNumberByNode = new Map<string, number>();

    sliced.forEach((step) => {
      if (step.machineName !== currentMachine) return;
      const nid = step.targetNodeId || step.nodeId;
      const eid = step.targetEdgeId || step.edgeId;
      visitedNodes.add(nid);
      if (eid) visitedEdges.add(eid);
      if (step.status === 'COMPENSATED') compensatedNodes.add(nid);
      if (step.status === 'FA') failedNodes.add(nid);
      stepNumberByNode.set(nid, step.stepNumber);
    });

    const latest = sliced.length > 0 ? sliced[sliced.length - 1] : null;
    const activeNodeId =
      latest && latest.machineName === currentMachine
        ? latest.targetNodeId || latest.nodeId
        : null;

    return {
      visitedNodes,
      visitedEdges,
      compensatedNodes,
      failedNodes,
      stepNumberByNode,
      activeNodeId,
    };
  }, [simulationResult, activeSimStepIndex, graph.meta.name]);

  const hasActiveSimulation = simulationResult !== null;

  const effectiveRelationAnchor = useMemo<RelationHighlightAnchor | null>(() => {
    if (!relationHighlightEnabled || hasActiveSimulation) return null;
    if (pinnedRelationAnchor) {
      if (
        pinnedRelationAnchor.kind === 'node' &&
        nodeMap.has(pinnedRelationAnchor.id)
      ) {
        return pinnedRelationAnchor;
      }
      if (
        pinnedRelationAnchor.kind === 'edge' &&
        graph.edges.some((e) => e.id === pinnedRelationAnchor.id)
      ) {
        return pinnedRelationAnchor;
      }
    }
    if (selectedNodeId && nodeMap.has(selectedNodeId)) {
      return { kind: 'node', id: selectedNodeId };
    }
    if (selectedEdgeId && graph.edges.some((e) => e.id === selectedEdgeId)) {
      return { kind: 'edge', id: selectedEdgeId };
    }
    return null;
  }, [
    relationHighlightEnabled,
    hasActiveSimulation,
    pinnedRelationAnchor,
    selectedNodeId,
    selectedEdgeId,
    nodeMap,
    graph.edges,
  ]);

  const relationHighlight = useMemo(
    () =>
      computeNodeRelationHighlight(
        graph,
        effectiveRelationAnchor,
        relationHighlightScope
      ),
    [graph, effectiveRelationAnchor, relationHighlightScope]
  );

  const isPinnedEffective = Boolean(
    pinnedRelationAnchor &&
      effectiveRelationAnchor &&
      pinnedRelationAnchor.kind === effectiveRelationAnchor.kind &&
      pinnedRelationAnchor.id === effectiveRelationAnchor.id
  );

  // Render dimmed edges underneath highlighted edges so focused paths stay visually crisp
  const orderedEdges = useMemo(() => {
    if (!relationHighlight.active) return graph.edges;
    const dimmed: SagaEdge[] = [];
    const highlighted: SagaEdge[] = [];
    const topPriority: SagaEdge[] = [];
    graph.edges.forEach((edge) => {
      const rel = relationHighlight.edgeHighlights.get(edge.id);
      if (selectedEdgeId === edge.id || rel?.direction === 'focus') {
        topPriority.push(edge);
      } else if (rel) {
        highlighted.push(edge);
      } else {
        dimmed.push(edge);
      }
    });
    return [...dimmed, ...highlighted, ...topPriority];
  }, [graph.edges, relationHighlight, selectedEdgeId]);

  const screenToCanvas = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan, zoom]
  );

  const handleFitView = useCallback((): boolean => {
    cancelPanAnimation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 10 || rect.height < 10) return false;
    if (graph.nodes.length === 0) return true;
    const minX = Math.min(...graph.nodes.map((n) => n.x));
    const minY = Math.min(...graph.nodes.map((n) => n.y));
    const maxX = Math.max(...graph.nodes.map((n) => n.x + n.width));
    const maxY = Math.max(...graph.nodes.map((n) => n.y + n.height));
    const contentW = Math.max(200, maxX - minX + 120);
    const contentH = Math.max(200, maxY - minY + 150);
    const nextZoom = Math.min(
      1.05,
      Math.max(0.15, Math.min(rect.width / contentW, rect.height / contentH))
    );
    const nextPanX = (rect.width - (maxX - minX) * nextZoom) / 2 - minX * nextZoom;
    const nextPanY = (rect.height - (maxY - minY) * nextZoom) / 2 - minY * nextZoom;
    const roundedZoom = Number(nextZoom.toFixed(2));
    const nextPan = { x: Math.round(nextPanX), y: Math.round(nextPanY) };
    zoomRef.current = roundedZoom;
    panRef.current = nextPan;
    setZoom(roundedZoom);
    setPan(nextPan);
    return true;
  }, [graph.nodes, cancelPanAnimation]);

  const didAutoFitRef = useRef<string | null>(null);
  const pendingAutoFitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const key = `${activeMachineKey ?? ''}:${graph.meta.name}:${graph.meta.version}`;
    if (didAutoFitRef.current === key) {
      pendingAutoFitKeyRef.current = null;
      return;
    }
    pendingAutoFitKeyRef.current = key;
    const timer = requestAnimationFrame(() => {
      if (handleFitView()) {
        didAutoFitRef.current = key;
        pendingAutoFitKeyRef.current = null;
      }
    });
    return () => cancelAnimationFrame(timer);
  }, [activeMachineKey, graph.meta.name, graph.meta.version, handleFitView]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width < 10 || height < 10) return;
      const pendingKey = pendingAutoFitKeyRef.current;
      if (pendingKey && didAutoFitRef.current !== pendingKey && rafId === 0) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          const currentPending = pendingAutoFitKeyRef.current;
          if (currentPending && didAutoFitRef.current !== currentPending) {
            if (handleFitView()) {
              didAutoFitRef.current = currentPending;
              pendingAutoFitKeyRef.current = null;
            }
          }
        });
      }
    });
    observer.observe(el);
    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [handleFitView]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    cancelPanAnimation();
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.08 : 0.08;
      setZoom((prev) => Math.min(2, Math.max(0.15, Number((prev + delta).toFixed(2)))));
    } else {
      setPan((prev) => ({
        x: prev.x - e.deltaX * 0.6,
        y: prev.y - e.deltaY * 0.6,
      }));
    }
  };

  useEffect(() => {
    if (!draggingNode && !panning && !connectingFrom && !draggingCatchAnchor) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (draggingCatchAnchor) {
        if (canvasLocked) return;
        const dist = Math.hypot(
          e.clientX - draggingCatchAnchor.startClientX,
          e.clientY - draggingCatchAnchor.startClientY
        );
        if (!draggingCatchAnchor.moved && dist > 3) {
          setDraggingCatchAnchor((prev) => (prev ? { ...prev, moved: true } : null));
        }
        const sourceNode = nodeMap.get(draggingCatchAnchor.sourceId);
        if (sourceNode && onUpdateEdgeAnchor && dist > 3) {
          const pt = screenToCanvas(e.clientX, e.clientY);
          const nextAnchor = projectPointToNodePerimeter(sourceNode, pt);
          onUpdateEdgeAnchor(draggingCatchAnchor.edgeId, nextAnchor, false);
        }
      } else if (draggingNode) {
        const nextPos = computeDraggedNodePosition({
          origX: draggingNode.origX,
          origY: draggingNode.origY,
          startClientX: draggingNode.startClientX,
          startClientY: draggingNode.startClientY,
          clientX: e.clientX,
          clientY: e.clientY,
          zoom,
          alreadyMoved: draggingNode.moved,
          canvasLocked,
        });
        if (!nextPos.moved) return;
        if (!draggingNode.moved) {
          setDraggingNode((prev) => (prev ? { ...prev, moved: true } : null));
        }
        onMoveNode(draggingNode.id, nextPos.x, nextPos.y, false);
      } else if (panning) {
        setPan({
          x: panning.origPanX + (e.clientX - panning.startClientX),
          y: panning.origPanY + (e.clientY - panning.startClientY),
        });
      } else if (connectingFrom) {
        const pt = screenToCanvas(e.clientX, e.clientY);
        setConnectingFrom((prev) => (prev ? { ...prev, cursor: pt } : null));
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (draggingCatchAnchor) {
        if (!canvasLocked) {
          const dist = Math.hypot(
            e.clientX - draggingCatchAnchor.startClientX,
            e.clientY - draggingCatchAnchor.startClientY
          );
          if ((draggingCatchAnchor.moved || dist > 3) && onUpdateEdgeAnchor) {
            const sourceNode = nodeMap.get(draggingCatchAnchor.sourceId);
            if (sourceNode) {
              const pt = screenToCanvas(e.clientX, e.clientY);
              const nextAnchor = projectPointToNodePerimeter(sourceNode, pt);
              onUpdateEdgeAnchor(draggingCatchAnchor.edgeId, nextAnchor, true);
            }
          }
        }
        setDraggingCatchAnchor(null);
      }
      if (draggingNode) {
        if (!canvasLocked && draggingNode.moved) {
          const nextPos = computeDraggedNodePosition({
            origX: draggingNode.origX,
            origY: draggingNode.origY,
            startClientX: draggingNode.startClientX,
            startClientY: draggingNode.startClientY,
            clientX: e.clientX,
            clientY: e.clientY,
            zoom,
            alreadyMoved: true,
            canvasLocked,
          });
          if (nextPos.moved) {
            onMoveNode(draggingNode.id, nextPos.x, nextPos.y, true);
          }
        }
        setDraggingNode(null);
      }
      if (panning) {
        setPanning(null);
      }
      if (connectingFrom) {
        // Check if released over a node
        const pt = screenToCanvas(e.clientX, e.clientY);
        const hit = graph.nodes.find(
          (n) =>
            n.id !== connectingFrom.sourceId &&
            pt.x >= n.x - 10 &&
            pt.x <= n.x + n.width + 10 &&
            pt.y >= n.y - 10 &&
            pt.y <= n.y + n.height + 10
        );
        if (hit) {
          onConnectNodes(connectingFrom.sourceId, hit.id, connectingFrom.edgeType);
          onChangeMode('select');
        }
        setConnectingFrom(null);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [
    draggingCatchAnchor,
    draggingNode,
    panning,
    connectingFrom,
    canvasLocked,
    zoom,
    graph.nodes,
    nodeMap,
    onMoveNode,
    onUpdateEdgeAnchor,
    onConnectNodes,
    onChangeMode,
    screenToCanvas,
  ]);

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.canvasBg === 'true') {
      cancelPanAnimation();
      onSelectNode(null);
      onSelectEdge(null);
      setConnectingFrom(null);
      setPanning({
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      });
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const stateType = e.dataTransfer.getData(
      'application/x-seata-state-type'
    ) as SeataStateType;
    if (!stateType) return;
    const pt = screenToCanvas(e.clientX, e.clientY);
    onDropNewNode(stateType, Math.round(pt.x / 10) * 10, Math.round(pt.y / 10) * 10);
  };

  const handleNodeMouseDown = (
    e: React.MouseEvent,
    node: SagaNode
  ) => {
    e.stopPropagation();

    if (mode !== 'select') {
      const edgeType: SeataEdgeType | undefined =
        mode === 'compensate'
          ? 'Compensation'
          : mode === 'catch'
            ? 'Catch'
            : undefined;
      if (!connectingFrom) {
        setConnectingFrom({
          sourceId: node.id,
          edgeType,
          cursor: getNodeCenter(node),
        });
      } else if (connectingFrom.sourceId !== node.id) {
        onConnectNodes(connectingFrom.sourceId, node.id, edgeType);
        setConnectingFrom(null);
        onChangeMode('select');
      }
      return;
    }

    cancelPanAnimation();
    onSelectNode(node.id);
    if (canStartNodeDrag({ mode, canvasLocked })) {
      setDraggingNode({
        id: node.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: node.x,
        origY: node.y,
        moved: false,
      });
    }
  };

  const startPortConnection = (
    e: React.MouseEvent,
    node: SagaNode,
    edgeType?: SeataEdgeType
  ) => {
    e.stopPropagation();
    const pt = screenToCanvas(e.clientX, e.clientY);
    setConnectingFrom({
      sourceId: node.id,
      edgeType,
      cursor: pt,
    });
  };

  // Obstacle-aware edge paths and collision-free edge label coordinates
  const routedEdges = useMemo(
    () => computeGraphEdgeRoutes(graph.nodes, graph.edges),
    [graph.nodes, graph.edges]
  );

  // Group dynamic 360° Catch boundary anchors by source node
  const catchAnchorsBySource = useMemo(() => {
    const map = new Map<
      string,
      Array<{ edge: SagaEdge; anchor: RoutedCatchAnchor }>
    >();
    routedEdges.forEach((route) => {
      if (route.edge.type === 'Catch' && route.catchAnchor) {
        const list = map.get(route.edge.source) ?? [];
        list.push({ edge: route.edge, anchor: route.catchAnchor });
        map.set(route.edge.source, list);
      }
    });
    return map;
  }, [routedEdges]);

  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) ?? null : null;

  const focusKind = focusRequest?.kind ?? null;
  const focusId = focusRequest?.id ?? null;
  const focusForceCenter = focusRequest?.forceCenter ?? false;
  const focusNonce = focusRequest?.nonce ?? 0;

  // Smart viewport pan-into-view when focused from source editor / validation / VS Code host
  useEffect(() => {
    if (!focusKind || !focusId || focusNonce <= 0) return;
    if (lastHandledFocusNonceRef.current === focusNonce) return;
    lastHandledFocusNonceRef.current = focusNonce;

    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    let bounds: ViewportBounds | null = null;
    if (focusKind === 'node') {
      const targetNode = nodeMap.get(focusId);
      if (targetNode) {
        bounds = {
          minX: targetNode.x,
          minY: targetNode.y,
          maxX: targetNode.x + targetNode.width,
          maxY: targetNode.y + targetNode.height + 24,
        };
      }
    } else {
      const route = routedEdges.get(focusId);
      if (route) {
        const focalX =
          route.labelPos?.x ?? (route.start.x + route.end.x) / 2;
        const focalY =
          route.labelPos?.y ?? (route.start.y + route.end.y) / 2;
        bounds = {
          minX: focalX - 56,
          minY: focalY - 36,
          maxX: focalX + 56,
          maxY: focalY + 36,
        };
      }
    }

    if (!bounds) return;

    const startPan = panRef.current;
    const activeZoom = zoomRef.current;
    const { shouldPan, targetPan } = computeSmartPanForBounds({
      bounds,
      viewportWidth: rect.width,
      viewportHeight: rect.height,
      currentPan: startPan,
      zoom: activeZoom,
      forceCenter: focusForceCenter,
      padding: 72,
    });

    if (!shouldPan) return;

    cancelPanAnimation();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      panRef.current = targetPan;
      setPan(targetPan);
      return;
    }

    const durationMs = 280;
    const startTime = performance.now();
    const dx = targetPan.x - startPan.x;
    const dy = targetPan.y - startPan.y;

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextPan = {
        x: Math.round(startPan.x + dx * eased),
        y: Math.round(startPan.y + dy * eased),
      };
      panRef.current = nextPan;
      setPan(nextPan);
      if (progress < 1) {
        panAnimRafRef.current = requestAnimationFrame(step);
      } else {
        panAnimRafRef.current = null;
      }
    };

    panAnimRafRef.current = requestAnimationFrame(step);
  }, [focusKind, focusId, focusForceCenter, focusNonce, nodeMap, routedEdges, cancelPanAnimation]);

  const renderNodeIcon = (node: SagaNode) => {
    switch (node.type) {
      case 'StartState':
        return <Play className="w-4 h-4 text-emerald-600 dark:text-emerald-400 fill-current" />;
      case 'ServiceTask':
        return (
          <Cpu
            className={`w-3.5 h-3.5 shrink-0 ${
              node.isForCompensation
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-blue-600 dark:text-blue-400'
            }`}
          />
        );
      case 'ScriptTask':
        return <Code2 className="w-3.5 h-3.5 shrink-0 text-cyan-600 dark:text-cyan-400" />;
      case 'SubStateMachine':
        return <Layers className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-sky-400" />;
      case 'CompensationTrigger':
        return <Undo2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />;
      case 'Succeed':
        return <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />;
      case 'Fail':
        return <XCircle className="w-5 h-5 text-red-600 dark:text-red-400" />;
      default:
        return <GitBranch className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
    }
  };

  return (
    <div
      ref={containerRef}
      data-testid="saga-canvas"
      data-canvas-locked={canvasLocked ? 'true' : 'false'}
      onMouseDown={handleCanvasMouseDown}
      onWheel={handleWheel}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      className={`relative flex-1 h-full overflow-hidden saga-canvas-grid bg-slate-50 dark:bg-slate-950 select-none ${
        panning
          ? 'cursor-grabbing'
          : mode !== 'select'
            ? 'cursor-crosshair'
            : 'cursor-default'
      }`}
    >
      {/* Active connection mode banner */}
      {mode !== 'select' && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium shadow-md flex items-center gap-3">
          <span>
            {mode === 'connect' &&
              (locale === 'zh-TW'
                ? '連線模式：點選或拖曳來源節點至目標節點'
                : 'Connect mode: click or drag from source to target state')}
            {mode === 'compensate' &&
              (locale === 'zh-TW'
                ? '補償綁定模式：從正向任務連線至補償任務'
                : 'Compensation mode: link a forward task to its CompensateState')}
            {mode === 'catch' &&
              (locale === 'zh-TW'
                ? '例外捕獲模式：從任務連線至異常處理節點 (Catch)'
                : 'Catch mode: link a task to its exception handler state')}
          </span>
          <button
            type="button"
            onClick={() => {
              setConnectingFrom(null);
              onChangeMode('select');
            }}
            className="underline text-blue-300 dark:text-blue-700 cursor-pointer"
          >
            {locale === 'zh-TW' ? '取消' : 'Cancel'}
          </button>
        </div>
      )}

      {/* Top-Center Floating Upstream/Downstream Quick-Jump Bar */}
      <AnimatePresence>
        {relationHighlight.active && !connectingFrom && (
          <CanvasRelationBar
            highlight={relationHighlight}
            isPinned={isPinnedEffective}
            locale={locale}
            hasBannerAbove={mode !== 'select'}
            onJumpToNode={(nodeId) => {
              if (onJumpToRelationNode) {
                onJumpToRelationNode(nodeId);
              } else {
                onSelectNode(nodeId);
              }
            }}
            onToggleScope={() =>
              onChangeRelationScope?.(
                relationHighlightScope === 'direct' ? 'lineage' : 'direct'
              )
            }
            onTogglePin={() => {
              if (!onTogglePinRelation) return;
              if (isPinnedEffective) {
                onTogglePinRelation(null);
              } else if (effectiveRelationAnchor) {
                onTogglePinRelation(effectiveRelationAnchor);
              }
            }}
            onClear={() => {
              if (onClearRelationFocus) {
                onClearRelationFocus();
              } else {
                onTogglePinRelation?.(null);
                onSelectNode(null);
                onSelectEdge(null);
              }
            }}
          />
        )}
      </AnimatePresence>

      {/* Transform Viewport */}
      <div
        data-canvas-bg="true"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: '0 0',
        }}
        className="absolute inset-0 w-full h-full"
      >
        {/* SVG Edges Layer */}
        <svg
          data-canvas-bg="true"
          className="absolute inset-0 overflow-visible pointer-events-none"
          width="1"
          height="1"
        >
          <defs>
            <marker
              id="arrow-default"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748B" />
            </marker>
            <marker
              id="arrow-selected"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#2563EB" />
            </marker>
            <marker
              id="arrow-catch"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#D97706" />
            </marker>
            <marker
              id="arrow-comp"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#4F46E5" />
            </marker>
            <marker
              id="arrow-sim"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
            </marker>
            <marker
              id="arrow-upstream"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#0891B2" />
            </marker>
            <marker
              id="arrow-downstream"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
            </marker>
            <marker
              id="arrow-both"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#7C3AED" />
            </marker>
          </defs>

          {orderedEdges.map((edge) => {
            const route = routedEdges.get(edge.id);
            if (!route) return null;
            const { path, start } = route;

            const isSelected = selectedEdgeId === edge.id;
            const isSimVisited = simHighlights.visitedEdges.has(edge.id);
            const edgeRel = relationHighlight.edgeHighlights.get(edge.id);
            const isRelHighlighted = Boolean(edgeRel);
            const isRelDimmed = relationHighlight.active && !isRelHighlighted;

            const stroke = isSelected || edgeRel?.direction === 'focus'
              ? '#2563EB'
              : isSimVisited
                ? edge.type === 'Compensation'
                  ? '#4F46E5'
                  : edge.type === 'Catch'
                    ? '#D97706'
                    : '#059669'
                : edgeRel
                  ? edge.type === 'Compensation'
                    ? '#4F46E5'
                    : edge.type === 'Catch'
                      ? '#D97706'
                      : edgeRel.direction === 'upstream'
                        ? '#0891B2'
                        : edgeRel.direction === 'downstream'
                          ? '#059669'
                          : '#7C3AED'
                  : edge.type === 'Compensation'
                    ? '#6366F1'
                    : edge.type === 'Catch'
                      ? '#D97706'
                      : '#64748B';

            const markerEnd = isSelected || edgeRel?.direction === 'focus'
              ? 'url(#arrow-selected)'
              : isSimVisited
                ? edge.type === 'Compensation'
                  ? 'url(#arrow-comp)'
                  : edge.type === 'Catch'
                    ? 'url(#arrow-catch)'
                    : 'url(#arrow-sim)'
                : edgeRel
                  ? edge.type === 'Compensation'
                    ? 'url(#arrow-comp)'
                    : edge.type === 'Catch'
                      ? 'url(#arrow-catch)'
                      : edgeRel.direction === 'upstream'
                        ? 'url(#arrow-upstream)'
                        : edgeRel.direction === 'downstream'
                          ? 'url(#arrow-downstream)'
                          : 'url(#arrow-both)'
                  : edge.type === 'Compensation'
                    ? 'url(#arrow-comp)'
                    : edge.type === 'Catch'
                      ? 'url(#arrow-catch)'
                      : 'url(#arrow-default)';

            const flowOverlayStroke =
              isSelected || edgeRel?.direction === 'focus'
                ? '#93C5FD'
                : edge.type === 'Compensation'
                  ? '#A5B4FC'
                  : edge.type === 'Catch'
                    ? '#FCD34D'
                    : edgeRel?.direction === 'upstream'
                      ? '#67E8F9'
                      : edgeRel?.direction === 'downstream'
                        ? '#6EE7B7'
                        : '#C4B5FD';

            const strokeDasharray =
              edge.type === 'Compensation'
                ? '6 4'
                : edge.type === 'Catch'
                  ? '4 3'
                  : undefined;

            const isEdgePulseTarget =
              isSelected &&
              focusKind === 'edge' &&
              focusId === edge.id &&
              focusNonce > 0;

            const isSimDimmedEdge =
              hasActiveSimulation &&
              simDimUnvisited &&
              !isSimVisited &&
              !isSelected;

            return (
              <g
                key={edge.id}
                data-testid={`saga-edge-${edge.id}`}
                data-selected={isSelected ? 'true' : 'false'}
                data-relation-direction={
                  edgeRel?.direction ?? (isRelDimmed ? 'dimmed' : 'none')
                }
                style={{
                  opacity: isRelDimmed ? 0.16 : isSimDimmedEdge ? 0.2 : 1,
                }}
                className="pointer-events-auto transition-opacity duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
              >
                {/* Soft single-pulse locate halo when synced from source/validation */}
                {isEdgePulseTarget && (
                  <path
                    key={`edge-pulse-${focusNonce}`}
                    data-testid={`edge-locate-pulse-${edge.id}`}
                    d={path}
                    fill="none"
                    stroke="#3B82F6"
                    strokeLinecap="round"
                    className="pointer-events-none saga-edge-locate-pulse"
                  />
                )}
                {/* Invisible wider hit target */}
                <path
                  d={path}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className="cursor-pointer"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onSelectEdge(edge.id);
                  }}
                />
                <path
                  d={path}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={
                    isSelected || isSimVisited || isRelHighlighted ? 2.6 : 1.75
                  }
                  strokeDasharray={strokeDasharray}
                  markerEnd={markerEnd}
                  className="cursor-pointer transition-colors"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onSelectEdge(edge.id);
                  }}
                />
                {/* Subtle directional flow pulse overlay preserving solid/dashed base semantics */}
                {isRelHighlighted && relationFlowAnimated && !hasActiveSimulation && (
                  <path
                    d={path}
                    fill="none"
                    stroke={flowOverlayStroke}
                    strokeWidth={2.75}
                    className="pointer-events-none saga-edge-flow-overlay"
                  />
                )}
                {/* Default branch BPMN slash marker */}
                {edge.type === 'Default' && (
                  <line
                    x1={start.x + 8}
                    y1={start.y - 6}
                    x2={start.x + 14}
                    y2={start.y + 6}
                    stroke={stroke}
                    strokeWidth={2}
                  />
                )}
              </g>
            );
          })}

          {/* Live rubber-band line while dragging a connection */}
          {connectingFrom && nodeMap.has(connectingFrom.sourceId) && (
            <line
              x1={getNodeCenter(nodeMap.get(connectingFrom.sourceId)!).x}
              y1={getNodeCenter(nodeMap.get(connectingFrom.sourceId)!).y}
              x2={connectingFrom.cursor.x}
              y2={connectingFrom.cursor.y}
              stroke={
                connectingFrom.edgeType === 'Compensation'
                  ? '#4F46E5'
                  : connectingFrom.edgeType === 'Catch'
                    ? '#D97706'
                    : '#2563EB'
              }
              strokeWidth={2}
              strokeDasharray="5 4"
            />
          )}
        </svg>

        {/* HTML Interactive Nodes Layer (accessible, crisp typography, crisp focus rings) */}
        {graph.nodes.map((node) => {
          const isSelected = selectedNodeId === node.id;
          const severity = nodeIssueSeverity.get(node.id);
          const nodeCatchAnchors = catchAnchorsBySource.get(node.id) ?? [];
          const isSimActive = simHighlights.activeNodeId === node.id;
          const isSimVisited = simHighlights.visitedNodes.has(node.id);
          const isSimCompensated = simHighlights.compensatedNodes.has(node.id);
          const isSimFailed = simHighlights.failedNodes.has(node.id);
          const simStepNum = simHighlights.stepNumberByNode.get(node.id);
          const hasSimBreakpoint = Boolean(simBreakpoints?.has(node.id));
          const hasSimOverride = Boolean(simOverriddenNodeIds?.has(node.id));
          const isSimDimmedNode =
            hasActiveSimulation &&
            simDimUnvisited &&
            !isSimVisited &&
            !isSelected &&
            !hasSimBreakpoint &&
            !hasSimOverride;

          const nodeRel = relationHighlight.nodeHighlights.get(node.id);
          const isRelDimmed = relationHighlight.active && !nodeRel;
          const isPinnedFocalNode =
            isPinnedEffective &&
            effectiveRelationAnchor?.kind === 'node' &&
            effectiveRelationAnchor.id === node.id;

          const simRingClass = isSimActive
            ? 'ring-3 ring-blue-500 ring-offset-2 dark:ring-offset-slate-950'
            : isSimFailed
              ? 'ring-2 ring-red-500 ring-offset-1 dark:ring-offset-slate-950'
              : isSimCompensated
                ? 'ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-slate-950'
                : isSimVisited
                  ? 'ring-2 ring-emerald-500 ring-offset-1 dark:ring-offset-slate-950'
                  : '';

          const relationRingClass = !hasActiveSimulation && nodeRel
            ? nodeRel.role === 'focus'
              ? 'ring-2 ring-blue-600 dark:ring-blue-400 ring-offset-2 dark:ring-offset-slate-950 shadow-sm'
              : nodeRel.role === 'upstream'
                ? 'ring-2 ring-cyan-600 dark:ring-cyan-400 ring-offset-2 dark:ring-offset-slate-950 shadow-sm'
                : nodeRel.role === 'downstream'
                  ? 'ring-2 ring-emerald-600 dark:ring-emerald-400 ring-offset-2 dark:ring-offset-slate-950 shadow-sm'
                  : 'ring-2 ring-violet-600 dark:ring-violet-400 ring-offset-2 dark:ring-offset-slate-950 shadow-sm'
            : '';

          const secondaryRingClass = simRingClass || relationRingClass;

          const isCircle =
            node.type === 'StartState' ||
            node.type === 'Succeed' ||
            node.type === 'Fail' ||
            node.type === 'CompensationTrigger';

          const isDiamond = node.type === 'Choice';
          const isNodePulseTarget =
            isSelected &&
            focusKind === 'node' &&
            focusId === node.id &&
            focusNonce > 0;

          return (
            <div
              key={node.id}
              data-testid={`saga-node-${node.id}`}
              data-selected={isSelected ? 'true' : 'false'}
              data-relation-role={
                nodeRel?.role ?? (isRelDimmed ? 'dimmed' : 'none')
              }
              style={{
                left: node.x,
                top: node.y,
                width: node.width,
                height: node.height,
              }}
              className={`absolute group transition-[opacity,filter] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                isRelDimmed
                  ? 'opacity-25 saturate-50 hover:opacity-70'
                  : isSimDimmedNode
                    ? 'opacity-35 saturate-50 hover:opacity-85'
                    : nodeRel || isSimActive
                      ? 'z-[5]'
                      : ''
              }`}
              onMouseDown={(e) => handleNodeMouseDown(e, node)}
            >
              {/* Circle Event Nodes */}
              {isCircle && (
                <>
                  {isNodePulseTarget && (
                    <span
                      key={`node-pulse-${focusNonce}`}
                      data-testid={`node-locate-pulse-${node.id}`}
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-1.5 rounded-full border-2 border-blue-500/80 dark:border-blue-400/80 saga-node-locate-pulse"
                    />
                  )}
                  <button
                    type="button"
                    aria-label={`${node.name} (${node.type})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (mode === 'select') onSelectNode(node.id);
                    }}
                    className={`w-full h-full rounded-full flex items-center justify-center bg-white dark:bg-slate-900 shadow-xs transition-shadow ${
                      canvasLocked
                        ? 'cursor-pointer'
                        : 'cursor-grab active:cursor-grabbing'
                    } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      node.type === 'StartState'
                        ? 'border-2 border-emerald-600 dark:border-emerald-400'
                        : node.type === 'Succeed'
                          ? 'border-[3px] border-emerald-600 dark:border-emerald-400'
                          : node.type === 'Fail'
                            ? 'border-[3px] border-red-600 dark:border-red-400'
                            : 'border-2 border-indigo-600 dark:border-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40'
                    } ${
                      isSelected
                        ? 'ring-2 ring-blue-600 ring-offset-2 dark:ring-offset-slate-950'
                        : secondaryRingClass
                    }`}
                  >
                    {renderNodeIcon(node)}
                  </button>
                </>
              )}

              {/* Circle external label below */}
              {isCircle && (
                <div className="absolute left-1/2 -translate-x-1/2 top-full mt-1.5 text-center pointer-events-none">
                  <span className="text-[11px] font-semibold font-mono text-slate-700 dark:text-slate-200 whitespace-nowrap bg-slate-50/85 dark:bg-slate-950/85 px-1.5 py-0.5 rounded">
                    {node.name}
                  </span>
                </div>
              )}

              {/* Diamond Choice Gateway */}
              {isDiamond && (
                <button
                  type="button"
                  aria-label={`${node.name} (Choice)`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (mode === 'select') onSelectNode(node.id);
                  }}
                  className={`w-full h-full flex items-center justify-center relative ${
                    canvasLocked
                      ? 'cursor-pointer'
                      : 'cursor-grab active:cursor-grabbing'
                  } focus-visible:outline-none`}
                >
                  {isNodePulseTarget && (
                    <span
                      key={`node-pulse-${focusNonce}`}
                      data-testid={`node-locate-pulse-${node.id}`}
                      aria-hidden="true"
                      className="pointer-events-none absolute w-[72px] h-[72px] rotate-45 rounded-lg border-2 border-blue-500/80 dark:border-blue-400/80 saga-node-locate-pulse"
                    />
                  )}
                  <div
                    className={`w-[62px] h-[62px] rotate-45 rounded-md bg-amber-50 dark:bg-amber-950/60 border-2 border-amber-600 dark:border-amber-400 shadow-xs transition-shadow ${
                      isSelected
                        ? 'ring-2 ring-blue-600 ring-offset-2 dark:ring-offset-slate-950'
                        : secondaryRingClass
                    }`}
                  />
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-1">
                    <GitBranch className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                  </div>
                  <div className="absolute left-1/2 -translate-x-1/2 top-full mt-1 text-center pointer-events-none">
                    <span className="text-[11px] font-semibold font-mono text-slate-700 dark:text-slate-200 whitespace-nowrap bg-slate-50/85 dark:bg-slate-950/85 px-1.5 py-0.5 rounded">
                      {node.name}
                    </span>
                  </div>
                </button>
              )}

              {/* Rectangular Task Nodes: ServiceTask, ScriptTask, SubStateMachine */}
              {!isCircle && !isDiamond && (
                <>
                  {isNodePulseTarget && (
                    <span
                      key={`node-pulse-${focusNonce}`}
                      data-testid={`node-locate-pulse-${node.id}`}
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-1 rounded-2xl border-2 border-blue-500/80 dark:border-blue-400/80 saga-node-locate-pulse"
                    />
                  )}
                  <button
                    type="button"
                    aria-label={`${node.name} (${node.type})`}
                    title={
                      node.type === 'SubStateMachine'
                        ? t.doubleClickSubMachine
                        : undefined
                    }
                  onClick={(e) => {
                    e.stopPropagation();
                    if (mode === 'select') onSelectNode(node.id);
                  }}
                  onDoubleClick={(e) => {
                    if (node.type === 'SubStateMachine' && onOpenSubStateMachine) {
                      e.stopPropagation();
                      setDraggingNode(null);
                      onOpenSubStateMachine(node.id);
                    }
                  }}
                  className={`w-full h-full rounded-xl px-3 py-2 text-left flex flex-col justify-between shadow-xs transition-shadow ${
                    canvasLocked
                      ? 'cursor-pointer'
                      : 'cursor-grab active:cursor-grabbing'
                  } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    node.isForCompensation
                      ? 'bg-indigo-50/80 dark:bg-indigo-950/50 border-2 border-dashed border-indigo-500 dark:border-indigo-400'
                      : node.type === 'ScriptTask'
                        ? 'bg-white dark:bg-slate-900 border border-cyan-500 dark:border-cyan-500'
                        : node.type === 'SubStateMachine'
                          ? 'bg-sky-50/35 dark:bg-slate-900 border-2 border-sky-600 dark:border-sky-400 hover:bg-sky-50/70 dark:hover:bg-sky-950/30'
                          : 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500'
                  } ${
                    isSelected
                      ? 'ring-2 ring-blue-600 border-blue-600 dark:border-blue-400'
                      : secondaryRingClass
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 w-full">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {renderNodeIcon(node)}
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                        {node.isForCompensation ? 'Compensate' : node.type}
                      </span>
                    </div>
                    {node.type === 'SubStateMachine' ? (
                      <span
                        aria-hidden="true"
                        className={`inline-flex items-center gap-0.5 text-[10px] font-mono shrink-0 ${
                          node.stateMachineName &&
                          availableMachineNames?.has(node.stateMachineName.trim())
                            ? 'text-sky-700 dark:text-sky-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        <CornerDownRight className="w-3 h-3" />
                      </span>
                    ) : node.isAsync ? (
                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        async
                      </span>
                    ) : null}
                  </div>

                  <div className="min-w-0 w-full">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate font-mono">
                      {node.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono mt-0.5">
                      {node.type === 'ServiceTask'
                        ? `${node.serviceName || 'service'}.${node.serviceMethod || 'method'}`
                        : node.type === 'ScriptTask'
                          ? `${node.scriptType || 'groovy'}`
                          : node.stateMachineName || 'subMachine'}
                    </div>
                  </div>
                </button>
                </>
              )}

              {/* Dynamic 360° Attached Catch Boundary Markers (draggable along node perimeter) */}
              {nodeCatchAnchors.map(({ edge, anchor }) => {
                const isCatchSelected = selectedEdgeId === edge.id;
                const isCatchDragging =
                  !canvasLocked && draggingCatchAnchor?.edgeId === edge.id;
                const isCatchDimmed =
                  relationHighlight.active &&
                  !relationHighlight.edgeHighlights.has(edge.id);
                const targetNode = nodeMap.get(edge.target);
                const targetLabel = targetNode?.name ?? edge.target;
                const tooltipText = canvasLocked
                  ? locale === 'zh-TW'
                    ? `Catch → ${targetLabel}（已鎖定畫布節點，點選僅檢視連線屬性不會移動位置）`
                    : `Catch → ${targetLabel} (canvas locked — click to inspect without moving)`
                  : locale === 'zh-TW'
                    ? `Catch → ${targetLabel}（沿節點邊緣拖曳調整位置，雙擊恢復自動 360° 追蹤）`
                    : `Catch → ${targetLabel} (drag along border to reposition, double-click to reset to auto)`;

                return (
                  <button
                    key={`catch-anchor-${edge.id}`}
                    type="button"
                    data-testid={`catch-anchor-${edge.id}`}
                    data-catch-target={edge.target}
                    data-catch-side={anchor.side}
                    data-catch-custom={anchor.isCustom ? 'true' : 'false'}
                    aria-label={tooltipText}
                    title={tooltipText}
                    style={{
                      left: anchor.borderPoint.x - node.x,
                      top: anchor.borderPoint.y - node.y,
                      transform: 'translate(-50%, -50%)',
                    }}
                    onMouseDown={(ev) => {
                      ev.stopPropagation();
                      onSelectEdge(edge.id);
                      if (
                        canStartEdgeAnchorDrag({
                          mode,
                          canvasLocked,
                          hasHandler: Boolean(onUpdateEdgeAnchor),
                        })
                      ) {
                        setDraggingCatchAnchor({
                          edgeId: edge.id,
                          sourceId: node.id,
                          startClientX: ev.clientX,
                          startClientY: ev.clientY,
                          moved: false,
                        });
                      }
                    }}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelectEdge(edge.id);
                    }}
                    onDoubleClick={(ev) => {
                      ev.stopPropagation();
                      setDraggingCatchAnchor(null);
                      if (
                        canResetEdgeAnchor({
                          canvasLocked,
                          hasHandler: Boolean(onUpdateEdgeAnchor),
                        })
                      ) {
                        onUpdateEdgeAnchor?.(edge.id, undefined, true);
                      }
                    }}
                    className={`absolute z-20 w-5 h-5 rounded-full flex items-center justify-center transition-[box-shadow,opacity,transform] ${
                      canvasLocked
                        ? 'cursor-pointer'
                        : 'cursor-grab active:cursor-grabbing'
                    } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      isCatchDimmed ? 'opacity-25' : ''
                    } ${
                      isCatchSelected || isCatchDragging
                        ? 'bg-amber-100 dark:bg-amber-900 border-2 border-blue-600 dark:border-blue-400 ring-2 ring-blue-500/40 scale-110'
                        : anchor.isCustom
                          ? 'bg-amber-100 dark:bg-amber-950 border-2 border-amber-700 dark:border-amber-300 shadow-xs hover:scale-110'
                          : 'bg-amber-50 dark:bg-amber-950 border-2 border-amber-600 dark:border-amber-400 hover:scale-110'
                    }`}
                  >
                    <AlertOctagon className="w-3 h-3 text-amber-600 dark:text-amber-400 pointer-events-none" />
                  </button>
                );
              })}

              {/* Pinned Spotlight Origin Marker */}
              {isPinnedFocalNode && (
                <div
                  data-testid={`pinned-node-marker-${node.id}`}
                  title={t.spotlightPinnedBadge}
                  className="absolute -top-2 -left-2 z-20 w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-xs pointer-events-none"
                >
                  <Pin className="w-2.5 h-2.5" />
                </div>
              )}

              {/* Validation Error/Warning Marker */}
              {severity && !isSimulationMode && (
                <div
                  title={
                    severity === 'error'
                      ? 'Validation Error'
                      : 'Validation Warning'
                  }
                  className={`absolute -top-2 -right-2 w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold text-white pointer-events-none ${
                    severity === 'error' ? 'bg-red-600' : 'bg-amber-500'
                  }`}
                >
                  !
                </div>
              )}

              {/* Simulation Mode Overlays: Breakpoint Toggle, Step Order #, Mock Override Marker */}
              {isSimulationMode && node.type !== 'StartState' && onToggleSimBreakpoint && (
                <button
                  type="button"
                  onMouseDown={(ev) => ev.stopPropagation()}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onToggleSimBreakpoint(node.id);
                  }}
                  title={
                    hasSimBreakpoint
                      ? locale === 'zh-TW'
                        ? '移除斷點'
                        : 'Remove breakpoint'
                      : locale === 'zh-TW'
                        ? '設定斷點'
                        : 'Set breakpoint'
                  }
                  aria-label={`Toggle breakpoint on ${node.name}`}
                  className={`absolute -top-2.5 -left-2.5 z-20 w-5 h-5 rounded-full flex items-center justify-center border shadow-xs transition-opacity cursor-pointer ${
                    hasSimBreakpoint
                      ? 'opacity-100 bg-red-600 border-white dark:border-slate-900 text-white'
                      : 'opacity-0 group-hover:opacity-100 bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 text-slate-400 hover:text-red-600'
                  }`}
                >
                  <CircleDot className="w-3 h-3" />
                </button>
              )}

              {isSimulationMode && simStepNum !== undefined && (
                <div
                  data-testid={`sim-step-badge-${node.id}`}
                  className={`absolute -top-2.5 -right-2 z-20 px-1.5 h-4 rounded-md text-[10px] font-mono font-semibold tabular-nums flex items-center justify-center shadow-xs pointer-events-none ${
                    isSimActive
                      ? 'bg-blue-600 text-white'
                      : isSimFailed
                        ? 'bg-red-600 text-white'
                        : isSimCompensated
                          ? 'bg-indigo-600 text-white'
                          : 'bg-emerald-600 text-white'
                  }`}
                >
                  #{simStepNum}
                </div>
              )}

              {isSimulationMode && hasSimOverride && !isCircle && !isDiamond && (
                <div
                  title={locale === 'zh-TW' ? '此節點已套用 Mock 覆寫' : 'Mock override active'}
                  className="absolute -bottom-2 right-2 z-20 px-1.5 py-0.5 rounded bg-amber-600 text-white text-[9px] font-mono font-semibold leading-none shadow-xs pointer-events-none"
                >
                  MOCK
                </div>
              )}

              {/* Right-side interactive connection port on hover/selection */}
              {node.type !== 'Succeed' && node.type !== 'Fail' && (
                <button
                  type="button"
                  aria-label={`Connect from ${node.name}`}
                  title={
                    locale === 'zh-TW'
                      ? '拖曳以建立連線'
                      : 'Drag to connect'
                  }
                  onMouseDown={(e) => startPortConnection(e, node)}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute top-1/2 -right-2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-blue-600 border-2 border-white dark:border-slate-900 shadow-xs cursor-crosshair transition-opacity"
                />
              )}
            </div>
          );
        })}

        {/* Top Edge Label Overlay Layer (always readable, collision-free above nodes) */}
        <div className="absolute inset-0 pointer-events-none z-10">
          {graph.edges.map((edge) => {
            const route = routedEdges.get(edge.id);
            if (!route || !route.labelText) return null;
            const { labelText, labelPos } = route;
            const isSelected = selectedEdgeId === edge.id;
            const edgeRel = relationHighlight.edgeHighlights.get(edge.id);
            const isRelDimmed = relationHighlight.active && !edgeRel;

            const colorCls =
              isSelected || edgeRel?.direction === 'focus'
                ? 'text-blue-700 dark:text-blue-300 border-blue-400 dark:border-blue-500'
                : edge.type === 'Compensation'
                  ? 'text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                  : edge.type === 'Catch'
                    ? 'text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                    : edgeRel?.direction === 'upstream'
                      ? 'text-cyan-800 dark:text-cyan-200 border-cyan-400/90 dark:border-cyan-500/80'
                      : edgeRel?.direction === 'downstream'
                        ? 'text-emerald-800 dark:text-emerald-200 border-emerald-400/90 dark:border-emerald-500/80'
                        : edgeRel?.direction === 'both'
                          ? 'text-violet-800 dark:text-violet-200 border-violet-400/90 dark:border-violet-500/80'
                          : 'text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700';

            const isSimVisitedLabel = simHighlights.visitedEdges.has(edge.id);
            const isSimDimmedLabel =
              hasActiveSimulation &&
              simDimUnvisited &&
              !isSimVisitedLabel &&
              !isSelected;

            return (
              <button
                key={`lbl_${edge.id}`}
                type="button"
                data-edge-label={edge.id}
                title={labelText}
                aria-label={`Transition ${labelText}`}
                style={{
                  left: labelPos.x,
                  top: labelPos.y,
                  transform: 'translate(-50%, -50%)',
                }}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSelectEdge(edge.id);
                }}
                className={`pointer-events-auto absolute px-2 py-0.5 rounded bg-white/95 dark:bg-slate-900/95 border text-[10.5px] font-mono font-medium whitespace-nowrap shadow-2xs cursor-pointer hover:border-blue-500 transition-[colors,opacity] duration-200 ${colorCls} ${
                  isRelDimmed || isSimDimmedLabel
                    ? 'opacity-20 hover:opacity-80'
                    : 'z-[2]'
                }`}
              >
                {labelText.length > 34 ? `${labelText.slice(0, 33)}…` : labelText}
              </button>
            );
          })}
        </div>

        {/* Floating Context Pad (diagram-js / refactor_designer signature UX) */}
        {selectedNode && mode === 'select' && (
          <div
            style={{
              left: selectedNode.x + selectedNode.width + 12,
              top: selectedNode.y - 4,
            }}
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute z-20 flex flex-col gap-1 p-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-md"
          >
            {selectedNode.type === 'SubStateMachine' && onOpenSubStateMachine && (
              <button
                type="button"
                title={t.openSubMachine}
                aria-label={`${t.openSubMachine} ${selectedNode.name}`}
                onClick={() => onOpenSubStateMachine(selectedNode.id)}
                className="p-1.5 rounded bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/70 text-sky-700 dark:text-sky-300 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
              </button>
            )}
            {selectedNode.type !== 'Succeed' && selectedNode.type !== 'Fail' && (
              <>
                <button
                  type="button"
                  title={locale === 'zh-TW' ? '連接至其他節點' : 'Connect to state'}
                  aria-label={`Connect ${selectedNode.name} to another state`}
                  onClick={() => {
                    onChangeMode('connect');
                    setConnectingFrom({
                      sourceId: selectedNode.id,
                      cursor: getNodeCenter(selectedNode),
                    });
                  }}
                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={locale === 'zh-TW' ? '附加 ServiceTask' : 'Append ServiceTask'}
                  aria-label={`Append ServiceTask after ${selectedNode.name}`}
                  onClick={() => onQuickAppendNode(selectedNode.id, 'ServiceTask')}
                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-blue-600 dark:text-blue-400 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={locale === 'zh-TW' ? '附加 Choice 分支' : 'Append Choice'}
                  aria-label={`Append Choice after ${selectedNode.name}`}
                  onClick={() => onQuickAppendNode(selectedNode.id, 'Choice')}
                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-amber-600 dark:text-amber-400 cursor-pointer"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                </button>
                {(selectedNode.type === 'ServiceTask' ||
                  selectedNode.type === 'SubStateMachine') &&
                  !selectedNode.isForCompensation && (
                    <button
                      type="button"
                      title={
                        locale === 'zh-TW'
                          ? '附加補償任務 (CompensateState)'
                          : 'Append Compensation Task'
                      }
                      aria-label={`Append compensation task for ${selectedNode.name}`}
                      onClick={() =>
                        onQuickAppendNode(selectedNode.id, 'ServiceTask', true)
                      }
                      className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-indigo-600 dark:text-indigo-400 cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                <button
                  type="button"
                  title={locale === 'zh-TW' ? '附加 Succeed 結束' : 'Append Succeed'}
                  aria-label={`Append Succeed after ${selectedNode.name}`}
                  onClick={() => onQuickAppendNode(selectedNode.id, 'Succeed')}
                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-emerald-600 dark:text-emerald-400 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            {selectedNode.type !== 'StartState' && (
              <button
                type="button"
                title={locale === 'zh-TW' ? '刪除節點' : 'Delete state'}
                aria-label={`Delete ${selectedNode.name}`}
                onClick={() => onDeleteNode(selectedNode.id)}
                className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/60 text-red-600 dark:text-red-400 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom-left Legend & Dynamic Spotlight Directional Key */}
      <div className="absolute bottom-3 left-3 z-10 hidden sm:flex items-center gap-3 px-3 py-1.5 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 backdrop-blur-xs">
        {relationHighlight.active ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-cyan-700 dark:text-cyan-300 font-medium">
              <span className="w-3 h-0.5 bg-cyan-600 dark:bg-cyan-400 inline-block" />
              {t.spotlightUpstream}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 font-medium">
              <span className="w-3 h-0.5 bg-emerald-600 dark:bg-emerald-400 inline-block" />
              {t.spotlightDownstream}
            </span>
            <span aria-hidden="true">·</span>
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-slate-500 inline-block" />
              Next / Choice
            </span>
            <span aria-hidden="true">·</span>
          </>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-0 border-t-2 border-dashed border-indigo-500 inline-block" />
          CompensateState
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-0 border-t-2 border-dotted border-amber-500 inline-block" />
          Catch
        </span>
      </div>

      {/* Bottom-right Relation Spotlight Control + Zoom Controls */}
      <div className="absolute bottom-3 right-3 z-20 flex items-center gap-2">
        {onToggleRelationHighlight &&
          onChangeRelationScope &&
          onToggleRelationFlow && (
            <CanvasSpotlightControl
              enabled={relationHighlightEnabled}
              scope={relationHighlightScope}
              animateFlow={relationFlowAnimated}
              isPinned={isPinnedEffective}
              simulationActive={hasActiveSimulation}
              locale={locale}
              onToggleEnabled={onToggleRelationHighlight}
              onChangeScope={onChangeRelationScope}
              onToggleAnimateFlow={onToggleRelationFlow}
            />
          )}

        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="flex items-center gap-1 p-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-xs backdrop-blur-xs"
        >
          {onToggleCanvasLock && (
            <>
              <button
                type="button"
                data-testid="btn-toggle-canvas-lock"
                aria-pressed={canvasLocked}
                aria-label={canvasLocked ? t.canvasUnlockNodes : t.canvasLockNodes}
                title={canvasLocked ? t.canvasLockedHint : t.canvasUnlockedHint}
                onClick={() => {
                  setDraggingNode(null);
                  setDraggingCatchAnchor(null);
                  onToggleCanvasLock();
                }}
                className={`p-1.5 rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  canvasLocked
                    ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 ring-1 ring-amber-300/90 dark:ring-amber-700/80 hover:bg-amber-200/80 dark:hover:bg-amber-900/70'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {canvasLocked ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <Unlock className="w-3.5 h-3.5" />
                )}
              </button>
              <span
                aria-hidden="true"
                className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5"
              />
            </>
          )}
          <button
            type="button"
            onClick={() =>
              setZoom((z) => Math.max(0.15, Number((z - 0.1).toFixed(2))))
            }
            aria-label="Zoom out"
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="px-1.5 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 min-w-[44px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() =>
              setZoom((z) => Math.min(2, Number((z + 0.1).toFixed(2))))
            }
            aria-label="Zoom in"
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitView}
            aria-label={t.zoomFit}
            title={t.zoomFit}
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              cancelPanAnimation();
              setZoom(1);
              setPan({ x: 32, y: 24 });
            }}
            aria-label={t.zoomReset}
            title={t.zoomReset}
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
