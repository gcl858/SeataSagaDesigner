import YAML from 'yaml';
import type { SagaGraph, SimulationResult } from '../saga/types';
import { buildOperationSampleRequest } from './openApiValidator';
import { inspectSpelRule } from './spelEngine';
import type { VirtualMockServer } from './mockServer';
import type { ProjectStateStore } from './stateStore';
import type { EntryGatewayRequest } from './entryGateway';
import type {
  BodyMatcher,
  EntryExecutionResponse,
  LoadedOpenApiOperation,
  LoadedProjectBundle,
  ScenarioDefaults,
  ScenarioDefinition,
  ScenarioMatrixSummary,
  ScenarioRunResult,
  ScenarioStepAssertionResult,
  ScenarioStepDefinition,
  ScenarioStepRunResult,
} from './types';

let globalSeqCounter = 0;

export function nextScenarioSeq(prefix = 'SEQSIM'): string {
  globalSeqCounter += 1;
  const ts = Date.now().toString().slice(-6);
  const num = String(globalSeqCounter).padStart(4, '0');
  const raw = `${prefix}${ts}${num}`.replace(/[^A-Za-z0-9_]/g, '');
  return raw.length >= 13 ? raw.slice(0, 32) : raw.padEnd(14, '0');
}

export function loadScenariosFromBundle(
  bundle: LoadedProjectBundle,
  effectiveEntryOps?: LoadedOpenApiOperation[]
): {
  defaults: ScenarioDefaults;
  scenarios: ScenarioDefinition[];
} {
  let defaults: ScenarioDefaults = {};
  const scenarios: ScenarioDefinition[] = [];
  const entryOps = effectiveEntryOps && effectiveEntryOps.length > 0 ? effectiveEntryOps : bundle.internalOps;

  if (bundle.scenariosFile?.content) {
    try {
      const parsed = YAML.parse(bundle.scenariosFile.content) as any;
      if (parsed && typeof parsed === 'object') {
        if (parsed.defaults && typeof parsed.defaults === 'object') {
          defaults = parsed.defaults as ScenarioDefaults;
        }
        if (Array.isArray(parsed.scenarios)) {
          for (const raw of parsed.scenarios) {
            if (!raw || typeof raw !== 'object' || !raw.id) continue;
            scenarios.push({
              id: String(raw.id),
              name: String(raw.name ?? raw.id),
              description: typeof raw.description === 'string' ? raw.description : undefined,
              machine: typeof raw.machine === 'string' ? raw.machine : bundle.rootMachineName ?? undefined,
              tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
              source: 'scenarios-yaml',
              sourceFile: bundle.scenariosFile.path,
              vars: raw.vars && typeof raw.vars === 'object' ? raw.vars : undefined,
              steps: Array.isArray(raw.steps) ? (raw.steps as ScenarioStepDefinition[]) : [],
            });
          }
        }
      }
    } catch {
      // Fall through to synthesized scenarios
    }
  }

  // Auto-synthesize universal sentinel scenarios from External _mocks/*.rules.yaml when none exist
  if (scenarios.length === 0 && entryOps.length > 0) {
    const primaryEntry =
      entryOps.find((o) => o.queryMode !== 'by-business-key') ?? entryOps[0];
    const sample = buildOperationSampleRequest(primaryEntry);
    defaults = {
      entryOperationId: primaryEntry.opId,
      pathParams: sample.pathParams,
      basePayload: sample.body,
    };

    // 1. Default happy path
    scenarios.push({
      id: 'AUTO_HAPPY',
      name: `預設正向路徑 (${primaryEntry.opId})`,
      description: '使用入口規格範例載荷執行的預設成功情境',
      machine: primaryEntry.workflowId ?? bundle.rootMachineName ?? undefined,
      tags: ['auto', 'smoke'],
      source: 'synthesized-sentinel',
      sourceFile: primaryEntry.isSyntheticDirect ? undefined : primaryEntry.specFile,
      steps: [
        {
          id: 'exec',
          role: 'main',
          type: 'http',
          operationId: primaryEntry.opId,
          payload: {},
          expect: { httpStatusIn: [200, 201, 202] },
        },
      ],
    });

    // 2. Synthesize scenarios for every unique sentinel branch (body/path/query/headers) across external mock rules
    const seenSentinelKeys = new Set<string>();
    for (const extOp of bundle.externalOps) {
      extOp.rules.forEach((rule, idx) => {
        const insp = inspectSpelRule(String(rule.when ?? ''));
        if (!insp.valid || insp.isAlwaysTrue) return;
        const variants =
          insp.sentinelVariants && insp.sentinelVariants.length > 0
            ? insp.sentinelVariants
            : Object.keys(insp.sentinels).length > 0
              ? [{ body: insp.sentinels, path: {}, query: {}, headers: {} }]
              : [];
        if (variants.length === 0) return;

        variants.forEach((variant, vIdx) => {
          const sig = JSON.stringify(variant);
          if (seenSentinelKeys.has(sig)) return;
          seenSentinelKeys.add(sig);

          const httpCode = Number(rule.httpcode ?? rule.statusCode ?? rule.status ?? 200);
          const labelParts = [
            ...Object.entries(variant.body).map(([k, v]) => `${k}=${String(v)}`),
            ...Object.entries(variant.path).map(([k, v]) => `path.${k}=${v}`),
            ...Object.entries(variant.query).map(([k, v]) => `query.${k}=${v}`),
            ...Object.entries(variant.headers).map(([k, v]) => `header.${k}=${v}`),
          ];
          const label = labelParts.join(', ');
          const suffix = variants.length > 1 ? `_V${vIdx + 1}` : '';
          scenarios.push({
            id: `AUTO_${extOp.opId}_R${idx + 1}${suffix}`,
            name: `${extOp.opId} · ${rule.name || label} (Mock HTTP ${httpCode})`,
            description: `自動由 ${extOp.rulesFile || extOp.specFile} 規則 #${idx + 1} (${rule.when}) 偵測生成`,
            machine: primaryEntry.workflowId ?? bundle.rootMachineName ?? undefined,
            tags: ['auto', 'sentinel'],
            source: 'synthesized-sentinel',
            sourceFile: rule.sourceFile?.includes('#')
              ? rule.sourceFile.split('#')[0]
              : rule.sourceFile || extOp.rulesFile || extOp.specFile,
            steps: [
              {
                id: 'exec',
                role: 'main',
                type: 'http',
                operationId: primaryEntry.opId,
                ...(Object.keys(variant.path).length > 0 ? { pathParams: { ...variant.path } } : {}),
                ...(Object.keys(variant.query).length > 0 ? { queryParams: { ...variant.query } } : {}),
                ...(Object.keys(variant.headers).length > 0 ? { headers: { ...variant.headers } } : {}),
                payload: { ...variant.body },
              },
            ],
          });
        });
      });
    }
  }

  return { defaults, scenarios };
}

function getByDotPath(obj: unknown, dotPath: string): unknown {
  if (!dotPath) return obj;
  let cur: any = obj;
  for (const seg of dotPath.split('.')) {
    if (cur === null || cur === undefined) return undefined;
    if (/^\d+$/.test(seg) && Array.isArray(cur)) {
      cur = cur[Number(seg)];
    } else {
      cur = cur[seg];
    }
  }
  return cur;
}

function resolveTemplateString(
  raw: string,
  state: {
    vars: Record<string, string>;
    steps: Record<string, any>;
  }
): string {
  return raw.replace(/\{\{\s*([^}]+)\s*\}\}/g, (_m, exprRaw: string) => {
    const expr = exprRaw.trim();
    const seqCall = /^nextSeq\((?:'([^']*)'|"([^"]*)")?\)$/.exec(expr);
    if (seqCall) {
      return nextScenarioSeq(seqCall[1] ?? seqCall[2] ?? 'SEQ');
    }
    if (expr === 'uuid') {
      return `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    }
    if (expr.startsWith('vars.')) {
      const key = expr.slice(5);
      if (!(key in state.vars)) {
        state.vars[key] = nextScenarioSeq(key.toUpperCase().slice(0, 6));
      }
      return state.vars[key];
    }
    if (expr.startsWith('steps.')) {
      const val = getByDotPath(state.steps, expr.slice(6));
      return val === undefined || val === null ? '' : String(val);
    }
    return '';
  });
}

function interpolateValue(
  val: unknown,
  state: { vars: Record<string, string>; steps: Record<string, any> }
): any {
  if (typeof val === 'string') return resolveTemplateString(val, state);
  if (Array.isArray(val)) return val.map((item) => interpolateValue(item, state));
  if (val !== null && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = interpolateValue(v, state);
    }
    return out;
  }
  return val;
}

function mergePayloadWithUnset(
  base: Record<string, unknown>,
  override?: Record<string, unknown>
): Record<string, unknown> {
  const merged: Record<string, unknown> = structuredClone(base ?? {});
  if (!override) return merged;
  for (const [k, v] of Object.entries(override)) {
    if (v === '__UNSET__') {
      delete merged[k];
    } else {
      merged[k] = v;
    }
  }
  return merged;
}

function isBodyMatcherObject(val: unknown): val is BodyMatcher {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const keys = Object.keys(val);
  if (keys.length === 0) return false;
  const allowed = new Set([
    'exists',
    'equals',
    'notEquals',
    'contains',
    'matches',
    'gte',
    'lte',
    'lengthGte',
  ]);
  return keys.every((k) => allowed.has(k));
}

function checkMatcher(
  actual: unknown,
  expected: unknown,
  label: string
): ScenarioStepAssertionResult {
  if (isBodyMatcherObject(expected)) {
    if (expected.exists === false) {
      const ok = actual === undefined;
      return {
        label,
        passed: ok,
        expected: 'undefined',
        actual,
        message: ok ? undefined : `Expected ${label} not to exist`,
      };
    }
    if (expected.exists === true) {
      const ok = actual !== undefined;
      return {
        label,
        passed: ok,
        expected: 'defined',
        actual,
        message: ok ? undefined : `Expected ${label} to exist`,
      };
    }
    if ('equals' in expected) {
      const ok = JSON.stringify(actual) === JSON.stringify(expected.equals);
      return { label, passed: ok, expected: expected.equals, actual };
    }
    if ('notEquals' in expected) {
      const ok = JSON.stringify(actual) !== JSON.stringify(expected.notEquals);
      return { label, passed: ok, expected: `!= ${JSON.stringify(expected.notEquals)}`, actual };
    }
    if (expected.contains !== undefined) {
      const ok = String(actual ?? '').includes(expected.contains);
      return { label, passed: ok, expected: `contains "${expected.contains}"`, actual };
    }
    if (expected.matches !== undefined) {
      const ok = new RegExp(expected.matches).test(String(actual ?? ''));
      return { label, passed: ok, expected: `/${expected.matches}/`, actual };
    }
    if (expected.gte !== undefined) {
      const ok = Number(actual) >= expected.gte;
      return { label, passed: ok, expected: `>= ${expected.gte}`, actual };
    }
    if (expected.lte !== undefined) {
      const ok = Number(actual) <= expected.lte;
      return { label, passed: ok, expected: `<= ${expected.lte}`, actual };
    }
    if (expected.lengthGte !== undefined) {
      const len = Array.isArray(actual) ? actual.length : String(actual ?? '').length;
      const ok = len >= expected.lengthGte;
      return { label, passed: ok, expected: `length >= ${expected.lengthGte}`, actual: len };
    }
  }

  const ok =
    actual === expected ||
    (typeof actual === 'object' &&
      typeof expected === 'object' &&
      JSON.stringify(actual) === JSON.stringify(expected));
  return {
    label,
    passed: ok,
    expected,
    actual,
    message: ok ? undefined : `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
  };
}

export interface ScenarioRunnerDeps {
  bundle: LoadedProjectBundle;
  defaults: ScenarioDefaults;
  internalOps: LoadedOpenApiOperation[];
  mockServer: VirtualMockServer;
  stateStore: ProjectStateStore;
  executeEntry: (req: EntryGatewayRequest) => Promise<EntryExecutionResponse>;
  getMachineGraphs: () => Record<string, SagaGraph>;
}

export async function runProjectScenario(
  scenario: ScenarioDefinition,
  deps: ScenarioRunnerDeps,
  options?: { includeSetupSteps?: boolean }
): Promise<ScenarioRunResult> {
  const t0 = performance.now();
  const includeSetup = options?.includeSetupSteps !== false;
  const state = {
    vars: {} as Record<string, string>,
    steps: {} as Record<string, any>,
  };

  if (scenario.vars) {
    for (const [k, v] of Object.entries(scenario.vars)) {
      state.vars[k] = resolveTemplateString(String(v), state);
    }
  }

  const stepResults: ScenarioStepRunResult[] = [];
  let allPassed = true;
  let lastSimulationResult: SimulationResult | undefined;
  let lastExecution: EntryExecutionResponse | undefined;

  for (const step of scenario.steps) {
    if (!includeSetup && step.role === 'setup') continue;
    const stepT0 = performance.now();
    const assertions: ScenarioStepAssertionResult[] = [];

    try {
      if (step.type === 'chaos') {
        const key = step.targetOpId ?? '*';
        if (step.chaos?.mode) {
          deps.mockServer.setChaosOverride({
            key,
            mode: step.chaos.mode,
            httpCode: step.chaos.httpCode,
            delayMs: step.chaos.delayMs,
            ruleIndex: step.chaos.ruleIndex,
            message: step.chaos.message,
          });
        } else {
          deps.mockServer.clearChaosOverride(key);
        }
        stepResults.push({
          stepId: step.id,
          role: step.role,
          type: step.type,
          passed: true,
          latencyMs: Math.max(1, Math.round(performance.now() - stepT0)),
          assertions: [],
        });
        continue;
      }

      if (step.type === 'admin_four_eyes') {
        const bk = resolveTemplateString(String(step.businessKey ?? ''), state);
        const maker = step.makerId || 'maker1';
        const checker = step.checkerId || 'checker1';
        const action = step.action || 'COMPENSATE';

        const propRes = deps.stateStore.proposeExceptionCaseAction(bk, maker, action, 'Scenario maker proposal');
        if (!propRes.ok) {
          throw new Error(propRes.error || 'Failed to propose exception case');
        }
        const decideRes = deps.stateStore.decideExceptionCase(bk, checker, 'APPROVE', 'Scenario checker approval');
        if (!decideRes.ok) {
          throw new Error(decideRes.error || 'Failed to approve exception case');
        }
        const finalCaseStatus = decideRes.record?.status ?? 'UNKNOWN';
        if (step.expect?.finalCaseStatus) {
          assertions.push(
            checkMatcher(finalCaseStatus, step.expect.finalCaseStatus, 'finalCaseStatus')
          );
        }
        const stepPassed = assertions.every((a) => a.passed);
        if (!stepPassed) allPassed = false;
        stepResults.push({
          stepId: step.id,
          role: step.role,
          type: step.type,
          passed: stepPassed,
          latencyMs: Math.max(1, Math.round(performance.now() - stepT0)),
          responseBody: decideRes.record,
          assertions,
        });
        continue;
      }

      // HTTP or Query step
      const targetOpId =
        step.operationId ??
        (step.type === 'query'
          ? deps.defaults.queryOperationId
          : deps.defaults.entryOperationId);
      const op =
        deps.internalOps.find((o) => o.opId === targetOpId) ??
        (step.type === 'query'
          ? deps.internalOps.find((o) => o.queryMode === 'by-business-key')
          : deps.internalOps.find((o) => o.queryMode !== 'by-business-key')) ??
        deps.internalOps[0];

      if (!op) {
        throw new Error(`No matching internal entry operation found for step '${step.id}'`);
      }

      const rawBasePayload = interpolateValue(deps.defaults.basePayload ?? {}, state);
      const rawStepPayload = interpolateValue(step.payload ?? {}, state);
      const mergedPayload =
        step.type === 'query'
          ? undefined
          : mergePayloadWithUnset(rawBasePayload, rawStepPayload);

      const mergedPathParams: Record<string, string> = {
        ...interpolateValue(deps.defaults.pathParams ?? {}, state),
        ...interpolateValue(step.pathParams ?? {}, state),
      };
      // Populate path params from merged payload if omitted
      if (mergedPayload) {
        for (const m of op.path.matchAll(/\{([^}]+)\}/g)) {
          const k = m[1];
          if (!mergedPathParams[k] && mergedPayload[k] !== undefined && mergedPayload[k] !== null) {
            mergedPathParams[k] = String(mergedPayload[k]);
          }
        }
      }

      // Ensure fresh unique business key if explicitly configured on op/feature or already present in base payload
      const explicitBkField = op.businessKeyField || deps.bundle.feature.businessKeyField;
      if (mergedPayload && explicitBkField && !mergedPayload[explicitBkField] && !step.payload?.[explicitBkField]) {
        mergedPayload[explicitBkField] = nextScenarioSeq('SEQSCN');
      }

      const headers = interpolateValue(step.headers ?? {}, state) as Record<string, string>;
      const queryParams = interpolateValue(step.queryParams ?? {}, state) as Record<string, string>;

      const execRes = await deps.executeEntry({
        op,
        pathParams: mergedPathParams,
        queryParams,
        headers,
        body: mergedPayload,
        origin: 'scenario-runner',
        scenarioMeta: {
          scenarioId: scenario.id,
          scenarioName: scenario.name,
          stepId: step.id,
        },
      });

      lastExecution = execRes;
      if (execRes.simulationResult) {
        lastSimulationResult = execRes.simulationResult;
      }

      state.steps[step.id] = {
        status: execRes.httpStatus,
        headers: execRes.responseHeaders,
        body: execRes.responseBody,
      };

      // Evaluate Expectations
      const exp = step.expect;
      if (exp) {
        if (exp.httpStatus !== undefined) {
          assertions.push(checkMatcher(execRes.httpStatus, exp.httpStatus, 'httpStatus'));
        }
        if (Array.isArray(exp.httpStatusIn)) {
          const ok = exp.httpStatusIn.includes(execRes.httpStatus);
          assertions.push({
            label: 'httpStatusIn',
            passed: ok,
            expected: exp.httpStatusIn,
            actual: execRes.httpStatus,
          });
        }
        if (exp.headers) {
          const lowerResHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(execRes.responseHeaders)) {
            lowerResHeaders[k.toLowerCase()] = v;
          }
          for (const [hk, hv] of Object.entries(exp.headers)) {
            const expectedVal = resolveTemplateString(String(hv), state);
            assertions.push(
              checkMatcher(lowerResHeaders[hk.toLowerCase()], expectedVal, `header.${hk}`)
            );
          }
        }
        if (exp.body) {
          for (const [dotKey, expectedRaw] of Object.entries(exp.body)) {
            const expectedVal = interpolateValue(expectedRaw, state);
            const actualVal = getByDotPath(execRes.responseBody, dotKey);
            assertions.push(checkMatcher(actualVal, expectedVal, `body.${dotKey}`));
          }
        }
        if (exp.sqlite) {
          const sq = exp.sqlite;
          if (sq.l3CorrelationId) {
            const corr = resolveTemplateString(sq.l3CorrelationId, state);
            const matchedSteps = deps.stateStore.getStepsByCorrelationId(corr);
            assertions.push({
              label: 'stateStore.l3CorrelationId',
              passed: matchedSteps.length > 0,
              expected: `>= 1 step for ${corr}`,
              actual: matchedSteps.length,
            });
            if (sq.l3CountGte !== undefined) {
              assertions.push({
                label: 'stateStore.l3CountGte',
                passed: matchedSteps.length >= sq.l3CountGte,
                expected: `>= ${sq.l3CountGte}`,
                actual: matchedSteps.length,
              });
            }
            if (sq.l3AllCommitted) {
              const allOk = matchedSteps.length > 0 && matchedSteps.every((s) => s.status === 'COMMITTED');
              assertions.push({
                label: 'stateStore.l3AllCommitted',
                passed: allOk,
                expected: true,
                actual: allOk,
              });
            }
          }
          if (sq.l3BusinessKey && sq.l3HasCompensation) {
            const bk = resolveTemplateString(sq.l3BusinessKey, state);
            const bkSteps = deps.stateStore.getStepsByBusinessKey(bk);
            const foundComp = bkSteps.find(
              (s) =>
                s.phase === 'compensation' &&
                s.forwardStepName === sq.l3HasCompensation!.forwardStepName &&
                s.status === sq.l3HasCompensation!.status
            );
            assertions.push({
              label: `stateStore.l3HasCompensation(${sq.l3HasCompensation.forwardStepName})`,
              passed: Boolean(foundComp),
              expected: sq.l3HasCompensation,
              actual: foundComp ? { forwardStepName: foundComp.forwardStepName, status: foundComp.status } : null,
            });
          }
          if (sq.exceptionCaseExists) {
            const bk = resolveTemplateString(sq.exceptionCaseExists, state);
            const found = deps.stateStore.exceptionCases.some((c) => c.businessKey === bk);
            assertions.push({
              label: `stateStore.exceptionCaseExists(${bk})`,
              passed: found,
              expected: true,
              actual: found,
            });
          }
          if (sq.lockStatus) {
            const k = resolveTemplateString(sq.lockStatus.key, state);
            const wfId = sq.lockStatus.workflowId || op.workflowId || deps.bundle.feature.id;
            const lType = sq.lockStatus.lockType || 'CANCEL';
            const lock = deps.stateStore.getLock(wfId, lType, k);
            const normalizedActual = lock?.status === 'LOCKED' ? 'ACTIVE' : lock?.status ?? 'NONE';
            const normalizedExpected = sq.lockStatus.equals === 'LOCKED' ? 'ACTIVE' : sq.lockStatus.equals;
            assertions.push({
              label: `stateStore.lockStatus(${k})`,
              passed: normalizedActual === normalizedExpected,
              expected: normalizedExpected,
              actual: normalizedActual,
            });
          }
          if (sq.isBusinessLocked) {
            const k = resolveTemplateString(sq.isBusinessLocked.key, state);
            const locked = deps.stateStore.isBusinessLocked(
              sq.isBusinessLocked.workflowId,
              sq.isBusinessLocked.lockType,
              k
            );
            assertions.push({
              label: `stateStore.isBusinessLocked(${k})`,
              passed: locked === sq.isBusinessLocked.equals,
              expected: sq.isBusinessLocked.equals,
              actual: locked,
            });
          }
          if (sq.reconViewContains) {
            const bk = resolveTemplateString(sq.reconViewContains.businessKey, state);
            const rows = deps.stateStore.buildReconciliationRows(deps.bundle.reconciliationProfiles);
            const found = rows.some((r) => r.businessKey === bk);
            assertions.push({
              label: `reconViewContains(${bk})`,
              passed: found,
              expected: true,
              actual: found,
            });
          }
        }
      }

      const stepPassed = assertions.every((a) => a.passed);
      if (!stepPassed) allPassed = false;

      stepResults.push({
        stepId: step.id,
        role: step.role,
        type: step.type,
        passed: stepPassed,
        latencyMs: execRes.latencyMs,
        httpStatus: execRes.httpStatus,
        responseBody: execRes.responseBody,
        assertions,
        execution: execRes,
      });
    } catch (err) {
      allPassed = false;
      stepResults.push({
        stepId: step.id,
        role: step.role,
        type: step.type,
        passed: false,
        latencyMs: Math.max(1, Math.round(performance.now() - stepT0)),
        assertions,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    passed: allPassed,
    durationMs: Math.max(1, Math.round(performance.now() - t0)),
    steps: stepResults,
    lastSimulationResult,
    lastExecution,
  };
}

export async function runAllProjectScenarios(
  scenarios: ScenarioDefinition[],
  deps: ScenarioRunnerDeps
): Promise<ScenarioMatrixSummary> {
  const t0 = performance.now();
  const runs: ScenarioRunResult[] = [];
  const visitedNodesByMachine: Record<string, Set<string>> = {};
  const visitedEdgesByMachine: Record<string, Set<string>> = {};

  for (const sc of scenarios) {
    const res = await runProjectScenario(sc, deps, { includeSetupSteps: true });
    runs.push(res);

    for (const st of res.steps) {
      const sim = st.execution?.simulationResult;
      if (!sim) continue;
      for (const [mName, summary] of Object.entries(sim.visitedByMachine)) {
        if (!visitedNodesByMachine[mName]) visitedNodesByMachine[mName] = new Set();
        if (!visitedEdgesByMachine[mName]) visitedEdgesByMachine[mName] = new Set();
        for (const nid of summary.nodeIds) visitedNodesByMachine[mName].add(nid);
        for (const eid of summary.edgeIds) visitedEdgesByMachine[mName].add(eid);
      }
    }
  }

  const graphs = deps.getMachineGraphs();
  let totalNodes = 0;
  let coveredNodes = 0;
  let totalBranches = 0;
  let coveredBranches = 0;
  const byMachine: Record<string, { totalNodes: number; coveredNodes: number }> = {};

  for (const [mName, g] of Object.entries(graphs)) {
    const nonStartNodes = g.nodes.filter((n) => n.type !== 'StartState');
    const visited = visitedNodesByMachine[mName] ?? new Set();
    const mCovered = nonStartNodes.filter((n) => visited.has(n.id)).length;
    totalNodes += nonStartNodes.length;
    coveredNodes += mCovered;
    byMachine[mName] = { totalNodes: nonStartNodes.length, coveredNodes: mCovered };

    const branchEdges = g.edges.filter((e) => e.type === 'Choice' || e.type === 'Default');
    const visitedEdges = visitedEdgesByMachine[mName] ?? new Set();
    totalBranches += branchEdges.length;
    coveredBranches += branchEdges.filter((e) => visitedEdges.has(e.id)).length;
  }

  const passed = runs.filter((r) => r.passed).length;
  return {
    executedAt: new Date().toISOString(),
    total: runs.length,
    passed,
    failed: runs.length - passed,
    durationMs: Math.max(1, Math.round(performance.now() - t0)),
    runs,
    coverage: {
      totalNodes,
      coveredNodes,
      totalBranches,
      coveredBranches,
      byMachine,
    },
  };
}

export function exportScenarioMatrixMarkdown(
  featureName: string,
  summary: ScenarioMatrixSummary
): string {
  const nodePct =
    summary.coverage.totalNodes > 0
      ? Math.round((summary.coverage.coveredNodes / summary.coverage.totalNodes) * 100)
      : 0;
  const branchPct =
    summary.coverage.totalBranches > 0
      ? Math.round((summary.coverage.coveredBranches / summary.coverage.totalBranches) * 100)
      : 0;

  const lines: string[] = [
    `# Project Simulation E2E Report — ${featureName}`,
    '',
    `- Executed At: ${summary.executedAt}`,
    `- Summary: **${summary.passed} PASS** / **${summary.failed} FAIL** (Total ${summary.total}, ${summary.durationMs}ms)`,
    `- Node Coverage: **${summary.coverage.coveredNodes}/${summary.coverage.totalNodes} (${nodePct}%)**`,
    `- Branch Coverage: **${summary.coverage.coveredBranches}/${summary.coverage.totalBranches} (${branchPct}%)**`,
    '',
    '| ID | Scenario | Result | Steps | Duration |',
    '|---|---|---|---|---|',
  ];

  for (const run of summary.runs) {
    lines.push(
      `| \`${run.scenarioId}\` | ${run.scenarioName} | ${run.passed ? 'PASS' : 'FAIL'} | ${run.steps.length} | ${run.durationMs}ms |`
    );
  }

  const failedRuns = summary.runs.filter((r) => !r.passed);
  if (failedRuns.length > 0) {
    lines.push('', '## Failure Details');
    for (const r of failedRuns) {
      lines.push(`### ${r.scenarioId}: ${r.scenarioName}`);
      for (const s of r.steps.filter((st) => !st.passed)) {
        if (s.error) lines.push(`- Step \`${s.stepId}\` error: ${s.error}`);
        for (const a of s.assertions.filter((x) => !x.passed)) {
          lines.push(
            `- Step \`${s.stepId}\` assertion \`${a.label}\`: expected \`${JSON.stringify(a.expected)}\`, got \`${JSON.stringify(a.actual)}\``
          );
        }
      }
    }
  }

  return lines.join('\n');
}
