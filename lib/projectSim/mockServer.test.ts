import test from 'node:test';
import assert from 'node:assert/strict';
import { loadProjectBundle } from './projectLoader';
import { VirtualMockServer } from './mockServer';

const SAMPLE_SPEC = `
openapi: 3.0.3
info:
  title: Sample Host API
  version: 1.0.0
paths:
  /Host/{id}/Pay:
    post:
      operationId: hostPay
      x-mock-rules-include: ./_mocks/hostPay.rules.yaml
      parameters:
        - name: id
          in: path
          required: true
          schema:
            type: string
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [amount, seq]
              properties:
                amount:
                  type: string
                  pattern: '^[0-9]+$'
                seq:
                  type: string
      responses:
        '200':
          description: OK
`;

const SAMPLE_RULES = `
- name: Reject 999
  when: "#root['amount'] == '999'"
  httpcode: 200
  body:
    status: 1
    code: E999
- name: Catch all
  when: "true"
  httpcode: 200
  body:
    status: 0
    track: "ok_\${#root['seq']}_\${#attempt}"
`;

test('VirtualMockServer enforces 4-tier priority, STRICT validation, Dry-Run, and live rule edits', async () => {
  const bundle = loadProjectBundle([
    { path: 'specs/external/host.yaml', content: SAMPLE_SPEC },
    { path: 'specs/external/_mocks/hostPay.rules.yaml', content: SAMPLE_RULES },
  ]);

  const mock = new VirtualMockServer(bundle.externalOps, { validationMode: 'WARN' });
  mock.simulateDelayEnabled = false;

  // Tier 3: normal SpEL rule chain + #attempt increment
  const r1 = await mock.execute('hostPay', {
    method: 'POST',
    path: '/Host/C1/Pay',
    pathParams: { id: 'C1' },
    body: { amount: '100', seq: 'S1' },
  });
  assert.equal(r1.status, 200);
  assert.equal(r1.matchedRuleIndex, 1);
  assert.deepEqual(r1.body, { status: 0, track: 'ok_S1_1' });

  // Tier 3 sentinel match
  const r2 = await mock.execute('hostPay', {
    method: 'POST',
    path: '/Host/C1/Pay',
    pathParams: { id: 'C1' },
    body: { amount: '999', seq: 'S2' },
  });
  assert.equal(r2.matchedRuleIndex, 0);
  assert.equal((r2.body as Record<string, unknown>).code, 'E999');

  // Tier 2: Per-request override
  const r3 = await mock.execute('hostPay', {
    method: 'POST',
    path: '/Host/C1/Pay',
    pathParams: { id: 'C1' },
    headers: { 'X-Mock-Scenario': 'http:503' },
    body: { amount: '100', seq: 'S3' },
  });
  assert.equal(r3.status, 503);
  assert.equal(r3.overrideApplied, 'http:503');

  // Tier 1: Global chaos override takes precedence
  mock.setChaosOverride({ key: '*', mode: 'FORCE_HTTP', httpCode: 500 });
  const r4 = await mock.execute('hostPay', {
    method: 'POST',
    path: '/Host/C1/Pay',
    pathParams: { id: 'C1' },
    body: { amount: '100', seq: 'S4' },
  });
  assert.equal(r4.status, 500);
  mock.clearAllChaosOverrides();

  // STRICT OpenAPI validation returns 422 on pattern violation
  mock.setValidationMode('STRICT');
  const r5 = await mock.execute('hostPay', {
    method: 'POST',
    path: '/Host/C1/Pay',
    pathParams: { id: 'C1' },
    body: { amount: 'NOT_A_NUMBER', seq: 'S5' },
  });
  assert.equal(r5.status, 422);
  mock.setValidationMode('WARN');

  // Dry-Run does not mutate logs
  const logsBefore = mock.getLogs().length;
  const dry = mock.dryRun('hostPay', { amount: '999', seq: 'S6' }, { pathParams: { id: 'C1' } });
  assert.equal(dry.winningIndex, 0);
  assert.equal(dry.results[0].status, 'MATCHED');
  assert.equal(mock.getLogs().length, logsBefore);
});
