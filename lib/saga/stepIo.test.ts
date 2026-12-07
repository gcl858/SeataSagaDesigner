import test from 'node:test';
import assert from 'node:assert/strict';
import type { SimulationResult, SimulationStep } from './types';
import type { TrafficLogEntry } from '../projectSim/types';
import {
  buildTraceIoExportPayload,
  computeJsonStats,
  computeTimelineFilterCounts,
  formatJsonPath,
  formatSeataSpelPath,
  matchesTimelineFilter,
  resolveStepIoPayloads,
  searchJsonTree,
} from './stepIo';

function makeBaseStep(overrides: Partial<SimulationStep>): SimulationStep {
  return {
    stepNumber: 1,
    nodeId: 'Node1',
    machineName: 'omni_cash_transaction',
    targetNodeId: 'Node1',
    nodeName: 'Node1',
    nodeType: 'ServiceTask',
    phase: 'forward',
    status: 'SU',
    detail: 'Executed step',
    detailEn: 'Executed step',
    callStack: [{ machineName: 'omni_cash_transaction' }],
    contextBefore: { amount: 1000, sequenceNumber: 'SEQ001' },
    contextSnapshot: { amount: 1000, sequenceNumber: 'SEQ001', coreResult: { status: 0 } },
    contextDiff: [{ key: 'coreResult', kind: 'added', after: { status: 0 } }],
    ...overrides,
  };
}

test('resolveStepIoPayloads produces rich Input & Output lenses for ServiceTask with HTTP traffic', () => {
  const trafficLog: TrafficLogEntry = {
    id: 'tr_1',
    timestamp: '2026-12-07T07:00:00.000Z',
    method: 'POST',
    path: '/api/core/debit',
    opId: 'coreDebit',
    origin: 'saga-internal',
    requestHeaders: { 'Content-Type': 'application/json' },
    requestBody: { amount: 1000, seq: 'SEQ001' },
    responseStatus: 200,
    responseBody: { status: 0, txId: 'TX-99' },
    matchedRuleIndex: 0,
    matchedRuleName: 'Happy Path',
    latencyMs: 12,
    sagaMachineName: 'omni_cash_transaction',
    sagaStateName: 'CallCoreForward',
  };

  const step = makeBaseStep({
    nodeName: 'CallCoreForward',
    serviceName: 'myOpenApiService',
    serviceMethod: 'callOpenApi',
    resolvedInput: ['core.yaml#coreDebit', { amount: 1000 }],
    rawResult: { status: 0, txId: 'TX-99' },
    inputTemplate: ['core.yaml#coreDebit', { amount: '$.[amount]' }],
    outputTemplate: { coreResult: '$.#root' },
    mappedOutput: { coreResult: { status: 0, txId: 'TX-99' } },
    trafficLogId: 'tr_1',
    externalOpId: 'coreDebit',
    httpStatus: 200,
  });

  const resolved = resolveStepIoPayloads(step, [trafficLog]);
  assert.equal(resolved.summary.hasHttpCall, true);
  assert.equal(resolved.summary.hasMappedOutput, true);
  assert.equal(resolved.summary.hasInputTemplate, true);
  assert.equal(resolved.summary.hasOutputTemplate, true);

  assert.deepEqual(
    resolved.inputLenses.map((l) => l.id),
    ['resolved-input', 'http-request', 'input-template', 'context-before']
  );
  assert.deepEqual(
    resolved.outputLenses.map((l) => l.id),
    ['raw-result', 'mapped-output', 'http-response', 'output-template', 'context-after']
  );

  const httpReq = resolved.inputLenses.find((l) => l.id === 'http-request');
  assert.deepEqual((httpReq?.data as Record<string, unknown>).body, { amount: 1000, seq: 'SEQ001' });

  const httpRes = resolved.outputLenses.find((l) => l.id === 'http-response');
  assert.equal((httpRes?.data as Record<string, unknown>).httpStatus, 200);
});

test('resolveStepIoPayloads handles StartState, Choice, CompensationTrigger, SubStateMachine, Succeed, and Fail', () => {
  // 1. StartState (even without resolvedInput/rawResult, backward-compatible)
  const startRes = resolveStepIoPayloads(
    makeBaseStep({
      nodeType: 'StartState',
      nodeName: 'Start',
      contextBefore: { orderId: 'ORD-1' },
      contextSnapshot: { orderId: 'ORD-1' },
      contextDiff: [],
    })
  );
  assert.deepEqual(startRes.inputLenses[0].data, { orderId: 'ORD-1' });
  assert.deepEqual(startRes.outputLenses[0].data, { orderId: 'ORD-1' });

  // 2. Choice
  const choiceRes = resolveStepIoPayloads(
    makeBaseStep({
      nodeType: 'Choice',
      nodeName: 'CheckAmount',
      choiceEvaluations: [
        {
          edgeId: 'e1',
          target: 'HighValuePath',
          expression: '[amount] > 500',
          matched: true,
          clauses: [
            {
              expression: '[amount] > 500',
              result: true,
              resolvedOperands: [{ token: 'amount', value: 1000 }],
            },
          ],
        },
        {
          edgeId: 'e2',
          target: 'NormalPath',
          isDefault: true,
          matched: false,
          clauses: [],
        },
      ],
    })
  );
  assert.equal(choiceRes.inputLenses[0].id, 'choice-operands');
  assert.deepEqual(choiceRes.inputLenses[0].data, { amount: 1000 });
  const decision = choiceRes.outputLenses[0].data as Record<string, unknown>;
  assert.equal(decision.decision, 'MATCHED');
  assert.equal(decision.targetState, 'HighValuePath');

  // 3. CompensationTrigger
  const compTrigRes = resolveStepIoPayloads(
    makeBaseStep({
      nodeType: 'CompensationTrigger',
      nodeName: 'TriggerComp',
      phase: 'compensation',
      status: 'COMPENSATED',
      compensationStackSnapshot: [
        {
          id: 'c1',
          machineName: 'omni_cash_transaction',
          sourceNodeId: 'A',
          sourceNodeName: 'CallCore',
          compNodeId: 'CompA',
          compNodeName: 'RollbackCore',
          state: 'registered',
        },
      ],
    })
  );
  assert.equal(compTrigRes.inputLenses[0].id, 'comp-stack');
  assert.equal((compTrigRes.outputLenses[0].data as Record<string, unknown>).unwindCount, 1);

  // 4. SubStateMachine
  const subRes = resolveStepIoPayloads(
    makeBaseStep({
      nodeType: 'SubStateMachine',
      nodeName: 'RunDeposit',
      resolvedInput: [{ amount: 1000 }],
      rawResult: { depositDone: true },
    })
  );
  assert.deepEqual(subRes.inputLenses[0].data, [{ amount: 1000 }]);
  assert.deepEqual(subRes.outputLenses[0].data, { depositDone: true });

  // 5. Succeed & Fail
  const succRes = resolveStepIoPayloads(
    makeBaseStep({ nodeType: 'Succeed', nodeName: 'Done', phase: 'terminal', status: 'SU' })
  );
  assert.equal((succRes.outputLenses[0].data as Record<string, unknown>).finalStatus, 'SU');

  const failRes = resolveStepIoPayloads(
    makeBaseStep({ nodeType: 'Fail', nodeName: 'Failed', phase: 'terminal', status: 'FA' })
  );
  assert.equal((failRes.outputLenses[0].data as Record<string, unknown>).finalStatus, 'FA');
});

test('searchJsonTree locates nested keys and values and marks ancestor paths', () => {
  const payload = {
    request: {
      customer: {
        partyId: 'A123456789',
        tier: 'GOLD',
      },
      items: [{ sku: 'SKU-01', price: 250 }],
    },
  };

  const hitByValue = searchJsonTree(payload, 'a12345');
  assert.equal(hitByValue.matchCount, 1);
  assert.ok(hitByValue.matchedPaths.has('$.request.customer.partyId'));
  assert.ok(hitByValue.ancestorPaths.has('$'));
  assert.ok(hitByValue.ancestorPaths.has('$.request'));
  assert.ok(hitByValue.ancestorPaths.has('$.request.customer'));

  const hitByArrayItem = searchJsonTree(payload, 'SKU-01');
  assert.ok(hitByArrayItem.matchedPaths.has('$.request.items[0].sku'));
  assert.ok(hitByArrayItem.ancestorPaths.has('$.request.items'));
  assert.ok(hitByArrayItem.ancestorPaths.has('$.request.items[0]'));
});

test('formatJsonPath, formatSeataSpelPath, computeJsonStats, and timeline filters work deterministically', () => {
  assert.equal(formatJsonPath(['workflowdata', 'items', 0, 'order-id']), '$.workflowdata.items[0]["order-id"]');
  assert.equal(formatSeataSpelPath(['workflowdata', 'items', 0, 'amount']), '$.[workflowdata].[items][0].[amount]');

  const stats = computeJsonStats({ a: 1, b: 2 }, false);
  assert.equal(stats.summaryLabel, '2 keys');
  assert.ok(stats.bytes > 0);

  const steps: SimulationStep[] = [
    makeBaseStep({ stepNumber: 1, nodeType: 'StartState', contextDiff: [] }),
    makeBaseStep({ stepNumber: 2, externalOpId: 'op1', httpStatus: 200 }),
    makeBaseStep({ stepNumber: 3, phase: 'compensation', status: 'COMPENSATED', contextDiff: [] }),
    makeBaseStep({ stepNumber: 4, nodeType: 'Fail', phase: 'terminal', status: 'FA', contextDiff: [] }),
  ];

  const counts = computeTimelineFilterCounts(steps);
  assert.deepEqual(counts, {
    all: 4,
    http: 1,
    changed: 1,
    compensation: 1,
    errors: 1,
  });
  assert.equal(matchesTimelineFilter(steps[1], 'http'), true);
  assert.equal(matchesTimelineFilter(steps[3], 'errors'), true);

  const simResult: SimulationResult = {
    rootMachineName: 'omni_cash_transaction',
    finalStatus: 'FA',
    steps,
    finalContext: { done: false },
    compensatedStates: ['RollbackCore'],
    allCompensatedStates: [],
    visitedNodeIds: ['Node1'],
    visitedEdgeIds: [],
    visitedByMachine: {},
    breakpointsHit: [],
  };
  const exported = buildTraceIoExportPayload(simResult);
  assert.equal(exported.stepCount, 4);
  assert.equal((exported.steps as unknown[]).length, 4);
});
