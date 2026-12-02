import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evalSpel,
  evalSpelBoolean,
  explainSpel,
  inspectSpelRule,
  matchesSeataException,
  renderSpelTemplate,
} from './spelEngine';

test('evaluates SpringEL keyword operators (and/or/not/matches) and Seata shorthand', () => {
  assert.equal(
    evalSpelBoolean("#root['amount'] == '0000000002' or #root['amount'] == '0000000003'", {
      amount: '0000000003',
    }),
    true
  );
  assert.equal(
    evalSpelBoolean("[coreResult]?.get('status') == 0 && [operationType] == 'A'", {
      coreResult: { status: 0 },
      operationType: 'A',
    }),
    true
  );
  assert.equal(
    evalSpelBoolean("[partyId] matches '^[A-Z][0-9]{9}$'", { partyId: 'A123456789' }),
    true
  );
  assert.equal(
    evalSpel("$.[finalStatus] ?: 'ROLLBACK_FAILED'", { finalStatus: '' }),
    'ROLLBACK_FAILED'
  );
  assert.equal(
    evalSpel("$.[finalStatus] ?: 'ROLLBACK_FAILED'", { finalStatus: 'SUCCESS' }),
    'SUCCESS'
  );
});

test('renders nested ${...} templates with #root, #headers, #attempt variables', () => {
  const rendered = renderSpelTemplate(
    {
      track_id: "core_${#root['sequenceNumber']}",
      attempt: '${#attempt}',
      channel: "${#headers['x-channel']}",
    },
    { sequenceNumber: 'SEQ001' },
    { attempt: 2, headers: { 'X-Channel': 'BRANCH' } }
  ) as Record<string, unknown>;

  assert.equal(rendered.track_id, 'core_SEQ001');
  assert.equal(rendered.attempt, 2);
  assert.equal(rendered.channel, 'BRANCH');
});

test('blocks unsafe SpEL constructs (T(...), new, @bean, __proto__)', () => {
  assert.throws(() => evalSpel("T(java.lang.Runtime).getRuntime()", {}));
  assert.throws(() => evalSpel("new java.lang.String('x')", {}));
  assert.throws(() => evalSpel('@myBean.run()', {}));
  assert.throws(() => evalSpel("#root['__proto__']", {}));
});

test('inspects SpEL AST and extracts equality sentinels + produces explain tree', () => {
  const insp = inspectSpelRule("#root['amount'] == '0000000001'");
  assert.equal(insp.valid, true);
  assert.equal(insp.isAlwaysTrue, false);
  assert.deepEqual(insp.sentinels, { amount: '0000000001' });

  const explained = explainSpel("#root['amount'] == '0000000002' or #root['amount'] == '0000000003'", {
    amount: '0000000002',
  });
  assert.equal(explained.booleanValue, true);
  assert.equal(explained.trace.nodeType, 'Binary');
  assert.ok((explained.trace.children?.length ?? 0) >= 1);

  assert.equal(matchesSeataException('$Exception{java.lang.Throwable}', new Error('boom')), true);
});
