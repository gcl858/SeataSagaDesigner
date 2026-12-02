import {
  ChoiceBranchEvaluation,
  CompensationStackEntrySnapshot,
  ContextDiffEntry,
  MachineVisitSummary,
  MockOutcome,
  NodeSimulationOverride,
  SagaEdge,
  SagaGraph,
  SagaNode,
  SimulationCallFrame,
  SimulationResult,
  SimulationStep,
  StatusRuleEvaluation,
} from './types';
import {
  deepCloneValue,
  evaluateGroovyScriptSafe,
  evaluateSpelExpression,
  evaluateStatusRuleKey,
  resolveSeataTemplateValue,
} from './expressionEngine';

export function makeScopedNodeKey(machineName: string, nodeId: string): string {
  return `${machineName}::${nodeId}`;
}

export function resolveScopedOverride(
  overrides: Record<string, NodeSimulationOverride>,
  machineName: string,
  nodeId: string,
  isRootMachine: boolean
): { key?: string; override?: NodeSimulationOverride } {
  const scopedKey = makeScopedNodeKey(machineName, nodeId);
  if (overrides[scopedKey]) {
    return { key: scopedKey, override: overrides[scopedKey] };
  }
  if (isRootMachine && overrides[nodeId]) {
    return { key: nodeId, override: overrides[nodeId] };
  }
  return {};
}

export function evaluateChoiceExpression(
  expression: string,
  context: Record<string, unknown>
): boolean {
  return evaluateSpelExpression(expression, context).booleanValue;
}

function safeParseJson<T>(raw: string | undefined): T | undefined {
  if (!raw || !raw.trim()) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

function stableEquals(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

export function computeContextDiff(
  before: Record<string, unknown>,
  after: Record<string, unknown>
): ContextDiffEntry[] {
  const diffs: ContextDiffEntry[] = [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    const inBefore = Object.prototype.hasOwnProperty.call(before, key);
    const inAfter = Object.prototype.hasOwnProperty.call(after, key);
    if (!inBefore && inAfter) {
      diffs.push({ key, kind: 'added', after: deepCloneValue(after[key]) });
    } else if (inBefore && !inAfter) {
      diffs.push({ key, kind: 'removed', before: deepCloneValue(before[key]) });
    } else if (!stableEquals(before[key], after[key])) {
      diffs.push({
        key,
        kind: 'changed',
        before: deepCloneValue(before[key]),
        after: deepCloneValue(after[key]),
      });
    }
  }
  return diffs;
}

function resolveNodeInput(
  node: SagaNode,
  context: Record<string, unknown>
): unknown {
  const rawInput = safeParseJson<unknown[]>(node.inputJson);
  if (!rawInput) return undefined;
  return resolveSeataTemplateValue(rawInput, context, context);
}

function applyOutputMapping(
  node: SagaNode,
  rootResult: unknown,
  context: Record<string, unknown>
) {
  const mapping = safeParseJson<Record<string, unknown>>(node.outputJson);
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) {
    return;
  }

  for (const [key, expr] of Object.entries(mapping)) {
    if (expr === '$.#root' || expr === '#root') {
      context[key] = deepCloneValue(rootResult);
    } else if (typeof expr === 'string') {
      const resolved = resolveSeataTemplateValue(expr, context, rootResult, {
        preferRootForDollar: true,
      });
      context[key] = deepCloneValue(resolved);
    } else {
      context[key] = deepCloneValue(expr);
    }
  }
}

/**
 * Inspects a node's Output key, Status matrix, ServiceName, and downstream Choice expressions
 * to synthesize a realistic default `#root` payload when no custom `mockResult` JSON is set.
 * Preserves boolean `true`/`false` for simple Seata demos (e.g. `[reduceInventoryResult] == true`).
 */
export function inferDefaultTaskResult(
  node: SagaNode,
  graph: SagaGraph,
  outcome: MockOutcome,
  resolvedInput: unknown
): unknown {
  // 1. Auto-passthrough for sagaInject / field-injection tasks where Input is [{ field: val, ... }]
  const isInjectTask =
    node.serviceName === 'sagaInject' ||
    (Array.isArray(resolvedInput) &&
      resolvedInput.length === 1 &&
      resolvedInput[0] !== null &&
      typeof resolvedInput[0] === 'object' &&
      !Array.isArray(resolvedInput[0]) &&
      Boolean(node.outputJson) &&
      (() => {
        const outObj = safeParseJson<Record<string, unknown>>(node.outputJson);
        if (!outObj) return false;
        const inputKeys = Object.keys(resolvedInput[0] as Record<string, unknown>);
        return (
          inputKeys.length > 0 &&
          Object.keys(outObj).every((k) => inputKeys.includes(k))
        );
      })());

  if (isInjectTask && Array.isArray(resolvedInput) && resolvedInput[0]) {
    return deepCloneValue(resolvedInput[0]);
  }

  // 2. Inspect downstream Choice expressions referencing this node's output variable
  const outputMap = safeParseJson<Record<string, unknown>>(node.outputJson);
  const rootOutputKeys = outputMap
    ? Object.entries(outputMap)
        .filter(([, v]) => v === '$.#root' || v === '#root')
        .map(([k]) => k)
    : [];

  const downstreamChoices: string[] = [];
  if (rootOutputKeys.length > 0) {
    for (const edge of graph.edges) {
      if (edge.type === 'Choice' && edge.expression) {
        if (
          rootOutputKeys.some(
            (k) =>
              edge.expression!.includes(`[${k}]`) ||
              edge.expression!.includes(`$.[${k}]`) ||
              edge.expression!.includes(`${k}.`)
          )
        ) {
          downstreamChoices.push(edge.expression);
        }
      }
    }
  }
  const combinedExprs = [
    ...(node.statusMap ?? []).map((s) => s.key),
    ...downstreamChoices,
  ].join(' ');

  // Detect structured object expectations
  if (/hostTxStatus/.test(combinedExprs)) {
    if (outcome === 'SU') {
      return { status: 0, result: { hostTxStatus: 'SUCCESS' } };
    }
    if (outcome === 'FA') {
      return { status: 0, result: { hostTxStatus: 'NOT_FOUND' } };
    }
    return { status: 0, result: { hostTxStatus: 'UNKNOWN' } };
  }

  if (/\.get\(['"]isValid['"]\)/.test(combinedExprs)) {
    if (outcome === 'SU') {
      return { isValid: true, errors: [] };
    }
    return {
      isValid: false,
      errors: [{ field: 'amount', message: 'Validation failed in simulation' }],
    };
  }

  if (/\.get\(['"]found['"]\)/.test(combinedExprs)) {
    return outcome === 'SU'
      ? {
          found: true,
          status: 0,
          finalStatus: 'SUCCESS',
          amount: 15000,
          partyId: 'CUST-88001',
        }
      : { found: false };
  }

  if (/\.get\(['"]valid['"]\)/.test(combinedExprs)) {
    return outcome === 'SU'
      ? { valid: true }
      : { valid: false, message: '原交易金額或日期不符取消前置條件' };
  }

  if (/\.get\(['"]acquired['"]\)/.test(combinedExprs)) {
    return outcome === 'SU'
      ? { acquired: true, lockId: 'LOCK-SIM-001' }
      : { acquired: false, reason: 'LOCK_HELD_BY_ANOTHER_TX' };
  }

  if (
    /#root\['status'\]|\.get\(['"]status['"]\)|#root\['errorType'\]|\.get\(['"]errorType['"]\)/.test(
      combinedExprs
    )
  ) {
    if (outcome === 'SU') {
      return { status: 0 };
    }
    if (outcome === 'UN') {
      return {
        status: 1,
        errorType: 'TRANSPORT',
        message: 'Simulated upstream host timeout',
      };
    }
    return {
      status: 1,
      errorType: 'BUSINESS',
      message: 'Simulated business rejection',
    };
  }

  // Diagnostic enrichment service (auditLogService.extractFailureDiagnostics)
  if (
    outputMap &&
    Object.values(outputMap).some(
      (v) => typeof v === 'string' && (v.includes('[message]') || v.includes('[errors]'))
    )
  ) {
    return {
      message: '主機回傳業務異常（由審計診斷補齊）',
      errors: [{ code: 'HOST_REJECTED', detail: 'Simulated diagnostic detail' }],
    };
  }

  // Default simple boolean result for standard Seata templates
  if (outcome === 'SU') return true;
  if (outcome === 'FA') return false;
  return null;
}

function evaluateNodeStatusMatrix(
  node: SagaNode,
  rootResult: unknown,
  context: Record<string, unknown>,
  fallbackStatus: 'SU' | 'FA' | 'UN',
  thrownExceptionClass?: string
): {
  effectiveStatus: 'SU' | 'FA' | 'UN';
  matchedRule?: { expression: string; status: 'SU' | 'FA' | 'UN' };
  evaluations: StatusRuleEvaluation[];
} {
  if (!node.statusMap || node.statusMap.length === 0) {
    return {
      effectiveStatus: fallbackStatus,
      evaluations: [],
    };
  }

  const evaluations: StatusRuleEvaluation[] = [];
  let matchedRule: { expression: string; status: 'SU' | 'FA' | 'UN' } | undefined;

  for (const rule of node.statusMap) {
    const matched =
      !matchedRule &&
      evaluateStatusRuleKey(rule.key, rootResult, context, thrownExceptionClass);
    evaluations.push({
      expression: rule.key,
      targetStatus: rule.value,
      matched,
    });
    if (matched) {
      matchedRule = { expression: rule.key, status: rule.value };
    }
  }

  return {
    effectiveStatus: matchedRule?.status ?? fallbackStatus,
    matchedRule,
    evaluations,
  };
}

function ensureVisitSummary(
  map: Record<string, MachineVisitSummary>,
  machineName: string
): MachineVisitSummary {
  if (!map[machineName]) {
    map[machineName] = {
      nodeIds: [],
      edgeIds: [],
      compensatedNodeIds: [],
      failedNodeIds: [],
      stepNumbersByNode: {},
    };
  }
  return map[machineName];
}

function pushUnique(arr: string[], item: string) {
  if (!arr.includes(item)) arr.push(item);
}

export interface SimulationOptions {
  subMachineGraphs?: Record<string, SagaGraph>;
  maxDepth?: number;
  maxSteps?: number;
  breakpoints?: ReadonlySet<string>;
}

interface InternalCompStackEntry {
  id: string;
  machineName: string;
  sourceNode: SagaNode;
  compNode: SagaNode;
  edgeId: string;
  state: 'registered' | 'unwinding' | 'compensated' | 'failed';
}

interface SharedExecutionTracker {
  visitedByMachine: Record<string, MachineVisitSummary>;
  allCompensatedStates: Array<{ machineName: string; stateName: string; succeeded: boolean }>;
  breakpointsHit: number[];
  globalStepCounter: number;
  compEntryCounter: number;
}

function snapshotCompStack(
  stack: InternalCompStackEntry[]
): CompensationStackEntrySnapshot[] {
  return stack.map((entry) => ({
    id: entry.id,
    machineName: entry.machineName,
    sourceNodeId: entry.sourceNode.id,
    sourceNodeName: entry.sourceNode.name,
    compNodeId: entry.compNode.id,
    compNodeName: entry.compNode.name,
    state: entry.state,
  }));
}

export function runSagaSimulation(
  graph: SagaGraph,
  initialContext: Record<string, unknown>,
  overrides: Record<string, NodeSimulationOverride> = {},
  options?: SimulationOptions
): SimulationResult {
  const tracker: SharedExecutionTracker = {
    visitedByMachine: {},
    allCompensatedStates: [],
    breakpointsHit: [],
    globalStepCounter: 0,
    compEntryCounter: 0,
  };

  return runSagaSimulationInternal(
    graph,
    initialContext,
    overrides,
    options,
    0,
    new Set([graph.meta.name]),
    [{ machineName: graph.meta.name }],
    tracker,
    []
  );
}

function runSagaSimulationInternal(
  graph: SagaGraph,
  initialContext: Record<string, unknown>,
  overrides: Record<string, NodeSimulationOverride>,
  options: SimulationOptions | undefined,
  depth: number,
  activeChain: Set<string>,
  callStack: SimulationCallFrame[],
  tracker: SharedExecutionTracker,
  inheritedCompStack: InternalCompStackEntry[]
): SimulationResult {
  const machineName = graph.meta.name;
  const isRootMachine = depth === 0;
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const context: Record<string, unknown> = deepCloneValue({ ...initialContext });
  const steps: SimulationStep[] = [];
  const visitedNodeIds: string[] = [];
  const visitedEdgeIds: string[] = [];
  const compensatedStates: string[] = [];
  const compensationStack: InternalCompStackEntry[] = [];
  const maxDepth = options?.maxDepth ?? 6;
  const maxSteps = options?.maxSteps ?? 200;
  const breakpoints = options?.breakpoints;

  const visitSummary = ensureVisitSummary(tracker.visitedByMachine, machineName);

  const hasBreakpointFor = (nodeId: string): boolean => {
    if (!breakpoints || breakpoints.size === 0) return false;
    return (
      breakpoints.has(makeScopedNodeKey(machineName, nodeId)) ||
      (isRootMachine && breakpoints.has(nodeId))
    );
  };

  const recordStep = (
    stepData: Omit<
      SimulationStep,
      'stepNumber' | 'machineName' | 'callStack' | 'compensationStackSnapshot' | 'hitBreakpoint'
    > & { hitBreakpoint?: boolean }
  ) => {
    tracker.globalStepCounter += 1;
    const stepNumber = tracker.globalStepCounter;
    const bpHit = stepData.hitBreakpoint ?? hasBreakpointFor(stepData.targetNodeId);
    const fullCompSnapshot = snapshotCompStack([
      ...inheritedCompStack,
      ...compensationStack,
    ]);

    const fullStep: SimulationStep = {
      ...stepData,
      stepNumber,
      machineName,
      callStack: callStack.map((f) => ({ ...f })),
      compensationStackSnapshot: fullCompSnapshot,
      hitBreakpoint: bpHit,
    };

    steps.push(fullStep);

    pushUnique(visitSummary.nodeIds, stepData.targetNodeId);
    if (stepData.targetEdgeId) {
      pushUnique(visitSummary.edgeIds, stepData.targetEdgeId);
    }
    if (stepData.status === 'COMPENSATED') {
      pushUnique(visitSummary.compensatedNodeIds, stepData.targetNodeId);
    }
    if (stepData.status === 'FA') {
      pushUnique(visitSummary.failedNodeIds, stepData.targetNodeId);
    }
    if (!visitSummary.stepNumbersByNode[stepData.targetNodeId]) {
      visitSummary.stepNumbersByNode[stepData.targetNodeId] = [];
    }
    visitSummary.stepNumbersByNode[stepData.targetNodeId].push(stepNumber);

    if (bpHit) {
      tracker.breakpointsHit.push(stepNumber - 1);
    }
  };

  const startNode = graph.nodes.find((n) => n.type === 'StartState');
  if (!startNode) {
    return {
      rootMachineName: machineName,
      finalStatus: 'FA',
      steps,
      finalContext: context,
      compensatedStates,
      allCompensatedStates: tracker.allCompensatedStates,
      visitedNodeIds,
      visitedEdgeIds,
      visitedByMachine: tracker.visitedByMachine,
      breakpointsHit: tracker.breakpointsHit,
      error: 'Missing StartState node.',
    };
  }

  visitedNodeIds.push(startNode.id);
  const startEdge = graph.edges.find(
    (e) => e.source === startNode.id && e.type === 'Transition'
  );
  if (!startEdge || !nodeMap.has(startEdge.target)) {
    return {
      rootMachineName: machineName,
      finalStatus: 'FA',
      steps,
      finalContext: context,
      compensatedStates,
      allCompensatedStates: tracker.allCompensatedStates,
      visitedNodeIds,
      visitedEdgeIds,
      visitedByMachine: tracker.visitedByMachine,
      breakpointsHit: tracker.breakpointsHit,
      error: 'Start node is not connected to any initial state.',
    };
  }

  visitedEdgeIds.push(startEdge.id);
  recordStep({
    nodeId: startNode.id,
    targetNodeId: startNode.id,
    nodeName: 'Start',
    nodeType: 'StartState',
    phase: 'forward',
    status: 'SU',
    detail: `啟動狀態機「${machineName}」，進入初始狀態 ${startEdge.target}`,
    detailEn: `Started "${machineName}", transitioning to ${startEdge.target}`,
    edgeId: startEdge.id,
    targetEdgeId: startEdge.id,
    depth,
    subMachineName: depth > 0 ? machineName : undefined,
    contextBefore: deepCloneValue(context),
    contextSnapshot: deepCloneValue(context),
    contextDiff: [],
  });

  let currentId: string | undefined = startEdge.target;
  let guard = 0;
  let hasCompensated = false;

  while (currentId && guard < maxSteps) {
    guard += 1;
    const node = nodeMap.get(currentId);
    if (!node) break;

    visitedNodeIds.push(node.id);
    const outgoing = graph.edges.filter((e) => e.source === node.id);

    // 1. Succeed Terminal
    if (node.type === 'Succeed') {
      const ctxSnap = deepCloneValue(context);
      recordStep({
        nodeId: node.id,
        targetNodeId: node.id,
        nodeName: node.name,
        nodeType: node.type,
        phase: 'terminal',
        status: 'SU',
        detail: `到達終止節點 ${node.name}，狀態機「${machineName}」執行完成 (SU)。`,
        detailEn: `Reached terminal ${node.name}. State machine "${machineName}" completed (SU).`,
        depth,
        subMachineName: depth > 0 ? machineName : undefined,
        contextBefore: ctxSnap,
        contextSnapshot: ctxSnap,
        contextDiff: [],
      });
      return {
        rootMachineName: machineName,
        finalStatus: 'SU',
        steps,
        finalContext: context,
        compensatedStates,
        allCompensatedStates: tracker.allCompensatedStates,
        visitedNodeIds,
        visitedEdgeIds,
        visitedByMachine: tracker.visitedByMachine,
        breakpointsHit: tracker.breakpointsHit,
      };
    }

    // 2. Fail Terminal
    if (node.type === 'Fail') {
      const code = node.errorCode || 'SAGA_FAILED';
      const ctxSnap = deepCloneValue(context);
      recordStep({
        nodeId: node.id,
        targetNodeId: node.id,
        nodeName: node.name,
        nodeType: node.type,
        phase: 'terminal',
        status: hasCompensated ? 'COMPENSATED' : 'FA',
        detail: `到達失敗終止節點 ${node.name}（ErrorCode: ${code}）。${hasCompensated ? '已完成所有正向任務補償。' : ''}`,
        detailEn: `Reached terminal Fail state ${node.name} (ErrorCode: ${code}).${hasCompensated ? ' Compensation stack unwound.' : ''}`,
        depth,
        subMachineName: depth > 0 ? machineName : undefined,
        contextBefore: ctxSnap,
        contextSnapshot: ctxSnap,
        contextDiff: [],
      });
      return {
        rootMachineName: machineName,
        finalStatus: hasCompensated ? 'COMPENSATED' : 'FA',
        steps,
        finalContext: context,
        compensatedStates,
        allCompensatedStates: tracker.allCompensatedStates,
        visitedNodeIds,
        visitedEdgeIds,
        visitedByMachine: tracker.visitedByMachine,
        breakpointsHit: tracker.breakpointsHit,
      };
    }

    // 3. CompensationTrigger (Full LIFO unwind with per-compensation overrides, Status matrix, Output & Catch!)
    if (node.type === 'CompensationTrigger') {
      const beforeTrigger = deepCloneValue(context);
      recordStep({
        nodeId: node.id,
        targetNodeId: node.id,
        nodeName: node.name,
        nodeType: node.type,
        phase: 'compensation',
        status: 'COMPENSATED',
        detail: `觸發 CompensationTrigger：開始以 LIFO 逆序執行 ${compensationStack.length} 個補償任務。`,
        detailEn: `CompensationTrigger fired: unwinding ${compensationStack.length} compensable task(s) in reverse LIFO order.`,
        depth,
        subMachineName: depth > 0 ? machineName : undefined,
        contextBefore: beforeTrigger,
        contextSnapshot: beforeTrigger,
        contextDiff: [],
      });

      let catchDivertedTarget: string | undefined;

      while (compensationStack.length > 0) {
        const entry = compensationStack.pop()!;
        entry.state = 'unwinding';
        const compNode = entry.compNode;
        const compOutgoing = graph.edges.filter((e) => e.source === compNode.id);
        const { key: compOverrideKey, override: compOverrideRaw } =
          resolveScopedOverride(overrides, machineName, compNode.id, isRootMachine);
        const compOverride: NodeSimulationOverride = compOverrideRaw ?? { outcome: 'SU' };

        visitedEdgeIds.push(entry.edgeId);
        visitedNodeIds.push(compNode.id);
        pushUnique(visitSummary.edgeIds, entry.edgeId);

        const compBefore = deepCloneValue(context);
        const compResolvedInput = resolveNodeInput(compNode, context);

        if (compOverride.outcome === 'EXCEPTION') {
          const exName = compOverride.exceptionClass || 'java.lang.RuntimeException';
          const compCatchEdges = compOutgoing.filter((e) => e.type === 'Catch');
          const matchedCatch =
            compCatchEdges.find((e) =>
              (e.exceptions || []).some(
                (ex) =>
                  ex === exName ||
                  ex === 'java.lang.Throwable' ||
                  ex === 'java.lang.Exception'
              )
            ) ?? compCatchEdges[0];

          const statusEval = evaluateNodeStatusMatrix(
            compNode,
            undefined,
            context,
            'UN',
            exName
          );

          entry.state = 'failed';
          tracker.allCompensatedStates.push({
            machineName,
            stateName: compNode.name,
            succeeded: false,
          });

          if (matchedCatch) {
            visitedEdgeIds.push(matchedCatch.id);
            recordStep({
              nodeId: compNode.id,
              targetNodeId: compNode.id,
              nodeName: compNode.name,
              nodeType: compNode.type,
              phase: 'compensation',
              status: 'UN',
              detail: `補償「${entry.sourceNode.name}」執行 ${compNode.name} 時拋出例外 ${exName}，由補償節點 Catch 捕獲並路由至 ${matchedCatch.target}。`,
              detailEn: `Compensation "${compNode.name}" for "${entry.sourceNode.name}" threw ${exName}; caught by Catch -> ${matchedCatch.target}.`,
              edgeId: matchedCatch.id,
              targetEdgeId: matchedCatch.id,
              depth,
              subMachineName: depth > 0 ? machineName : undefined,
              resolvedInput: compResolvedInput,
              rawResult: { exception: exName, message: compOverride.exceptionMessage },
              matchedStatusRule: statusEval.matchedRule,
              statusRuleEvaluations: statusEval.evaluations,
              contextBefore: compBefore,
              contextSnapshot: deepCloneValue(context),
              contextDiff: [],
              usedOverrideKey: compOverrideKey,
            });
            catchDivertedTarget = matchedCatch.target;
            break;
          }

          recordStep({
            nodeId: compNode.id,
            targetNodeId: compNode.id,
            nodeName: compNode.name,
            nodeType: compNode.type,
            phase: 'compensation',
            status: 'FA',
            detail: `補償「${entry.sourceNode.name}」執行 ${compNode.name} 拋出未捕獲例外 ${exName}，補償中止。`,
            detailEn: `Compensation "${compNode.name}" threw uncaught exception ${exName}.`,
            edgeId: entry.edgeId,
            targetEdgeId: entry.edgeId,
            depth,
            subMachineName: depth > 0 ? machineName : undefined,
            resolvedInput: compResolvedInput,
            rawResult: { exception: exName, message: compOverride.exceptionMessage },
            matchedStatusRule: statusEval.matchedRule,
            statusRuleEvaluations: statusEval.evaluations,
            contextBefore: compBefore,
            contextSnapshot: deepCloneValue(context),
            contextDiff: [],
            usedOverrideKey: compOverrideKey,
          });
          return {
            rootMachineName: machineName,
            finalStatus: 'FA',
            steps,
            finalContext: context,
            compensatedStates,
            allCompensatedStates: tracker.allCompensatedStates,
            visitedNodeIds,
            visitedEdgeIds,
            visitedByMachine: tracker.visitedByMachine,
            breakpointsHit: tracker.breakpointsHit,
            error: `Uncaught ${exName} during compensation ${compNode.name}`,
          };
        }

        const compResultPayload =
          compOverride.mockResult !== undefined
            ? deepCloneValue(compOverride.mockResult)
            : inferDefaultTaskResult(
                compNode,
                graph,
                compOverride.outcome,
                compResolvedInput
              );

        const statusEval = evaluateNodeStatusMatrix(
          compNode,
          compResultPayload,
          context,
          compOverride.outcome === 'FA'
            ? 'FA'
            : compOverride.outcome === 'UN'
              ? 'UN'
              : 'SU'
        );

        applyOutputMapping(compNode, compResultPayload, context);
        if (compOverride.outputPatch) {
          Object.assign(context, deepCloneValue(compOverride.outputPatch));
        }

        const compSucceeded = statusEval.effectiveStatus === 'SU';
        entry.state = compSucceeded ? 'compensated' : 'failed';
        compensatedStates.push(compNode.name);
        tracker.allCompensatedStates.push({
          machineName,
          stateName: compNode.name,
          succeeded: compSucceeded,
        });
        if (compSucceeded) {
          hasCompensated = true;
        }

        const compAfter = deepCloneValue(context);
        const compDiff = computeContextDiff(compBefore, compAfter);

        recordStep({
          nodeId: compNode.id,
          targetNodeId: compNode.id,
          nodeName: compNode.name,
          nodeType: compNode.type,
          phase: 'compensation',
          status: compSucceeded ? 'COMPENSATED' : statusEval.effectiveStatus,
          detail: compSucceeded
            ? `補償「${entry.sourceNode.name}」→ 呼叫 ${compNode.serviceName || compNode.name}.${compNode.serviceMethod || 'compensate'}() 回滾成功 (SU)。`
            : `補償「${entry.sourceNode.name}」→ 呼叫 ${compNode.serviceName || compNode.name}.${compNode.serviceMethod || 'compensate'}() 回滾失敗 (${statusEval.effectiveStatus})。`,
          detailEn: compSucceeded
            ? `Compensated "${entry.sourceNode.name}" via ${compNode.serviceName || compNode.name}.${compNode.serviceMethod || 'compensate'}() (SU).`
            : `Compensation for "${entry.sourceNode.name}" via ${compNode.name} returned ${statusEval.effectiveStatus}.`,
          edgeId: entry.edgeId,
          targetEdgeId: entry.edgeId,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          resolvedInput: compResolvedInput,
          rawResult: deepCloneValue(compResultPayload),
          matchedStatusRule: statusEval.matchedRule,
          statusRuleEvaluations: statusEval.evaluations,
          contextBefore: compBefore,
          contextSnapshot: compAfter,
          contextDiff: compDiff,
          usedOverrideKey: compOverrideKey,
        });
      }

      if (catchDivertedTarget) {
        currentId = catchDivertedTarget;
        continue;
      }

      const nextEdge = outgoing.find((e) => e.type === 'Transition');
      if (nextEdge) {
        visitedEdgeIds.push(nextEdge.id);
        pushUnique(visitSummary.edgeIds, nextEdge.id);
        currentId = nextEdge.target;
      } else {
        return {
          rootMachineName: machineName,
          finalStatus: 'COMPENSATED',
          steps,
          finalContext: context,
          compensatedStates,
          allCompensatedStates: tracker.allCompensatedStates,
          visitedNodeIds,
          visitedEdgeIds,
          visitedByMachine: tracker.visitedByMachine,
          breakpointsHit: tracker.breakpointsHit,
        };
      }
      continue;
    }

    // 4. Choice Gateway (with full per-branch & per-clause evaluation diagnostics)
    if (node.type === 'Choice') {
      const choiceEdges = outgoing.filter((e) => e.type === 'Choice');
      const defaultEdge = outgoing.find((e) => e.type === 'Default');
      const branchEvaluations: ChoiceBranchEvaluation[] = [];

      let matchedEdge: SagaEdge | undefined;
      for (const edge of choiceEdges) {
        const evalRes = evaluateSpelExpression(edge.expression || '', context);
        const isFirstMatch = !matchedEdge && evalRes.booleanValue;
        branchEvaluations.push({
          edgeId: edge.id,
          target: edge.target,
          expression: edge.expression || '',
          matched: isFirstMatch,
          clauses: evalRes.clauses,
        });
        if (isFirstMatch) {
          matchedEdge = edge;
        }
      }

      let usedDefault = false;
      if (defaultEdge) {
        const defaultMatched = !matchedEdge;
        branchEvaluations.push({
          edgeId: defaultEdge.id,
          target: defaultEdge.target,
          isDefault: true,
          matched: defaultMatched,
          clauses: [],
        });
        if (defaultMatched) {
          matchedEdge = defaultEdge;
          usedDefault = true;
        }
      }

      const ctxSnap = deepCloneValue(context);
      if (!matchedEdge) {
        recordStep({
          nodeId: node.id,
          targetNodeId: node.id,
          nodeName: node.name,
          nodeType: node.type,
          phase: 'forward',
          status: 'FA',
          detail: `Choice「${node.name}」無符合分支且未定義 Default，狀態機中止。`,
          detailEn: `Choice "${node.name}" matched no branch and has no Default fallback.`,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          choiceEvaluations: branchEvaluations,
          contextBefore: ctxSnap,
          contextSnapshot: ctxSnap,
          contextDiff: [],
        });
        return {
          rootMachineName: machineName,
          finalStatus: 'FA',
          steps,
          finalContext: context,
          compensatedStates,
          allCompensatedStates: tracker.allCompensatedStates,
          visitedNodeIds,
          visitedEdgeIds,
          visitedByMachine: tracker.visitedByMachine,
          breakpointsHit: tracker.breakpointsHit,
          error: `Choice "${node.name}" matched no branch.`,
        };
      }

      visitedEdgeIds.push(matchedEdge.id);
      recordStep({
        nodeId: node.id,
        targetNodeId: node.id,
        nodeName: node.name,
        nodeType: node.type,
        phase: 'forward',
        status: 'SU',
        detail: usedDefault
          ? `Choice「${node.name}」條件皆不成立 → 走 Default 分支前往 ${matchedEdge.target}。`
          : `Choice「${node.name}」條件 (${matchedEdge.expression}) 成立 → 前往 ${matchedEdge.target}。`,
        detailEn: usedDefault
          ? `Choice "${node.name}" fell through to Default -> ${matchedEdge.target}.`
          : `Choice "${node.name}" matched (${matchedEdge.expression}) -> ${matchedEdge.target}.`,
        edgeId: matchedEdge.id,
        targetEdgeId: matchedEdge.id,
        depth,
        subMachineName: depth > 0 ? machineName : undefined,
        choiceEvaluations: branchEvaluations,
        contextBefore: ctxSnap,
        contextSnapshot: ctxSnap,
        contextDiff: [],
      });
      currentId = matchedEdge.target;
      continue;
    }

    // 5. ScriptTask (Safe Groovy-subset interpreter + optional mockResult/outcome override)
    if (node.type === 'ScriptTask') {
      const { key: overrideKey, override } = resolveScopedOverride(
        overrides,
        machineName,
        node.id,
        isRootMachine
      );
      const beforeCtx = deepCloneValue(context);
      const resolvedInput = resolveNodeInput(node, context);

      if (override?.outcome === 'EXCEPTION') {
        const exName = override.exceptionClass || 'java.lang.RuntimeException';
        const catchEdges = outgoing.filter((e) => e.type === 'Catch');
        const matchedCatch = catchEdges[0];
        if (matchedCatch) {
          visitedEdgeIds.push(matchedCatch.id);
          recordStep({
            nodeId: node.id,
            targetNodeId: node.id,
            nodeName: node.name,
            nodeType: node.type,
            phase: 'forward',
            status: 'UN',
            detail: `腳本「${node.name}」拋出例外 ${exName}，由 Catch 捕獲並路由至 ${matchedCatch.target}。`,
            detailEn: `Script "${node.name}" threw ${exName}; caught by Catch -> ${matchedCatch.target}.`,
            edgeId: matchedCatch.id,
            targetEdgeId: matchedCatch.id,
            depth,
            subMachineName: depth > 0 ? machineName : undefined,
            resolvedInput,
            rawResult: { exception: exName, message: override.exceptionMessage },
            contextBefore: beforeCtx,
            contextSnapshot: deepCloneValue(context),
            contextDiff: [],
            usedOverrideKey: overrideKey,
          });
          currentId = matchedCatch.target;
          continue;
        }
      }

      let scriptResult: unknown = true;
      if (override?.mockResult !== undefined) {
        scriptResult = deepCloneValue(override.mockResult);
      } else if (override?.outcome === 'FA') {
        scriptResult = false;
      } else if (node.scriptContent) {
        // Bind Input map entries (e.g. `[{ ctx: '$.#root' }]`) into script scope alongside context
        const scriptVars: Record<string, unknown> = { ...deepCloneValue(context) };
        if (Array.isArray(resolvedInput)) {
          for (const item of resolvedInput) {
            if (item && typeof item === 'object' && !Array.isArray(item)) {
              Object.assign(scriptVars, deepCloneValue(item));
            }
          }
        }
        const evalRes = evaluateGroovyScriptSafe(node.scriptContent, scriptVars);
        scriptResult = evalRes.value;
      }

      applyOutputMapping(node, scriptResult, context);
      if (override?.outputPatch) {
        Object.assign(context, deepCloneValue(override.outputPatch));
      }

      const afterCtx = deepCloneValue(context);
      const diff = computeContextDiff(beforeCtx, afterCtx);
      const nextEdge = outgoing.find((e) => e.type === 'Transition');
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);

      const summaryVal =
        scriptResult && typeof scriptResult === 'object'
          ? (() => {
              const obj = scriptResult as Record<string, unknown>;
              if ('_finalHttpCode' in obj || 'finalStatus' in obj) {
                return `HTTP ${String(obj._finalHttpCode ?? '-')} / ${String(obj.finalStatus ?? '-')}`;
              }
              return JSON.stringify(scriptResult).slice(0, 72);
            })()
          : String(scriptResult);

      recordStep({
        nodeId: node.id,
        targetNodeId: node.id,
        nodeName: node.name,
        nodeType: node.type,
        phase: 'forward',
        status: override?.outcome === 'FA' ? 'FA' : 'SU',
        detail: `執行 ${node.scriptType || 'groovy'} 腳本「${node.name}」→ ${summaryVal}。`,
        detailEn: `Executed ${node.scriptType || 'groovy'} script "${node.name}" -> ${summaryVal}.`,
        edgeId: nextEdge?.id,
        targetEdgeId: nextEdge?.id,
        depth,
        subMachineName: depth > 0 ? machineName : undefined,
        resolvedInput,
        rawResult: deepCloneValue(scriptResult),
        contextBefore: beforeCtx,
        contextSnapshot: afterCtx,
        contextDiff: diff,
        usedOverrideKey: overrideKey,
      });
      currentId = nextEdge?.target;
      continue;
    }

    // 6. ServiceTask or SubStateMachine
    const { key: overrideKey, override: resolvedOverride } = resolveScopedOverride(
      overrides,
      machineName,
      node.id,
      isRootMachine
    );
    const override: NodeSimulationOverride = resolvedOverride ?? { outcome: 'SU' };
    const compEdge = outgoing.find((e) => e.type === 'Compensation');
    const compNode = compEdge ? nodeMap.get(compEdge.target) : undefined;

    const subMachineTargetName =
      node.type === 'SubStateMachine' ? node.stateMachineName?.trim() : undefined;
    const subMachineGraph =
      subMachineTargetName && options?.subMachineGraphs
        ? options.subMachineGraphs[subMachineTargetName]
        : undefined;

    // 6A. Recursive SubStateMachine execution (when linked & not forced to FA/UN/EXCEPTION)
    if (
      node.type === 'SubStateMachine' &&
      subMachineGraph &&
      override.outcome === 'SU' &&
      override.mockResult === undefined &&
      depth < maxDepth &&
      !activeChain.has(subMachineGraph.meta.name)
    ) {
      const beforeSub = deepCloneValue(context);
      const subResolvedInput = resolveNodeInput(node, context);

      recordStep({
        nodeId: node.id,
        targetNodeId: node.id,
        nodeName: node.name,
        nodeType: node.type,
        phase: 'forward',
        status: 'SU',
        detail: `進入子狀態機「${subMachineGraph.meta.name}」執行巢狀 Saga 流程。`,
        detailEn: `Entering nested SubStateMachine "${subMachineGraph.meta.name}".`,
        depth,
        subMachineName: depth > 0 ? machineName : undefined,
        resolvedInput: subResolvedInput,
        contextBefore: beforeSub,
        contextSnapshot: beforeSub,
        contextDiff: [],
      });

      // Build child initial context from resolved Input (if single object / '$.#root') or full parent context
      let childInitialContext: Record<string, unknown> = deepCloneValue(context);
      if (
        Array.isArray(subResolvedInput) &&
        subResolvedInput.length === 1 &&
        subResolvedInput[0] &&
        typeof subResolvedInput[0] === 'object' &&
        !Array.isArray(subResolvedInput[0])
      ) {
        childInitialContext = deepCloneValue(
          subResolvedInput[0] as Record<string, unknown>
        );
      }

      const nextChain = new Set(activeChain);
      nextChain.add(subMachineGraph.meta.name);
      const childCallStack: SimulationCallFrame[] = [
        ...callStack,
        {
          machineName: subMachineGraph.meta.name,
          viaNodeId: node.id,
          viaNodeName: node.name,
        },
      ];

      const subResult = runSagaSimulationInternal(
        subMachineGraph,
        childInitialContext,
        overrides,
        options,
        depth + 1,
        nextChain,
        childCallStack,
        tracker,
        [...inheritedCompStack, ...compensationStack]
      );

      for (const subStep of subResult.steps) {
        steps.push({
          ...subStep,
          nodeId: node.id,
          subMachineName: subStep.subMachineName ?? subMachineGraph.meta.name,
        });
      }

      const subSucceeded = subResult.finalStatus === 'SU';
      // In Seata Saga, a SubStateMachine returns its finalContext as `#root` for parent Output mapping.
      // For templates where a parent Choice compares `Output: { key: '$.#root' }` directly against
      // `== true` / `== false` (e.g. paymentSettlementSubSaga -> [fraudCheckResult] == true),
      // coerce that key to the boolean `subSucceeded` outcome.
      applyOutputMapping(node, subResult.finalContext, context);
      const subOutputMap = safeParseJson<Record<string, unknown>>(node.outputJson);
      if (subOutputMap && typeof subOutputMap === 'object' && !Array.isArray(subOutputMap)) {
        const allChoiceExprs = graph.edges
          .filter((e) => e.type === 'Choice' && typeof e.expression === 'string')
          .map((e) => e.expression as string)
          .join('\n');
        for (const [key, expr] of Object.entries(subOutputMap)) {
          if (
            (expr === '$.#root' || expr === '#root') &&
            new RegExp(`\\[${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]\\s*(==|!=)\\s*(true|false)`).test(
              allChoiceExprs
            )
          ) {
            context[key] = subSucceeded;
          }
        }
      }
      if (override.outputPatch) {
        Object.assign(context, deepCloneValue(override.outputPatch));
      }

      const afterSub = deepCloneValue(context);
      const subDiff = computeContextDiff(beforeSub, afterSub);

      if (subSucceeded) {
        if (compEdge && compNode) {
          tracker.compEntryCounter += 1;
          compensationStack.push({
            id: `comp_${tracker.compEntryCounter}`,
            machineName,
            sourceNode: node,
            compNode,
            edgeId: compEdge.id,
            state: 'registered',
          });
        }
        const nextEdge = outgoing.find((e) => e.type === 'Transition');
        if (nextEdge) visitedEdgeIds.push(nextEdge.id);

        const bizStatus =
          typeof context.finalStatus === 'string' && context.finalStatus
            ? ` · finalStatus=${context.finalStatus}`
            : '';

        recordStep({
          nodeId: node.id,
          targetNodeId: node.id,
          nodeName: node.name,
          nodeType: node.type,
          phase: 'forward',
          status: 'SU',
          detail: `子狀態機「${subMachineGraph.meta.name}」完成返回 (SU${bizStatus})${compNode ? `，已註冊補償任務 ${compNode.name}` : ''}。`,
          detailEn: `SubStateMachine "${subMachineGraph.meta.name}" returned (SU${bizStatus})${compNode ? ` (registered compensation ${compNode.name})` : ''}.`,
          edgeId: nextEdge?.id,
          targetEdgeId: nextEdge?.id,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          rawResult: deepCloneValue(subResult.finalContext),
          contextBefore: beforeSub,
          contextSnapshot: afterSub,
          contextDiff: subDiff,
        });
        currentId = nextEdge?.target;
        continue;
      }

      // Sub-machine ended with FA / COMPENSATED / UN -> check parent Catch boundary
      const catchEdges = outgoing.filter((e) => e.type === 'Catch');
      const matchedCatch = catchEdges[0];
      if (matchedCatch) {
        visitedEdgeIds.push(matchedCatch.id);
        recordStep({
          nodeId: node.id,
          targetNodeId: node.id,
          nodeName: node.name,
          nodeType: node.type,
          phase: 'forward',
          status: 'UN',
          detail: `子狀態機「${subMachineGraph.meta.name}」以 ${subResult.finalStatus} 結束，觸發父層 Catch 並路由至 ${matchedCatch.target}。`,
          detailEn: `SubStateMachine "${subMachineGraph.meta.name}" ended with ${subResult.finalStatus}; routed via parent Catch -> ${matchedCatch.target}.`,
          edgeId: matchedCatch.id,
          targetEdgeId: matchedCatch.id,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          rawResult: deepCloneValue(subResult.finalContext),
          contextBefore: beforeSub,
          contextSnapshot: afterSub,
          contextDiff: subDiff,
        });
        currentId = matchedCatch.target;
        continue;
      }

      const nextEdge = outgoing.find((e) => e.type === 'Transition');
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);
      recordStep({
        nodeId: node.id,
        targetNodeId: node.id,
        nodeName: node.name,
        nodeType: node.type,
        phase: 'forward',
        status: 'FA',
        detail: `子狀態機「${subMachineGraph.meta.name}」回傳 ${subResult.finalStatus}。`,
        detailEn: `SubStateMachine "${subMachineGraph.meta.name}" returned ${subResult.finalStatus}.`,
        edgeId: nextEdge?.id,
        targetEdgeId: nextEdge?.id,
        depth,
        subMachineName: depth > 0 ? machineName : undefined,
        rawResult: deepCloneValue(subResult.finalContext),
        contextBefore: beforeSub,
        contextSnapshot: afterSub,
        contextDiff: subDiff,
      });
      currentId = nextEdge?.target;
      continue;
    }

    // 6B. Explicit EXCEPTION outcome on ServiceTask / SubStateMachine
    const beforeTask = deepCloneValue(context);
    const resolvedInput = resolveNodeInput(node, context);

    if (override.outcome === 'EXCEPTION') {
      const exName = override.exceptionClass || 'java.lang.RuntimeException';
      const catchEdges = outgoing.filter((e) => e.type === 'Catch');
      const matchedCatch =
        catchEdges.find((e) =>
          (e.exceptions || []).some(
            (ex) =>
              ex === exName ||
              ex === 'java.lang.Throwable' ||
              ex === 'java.lang.Exception'
          )
        ) ?? catchEdges[0];

      const statusEval = evaluateNodeStatusMatrix(
        node,
        undefined,
        context,
        'UN',
        exName
      );

      if (matchedCatch) {
        visitedEdgeIds.push(matchedCatch.id);
        recordStep({
          nodeId: node.id,
          targetNodeId: node.id,
          nodeName: node.name,
          nodeType: node.type,
          phase: 'forward',
          status: 'UN',
          detail: `任務「${node.name}」拋出例外 ${exName}，由 Catch 捕獲並路由至 ${matchedCatch.target}。`,
          detailEn: `Task "${node.name}" threw ${exName}; caught by Catch boundary -> routing to ${matchedCatch.target}.`,
          edgeId: matchedCatch.id,
          targetEdgeId: matchedCatch.id,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          resolvedInput,
          rawResult: { exception: exName, message: override.exceptionMessage },
          matchedStatusRule: statusEval.matchedRule,
          statusRuleEvaluations: statusEval.evaluations,
          contextBefore: beforeTask,
          contextSnapshot: deepCloneValue(context),
          contextDiff: [],
          usedOverrideKey: overrideKey,
        });
        currentId = matchedCatch.target;
        continue;
      }

      recordStep({
        nodeId: node.id,
        targetNodeId: node.id,
        nodeName: node.name,
        nodeType: node.type,
        phase: 'forward',
        status: 'FA',
        detail: `任務「${node.name}」拋出未捕獲例外 ${exName}，狀態機異常中止。`,
        detailEn: `Task "${node.name}" threw uncaught exception ${exName}. State machine aborted.`,
        depth,
        subMachineName: depth > 0 ? machineName : undefined,
        resolvedInput,
        rawResult: { exception: exName, message: override.exceptionMessage },
        matchedStatusRule: statusEval.matchedRule,
        statusRuleEvaluations: statusEval.evaluations,
        contextBefore: beforeTask,
        contextSnapshot: deepCloneValue(context),
        contextDiff: [],
        usedOverrideKey: overrideKey,
      });
      return {
        rootMachineName: machineName,
        finalStatus: 'FA',
        steps,
        finalContext: context,
        compensatedStates,
        allCompensatedStates: tracker.allCompensatedStates,
        visitedNodeIds,
        visitedEdgeIds,
        visitedByMachine: tracker.visitedByMachine,
        breakpointsHit: tracker.breakpointsHit,
        error: `Uncaught ${exName} in ${node.name}`,
      };
    }

    // 6C. Standard ServiceTask (or mocked SubStateMachine) execution
    const taskPayload =
      override.mockResult !== undefined
        ? deepCloneValue(override.mockResult)
        : inferDefaultTaskResult(node, graph, override.outcome, resolvedInput);

    const statusEval = evaluateNodeStatusMatrix(
      node,
      taskPayload,
      context,
      override.outcome === 'FA' ? 'FA' : override.outcome === 'UN' ? 'UN' : 'SU'
    );

    applyOutputMapping(node, taskPayload, context);
    if (override.outputPatch) {
      Object.assign(context, deepCloneValue(override.outputPatch));
    }

    const effectiveStatus = statusEval.effectiveStatus;

    // Register compensation on forward execution success (SU)
    if (effectiveStatus === 'SU' && compEdge && compNode) {
      tracker.compEntryCounter += 1;
      compensationStack.push({
        id: `comp_${tracker.compEntryCounter}`,
        machineName,
        sourceNode: node,
        compNode,
        edgeId: compEdge.id,
        state: 'registered',
      });
    }

    const afterTask = deepCloneValue(context);
    const diff = computeContextDiff(beforeTask, afterTask);
    const nextEdge = outgoing.find((e) => e.type === 'Transition');
    if (nextEdge) visitedEdgeIds.push(nextEdge.id);

    const svcDesc =
      node.type === 'SubStateMachine'
        ? `SubStateMachine(${node.stateMachineName || node.name})`
        : `${node.serviceName || node.name}.${node.serviceMethod || 'execute'}()`;

    const payloadSummary =
      taskPayload !== null && typeof taskPayload === 'object'
        ? (() => {
            const obj = taskPayload as Record<string, unknown>;
            if ('finalStatus' in obj) return `finalStatus=${String(obj.finalStatus)}`;
            if ('errorType' in obj) return `status=${String(obj.status ?? '')}, errorType=${String(obj.errorType)}`;
            if ('status' in obj) return `status=${String(obj.status)}`;
            if ('isValid' in obj) return `isValid=${String(obj.isValid)}`;
            if ('found' in obj) return `found=${String(obj.found)}`;
            if ('valid' in obj) return `valid=${String(obj.valid)}`;
            if ('acquired' in obj) return `acquired=${String(obj.acquired)}`;
            return effectiveStatus;
          })()
        : `${String(taskPayload)} (${effectiveStatus})`;

    recordStep({
      nodeId: node.id,
      targetNodeId: node.id,
      nodeName: node.name,
      nodeType: node.type,
      phase: 'forward',
      status: effectiveStatus,
      detail: `呼叫 ${svcDesc} → ${payloadSummary}${effectiveStatus === 'SU' && compNode ? `，已註冊補償任務 ${compNode.name}` : ''}。`,
      detailEn: `Invoked ${svcDesc} -> ${payloadSummary}${effectiveStatus === 'SU' && compNode ? ` (registered compensation ${compNode.name})` : ''}.`,
      edgeId: nextEdge?.id,
      targetEdgeId: nextEdge?.id,
      depth,
      subMachineName: depth > 0 ? machineName : undefined,
      resolvedInput,
      rawResult: deepCloneValue(taskPayload),
      matchedStatusRule: statusEval.matchedRule,
      statusRuleEvaluations: statusEval.evaluations,
      contextBefore: beforeTask,
      contextSnapshot: afterTask,
      contextDiff: diff,
      usedOverrideKey: overrideKey,
    });

    currentId = nextEdge?.target;
  }

  return {
    rootMachineName: machineName,
    finalStatus: guard >= maxSteps ? 'UN' : 'SU',
    steps,
    finalContext: context,
    compensatedStates,
    allCompensatedStates: tracker.allCompensatedStates,
    visitedNodeIds,
    visitedEdgeIds,
    visitedByMachine: tracker.visitedByMachine,
    breakpointsHit: tracker.breakpointsHit,
    error:
      guard >= maxSteps
        ? 'Maximum execution steps exceeded (possible cycle).'
        : undefined,
  };
}
