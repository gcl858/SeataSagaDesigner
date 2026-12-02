import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ProjectSimulatorSession } from './projectSession';
import type { VirtualProjectFile } from './types';

function readDirectoryRecursive(dir: string, baseDir = dir): VirtualProjectFile[] {
  const files: VirtualProjectFile[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...readDirectoryRecursive(full, baseDir));
    } else if (entry.isFile()) {
      files.push({
        path: path.relative(baseDir, full).replace(/\\/g, '/'),
        content: fs.readFileSync(full, 'utf8'),
      });
    }
  }
  return files;
}

const OMNI_DIR = path.join(process.cwd(), 'examples', 'features', 'omni-cash-transaction');

test('loads omni-cash-transaction cleanly with zero contract errors and runs ALL scenarios.yaml tests', async () => {
  const files = readDirectoryRecursive(OMNI_DIR);
  const session = new ProjectSimulatorSession(files, { sourceLabel: 'omni-cash-transaction' });
  session.mockServer.simulateDelayEnabled = false;

  // Verify discovery counts
  assert.equal(session.bundle.feature.id, 'omni-cash-transaction');
  assert.equal(session.bundle.internalOps.length, 2);
  assert.equal(session.bundle.externalOps.length, 6);
  assert.equal(session.bundle.stateLangs.length, 3);
  assert.equal(session.bundle.rootMachineName, 'omni_cash_transaction');
  assert.ok(session.pluginLoadResult.registeredBeans.includes('omniCashBusinessRuleValidator'));

  // Cross-file contract validation must have 0 errors
  const report = session.validateContracts();
  assert.equal(report.errorCount, 0, JSON.stringify(report.issues, null, 2));

  // Execute the entire scenarios.yaml suite (20+ scenarios covering A1-A5, U1-U3, B1-B10, P1, P5, VAL, U3_FOUR_EYES)
  assert.ok(session.scenarios.length >= 18);
  const matrix = await session.runAllScenarios();
  const failedDetails = matrix.runs
    .filter((r) => !r.passed)
    .map((r) => ({
      id: r.scenarioId,
      steps: r.steps
        .filter((s) => !s.passed)
        .map((s) => ({
          stepId: s.stepId,
          error: s.error,
          failedAsserts: s.assertions.filter((a) => !a.passed),
          body: s.responseBody,
        })),
    }));

  assert.equal(
    matrix.failed,
    0,
    `Failed scenarios:\n${JSON.stringify(failedDetails, null, 2)}`
  );
  assert.equal(matrix.passed, session.scenarios.length);
  assert.ok(matrix.coverage.coveredNodes > 0);
});

test('supports Crash Injection + Compensate Recovery on omni-cash-transaction', async () => {
  const files = readDirectoryRecursive(OMNI_DIR);
  const session = new ProjectSimulatorSession(files, { sourceLabel: 'omni-cash-transaction' });
  session.mockServer.simulateDelayEnabled = false;

  const entryOp = session.bundle.internalOps.find((o) => o.opId === 'executeOmniRepayment')!;
  const res = await session.executeEntry({
    op: entryOp,
    pathParams: { creditcardid: '5234567890123456' },
    body: {
      partyId: 'A123456789',
      branchCode: '070',
      transactionDate: '20260805',
      transactionDateTime: '15061655',
      postingDayType: 'A',
      postingDate: '20260805',
      paymentSourceCode: '2500P',
      operationType: 'A',
      amount: '0000010000',
      sequenceNumber: 'CRASHSEQ00000001',
      originalSequenceNumber: null,
    },
    crashAtNode: 'repayment_cash_deposit::CallCreditCardForward',
  });

  assert.equal(res.httpStatus, 500);
  assert.equal((res.responseBody as Record<string, unknown>).finalStatus, 'OUTCOME_UNKNOWN');
  assert.ok(res.instanceId);

  // Query API should report 409 OUTCOME_UNKNOWN while crashed
  const queryOp = session.bundle.internalOps.find((o) => o.opId === 'queryOmniRepaymentStatus')!;
  const qRes = await session.executeEntry({
    op: queryOp,
    pathParams: { creditcardid: '5234567890123456', sequenceNumber: 'CRASHSEQ00000001' },
  });
  assert.equal(qRes.httpStatus, 409);

  // Trigger manual Compensate recovery -> unwinds CallCoreForward via RollbackCore
  const recovered = await session.recoverInstance(res.instanceId!, 'compensate');
  assert.equal(recovered.instance.compensationStatus, 'SU');
  assert.ok(recovered.simulationResult.compensatedStates.includes('RollbackCore'));
});

test('works generically on a brand-new minimal feature with NO feature.yaml, NO .mock.js, and NO scenarios.yaml', async () => {
  const minimalFiles: VirtualProjectFile[] = [
    {
      path: 'mini-order/specs/internal/order_api.yaml',
      content: `
openapi: 3.0.3
info:
  title: Mini Order API
  version: 1.0.0
paths:
  /orders/create:
    post:
      operationId: createOrder
      x-workflow-id: mini_order_flow
      x-business-key-field: orderId
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [orderId, sku]
              properties:
                orderId:
                  type: string
                  example: ORD-10001
                sku:
                  type: string
                  example: SKU-OK
      responses:
        '200':
          description: OK
`,
    },
    {
      path: 'mini-order/specs/external/inventory_api.yaml',
      content: `
openapi: 3.0.3
info:
  title: Inventory Host
  version: 1.0.0
paths:
  /inventory/reserve:
    post:
      operationId: reserveInventory
      x-mock-rules:
        - when: "#root['sku'] == 'SKU-OUT'"
          httpcode: 200
          body:
            status: 1
            reason: OUT_OF_STOCK
        - when: "true"
          httpcode: 200
          body:
            status: 0
            reserved: true
      responses:
        '200':
          description: OK
`,
    },
    {
      path: 'mini-order/statelang/mini_order_flow.saga.yaml',
      content: `
Name: mini_order_flow
StartState: ReserveStock
Version: '1.0.0'
States:
  ReserveStock:
    Type: ServiceTask
    ServiceName: myOpenApiService
    ServiceMethod: callOpenApi
    Input:
      - callApiViaOpenAPI
      - 'specs/external/inventory_api.yaml#reserveInventory'
      - orderId: '$.[orderId]'
        sku: '$.[sku]'
    Output:
      invResult: '$.#root'
    Next: CheckStock
  CheckStock:
    Type: Choice
    Choices:
      - Expression: "[invResult]?.get('status') == 0"
        Next: MarkOk
    Default: MarkRejected
  MarkOk:
    Type: ServiceTask
    ServiceName: sagaInject
    ServiceMethod: apply
    Input:
      - finalStatus: ORDER_CONFIRMED
        status: 0
    Output:
      finalStatus: '$.[finalStatus]'
      status: '$.[status]'
    Next: Done
  MarkRejected:
    Type: ServiceTask
    ServiceName: sagaInject
    ServiceMethod: apply
    Input:
      - finalStatus: OUT_OF_STOCK
        status: 1
    Output:
      finalStatus: '$.[finalStatus]'
      status: '$.[status]'
    Next: Done
  Done:
    Type: Succeed
`,
    },
  ];

  const session = new ProjectSimulatorSession(minimalFiles);
  session.mockServer.simulateDelayEnabled = false;

  // Auto-synthesized scenarios should include AUTO_HAPPY + sentinel SKU-OUT!
  assert.equal(session.bundle.feature.id, 'mini-order');
  assert.ok(session.scenarios.length >= 2);
  assert.ok(session.scenarios.some((s) => s.source === 'synthesized-sentinel'));

  const op = session.bundle.internalOps[0];
  const okRes = await session.executeEntry({
    op,
    body: { orderId: 'ORD-001', sku: 'SKU-OK' },
  });
  assert.equal(okRes.httpStatus, 200);
  assert.equal((okRes.responseBody as Record<string, unknown>).finalStatus, 'ORDER_CONFIRMED');
  assert.equal(okRes.externalTraffic.length, 1);

  const outRes = await session.executeEntry({
    op,
    body: { orderId: 'ORD-002', sku: 'SKU-OUT' },
  });
  assert.equal(outRes.httpStatus, 200);
  assert.equal((outRes.responseBody as Record<string, unknown>).finalStatus, 'OUT_OF_STOCK');
});
