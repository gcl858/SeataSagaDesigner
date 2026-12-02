import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateGroovyScriptSafe,
  evaluateSpelExpression,
  evaluateStatusRuleKey,
  resolveSeataTemplateValue,
} from './expressionEngine';
import { makeScopedNodeKey, runSagaSimulation } from './simulator';
import {
  buildDefaultScenariosForWorkspace,
  exportMatrixReportMarkdown,
  exportSingleSimulationMarkdown,
  inferInitialContextFromWorkspace,
  runScenarioMatrix,
} from './simulationScenarios';
import {
  applyImportedBundleToWorkspace,
  parseSeataImportBundle,
} from './batchImport';
import { createWorkspaceFromTemplate } from './subMachines';
import { SAGA_TEMPLATES } from './templates';

function loadOmniCashWorkspace() {
  const baseDir = path.resolve(process.cwd(), 'examples/omni-cash-transaction');
  const filenames = [
    'omni_cash_transaction.saga.yaml',
    'repayment_cash_deposit.saga.yaml',
    'repayment_cash_cancellation.saga.yaml',
  ];
  const files = filenames.map((filename) => ({
    filename,
    content: fs.readFileSync(path.join(baseDir, filename), 'utf8'),
  }));
  const bundle = parseSeataImportBundle(files);
  assert.equal(bundle.errors.length, 0, `Unexpected import errors: ${JSON.stringify(bundle.errors)}`);
  assert.equal(bundle.rootMachineName, 'omni_cash_transaction');
  assert.equal(bundle.machines.length, 3);

  const initialWs = createWorkspaceFromTemplate(SAGA_TEMPLATES[0].json);
  const ws = applyImportedBundleToWorkspace(initialWs, bundle);
  const rootGraph = ws.registry['omni_cash_transaction'];
  assert.ok(rootGraph, 'omni_cash_transaction graph should be registered');
  return { rootGraph, registry: ws.registry };
}

test('expressionEngine evaluates Seata SpEL with ?.get(), &&, ||, parens, Elvis preserving 0, and diagnostics', () => {
  const ctx: Record<string, unknown> = {
    action: 'CASH_CANCELLATION',
    validationResult: { valid: true, status: 0, errorCode: null },
    billLockResult: { status: 0 },
    status: 0,
    finalStatus: 'CANCELLED',
  };

  assert.equal(
    evaluateSpelExpression("[action] == 'CASH_CANCELLATION'", ctx).booleanValue,
    true
  );
  assert.equal(
    evaluateSpelExpression(
      "[validationResult]?.get('valid') == true && ([billLockResult]?.get('status') == 0 || [status] == 2)",
      ctx
    ).booleanValue,
    true
  );

  // Elvis operator MUST preserve numeric 0 (not treat 0 as empty/missing!)
  assert.equal(resolveSeataTemplateValue('$.[status] ?: 1', ctx), 0);
  assert.equal(resolveSeataTemplateValue('$.[missingStatus] ?: 1', ctx), 1);
  assert.equal(
    resolveSeataTemplateValue("$.[finalStatus] ?: 'ROLLBACK_FAILED'", ctx),
    'CANCELLED'
  );
  assert.equal(
    resolveSeataTemplateValue("$.[missingFinal] ?: 'ROLLBACK_FAILED'", ctx),
    'ROLLBACK_FAILED'
  );

  // Status rule evaluation with #root['key'] and $Exception{...}
  assert.equal(
    evaluateStatusRuleKey("#root['status'] == 0", { status: 0 }, ctx),
    true
  );
  assert.equal(
    evaluateStatusRuleKey(
      "#root['errorType'] == 'TIMEOUT'",
      { errorType: 'TIMEOUT' },
      ctx
    ),
    true
  );
  assert.equal(
    evaluateStatusRuleKey(
      '$Exception{java.lang.Throwable}',
      {},
      ctx,
      'java.net.SocketTimeoutException'
    ),
    true
  );

  // Per-clause diagnostics
  const detail = evaluateSpelExpression(
    "[action] == 'CASH_CANCELLATION' && [validationResult]?.get('valid') == false",
    ctx
  );
  assert.equal(detail.booleanValue, false);
  assert.equal(detail.clauses.length, 2);
  assert.equal(detail.clauses[0].result, true);
  assert.equal(detail.clauses[1].result, false);
});

test('evaluateGroovyScriptSafe executes AssembleOutputAndEnd across HTTP 200/202/400/403/409/500', () => {
  const { rootGraph } = loadOmniCashWorkspace();
  const assembleNode = rootGraph.nodes.find((n) => n.name === 'AssembleOutputAndEnd');
  assert.ok(assembleNode?.scriptContent, 'AssembleOutputAndEnd should have Groovy scriptContent');

  const runScript = (ctx: Record<string, unknown>) => {
    const res = evaluateGroovyScriptSafe(assembleNode.scriptContent!, { ctx });
    assert.equal(res.ok, true, `Groovy script failed: ${res.error}`);
    return res.value as Record<string, unknown>;
  };

  const ok200 = runScript({
    operationType: 'A',
    status: 0,
    finalStatus: 'SUCCESS',
    sequenceNumber: 'SEQ-1',
    partyId: 'CUST-1',
    finalMessage: 'should be removed on status 0',
  });
  assert.equal(ok200._finalHttpCode, 200);
  assert.equal(ok200.status, 0);
  assert.equal(ok200.finalStatus, 'SUCCESS');
  assert.equal(ok200.workflow, 'REPAYMENT');
  assert.equal('message' in ok200, false);
  assert.equal('errors' in ok200, false);

  const pending202 = runScript({
    operationType: 'A',
    status: 2,
    finalStatus: 'PENDING_RECONCILIATION',
    finalMessage: 'Pending reconciliation',
  });
  assert.equal(pending202._finalHttpCode, 202);
  assert.equal(pending202.message, 'Pending reconciliation');

  const badReq400 = runScript({
    operationType: 'X',
    status: 1,
    finalStatus: 'REJECTED_VALIDATION',
    finalMessage: 'Invalid payload',
  });
  assert.equal(badReq400._finalHttpCode, 400);

  const forbidden403 = runScript({
    operationType: 'B',
    status: 1,
    finalStatus: 'CANCEL_REJECTED',
    finalMessage: 'Cancel rejected',
  });
  assert.equal(forbidden403._finalHttpCode, 403);
  assert.equal(forbidden403.workflow, 'CANCELLATION');

  const conflict409 = runScript({
    operationType: 'B',
    status: 1,
    finalStatus: 'CANCEL_ROLLBACK_FAILED',
    finalMessage: 'Compensation failed',
  });
  assert.equal(conflict409._finalHttpCode, 409);

  const err500 = runScript({
    operationType: 'B',
    status: 1,
    finalStatus: 'SYSTEM_ERROR',
    finalMessage: 'System error',
  });
  assert.equal(err500._finalHttpCode, 500);
});

test('omni-cash-transaction 3-YAML bundle passes all 12 built-in regression scenarios & reports cross-machine coverage', () => {
  const { rootGraph, registry } = loadOmniCashWorkspace();

  const inferred = inferInitialContextFromWorkspace(rootGraph, registry);
  assert.equal(inferred.operationType, 'A');
  assert.ok(typeof inferred.sequenceNumber === 'string');

  const scenarios = buildDefaultScenariosForWorkspace(rootGraph, registry);
  assert.equal(scenarios.length, 12, 'Expected 12 built-in scenarios for omni_cash_transaction');

  const matrix = runScenarioMatrix(rootGraph, scenarios, registry);
  const failedRuns = matrix.runs.filter((r) => !r.passed);
  assert.equal(
    matrix.failedCount,
    0,
    `Expected 0 failed scenarios, got ${matrix.failedCount}: ${JSON.stringify(
      failedRuns.map((f) => ({
        id: f.scenario.id,
        name: f.scenario.name,
        finalStatus: f.result.finalStatus,
        error: f.result.error,
        workflowdata: f.result.finalContext.workflowdata,
        failedAssertions: f.assertions.filter((a) => !a.passed),
      })),
      null,
      2
    )}`
  );
  assert.equal(matrix.passedCount, 12);

  // Verify coverage tracks all 3 machines
  const machineSummaries = Object.entries(matrix.coverage.byMachine);
  assert.equal(machineSummaries.length, 3);
  for (const [machineName, m] of machineSummaries) {
    assert.ok(m.coveredNodes > 0, `Machine ${machineName} should have covered nodes`);
    const pct = m.totalNodes > 0 ? Math.round((m.coveredNodes / m.totalNodes) * 100) : 0;
    assert.ok(pct > 40, `Machine ${machineName} coverage unexpectedly low: ${pct}%`);
  }

  // Verify Markdown report generation
  const matrixMd = exportMatrixReportMarkdown(matrix);
  assert.ok(matrixMd.includes('omni_cash_transaction'));
  assert.ok(matrixMd.includes('12 / 12'));

  const firstRun = matrix.runs[0];
  const singleMd = exportSingleSimulationMarkdown(
    firstRun.result,
    firstRun.scenario.initialContext,
    firstRun.scenario.scopedOverrides,
    firstRun.scenario.name
  );
  assert.ok(singleMd.includes('AssembleOutputAndEnd'));
});

test('supports child-machine breakpoints and scoped compensation failure simulation', () => {
  const { rootGraph, registry } = loadOmniCashWorkspace();
  const baseInput = inferInitialContextFromWorkspace(rootGraph, registry);

  const bpKey = makeScopedNodeKey('repayment_cash_cancellation', 'CancelCreditCard');
  const compFailKey = makeScopedNodeKey('repayment_cash_cancellation', 'RollbackCancelCore');

  const result = runSagaSimulation(
    rootGraph,
    { ...baseInput, operationType: 'B', originalSequenceNumber: 'SEQ-ORIG-001' },
    {
      [makeScopedNodeKey('repayment_cash_cancellation', 'CancelCreditCard')]: {
        outcome: 'FA',
        mockResult: { status: 1, errorType: 'BUSINESS', message: 'Card host rejected cancel' },
      },
      [compFailKey]: {
        outcome: 'FA',
        mockResult: { status: 1, errorType: 'BUSINESS', message: 'Rollback cancel core failed' },
      },
    },
    {
      subMachineGraphs: registry,
      breakpoints: new Set([bpKey]),
    }
  );

  // Breakpoint hit should be recorded on the child node step
  assert.ok(
    result.breakpointsHit.length > 0,
    `Expected breakpoint to be hit; got ${JSON.stringify(result.breakpointsHit)}`
  );
  const bpStepIndex = result.steps.findIndex(
    (s) => s.machineName === 'repayment_cash_cancellation' && s.nodeName === 'CancelCreditCard'
  );
  assert.ok(bpStepIndex >= 0, 'CancelCreditCard step should exist in trace');
  assert.equal(result.steps[bpStepIndex].hitBreakpoint, true);
  assert.ok(result.breakpointsHit.includes(bpStepIndex));

  // Scoped compensation failure should be reflected in trace & final context (HTTP 409 CANCEL_ROLLBACK_FAILED)
  const rollbackStep = result.steps.find(
    (s) => s.machineName === 'repayment_cash_cancellation' && s.nodeName === 'RollbackCancelCore'
  );
  assert.ok(rollbackStep, 'RollbackCancelCore compensation step should appear in trace');
  assert.equal(rollbackStep.status, 'FA');
  const wf = result.finalContext.workflowdata as Record<string, unknown> | undefined;
  assert.equal(wf?._finalHttpCode, 409);
  assert.equal(wf?.finalStatus, 'CANCEL_ROLLBACK_FAILED');
});
