import {
  deepCloneValue,
  evaluateGroovyScriptSafe,
  evaluateSpelExpression as evaluateLegacySpelForClauses,
} from '../saga/expressionEngine';
import { computeContextDiff, makeScopedNodeKey } from '../saga/simulator';
import type {
  ChoiceBranchEvaluation,
  CompensationStackEntrySnapshot,
  MachineVisitSummary,
  SagaEdge,
  SagaGraph,
  SagaNode,
  SimulationCallFrame,
  SimulationResult,
  SimulationStep,
  SpelEvaluationError,
  StatusRuleEvaluation,
} from '../saga/types';
import { extractOperationFieldDescriptors } from './openApiValidator';
import { evalSpel, evalSpelBoolean, formatSpelErrorDetail, matchesSeataException } from './spelEngine';
import type {
  ProjectServiceRegistry,
  ServiceCallMetadata,
  ServiceExecutionContext,
} from './platformBeans';
import type { ProjectStateStore } from './stateStore';
import type { ExecutionStatusCode, LoadedOpenApiOperation, SagaInstanceRecord } from './types';

export class SimulatedCrashError extends Error {
  readonly code = 'SIMULATED_CRASH';
  readonly machineName: string;
  readonly nodeId: string;

  constructor(machineName: string, nodeId: string) {
    super(`Simulated process crash at '${machineName}::${nodeId}'`);
    this.name = 'SimulatedCrashError';
    this.machineName = machineName;
    this.nodeId = nodeId;
  }
}

function safeParseJson<T>(raw: string | undefined): T | undefined {
  if (!raw || !raw.trim()) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

function resolveTemplateWithSpel(
  spec: unknown,
  context: Record<string, unknown>,
  rootVal: unknown,
  errors?: SpelEvaluationError[],
  pathPrefix = 'Input',
  scope: 'Input' | 'Output' = 'Input'
): unknown {
  if (typeof spec === 'string') {
    const trimmed = spec.trim();
    if (trimmed === '$.#root' || trimmed === '$.$' || trimmed === '$' || trimmed === '#root') {
      return deepCloneValue(rootVal);
    }
    if (trimmed.startsWith('$.')) {
      try {
        return deepCloneValue(evalSpel(trimmed, rootVal));
      } catch (err) {
        if (errors) {
          const detail = formatSpelErrorDetail(trimmed, err);
          errors.push({
            scope,
            path: pathPrefix,
            expression: trimmed,
            ...detail,
          });
        }
        return undefined;
      }
    }
    return spec;
  }
  if (Array.isArray(spec)) {
    return spec.map((item, idx) =>
      resolveTemplateWithSpel(item, context, rootVal, errors, `${pathPrefix}[${idx}]`, scope)
    );
  }
  if (spec !== null && typeof spec === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(spec as Record<string, unknown>)) {
      out[k] = resolveTemplateWithSpel(v, context, rootVal, errors, `${pathPrefix}.${k}`, scope);
    }
    return out;
  }
  return spec;
}

function resolveNodeInput(
  node: SagaNode,
  context: Record<string, unknown>,
  errors?: SpelEvaluationError[]
): unknown[] {
  const rawInput = safeParseJson<unknown[]>(node.inputJson);
  if (!Array.isArray(rawInput)) return [];
  return rawInput.map((item, idx) =>
    resolveTemplateWithSpel(item, context, context, errors, `Input[${idx}]`, 'Input')
  );
}

function parseNodeInputTemplate(node: SagaNode): unknown | undefined {
  const raw = safeParseJson<unknown[]>(node.inputJson);
  return Array.isArray(raw) ? raw : undefined;
}

function parseNodeOutputTemplate(node: SagaNode): Record<string, unknown> | undefined {
  const raw = safeParseJson<Record<string, unknown>>(node.outputJson);
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : undefined;
}

function applyOutputMapping(
  node: SagaNode,
  rootResult: unknown,
  context: Record<string, unknown>,
  errors?: SpelEvaluationError[]
): Record<string, unknown> | undefined {
  const mapping = parseNodeOutputTemplate(node);
  if (!mapping) return undefined;
  const mapped: Record<string, unknown> = {};
  for (const [key, expr] of Object.entries(mapping)) {
    let val: unknown;
    if (expr === '$.#root' || expr === '$.$' || expr === '#root' || expr === '$') {
      val = deepCloneValue(rootResult);
    } else if (typeof expr === 'string' && expr.trim().startsWith('$.')) {
      const trimmed = expr.trim();
      try {
        val = deepCloneValue(evalSpel(trimmed, rootResult ?? {}));
      } catch (err) {
        if (errors) {
          const detail = formatSpelErrorDetail(trimmed, err);
          errors.push({
            scope: 'Output',
            path: `Output.${key}`,
            expression: trimmed,
            ...detail,
          });
        }
        val = undefined;
      }
    } else {
      val = deepCloneValue(expr);
    }
    context[key] = val;
    mapped[key] = deepCloneValue(val);
  }
  return mapped;
}

function evaluateStatusMatrix(
  node: SagaNode,
  rootResult: unknown,
  error: Error | null,
  errors?: SpelEvaluationError[]
): {
  effectiveStatus: 'SU' | 'FA' | 'UN';
  matchedRule?: { expression: string; status: 'SU' | 'FA' | 'UN' };
  evaluations: StatusRuleEvaluation[];
} {
  if (!node.statusMap || node.statusMap.length === 0) {
    return {
      effectiveStatus: error ? 'UN' : 'SU',
      evaluations: [],
    };
  }

  const evaluations: StatusRuleEvaluation[] = [];
  let matchedRule: { expression: string; status: 'SU' | 'FA' | 'UN' } | undefined;

  for (const rule of node.statusMap) {
    let matched = false;
    let evalErrMsg: string | undefined;
    if (!matchedRule) {
      const cond = rule.key.trim();
      if (cond.startsWith('$Exception{')) {
        matched = Boolean(error && matchesSeataException(cond, error));
      } else if (!error) {
        try {
          const normalizedCond = cond.replace(/\$Return\b/g, '#root');
          matched = evalSpelBoolean(normalizedCond, rootResult ?? {});
        } catch (err) {
          matched = false;
          const detail = formatSpelErrorDetail(cond, err);
          evalErrMsg = detail.message;
          if (errors) {
            errors.push({
              scope: 'Status',
              path: `Status → ${rule.value}`,
              expression: cond,
              ...detail,
            });
          }
        }
      }
    }
    evaluations.push({
      expression: rule.key,
      targetStatus: rule.value,
      matched,
      ...(evalErrMsg ? { error: evalErrMsg } : {}),
    });
    if (matched) {
      matchedRule = { expression: rule.key, status: rule.value };
    }
  }

  return {
    effectiveStatus: matchedRule?.status ?? (error ? 'UN' : 'SU'),
    matchedRule,
    evaluations,
  };
}

function findMatchingCatchEdge(outgoing: SagaEdge[], error: Error): SagaEdge | undefined {
  const catchEdges = outgoing.filter((e) => e.type === 'Catch');
  for (const edge of catchEdges) {
    const exList = edge.exceptions && edge.exceptions.length > 0 ? edge.exceptions : ['java.lang.Throwable'];
    if (exList.some((ex) => matchesSeataException(ex, error))) {
      return edge;
    }
  }
  return undefined;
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
  allSpelErrors: Array<SpelEvaluationError & { stepNumber: number; machineName: string; nodeName: string }>;
  globalStepCounter: number;
  compEntryCounter: number;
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

function pushUnique(arr: string[], item: string): void {
  if (!arr.includes(item)) arr.push(item);
}

function snapshotCompStack(stack: InternalCompStackEntry[]): CompensationStackEntrySnapshot[] {
  return stack.map((e) => ({
    id: e.id,
    machineName: e.machineName,
    sourceNodeId: e.sourceNode.id,
    sourceNodeName: e.sourceNode.name,
    compNodeId: e.compNode.id,
    compNodeName: e.compNode.name,
    state: e.state,
  }));
}

export interface ProjectSagaRunOptions {
  businessKey?: string | null;
  correlationId?: string | null;
  executionId: string;
  crashAtNode?: string; // "machineName::nodeId"
  maxDepth?: number;
  maxSteps?: number;
  startAtNodeId?: string;
  initialCompStackNodeIds?: string[];
  parentInstanceId?: string | null;
}

export interface ProjectSagaRuntimeDeps {
  getMachineGraph: (machineName: string) => SagaGraph | undefined;
  getExternalOperation?: (opId: string) => LoadedOpenApiOperation | undefined;
  services: ProjectServiceRegistry;
  stateStore: ProjectStateStore;
  getCustomBeanStub: (serviceName: string, methodName: string) => unknown | undefined;
  setActiveCallContext: (ctx: ServiceExecutionContext | undefined) => void;
}

export class ProjectSagaRuntime {
  private readonly deps: ProjectSagaRuntimeDeps;

  constructor(deps: ProjectSagaRuntimeDeps) {
    this.deps = deps;
  }

  async execute(
    machineName: string,
    initialParams: Record<string, unknown>,
    options: ProjectSagaRunOptions
  ): Promise<{ instance: SagaInstanceRecord; simulationResult: SimulationResult }> {
    const tracker: SharedExecutionTracker = {
      visitedByMachine: {},
      allCompensatedStates: [],
      allSpelErrors: [],
      globalStepCounter: 0,
      compEntryCounter: 0,
    };

    return this.executeInternal(
      machineName,
      initialParams,
      options,
      0,
      new Set([machineName]),
      [{ machineName }],
      tracker,
      []
    );
  }

  async recoverForward(
    instanceId: string,
    executionId: string
  ): Promise<{ instance: SagaInstanceRecord; simulationResult: SimulationResult }> {
    const inst = this.deps.stateStore.getInstance(instanceId);
    if (!inst) {
      throw new Error(`Saga instance '${instanceId}' not found`);
    }
    const targetMachine = inst.crashedAtNode?.machineName || inst.machineName;
    const resumeNode = inst.crashedAtNode?.nodeId;
    // If crash happened inside a child SubStateMachine, resume from that child instance's latest context
    const crashedChild =
      targetMachine !== inst.machineName
        ? [...this.deps.stateStore.instances.values()]
            .reverse()
            .find(
              (c) =>
                c.machineName === targetMachine &&
                c.crashedAtNode?.nodeId === resumeNode &&
                (c.parentId === inst.id || (inst.businessKey && c.businessKey === inst.businessKey))
            )
        : undefined;
    const resumeContext = deepCloneValue(crashedChild?.context ?? inst.context);

    const { instance: recovered, simulationResult } = await this.execute(
      targetMachine,
      resumeContext,
      {
        businessKey: inst.businessKey,
        correlationId: inst.correlationId,
        executionId,
        startAtNodeId: resumeNode,
        parentInstanceId: crashedChild?.parentId ?? inst.parentId,
      }
    );
    // Update original crashed instance (and crashed child if any) to reflect recovery completion
    const endedAt = new Date().toISOString();
    if (crashedChild) {
      crashedChild.status = recovered.status;
      crashedChild.isRunning = false;
      crashedChild.endedAt = endedAt;
      crashedChild.endParams = deepCloneValue(recovered.endParams);
      crashedChild.context = deepCloneValue(recovered.context);
      crashedChild.crashedAtNode = undefined;
      crashedChild.error = undefined;
    }
    inst.status = recovered.status;
    inst.isRunning = false;
    inst.endedAt = endedAt;
    inst.endParams = deepCloneValue(recovered.endParams);
    inst.context = deepCloneValue(recovered.context);
    inst.crashedAtNode = undefined;
    inst.error = undefined;
    inst.simulationResult = simulationResult;
    return { instance: inst, simulationResult };
  }

  async recoverCompensate(
    instanceId: string,
    executionId: string
  ): Promise<{ instance: SagaInstanceRecord; simulationResult: SimulationResult }> {
    const inst = this.deps.stateStore.getInstance(instanceId);
    if (!inst) {
      throw new Error(`Saga instance '${instanceId}' not found`);
    }
    const graph = this.deps.getMachineGraph(inst.machineName);
    if (!graph) {
      throw new Error(`StateMachine graph '${inst.machineName}' not found`);
    }

    // Find all previously committed forward steps on this instance (or its children) that have a CompensateState
    const compStepsToRun: Array<{ graph: SagaGraph; sourceNode: SagaNode; compNode: SagaNode }> = [];
    const relatedSteps = this.deps.stateStore.stepJournals.filter(
      (s) =>
        s.phase === 'forward' &&
        s.status === 'COMMITTED' &&
        (s.instanceId === inst.id ||
          (inst.businessKey && s.businessKey === inst.businessKey))
    );
    for (const st of relatedSteps) {
      const g = this.deps.getMachineGraph(st.machineName);
      if (!g) continue;
      const srcNode = g.nodes.find((n) => n.name === st.stepName || n.id === st.stepName);
      if (!srcNode) continue;
      const compEdge = g.edges.find((e) => e.source === srcNode.id && e.type === 'Compensation');
      if (!compEdge) continue;
      const compNode = g.nodes.find((n) => n.id === compEdge.target);
      if (compNode) {
        compStepsToRun.push({ graph: g, sourceNode: srcNode, compNode });
      }
    }

    const ctx = deepCloneValue(inst.context);
    const steps: SimulationStep[] = [];
    const compensatedStates: string[] = [];
    const visitedByMachine: Record<string, MachineVisitSummary> = {};
    let allCompSucceeded = true;

    const allRecoverSpelErrors: Array<
      SpelEvaluationError & { stepNumber: number; machineName: string; nodeName: string }
    > = [];

    for (let i = compStepsToRun.length - 1; i >= 0; i -= 1) {
      const { graph: g, sourceNode, compNode } = compStepsToRun[i];
      const summary = ensureVisitSummary(visitedByMachine, g.meta.name);
      const before = deepCloneValue(ctx);
      const stepSpelErrors: SpelEvaluationError[] = [];
      const resolvedInput = resolveNodeInput(compNode, ctx, stepSpelErrors);
      const t0 = performance.now();
      let callMeta: ServiceCallMetadata | undefined;
      let rawResult: unknown;
      let errObj: Error | null = null;

      try {
        rawResult = await this.invokeServiceTask(compNode, resolvedInput, {
          correlationId: inst.correlationId ?? undefined,
          executionId,
          machineName: g.meta.name,
          stateName: compNode.name,
          onCallMeta: (m) => {
            callMeta = m;
          },
        });
      } catch (err) {
        errObj = err instanceof Error ? err : new Error(String(err));
      }

      const statusEval = evaluateStatusMatrix(compNode, rawResult, errObj, stepSpelErrors);
      const compMappedOutput = !errObj
        ? applyOutputMapping(compNode, rawResult, ctx, stepSpelErrors)
        : undefined;
      const compInputTemplate = parseNodeInputTemplate(compNode);
      const compOutputTemplate = parseNodeOutputTemplate(compNode);
      const succeeded = !errObj && statusEval.effectiveStatus === 'SU';
      if (!succeeded) allCompSucceeded = false;
      compensatedStates.push(compNode.name);

      const durationMs = Math.max(1, Math.round(performance.now() - t0));
      this.deps.stateStore.appendStepJournal({
        executionId,
        instanceId: inst.id,
        machineName: g.meta.name,
        businessKey: inst.businessKey,
        correlationId: inst.correlationId,
        stepName: compNode.name,
        stepType: compNode.type,
        phase: 'compensation',
        forwardStepName: sourceNode.name,
        status: succeeded ? 'COMMITTED' : 'FAILED',
        engineStatus: statusEval.effectiveStatus,
        inputData: resolvedInput,
        outputData: rawResult,
        errorMessage: errObj?.message,
        durationMs,
        trafficLogId: callMeta?.trafficLog?.id,
        externalOpId: callMeta?.externalOpId,
      });

      const stepNumber = steps.length + 1;
      pushUnique(summary.nodeIds, compNode.id);
      if (succeeded) pushUnique(summary.compensatedNodeIds, compNode.id);
      else pushUnique(summary.failedNodeIds, compNode.id);

      if (stepSpelErrors.length > 0) {
        for (const se of stepSpelErrors) {
          allRecoverSpelErrors.push({
            ...se,
            stepNumber,
            machineName: g.meta.name,
            nodeName: compNode.name,
          });
        }
      }

      steps.push({
        stepNumber,
        nodeId: compNode.id,
        targetNodeId: compNode.id,
        machineName: g.meta.name,
        nodeName: compNode.name,
        nodeType: compNode.type,
        phase: 'compensation',
        status: succeeded ? 'COMPENSATED' : statusEval.effectiveStatus,
        detail: succeeded
          ? `手動補償恢復：執行 ${compNode.name}（補償 ${sourceNode.name}）成功。`
          : `手動補償恢復：執行 ${compNode.name} 失敗 (${statusEval.effectiveStatus})。`,
        detailEn: succeeded
          ? `Manual compensation recovery: ${compNode.name} (for ${sourceNode.name}) succeeded.`
          : `Manual compensation recovery: ${compNode.name} failed (${statusEval.effectiveStatus}).`,
        callStack: [{ machineName: g.meta.name }],
        contextBefore: before,
        contextSnapshot: deepCloneValue(ctx),
        contextDiff: computeContextDiff(before, ctx),
        resolvedInput,
        rawResult: errObj ? { error: errObj.message } : deepCloneValue(rawResult),
        ...(compInputTemplate !== undefined ? { inputTemplate: compInputTemplate } : {}),
        ...(compOutputTemplate !== undefined ? { outputTemplate: compOutputTemplate } : {}),
        ...(compMappedOutput !== undefined ? { mappedOutput: compMappedOutput } : {}),
        ...(compNode.serviceName ? { serviceName: compNode.serviceName } : {}),
        ...(compNode.serviceMethod ? { serviceMethod: compNode.serviceMethod } : {}),
        matchedStatusRule: statusEval.matchedRule,
        statusRuleEvaluations: statusEval.evaluations,
        ...(stepSpelErrors.length > 0 ? { spelErrors: stepSpelErrors } : {}),
        trafficLogId: callMeta?.trafficLog?.id,
        externalOpId: callMeta?.externalOpId,
        matchedMockRuleIndex: callMeta?.matchedMockRuleIndex,
        httpStatus: callMeta?.httpStatus,
        durationMs,
      });
    }

    inst.status = 'FA';
    inst.compensationStatus = allCompSucceeded ? 'SU' : 'FA';
    inst.isRunning = false;
    inst.endedAt = new Date().toISOString();
    inst.context = ctx;
    inst.crashedAtNode = undefined;
    inst.error = undefined;

    const simResult: SimulationResult = {
      rootMachineName: inst.machineName,
      finalStatus: allCompSucceeded ? 'COMPENSATED' : 'FA',
      steps,
      finalContext: ctx,
      compensatedStates,
      allCompensatedStates: compensatedStates.map((s) => ({
        machineName: inst.machineName,
        stateName: s,
        succeeded: allCompSucceeded,
      })),
      visitedNodeIds: steps.map((s) => s.targetNodeId),
      visitedEdgeIds: [],
      visitedByMachine,
      breakpointsHit: [],
      ...(allRecoverSpelErrors.length > 0 ? { spelErrors: allRecoverSpelErrors } : {}),
    };
    inst.simulationResult = simResult;
    return { instance: inst, simulationResult: simResult };
  }

  private async invokeServiceTask(
    node: SagaNode,
    resolvedInput: unknown[],
    callCtx: ServiceExecutionContext
  ): Promise<unknown> {
    const svcName = (node.serviceName ?? '').trim();
    const methodName = (node.serviceMethod ?? '').trim();
    const handler = this.deps.services.get(svcName, methodName);
    if (handler) {
      this.deps.setActiveCallContext(callCtx);
      try {
        return await Promise.resolve(handler(...resolvedInput));
      } finally {
        this.deps.setActiveCallContext(undefined);
      }
    }

    const customStub = this.deps.getCustomBeanStub(svcName, methodName);
    if (customStub !== undefined) {
      return deepCloneValue(customStub);
    }

    // Generic fallback:
    // (a) Any unregistered OpenAPI-wrapper bean passing a mounted `specFile#opId` ref in Input, OR
    // (b) ServiceMethod directly matching a mounted External OpenAPI operationId.
    const callOpenApi = this.deps.services.get('myOpenApiService', 'callOpenApi');
    if (callOpenApi) {
      const explicitSpecRef = resolvedInput.find(
        (arg): arg is string =>
          typeof arg === 'string' &&
          arg.includes('#') &&
          Boolean(this.deps.getExternalOperation?.(arg.trim()))
      );
      const targetOpRef =
        explicitSpecRef?.trim() ||
        (methodName && this.deps.getExternalOperation?.(methodName) ? methodName : undefined);

      if (targetOpRef) {
        let payloadArg: Record<string, unknown> = {};
        const remainingArgs = explicitSpecRef
          ? resolvedInput.filter((a) => a !== explicitSpecRef && typeof a !== 'string')
          : resolvedInput;
        if (
          remainingArgs.length === 1 &&
          remainingArgs[0] &&
          typeof remainingArgs[0] === 'object' &&
          !Array.isArray(remainingArgs[0])
        ) {
          payloadArg = remainingArgs[0] as Record<string, unknown>;
        } else if (remainingArgs.length > 0) {
          // Map positional Seata Input arguments (e.g. ["$.[orderId]", "$.[qty]"]) onto OpenAPI param/body field names
          const extOp = this.deps.getExternalOperation?.(targetOpRef);
          if (extOp) {
            const fields = extractOperationFieldDescriptors(extOp);
            remainingArgs.forEach((argVal, idx) => {
              const field = fields[idx];
              if (field) {
                payloadArg[field.name] = argVal;
              } else {
                payloadArg[`arg${idx}`] = argVal;
              }
            });
          } else {
            remainingArgs.forEach((argVal, idx) => {
              payloadArg[`arg${idx}`] = argVal;
            });
          }
        }
        this.deps.setActiveCallContext(callCtx);
        try {
          const probe = (await Promise.resolve(
            callOpenApi(targetOpRef, payloadArg)
          )) as Record<string, unknown>;
          if (probe && probe.errorType !== 'CONFIG_ERROR') {
            return probe;
          }
        } finally {
          this.deps.setActiveCallContext(undefined);
        }
      }
    }

    throw new Error(
      `ServiceBean '${svcName}.${methodName}()' is not registered. Provide services/*.mock.js or configure a custom bean stub.`
    );
  }

  private async executeInternal(
    machineName: string,
    initialParams: Record<string, unknown>,
    options: ProjectSagaRunOptions,
    depth: number,
    activeChain: Set<string>,
    callStack: SimulationCallFrame[],
    tracker: SharedExecutionTracker,
    inheritedCompStack: InternalCompStackEntry[]
  ): Promise<{ instance: SagaInstanceRecord; simulationResult: SimulationResult }> {
    const graph = this.deps.getMachineGraph(machineName);
    if (!graph) {
      throw new Error(`StateMachine '${machineName}' is not loaded in this project.`);
    }

    const startedMs = performance.now();
    const instance = this.deps.stateStore.recordInstanceStarted({
      machineName,
      businessKey: options.businessKey ?? null,
      parentId: options.parentInstanceId ?? null,
      correlationId: options.correlationId ?? null,
      startParams: initialParams,
    });

    const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
    const context: Record<string, unknown> = deepCloneValue(initialParams);
    const steps: SimulationStep[] = [];
    const visitedNodeIds: string[] = [];
    const visitedEdgeIds: string[] = [];
    const compensatedStates: string[] = [];
    const compensationStack: InternalCompStackEntry[] = [];
    const maxDepth = options.maxDepth ?? 6;
    const maxSteps = options.maxSteps ?? 200;
    const visitSummary = ensureVisitSummary(tracker.visitedByMachine, machineName);

    const recordStep = (
      stepData: Omit<
        SimulationStep,
        'stepNumber' | 'machineName' | 'callStack' | 'compensationStackSnapshot'
      >
    ) => {
      tracker.globalStepCounter += 1;
      const stepNumber = tracker.globalStepCounter;
      const spelErrCount = stepData.spelErrors?.length ?? 0;
      const detail =
        spelErrCount > 0
          ? `${stepData.detail} · ⚠️ ${spelErrCount} 個 SpEL 解析錯誤`
          : stepData.detail;
      const detailEn =
        spelErrCount > 0
          ? `${stepData.detailEn} · ${spelErrCount} SpEL error(s)`
          : stepData.detailEn;
      const fullStep: SimulationStep = {
        ...stepData,
        detail,
        detailEn,
        stepNumber,
        machineName,
        callStack: callStack.map((f) => ({ ...f })),
        compensationStackSnapshot: snapshotCompStack([...inheritedCompStack, ...compensationStack]),
      };
      steps.push(fullStep);
      if (stepData.spelErrors && stepData.spelErrors.length > 0) {
        for (const se of stepData.spelErrors) {
          tracker.allSpelErrors.push({
            ...se,
            stepNumber,
            machineName,
            nodeName: stepData.nodeName,
          });
        }
      }
      pushUnique(visitSummary.nodeIds, stepData.targetNodeId);
      if (stepData.targetEdgeId) pushUnique(visitSummary.edgeIds, stepData.targetEdgeId);
      if (stepData.status === 'COMPENSATED') pushUnique(visitSummary.compensatedNodeIds, stepData.targetNodeId);
      if (stepData.status === 'FA') pushUnique(visitSummary.failedNodeIds, stepData.targetNodeId);
      if (!visitSummary.stepNumbersByNode[stepData.targetNodeId]) {
        visitSummary.stepNumbersByNode[stepData.targetNodeId] = [];
      }
      visitSummary.stepNumbersByNode[stepData.targetNodeId].push(stepNumber);
    };

    const finalizeInstance = (
      engineStatus: ExecutionStatusCode,
      simFinalStatus: SimulationResult['finalStatus'],
      compStatus: ExecutionStatusCode | null,
      errorObj?: { code?: string; message: string },
      crashedAt?: { machineName: string; nodeId: string }
    ): { instance: SagaInstanceRecord; simulationResult: SimulationResult } => {
      instance.status = engineStatus;
      instance.compensationStatus = compStatus;
      instance.isRunning = Boolean(crashedAt);
      instance.endedAt = crashedAt ? null : new Date().toISOString();
      instance.durationMs = Math.max(1, Math.round(performance.now() - startedMs));
      instance.context = deepCloneValue(context);
      instance.endParams = deepCloneValue(context);
      instance.error = errorObj;
      instance.crashedAtNode = crashedAt;

      const simulationResult: SimulationResult = {
        rootMachineName: machineName,
        finalStatus: simFinalStatus,
        steps,
        finalContext: deepCloneValue(context),
        compensatedStates,
        allCompensatedStates: tracker.allCompensatedStates,
        visitedNodeIds,
        visitedEdgeIds,
        visitedByMachine: tracker.visitedByMachine,
        breakpointsHit: [],
        ...(tracker.allSpelErrors.length > 0 ? { spelErrors: tracker.allSpelErrors } : {}),
        error: errorObj?.message,
      };
      instance.simulationResult = simulationResult;
      return { instance, simulationResult };
    };

    const startNode = graph.nodes.find((n) => n.type === 'StartState');
    const startEdge = startNode
      ? graph.edges.find((e) => e.source === startNode.id && e.type === 'Transition')
      : undefined;

    let currentId: string | undefined = options.startAtNodeId;
    if (!currentId) {
      if (!startNode || !startEdge || !nodeMap.has(startEdge.target)) {
        return finalizeInstance('FA', 'FA', null, {
          message: `StateMachine '${machineName}' is missing a connected StartState.`,
        });
      }
      visitedNodeIds.push(startNode.id);
      visitedEdgeIds.push(startEdge.id);
      recordStep({
        nodeId: startNode.id,
        targetNodeId: startNode.id,
        nodeName: 'Start',
        nodeType: 'StartState',
        phase: 'forward',
        status: 'SU',
        detail: `啟動狀態機「${machineName}」，進入 ${startEdge.target}`,
        detailEn: `Started "${machineName}", transitioning to ${startEdge.target}`,
        edgeId: startEdge.id,
        targetEdgeId: startEdge.id,
        depth,
        subMachineName: depth > 0 ? machineName : undefined,
        resolvedInput: deepCloneValue(initialParams),
        rawResult: {
          machineName,
          nextState: startEdge.target,
          initialContext: deepCloneValue(context),
        },
        contextBefore: deepCloneValue(context),
        contextSnapshot: deepCloneValue(context),
        contextDiff: [],
      });
      currentId = startEdge.target;
    }

    let guard = 0;
    let hasCompensated = false;
    let lastCompStatus: ExecutionStatusCode | null = null;

    while (currentId && guard < maxSteps) {
      guard += 1;
      const node = nodeMap.get(currentId);
      if (!node) break;

      visitedNodeIds.push(node.id);
      const outgoing = graph.edges.filter((e) => e.source === node.id);

      // Crash Injection check
      const scopedKey = makeScopedNodeKey(machineName, node.id);
      if (options.crashAtNode && (options.crashAtNode === scopedKey || options.crashAtNode === node.id)) {
        const crashErr = new SimulatedCrashError(machineName, node.id);
        this.deps.stateStore.appendStepJournal({
          executionId: options.executionId,
          instanceId: instance.id,
          machineName,
          businessKey: options.businessKey ?? null,
          correlationId: options.correlationId ?? null,
          stepName: node.name,
          stepType: node.type,
          phase: 'forward',
          status: 'UNCONFIRMED',
          engineStatus: 'UN',
          errorMessage: crashErr.message,
          durationMs: 1,
        });
        recordStep({
          nodeId: node.id,
          targetNodeId: node.id,
          nodeName: node.name,
          nodeType: node.type,
          phase: 'forward',
          status: 'UN',
          detail: `⚡ 模擬程序崩潰於節點「${node.name}」— 實例停滯於 UN，可至「狀態與稽核」進行 Forward / Compensate 恢復。`,
          detailEn: `Simulated process crash at "${node.name}" — instance halted in UN; recover via State & Audit tab.`,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          contextBefore: deepCloneValue(context),
          contextSnapshot: deepCloneValue(context),
          contextDiff: [],
        });
        return finalizeInstance(
          'UN',
          'UN',
          lastCompStatus,
          { code: 'SIMULATED_CRASH', message: crashErr.message },
          { machineName, nodeId: node.id }
        );
      }

      // 1. Succeed
      if (node.type === 'Succeed') {
        const snap = deepCloneValue(context);
        recordStep({
          nodeId: node.id,
          targetNodeId: node.id,
          nodeName: node.name,
          nodeType: node.type,
          phase: 'terminal',
          status: 'SU',
          detail: `到達終止節點 ${node.name}，狀態機「${machineName}」完成 (SU)。`,
          detailEn: `Reached terminal ${node.name}. StateMachine "${machineName}" completed (SU).`,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          contextBefore: snap,
          contextSnapshot: snap,
          contextDiff: [],
        });
        return finalizeInstance('SU', 'SU', lastCompStatus);
      }

      // 2. Fail
      if (node.type === 'Fail') {
        const snap = deepCloneValue(context);
        const code = node.errorCode || 'SAGA_FAILED';
        recordStep({
          nodeId: node.id,
          targetNodeId: node.id,
          nodeName: node.name,
          nodeType: node.type,
          phase: 'terminal',
          status: hasCompensated ? 'COMPENSATED' : 'FA',
          detail: `到達失敗終止節點 ${node.name}（ErrorCode: ${code}）。`,
          detailEn: `Reached Fail state ${node.name} (ErrorCode: ${code}).`,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          contextBefore: snap,
          contextSnapshot: snap,
          contextDiff: [],
        });
        return finalizeInstance(
          'FA',
          hasCompensated ? 'COMPENSATED' : 'FA',
          lastCompStatus,
          { code, message: node.message || code }
        );
      }

      // 3. CompensationTrigger (Full LIFO Unwind)
      if (node.type === 'CompensationTrigger') {
        const beforeTrigger = deepCloneValue(context);
        recordStep({
          nodeId: node.id,
          targetNodeId: node.id,
          nodeName: node.name,
          nodeType: node.type,
          phase: 'compensation',
          status: 'COMPENSATED',
          detail: `觸發 CompensationTrigger：逆序補償 ${compensationStack.length} 個正向任務。`,
          detailEn: `CompensationTrigger fired: unwinding ${compensationStack.length} task(s) in LIFO order.`,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          contextBefore: beforeTrigger,
          contextSnapshot: beforeTrigger,
          contextDiff: [],
        });

        let catchDivertedTarget: string | undefined;
        let allSucceeded = true;

        while (compensationStack.length > 0) {
          const entry = compensationStack.pop()!;
          entry.state = 'unwinding';
          const compNode = entry.compNode;
          const compOutgoing = graph.edges.filter((e) => e.source === compNode.id);
          visitedEdgeIds.push(entry.edgeId);
          visitedNodeIds.push(compNode.id);
          pushUnique(visitSummary.edgeIds, entry.edgeId);

          const compBefore = deepCloneValue(context);
          const compSpelErrors: SpelEvaluationError[] = [];
          const compResolvedInput = resolveNodeInput(compNode, context, compSpelErrors);
          const t0 = performance.now();
          let callMeta: ServiceCallMetadata | undefined;
          let compResult: unknown;
          let compErr: Error | null = null;

          try {
            compResult = await this.invokeServiceTask(compNode, compResolvedInput, {
              correlationId: options.correlationId ?? undefined,
              executionId: options.executionId,
              machineName,
              stateName: compNode.name,
              onCallMeta: (m) => {
                callMeta = m;
              },
            });
          } catch (err) {
            compErr = err instanceof Error ? err : new Error(String(err));
          }

          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          const statusEval = evaluateStatusMatrix(compNode, compResult, compErr, compSpelErrors);
          const compMappedOutput = !compErr
            ? applyOutputMapping(compNode, compResult, context, compSpelErrors)
            : undefined;
          const compInputTemplate = parseNodeInputTemplate(compNode);
          const compOutputTemplate = parseNodeOutputTemplate(compNode);

          const compSucceeded = !compErr && statusEval.effectiveStatus === 'SU';
          entry.state = compSucceeded ? 'compensated' : 'failed';
          if (!compSucceeded) allSucceeded = false;
          if (compSucceeded) hasCompensated = true;
          compensatedStates.push(compNode.name);
          tracker.allCompensatedStates.push({
            machineName,
            stateName: compNode.name,
            succeeded: compSucceeded,
          });

          this.deps.stateStore.appendStepJournal({
            executionId: options.executionId,
            instanceId: instance.id,
            machineName,
            businessKey: options.businessKey ?? null,
            correlationId: options.correlationId ?? null,
            stepName: compNode.name,
            stepType: compNode.type,
            phase: 'compensation',
            forwardStepName: entry.sourceNode.name,
            status: compSucceeded ? 'COMMITTED' : compErr ? 'UNCONFIRMED' : 'FAILED',
            engineStatus: statusEval.effectiveStatus,
            inputData: compResolvedInput,
            outputData: compResult,
            errorMessage: compErr?.message,
            durationMs,
            trafficLogId: callMeta?.trafficLog?.id,
            externalOpId: callMeta?.externalOpId,
          });

          const compAfter = deepCloneValue(context);
          const compDiff = computeContextDiff(compBefore, compAfter);

          if (compErr) {
            const matchedCatch = findMatchingCatchEdge(compOutgoing, compErr);
            recordStep({
              nodeId: compNode.id,
              targetNodeId: compNode.id,
              nodeName: compNode.name,
              nodeType: compNode.type,
              phase: 'compensation',
              status: matchedCatch ? 'UN' : 'FA',
              detail: `補償「${entry.sourceNode.name}」執行 ${compNode.name} 拋出例外：${compErr.message}`,
              detailEn: `Compensation "${compNode.name}" threw: ${compErr.message}`,
              edgeId: matchedCatch?.id ?? entry.edgeId,
              targetEdgeId: matchedCatch?.id ?? entry.edgeId,
              depth,
              subMachineName: depth > 0 ? machineName : undefined,
              resolvedInput: compResolvedInput,
              rawResult: { error: compErr.message },
              ...(compInputTemplate !== undefined ? { inputTemplate: compInputTemplate } : {}),
              ...(compOutputTemplate !== undefined ? { outputTemplate: compOutputTemplate } : {}),
              ...(compNode.serviceName ? { serviceName: compNode.serviceName } : {}),
              ...(compNode.serviceMethod ? { serviceMethod: compNode.serviceMethod } : {}),
              matchedStatusRule: statusEval.matchedRule,
              statusRuleEvaluations: statusEval.evaluations,
              ...(compSpelErrors.length > 0 ? { spelErrors: compSpelErrors } : {}),
              contextBefore: compBefore,
              contextSnapshot: compAfter,
              contextDiff: compDiff,
              trafficLogId: callMeta?.trafficLog?.id,
              externalOpId: callMeta?.externalOpId,
              matchedMockRuleIndex: callMeta?.matchedMockRuleIndex,
              httpStatus: callMeta?.httpStatus,
              durationMs,
            });
            if (matchedCatch) {
              visitedEdgeIds.push(matchedCatch.id);
              catchDivertedTarget = matchedCatch.target;
              break;
            }
            return finalizeInstance('FA', 'FA', 'FA', { message: compErr.message });
          }

          recordStep({
            nodeId: compNode.id,
            targetNodeId: compNode.id,
            nodeName: compNode.name,
            nodeType: compNode.type,
            phase: 'compensation',
            status: compSucceeded ? 'COMPENSATED' : statusEval.effectiveStatus,
            detail: compSucceeded
              ? `補償「${entry.sourceNode.name}」→ ${compNode.name} 成功 (SU)${callMeta?.externalOpId ? ` [HTTP ${callMeta.httpStatus}]` : ''}。`
              : `補償「${entry.sourceNode.name}」→ ${compNode.name} 失敗 (${statusEval.effectiveStatus})。`,
            detailEn: compSucceeded
              ? `Compensated "${entry.sourceNode.name}" via ${compNode.name} (SU).`
              : `Compensation "${compNode.name}" failed (${statusEval.effectiveStatus}).`,
            edgeId: entry.edgeId,
            targetEdgeId: entry.edgeId,
            depth,
            subMachineName: depth > 0 ? machineName : undefined,
            resolvedInput: compResolvedInput,
            rawResult: deepCloneValue(compResult),
            ...(compInputTemplate !== undefined ? { inputTemplate: compInputTemplate } : {}),
            ...(compOutputTemplate !== undefined ? { outputTemplate: compOutputTemplate } : {}),
            ...(compMappedOutput !== undefined ? { mappedOutput: compMappedOutput } : {}),
            ...(compNode.serviceName ? { serviceName: compNode.serviceName } : {}),
            ...(compNode.serviceMethod ? { serviceMethod: compNode.serviceMethod } : {}),
            matchedStatusRule: statusEval.matchedRule,
            statusRuleEvaluations: statusEval.evaluations,
            ...(compSpelErrors.length > 0 ? { spelErrors: compSpelErrors } : {}),
            contextBefore: compBefore,
            contextSnapshot: compAfter,
            contextDiff: compDiff,
            trafficLogId: callMeta?.trafficLog?.id,
            externalOpId: callMeta?.externalOpId,
            matchedMockRuleIndex: callMeta?.matchedMockRuleIndex,
            httpStatus: callMeta?.httpStatus,
            durationMs,
          });
        }

        lastCompStatus = allSucceeded ? 'SU' : 'FA';
        if (catchDivertedTarget) {
          currentId = catchDivertedTarget;
          continue;
        }
        const nextEdge = outgoing.find((e) => e.type === 'Transition');
        if (nextEdge) {
          visitedEdgeIds.push(nextEdge.id);
          pushUnique(visitSummary.edgeIds, nextEdge.id);
          currentId = nextEdge.target;
          continue;
        }
        return finalizeInstance('FA', allSucceeded ? 'COMPENSATED' : 'FA', lastCompStatus);
      }

      // 4. Choice
      if (node.type === 'Choice') {
        const choiceEdges = outgoing.filter((e) => e.type === 'Choice');
        const defaultEdge = outgoing.find((e) => e.type === 'Default');
        const branchEvaluations: ChoiceBranchEvaluation[] = [];
        const choiceSpelErrors: SpelEvaluationError[] = [];
        let matchedEdge: SagaEdge | undefined;

        for (const edge of choiceEdges) {
          const expr = edge.expression || '';
          let matched = false;
          let evalErrMsg: string | undefined;
          try {
            matched = evalSpelBoolean(expr, context);
          } catch (err) {
            matched = false;
            const detail = formatSpelErrorDetail(expr, err);
            evalErrMsg = detail.message;
            choiceSpelErrors.push({
              scope: 'Choice',
              path: `Choice → ${edge.target}`,
              expression: expr,
              ...detail,
            });
          }
          // Reuse clause breakdown helper for DebugDock readability
          const clauseInfo = evaluateLegacySpelForClauses(expr, context);
          const isFirstMatch = !matchedEdge && matched;
          branchEvaluations.push({
            edgeId: edge.id,
            target: edge.target,
            expression: expr,
            matched: isFirstMatch,
            clauses: clauseInfo.clauses,
            ...(evalErrMsg ? { error: evalErrMsg } : {}),
          });
          if (isFirstMatch) matchedEdge = edge;
        }

        let usedDefault = false;
        if (defaultEdge) {
          const defMatched = !matchedEdge;
          branchEvaluations.push({
            edgeId: defaultEdge.id,
            target: defaultEdge.target,
            isDefault: true,
            matched: defMatched,
            clauses: [],
          });
          if (defMatched) {
            matchedEdge = defaultEdge;
            usedDefault = true;
          }
        }

        const snap = deepCloneValue(context);
        if (!matchedEdge) {
          recordStep({
            nodeId: node.id,
            targetNodeId: node.id,
            nodeName: node.name,
            nodeType: node.type,
            phase: 'forward',
            status: 'FA',
            detail: `Choice「${node.name}」無匹配分支且未設定 Default。`,
            detailEn: `Choice "${node.name}" matched no branch and has no Default.`,
            depth,
            subMachineName: depth > 0 ? machineName : undefined,
            choiceEvaluations: branchEvaluations,
            ...(choiceSpelErrors.length > 0 ? { spelErrors: choiceSpelErrors } : {}),
            contextBefore: snap,
            contextSnapshot: snap,
            contextDiff: [],
          });
          return finalizeInstance('FA', 'FA', lastCompStatus, {
            message:
              choiceSpelErrors.length > 0
                ? `Choice "${node.name}" SpEL evaluation failed: ${choiceSpelErrors[0].message}`
                : `Choice "${node.name}" matched no branch.`,
          });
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
            ? `Choice「${node.name}」走 Default → ${matchedEdge.target}`
            : `Choice「${node.name}」命中 (${matchedEdge.expression}) → ${matchedEdge.target}`,
          detailEn: usedDefault
            ? `Choice "${node.name}" fell through to Default -> ${matchedEdge.target}`
            : `Choice "${node.name}" matched (${matchedEdge.expression}) -> ${matchedEdge.target}`,
          edgeId: matchedEdge.id,
          targetEdgeId: matchedEdge.id,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          choiceEvaluations: branchEvaluations,
          ...(choiceSpelErrors.length > 0 ? { spelErrors: choiceSpelErrors } : {}),
          contextBefore: snap,
          contextSnapshot: snap,
          contextDiff: [],
        });
        currentId = matchedEdge.target;
        continue;
      }

      // 5. ScriptTask (Groovy)
      if (node.type === 'ScriptTask') {
        const beforeCtx = deepCloneValue(context);
        const scriptSpelErrors: SpelEvaluationError[] = [];
        const resolvedInput = resolveNodeInput(node, context, scriptSpelErrors);
        const t0 = performance.now();
        let scriptResult: unknown = true;
        let scriptErr: Error | null = null;

        try {
          if (node.scriptContent) {
            const scriptVars: Record<string, unknown> = { ...deepCloneValue(context) };
            for (const item of resolvedInput) {
              if (item && typeof item === 'object' && !Array.isArray(item)) {
                Object.assign(scriptVars, deepCloneValue(item));
              }
            }
            const evalRes = evaluateGroovyScriptSafe(node.scriptContent, scriptVars);
            scriptResult = evalRes.value;
          }
        } catch (err) {
          scriptErr = err instanceof Error ? err : new Error(String(err));
        }

        const durationMs = Math.max(1, Math.round(performance.now() - t0));
        if (scriptErr) {
          const matchedCatch = findMatchingCatchEdge(outgoing, scriptErr);
          if (matchedCatch) {
            visitedEdgeIds.push(matchedCatch.id);
            recordStep({
              nodeId: node.id,
              targetNodeId: node.id,
              nodeName: node.name,
              nodeType: node.type,
              phase: 'forward',
              status: 'UN',
              detail: `腳本「${node.name}」異常 (${scriptErr.message})，轉入 Catch → ${matchedCatch.target}`,
              detailEn: `Script "${node.name}" threw (${scriptErr.message}), caught -> ${matchedCatch.target}`,
              edgeId: matchedCatch.id,
              targetEdgeId: matchedCatch.id,
              depth,
              subMachineName: depth > 0 ? machineName : undefined,
              resolvedInput,
              rawResult: { error: scriptErr.message },
              ...(scriptSpelErrors.length > 0 ? { spelErrors: scriptSpelErrors } : {}),
              contextBefore: beforeCtx,
              contextSnapshot: deepCloneValue(context),
              contextDiff: [],
              durationMs,
            });
            currentId = matchedCatch.target;
            continue;
          }
          return finalizeInstance('FA', 'FA', lastCompStatus, { message: scriptErr.message });
        }

        const scriptMappedOutput = applyOutputMapping(node, scriptResult, context, scriptSpelErrors);
        const scriptInputTemplate = parseNodeInputTemplate(node);
        const scriptOutputTemplate = parseNodeOutputTemplate(node);
        const afterCtx = deepCloneValue(context);
        const diff = computeContextDiff(beforeCtx, afterCtx);
        const nextEdge = outgoing.find((e) => e.type === 'Transition');
        if (nextEdge) visitedEdgeIds.push(nextEdge.id);

        this.deps.stateStore.appendStepJournal({
          executionId: options.executionId,
          instanceId: instance.id,
          machineName,
          businessKey: options.businessKey ?? null,
          correlationId: options.correlationId ?? null,
          stepName: node.name,
          stepType: node.type,
          phase: 'forward',
          status: 'COMMITTED',
          engineStatus: 'SU',
          inputData: resolvedInput,
          outputData: scriptResult,
          durationMs,
        });

        recordStep({
          nodeId: node.id,
          targetNodeId: node.id,
          nodeName: node.name,
          nodeType: node.type,
          phase: 'forward',
          status: 'SU',
          detail: `執行 Groovy 腳本「${node.name}」完成。`,
          detailEn: `Executed Groovy script "${node.name}".`,
          edgeId: nextEdge?.id,
          targetEdgeId: nextEdge?.id,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          resolvedInput,
          rawResult: deepCloneValue(scriptResult),
          ...(scriptInputTemplate !== undefined ? { inputTemplate: scriptInputTemplate } : {}),
          ...(scriptOutputTemplate !== undefined ? { outputTemplate: scriptOutputTemplate } : {}),
          ...(scriptMappedOutput !== undefined ? { mappedOutput: scriptMappedOutput } : {}),
          ...(scriptSpelErrors.length > 0 ? { spelErrors: scriptSpelErrors } : {}),
          contextBefore: beforeCtx,
          contextSnapshot: afterCtx,
          contextDiff: diff,
          durationMs,
        });
        currentId = nextEdge?.target;
        continue;
      }

      // 6. SubStateMachine
      if (node.type === 'SubStateMachine') {
        const subName = (node.stateMachineName ?? '').trim();
        const beforeSub = deepCloneValue(context);
        const subInputSpelErrors: SpelEvaluationError[] = [];
        const subResolvedInput = resolveNodeInput(node, context, subInputSpelErrors);

        if (!subName || !this.deps.getMachineGraph(subName) || depth >= maxDepth || activeChain.has(subName)) {
          const err = new Error(`SubStateMachine '${subName}' unavailable or cyclic.`);
          const matchedCatch = findMatchingCatchEdge(outgoing, err);
          if (matchedCatch) {
            visitedEdgeIds.push(matchedCatch.id);
            currentId = matchedCatch.target;
            continue;
          }
          return finalizeInstance('FA', 'FA', lastCompStatus, { message: err.message });
        }

        const subInputTemplate = parseNodeInputTemplate(node);
        const subOutputTemplate = parseNodeOutputTemplate(node);

        let childInit: Record<string, unknown> = deepCloneValue(context);
        if (
          subResolvedInput.length === 1 &&
          subResolvedInput[0] &&
          typeof subResolvedInput[0] === 'object' &&
          !Array.isArray(subResolvedInput[0])
        ) {
          childInit = deepCloneValue(subResolvedInput[0] as Record<string, unknown>);
        }

        recordStep({
          nodeId: node.id,
          targetNodeId: node.id,
          nodeName: node.name,
          nodeType: node.type,
          phase: 'forward',
          status: 'SU',
          detail: `進入子狀態機「${subName}」。`,
          detailEn: `Entering SubStateMachine "${subName}".`,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          resolvedInput: subResolvedInput.length > 0 ? subResolvedInput : childInit,
          rawResult: {
            action: 'ENTER_SUB_MACHINE',
            subMachineName: subName,
            depth: depth + 1,
            childInitialContext: deepCloneValue(childInit),
          },
          ...(subInputTemplate !== undefined ? { inputTemplate: subInputTemplate } : {}),
          ...(subOutputTemplate !== undefined ? { outputTemplate: subOutputTemplate } : {}),
          ...(subInputSpelErrors.length > 0 ? { spelErrors: subInputSpelErrors } : {}),
          contextBefore: beforeSub,
          contextSnapshot: beforeSub,
          contextDiff: [],
        });

        const nextChain = new Set(activeChain);
        nextChain.add(subName);
        const childCallStack: SimulationCallFrame[] = [
          ...callStack,
          { machineName: subName, viaNodeId: node.id, viaNodeName: node.name },
        ];

        const childRun = await this.executeInternal(
          subName,
          childInit,
          {
            ...options,
            startAtNodeId: undefined,
            parentInstanceId: instance.id,
          },
          depth + 1,
          nextChain,
          childCallStack,
          tracker,
          [...inheritedCompStack, ...compensationStack]
        );

        for (const subStep of childRun.simulationResult.steps) {
          steps.push({
            ...subStep,
            nodeId: node.id,
            subMachineName: subStep.subMachineName ?? subName,
          });
        }

        // Propagate simulated crash upward immediately
        if (childRun.instance.crashedAtNode) {
          return finalizeInstance(
            'UN',
            'UN',
            lastCompStatus,
            childRun.instance.error,
            childRun.instance.crashedAtNode
          );
        }

        const subOutputSpelErrors: SpelEvaluationError[] = [];
        const subMappedOutput = applyOutputMapping(
          node,
          childRun.simulationResult.finalContext,
          context,
          subOutputSpelErrors
        );
        const afterSub = deepCloneValue(context);
        const subDiff = computeContextDiff(beforeSub, afterSub);

        // Register SubStateMachine's CompensateState onto parent LIFO stack when child succeeded or is UN
        const subCompEdge = outgoing.find((e) => e.type === 'Compensation');
        const subCompNode = subCompEdge ? nodeMap.get(subCompEdge.target) : undefined;
        if (
          subCompEdge &&
          subCompNode &&
          (childRun.instance.status === 'SU' || childRun.instance.status === 'UN')
        ) {
          tracker.compEntryCounter += 1;
          compensationStack.push({
            id: `comp_${tracker.compEntryCounter}`,
            machineName,
            sourceNode: node,
            compNode: subCompNode,
            edgeId: subCompEdge.id,
            state: 'registered',
          });
        }

        // Propagate child machine failure (`Fail` state or uncaught error) via Catch edge or parent failure
        if (childRun.instance.status === 'FA') {
          const childErr = new Error(
            childRun.instance.error?.message || `SubStateMachine '${subName}' failed`
          );
          if (childRun.instance.error?.code) {
            childErr.name = childRun.instance.error.code;
          }
          const matchedCatch = findMatchingCatchEdge(outgoing, childErr);
          if (matchedCatch) {
            visitedEdgeIds.push(matchedCatch.id);
            recordStep({
              nodeId: node.id,
              targetNodeId: node.id,
              nodeName: node.name,
              nodeType: node.type,
              phase: 'forward',
              status: 'FA',
              detail: `子狀態機「${subName}」失敗 (${childErr.message}) → Catch 路由至 ${matchedCatch.target}`,
              detailEn: `SubStateMachine "${subName}" failed (${childErr.message}) -> Catch to ${matchedCatch.target}`,
              edgeId: matchedCatch.id,
              targetEdgeId: matchedCatch.id,
              depth,
              subMachineName: depth > 0 ? machineName : undefined,
              resolvedInput: subResolvedInput.length > 0 ? subResolvedInput : childInit,
              rawResult: deepCloneValue(childRun.simulationResult.finalContext),
              ...(subInputTemplate !== undefined ? { inputTemplate: subInputTemplate } : {}),
              ...(subOutputTemplate !== undefined ? { outputTemplate: subOutputTemplate } : {}),
              ...(subMappedOutput !== undefined ? { mappedOutput: subMappedOutput } : {}),
              contextBefore: beforeSub,
              contextSnapshot: afterSub,
              contextDiff: subDiff,
            });
            currentId = matchedCatch.target;
            continue;
          }

          // If no Catch edge matched and no Status matrix overrides it, fail parent machine cleanly
          const statusOverride =
            node.statusMap && node.statusMap.length > 0
              ? evaluateStatusMatrix(node, childRun.simulationResult.finalContext, childErr)
              : null;
          if (!statusOverride || statusOverride.effectiveStatus === 'FA') {
            recordStep({
              nodeId: node.id,
              targetNodeId: node.id,
              nodeName: node.name,
              nodeType: node.type,
              phase: 'forward',
              status: 'FA',
              detail: `子狀態機「${subName}」失敗且未設定 Catch：${childErr.message}`,
              detailEn: `SubStateMachine "${subName}" failed without Catch: ${childErr.message}`,
              depth,
              subMachineName: depth > 0 ? machineName : undefined,
              resolvedInput: subResolvedInput.length > 0 ? subResolvedInput : childInit,
              rawResult: deepCloneValue(childRun.simulationResult.finalContext),
              ...(subInputTemplate !== undefined ? { inputTemplate: subInputTemplate } : {}),
              ...(subOutputTemplate !== undefined ? { outputTemplate: subOutputTemplate } : {}),
              ...(subMappedOutput !== undefined ? { mappedOutput: subMappedOutput } : {}),
              contextBefore: beforeSub,
              contextSnapshot: afterSub,
              contextDiff: subDiff,
            });
            return finalizeInstance('FA', 'FA', lastCompStatus, childRun.instance.error ?? { message: childErr.message });
          }
        }

        const nextEdge = outgoing.find((e) => e.type === 'Transition');
        if (nextEdge) visitedEdgeIds.push(nextEdge.id);

        recordStep({
          nodeId: node.id,
          targetNodeId: node.id,
          nodeName: node.name,
          nodeType: node.type,
          phase: 'forward',
          status: childRun.simulationResult.finalStatus === 'SU' ? 'SU' : childRun.simulationResult.finalStatus,
          detail: `子狀態機「${subName}」返回 (${childRun.simulationResult.finalStatus})。`,
          detailEn: `SubStateMachine "${subName}" returned (${childRun.simulationResult.finalStatus}).`,
          edgeId: nextEdge?.id,
          targetEdgeId: nextEdge?.id,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          resolvedInput: subResolvedInput.length > 0 ? subResolvedInput : childInit,
          rawResult: deepCloneValue(childRun.simulationResult.finalContext),
          ...(subInputTemplate !== undefined ? { inputTemplate: subInputTemplate } : {}),
          ...(subOutputTemplate !== undefined ? { outputTemplate: subOutputTemplate } : {}),
          ...(subMappedOutput !== undefined ? { mappedOutput: subMappedOutput } : {}),
          ...(subOutputSpelErrors.length > 0 ? { spelErrors: subOutputSpelErrors } : {}),
          contextBefore: beforeSub,
          contextSnapshot: afterSub,
          contextDiff: subDiff,
        });

        currentId = nextEdge?.target;
        continue;
      }

      // 7. ServiceTask
      const beforeCtx = deepCloneValue(context);
      const stepSpelErrors: SpelEvaluationError[] = [];
      const resolvedInput = resolveNodeInput(node, context, stepSpelErrors);
      const compEdge = outgoing.find((e) => e.type === 'Compensation');
      const compNode = compEdge ? nodeMap.get(compEdge.target) : undefined;
      const t0 = performance.now();
      let callMeta: ServiceCallMetadata | undefined;
      let rawResult: unknown;
      let svcErr: Error | null = null;

      try {
        rawResult = await this.invokeServiceTask(node, resolvedInput, {
          correlationId: options.correlationId ?? undefined,
          executionId: options.executionId,
          machineName,
          stateName: node.name,
          onCallMeta: (m) => {
            callMeta = m;
          },
        });
      } catch (err) {
        svcErr = err instanceof Error ? err : new Error(String(err));
      }

      const durationMs = Math.max(1, Math.round(performance.now() - t0));
      const statusEval = evaluateStatusMatrix(node, rawResult, svcErr, stepSpelErrors);
      const svcMappedOutput = !svcErr
        ? applyOutputMapping(node, rawResult, context, stepSpelErrors)
        : undefined;
      const svcInputTemplate = parseNodeInputTemplate(node);
      const svcOutputTemplate = parseNodeOutputTemplate(node);

      const afterCtx = deepCloneValue(context);
      const diff = computeContextDiff(beforeCtx, afterCtx);

      // Register compensation task on LIFO stack if ServiceTask succeeded or is UN (per Seata Saga semantics)
      if (compEdge && compNode && (statusEval.effectiveStatus === 'SU' || statusEval.effectiveStatus === 'UN')) {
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

      this.deps.stateStore.appendStepJournal({
        executionId: options.executionId,
        instanceId: instance.id,
        machineName,
        businessKey: options.businessKey ?? null,
        correlationId: options.correlationId ?? null,
        stepName: node.name,
        stepType: node.type,
        phase: 'forward',
        status:
          statusEval.effectiveStatus === 'SU'
            ? 'COMMITTED'
            : statusEval.effectiveStatus === 'UN'
              ? 'UNCONFIRMED'
              : 'FAILED',
        engineStatus: statusEval.effectiveStatus,
        inputData: resolvedInput,
        outputData: rawResult,
        errorMessage: svcErr?.message,
        durationMs,
        trafficLogId: callMeta?.trafficLog?.id,
        externalOpId: callMeta?.externalOpId,
      });

      if (svcErr) {
        const matchedCatch = findMatchingCatchEdge(outgoing, svcErr);
        if (matchedCatch) {
          visitedEdgeIds.push(matchedCatch.id);
          recordStep({
            nodeId: node.id,
            targetNodeId: node.id,
            nodeName: node.name,
            nodeType: node.type,
            phase: 'forward',
            status: 'UN',
            detail: `服務「${node.name}」拋出例外 (${svcErr.message}) → Catch 路由至 ${matchedCatch.target}`,
            detailEn: `Service "${node.name}" threw (${svcErr.message}) -> Catch to ${matchedCatch.target}`,
            edgeId: matchedCatch.id,
            targetEdgeId: matchedCatch.id,
            depth,
            subMachineName: depth > 0 ? machineName : undefined,
            resolvedInput,
            rawResult: { error: svcErr.message },
            ...(svcInputTemplate !== undefined ? { inputTemplate: svcInputTemplate } : {}),
            ...(svcOutputTemplate !== undefined ? { outputTemplate: svcOutputTemplate } : {}),
            ...(node.serviceName ? { serviceName: node.serviceName } : {}),
            ...(node.serviceMethod ? { serviceMethod: node.serviceMethod } : {}),
            matchedStatusRule: statusEval.matchedRule,
            statusRuleEvaluations: statusEval.evaluations,
            ...(stepSpelErrors.length > 0 ? { spelErrors: stepSpelErrors } : {}),
            contextBefore: beforeCtx,
            contextSnapshot: afterCtx,
            contextDiff: diff,
            trafficLogId: callMeta?.trafficLog?.id,
            externalOpId: callMeta?.externalOpId,
            matchedMockRuleIndex: callMeta?.matchedMockRuleIndex,
            httpStatus: callMeta?.httpStatus,
            durationMs,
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
          detail: `服務「${node.name}」未捕獲例外：${svcErr.message}`,
          detailEn: `Uncaught error in "${node.name}": ${svcErr.message}`,
          depth,
          subMachineName: depth > 0 ? machineName : undefined,
          resolvedInput,
          rawResult: { error: svcErr.message },
          ...(svcInputTemplate !== undefined ? { inputTemplate: svcInputTemplate } : {}),
          ...(svcOutputTemplate !== undefined ? { outputTemplate: svcOutputTemplate } : {}),
          ...(node.serviceName ? { serviceName: node.serviceName } : {}),
          ...(node.serviceMethod ? { serviceMethod: node.serviceMethod } : {}),
          matchedStatusRule: statusEval.matchedRule,
          statusRuleEvaluations: statusEval.evaluations,
          ...(stepSpelErrors.length > 0 ? { spelErrors: stepSpelErrors } : {}),
          contextBefore: beforeCtx,
          contextSnapshot: afterCtx,
          contextDiff: diff,
          durationMs,
        });
        return finalizeInstance('FA', 'FA', lastCompStatus, { message: svcErr.message });
      }

      const nextEdge = outgoing.find((e) => e.type === 'Transition');
      if (nextEdge) visitedEdgeIds.push(nextEdge.id);

      const httpBadge = callMeta?.externalOpId
        ? ` → ${callMeta.externalOpId} [HTTP ${callMeta.httpStatus}${
            callMeta.matchedMockRuleIndex !== null && callMeta.matchedMockRuleIndex !== undefined
              ? ` · Rule #${callMeta.matchedMockRuleIndex + 1}`
              : ''
          }]`
        : '';

      recordStep({
        nodeId: node.id,
        targetNodeId: node.id,
        nodeName: node.name,
        nodeType: node.type,
        phase: 'forward',
        status: statusEval.effectiveStatus,
        detail: `呼叫 ${node.serviceName}.${node.serviceMethod}()${httpBadge} (${statusEval.effectiveStatus})`,
        detailEn: `Invoked ${node.serviceName}.${node.serviceMethod}()${httpBadge} (${statusEval.effectiveStatus})`,
        edgeId: nextEdge?.id,
        targetEdgeId: nextEdge?.id,
        depth,
        subMachineName: depth > 0 ? machineName : undefined,
        resolvedInput,
        rawResult: deepCloneValue(rawResult),
        ...(svcInputTemplate !== undefined ? { inputTemplate: svcInputTemplate } : {}),
        ...(svcOutputTemplate !== undefined ? { outputTemplate: svcOutputTemplate } : {}),
        ...(svcMappedOutput !== undefined ? { mappedOutput: svcMappedOutput } : {}),
        ...(node.serviceName ? { serviceName: node.serviceName } : {}),
        ...(node.serviceMethod ? { serviceMethod: node.serviceMethod } : {}),
        matchedStatusRule: statusEval.matchedRule,
        statusRuleEvaluations: statusEval.evaluations,
        ...(stepSpelErrors.length > 0 ? { spelErrors: stepSpelErrors } : {}),
        contextBefore: beforeCtx,
        contextSnapshot: afterCtx,
        contextDiff: diff,
        trafficLogId: callMeta?.trafficLog?.id,
        externalOpId: callMeta?.externalOpId,
        matchedMockRuleIndex: callMeta?.matchedMockRuleIndex,
        httpStatus: callMeta?.httpStatus,
        durationMs,
      });

      currentId = nextEdge?.target;
    }

    return finalizeInstance('SU', 'SU', lastCompStatus);
  }
}
