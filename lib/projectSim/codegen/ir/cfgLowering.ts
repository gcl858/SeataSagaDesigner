import type { SagaEdge, SagaGraph, SagaNode } from '../../../saga/types';
import { parseGroovyScriptToIR } from './groovySubsetParser';
import { toCamelCase, toPascalCase, toSafeJavaIdentifier } from './schemaAnalyzer';
import { parseSpelToExprIR, seataValueToExprIR } from './spelToIr';
import type {
  CatchHandlerIR,
  CompensationActionIR,
  FlowHelperMethodIR,
  InputArgIR,
  OrchestrationFlowIR,
  OutputBindingIR,
  RetryPolicyIR,
  ServiceCallKind,
  StatusRuleIR,
  StructuredStmtIR,
} from './types';

function safeJsonParse(raw?: string): unknown {
  if (!raw || !raw.trim()) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function classifyServiceKind(serviceName: string): ServiceCallKind {
  const s = (serviceName || '').trim();
  if (s === 'myOpenApiService' || s === 'openApiService' || s === 'externalApiService') {
    return 'external-api';
  }
  if (s === 'sagaInject') {
    return 'context-inject';
  }
  if (s === 'workflowBusinessLockService') {
    return 'platform-lock';
  }
  if (s === 'auditLogService') {
    return 'platform-audit';
  }
  if (s === 'opsAlertService') {
    return 'platform-alert';
  }
  if (s === 'openApiSchemaValidator') {
    return 'platform-bean';
  }
  return 'custom-bean';
}

function parseInputArgs(node: SagaNode): InputArgIR[] {
  const parsed = safeJsonParse(node.inputJson);
  if (!Array.isArray(parsed)) return [];
  const paramTypes = Array.isArray(node.parameterTypes) ? node.parameterTypes : [];
  return parsed.map((raw, idx) => ({
    raw,
    expr: seataValueToExprIR(raw),
    paramType: paramTypes[idx],
  }));
}

function parseOutputBindings(node: SagaNode): OutputBindingIR[] {
  const parsed = safeJsonParse(node.outputJson);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  return Object.entries(parsed as Record<string, unknown>).map(([contextKey, rawValue]) => ({
    contextKey,
    expr: seataValueToExprIR(rawValue),
    rawValue,
  }));
}

function parseStatusRules(node: SagaNode): StatusRuleIR[] {
  if (!Array.isArray(node.statusMap)) return [];
  return node.statusMap.map((entry) => {
    const raw = String(entry.key ?? '').trim();
    if (raw.startsWith('$Exception{')) {
      const exceptionPattern = raw.replace(/^\$Exception\{/, '').replace(/\}$/, '').trim();
      return {
        expressionRaw: raw,
        isExceptionRule: true,
        exceptionPattern,
        targetStatus: entry.value,
      };
    }
    return {
      expressionRaw: raw,
      isExceptionRule: false,
      condition: parseSpelToExprIR(raw),
      targetStatus: entry.value,
    };
  });
}

function parseRetryPolicies(node: SagaNode): RetryPolicyIR[] {
  if (!Array.isArray(node.retry)) return [];
  return node.retry.map((r) => ({
    exceptions: Array.isArray(r.Exceptions) ? r.Exceptions.map(String) : ['java.lang.Exception'],
    intervalSeconds: Number(r.IntervalSeconds ?? 1),
    maxAttempts: Number(r.MaxAttempts ?? 3),
    backoffRate: Number(r.BackoffRate ?? 1.5),
  }));
}

function extractExternalOpId(node: SagaNode, inputArgs: InputArgIR[]): string | undefined {
  if (classifyServiceKind(node.serviceName ?? '') !== 'external-api') return undefined;
  const first = inputArgs[0]?.raw;
  const second = inputArgs[1]?.raw;

  const parseOpRef = (raw: unknown): string | undefined => {
    if (typeof raw !== 'string') return undefined;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('$.')) return undefined;
    const hashIdx = trimmed.indexOf('#');
    return hashIdx >= 0 ? trimmed.slice(hashIdx + 1).trim() : trimmed;
  };

  if (typeof first === 'string' && first.trim() === 'callApiViaOpenAPI') {
    return parseOpRef(second);
  }
  return parseOpRef(first);
}

export function lowerSagaGraphToFlowIR(params: {
  id: string;
  role: 'parent' | 'child' | string;
  sourceFile: string;
  graph: SagaGraph;
  flowClassNameById: Map<string, string>;
}): OrchestrationFlowIR {
  const { id, role, sourceFile, graph, flowClassNameById } = params;
  const loweringNotes: string[] = [];

  const nodesById = new Map<string, SagaNode>();
  for (const n of graph.nodes) {
    nodesById.set(n.id, n);
  }

  const outEdgesBySource = new Map<string, SagaEdge[]>();
  const controlInDegree = new Map<string, number>();

  for (const e of graph.edges) {
    const list = outEdgesBySource.get(e.source) ?? [];
    list.push(e);
    outEdgesBySource.set(e.source, list);
    if (e.type !== 'Compensation') {
      controlInDegree.set(e.target, (controlInDegree.get(e.target) ?? 0) + 1);
    }
  }

  // Locate start state
  const startPseudo = graph.nodes.find((n) => n.type === 'StartState');
  const startEdge = startPseudo
    ? (outEdgesBySource.get(startPseudo.id) ?? []).find((e) => e.type === 'Transition')
    : undefined;
  const firstNonStart = graph.nodes.find((n) => n.type !== 'StartState' && !n.isForCompensation);
  const startNodeId = startEdge?.target ?? firstNonStart?.id ?? '';

  // Map compensation edges: forwardNodeId -> compensationNode
  const compensationByForwardNode = new Map<string, CompensationActionIR>();
  const allCompensations: CompensationActionIR[] = [];

  for (const e of graph.edges) {
    if (e.type !== 'Compensation') continue;
    const compNode = nodesById.get(e.target);
    if (!compNode) continue;
    const inputArgs = parseInputArgs(compNode);
    const serviceKindRaw = classifyServiceKind(compNode.serviceName ?? '');
    const serviceKind: CompensationActionIR['serviceKind'] =
      serviceKindRaw === 'external-api'
        ? 'external-api'
        : serviceKindRaw === 'custom-bean'
          ? 'custom-bean'
          : 'platform-bean';
    const action: CompensationActionIR = {
      compNodeId: compNode.id,
      compNodeName: compNode.name || compNode.id,
      forwardNodeId: e.source,
      serviceKind,
      serviceName: compNode.serviceName || 'unknownService',
      serviceMethod: compNode.serviceMethod || 'execute',
      externalOpId: extractExternalOpId(compNode, inputArgs),
      inputArgs,
      outputBindings: parseOutputBindings(compNode),
      statusRules: parseStatusRules(compNode),
      retryPolicies: parseRetryPolicies(compNode),
    };
    compensationByForwardNode.set(e.source, action);
    allCompensations.push(action);
  }

  // Identify Fan-In convergence nodes to extract into private helper methods (prevents code blowup)
  const helperNameByNodeId = new Map<string, string>();
  for (const node of graph.nodes) {
    if (node.type === 'StartState' || node.isForCompensation) continue;
    if (node.id === startNodeId) continue;
    if (node.type === 'Succeed' || node.type === 'Fail') continue;
    const inDeg = controlInDegree.get(node.id) ?? 0;
    if (inDeg >= 2) {
      const candidate = `execute${toPascalCase(toSafeJavaIdentifier(node.id, 'Step'))}`;
      helperNameByNodeId.set(node.id, candidate);
    }
  }

  let hasBackEdgeCycles = false;

  const lowerFrom = (
    nodeId: string,
    activeStack: Set<string>,
    allowInlineHelperRoot: boolean
  ): StructuredStmtIR[] => {
    const stmts: StructuredStmtIR[] = [];
    let currentId: string | undefined = nodeId;
    const localVisited = new Set<string>();

    while (currentId) {
      const node = nodesById.get(currentId);
      if (!node) break;

      // Delegate shared convergence points into clean private helper methods
      if (helperNameByNodeId.has(currentId) && !(allowInlineHelperRoot && currentId === nodeId)) {
        stmts.push({
          kind: 'helper-call',
          helperName: helperNameByNodeId.get(currentId)!,
          targetNodeId: currentId,
        });
        break;
      }

      // Detect back-edge cycle (looping graph) -> emit guarded bounded loop instead of infinite recursion
      if (activeStack.has(currentId) || localVisited.has(currentId)) {
        hasBackEdgeCycles = true;
        loweringNotes.push(
          `Detected control-flow cycle returning to '${currentId}'; lowered as bounded loop guard.`
        );
        stmts.push({
          kind: 'bounded-loop',
          nodeId: currentId,
          maxIterations: 16,
          body: [],
        });
        break;
      }

      localVisited.add(currentId);
      const nextStack = new Set(activeStack);
      nextStack.add(currentId);

      const outEdges: SagaEdge[] = outEdgesBySource.get(currentId) ?? [];
      const transitionEdge = outEdges.find((e) => e.type === 'Transition');
      const catchEdges = outEdges.filter((e) => e.type === 'Catch');

      const buildCatchHandlers = (): CatchHandlerIR[] =>
        catchEdges.map((ce) => ({
          exceptions:
            Array.isArray(ce.exceptions) && ce.exceptions.length > 0
              ? ce.exceptions.map(String)
              : ['java.lang.Exception'],
          body: lowerFrom(ce.target, nextStack, false),
        }));

      switch (node.type) {
        case 'StartState': {
          currentId = transitionEdge?.target;
          break;
        }

        case 'Succeed': {
          stmts.push({
            kind: 'succeed',
            nodeId: node.id,
            nodeName: node.name || node.id,
            comment: node.comment,
          });
          currentId = undefined;
          break;
        }

        case 'Fail': {
          stmts.push({
            kind: 'fail',
            nodeId: node.id,
            nodeName: node.name || node.id,
            comment: node.comment,
            errorCode: node.errorCode || 'FLOW_FAILED',
            message: node.message || 'Workflow failed',
          });
          currentId = undefined;
          break;
        }

        case 'CompensationTrigger': {
          stmts.push({
            kind: 'compensate-all',
            nodeId: node.id,
            nodeName: node.name || node.id,
            comment: node.comment,
          });
          currentId = transitionEdge?.target;
          break;
        }

        case 'Choice': {
          const choiceEdges = outEdges.filter((e) => e.type === 'Choice' && !e.isDefault);
          const defaultEdge = outEdges.find((e) => e.type === 'Default' || e.isDefault);
          stmts.push({
            kind: 'branch',
            nodeId: node.id,
            nodeName: node.name || node.id,
            comment: node.comment,
            cases: choiceEdges.map((ce) => ({
              conditionRaw: ce.expression || 'false',
              condition: parseSpelToExprIR(ce.expression || 'false'),
              body: lowerFrom(ce.target, nextStack, false),
            })),
            defaultBody: defaultEdge ? lowerFrom(defaultEdge.target, nextStack, false) : [],
          });
          currentId = undefined;
          break;
        }

        case 'ScriptTask': {
          const script = parseGroovyScriptToIR(
            node.scriptContent || '',
            node.scriptType || 'groovy'
          );
          if (script.warnings.length > 0) {
            loweringNotes.push(...script.warnings.map((w) => `[${node.id}] ${w}`));
          }
          stmts.push({
            kind: 'script',
            nodeId: node.id,
            nodeName: node.name || node.id,
            comment: node.comment,
            script,
            outputBindings: parseOutputBindings(node),
          });
          currentId = transitionEdge?.target;
          break;
        }

        case 'SubStateMachine': {
          const targetFlowId = node.stateMachineName || node.id;
          const targetClassName =
            flowClassNameById.get(targetFlowId) ?? `${toPascalCase(targetFlowId)}Flow`;
          stmts.push({
            kind: 'sub-flow-call',
            nodeId: node.id,
            nodeName: node.name || node.id,
            comment: node.comment,
            targetFlowId,
            targetClassName,
            inputArgs: parseInputArgs(node),
            outputBindings: parseOutputBindings(node),
            catchHandlers: buildCatchHandlers(),
          });
          currentId = transitionEdge?.target;
          break;
        }

        case 'ServiceTask': {
          const serviceName = node.serviceName || 'unknownService';
          const serviceMethod = node.serviceMethod || 'execute';
          const serviceKind = classifyServiceKind(serviceName);
          const inputArgs = parseInputArgs(node);
          const outputBindings = parseOutputBindings(node);

          // Special pure-Java simplification: `sagaInject` becomes direct context assignments!
          if (serviceKind === 'context-inject' && catchEdges.length === 0) {
            const assignments: Array<{ key: string; expr: ReturnType<typeof parseSpelToExprIR> }> =
              [];
            if (outputBindings.length > 0) {
              // Map each output binding: if output references `#root`, use first input arg
              for (const binding of outputBindings) {
                if (binding.expr.kind === 'context-root' && inputArgs.length > 0) {
                  assignments.push({ key: binding.contextKey, expr: inputArgs[0].expr });
                } else {
                  assignments.push({ key: binding.contextKey, expr: binding.expr });
                }
              }
            } else if (inputArgs.length > 0 && inputArgs[0].expr.kind === 'map') {
              for (const entry of inputArgs[0].expr.entries) {
                assignments.push({ key: entry.key, expr: entry.value });
              }
            }
            stmts.push({
              kind: 'context-inject',
              nodeId: node.id,
              nodeName: node.name || node.id,
              comment: node.comment,
              assignments,
            });
            currentId = transitionEdge?.target;
            break;
          }

          stmts.push({
            kind: 'service-call',
            nodeId: node.id,
            nodeName: node.name || node.id,
            comment: node.comment,
            serviceKind,
            serviceName,
            serviceMethod,
            externalOpId: extractExternalOpId(node, inputArgs),
            inputArgs,
            outputBindings,
            statusRules: parseStatusRules(node),
            retryPolicies: parseRetryPolicies(node),
            compensation: compensationByForwardNode.get(node.id),
            catchHandlers: buildCatchHandlers(),
            isForUpdate: node.isForUpdate,
            loop: node.loop?.Collection
              ? {
                  collectionExpr: parseSpelToExprIR(node.loop.Collection),
                  elementVar: node.loop.ElementVariableName || 'item',
                  indexVar: node.loop.ElementIndexName,
                  parallel: node.loop.Parallel,
                }
              : undefined,
          });
          currentId = transitionEdge?.target;
          break;
        }
      }
    }

    return stmts;
  };

  const body = startNodeId ? lowerFrom(startNodeId, new Set<string>(), true) : [];

  const helpers: FlowHelperMethodIR[] = [];
  for (const [entryNodeId, helperName] of helperNameByNodeId.entries()) {
    helpers.push({
      helperName,
      entryNodeId,
      body: lowerFrom(entryNodeId, new Set<string>(), true),
    });
  }

  const className =
    flowClassNameById.get(id) ??
    `${toPascalCase(id)}${role === 'parent' ? 'Orchestrator' : 'Flow'}`;

  return {
    id,
    role,
    className,
    sourceFile,
    comment: graph.meta.comment,
    version: graph.meta.version || '1.0.0',
    startNodeId,
    hasCompensation: allCompensations.length > 0,
    hasBackEdgeCycles,
    body,
    helpers,
    compensations: allCompensations,
    loweringNotes,
  };
}

export function deriveBeanFieldName(name: string): string {
  return toSafeJavaIdentifier(toCamelCase(name), 'service');
}
