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

test('blocks unsafe SpEL constructs (unsafe T(...), new, @bean, __proto__)', () => {
  assert.throws(() => evalSpel("T(java.lang.Runtime).getRuntime()", {}));
  assert.throws(() => evalSpel("T(java.lang.System).getenv()", {}));
  assert.throws(() => evalSpel("T(java.lang.ProcessBuilder)", {}));
  assert.throws(() => evalSpel("new java.lang.String('x')", {}));
  assert.throws(() => evalSpel('@myBean.run()', {}));
  assert.throws(() => evalSpel("#root['__proto__']", {}));
});

test('evaluates allowlisted T(...) Java utility calls including DebitTwdAccount ROC TradeDate and TRXAMT', async () => {
  const tradeDateExpr =
    "$.T(java.lang.String).format('%02d', (T(java.lang.Integer).parseInt([transactionDate].substring(0,4)) - 1911) % 100) + [transactionDate].substring(4)";
  const trxAmtExpr =
    "$.T(java.lang.String).format('%07d', T(java.lang.Long).parseLong(T(java.lang.String).valueOf([amount])))";

  // 2026-12-06 -> ROC year 115 -> last 2 digits "15" + "1206" = "151206"
  assert.equal(evalSpel(tradeDateExpr, { transactionDate: '20261206' }), '151206');
  // 2015-03-05 -> ROC year 104 -> last 2 digits "04" + "0305" = "040305"
  assert.equal(evalSpel(tradeDateExpr, { transactionDate: '20150305' }), '040305');
  // 2011-01-01 -> ROC year 100 -> last 2 digits "00" + "0101" = "000101"
  assert.equal(evalSpel(tradeDateExpr, { transactionDate: '20110101' }), '000101');
  // 2000-09-20 -> ROC year 89 -> "890920"
  assert.equal(evalSpel(tradeDateExpr, { transactionDate: '20000920' }), '890920');

  // Amount formatting from number, string, zero-padded string, and 0
  assert.equal(evalSpel(trxAmtExpr, { amount: 1500 }), '0001500');
  assert.equal(evalSpel(trxAmtExpr, { amount: '1500' }), '0001500');
  assert.equal(evalSpel(trxAmtExpr, { amount: '000042' }), '0000042');
  assert.equal(evalSpel(trxAmtExpr, { amount: 0 }), '0000000');

  // Additional Java formatting & utility coverage
  assert.equal(evalSpel("T(java.lang.String).format('%05d', -42)", {}), '-0042');
  assert.equal(evalSpel("T(java.lang.String).format('%.2f', 12.3)", {}), '12.30');
  assert.equal(evalSpel("T(Math).max(10, 25)", {}), 25);
  assert.equal(evalSpel("T(java.lang.Integer).MAX_VALUE", {}), 2147483647);

  // Canvas Simulator expressionEngine parity check
  const { resolveSeataTemplateValue } = await import('../saga/expressionEngine');
  const resolvedPayload = resolveSeataTemplateValue(
    {
      TWHeader: {
        BranchNo: '$.[branchCode]',
        TradeDate: tradeDateExpr,
        CB1: '@',
      },
      TWBody: {
        IDNO1: '$.[partyId]',
        TRXAMT: trxAmtExpr,
      },
    },
    {
      branchCode: '0012',
      transactionDate: '20261206',
      partyId: 'A123456789',
      amount: 5000,
    }
  ) as { TWHeader: Record<string, unknown>; TWBody: Record<string, unknown> };

  assert.equal(resolvedPayload.TWHeader.BranchNo, '0012');
  assert.equal(resolvedPayload.TWHeader.TradeDate, '151206');
  assert.equal(resolvedPayload.TWHeader.CB1, '@');
  assert.equal(resolvedPayload.TWBody.IDNO1, 'A123456789');
  assert.equal(resolvedPayload.TWBody.TRXAMT, '0005000');

  // Codegen IR & Java emitter parity check (no raw-fallback)
  const { parseSpelToExprIR } = await import('./codegen/ir/spelToIr');
  const { emitJavaExpr } = await import('./codegen/targets/javaSpringBoot/javaExprEmitter');
  const tradeIr = parseSpelToExprIR(tradeDateExpr);
  const amtIr = parseSpelToExprIR(trxAmtExpr);
  assert.notEqual(tradeIr.kind, 'raw-fallback');
  assert.notEqual(amtIr.kind, 'raw-fallback');
  const emittedAmt = emitJavaExpr(amtIr, { rootVar: 'ctx.asMap()' });
  assert.ok(emittedAmt.includes('String.format'));
  assert.ok(emittedAmt.includes('Long.parseLong'));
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

test('captures detailed SpEL parse/eval errors in runtime steps and static contract validation', async () => {
  const { ProjectSimulatorSession } = await import('./projectSession');
  const { formatSpelErrorDetail } = await import('./spelEngine');

  // 1. Verify structured error details include position and normalized expression
  try {
    evalSpel("$.T(java.lang.String).format('%02d', [missingDate].substring(0,4))", {});
    assert.fail('Expected evalSpel to throw on null/undefined substring target');
  } catch (err) {
    const detail = formatSpelErrorDetail(
      "$.T(java.lang.String).format('%02d', [missingDate].substring(0,4))",
      err
    );
    assert.match(detail.message, /Cannot invoke 'substring\(\)' on undefined/);
    assert.match(detail.message, /#root\['missingDate'\]/);
    assert.ok(detail.normalizedExpression?.includes("#root['missingDate']"));
  }

  // 2. Verify ProjectSimulatorSession reports static SL-SPEL-01 AND runtime step.spelErrors + simulationResult.spelErrors
  const session = new ProjectSimulatorSession(
    [
      {
        path: 'statelang/bad_spel_demo.yaml',
        content: `
Name: BadSpelDemo
Comment: Test SpEL diagnostics
StartState: CallBadTask
States:
  CallBadTask:
    Type: ServiceTask
    ServiceName: demoSvc
    ServiceMethod: doWork
    Input:
      - header:
          badSyntax: "$.T(java.lang.String).format('%02d',"
          blockedType: "$.T(java.lang.Runtime).getRuntime()"
          missingRef: "$.[transactionDate].substring(0, 4)"
    Output:
      badOut: "$.[result].unknownMethod()"
    Status:
      "#root['status'] == 0": SU
    Next: EndOk
  EndOk:
    Type: Succeed
`,
      },
    ],
    { sourceLabel: 'bad-spel-demo' }
  );
  session.setCustomBeanStub('demoSvc', 'doWork', { status: 0, result: 'ok' });

  // Static contract validation should flag badSyntax and blockedType as SL-SPEL-01 errors
  const validation = session.validateContracts();
  const spelIssues = validation.issues.filter((i) => i.ruleId === 'SL-SPEL-01');
  assert.ok(spelIssues.length >= 2, `Expected >=2 SL-SPEL-01 issues, got ${spelIssues.length}`);
  assert.ok(spelIssues.some((i) => i.target.includes('Input[0].header.badSyntax')));
  assert.ok(spelIssues.some((i) => i.target.includes('Input[0].header.blockedType')));

  // Runtime execution should record all 4 detailed SpEL errors on the step and result
  const run = await session.sagaRuntime.execute('BadSpelDemo', {}, { executionId: 'exec_spel_diag' });
  const taskStep = run.simulationResult.steps.find((s) => s.nodeName === 'CallBadTask');
  assert.ok(taskStep, 'Expected CallBadTask step');
  assert.ok(taskStep.spelErrors && taskStep.spelErrors.length === 4);
  assert.ok(run.simulationResult.spelErrors && run.simulationResult.spelErrors.length === 4);
  assert.ok(taskStep.spelErrors.some((e) => e.path === 'Input[0].header.badSyntax' && e.position !== undefined));
  assert.ok(taskStep.spelErrors.some((e) => e.path === 'Input[0].header.blockedType' && /security policy/.test(e.message)));
  assert.ok(taskStep.spelErrors.some((e) => e.path === 'Input[0].header.missingRef' && /undefined/.test(e.message)));
  assert.ok(taskStep.spelErrors.some((e) => e.scope === 'Output' && e.path === 'Output.badOut'));
});
