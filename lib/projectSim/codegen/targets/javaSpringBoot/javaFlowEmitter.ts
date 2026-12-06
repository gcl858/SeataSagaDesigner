import { deriveBeanFieldName } from '../../ir/cfgLowering';
import { toCamelCase, toPascalCase, toSafeJavaIdentifier } from '../../ir/schemaAnalyzer';
import type {
  CodegenOptions,
  CompensationActionIR,
  FeatureBlueprintIR,
  FlowNodeCodeLocation,
  GeneratedFile,
  InputArgIR,
  OrchestrationFlowIR,
  OutputBindingIR,
  StatusRuleIR,
  StructuredStmtIR,
} from '../../ir/types';
import { emitJavaCondition, emitJavaExpr, escapeJavaString } from './javaExprEmitter';
import { emitJavaScriptHelperMethod } from './javaScriptEmitter';

interface ExternalOpLookup {
  clientClassName: string;
  clientFieldName: string;
  methodName: string;
}

function buildExternalOpLookup(blueprint: FeatureBlueprintIR): Map<string, ExternalOpLookup> {
  const map = new Map<string, ExternalOpLookup>();
  for (const hg of blueprint.externalHostGroups) {
    const clientFieldName = deriveBeanFieldName(hg.clientClassName);
    for (const op of hg.operations) {
      map.set(op.opId, {
        clientClassName: hg.clientClassName,
        clientFieldName,
        methodName: toSafeJavaIdentifier(toCamelCase(op.opId), 'callOperation'),
      });
    }
  }
  return map;
}

interface CollectedDeps {
  subFlowClasses: Set<string>;
  externalClients: Set<string>;
  customBeanNames: Set<string>;
  usesLockService: boolean;
  usesOpsAlertService: boolean;
  usesGenericExternalClient: boolean;
  usesRetryExecutor: boolean;
  scriptHelpers: Array<{ methodName: string; stmt: Extract<StructuredStmtIR, { kind: 'script' }> }>;
}

function collectFlowDependencies(
  flow: OrchestrationFlowIR,
  extLookup: Map<string, ExternalOpLookup>
): CollectedDeps {
  const deps: CollectedDeps = {
    subFlowClasses: new Set(),
    externalClients: new Set(),
    customBeanNames: new Set(),
    usesLockService: false,
    usesOpsAlertService: false,
    usesGenericExternalClient: false,
    usesRetryExecutor: false,
    scriptHelpers: [],
  };

  const inspectComp = (comp?: CompensationActionIR) => {
    if (!comp) return;
    if (comp.retryPolicies.length > 0) deps.usesRetryExecutor = true;
    if (comp.serviceKind === 'external-api') {
      const lookup = comp.externalOpId ? extLookup.get(comp.externalOpId) : undefined;
      if (lookup) deps.externalClients.add(lookup.clientClassName);
      else deps.usesGenericExternalClient = true;
    } else if (comp.serviceName === 'workflowBusinessLockService') {
      deps.usesLockService = true;
    } else if (comp.serviceName === 'opsAlertService') {
      deps.usesOpsAlertService = true;
    } else if (comp.serviceKind === 'custom-bean') {
      deps.customBeanNames.add(comp.serviceName);
    }
  };

  const visit = (stmts: StructuredStmtIR[]) => {
    for (const s of stmts) {
      switch (s.kind) {
        case 'service-call': {
          if (s.retryPolicies.length > 0) deps.usesRetryExecutor = true;
          if (s.serviceKind === 'external-api') {
            const lookup = s.externalOpId ? extLookup.get(s.externalOpId) : undefined;
            if (lookup) deps.externalClients.add(lookup.clientClassName);
            else deps.usesGenericExternalClient = true;
          } else if (s.serviceKind === 'platform-lock') {
            deps.usesLockService = true;
          } else if (s.serviceKind === 'platform-alert') {
            deps.usesOpsAlertService = true;
          } else if (s.serviceKind === 'custom-bean') {
            deps.customBeanNames.add(s.serviceName);
          }
          inspectComp(s.compensation);
          for (const ch of s.catchHandlers) visit(ch.body);
          break;
        }
        case 'sub-flow-call': {
          deps.subFlowClasses.add(s.targetClassName);
          for (const ch of s.catchHandlers) visit(ch.body);
          break;
        }
        case 'script': {
          const methodName = `script${toPascalCase(toSafeJavaIdentifier(s.nodeId, 'Script'))}`;
          deps.scriptHelpers.push({ methodName, stmt: s });
          break;
        }
        case 'branch': {
          for (const c of s.cases) visit(c.body);
          visit(s.defaultBody);
          break;
        }
        case 'bounded-loop': {
          visit(s.body);
          break;
        }
      }
    }
  };

  visit(flow.body);
  for (const h of flow.helpers) visit(h.body);
  return deps;
}

function emitMapArg(arg: InputArgIR | undefined, rootVar = 'ctx.asMap()'): string {
  if (!arg) return 'Map.of()';
  const code = emitJavaExpr(arg.expr, { rootVar });
  if (arg.expr.kind === 'map' || arg.expr.kind === 'context-root') {
    return code;
  }
  return `(${code} instanceof Map<?, ?> _m ? (Map<String, Object>) _m : Map.of())`;
}

function emitStringArg(arg: InputArgIR | undefined, rootVar = 'ctx.asMap()'): string {
  if (!arg) return '""';
  const code = emitJavaExpr(arg.expr, { rootVar });
  if (arg.expr.kind === 'literal' && arg.expr.valueType === 'string') return code;
  return `ExprOps.str(${code})`;
}

function emitServiceInvocation(
  serviceKind: string,
  serviceName: string,
  serviceMethod: string,
  externalOpId: string | undefined,
  inputArgs: InputArgIR[],
  extLookup: Map<string, ExternalOpLookup>,
  customBeanClassByBeanName: Map<string, string>
): { callExpr: string; returnsNormalizedHost: boolean } {
  if (serviceKind === 'external-api') {
    const isThreeArgCall =
      typeof inputArgs[0]?.raw === 'string' && inputArgs[0].raw.trim() === 'callApiViaOpenAPI';
    const payloadArg = isThreeArgCall
      ? inputArgs.length >= 3
        ? emitMapArg(inputArgs[2])
        : 'ctx.asMap()'
      : inputArgs.length >= 2
        ? emitMapArg(inputArgs[1])
        : 'ctx.asMap()';
    const lookup = externalOpId ? extLookup.get(externalOpId) : undefined;
    if (lookup) {
      return {
        callExpr: `${lookup.clientFieldName}.${lookup.methodName}(${payloadArg})`,
        returnsNormalizedHost: true,
      };
    }
    const opExpr = externalOpId
      ? `"${escapeJavaString(externalOpId)}"`
      : emitStringArg(isThreeArgCall ? inputArgs[1] : inputArgs[0]);
    return {
      callExpr: `externalApiClient.invokeOperation(${opExpr}, ${payloadArg})`,
      returnsNormalizedHost: true,
    };
  }

  if (serviceKind === 'platform-lock' || serviceName === 'workflowBusinessLockService') {
    const a0 = emitStringArg(inputArgs[0]);
    const a1 = emitStringArg(inputArgs[1]);
    const a2 = emitStringArg(inputArgs[2]);
    const a3 = emitStringArg(inputArgs[3]);
    if (serviceMethod === 'acquireLock') {
      return {
        callExpr: `workflowBusinessLockService.acquireLock(${a0}, ${a1}, ${a2}, ${a3})`,
        returnsNormalizedHost: false,
      };
    }
    if (serviceMethod === 'commitLock') {
      return {
        callExpr: `workflowBusinessLockService.commitLock(${a0}, ${a1}, ${a2}, ${a3})`,
        returnsNormalizedHost: false,
      };
    }
    if (serviceMethod === 'releaseLock') {
      return {
        callExpr: `workflowBusinessLockService.releaseLock(${a0}, ${a1}, ${a2}, ${a3})`,
        returnsNormalizedHost: false,
      };
    }
    return {
      callExpr: `workflowBusinessLockService.isBusinessLocked(${a0}, ${a1}, ${a2})`,
      returnsNormalizedHost: false,
    };
  }

  if (serviceKind === 'platform-audit' || serviceName === 'auditLogService') {
    const a0 = emitStringArg(inputArgs[0]);
    const a1 = emitStringArg(inputArgs[1]);
    return {
      callExpr: `auditLogService.queryByBusinessKey(${a0}, ${a1})`,
      returnsNormalizedHost: false,
    };
  }

  if (serviceKind === 'platform-alert' || serviceName === 'opsAlertService') {
    const a0 = emitStringArg(inputArgs[0]);
    const a1 = emitStringArg(inputArgs[1]);
    const a2 = emitStringArg(inputArgs[2]);
    const a3 = emitStringArg(inputArgs[3]);
    const a4 = emitStringArg(inputArgs[4]);
    const a5 = inputArgs[5] ? emitJavaExpr(inputArgs[5].expr, { rootVar: 'ctx.asMap()' }) : 'null';
    return {
      callExpr: `opsAlertService.sendAlert(${a0}, ${a1}, ${a2}, ${a3}, ${a4}, ${a5})`,
      returnsNormalizedHost: false,
    };
  }

  // Custom bean invocation
  const fieldName = deriveBeanFieldName(customBeanClassByBeanName.get(serviceName) || serviceName);
  const methodName = toSafeJavaIdentifier(serviceMethod, 'execute');
  const renderedArgs = inputArgs.map((arg) => {
    if (arg.paramType?.includes('Map') || arg.expr.kind === 'context-root' || arg.expr.kind === 'map') {
      return emitMapArg(arg);
    }
    if (arg.paramType?.includes('String')) {
      return emitStringArg(arg);
    }
    return emitJavaExpr(arg.expr, { rootVar: 'ctx.asMap()' });
  });

  return {
    callExpr: `${fieldName}.${methodName}(${renderedArgs.join(', ')})`,
    returnsNormalizedHost: false,
  };
}

function emitOutputBindingLines(
  bindings: OutputBindingIR[],
  resultVar: string,
  indent: string
): string[] {
  const lines: string[] = [];
  for (const b of bindings) {
    const valExpr = emitJavaExpr(b.expr, { rootVar: resultVar });
    lines.push(`${indent}ctx.put("${escapeJavaString(b.contextKey)}", ${valExpr});`);
  }
  return lines;
}

function emitStatusEvaluationLines(
  statusRules: StatusRuleIR[],
  resultVar: string,
  outcomeVar: string,
  indent: string
): string[] {
  const nonExceptionRules = statusRules.filter((r) => !r.isExceptionRule && r.condition);
  if (nonExceptionRules.length === 0) {
    return [`${indent}StepOutcome ${outcomeVar} = StepOutcome.SU;`];
  }
  const lines: string[] = [`${indent}StepOutcome ${outcomeVar} = StepOutcome.SU;`];
  nonExceptionRules.forEach((rule, idx) => {
    const cond = emitJavaCondition(rule.condition!, { rootVar: resultVar });
    const kw = idx === 0 ? 'if' : 'else if';
    lines.push(`${indent}${kw} (${cond}) {`);
    lines.push(`${indent}    ${outcomeVar} = StepOutcome.${rule.targetStatus};`);
    lines.push(`${indent}}`);
  });
  return lines;
}

export function emitFeatureFlowFiles(
  blueprint: FeatureBlueprintIR,
  options: CodegenOptions
): GeneratedFile[] {
  return emitFeatureFlowFilesWithLocations(blueprint, options).files;
}

export function emitFeatureFlowFilesWithLocations(
  blueprint: FeatureBlueprintIR,
  options: CodegenOptions
): { files: GeneratedFile[]; nodeLocations: FlowNodeCodeLocation[] } {
  const bp = options.basePackage;
  const featurePkg = `${bp}.features.${blueprint.packageSegment}`;
  const javaBase = `features/${blueprint.moduleArtifactId}/src/main/java/${featurePkg.replace(/\./g, '/')}/flow`;
  const files: GeneratedFile[] = [];
  const nodeLocations: FlowNodeCodeLocation[] = [];

  const extLookup = buildExternalOpLookup(blueprint);
  const customBeanClassByBeanName = new Map<string, string>();
  for (const cs of blueprint.customServices) {
    customBeanClassByBeanName.set(cs.beanName, cs.className);
  }

  // Emit Generation Gap hooks interface (user-scaffold, preserved across re-exports)
  const hooksClassName = `${blueprint.pascalName}FlowHooks`;
  files.push({
    path: `${javaBase}/${hooksClassName}.java`,
    content: `package ${featurePkg}.flow;

import ${bp}.spi.ExecutionContext;
import org.springframework.stereotype.Component;

/**
 * Extension hook for "${blueprint.featureId}" orchestration flows (Generation Gap pattern).
 * Safe for manual customization — preserved automatically when re-exporting this feature.
 */
@Component
public class ${hooksClassName} {

    public void beforeFlow(String flowId, ExecutionContext ctx) {
        // Override to add custom metrics, enrichment, or domain guards before flow execution
    }

    public void afterFlow(String flowId, ExecutionContext ctx) {
        // Override to add post-processing or domain event publishing after flow execution
    }
}
`,
    category: 'feature-module',
    ownership: 'user-scaffold',
    language: 'java',
    featureId: blueprint.featureId,
    description: `User-customizable Generation Gap hooks for ${blueprint.featureId}`,
  });

  for (const flow of blueprint.flows) {
    const isRoot = flow.id === blueprint.rootFlowId || flow.role === 'parent';
    const emitted = emitSingleFlowClass({
      flow,
      isRoot,
      bp,
      featurePkg,
      javaBase,
      hooksClassName,
      featureId: blueprint.featureId,
      includeStructuredLogging: options.includeStructuredLogging ?? true,
      extLookup,
      customBeanClassByBeanName,
    });
    files.push(emitted.file);
    nodeLocations.push(...emitted.nodeLocations);
  }

  return { files, nodeLocations };
}

interface PendingNodeSpan {
  nodeId: string;
  nodeKind: StructuredStmtIR['kind'];
  label: string;
  relativeStart: number;
  relativeEnd: number;
}

function emitSingleFlowClass(params: {
  flow: OrchestrationFlowIR;
  isRoot: boolean;
  bp: string;
  featurePkg: string;
  javaBase: string;
  hooksClassName: string;
  featureId: string;
  includeStructuredLogging: boolean;
  extLookup: Map<string, ExternalOpLookup>;
  customBeanClassByBeanName: Map<string, string>;
}): { file: GeneratedFile; nodeLocations: FlowNodeCodeLocation[] } {
  const {
    flow,
    isRoot,
    bp,
    featurePkg,
    javaBase,
    hooksClassName,
    featureId,
    includeStructuredLogging,
    extLookup,
    customBeanClassByBeanName,
  } = params;

  const deps = collectFlowDependencies(flow, extLookup);
  const imports = new Set<string>([
    `${bp}.core.runtime.DefaultCompensationScope`,
    `${bp}.core.runtime.ExprOps`,
    `${bp}.spi.AuditLogService`,
    `${bp}.spi.CompensationScope`,
    `${bp}.spi.ExecutionContext`,
    `${bp}.spi.StepOutcome`,
    'org.slf4j.Logger',
    'org.slf4j.LoggerFactory',
    'org.springframework.stereotype.Service',
    'java.util.LinkedHashMap',
    'java.util.List',
    'java.util.Map',
  ]);

  if (includeStructuredLogging) imports.add('org.slf4j.MDC');
  if (isRoot) imports.add(`${bp}.spi.FeatureOrchestrator`);
  if (deps.usesLockService) imports.add(`${bp}.spi.WorkflowBusinessLockService`);
  if (deps.usesOpsAlertService) imports.add(`${bp}.spi.OpsAlertService`);
  if (deps.usesGenericExternalClient) imports.add(`${bp}.spi.ExternalApiClient`);
  if (deps.externalClients.size > 0 || deps.usesGenericExternalClient) {
    imports.add(`${bp}.spi.NormalizedHostResponse`);
  }
  if (deps.usesRetryExecutor) imports.add(`${bp}.core.runtime.RetryExecutor`);
  for (const clientCls of deps.externalClients) {
    imports.add(`${featurePkg}.client.${clientCls}`);
  }
  for (const beanName of deps.customBeanNames) {
    const cls = customBeanClassByBeanName.get(beanName);
    if (cls) imports.add(`${featurePkg}.service.${cls}`);
  }

  // Constructor dependency list
  const ctorFields: Array<{ type: string; name: string }> = [
    { type: 'AuditLogService', name: 'auditLogService' },
    { type: hooksClassName, name: 'flowHooks' },
  ];
  if (deps.usesLockService) {
    ctorFields.push({ type: 'WorkflowBusinessLockService', name: 'workflowBusinessLockService' });
  }
  if (deps.usesOpsAlertService) {
    ctorFields.push({ type: 'OpsAlertService', name: 'opsAlertService' });
  }
  if (deps.usesGenericExternalClient) {
    ctorFields.push({ type: 'ExternalApiClient', name: 'externalApiClient' });
  }
  for (const clientCls of Array.from(deps.externalClients).sort()) {
    ctorFields.push({ type: clientCls, name: deriveBeanFieldName(clientCls) });
  }
  for (const subCls of Array.from(deps.subFlowClasses).sort()) {
    ctorFields.push({ type: subCls, name: deriveBeanFieldName(subCls) });
  }
  for (const beanName of Array.from(deps.customBeanNames).sort()) {
    const cls = customBeanClassByBeanName.get(beanName) || toPascalCase(beanName);
    ctorFields.push({ type: cls, name: deriveBeanFieldName(cls) });
  }

  let stepCounter = 0;

  const describeStmtLabel = (s: StructuredStmtIR): string => {
    switch (s.kind) {
      case 'service-call':
        return s.comment || `${s.serviceName}.${s.serviceMethod}`;
      case 'branch':
        return s.comment || `Choice (${s.cases.length} branch${s.cases.length === 1 ? '' : 'es'})`;
      case 'script':
        return s.comment || 'ScriptTask (Pure Java)';
      case 'sub-flow-call':
        return s.comment || `SubFlow → ${s.targetFlowId}`;
      case 'compensate-all':
        return s.comment || 'LIFO Compensation Trigger';
      case 'context-inject':
        return s.comment || `Context Inject (${s.assignments.length})`;
      case 'succeed':
        return s.comment || 'Succeed';
      case 'fail':
        return s.comment || `Fail (${s.errorCode})`;
      case 'bounded-loop':
        return `Bounded Loop (max ${s.maxIterations})`;
      case 'helper-call':
        return `Helper → ${s.helperName}`;
    }
  };

  const emitStatements = (
    stmts: StructuredStmtIR[],
    indent: string,
    spansOut?: PendingNodeSpan[],
    baseOffset = 0
  ): string[] => {
    const lines: string[] = [];

    for (const s of stmts) {
      const startRel = baseOffset + lines.length;
      const prevLen = lines.length;
      switch (s.kind) {
        case 'context-inject': {
          if (s.comment) lines.push(`${indent}// ${s.nodeId}: ${s.comment}`);
          for (const a of s.assignments) {
            const valExpr = emitJavaExpr(a.expr, { rootVar: 'ctx.asMap()' });
            lines.push(`${indent}ctx.put("${escapeJavaString(a.key)}", ${valExpr});`);
          }
          break;
        }

        case 'succeed': {
          lines.push(`${indent}// Terminal success: ${s.nodeId}`);
          lines.push(`${indent}return;`);
          break;
        }

        case 'fail': {
          lines.push(`${indent}// Terminal failure: ${s.nodeId}`);
          lines.push(`${indent}ctx.put("errorCode", "${escapeJavaString(s.errorCode)}");`);
          lines.push(`${indent}ctx.put("message", "${escapeJavaString(s.message)}");`);
          lines.push(`${indent}ctx.putIfAbsent("finalStatus", "FAILED");`);
          lines.push(`${indent}return;`);
          break;
        }

        case 'compensate-all': {
          const repVar = `compReport${++stepCounter}`;
          lines.push(`${indent}// Unwind registered LIFO compensations (${s.nodeId})`);
          lines.push(`${indent}CompensationScope.CompensationReport ${repVar} = scope.compensateAll();`);
          lines.push(`${indent}ctx.put("_compensationAllSucceeded", ${repVar}.allSucceeded());`);
          lines.push(`${indent}if (!${repVar}.allSucceeded()) {`);
          lines.push(`${indent}    ctx.put("finalStatus", "COMPENSATION_FAILED");`);
          lines.push(`${indent}}`);
          break;
        }

        case 'helper-call': {
          lines.push(`${indent}${s.helperName}(ctx, scope);`);
          lines.push(`${indent}return;`);
          break;
        }

        case 'bounded-loop': {
          lines.push(
            `${indent}// Guarded loop back-edge to ${s.nodeId} (maxIterations=${s.maxIterations})`
          );
          lines.push(`${indent}return;`);
          break;
        }

        case 'branch': {
          if (s.comment) lines.push(`${indent}// Choice ${s.nodeId}: ${s.comment}`);
          if (s.cases.length === 0) {
            lines.push(...emitStatements(s.defaultBody, indent, spansOut, baseOffset + lines.length));
            break;
          }
          s.cases.forEach((c, idx) => {
            const cond = emitJavaCondition(c.condition, { rootVar: 'ctx.asMap()' });
            const kw = idx === 0 ? 'if' : '} else if';
            lines.push(`${indent}${kw} (${cond}) {`);
            lines.push(...emitStatements(c.body, indent + '    ', spansOut, baseOffset + lines.length));
          });
          if (s.defaultBody.length > 0) {
            lines.push(`${indent}} else {`);
            lines.push(...emitStatements(s.defaultBody, indent + '    ', spansOut, baseOffset + lines.length));
          }
          lines.push(`${indent}}`);
          break;
        }

        case 'script': {
          const helperMethod = `script${toPascalCase(toSafeJavaIdentifier(s.nodeId, 'Script'))}`;
          const resVar = `scriptRes${++stepCounter}`;
          lines.push(`${indent}// ScriptTask ${s.nodeId} (transpiled pure Java)`);
          lines.push(`${indent}Object ${resVar} = ${helperMethod}(ctx);`);
          lines.push(...emitOutputBindingLines(s.outputBindings, resVar, indent));
          break;
        }

        case 'sub-flow-call': {
          const fieldName = deriveBeanFieldName(s.targetClassName);
          const childCtxVar = `childCtx${++stepCounter}`;
          const subResVar = `subRes${stepCounter}`;
          const childInputExpr =
            s.inputArgs.length > 0 ? emitMapArg(s.inputArgs[0]) : 'ctx.asMap()';
          const hasCatch = s.catchHandlers.length > 0;
          const innerIndent = hasCatch ? indent + '    ' : indent;

          if (hasCatch) lines.push(`${indent}try {`);
          lines.push(`${innerIndent}// Sub-flow invocation: ${s.targetFlowId} (${s.nodeId})`);
          lines.push(
            `${innerIndent}ExecutionContext ${childCtxVar} = ctx.deriveChild("${escapeJavaString(s.targetFlowId)}", ${childInputExpr});`
          );
          lines.push(
            `${innerIndent}Map<String, Object> ${subResVar} = ${fieldName}.execute(${childCtxVar});`
          );
          lines.push(...emitOutputBindingLines(s.outputBindings, subResVar, innerIndent));
          if (hasCatch) {
            lines.push(`${indent}} catch (Exception _ex) {`);
            lines.push(`${indent}    log.warn("Sub-flow {} raised exception: {}", "${escapeJavaString(s.targetFlowId)}", _ex.getMessage());`);
            lines.push(...emitStatements(s.catchHandlers[0].body, indent + '    ', spansOut, baseOffset + lines.length));
            lines.push(`${indent}}`);
          }
          break;
        }

        case 'service-call': {
          const idx = ++stepCounter;
          const rawVar = `rawRes${idx}`;
          const resMapVar = `stepRes${idx}`;
          const outcomeVar = `outcome${idx}`;
          const startVar = `startMs${idx}`;

          const { callExpr, returnsNormalizedHost } = emitServiceInvocation(
            s.serviceKind,
            s.serviceName,
            s.serviceMethod,
            s.externalOpId,
            s.inputArgs,
            extLookup,
            customBeanClassByBeanName
          );

          const hasCatch = s.catchHandlers.length > 0;
          const isVoidAlert = s.serviceKind === 'platform-alert';
          const retry = s.retryPolicies[0];
          const innerIndent = hasCatch ? indent + '    ' : indent;

          if (s.comment) lines.push(`${indent}// Step ${s.nodeId}: ${s.comment}`);
          else lines.push(`${indent}// Step ${s.nodeId} (${s.serviceName}.${s.serviceMethod})`);

          if (hasCatch) lines.push(`${indent}try {`);
          lines.push(`${innerIndent}long ${startVar} = System.currentTimeMillis();`);

          if (isVoidAlert) {
            lines.push(`${innerIndent}${callExpr};`);
            lines.push(
              `${innerIndent}auditLogService.recordStep(ctx.getExecutionId(), ctx.getWorkflowId(), ctx.getBusinessKey(), ctx.getCorrelationId(), "${escapeJavaString(s.nodeId)}", "forward", null, "COMMITTED", null, null, null, System.currentTimeMillis() - ${startVar});`
            );
          } else {
            const wrappedCall = retry
              ? `RetryExecutor.executeWithRetry(${retry.maxAttempts}, ${Math.round(retry.intervalSeconds * 1000)}L, ${retry.backoffRate}, List.of(${retry.exceptions.map((e) => `"${escapeJavaString(e)}"`).join(', ')}), () -> ${callExpr})`
              : callExpr;

            if (returnsNormalizedHost) {
              lines.push(`${innerIndent}NormalizedHostResponse ${rawVar} = ${wrappedCall};`);
              lines.push(`${innerIndent}Map<String, Object> ${resMapVar} = ${rawVar}.toMap();`);
            } else {
              lines.push(`${innerIndent}Object ${rawVar} = ${wrappedCall};`);
              lines.push(`${innerIndent}Object ${resMapVar} = ${rawVar};`);
            }

            lines.push(...emitOutputBindingLines(s.outputBindings, resMapVar, innerIndent));
            lines.push(...emitStatusEvaluationLines(s.statusRules, resMapVar, outcomeVar, innerIndent));

            lines.push(
              `${innerIndent}auditLogService.recordStep(ctx.getExecutionId(), ctx.getWorkflowId(), ctx.getBusinessKey(), ctx.getCorrelationId(), "${escapeJavaString(s.nodeId)}", "forward", null, ${outcomeVar} == StepOutcome.SU ? "COMMITTED" : (${outcomeVar} == StepOutcome.UN ? "UNCONFIRMED" : "FAILED"), null, ${resMapVar}, null, System.currentTimeMillis() - ${startVar});`
            );

            // Register LIFO compensation lambda if forward step committed and has a CompensateState
            if (s.compensation) {
              const comp = s.compensation;
              const compCall = emitServiceInvocation(
                comp.serviceKind,
                comp.serviceName,
                comp.serviceMethod,
                comp.externalOpId,
                comp.inputArgs,
                extLookup,
                customBeanClassByBeanName
              );
              lines.push(`${innerIndent}if (${outcomeVar} == StepOutcome.SU) {`);
              lines.push(
                `${innerIndent}    scope.register("${escapeJavaString(s.nodeId)}", "${escapeJavaString(comp.compNodeId)}", () -> {`
              );
              if (compCall.returnsNormalizedHost) {
                lines.push(`${innerIndent}        NormalizedHostResponse _cRes = ${compCall.callExpr};`);
                lines.push(`${innerIndent}        Map<String, Object> _cMap = _cRes.toMap();`);
                lines.push(...emitOutputBindingLines(comp.outputBindings, '_cMap', innerIndent + '        '));
                lines.push(`${innerIndent}        return "SU".equals(_cRes.status()) ? StepOutcome.SU : StepOutcome.FA;`);
              } else {
                lines.push(`${innerIndent}        Object _cRes = ${compCall.callExpr};`);
                lines.push(...emitOutputBindingLines(comp.outputBindings, '_cRes', innerIndent + '        '));
                lines.push(`${innerIndent}        return StepOutcome.SU;`);
              }
              lines.push(`${innerIndent}    });`);
              lines.push(`${innerIndent}}`);
            }
          }

          if (hasCatch) {
            lines.push(`${indent}} catch (Exception _ex) {`);
            lines.push(
              `${indent}    log.warn("Step {} failed with exception: {}", "${escapeJavaString(s.nodeId)}", _ex.getMessage());`
            );
            lines.push(
              `${indent}    auditLogService.recordStep(ctx.getExecutionId(), ctx.getWorkflowId(), ctx.getBusinessKey(), ctx.getCorrelationId(), "${escapeJavaString(s.nodeId)}", "forward", null, "FAILED", null, null, _ex.getMessage(), 0L);`
            );
            lines.push(...emitStatements(s.catchHandlers[0].body, indent + '    ', spansOut, baseOffset + lines.length));
            lines.push(`${indent}}`);
          }
          break;
        }
      }

      if (spansOut && s.kind !== 'helper-call' && lines.length > prevLen) {
        const endRel = baseOffset + lines.length - 1;
        spansOut.push({
          nodeId: s.nodeId,
          nodeKind: s.kind,
          label: describeStmtLabel(s),
          relativeStart: startRel,
          relativeEnd: endRel,
        });
      }
    }

    return lines;
  };

  const mainSpans: PendingNodeSpan[] = [];
  const mainBodyLines = emitStatements(flow.body, '            ', mainSpans, 0);

  const helperBlocks: Array<{ code: string; spans: PendingNodeSpan[] }> = flow.helpers.map((h) => {
    const hSpans: PendingNodeSpan[] = [];
    const hBody = emitStatements(h.body, '        ', hSpans, 1);
    return {
      code: `    private void ${h.helperName}(ExecutionContext ctx, CompensationScope scope) {\n${hBody.join('\n')}\n    }`,
      spans: hSpans,
    };
  });

  const scriptMethods = deps.scriptHelpers.map(({ methodName, stmt }) =>
    emitJavaScriptHelperMethod(methodName, stmt.script)
  );

  const sortedImports = Array.from(imports).sort().map((i) => `import ${i};`).join('\n');
  const fieldsDecl = ctorFields.map((f) => `    private final ${f.type} ${f.name};`).join('\n');
  const ctorParams = ctorFields.map((f) => `            ${f.type} ${f.name}`).join(',\n');
  const ctorAssigns = ctorFields.map((f) => `        this.${f.name} = ${f.name};`).join('\n');

  const implementsClause = isRoot ? ' implements FeatureOrchestrator' : '';
  const workflowIdOverride = isRoot
    ? `    @Override\n    public String workflowId() {\n        return "${escapeJavaString(flow.id)}";\n    }\n\n`
    : '';
  const executeOverride = isRoot ? '    @Override\n' : '';

  const mdcSetup = includeStructuredLogging
    ? `        String prevWorkflowId = MDC.get("workflowId");
        String prevBusinessKey = MDC.get("businessKey");
        String prevExecutionId = MDC.get("executionId");
        MDC.put("workflowId", "${escapeJavaString(flow.id)}");
        if (ctx.getBusinessKey() != null) MDC.put("businessKey", ctx.getBusinessKey());
        if (ctx.getExecutionId() != null) MDC.put("executionId", ctx.getExecutionId());
`
    : '';
  const mdcTeardown = includeStructuredLogging
    ? `            if (prevWorkflowId != null) MDC.put("workflowId", prevWorkflowId); else MDC.remove("workflowId");
            if (prevBusinessKey != null) MDC.put("businessKey", prevBusinessKey); else MDC.remove("businessKey");
            if (prevExecutionId != null) MDC.put("executionId", prevExecutionId); else MDC.remove("executionId");
`
    : '';

  const headerPart = `package ${featurePkg}.flow;

${sortedImports}

/**
 * Pure Java orchestration service lowered from ${flow.sourceFile} (version ${flow.version}).
 * Zero state-machine runtime — uses structured control flow and LIFO CompensationScope.
 */
@Service
@SuppressWarnings("unchecked")
public class ${flow.className}${implementsClause} {

    private static final Logger log = LoggerFactory.getLogger(${flow.className}.class);

${fieldsDecl}

    public ${flow.className}(
${ctorParams}
    ) {
${ctorAssigns}
    }

${workflowIdOverride}${executeOverride}    public Map<String, Object> execute(ExecutionContext ctx) {
${mdcSetup}        CompensationScope scope = new DefaultCompensationScope(ctx, auditLogService);
        flowHooks.beforeFlow("${escapeJavaString(flow.id)}", ctx);
        try {
            runFlow(ctx, scope);
        } catch (Exception ex) {
            log.error("Unhandled exception in flow ${escapeJavaString(flow.id)}: {}", ex.getMessage(), ex);
            if (scope.hasRegisteredActions()) {
                scope.compensateAll();
            }
            ctx.putIfAbsent("finalStatus", "FAILED");
            ctx.putIfAbsent("message", ex.getMessage());
        } finally {
            flowHooks.afterFlow("${escapeJavaString(flow.id)}", ctx);
${mdcTeardown}        }
        Object assembled = ctx.get("workflowdata");
        if (assembled == null) {
            assembled = ctx.get("finalResponse");
        }
        if (assembled instanceof Map<?, ?> mapResp) {
            return (Map<String, Object>) mapResp;
        }
        return ctx.asMap();
    }

    private void runFlow(ExecutionContext ctx, CompensationScope scope) {
        try {
`;

  const filePath = `${javaBase}/${flow.className}.java`;
  const mainBodyStartLine = headerPart.split('\n').length;
  const nodeLocations: FlowNodeCodeLocation[] = [];
  const seenNodeIds = new Set<string>();

  for (const sp of mainSpans) {
    if (seenNodeIds.has(sp.nodeId)) continue;
    seenNodeIds.add(sp.nodeId);
    nodeLocations.push({
      featureId,
      flowId: flow.id,
      flowClassName: flow.className,
      nodeId: sp.nodeId,
      nodeKind: sp.nodeKind,
      label: sp.label,
      filePath,
      startLine: mainBodyStartLine + sp.relativeStart,
      endLine: mainBodyStartLine + sp.relativeEnd,
    });
  }

  let runningContent = `${headerPart}${mainBodyLines.join('\n')}
        } catch (Exception ex) {
            throw new IllegalStateException("Flow ${escapeJavaString(flow.id)} execution error", ex);
        }
    }`;

  if (helperBlocks.length > 0) {
    for (const hb of helperBlocks) {
      runningContent += '\n\n';
      const helperStartLine = runningContent.split('\n').length;
      for (const sp of hb.spans) {
        if (seenNodeIds.has(sp.nodeId)) continue;
        seenNodeIds.add(sp.nodeId);
        nodeLocations.push({
          featureId,
          flowId: flow.id,
          flowClassName: flow.className,
          nodeId: sp.nodeId,
          nodeKind: sp.nodeKind,
          label: sp.label,
          filePath,
          startLine: helperStartLine + sp.relativeStart,
          endLine: helperStartLine + sp.relativeEnd,
        });
      }
      runningContent += hb.code;
    }
    runningContent += '\n';
  }

  if (scriptMethods.length > 0) {
    runningContent += '\n' + scriptMethods.join('\n\n') + '\n';
  }

  const content = `${runningContent}}\n`;

  return {
    file: {
      path: filePath,
      content,
      category: 'feature-module',
      ownership: 'generated-managed',
      language: 'java',
      featureId,
      description: `Pure Java ${isRoot ? 'root orchestrator' : 'sub-flow'} for ${flow.id}`,
    },
    nodeLocations,
  };
}
