import type { SimulationResult, SimulationStep } from './types';
import type { TrafficLogEntry } from '../projectSim/types';

export interface StepIoLens {
  id: string;
  labelZh: string;
  labelEn: string;
  hintZh?: string;
  hintEn?: string;
  data: unknown;
  isPrimary?: boolean;
  badgeText?: string;
}

export interface ResolvedStepIo {
  inputLenses: StepIoLens[];
  outputLenses: StepIoLens[];
  linkedTrafficLog?: TrafficLogEntry;
  summary: {
    inputKindZh: string;
    inputKindEn: string;
    outputKindZh: string;
    outputKindEn: string;
    hasHttpCall: boolean;
    hasMappedOutput: boolean;
    hasInputTemplate: boolean;
    hasOutputTemplate: boolean;
    contextChangedCount: number;
  };
}

export type TimelineFilterKind = 'all' | 'http' | 'changed' | 'compensation' | 'errors';

export interface TimelineFilterCounts {
  all: number;
  http: number;
  changed: number;
  compensation: number;
  errors: number;
}

export interface JsonValueStats {
  bytes: number;
  formattedSize: string;
  summaryLabel: string;
}

export interface JsonSearchMatchResult {
  matchedPaths: Set<string>;
  ancestorPaths: Set<string>;
  matchCount: number;
}

function findLinkedTrafficLog(
  step: SimulationStep,
  trafficLogs?: TrafficLogEntry[]
): TrafficLogEntry | undefined {
  if (!trafficLogs || trafficLogs.length === 0) return undefined;
  if (step.trafficLogId) {
    const exact = trafficLogs.find((log) => log.id === step.trafficLogId);
    if (exact) return exact;
  }
  if (step.externalOpId) {
    return trafficLogs.find(
      (log) =>
        log.opId === step.externalOpId &&
        (!log.sagaStateName || log.sagaStateName === step.nodeName) &&
        (!log.sagaMachineName || log.sagaMachineName === step.machineName)
    );
  }
  return undefined;
}

function deriveMappedOutputFromStep(step: SimulationStep): Record<string, unknown> | undefined {
  if (step.mappedOutput && Object.keys(step.mappedOutput).length > 0) {
    return step.mappedOutput;
  }
  if (!step.contextDiff || step.contextDiff.length === 0) return undefined;
  const derived: Record<string, unknown> = {};
  for (const diff of step.contextDiff) {
    if (diff.kind !== 'removed') {
      derived[diff.key] = diff.after;
    }
  }
  return Object.keys(derived).length > 0 ? derived : undefined;
}

function buildChoiceEvaluatedOperands(step: SimulationStep): Record<string, unknown> {
  const vars: Record<string, unknown> = {};
  for (const branch of step.choiceEvaluations ?? []) {
    for (const clause of branch.clauses ?? []) {
      for (const op of clause.resolvedOperands ?? []) {
        if (op.token && !(op.token in vars)) {
          vars[op.token] = op.value;
        }
      }
    }
  }
  return vars;
}

function buildChoiceDecisionOutput(step: SimulationStep): Record<string, unknown> {
  const branches = step.choiceEvaluations ?? [];
  const matched = branches.find((b) => b.matched);
  return {
    decision: matched ? (matched.isDefault ? 'DEFAULT' : 'MATCHED') : 'NO_MATCH',
    targetState: matched?.target ?? null,
    matchedExpression: matched
      ? matched.isDefault
        ? 'Default'
        : matched.expression ?? ''
      : null,
    isDefault: Boolean(matched?.isDefault),
    evaluatedBranches: branches.map((b) => ({
      target: b.target,
      expression: b.isDefault ? 'Default' : b.expression ?? '',
      matched: b.matched,
      ...(b.error ? { error: b.error } : {}),
    })),
  };
}

function buildHttpRequestPayload(log: TrafficLogEntry): Record<string, unknown> {
  const out: Record<string, unknown> = {
    method: log.method,
    path: log.path,
    opId: log.opId,
  };
  if (log.pathParams && Object.keys(log.pathParams).length > 0) {
    out.pathParams = log.pathParams;
  }
  if (log.queryParams && Object.keys(log.queryParams).length > 0) {
    out.queryParams = log.queryParams;
  }
  if (log.requestHeaders && Object.keys(log.requestHeaders).length > 0) {
    out.headers = log.requestHeaders;
  }
  out.body = log.requestBody ?? null;
  return out;
}

function buildHttpResponsePayload(log: TrafficLogEntry): Record<string, unknown> {
  const out: Record<string, unknown> = {
    httpStatus: log.responseStatus,
    latencyMs: log.latencyMs,
  };
  if (log.matchedRuleIndex !== null && log.matchedRuleIndex !== undefined) {
    out.matchedRule = `#${log.matchedRuleIndex + 1}${
      log.matchedRuleName ? ` (${log.matchedRuleName})` : ''
    }`;
  }
  if (log.overrideApplied) {
    out.overrideApplied = log.overrideApplied;
  }
  if (log.responseHeaders && Object.keys(log.responseHeaders).length > 0) {
    out.headers = log.responseHeaders;
  }
  out.body = log.responseBody ?? null;
  return out;
}

/**
 * Resolves rich, semantically accurate Input & Output JSON lenses for EVERY timeline node type
 * (StartState, ServiceTask, ScriptTask, Choice, SubStateMachine, CompensationTrigger, Succeed, Fail).
 * Fully backward-compatible with historical SimulationStep snapshots lacking newer metadata fields.
 */
export function resolveStepIoPayloads(
  step: SimulationStep,
  trafficLogs?: TrafficLogEntry[]
): ResolvedStepIo {
  const linkedTrafficLog = findLinkedTrafficLog(step, trafficLogs);
  const mappedOutput = deriveMappedOutputFromStep(step);
  const contextBefore = step.contextBefore ?? step.contextSnapshot ?? {};
  const contextAfter = step.contextSnapshot ?? {};
  const contextChangedCount = step.contextDiff?.length ?? 0;

  const inputLenses: StepIoLens[] = [];
  const outputLenses: StepIoLens[] = [];

  let inputKindZh = '節點 Input';
  let inputKindEn = 'Node Input';
  let outputKindZh = '節點 Output';
  let outputKindEn = 'Node Output';

  switch (step.nodeType) {
    case 'StartState': {
      inputKindZh = '初始輸入參數';
      inputKindEn = 'Initial Parameters';
      outputKindZh = '初始化狀態';
      outputKindEn = 'Initialized State';

      inputLenses.push({
        id: 'start-input',
        labelZh: '初始輸入參數',
        labelEn: 'Initial Params',
        hintZh: '傳入此狀態機啟動時的初始參數物件',
        hintEn: 'Initial parameter object passed when starting this state machine',
        data: step.resolvedInput !== undefined ? step.resolvedInput : contextBefore,
        isPrimary: true,
      });

      outputLenses.push({
        id: 'start-output',
        labelZh: '初始 Context',
        labelEn: 'Initial Context',
        hintZh: 'StartState 建立的狀態機起始 Context',
        hintEn: 'Starting Saga Context established by StartState',
        data: contextAfter,
        isPrimary: true,
      });

      if (step.rawResult !== undefined) {
        outputLenses.push({
          id: 'start-meta',
          labelZh: '啟動資訊',
          labelEn: 'Start Metadata',
          data: step.rawResult,
        });
      }
      break;
    }

    case 'Choice': {
      inputKindZh = '求值變數';
      inputKindEn = 'Evaluated Vars';
      outputKindZh = '路由決策';
      outputKindEn = 'Routing Decision';

      const operands = buildChoiceEvaluatedOperands(step);
      const hasOperands = Object.keys(operands).length > 0;

      if (hasOperands) {
        inputLenses.push({
          id: 'choice-operands',
          labelZh: '條件求值變數',
          labelEn: 'Evaluated Vars',
          hintZh: 'Choice 分支條件運算式實際讀取的執行期變數值',
          hintEn: 'Runtime variable values read by Choice branch expressions',
          data: operands,
          isPrimary: true,
          badgeText: `${Object.keys(operands).length}`,
        });
      }

      inputLenses.push({
        id: 'context-before',
        labelZh: '完整 Context',
        labelEn: 'Full Context',
        hintZh: '進入 Choice 判斷前的完整 Saga Context',
        hintEn: 'Full Saga Context entering this Choice state',
        data: contextBefore,
        isPrimary: !hasOperands,
      });

      outputLenses.push({
        id: 'choice-decision',
        labelZh: '分支決策結果',
        labelEn: 'Routing Decision',
        hintZh: 'Choice 條件逐條比對後的最終路由決策與目標節點',
        hintEn: 'Final routing decision and evaluated branch outcomes',
        data: buildChoiceDecisionOutput(step),
        isPrimary: true,
      });

      outputLenses.push({
        id: 'context-after',
        labelZh: '執行後 Context',
        labelEn: 'Context After',
        data: contextAfter,
      });
      break;
    }

    case 'CompensationTrigger': {
      inputKindZh = '待補償堆疊';
      inputKindEn = 'Compensation Stack';
      outputKindZh = '觸發回滾摘要';
      outputKindEn = 'Unwind Trigger';

      const stack = step.compensationStackSnapshot ?? [];
      const unwindOrder = [...stack].reverse().map((e, i) => ({
        order: i + 1,
        machineName: e.machineName,
        forwardState: e.sourceNodeName,
        compensateState: e.compNodeName,
        state: e.state,
      }));

      inputLenses.push({
        id: 'comp-stack',
        labelZh: 'LIFO 待補償堆疊',
        labelEn: 'LIFO Pending Stack',
        hintZh: '觸發 CompensationTrigger 時已註冊的逆序補償任務堆疊',
        hintEn: 'Registered compensable tasks awaiting LIFO unwind',
        data: {
          triggerNode: step.nodeName,
          machineName: step.machineName,
          pendingCount: unwindOrder.length,
          stackTopFirst: unwindOrder,
        },
        isPrimary: true,
        badgeText: `${unwindOrder.length}`,
      });

      inputLenses.push({
        id: 'context-before',
        labelZh: '觸發前 Context',
        labelEn: 'Context Before',
        data: contextBefore,
      });

      outputLenses.push({
        id: 'comp-trigger-output',
        labelZh: '補償觸發結果',
        labelEn: 'Trigger Outcome',
        hintZh: '觸發逆序補償的執行目標清單與狀態',
        hintEn: 'Triggered LIFO compensation summary and target order',
        data: {
          action: 'LIFO_UNWIND_TRIGGERED',
          status: step.status,
          unwindCount: unwindOrder.length,
          targets: unwindOrder.map((u) => u.compensateState),
          detail: step.detail,
        },
        isPrimary: true,
      });

      outputLenses.push({
        id: 'context-after',
        labelZh: '執行後 Context',
        labelEn: 'Context After',
        data: contextAfter,
      });
      break;
    }

    case 'SubStateMachine': {
      inputKindZh = '子流程 Input';
      inputKindEn = 'Sub-Machine Input';
      outputKindZh = '子流程 Output';
      outputKindEn = 'Sub-Machine Output';

      const subInput =
        step.resolvedInput !== undefined ? step.resolvedInput : contextBefore;
      inputLenses.push({
        id: 'sub-input',
        labelZh: '子流程 Input',
        labelEn: 'Sub-Machine Input',
        hintZh: '傳入子狀態機的解析後輸入參數',
        hintEn: 'Resolved input parameters passed into the sub-state machine',
        data: subInput,
        isPrimary: true,
      });

      if (step.inputTemplate !== undefined) {
        inputLenses.push({
          id: 'input-template',
          labelZh: 'SpEL 範本',
          labelEn: 'Input Template',
          data: step.inputTemplate,
        });
      }

      inputLenses.push({
        id: 'context-before',
        labelZh: '父流程 Context',
        labelEn: 'Parent Context',
        data: contextBefore,
      });

      const subOutput =
        step.rawResult !== undefined
          ? step.rawResult
          : {
              nodeName: step.nodeName,
              status: step.status,
              detail: step.detail,
              context: contextAfter,
            };

      outputLenses.push({
        id: 'sub-output',
        labelZh: '子流程回傳',
        labelEn: 'Sub-Machine Return',
        hintZh: '子狀態機執行結果或進入狀態資訊',
        hintEn: 'Sub-state machine return context or entry snapshot',
        data: subOutput,
        isPrimary: true,
      });

      if (mappedOutput) {
        outputLenses.push({
          id: 'mapped-output',
          labelZh: '寫入父 Context',
          labelEn: 'Mapped Output',
          data: mappedOutput,
          badgeText: `${Object.keys(mappedOutput).length}`,
        });
      }

      if (step.outputTemplate !== undefined) {
        outputLenses.push({
          id: 'output-template',
          labelZh: 'Output 範本',
          labelEn: 'Output Template',
          data: step.outputTemplate,
        });
      }

      outputLenses.push({
        id: 'context-after',
        labelZh: '執行後 Context',
        labelEn: 'Context After',
        data: contextAfter,
      });
      break;
    }

    case 'Succeed':
    case 'Fail': {
      inputKindZh = '進入終止 Context';
      inputKindEn = 'Incoming Context';
      outputKindZh = step.nodeType === 'Succeed' ? '成功終止結果' : '失敗終止結果';
      outputKindEn = step.nodeType === 'Succeed' ? 'Success Outcome' : 'Failure Outcome';

      inputLenses.push({
        id: 'terminal-input',
        labelZh: '進入終止 Context',
        labelEn: 'Incoming Context',
        hintZh: '抵達終止節點前的完整 Saga Context',
        hintEn: 'Saga Context arriving at this terminal state',
        data: contextBefore,
        isPrimary: true,
      });

      outputLenses.push({
        id: 'terminal-output',
        labelZh: step.nodeType === 'Succeed' ? '終止輸出摘要' : '失敗輸出摘要',
        labelEn: step.nodeType === 'Succeed' ? 'Terminal Output' : 'Failure Output',
        hintZh: '狀態機終止狀態與最終 Context 輸出',
        hintEn: 'Final state machine status and output context',
        data: {
          finalStatus: step.status,
          machineName: step.machineName,
          terminalNode: step.nodeName,
          detail: step.detail,
          finalContext: contextAfter,
        },
        isPrimary: true,
      });

      outputLenses.push({
        id: 'context-after',
        labelZh: '最終 Context',
        labelEn: 'Final Context',
        data: contextAfter,
      });
      break;
    }

    case 'ScriptTask':
    case 'ServiceTask':
    default: {
      const isScript = step.nodeType === 'ScriptTask';
      inputKindZh = isScript ? '腳本 Input' : '解析後 Input';
      inputKindEn = isScript ? 'Script Input' : 'Resolved Input';
      outputKindZh = isScript ? '腳本回傳值' : '任務回傳 (#root)';
      outputKindEn = isScript ? 'Script Return' : 'Task Return (#root)';

      const hasResolvedInput = step.resolvedInput !== undefined;
      const isSimulatedCrash =
        step.status === 'UN' &&
        !hasResolvedInput &&
        step.rawResult === undefined &&
        /崩潰|crash/i.test(`${step.detail} ${step.detailEn}`);

      inputLenses.push({
        id: 'resolved-input',
        labelZh: isScript ? '解析後 Input' : '解析後 Input',
        labelEn: 'Resolved Input',
        hintZh: step.serviceName
          ? `傳入 ${step.serviceName}.${step.serviceMethod ?? ''}() 的 SpEL 解析後參數`
          : 'SpEL 表達式解析後的節點輸入參數',
        hintEn: step.serviceName
          ? `SpEL-resolved arguments passed to ${step.serviceName}.${step.serviceMethod ?? ''}()`
          : 'SpEL-resolved input parameters for this node',
        data: hasResolvedInput ? step.resolvedInput : contextBefore,
        isPrimary: true,
      });

      if (linkedTrafficLog) {
        inputLenses.push({
          id: 'http-request',
          labelZh: 'HTTP 請求',
          labelEn: 'HTTP Request',
          hintZh: `實際發送至外部 Mock API (${linkedTrafficLog.method} ${linkedTrafficLog.path}) 的請求內容`,
          hintEn: `Actual HTTP request sent to external Mock API (${linkedTrafficLog.method} ${linkedTrafficLog.path})`,
          data: buildHttpRequestPayload(linkedTrafficLog),
          badgeText: linkedTrafficLog.method,
        });
      }

      if (step.inputTemplate !== undefined) {
        inputLenses.push({
          id: 'input-template',
          labelZh: 'SpEL 範本',
          labelEn: 'Input Template',
          hintZh: 'YAML / JSON 狀態定義中的原始 Input SpEL 範本',
          hintEn: 'Raw Input SpEL template from state machine definition',
          data: step.inputTemplate,
        });
      }

      inputLenses.push({
        id: 'context-before',
        labelZh: '執行前 Context',
        labelEn: 'Context Before',
        hintZh: '進入此節點前的完整 Saga Context',
        hintEn: 'Full Saga Context prior to executing this node',
        data: contextBefore,
      });

      const primaryOutputData = isSimulatedCrash
        ? {
            status: 'UN',
            errorCode: 'SIMULATED_CRASH',
            crashedAt: `${step.machineName}::${step.nodeName}`,
            detail: step.detail,
          }
        : step.rawResult !== undefined
          ? step.rawResult
          : mappedOutput !== undefined
            ? mappedOutput
            : {
                status: step.status,
                detail: step.detail,
              };

      outputLenses.push({
        id: 'raw-result',
        labelZh: isScript ? '腳本回傳 (#root)' : '任務回傳 (#root)',
        labelEn: isScript ? 'Script Return' : 'Return (#root)',
        hintZh: '服務或腳本執行後直接回傳的原始 #root 物件',
        hintEn: 'Raw #root return payload from service bean or script execution',
        data: primaryOutputData,
        isPrimary: true,
      });

      if (mappedOutput) {
        outputLenses.push({
          id: 'mapped-output',
          labelZh: '寫入 Context',
          labelEn: 'Mapped Output',
          hintZh: '經由 Seata Output 映射規則寫回 Saga Context 的欄位與值',
          hintEn: 'Fields written into Saga Context via Seata Output mapping',
          data: mappedOutput,
          badgeText: `${Object.keys(mappedOutput).length}`,
        });
      }

      if (linkedTrafficLog) {
        outputLenses.push({
          id: 'http-response',
          labelZh: 'HTTP 回應',
          labelEn: 'HTTP Response',
          hintZh: `外部 Mock API 回傳的 HTTP 狀態碼、規則命中與 Response Body`,
          hintEn: `External Mock API HTTP status, matched rule, and response body`,
          data: buildHttpResponsePayload(linkedTrafficLog),
          badgeText: `${linkedTrafficLog.responseStatus}`,
        });
      }

      if (step.outputTemplate !== undefined) {
        outputLenses.push({
          id: 'output-template',
          labelZh: 'Output 範本',
          labelEn: 'Output Template',
          hintZh: 'YAML / JSON 狀態定義中的原始 Output 映射表達式',
          hintEn: 'Raw Output SpEL mapping definition from state machine',
          data: step.outputTemplate,
        });
      }

      outputLenses.push({
        id: 'context-after',
        labelZh: '執行後 Context',
        labelEn: 'Context After',
        hintZh: '此節點完成後的完整 Saga Context 快照',
        hintEn: 'Full Saga Context snapshot after this node completed',
        data: contextAfter,
      });
      break;
    }
  }

  return {
    inputLenses,
    outputLenses,
    linkedTrafficLog,
    summary: {
      inputKindZh,
      inputKindEn,
      outputKindZh,
      outputKindEn,
      hasHttpCall: Boolean(linkedTrafficLog || step.externalOpId),
      hasMappedOutput: Boolean(mappedOutput && Object.keys(mappedOutput).length > 0),
      hasInputTemplate: step.inputTemplate !== undefined,
      hasOutputTemplate: step.outputTemplate !== undefined,
      contextChangedCount,
    },
  };
}

export function formatJsonPath(segments: Array<string | number>): string {
  if (segments.length === 0) return '$';
  let path = '$';
  for (const seg of segments) {
    if (typeof seg === 'number') {
      path += `[${seg}]`;
    } else if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(seg)) {
      path += `.${seg}`;
    } else {
      path += `[${JSON.stringify(seg)}]`;
    }
  }
  return path;
}

export function formatSeataSpelPath(segments: Array<string | number>): string {
  if (segments.length === 0) return '$.#root';
  let path = '$';
  for (const seg of segments) {
    if (typeof seg === 'number') {
      path += `[${seg}]`;
    } else {
      path += `.[${seg}]`;
    }
  }
  return path;
}

export function safeJsonStringify(value: unknown, pretty = true): string {
  if (value === undefined) return 'null';
  try {
    return pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value);
  } catch {
    return JSON.stringify(String(value));
  }
}

export function computeJsonStats(value: unknown, isZh = true): JsonValueStats {
  const text = safeJsonStringify(value, false);
  const bytes = new TextEncoder().encode(text).length;
  const formattedSize =
    bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;

  let summaryLabel: string;
  if (value === null || value === undefined) {
    summaryLabel = 'null';
  } else if (Array.isArray(value)) {
    summaryLabel = isZh ? `${value.length} 項目` : `${value.length} items`;
  } else if (typeof value === 'object') {
    const count = Object.keys(value as Record<string, unknown>).length;
    summaryLabel = isZh ? `${count} 欄位` : `${count} keys`;
  } else {
    summaryLabel = typeof value;
  }

  return { bytes, formattedSize, summaryLabel };
}

/**
 * Recursively walks a JSON value and returns all paths whose key or primitive value
 * matches the search query (case-insensitive), plus all ancestor paths so a Tree View
 * can auto-expand directly to every hit.
 */
export function searchJsonTree(value: unknown, rawQuery: string): JsonSearchMatchResult {
  const matchedPaths = new Set<string>();
  const ancestorPaths = new Set<string>();
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return { matchedPaths, ancestorPaths, matchCount: 0 };
  }

  const markAncestors = (segments: Array<string | number>) => {
    for (let i = 0; i < segments.length; i += 1) {
      ancestorPaths.add(formatJsonPath(segments.slice(0, i)));
    }
  };

  const walk = (node: unknown, segments: Array<string | number>, keyName?: string) => {
    const currentPath = formatJsonPath(segments);
    let hit = false;

    if (keyName !== undefined && keyName.toLowerCase().includes(query)) {
      hit = true;
    }

    if (node === null || node === undefined) {
      if ('null'.includes(query)) hit = true;
    } else if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
      if (String(node).toLowerCase().includes(query)) hit = true;
    } else if (Array.isArray(node)) {
      node.forEach((child, idx) => {
        walk(child, [...segments, idx]);
      });
    } else if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        walk(v, [...segments, k], k);
      }
    }

    if (hit) {
      matchedPaths.add(currentPath);
      markAncestors(segments);
    }
  };

  walk(value, []);
  return {
    matchedPaths,
    ancestorPaths,
    matchCount: matchedPaths.size,
  };
}

export function matchesTimelineFilter(
  step: SimulationStep,
  filter: TimelineFilterKind
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'http':
      return Boolean(step.trafficLogId || step.externalOpId || step.httpStatus !== undefined);
    case 'changed':
      return (step.contextDiff?.length ?? 0) > 0;
    case 'compensation':
      return step.phase === 'compensation' || step.nodeType === 'CompensationTrigger';
    case 'errors':
      return (
        step.status === 'FA' ||
        step.status === 'UN' ||
        step.nodeType === 'Fail' ||
        (step.spelErrors?.length ?? 0) > 0
      );
  }
}

export function computeTimelineFilterCounts(steps: SimulationStep[]): TimelineFilterCounts {
  let http = 0;
  let changed = 0;
  let compensation = 0;
  let errors = 0;
  for (const s of steps) {
    if (matchesTimelineFilter(s, 'http')) http += 1;
    if (matchesTimelineFilter(s, 'changed')) changed += 1;
    if (matchesTimelineFilter(s, 'compensation')) compensation += 1;
    if (matchesTimelineFilter(s, 'errors')) errors += 1;
  }
  return {
    all: steps.length,
    http,
    changed,
    compensation,
    errors,
  };
}

export function buildTraceIoExportPayload(
  result: SimulationResult,
  trafficLogs?: TrafficLogEntry[]
): Record<string, unknown> {
  return {
    rootMachineName: result.rootMachineName,
    finalStatus: result.finalStatus,
    stepCount: result.steps.length,
    exportedAt: new Date().toISOString(),
    steps: result.steps.map((step) => {
      const resolved = resolveStepIoPayloads(step, trafficLogs);
      const primaryIn = resolved.inputLenses.find((l) => l.isPrimary) ?? resolved.inputLenses[0];
      const primaryOut = resolved.outputLenses.find((l) => l.isPrimary) ?? resolved.outputLenses[0];
      const mappedLens = resolved.outputLenses.find((l) => l.id === 'mapped-output');
      const httpReqLens = resolved.inputLenses.find((l) => l.id === 'http-request');
      const httpResLens = resolved.outputLenses.find((l) => l.id === 'http-response');

      return {
        stepNumber: step.stepNumber,
        machineName: step.machineName,
        nodeName: step.nodeName,
        nodeType: step.nodeType,
        phase: step.phase,
        status: step.status,
        ...(step.durationMs !== undefined ? { durationMs: step.durationMs } : {}),
        ...(step.serviceName
          ? { service: `${step.serviceName}.${step.serviceMethod ?? ''}()` }
          : {}),
        input: primaryIn?.data ?? null,
        output: primaryOut?.data ?? null,
        ...(mappedLens ? { mappedOutput: mappedLens.data } : {}),
        ...(httpReqLens && httpResLens
          ? {
              httpCall: {
                request: httpReqLens.data,
                response: httpResLens.data,
              },
            }
          : {}),
        ...(step.spelErrors && step.spelErrors.length > 0
          ? { spelErrors: step.spelErrors }
          : {}),
      };
    }),
    finalContext: result.finalContext,
  };
}
