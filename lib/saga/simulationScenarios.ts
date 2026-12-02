import {
  AssertionEvaluation,
  CoverageSummary,
  MachineCoverageSummary,
  MockOutcome,
  NodeSimulationOverride,
  SagaGraph,
  SagaNode,
  ScenarioMatrixReport,
  ScenarioRunReport,
  SimulationAssertion,
  SimulationResult,
  SimulationScenario,
} from './types';
import { makeScopedNodeKey, runSagaSimulation } from './simulator';
import { deepCloneValue } from './expressionEngine';

export interface NodeMockPreset {
  id: string;
  labelZh: string;
  labelEn: string;
  outcome: MockOutcome;
  mockResult?: unknown;
  exceptionClass?: string;
}

const KNOWN_SAMPLE_VALUES: Record<string, unknown> = {
  operationType: 'A',
  creditcardid: '4111-1111-1111-1234',
  partyId: 'CUST-88001',
  branchCode: '001',
  transactionDate: '2026-12-01',
  transactionDateTime: '2026-12-01T10:30:00',
  postingDayType: 'T0',
  postingDate: '2026-12-01',
  paymentSourceCode: 'COUNTER_CASH',
  amount: 15000,
  totalAmount: 12800,
  count: 2,
  sequenceNumber: 'SEQ-20261201-0001',
  originalSequenceNumber: 'SEQ-20261201-0000',
  _business_key_: 'BIZ-OMNI-20261201-0001',
  businessKey: 'BIZ-2026-0001',
  track_id: 'TRK-20261201-0001',
  orderId: 'ORD-2026-8801',
  userId: 'USER-1024',
};

function collectReachableGraphs(
  rootGraph: SagaGraph,
  registry: Record<string, SagaGraph>
): SagaGraph[] {
  const ordered: SagaGraph[] = [];
  const visited = new Set<string>();

  const dfs = (g: SagaGraph) => {
    if (visited.has(g.meta.name)) return;
    visited.add(g.meta.name);
    ordered.push(g);
    for (const node of g.nodes) {
      if (node.type === 'SubStateMachine' && node.stateMachineName) {
        const child = registry[node.stateMachineName.trim()];
        if (child) dfs(child);
      }
    }
  };

  dfs(rootGraph);
  return ordered;
}

/**
 * Infers initial input context parameters across a root state machine and all its
 * reachable SubStateMachine definitions, excluding variables produced by internal Outputs.
 */
export function inferInitialContextFromWorkspace(
  rootGraph: SagaGraph,
  registry: Record<string, SagaGraph> = {}
): Record<string, unknown> {
  const graphs = collectReachableGraphs(rootGraph, registry);
  const producedKeys = new Set<string>();
  const referencedKeys = new Set<string>();

  const extractVarRefs = (text: string) => {
    const bracketRe = /(?:\$\.)?\[([a-zA-Z0-9_]+)\]/g;
    let m: RegExpExecArray | null;
    while ((m = bracketRe.exec(text)) !== null) {
      if (m[1] && m[1] !== '#root') {
        referencedKeys.add(m[1]);
      }
    }
    const ctxDotRe = /\bctx\.([a-zA-Z0-9_]+)/g;
    while ((m = ctxDotRe.exec(text)) !== null) {
      if (m[1]) referencedKeys.add(m[1]);
    }
  };

  for (const g of graphs) {
    for (const node of g.nodes) {
      if (node.outputJson) {
        try {
          const parsed = JSON.parse(node.outputJson) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            for (const key of Object.keys(parsed)) {
              producedKeys.add(key);
            }
          }
        } catch {
          // ignore
        }
      }
      if (node.inputJson) {
        extractVarRefs(node.inputJson);
      }
      if (node.scriptContent) {
        extractVarRefs(node.scriptContent);
      }
    }
    for (const edge of g.edges) {
      if (edge.type === 'Choice' && edge.expression) {
        extractVarRefs(edge.expression);
      }
    }
  }

  const inferred: Record<string, unknown> = {};
  for (const key of referencedKeys) {
    if (producedKeys.has(key)) continue;
    if (key in KNOWN_SAMPLE_VALUES) {
      inferred[key] = KNOWN_SAMPLE_VALUES[key];
    } else if (/amount|price|total|count|qty/i.test(key)) {
      inferred[key] = 1000;
    } else if (/flag|enabled|valid|found|ok/i.test(key)) {
      inferred[key] = true;
    } else {
      inferred[key] = `sample_${key}`;
    }
  }

  if (Object.keys(inferred).length === 0) {
    inferred.businessKey = 'BIZ-2026-0001';
  }

  return inferred;
}

/**
 * Generates domain-aware quick mock presets for any ServiceTask / SubStateMachine / ScriptTask
 * by analyzing its Status matrix, Output keys, and downstream Choice conditions.
 */
export function getSmartMockPresetsForNode(
  node: SagaNode,
  graph: SagaGraph
): NodeMockPreset[] {
  if (node.type === 'SubStateMachine') {
    return [
      {
        id: 'default_run_child',
        labelZh: '執行子流程（預設）',
        labelEn: 'Run Sub-Machine (Default)',
        outcome: 'SU',
      },
      {
        id: 'sub_throw_exception',
        labelZh: '子流程拋出例外（觸發父層 Catch）',
        labelEn: 'Throw Exception (Parent Catch)',
        outcome: 'EXCEPTION',
        exceptionClass: 'java.lang.RuntimeException',
      },
      {
        id: 'sub_force_fa',
        labelZh: '強制回傳失敗 (FA)',
        labelEn: 'Force Failure (FA)',
        outcome: 'FA',
      },
    ];
  }

  if (node.type === 'ScriptTask') {
    return [
      {
        id: 'script_eval',
        labelZh: '實際執行腳本（預設）',
        labelEn: 'Evaluate Script (Default)',
        outcome: 'SU',
      },
      {
        id: 'script_fa',
        labelZh: '強制回傳 false (FA)',
        labelEn: 'Force false (FA)',
        outcome: 'FA',
      },
      {
        id: 'script_ex',
        labelZh: '拋出腳本例外',
        labelEn: 'Throw Exception',
        outcome: 'EXCEPTION',
        exceptionClass: 'java.lang.RuntimeException',
      },
    ];
  }

  // Inspect downstream choices referencing this node's output key
  let rootOutKeys: string[] = [];
  if (node.outputJson) {
    try {
      const parsed = JSON.parse(node.outputJson) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        rootOutKeys = Object.entries(parsed)
          .filter(([, v]) => v === '$.#root' || v === '#root')
          .map(([k]) => k);
      }
    } catch {
      // ignore
    }
  }

  const exprPool: string[] = (node.statusMap ?? []).map((s) => s.key);
  if (rootOutKeys.length > 0) {
    for (const edge of graph.edges) {
      if (edge.type === 'Choice' && edge.expression) {
        if (
          rootOutKeys.some(
            (k) =>
              edge.expression!.includes(`[${k}]`) ||
              edge.expression!.includes(`$.[${k}]`)
          )
        ) {
          exprPool.push(edge.expression);
        }
      }
    }
  }
  const combined = exprPool.join(' ');

  if (/hostTxStatus/.test(combined)) {
    return [
      {
        id: 'query_host_success',
        labelZh: '反查成功 (hostTxStatus = SUCCESS)',
        labelEn: 'Query: Host SUCCESS',
        outcome: 'SU',
        mockResult: { status: 0, result: { hostTxStatus: 'SUCCESS' } },
      },
      {
        id: 'query_host_not_found',
        labelZh: '反查查無交易 (NOT_FOUND → 觸發補償)',
        labelEn: 'Query: NOT_FOUND (Compensate)',
        outcome: 'SU',
        mockResult: { status: 0, result: { hostTxStatus: 'NOT_FOUND' } },
      },
      {
        id: 'query_host_failed',
        labelZh: '反查確認失敗 (FAILED → 觸發補償)',
        labelEn: 'Query: FAILED (Compensate)',
        outcome: 'SU',
        mockResult: { status: 0, result: { hostTxStatus: 'FAILED' } },
      },
      {
        id: 'query_host_unknown',
        labelZh: '反查狀態未明 (UNKNOWN → 待平帳)',
        labelEn: 'Query: UNKNOWN (Reconcile)',
        outcome: 'SU',
        mockResult: { status: 0, result: { hostTxStatus: 'UNKNOWN' } },
      },
      {
        id: 'throw_ex',
        labelZh: '反查通訊例外 (Catch)',
        labelEn: 'Throw Exception (Catch)',
        outcome: 'EXCEPTION',
        exceptionClass: 'java.net.SocketTimeoutException',
      },
    ];
  }

  if (/\.get\(['"]isValid['"]\)/.test(combined)) {
    return [
      {
        id: 'valid_ok',
        labelZh: '驗證通過 (isValid = true)',
        labelEn: 'Valid (isValid = true)',
        outcome: 'SU',
        mockResult: { isValid: true, errors: [] },
      },
      {
        id: 'valid_fail',
        labelZh: '欄位格式不符 (isValid = false)',
        labelEn: 'Invalid Schema (isValid = false)',
        outcome: 'SU',
        mockResult: {
          isValid: false,
          errors: [
            { field: 'amount', code: 'INVALID_AMOUNT', message: '金額需大於 0' },
          ],
        },
      },
      {
        id: 'throw_ex',
        labelZh: '驗證器異常 (Catch)',
        labelEn: 'Throw Exception (Catch)',
        outcome: 'EXCEPTION',
        exceptionClass: 'java.lang.RuntimeException',
      },
    ];
  }

  if (/\.get\(['"]found['"]\)/.test(combined)) {
    return [
      {
        id: 'lookup_found',
        labelZh: '查得原交易 (found = true)',
        labelEn: 'Original Tx Found (found = true)',
        outcome: 'SU',
        mockResult: {
          found: true,
          status: 0,
          finalStatus: 'SUCCESS',
          amount: 15000,
          partyId: 'CUST-88001',
        },
      },
      {
        id: 'lookup_missing',
        labelZh: '查無原交易 (found = false)',
        labelEn: 'Not Found (found = false)',
        outcome: 'SU',
        mockResult: { found: false },
      },
      {
        id: 'throw_ex',
        labelZh: '底庫查詢例外 (Catch)',
        labelEn: 'DB Exception (Catch)',
        outcome: 'EXCEPTION',
        exceptionClass: 'java.lang.RuntimeException',
      },
    ];
  }

  if (/\.get\(['"]valid['"]\)/.test(combined)) {
    return [
      {
        id: 'elig_ok',
        labelZh: '符合取消資格 (valid = true)',
        labelEn: 'Eligible (valid = true)',
        outcome: 'SU',
        mockResult: { valid: true },
      },
      {
        id: 'elig_reject',
        labelZh: '資格不符拒絕 (valid = false)',
        labelEn: 'Rejected (valid = false)',
        outcome: 'SU',
        mockResult: {
          valid: false,
          message: '原交易金額與取消請求不一致，拒絕取消',
        },
      },
      {
        id: 'throw_ex',
        labelZh: '檢核拋出例外 (Catch)',
        labelEn: 'Throw Exception (Catch)',
        outcome: 'EXCEPTION',
        exceptionClass: 'java.lang.RuntimeException',
      },
    ];
  }

  if (/\.get\(['"]acquired['"]\)/.test(combined)) {
    return [
      {
        id: 'lock_ok',
        labelZh: '取得防重鎖 (acquired = true)',
        labelEn: 'Lock Acquired (acquired = true)',
        outcome: 'SU',
        mockResult: { acquired: true, lockId: 'LOCK-20261201-01' },
      },
      {
        id: 'lock_conflict',
        labelZh: '併發鎖衝突 (acquired = false)',
        labelEn: 'Lock Conflict (acquired = false)',
        outcome: 'SU',
        mockResult: { acquired: false, holder: 'SEQ-CONCURRENT-99' },
      },
      {
        id: 'throw_ex',
        labelZh: '鎖服務例外 (Catch)',
        labelEn: 'Lock Service Exception (Catch)',
        outcome: 'EXCEPTION',
        exceptionClass: 'java.lang.RuntimeException',
      },
    ];
  }

  if (
    /#root\['status'\]|\.get\(['"]status['"]\)|#root\['errorType'\]|\.get\(['"]errorType['"]\)/.test(
      combined
    )
  ) {
    const presets: NodeMockPreset[] = [
      {
        id: 'api_su',
        labelZh: '成功 SU (status = 0)',
        labelEn: 'Success SU (status = 0)',
        outcome: 'SU',
        mockResult: { status: 0 },
      },
      {
        id: 'api_fa',
        labelZh: '業務拒絕 FA (status = 1)',
        labelEn: 'Business Reject FA (status = 1)',
        outcome: 'FA',
        mockResult: {
          status: 1,
          errorType: 'BUSINESS',
          message: '主機業務檢核失敗',
        },
      },
    ];
    if (/TRANSPORT|HTTP_5XX|PARSE_ERROR/.test(combined)) {
      presets.push(
        {
          id: 'api_un_transport',
          labelZh: '通訊逾時 UN (TRANSPORT)',
          labelEn: 'Timeout UN (TRANSPORT)',
          outcome: 'UN',
          mockResult: { status: 1, errorType: 'TRANSPORT' },
        },
        {
          id: 'api_un_5xx',
          labelZh: '主機錯誤 UN (HTTP_5XX)',
          labelEn: 'Server Error UN (HTTP_5XX)',
          outcome: 'UN',
          mockResult: { status: 1, errorType: 'HTTP_5XX' },
        }
      );
    }
    presets.push({
      id: 'throw_ex',
      labelZh: '拋出例外 (觸發 Catch)',
      labelEn: 'Throw Exception (Catch)',
      outcome: 'EXCEPTION',
      exceptionClass: 'java.net.SocketTimeoutException',
    });
    return presets;
  }

  // Default presets for generic ServiceTasks
  return [
    {
      id: 'su',
      labelZh: 'SU（執行成功）',
      labelEn: 'SU (Success)',
      outcome: 'SU',
    },
    {
      id: 'fa',
      labelZh: 'FA（回傳失敗 false）',
      labelEn: 'FA (Return false)',
      outcome: 'FA',
    },
    {
      id: 'throw_ex',
      labelZh: 'EXCEPTION（拋出例外）',
      labelEn: 'EXCEPTION (Throw)',
      outcome: 'EXCEPTION',
      exceptionClass: 'java.lang.RuntimeException',
    },
  ];
}

const OMNI_BASE_DEPOSIT_CONTEXT: Record<string, unknown> = {
  _business_key_: 'BIZ-OMNI-20261201-0001',
  track_id: 'TRK-20261201-0001',
  operationType: 'A',
  creditcardid: '4111-1111-1111-1234',
  partyId: 'CUST-88001',
  branchCode: '001',
  transactionDate: '2026-12-01',
  transactionDateTime: '2026-12-01T10:30:00',
  postingDayType: 'T0',
  postingDate: '2026-12-01',
  paymentSourceCode: 'COUNTER_CASH',
  amount: 15000,
  sequenceNumber: 'SEQ-20261201-0001',
  originalSequenceNumber: '',
};

const OMNI_BASE_CANCEL_CONTEXT: Record<string, unknown> = {
  ...OMNI_BASE_DEPOSIT_CONTEXT,
  _business_key_: 'BIZ-OMNI-20261201-0002',
  track_id: 'TRK-20261201-0002',
  operationType: 'B',
  sequenceNumber: 'SEQ-20261201-0002',
  originalSequenceNumber: 'SEQ-20261201-0001',
};

/**
 * Generates built-in scenario test suites tailored to the currently active root state machine.
 * Provides a comprehensive 12-case financial verification matrix for `omni_cash_transaction`,
 * and auto-synthesizes practical happy/catch/compensation suites for any other Saga workflow.
 */
export function buildDefaultScenariosForWorkspace(
  rootGraph: SagaGraph,
  registry: Record<string, SagaGraph> = {}
): SimulationScenario[] {
  const rootName = rootGraph.meta.name;

  if (rootName === 'omni_cash_transaction') {
    const dep = 'repayment_cash_deposit';
    const can = 'repayment_cash_cancellation';
    const hasDep = Boolean(registry[dep]);
    const hasCan = Boolean(registry[can]);

    const scenarios: SimulationScenario[] = [
      {
        id: 'omni-validation-rejected',
        name: '01. 欄位驗證失敗（HTTP 400）',
        nameEn: '01. Schema Validation Rejected (HTTP 400)',
        description: 'ValidateInput 回傳 isValid=false，直接注入 REJECTED_VALIDATION 並通知告警與組裝 400 回應。',
        descriptionEn: 'ValidateInput returns isValid=false -> REJECTED_VALIDATION and HTTP 400.',
        rootMachineName: rootName,
        initialContext: deepCloneValue(OMNI_BASE_DEPOSIT_CONTEXT),
        scopedOverrides: {
          [makeScopedNodeKey(rootName, 'ValidateInput')]: {
            outcome: 'SU',
            presetId: 'valid_fail',
            mockResult: {
              isValid: false,
              errors: [{ field: 'amount', message: '繳款金額不可小於等於 0' }],
            },
          },
        },
        assertions: [
          {
            id: 'a1',
            kind: 'contextPath',
            path: 'workflowdata._finalHttpCode',
            expected: 400,
            label: 'HTTP 400',
          },
          {
            id: 'a2',
            kind: 'contextPath',
            path: 'workflowdata.finalStatus',
            expected: 'REJECTED_VALIDATION',
            label: 'REJECTED_VALIDATION',
          },
        ],
        builtIn: true,
      },
    ];

    if (hasDep) {
      scenarios.unshift({
        id: 'omni-deposit-happy',
        name: '00. 存款正向成功（HTTP 200）',
        nameEn: '00. Deposit Happy Path (HTTP 200)',
        description: 'operationType=A 進入存款子流程，核心與信用卡入帳皆成功，回傳 HTTP 200 與 SUCCESS。',
        descriptionEn: 'operationType=A enters deposit subflow; core & credit card succeed (HTTP 200).',
        rootMachineName: rootName,
        initialContext: deepCloneValue(OMNI_BASE_DEPOSIT_CONTEXT),
        scopedOverrides: {},
        assertions: [
          {
            id: 'a1',
            kind: 'contextPath',
            path: 'workflowdata._finalHttpCode',
            expected: 200,
            label: 'HTTP 200',
          },
          {
            id: 'a2',
            kind: 'contextPath',
            path: 'workflowdata.finalStatus',
            expected: 'SUCCESS',
            label: 'SUCCESS',
          },
          {
            id: 'a3',
            kind: 'contextPath',
            path: 'workflowdata.workflow',
            expected: 'REPAYMENT',
            label: 'REPAYMENT',
          },
        ],
        builtIn: true,
      });

      scenarios.push(
        {
          id: 'omni-deposit-core-timeout',
          name: '02. 存款：核心入帳通訊逾時 UN（HTTP 202 待平帳）',
          nameEn: '02. Deposit: Core Timeout UN (HTTP 202)',
          description: 'CallCoreForward 回傳 errorType=TRANSPORT (UN)，轉入 PENDING_RECONCILIATION 並觸發診斷補齊。',
          descriptionEn: 'CallCoreForward returns TRANSPORT (UN) -> PENDING_RECONCILIATION (HTTP 202).',
          rootMachineName: rootName,
          initialContext: deepCloneValue(OMNI_BASE_DEPOSIT_CONTEXT),
          scopedOverrides: {
            [makeScopedNodeKey(dep, 'CallCoreForward')]: {
              outcome: 'UN',
              presetId: 'api_un_transport',
              mockResult: { status: 1, errorType: 'TRANSPORT' },
            },
          },
          assertions: [
            {
              id: 'a1',
              kind: 'contextPath',
              path: 'workflowdata._finalHttpCode',
              expected: 202,
              label: 'HTTP 202',
            },
            {
              id: 'a2',
              kind: 'contextPath',
              path: 'workflowdata.finalStatus',
              expected: 'PENDING_RECONCILIATION',
              label: 'PENDING_RECONCILIATION',
            },
          ],
          builtIn: true,
        },
        {
          id: 'omni-deposit-cc-fail-compensated',
          name: '03. 存款：信用卡業務失敗 → 核心自動補償成功',
          nameEn: '03. Deposit: Credit Card Fail -> Core Compensated',
          description: '核心入帳成功後信用卡入帳業務失敗，觸發 CompensationTrigger 逆序執行 RollbackCore 成功回滾。',
          descriptionEn: 'Core succeeds, CreditCard fails -> LIFO RollbackCore succeeds -> ROLLED_BACK.',
          rootMachineName: rootName,
          initialContext: deepCloneValue(OMNI_BASE_DEPOSIT_CONTEXT),
          scopedOverrides: {
            [makeScopedNodeKey(dep, 'CallCreditCardForward')]: {
              outcome: 'FA',
              presetId: 'api_fa',
              mockResult: { status: 1, errorType: 'BUSINESS' },
            },
          },
          assertions: [
            {
              id: 'a1',
              kind: 'contextPath',
              path: 'workflowdata.finalStatus',
              expected: 'ROLLED_BACK',
              label: 'ROLLED_BACK',
            },
            {
              id: 'a2',
              kind: 'compensatedState',
              expected: 'RollbackCore',
              label: '已補償 RollbackCore',
            },
          ],
          builtIn: true,
        },
        {
          id: 'omni-deposit-cc-timeout-query-ok',
          name: '04. 存款：信用卡逾時 → 反查主機確認已入帳（HTTP 200）',
          nameEn: '04. Deposit: CC Timeout -> Query Confirms SUCCESS',
          description: 'CallCreditCardForward 逾時轉入 QueryCreditCardStatus 反查，確認主機已成功避免誤沖正。',
          descriptionEn: 'CC timeout triggers status query -> hostTxStatus=SUCCESS -> HTTP 200 without rollback.',
          rootMachineName: rootName,
          initialContext: deepCloneValue(OMNI_BASE_DEPOSIT_CONTEXT),
          scopedOverrides: {
            [makeScopedNodeKey(dep, 'CallCreditCardForward')]: {
              outcome: 'UN',
              presetId: 'api_un_transport',
              mockResult: { status: 1, errorType: 'TRANSPORT' },
            },
            [makeScopedNodeKey(dep, 'QueryCreditCardStatus')]: {
              outcome: 'SU',
              presetId: 'query_host_success',
              mockResult: { status: 0, result: { hostTxStatus: 'SUCCESS' } },
            },
          },
          assertions: [
            {
              id: 'a1',
              kind: 'contextPath',
              path: 'workflowdata._finalHttpCode',
              expected: 200,
              label: 'HTTP 200',
            },
            {
              id: 'a2',
              kind: 'contextPath',
              path: 'workflowdata.finalStatus',
              expected: 'SUCCESS',
              label: 'SUCCESS',
            },
            {
              id: 'a3',
              kind: 'visitedNode',
              path: makeScopedNodeKey(dep, 'QueryCreditCardStatus'),
              expected: true,
              label: '經由狀態反查',
            },
          ],
          builtIn: true,
        },
        {
          id: 'omni-deposit-cc-timeout-query-unknown',
          name: '05. 存款：信用卡逾時 → 反查狀態未明（HTTP 202 待平帳）',
          nameEn: '05. Deposit: CC Timeout -> Query UNKNOWN (HTTP 202)',
          description: '反查結果為 UNKNOWN 時禁止盲目補償，直接轉入 PENDING_RECONCILIATION 待人工平帳。',
          descriptionEn: 'Ambiguous query result avoids blind rollback and routes to PENDING_RECONCILIATION.',
          rootMachineName: rootName,
          initialContext: deepCloneValue(OMNI_BASE_DEPOSIT_CONTEXT),
          scopedOverrides: {
            [makeScopedNodeKey(dep, 'CallCreditCardForward')]: {
              outcome: 'UN',
              presetId: 'api_un_transport',
              mockResult: { status: 1, errorType: 'TRANSPORT' },
            },
            [makeScopedNodeKey(dep, 'QueryCreditCardStatus')]: {
              outcome: 'SU',
              presetId: 'query_host_unknown',
              mockResult: { status: 0, result: { hostTxStatus: 'UNKNOWN' } },
            },
          },
          assertions: [
            {
              id: 'a1',
              kind: 'contextPath',
              path: 'workflowdata._finalHttpCode',
              expected: 202,
              label: 'HTTP 202',
            },
            {
              id: 'a2',
              kind: 'contextPath',
              path: 'workflowdata.finalStatus',
              expected: 'PENDING_RECONCILIATION',
              label: 'PENDING_RECONCILIATION',
            },
          ],
          builtIn: true,
        },
        {
          id: 'omni-deposit-rollback-failed',
          name: '06. 存款：補償核心失敗 → 維運告警（HTTP 409）',
          nameEn: '06. Deposit: Core Rollback Failed -> Ops Alert (HTTP 409)',
          description: '信用卡失敗觸發補償，且 RollbackCore 回傳失敗 (status=1)，驗證 ROLLBACK_FAILED 與 NotifyRollbackFailure 告警。',
          descriptionEn: 'RollbackCore returns status=1 -> ROLLBACK_FAILED + NotifyRollbackFailure + HTTP 409.',
          rootMachineName: rootName,
          initialContext: deepCloneValue(OMNI_BASE_DEPOSIT_CONTEXT),
          scopedOverrides: {
            [makeScopedNodeKey(dep, 'CallCreditCardForward')]: {
              outcome: 'FA',
              presetId: 'api_fa',
              mockResult: { status: 1, errorType: 'BUSINESS' },
            },
            [makeScopedNodeKey(dep, 'RollbackCore')]: {
              outcome: 'FA',
              presetId: 'api_fa',
              mockResult: { status: 1, errorType: 'BUSINESS' },
            },
          },
          assertions: [
            {
              id: 'a1',
              kind: 'contextPath',
              path: 'workflowdata._finalHttpCode',
              expected: 409,
              label: 'HTTP 409',
            },
            {
              id: 'a2',
              kind: 'contextPath',
              path: 'workflowdata.finalStatus',
              expected: 'ROLLBACK_FAILED',
              label: 'ROLLBACK_FAILED',
            },
            {
              id: 'a3',
              kind: 'visitedNode',
              path: makeScopedNodeKey(dep, 'NotifyRollbackFailure'),
              expected: true,
              label: '觸發補償失敗告警',
            },
          ],
          builtIn: true,
        }
      );
    }

    if (hasCan) {
      scenarios.push(
        {
          id: 'omni-cancel-happy',
          name: '07. 主動取消正向成功（HTTP 200）',
          nameEn: '07. Cancellation Happy Path (HTTP 200)',
          description: 'operationType=B 進入 27 節點沖正流程：查得原交易、資格相符、取鎖、沖正核心與信用卡並提交鎖。',
          descriptionEn: 'operationType=B completes lookup, eligibility, lock, core & CC cancel, and lock commit.',
          rootMachineName: rootName,
          initialContext: deepCloneValue(OMNI_BASE_CANCEL_CONTEXT),
          scopedOverrides: {},
          assertions: [
            {
              id: 'a1',
              kind: 'contextPath',
              path: 'workflowdata._finalHttpCode',
              expected: 200,
              label: 'HTTP 200',
            },
            {
              id: 'a2',
              kind: 'contextPath',
              path: 'workflowdata.finalStatus',
              expected: 'CANCELLED',
              label: 'CANCELLED',
            },
            {
              id: 'a3',
              kind: 'contextPath',
              path: 'workflowdata.workflow',
              expected: 'CANCELLATION',
              label: 'CANCELLATION',
            },
          ],
          builtIn: true,
        },
        {
          id: 'omni-cancel-lookup-missing',
          name: '08. 主動取消：查無原交易（HTTP 500）',
          nameEn: '08. Cancellation: Original Tx Not Found (HTTP 500)',
          description: 'LookupOriginalTransaction 回傳 found=false，回傳 LOOKUP_FAILED 與 HTTP 500。',
          descriptionEn: 'LookupOriginalTransaction returns found=false -> LOOKUP_FAILED (HTTP 500).',
          rootMachineName: rootName,
          initialContext: deepCloneValue(OMNI_BASE_CANCEL_CONTEXT),
          scopedOverrides: {
            [makeScopedNodeKey(can, 'LookupOriginalTransaction')]: {
              outcome: 'SU',
              presetId: 'lookup_missing',
              mockResult: { found: false },
            },
          },
          assertions: [
            {
              id: 'a1',
              kind: 'contextPath',
              path: 'workflowdata._finalHttpCode',
              expected: 500,
              label: 'HTTP 500',
            },
            {
              id: 'a2',
              kind: 'contextPath',
              path: 'workflowdata.finalStatus',
              expected: 'LOOKUP_FAILED',
              label: 'LOOKUP_FAILED',
            },
          ],
          builtIn: true,
        },
        {
          id: 'omni-cancel-lock-conflict',
          name: '09. 主動取消：防重鎖併發衝突（HTTP 403）',
          nameEn: '09. Cancellation: Concurrent Lock Conflict (HTTP 403)',
          description: 'AcquireCancelLock 回傳 acquired=false，防止重複沖正並回傳 CANCEL_REJECTED / HTTP 403。',
          descriptionEn: 'AcquireCancelLock returns acquired=false -> CANCEL_REJECTED (HTTP 403).',
          rootMachineName: rootName,
          initialContext: deepCloneValue(OMNI_BASE_CANCEL_CONTEXT),
          scopedOverrides: {
            [makeScopedNodeKey(can, 'AcquireCancelLock')]: {
              outcome: 'SU',
              presetId: 'lock_conflict',
              mockResult: { acquired: false },
            },
          },
          assertions: [
            {
              id: 'a1',
              kind: 'contextPath',
              path: 'workflowdata._finalHttpCode',
              expected: 403,
              label: 'HTTP 403',
            },
            {
              id: 'a2',
              kind: 'contextPath',
              path: 'workflowdata.finalStatus',
              expected: 'CANCEL_REJECTED',
              label: 'CANCEL_REJECTED',
            },
          ],
          builtIn: true,
        },
        {
          id: 'omni-cancel-cc-fail-restored',
          name: '10. 主動取消：信用卡沖銷失敗 → 回補核心並釋放鎖',
          nameEn: '10. Cancellation: CC Cancel Fail -> Core Restored & Lock Released',
          description: 'CancelCore 成功後 CancelCreditCard 失敗，觸發 LIFO 補償 RollbackCancelCore 成功回補並釋放業務鎖。',
          descriptionEn: 'CancelCreditCard fails -> RollbackCancelCore restores core -> ReleaseLockOnCancelRolledBack.',
          rootMachineName: rootName,
          initialContext: deepCloneValue(OMNI_BASE_CANCEL_CONTEXT),
          scopedOverrides: {
            [makeScopedNodeKey(can, 'CancelCreditCard')]: {
              outcome: 'FA',
              presetId: 'api_fa',
              mockResult: { status: 1, errorType: 'BUSINESS' },
            },
          },
          assertions: [
            {
              id: 'a1',
              kind: 'contextPath',
              path: 'workflowdata.finalStatus',
              expected: 'CANCEL_ROLLED_BACK',
              label: 'CANCEL_ROLLED_BACK',
            },
            {
              id: 'a2',
              kind: 'compensatedState',
              expected: 'RollbackCancelCore',
              label: '已補償 RollbackCancelCore',
            },
            {
              id: 'a3',
              kind: 'visitedNode',
              path: makeScopedNodeKey(can, 'ReleaseLockOnCancelRolledBack'),
              expected: true,
              label: '釋放業務鎖',
            },
          ],
          builtIn: true,
        },
        {
          id: 'omni-cancel-rollback-exception',
          name: '11. 主動取消：核心回補拋例外 → 補償 Catch 告警（HTTP 409）',
          nameEn: '11. Cancellation: Core Restore Exception -> Catch Alert (HTTP 409)',
          description: '測試補償節點 RollbackCancelCore 執行期間拋出例外，由補償節點 Catch 直接轉往 InjectCancelRollbackFailedStatus 與告警。',
          descriptionEn: 'RollbackCancelCore throws exception -> Catch routes to CANCEL_ROLLBACK_FAILED (HTTP 409).',
          rootMachineName: rootName,
          initialContext: deepCloneValue(OMNI_BASE_CANCEL_CONTEXT),
          scopedOverrides: {
            [makeScopedNodeKey(can, 'CancelCreditCard')]: {
              outcome: 'FA',
              presetId: 'api_fa',
              mockResult: { status: 1, errorType: 'BUSINESS' },
            },
            [makeScopedNodeKey(can, 'RollbackCancelCore')]: {
              outcome: 'EXCEPTION',
              presetId: 'throw_ex',
              exceptionClass: 'java.net.SocketTimeoutException',
            },
          },
          assertions: [
            {
              id: 'a1',
              kind: 'contextPath',
              path: 'workflowdata._finalHttpCode',
              expected: 409,
              label: 'HTTP 409',
            },
            {
              id: 'a2',
              kind: 'contextPath',
              path: 'workflowdata.finalStatus',
              expected: 'CANCEL_ROLLBACK_FAILED',
              label: 'CANCEL_ROLLBACK_FAILED',
            },
            {
              id: 'a3',
              kind: 'visitedNode',
              path: makeScopedNodeKey(can, 'NotifyRollbackFailure'),
              expected: true,
              label: '觸發補償失敗告警',
            },
          ],
          builtIn: true,
        }
      );
    }

    return scenarios;
  }

  // Generic scenario synthesis for ANY state machine
  const baseCtx = inferInitialContextFromWorkspace(rootGraph, registry);
  const generic: SimulationScenario[] = [
    {
      id: `${rootName}-happy`,
      name: '正向成功路徑 (Happy Path)',
      nameEn: 'Happy Path (All SU)',
      description: '所有服務任務回傳成功，驗證完整正向流程與終止狀態。',
      descriptionEn: 'All tasks succeed cleanly through the primary forward path.',
      rootMachineName: rootName,
      initialContext: baseCtx,
      scopedOverrides: {},
      assertions: [
        {
          id: 'a-su',
          kind: 'finalStatus',
          expected: 'SU',
          label: '最終狀態 SU',
        },
      ],
      builtIn: true,
    },
  ];

  const taskWithCatch = rootGraph.nodes.find(
    (n) =>
      (n.type === 'ServiceTask' || n.type === 'SubStateMachine') &&
      !n.isForCompensation &&
      rootGraph.edges.some((e) => e.source === n.id && e.type === 'Catch')
  );
  if (taskWithCatch) {
    generic.push({
      id: `${rootName}-catch-${taskWithCatch.id}`,
      name: `異常捕獲路徑（${taskWithCatch.name} 拋出例外）`,
      nameEn: `Catch Flow (${taskWithCatch.name} Exception)`,
      description: `強制 ${taskWithCatch.name} 拋出例外，驗證 Catch 邊界路由與補償觸發。`,
      descriptionEn: `Inject exception on ${taskWithCatch.name} to verify Catch routing and compensation.`,
      rootMachineName: rootName,
      initialContext: deepCloneValue(baseCtx),
      scopedOverrides: {
        [makeScopedNodeKey(rootName, taskWithCatch.id)]: {
          outcome: 'EXCEPTION',
          exceptionClass: 'java.lang.RuntimeException',
        },
      },
      assertions: [],
      builtIn: true,
    });
  }

  return generic;
}

export function getValueByDotPath(obj: unknown, path: string): unknown {
  if (!path) return obj;
  const segments = path.split('.').filter(Boolean);
  let cur: unknown = obj;
  for (const seg of segments) {
    if (cur === null || cur === undefined || typeof cur !== 'object') {
      return undefined;
    }
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

export function evaluateScenarioAssertions(
  result: SimulationResult,
  assertions: SimulationAssertion[]
): AssertionEvaluation[] {
  return assertions.map((assertion) => {
    if (assertion.kind === 'finalStatus') {
      const actual = result.finalStatus;
      const passed = actual === assertion.expected;
      return {
        assertion,
        passed,
        actual,
        message: passed
          ? `最終狀態符合預期 (${String(actual)})`
          : `預期最終狀態 ${String(assertion.expected)}，實際為 ${String(actual)}`,
        messageEn: passed
          ? `Final status matched (${String(actual)})`
          : `Expected final status ${String(assertion.expected)}, got ${String(actual)}`,
      };
    }

    if (assertion.kind === 'contextPath') {
      const actual = getValueByDotPath(result.finalContext, assertion.path || '');
      const passed =
        actual === assertion.expected ||
        (actual !== undefined &&
          assertion.expected !== undefined &&
          String(actual) === String(assertion.expected));
      return {
        assertion,
        passed,
        actual,
        message: passed
          ? `${assertion.path} = ${JSON.stringify(actual)}`
          : `${assertion.path} 預期 ${JSON.stringify(assertion.expected)}，實際 ${JSON.stringify(actual)}`,
        messageEn: passed
          ? `${assertion.path} = ${JSON.stringify(actual)}`
          : `${assertion.path} expected ${JSON.stringify(assertion.expected)}, got ${JSON.stringify(actual)}`,
      };
    }

    if (assertion.kind === 'visitedNode') {
      const rawPath = assertion.path || '';
      const [machineName, nodeId] = rawPath.includes('::')
        ? rawPath.split('::')
        : [result.rootMachineName, rawPath];
      const visited = Boolean(
        result.visitedByMachine[machineName]?.nodeIds.includes(nodeId)
      );
      const expectedVisited = assertion.expected !== false;
      const passed = visited === expectedVisited;
      return {
        assertion,
        passed,
        actual: visited,
        message: passed
          ? `節點 ${nodeId} ${visited ? '已執行' : '未執行'}（符合預期）`
          : `節點 ${nodeId} 預期${expectedVisited ? '必經' : '不應經過'}，實際${visited ? '已執行' : '未執行'}`,
        messageEn: passed
          ? `Node ${nodeId} ${visited ? 'visited' : 'not visited'} as expected`
          : `Node ${nodeId} expected ${expectedVisited ? 'visited' : 'skipped'}, actually ${visited ? 'visited' : 'not visited'}`,
      };
    }

    // compensatedState
    const expectedComp = String(assertion.expected);
    const actualNames = [
      ...result.compensatedStates,
      ...result.allCompensatedStates.map((c) => c.stateName),
    ];
    const passed = actualNames.includes(expectedComp);
    return {
      assertion,
      passed,
      actual: Array.from(new Set(actualNames)),
      message: passed
        ? `已執行補償狀態 ${expectedComp}`
        : `未偵測到補償狀態 ${expectedComp}（實際：${Array.from(new Set(actualNames)).join(', ') || '無'}）`,
      messageEn: passed
        ? `Compensated state ${expectedComp} executed`
        : `Expected compensation ${expectedComp}, actual: ${Array.from(new Set(actualNames)).join(', ') || 'none'}`,
    };
  });
}

export function computeWorkspaceCoverage(
  rootGraph: SagaGraph,
  registry: Record<string, SagaGraph>,
  results: SimulationResult[]
): CoverageSummary {
  const graphs = collectReachableGraphs(rootGraph, registry);
  const byMachine: Record<string, MachineCoverageSummary> = {};
  let totalNodes = 0;
  let coveredNodes = 0;
  let totalBranches = 0;
  let coveredBranches = 0;

  for (const g of graphs) {
    const machineNodes = g.nodes.filter((n) => n.type !== 'StartState');
    const machineBranches = g.edges.filter(
      (e) =>
        e.type === 'Choice' ||
        e.type === 'Default' ||
        e.type === 'Catch' ||
        e.type === 'Compensation'
    );

    const visitedNodesSet = new Set<string>();
    const visitedEdgesSet = new Set<string>();
    for (const res of results) {
      const m = res.visitedByMachine[g.meta.name];
      if (!m) continue;
      for (const nid of m.nodeIds) visitedNodesSet.add(nid);
      for (const eid of m.edgeIds) visitedEdgesSet.add(eid);
    }

    const uncoveredNodeIds = machineNodes
      .filter((n) => !visitedNodesSet.has(n.id))
      .map((n) => n.id);
    const mCoveredNodes = machineNodes.length - uncoveredNodeIds.length;
    const mCoveredBranches = machineBranches.filter((e) =>
      visitedEdgesSet.has(e.id)
    ).length;

    byMachine[g.meta.name] = {
      totalNodes: machineNodes.length,
      coveredNodes: mCoveredNodes,
      totalBranches: machineBranches.length,
      coveredBranches: mCoveredBranches,
      uncoveredNodeIds,
    };

    totalNodes += machineNodes.length;
    coveredNodes += mCoveredNodes;
    totalBranches += machineBranches.length;
    coveredBranches += mCoveredBranches;
  }

  return {
    totalNodes,
    coveredNodes,
    totalBranches,
    coveredBranches,
    byMachine,
  };
}

export function runScenarioMatrix(
  rootGraph: SagaGraph,
  scenarios: SimulationScenario[],
  registry: Record<string, SagaGraph> = {}
): ScenarioMatrixReport {
  const runs: ScenarioRunReport[] = [];

  for (const scenario of scenarios) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const result = runSagaSimulation(
      rootGraph,
      scenario.initialContext,
      scenario.scopedOverrides,
      { subMachineGraphs: registry }
    );
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const assertions = evaluateScenarioAssertions(result, scenario.assertions);
    const passed =
      !result.error && assertions.every((a) => a.passed);

    runs.push({
      scenario,
      result,
      assertions,
      passed,
      durationMs: Math.max(0.1, Number((t1 - t0).toFixed(2))),
    });
  }

  const coverage = computeWorkspaceCoverage(
    rootGraph,
    registry,
    runs.map((r) => r.result)
  );

  return {
    rootMachineName: rootGraph.meta.name,
    executedAt: new Date().toISOString(),
    runs,
    passedCount: runs.filter((r) => r.passed).length,
    failedCount: runs.filter((r) => !r.passed).length,
    coverage,
  };
}

export function exportSingleSimulationMarkdown(
  result: SimulationResult,
  initialContext: Record<string, unknown>,
  overrides: Record<string, NodeSimulationOverride>,
  scenarioName?: string
): string {
  const lines: string[] = [];
  lines.push(`# Seata Saga Simulation Diagnostic Report`);
  lines.push('');
  lines.push(`- **Root State Machine**: \`${result.rootMachineName}\``);
  if (scenarioName) lines.push(`- **Scenario**: ${scenarioName}`);
  lines.push(`- **Final Status**: \`${result.finalStatus}\``);
  lines.push(`- **Total Steps**: ${result.steps.length}`);
  const wfData = result.finalContext.workflowdata as Record<string, unknown> | undefined;
  if (wfData && typeof wfData === 'object') {
    lines.push(
      `- **Workflow Response**: HTTP \`${String(wfData._finalHttpCode ?? '-')}\` · \`${String(wfData.finalStatus ?? '-')}\``
    );
  }
  if (result.allCompensatedStates.length > 0) {
    lines.push(
      `- **Compensations Executed**: ${result.allCompensatedStates
        .map((c) => `\`${c.machineName}.${c.stateName}\` (${c.succeeded ? 'SU' : 'FAILED'})`)
        .join(', ')}`
    );
  }
  lines.push('');

  lines.push('## Initial Context');
  lines.push('```json');
  lines.push(JSON.stringify(initialContext, null, 2));
  lines.push('```');
  lines.push('');

  const activeOverrides = Object.entries(overrides).filter(
    ([, v]) => v.outcome !== 'SU' || v.mockResult !== undefined
  );
  if (activeOverrides.length > 0) {
    lines.push('## Active Node Overrides');
    lines.push('| Machine :: Node | Outcome | Mock Payload |');
    lines.push('| --- | --- | --- |');
    for (const [k, v] of activeOverrides) {
      const payload = v.mockResult !== undefined ? JSON.stringify(v.mockResult) : v.exceptionClass ?? '-';
      lines.push(`| \`${k}\` | \`${v.outcome}\` | \`${payload}\` |`);
    }
    lines.push('');
  }

  lines.push('## Execution Trace');
  lines.push('| # | Machine | State | Phase | Status | Detail |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const s of result.steps) {
    const indent = s.depth && s.depth > 0 ? '↳ '.repeat(Math.min(s.depth, 3)) : '';
    lines.push(
      `| ${s.stepNumber} | \`${s.machineName}\` | ${indent}\`${s.nodeName}\` | ${s.phase} | \`${s.status}\` | ${s.detail.replace(/\|/g, '\\|')} |`
    );
  }
  lines.push('');

  lines.push('## Final Context');
  lines.push('```json');
  lines.push(JSON.stringify(result.finalContext, null, 2));
  lines.push('```');
  return lines.join('\n');
}

export function exportMatrixReportMarkdown(report: ScenarioMatrixReport): string {
  const lines: string[] = [];
  const nodePct =
    report.coverage.totalNodes > 0
      ? Math.round((report.coverage.coveredNodes / report.coverage.totalNodes) * 100)
      : 0;
  const branchPct =
    report.coverage.totalBranches > 0
      ? Math.round((report.coverage.coveredBranches / report.coverage.totalBranches) * 100)
      : 0;

  lines.push(`# Seata Saga Scenario Matrix Report — \`${report.rootMachineName}\``);
  lines.push('');
  lines.push(`- **Executed At**: ${report.executedAt}`);
  lines.push(`- **Pass Rate**: ${report.passedCount} / ${report.runs.length} passed (${report.failedCount} failed)`);
  lines.push(
    `- **Workspace Coverage**: Nodes ${report.coverage.coveredNodes}/${report.coverage.totalNodes} (${nodePct}%) · Branches ${report.coverage.coveredBranches}/${report.coverage.totalBranches} (${branchPct}%)`
  );
  lines.push('');

  lines.push('## Scenario Results');
  lines.push('| Status | Scenario | Steps | Final Status | HTTP / Business | Assertions |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const run of report.runs) {
    const wf = run.result.finalContext.workflowdata as Record<string, unknown> | undefined;
    const biz = wf
      ? `HTTP ${String(wf._finalHttpCode ?? '-')} / ${String(wf.finalStatus ?? '-')}`
      : String(run.result.finalContext.finalStatus ?? '-');
    const assertSummary =
      run.assertions.length === 0
        ? '-'
        : run.assertions
            .map((a) => `${a.passed ? 'PASS' : 'FAIL'}: ${a.message}`)
            .join('; ');
    lines.push(
      `| ${run.passed ? 'PASS' : 'FAIL'} | ${run.scenario.name} | ${run.result.steps.length} | \`${run.result.finalStatus}\` | \`${biz}\` | ${assertSummary.replace(/\|/g, '\\|')} |`
    );
  }
  lines.push('');

  lines.push('## Per-Machine Coverage');
  lines.push('| Machine | Nodes Covered | Branches Covered | Uncovered States |');
  lines.push('| --- | --- | --- | --- |');
  for (const [mName, mCov] of Object.entries(report.coverage.byMachine)) {
    lines.push(
      `| \`${mName}\` | ${mCov.coveredNodes}/${mCov.totalNodes} | ${mCov.coveredBranches}/${mCov.totalBranches} | ${mCov.uncoveredNodeIds.length > 0 ? mCov.uncoveredNodeIds.map((n) => `\`${n}\``).join(', ') : 'All covered'} |`
    );
  }

  return lines.join('\n');
}
