import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ExecutionHistoryStore,
  buildProjectHistoryStorageKey,
  computeExecutionDiff,
  computeStructuredDiff,
  findFirstErrorStepIndex,
  parseAndValidateHistorySnapshot,
} from './executionHistory';
import { ProjectSimulatorSession } from './projectSession';
import type { EntryExecutionResponse, TrafficLogEntry } from './types';
import type { SimulationResult, SimulationStep } from '../saga/types';

function makeStep(overrides: Partial<SimulationStep> & { stepNumber: number; nodeId: string }): SimulationStep {
  return {
    stepNumber: overrides.stepNumber,
    machineName: overrides.machineName ?? 'OrderFlow',
    nodeId: overrides.nodeId,
    nodeName: overrides.nodeName ?? overrides.nodeId,
    nodeType: overrides.nodeType ?? 'ServiceTask',
    phase: overrides.phase ?? 'forward',
    status: overrides.status ?? 'SU',
    targetNodeId: overrides.targetNodeId ?? overrides.nodeId,
    callStack: overrides.callStack ?? [{ machineName: overrides.machineName ?? 'OrderFlow' }],
    contextSnapshot: overrides.contextSnapshot ?? {},
    contextDiff: overrides.contextDiff ?? [],
    compensationStackSnapshot: overrides.compensationStackSnapshot ?? [],
    durationMs: overrides.durationMs ?? 12,
    httpStatus: overrides.httpStatus,
    spelErrors: overrides.spelErrors,
  };
}

function makeExec(overrides: Partial<EntryExecutionResponse> & { executionId: string }): EntryExecutionResponse {
  return {
    executionId: overrides.executionId,
    timestamp: overrides.timestamp ?? '2026-12-07T10:00:00.000Z',
    origin: overrides.origin ?? 'entry-api',
    operation: overrides.operation ?? {
      opId: 'createOrder',
      method: 'POST',
      path: '/api/orders',
      resolvedPath: '/api/orders',
    },
    request: overrides.request ?? {
      pathParams: {},
      queryParams: {},
      headers: { 'Content-Type': 'application/json' },
      body: { orderId: 'ORD-001', amount: 100 },
    },
    httpStatus: overrides.httpStatus ?? 200,
    responseHeaders: overrides.responseHeaders ?? { 'X-Correlation-Id': 'corr_1' },
    responseBody: overrides.responseBody ?? { finalStatus: 'SUCCESS', orderId: 'ORD-001' },
    correlationId: overrides.correlationId ?? 'corr_1',
    businessKey: overrides.businessKey ?? 'ORD-001',
    instanceId: overrides.instanceId ?? `inst_${overrides.executionId}`,
    latencyMs: overrides.latencyMs ?? 45,
    externalTraffic: overrides.externalTraffic ?? [],
    simulationResult: overrides.simulationResult,
    validationErrors: overrides.validationErrors,
    crashAtNode: overrides.crashAtNode,
    scenarioMeta: overrides.scenarioMeta,
  };
}

test('ExecutionHistoryStore records, deduplicates, sorts live merges, and protects pinned entries on LRU cap', () => {
  // Constructor enforces minimum cap of 20 unpinned entries
  const store = new ExecutionHistoryStore(20);

  // Pin 2 early entries
  const pinned1 = store.record(makeExec({ executionId: 'pin_1', timestamp: '2026-12-07T08:00:00.000Z' }), {
    pinned: true,
    label: 'Baseline OK',
  });
  const pinned2 = store.record(makeExec({ executionId: 'pin_2', timestamp: '2026-12-07T08:01:00.000Z' }), {
    pinned: true,
    label: 'Regression Bug',
  });

  // Add 25 unpinned entries -> cap should evict oldest 5 unpinned while preserving both pinned entries
  for (let i = 1; i <= 25; i += 1) {
    store.record(
      makeExec({
        executionId: `run_${i}`,
        timestamp: `2026-12-07T09:${String(i).padStart(2, '0')}:00.000Z`,
      })
    );
  }

  assert.equal(store.size(), 22);
  assert.ok(store.getById(pinned1.executionId)?.pinned);
  assert.ok(store.getById(pinned2.executionId)?.pinned);
  assert.equal(store.getById('run_1'), undefined);
  assert.ok(store.getById('run_25'));

  // Clear unpinned should leave only the 2 pinned entries
  const cleared = store.clearUnpinned();
  assert.equal(cleared, 20);
  assert.equal(store.size(), 2);

  // Merge external live-server executions with deduplication
  const merged = store.mergeExternalExecutions([
    makeExec({ executionId: 'live_2', timestamp: '2026-12-07T11:02:00.000Z', origin: 'live-server' }),
    makeExec({ executionId: 'live_1', timestamp: '2026-12-07T11:01:00.000Z', origin: 'live-server' }),
    makeExec({ executionId: 'pin_1', timestamp: '2026-12-07T08:00:00.000Z', origin: 'live-server' }),
  ]);
  assert.equal(merged.length, 2);
  // Newest live entry should sit at top of store
  assert.equal(store.list()[0].executionId, 'live_2');
  assert.equal(store.list()[1].executionId, 'live_1');
});

test('findFirstErrorStepIndex prioritizes SpEL error -> FA/UN -> compensation -> last step', () => {
  const store = new ExecutionHistoryStore();

  const spelSim: SimulationResult = {
    rootMachineName: 'OrderFlow',
    finalStatus: 'FA',
    steps: [
      makeStep({ stepNumber: 1, nodeId: 'StepA', status: 'SU' }),
      makeStep({
        stepNumber: 2,
        nodeId: 'StepB',
        status: 'SU',
        spelErrors: [
          {
            stepNumber: 2,
            machineName: 'OrderFlow',
            nodeId: 'StepB',
            nodeName: 'StepB',
            scope: 'Input',
            path: 'Input[0].amt',
            expression: '$.[amt].foo()',
            message: 'Unknown method foo()',
          },
        ],
      }),
      makeStep({ stepNumber: 3, nodeId: 'StepC', status: 'FA' }),
    ],
    finalContext: {},
    visitedByMachine: {},
    compensatedStates: [],
    allCompensatedStates: [],
    spelErrors: [
      {
        stepNumber: 2,
        machineName: 'OrderFlow',
        nodeId: 'StepB',
        nodeName: 'StepB',
        scope: 'Input',
        path: 'Input[0].amt',
        expression: '$.[amt].foo()',
        message: 'Unknown method foo()',
      },
    ],
  };

  const entrySpel = store.record(makeExec({ executionId: 'e_spel', simulationResult: spelSim }));
  assert.equal(findFirstErrorStepIndex(entrySpel), 1);

  const failSim: SimulationResult = {
    rootMachineName: 'OrderFlow',
    finalStatus: 'FA',
    steps: [
      makeStep({ stepNumber: 1, nodeId: 'StepA', status: 'SU' }),
      makeStep({ stepNumber: 2, nodeId: 'StepB', status: 'FA' }),
      makeStep({ stepNumber: 3, nodeId: 'CompA', phase: 'compensation', status: 'COMPENSATED' }),
    ],
    finalContext: {},
    visitedByMachine: {},
    compensatedStates: ['StepA'],
    allCompensatedStates: ['StepA'],
  };
  const entryFail = store.record(makeExec({ executionId: 'e_fail', simulationResult: failSim }));
  assert.equal(findFirstErrorStepIndex(entryFail), 1);

  // Gateway-halted entry without simulationResult returns null
  const entryGateway = store.record(
    makeExec({ executionId: 'e_gw', httpStatus: 400, simulationResult: undefined })
  );
  assert.equal(findFirstErrorStepIndex(entryGateway), null);
  assert.equal(entryGateway.hasError, true);
  assert.equal(entryGateway.hasSimulationTrace, false);
});

test('exportSnapshot, parseAndValidateHistorySnapshot, and importSnapshot handle merge, replace, and project mismatch warning', () => {
  const store = new ExecutionHistoryStore();
  store.record(
    makeExec({ executionId: 'ex_1', timestamp: '2026-12-07T10:00:00.000Z' }),
    { label: 'Run 1', pinned: true }
  );
  store.record(makeExec({ executionId: 'ex_2', timestamp: '2026-12-07T10:05:00.000Z' }));

  const snap = store.exportSnapshot({
    projectId: 'proj-alpha',
    projectName: 'Alpha Feature',
    sourceLabel: 'alpha',
  });
  const jsonText = JSON.stringify(snap);

  // Same project validates cleanly with no warning
  const okSame = parseAndValidateHistorySnapshot(jsonText, 'proj-alpha');
  assert.equal(okSame.ok, true);
  assert.equal(okSame.warning, undefined);
  assert.equal(okSame.snapshot?.entries.length, 2);

  // Different project yields a cross-project warning
  const okDiff = parseAndValidateHistorySnapshot(jsonText, 'proj-beta');
  assert.equal(okDiff.ok, true);
  assert.ok(okDiff.warning && okDiff.warning.includes('proj-alpha'));

  // Invalid schemaVersion fails validation
  const badVer = parseAndValidateHistorySnapshot(
    JSON.stringify({ schemaVersion: 99, entries: [] }),
    'proj-alpha'
  );
  assert.equal(badVer.ok, false);

  // Merge import into another store preserves existing + adds missing
  const store2 = new ExecutionHistoryStore();
  store2.record(makeExec({ executionId: 'ex_2', timestamp: '2026-12-07T10:05:00.000Z' }));
  store2.record(makeExec({ executionId: 'ex_3', timestamp: '2026-12-07T10:10:00.000Z' }));

  const mergeRes = store2.importSnapshot(okSame.snapshot!, 'merge');
  assert.equal(mergeRes.added, 1);
  assert.equal(mergeRes.updated, 1);
  assert.equal(mergeRes.total, 3);

  // Replace import replaces completely
  const replaceRes = store2.importSnapshot(okSame.snapshot!, 'replace');
  assert.equal(replaceRes.added, 2);
  assert.equal(replaceRes.total, 2);
});

test('computeStructuredDiff and computeExecutionDiff detect payload, response, external call, and first step divergence', () => {
  const diff = computeStructuredDiff(
    { amount: 100, nested: { currency: 'TWD', channel: 'WEB' }, obsolete: true },
    { amount: 250, nested: { currency: 'TWD', channel: 'APP' }, extra: 'new' }
  );
  const byPath = new Map(diff.map((d) => [d.path, d]));
  assert.equal(byPath.get('amount')?.kind, 'changed');
  assert.equal(byPath.get('nested.currency')?.kind, 'unchanged');
  assert.equal(byPath.get('nested.channel')?.kind, 'changed');
  assert.equal(byPath.get('obsolete')?.kind, 'removed');
  assert.equal(byPath.get('extra')?.kind, 'added');

  const callOk: TrafficLogEntry = {
    id: 't1',
    timestamp: '2026-12-07T10:00:00.000Z',
    origin: 'saga-internal',
    opId: 'debitCore',
    method: 'POST',
    path: '/core/debit',
    sagaStateName: 'DebitCore',
    requestHeaders: {},
    requestBody: { amount: 100 },
    responseStatus: 200,
    responseBody: { status: 0 },
    matchedRuleIndex: 0,
    latencyMs: 10,
  };
  const callFail: TrafficLogEntry = {
    ...callOk,
    id: 't2',
    responseStatus: 500,
    responseBody: { status: 99, error: 'INSUFFICIENT' },
    matchedRuleIndex: 2,
    latencyMs: 35,
  };

  const store = new ExecutionHistoryStore();
  const baseEntry = store.record(
    makeExec({
      executionId: 'base_run',
      httpStatus: 200,
      latencyMs: 40,
      request: { pathParams: {}, queryParams: {}, headers: {}, body: { amount: 100 } },
      responseBody: { finalStatus: 'SUCCESS' },
      externalTraffic: [callOk],
      simulationResult: {
        rootMachineName: 'OrderFlow',
        finalStatus: 'SU',
        steps: [
          makeStep({ stepNumber: 1, nodeId: 'Validate', status: 'SU' }),
          makeStep({ stepNumber: 2, nodeId: 'DebitCore', status: 'SU', httpStatus: 200 }),
          makeStep({ stepNumber: 3, nodeId: 'EndOk', nodeType: 'Succeed', status: 'SU' }),
        ],
        finalContext: { finalStatus: 'SUCCESS', balance: 900 },
        visitedByMachine: {},
        compensatedStates: [],
        allCompensatedStates: [],
      },
    })
  );

  const targetEntry = store.record(
    makeExec({
      executionId: 'target_run',
      httpStatus: 500,
      latencyMs: 95,
      request: { pathParams: {}, queryParams: {}, headers: {}, body: { amount: 99999 } },
      responseBody: { finalStatus: 'ROLLED_BACK' },
      externalTraffic: [callFail],
      simulationResult: {
        rootMachineName: 'OrderFlow',
        finalStatus: 'FA',
        steps: [
          makeStep({ stepNumber: 1, nodeId: 'Validate', status: 'SU' }),
          makeStep({ stepNumber: 2, nodeId: 'DebitCore', status: 'FA', httpStatus: 500 }),
          makeStep({ stepNumber: 3, nodeId: 'CompValidate', phase: 'compensation', status: 'COMPENSATED' }),
        ],
        finalContext: { finalStatus: 'ROLLED_BACK', balance: 1000 },
        visitedByMachine: {},
        compensatedStates: ['Validate'],
        allCompensatedStates: ['Validate'],
      },
    })
  );

  const report = computeExecutionDiff(baseEntry, targetEntry);
  assert.equal(report.metrics.httpStatusChanged, true);
  assert.equal(report.metrics.finalStatusChanged, true);
  assert.equal(report.metrics.latencyDeltaMs, 55);
  assert.equal(report.firstDivergenceIndex, 1);
  assert.equal(report.stepRows[0].status, 'same');
  assert.equal(report.stepRows[1].isFirstDivergence, true);
  assert.equal(report.stepRows[1].status, 'modified');
  assert.equal(report.stepRows[2].status, 'diverged');
  assert.equal(report.externalCallRows[0].status, 'changed');
  assert.ok(report.requestBodyDiff.some((d) => d.path === 'amount' && d.kind === 'changed'));
  assert.ok(report.finalContextDiff.some((d) => d.path === 'balance' && d.kind === 'changed'));
});

test('ProjectSimulatorSession automatically records Entry API and Scenario executions into executionHistory', async () => {
  const session = new ProjectSimulatorSession(
    [
      {
        path: 'statelang/simple_flow.yaml',
        content: `
Name: SimpleFlow
Comment: Minimal test flow
StartState: DoWork
States:
  DoWork:
    Type: ServiceTask
    ServiceName: workerSvc
    ServiceMethod: run
    Input:
      - businessKey: "$.[businessKey]"
    Status:
      "#root['ok'] == true": SU
    Next: EndOk
  EndOk:
    Type: Succeed
`,
      },
    ],
    { sourceLabel: 'simple-history-test' }
  );
  session.setCustomBeanStub('workerSvc', 'run', { ok: true });

  const op = session.getEffectiveEntryOps()[0];
  assert.ok(op, 'Expected synthesized direct entry op');

  const res = await session.executeEntry({
    op,
    pathParams: {},
    queryParams: {},
    headers: { 'Content-Type': 'application/json' },
    body: { businessKey: 'BK-HIST-01' },
    origin: 'entry-api',
  });

  assert.equal(session.executionHistory.size(), 1);
  const recorded = session.executionHistory.getById(res.executionId);
  assert.ok(recorded);
  assert.equal(recorded.origin, 'entry-api');
  assert.equal(recorded.execution.businessKey, 'BK-HIST-01');
  assert.equal(recorded.hasSimulationTrace, true);
  assert.ok(buildProjectHistoryStorageKey(session.bundle.feature.id, session.bundle.sourceLabel).length > 0);
});
