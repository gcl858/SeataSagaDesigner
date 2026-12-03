import type { SagaGraph } from '../saga/types';
import type {
  FileExtractedItem,
  FileReferenceEdge,
  FileRoleCategory,
  FileUnusedKind,
  FileUsageStatus,
  FileUsageTarget,
  LoadedOpenApiOperation,
  LoadedProjectBundle,
  ProjectFileLineageEntry,
  ProjectFileLineageReport,
  ProjectSimConfig,
  ProjectValidationReport,
  ScenarioDefinition,
  SyntheticSourceItem,
} from './types';

export interface AnalyzeFileLineageInput {
  bundle: LoadedProjectBundle;
  effectiveEntryOps: LoadedOpenApiOperation[];
  effectiveMachineGraphs: Record<string, SagaGraph>;
  designerSyncEnabled: boolean;
  designerOverriddenMachines: string[];
  scenarios: ScenarioDefinition[];
  config: ProjectSimConfig;
  pluginLoadResult: {
    loadedFiles: string[];
    registeredBeans: string[];
    errors: Array<{ file: string; error: string }>;
  };
  validationReport?: ProjectValidationReport;
}

function safeParseJson<T>(raw: string | undefined): T | undefined {
  if (!raw || !raw.trim()) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

function splitPathParts(filePath: string): {
  name: string;
  directory: string;
  extension: string;
} {
  const slash = filePath.lastIndexOf('/');
  const name = slash >= 0 ? filePath.slice(slash + 1) : filePath;
  const directory = slash >= 0 ? filePath.slice(0, slash) : '';
  const dot = name.lastIndexOf('.');
  const extension = dot >= 0 ? name.slice(dot).toLowerCase() : '';
  return { name, directory, extension };
}

function byteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  return text.length;
}

function addUniqueRef(list: FileReferenceEdge[], edge: FileReferenceEdge) {
  if (!edge.path) return;
  const exists = list.some((e) => e.path === edge.path && e.relationEn === edge.relationEn);
  if (!exists) list.push(edge);
}

/**
 * Analyzes every file in a loaded project bundle to produce a complete, deterministic
 * provenance and usage report: which files are active, metadata-only, errored, or unused,
 * where each file is consumed in Project Mode, cross-file references, and synthetic/override sources.
 */
export function analyzeProjectFileLineage(
  input: AnalyzeFileLineageInput
): ProjectFileLineageReport {
  const {
    bundle,
    effectiveEntryOps,
    effectiveMachineGraphs,
    designerSyncEnabled,
    designerOverriddenMachines,
    scenarios,
    config,
    pluginLoadResult,
    validationReport,
  } = input;

  const fileSet = new Set(bundle.files.map((f) => f.path));

  // Build lookup indexes from loaded bundle
  const internalOpsByFile = new Map<string, LoadedOpenApiOperation[]>();
  for (const op of bundle.internalOps) {
    const arr = internalOpsByFile.get(op.specFile) ?? [];
    arr.push(op);
    internalOpsByFile.set(op.specFile, arr);
  }

  const externalOpsByFile = new Map<string, LoadedOpenApiOperation[]>();
  const externalOpById = new Map<string, LoadedOpenApiOperation>();
  const ruleFileConsumers = new Map<
    string,
    Array<{ op: LoadedOpenApiOperation; ruleCount: number }>
  >();

  for (const op of bundle.externalOps) {
    const arr = externalOpsByFile.get(op.specFile) ?? [];
    arr.push(op);
    externalOpsByFile.set(op.specFile, arr);
    externalOpById.set(op.opId, op);

    for (const rf of op.rulesFiles) {
      const ruleCount = op.rules.filter((r) => r.sourceFile === rf).length;
      const list = ruleFileConsumers.get(rf) ?? [];
      list.push({ op, ruleCount });
      ruleFileConsumers.set(rf, list);
    }
  }

  const stateLangByFile = new Map(bundle.stateLangs.map((s) => [s.file, s]));
  const stateLangById = new Map(bundle.stateLangs.map((s) => [s.id, s]));
  const layoutSidecarToMachine = new Map<string, { machineId: string; sagaFile: string }>();
  for (const sl of bundle.stateLangs) {
    if (sl.layoutFile) {
      layoutSidecarToMachine.set(sl.layoutFile, { machineId: sl.id, sagaFile: sl.file });
    }
  }

  const mockPluginByFile = new Map(bundle.mockPluginFiles.map((p) => [p.file, p]));
  const beanNameToPluginFile = new Map<string, string>();
  for (const p of bundle.mockPluginFiles) {
    for (const b of p.discoveredBeans) {
      beanNameToPluginFile.set(b, p.file);
    }
  }
  const loadedPluginFiles = new Set(pluginLoadResult.loadedFiles);
  const pluginErrorByFile = new Map(pluginLoadResult.errors.map((e) => [e.file, e.error]));

  const javaBeanByFile = new Map(bundle.javaBeans.map((b) => [b.file, b]));
  const reconByFile = new Map(bundle.reconciliationProfiles.map((r) => [r.file, r]));
  const specParseErrByFile = new Map(bundle.specParseErrors.map((e) => [e.file, e]));

  const ruleIncludeErrByFile = new Map<string, string[]>();
  for (const op of [...bundle.internalOps, ...bundle.externalOps]) {
    for (const err of op.ruleIncludeErrors) {
      if (fileSet.has(err.file)) {
        const arr = ruleIncludeErrByFile.get(err.file) ?? [];
        arr.push(err.reason);
        ruleIncludeErrByFile.set(err.file, arr);
      }
    }
  }

  const stateLangParseErrByFile = new Map<string, string>();
  for (const w of bundle.warnings) {
    const m = /^StateLang parse error in '([^']+)':\s*(.+)$/.exec(w);
    if (m) stateLangParseErrByFile.set(m[1], m[2]);
  }

  const issuesByFile = new Map<string, string[]>();
  if (validationReport) {
    for (const issue of validationReport.issues) {
      if (!issue.file) continue;
      const normalized = issue.file.includes('#') ? issue.file.split('#')[0] : issue.file;
      const arr = issuesByFile.get(normalized) ?? [];
      arr.push(issue.id);
      issuesByFile.set(normalized, arr);
    }
  }

  // Scan StateLang graphs for cross-references to child machines, external ops, and plugin beans
  const externalOpCallers = new Map<string, Array<{ machineId: string; sagaFile: string; nodeName: string }>>();
  const pluginFileCallers = new Map<string, Array<{ machineId: string; sagaFile: string; nodeName: string; beanName: string }>>();
  const childMachineCallers = new Map<string, Array<{ machineId: string; sagaFile: string; nodeName: string }>>();
  const sagaOutgoingRefs = new Map<string, FileReferenceEdge[]>();

  for (const sl of bundle.stateLangs) {
    const graph = effectiveMachineGraphs[sl.id] ?? sl.graph;
    const refs: FileReferenceEdge[] = [];
    if (sl.layoutFile && fileSet.has(sl.layoutFile)) {
      addUniqueRef(refs, {
        path: sl.layoutFile,
        relationZh: '配對畫布座標側車檔',
        relationEn: 'Paired layout sidecar',
      });
    }

    for (const node of graph.nodes) {
      if (node.type === 'SubStateMachine') {
        const targetName = (node.stateMachineName ?? '').trim();
        const targetSl = targetName ? stateLangById.get(targetName) : undefined;
        if (targetSl) {
          addUniqueRef(refs, {
            path: targetSl.file,
            relationZh: `子狀態機呼叫 (${node.name})`,
            relationEn: `SubStateMachine call (${node.name})`,
          });
          const callers = childMachineCallers.get(targetSl.id) ?? [];
          callers.push({ machineId: sl.id, sagaFile: sl.file, nodeName: node.name });
          childMachineCallers.set(targetSl.id, callers);
        }
      }

      if (node.type === 'ServiceTask') {
        const svcName = (node.serviceName ?? '').trim();
        const methodName = (node.serviceMethod ?? '').trim();

        // 1. Custom plugin bean call
        const pluginFile = beanNameToPluginFile.get(svcName);
        if (pluginFile) {
          addUniqueRef(refs, {
            path: pluginFile,
            relationZh: `呼叫自訂 Bean ${svcName}.${methodName}()`,
            relationEn: `Invokes custom bean ${svcName}.${methodName}()`,
          });
          const callers = pluginFileCallers.get(pluginFile) ?? [];
          callers.push({ machineId: sl.id, sagaFile: sl.file, nodeName: node.name, beanName: svcName });
          pluginFileCallers.set(pluginFile, callers);
        }

        // 2. External OpenAPI call (via myOpenApiService or auto-dispatch)
        let resolvedOpId = '';
        if (svcName === 'myOpenApiService') {
          const inputArr = safeParseJson<unknown[]>(node.inputJson);
          if (Array.isArray(inputArr)) {
            const a0 = typeof inputArr[0] === 'string' ? inputArr[0] : '';
            const a1 = typeof inputArr[1] === 'string' ? inputArr[1] : '';
            const rawRef =
              a1.includes('#') || externalOpById.has(a1.trim())
                ? a1.trim()
                : a0.includes('#') || externalOpById.has(a0.trim())
                  ? a0.trim()
                  : (a1 || a0).trim();
            resolvedOpId = rawRef.includes('#') ? rawRef.split('#', 2)[1]?.trim() ?? '' : rawRef;
          }
        } else if (externalOpById.has(methodName)) {
          resolvedOpId = methodName;
        } else {
          const inputArr = safeParseJson<unknown[]>(node.inputJson);
          if (Array.isArray(inputArr)) {
            for (const item of inputArr) {
              if (typeof item === 'string' && item.includes('#')) {
                const candidate = item.split('#', 2)[1]?.trim() ?? '';
                if (externalOpById.has(candidate)) {
                  resolvedOpId = candidate;
                  break;
                }
              }
            }
          }
        }

        const extOp = resolvedOpId ? externalOpById.get(resolvedOpId) : undefined;
        if (extOp) {
          addUniqueRef(refs, {
            path: extOp.specFile,
            relationZh: `呼叫外部 API ${extOp.opId} (${node.name})`,
            relationEn: `Calls external API ${extOp.opId} (${node.name})`,
          });
          const callers = externalOpCallers.get(extOp.opId) ?? [];
          callers.push({ machineId: sl.id, sagaFile: sl.file, nodeName: node.name });
          externalOpCallers.set(extOp.opId, callers);
        }
      }
    }

    sagaOutgoingRefs.set(sl.file, refs);
  }

  // Synthesized scenarios by source rule file
  const synthScenariosByFile = new Map<string, ScenarioDefinition[]>();
  for (const sc of scenarios) {
    if (sc.source === 'synthesized-sentinel' && sc.sourceFile) {
      const arr = synthScenariosByFile.get(sc.sourceFile) ?? [];
      arr.push(sc);
      synthScenariosByFile.set(sc.sourceFile, arr);
    }
  }

  // Build entries for every virtual file in the bundle
  const entries: ProjectFileLineageEntry[] = [];
  const byPath: Record<string, ProjectFileLineageEntry> = {};

  for (const vf of bundle.files) {
    const { name, directory, extension } = splitPathParts(vf.path);
    const sizeBytes = byteLength(vf.content);
    const lineCount = vf.content.length === 0 ? 0 : vf.content.split(/\r?\n/).length;
    const lower = vf.path.toLowerCase();

    let role: FileRoleCategory = 'other';
    let status: FileUsageStatus = 'unused';
    let unusedKind: FileUnusedKind | undefined = undefined;
    let reasonZh = '';
    let reasonEn = '';
    const usedBy: FileUsageTarget[] = [];
    const references: FileReferenceEdge[] = [];
    const extractedItems: FileExtractedItem[] = [];

    // 1. feature.yaml / feature.yml
    if (bundle.feature.featureYamlPath === vf.path) {
      role = 'manifest';
      const parseFailed = bundle.warnings.some((w) => w.startsWith(`Failed to parse ${vf.path}:`));
      if (parseFailed) {
        status = 'error';
        reasonZh = '專案清單 feature.yaml 解析失敗，已改用預設推導值。';
        reasonEn = 'Failed to parse feature.yaml; fell back to inferred defaults.';
      } else {
        status = 'active';
        reasonZh = `定義專案識別（${bundle.feature.id} v${bundle.feature.version}）、業務鍵規則、異常告警狀態與狀態機清單。`;
        reasonEn = `Defines project metadata (${bundle.feature.id} v${bundle.feature.version}), business key policy, alert statuses, and state machine inventory.`;
        usedBy.push({
          section: 'ribbon',
          sectionZh: '頂部專案 Ribbon',
          sectionEn: 'Project Context Ribbon',
          detailsZh: `專案名稱「${bundle.feature.name}」、版本 v${bundle.feature.version}${bundle.feature.businessKeyField ? `、業務鍵 ${bundle.feature.businessKeyField}` : ''}`,
          detailsEn: `Project "${bundle.feature.name}", v${bundle.feature.version}${bundle.feature.businessKeyField ? `, key ${bundle.feature.businessKeyField}` : ''}`,
        });
        usedBy.push({
          section: 'audit',
          sectionZh: '狀態與稽核',
          sectionEn: 'State & Audit',
          detailsZh: `異常工單自動開立條件（${bundle.feature.alertStatuses.join(', ')}）`,
          detailsEn: `Auto-open exception case statuses (${bundle.feature.alertStatuses.join(', ')})`,
          jumpAction: { tab: 'audit' },
        });
        if (bundle.stateLangs.length > 0) {
          usedBy.push({
            section: 'api-flow',
            sectionZh: 'API 與流程模擬',
            sectionEn: 'API & Flow',
            detailsZh: `業務鍵模式 ${bundle.feature.businessKeyMode ?? 'allow'} 與狀態機主從角色順序`,
            detailsEn: `Business key mode (${bundle.feature.businessKeyMode ?? 'allow'}) and machine role ordering`,
            jumpAction: { tab: 'api-flow' },
          });
          for (const sl of bundle.stateLangs) {
            addUniqueRef(references, {
              path: sl.file,
              relationZh: `宣告 ${sl.role} 狀態機 (${sl.id})`,
              relationEn: `Declares ${sl.role} state machine (${sl.id})`,
            });
          }
        }
        extractedItems.push(
          { kind: 'feature', label: bundle.feature.id, meta: `v${bundle.feature.version}` },
          ...(bundle.feature.businessKeyField
            ? [{ kind: 'businessKey', label: bundle.feature.businessKeyField, meta: bundle.feature.businessKeyMode ?? 'allow' }]
            : []),
          { kind: 'alerts', label: `${bundle.feature.alertStatuses.length} alert statuses` }
        );
      }
    }
    // 2. Internal Entry OpenAPI specs
    else if (internalOpsByFile.has(vf.path)) {
      const ops = internalOpsByFile.get(vf.path)!;
      role = 'internal-api';
      status = 'active';
      reasonZh = `定義 ${ops.length} 個 Internal Entry OpenAPI 入口端點，驅動請求表單、前置檢核與工作流程啟動。`;
      reasonEn = `Defines ${ops.length} Internal Entry OpenAPI endpoint(s) powering request forms, pre-flight validation, and workflow execution.`;

      usedBy.push({
        section: 'api-flow',
        sectionZh: 'API 與流程模擬',
        sectionEn: 'API & Flow',
        detailsZh: `${ops.length} 個 Entry API 端點：${ops.map((o) => o.opId).join(', ')}`,
        detailsEn: `${ops.length} Entry API endpoint(s): ${ops.map((o) => o.opId).join(', ')}`,
        jumpAction: { tab: 'api-flow', opId: ops[0]?.opId },
      });
      usedBy.push({
        section: 'live-servers',
        sectionZh: '本機 HTTP 監聽',
        sectionEn: 'Live Local HTTP Servers',
        detailsZh: `依 servers/paths 掛載 ${ops.length} 條 Entry 入口路由`,
        detailsEn: `Mounts ${ops.length} Entry route(s) from OpenAPI servers/paths`,
      });
      usedBy.push({
        section: 'validator',
        sectionZh: '契約診斷',
        sectionEn: 'Contract Diagnostics',
        detailsZh: '檢查 OpenAPI $ref 與 x-workflow-id 狀態機綁定',
        detailsEn: 'Validates OpenAPI $ref links and x-workflow-id bindings',
      });

      for (const op of ops) {
        extractedItems.push({
          kind: op.method,
          label: op.opId,
          meta: op.path,
        });
        if (op.workflowId) {
          const targetSl = stateLangById.get(op.workflowId);
          if (targetSl) {
            addUniqueRef(references, {
              path: targetSl.file,
              relationZh: `${op.opId} 綁定 x-workflow-id → ${op.workflowId}`,
              relationEn: `${op.opId} binds x-workflow-id → ${op.workflowId}`,
            });
          }
        }
      }
    }
    // 3. External OpenAPI specs
    else if (externalOpsByFile.has(vf.path)) {
      const ops = externalOpsByFile.get(vf.path)!;
      role = 'external-api';
      status = 'active';
      const callersSummary: string[] = [];
      for (const op of ops) {
        const callers = externalOpCallers.get(op.opId) ?? [];
        for (const c of callers) {
          const label = `${c.machineId}.${c.nodeName}`;
          if (!callersSummary.includes(label)) callersSummary.push(label);
        }
      }

      reasonZh =
        callersSummary.length > 0
          ? `掛載 ${ops.length} 個外部 Mock 端點，並由 ${callersSummary.length} 個 Saga 節點呼叫。`
          : `已掛載 ${ops.length} 個外部 Mock 端點於 Mock Server，但目前尚未被任何 Saga 節點直接呼叫。`;
      reasonEn =
        callersSummary.length > 0
          ? `Mounts ${ops.length} external Mock operation(s), invoked by ${callersSummary.length} Saga node(s).`
          : `Mounts ${ops.length} external Mock operation(s) in Mock Server, not yet called by any Saga node.`;

      usedBy.push({
        section: 'mocks',
        sectionZh: 'Mock Server',
        sectionEn: 'Mock Server',
        detailsZh: `${ops.length} 個外部端點：${ops.map((o) => o.opId).join(', ')}`,
        detailsEn: `${ops.length} external operation(s): ${ops.map((o) => o.opId).join(', ')}`,
        jumpAction: { tab: 'mocks', opId: ops[0]?.opId },
      });
      if (callersSummary.length > 0) {
        usedBy.push({
          section: 'api-flow',
          sectionZh: 'API 與流程模擬（Saga 呼叫）',
          sectionEn: 'API & Flow (Saga Calls)',
          detailsZh: `被以下節點呼叫：${callersSummary.slice(0, 4).join(', ')}${callersSummary.length > 4 ? ` 等共 ${callersSummary.length} 處` : ''}`,
          detailsEn: `Invoked by: ${callersSummary.slice(0, 4).join(', ')}${callersSummary.length > 4 ? ` (+${callersSummary.length - 4} more)` : ''}`,
          jumpAction: { tab: 'api-flow' },
        });
      }
      usedBy.push({
        section: 'live-servers',
        sectionZh: '本機 HTTP 監聽',
        sectionEn: 'Live Local HTTP Servers',
        detailsZh: `依 servers/paths 掛載 ${ops.length} 條 Host Mock 路由`,
        detailsEn: `Mounts ${ops.length} Host Mock route(s) from OpenAPI servers/paths`,
      });

      for (const op of ops) {
        extractedItems.push({
          kind: op.method,
          label: op.opId,
          meta: `${op.rules.length}R`,
        });
        for (const rf of op.rulesFiles) {
          const modeLabelZh =
            op.ruleDiscoveryMode === 'convention'
              ? '慣例自動探索 Mock 規則'
              : 'x-mock-rules-include 引用規則';
          const modeLabelEn =
            op.ruleDiscoveryMode === 'convention'
              ? 'Convention auto-discovered mock rules'
              : 'x-mock-rules-include mock rules';
          addUniqueRef(references, {
            path: rf,
            relationZh: `${op.opId} (${modeLabelZh})`,
            relationEn: `${op.opId} (${modeLabelEn})`,
          });
        }
      }
    }
    // 4. Mock rules files (referenced by External OpenAPI)
    else if (ruleFileConsumers.has(vf.path)) {
      const consumers = ruleFileConsumers.get(vf.path)!;
      const errMsgs = ruleIncludeErrByFile.get(vf.path);
      role = 'mock-rules';
      if (errMsgs && errMsgs.length > 0) {
        status = 'error';
        reasonZh = `Mock 規則檔解析或格式錯誤：${errMsgs[0]}`;
        reasonEn = `Mock rules parse/format error: ${errMsgs[0]}`;
      } else {
        status = 'active';
        const totalRules = consumers.reduce((acc, c) => acc + c.ruleCount, 0);
        const firstOp = consumers[0].op;
        const discoveryZh =
          firstOp.ruleDiscoveryMode === 'convention'
            ? '依慣例命名自動探索載入'
            : '由 OpenAPI x-mock-rules-include 載入';
        const discoveryEn =
          firstOp.ruleDiscoveryMode === 'convention'
            ? 'auto-discovered by convention'
            : 'included via x-mock-rules-include';
        reasonZh = `${discoveryZh}，提供 ${totalRules} 條 SpringEL 條件回應規則。`;
        reasonEn = `Loaded (${discoveryEn}) with ${totalRules} SpringEL response rule(s).`;

        for (const c of consumers) {
          usedBy.push({
            section: 'mocks',
            sectionZh: 'Mock Server',
            sectionEn: 'Mock Server',
            detailsZh: `操作 ${c.op.opId}（${c.ruleCount} 條 SpringEL 規則）`,
            detailsEn: `Operation ${c.op.opId} (${c.ruleCount} SpringEL rule(s))`,
            jumpAction: { tab: 'mocks', opId: c.op.opId },
          });
          extractedItems.push({
            kind: 'rules',
            label: c.op.opId,
            meta: `${c.ruleCount} rules`,
          });
        }

        const synthList = synthScenariosByFile.get(vf.path);
        if (synthList && synthList.length > 0) {
          usedBy.push({
            section: 'scenarios',
            sectionZh: '劇本 E2E（自動哨兵合成）',
            sectionEn: 'Scenarios (Auto-Synthesized)',
            detailsZh: `自動推導 ${synthList.length} 個哨兵測試劇本`,
            detailsEn: `Synthesized ${synthList.length} sentinel scenario(s)`,
            jumpAction: { tab: 'scenarios' },
          });
        }
      }
    }
    // 5. StateLang saga files
    else if (stateLangByFile.has(vf.path)) {
      const sl = stateLangByFile.get(vf.path)!;
      role = 'statelang';
      status = 'active';
      const graph = effectiveMachineGraphs[sl.id] ?? sl.graph;
      const isOverridden = designerSyncEnabled && designerOverriddenMachines.includes(sl.id);
      const nodeCount = graph.nodes.length;
      const edgeCount = graph.edges.length;
      const callers = childMachineCallers.get(sl.id) ?? [];

      reasonZh =
        sl.role === 'parent'
          ? `主 Saga 狀態機定義（${nodeCount} 節點 / ${edgeCount} 連線）${isOverridden ? '；目前由「畫布設計」熱套用覆寫中' : ''}。`
          : callers.length > 0
            ? `子 Saga 狀態機定義（${nodeCount} 節點），被 ${callers.map((c) => `${c.machineId}.${c.nodeName}`).join(', ')} 呼叫。`
            : `Saga 狀態機定義（${nodeCount} 節點 / ${edgeCount} 連線），已載入畫布與引擎。`;
      reasonEn =
        sl.role === 'parent'
          ? `Parent Saga state machine (${nodeCount} nodes / ${edgeCount} edges)${isOverridden ? '; currently live-overridden by Designer Canvas' : ''}.`
          : callers.length > 0
            ? `Child Saga state machine (${nodeCount} nodes), invoked by ${callers.map((c) => `${c.machineId}.${c.nodeName}`).join(', ')}.`
            : `Saga state machine (${nodeCount} nodes / ${edgeCount} edges) loaded into canvas & runtime.`;

      usedBy.push({
        section: 'api-flow',
        sectionZh: 'API 與流程模擬',
        sectionEn: 'API & Flow',
        detailsZh: `${sl.role === 'parent' ? '主流程' : '子流程'} ${sl.id}（${nodeCount} 節點 · ${edgeCount} 連線）`,
        detailsEn: `${sl.role} machine ${sl.id} (${nodeCount} nodes · ${edgeCount} edges)`,
        jumpAction: { tab: 'api-flow', machineName: sl.id },
      });
      usedBy.push({
        section: 'scenarios',
        sectionZh: '劇本 E2E',
        sectionEn: 'Scenarios',
        detailsZh: `參與 E2E 執行與節點／分支覆蓋率計算`,
        detailsEn: `Executed in E2E runs & tracked for node/branch coverage`,
        jumpAction: { tab: 'scenarios' },
      });
      usedBy.push({
        section: 'audit',
        sectionZh: '狀態與稽核',
        sectionEn: 'State & Audit',
        detailsZh: `產生 L1 實例與 L3 步驟執行帳本`,
        detailsEn: `Produces L1 instance & L3 step journal records`,
        jumpAction: { tab: 'audit' },
      });

      const outRefs = sagaOutgoingRefs.get(sl.file) ?? [];
      for (const r of outRefs) addUniqueRef(references, r);

      extractedItems.push(
        { kind: sl.role, label: sl.id, meta: sl.format.toUpperCase() },
        { kind: 'graph', label: `${nodeCount} nodes`, meta: `${edgeCount} edges` }
      );
    }
    // 6. Paired layout sidecar files
    else if (layoutSidecarToMachine.has(vf.path)) {
      const paired = layoutSidecarToMachine.get(vf.path)!;
      role = 'layout-sidecar';
      status = 'active';
      reasonZh = `與 ${paired.sagaFile} 自動配對的畫布座標側車檔，提供節點與連線幾何位置。`;
      reasonEn = `Paired layout sidecar for ${paired.sagaFile}, supplying node and edge geometry.`;
      usedBy.push({
        section: 'api-flow',
        sectionZh: 'API 與流程模擬（畫布排版）',
        sectionEn: 'API & Flow (Canvas Layout)',
        detailsZh: `提供狀態機 ${paired.machineId} 的視覺化節點座標`,
        detailsEn: `Provides visual layout coordinates for ${paired.machineId}`,
        jumpAction: { tab: 'api-flow', machineName: paired.machineId },
      });
      extractedItems.push({ kind: 'layout', label: paired.machineId });
    }
    // 7. Sandboxed .mock.js plugins
    else if (mockPluginByFile.has(vf.path)) {
      const plugin = mockPluginByFile.get(vf.path)!;
      role = 'mock-plugin';
      const loadErr = pluginErrorByFile.get(vf.path);
      if (loadErr) {
        status = 'error';
        reasonZh = `沙箱插件載入失敗：${loadErr}`;
        reasonEn = `Sandboxed plugin failed to load: ${loadErr}`;
      } else if (!config.enableMockJsPlugins) {
        status = 'unused';
        unusedKind = 'orphan-or-disabled';
        reasonZh = '已於「執行設定」關閉沙箱 .mock.js 插件，目前未載入執行。';
        reasonEn = 'Disabled in Runtime Settings (enableMockJsPlugins = false).';
      } else if (loadedPluginFiles.has(vf.path)) {
        status = 'active';
        const callers = pluginFileCallers.get(vf.path) ?? [];
        const beanList = plugin.discoveredBeans.join(', ') || '(plugin)';
        reasonZh =
          callers.length > 0
            ? `已於沙箱載入並註冊自訂 Bean（${beanList}），由 ${callers.length} 個 Saga 節點呼叫。`
            : `已於沙箱載入並註冊自訂 Bean（${beanList}），供執行期檢核或 ServiceTask 呼叫。`;
        reasonEn =
          callers.length > 0
            ? `Loaded in sandbox registering bean(s) (${beanList}), invoked by ${callers.length} Saga node(s).`
            : `Loaded in sandbox registering bean(s) (${beanList}) for runtime validation or ServiceTasks.`;
        usedBy.push({
          section: 'api-flow',
          sectionZh: 'API 與流程模擬（沙箱服務 Bean）',
          sectionEn: 'API & Flow (Sandboxed Bean)',
          detailsZh: `註冊 Bean：${beanList}`,
          detailsEn: `Registers bean(s): ${beanList}`,
          jumpAction: { tab: 'api-flow' },
        });
        usedBy.push({
          section: 'validator',
          sectionZh: '契約診斷',
          sectionEn: 'Contract Diagnostics',
          detailsZh: `列入已註冊服務 Bean 清單，滿足對應 ServiceTask 契約檢查`,
          detailsEn: `Listed in Active Beans to satisfy ServiceTask contract checks`,
        });
        for (const b of plugin.discoveredBeans) {
          extractedItems.push({ kind: 'bean', label: b });
        }
      } else {
        status = 'unused';
        unusedKind = 'orphan-or-disabled';
        reasonZh = '未註冊任何 Bean 或尚未載入。';
        reasonEn = 'Did not register any beans or not loaded.';
      }
    }
    // 8. Discovered Java Beans (metadata-only)
    else if (javaBeanByFile.has(vf.path)) {
      const jb = javaBeanByFile.get(vf.path)!;
      role = 'java-service';
      status = 'metadata-only';
      const hasMockJs = beanNameToPluginFile.has(jb.beanName);
      reasonZh = hasMockJs
        ? `僅供靜態分析（偵測類別 ${jb.className} / Bean '${jb.beanName}'，瀏覽器端實際由對應 .mock.js 執行模擬）。`
        : `僅供靜態分析（偵測類別 ${jb.className} / Bean '${jb.beanName}' 與 ${jb.methods.length} 個方法，用於檢查是否缺少 .mock.js 或 Fallback Stub；瀏覽器端不執行 Java）。`;
      reasonEn = hasMockJs
        ? `Static metadata scan only (detected ${jb.className} / bean '${jb.beanName}'; runtime uses matching .mock.js).`
        : `Static metadata scan only (detected ${jb.className} / bean '${jb.beanName}' & ${jb.methods.length} method(s) to warn on missing .mock.js; Java is not executed in-browser).`;

      usedBy.push({
        section: 'validator',
        sectionZh: '契約診斷（靜態 Bean 掃描）',
        sectionEn: 'Contract Diagnostics (Static Bean Scan)',
        detailsZh: `掃描 Bean '${jb.beanName}'（${jb.methods.length} 方法${jb.isBusinessRuleValidator ? ' · BusinessRuleValidator' : ''}）`,
        detailsEn: `Scanned bean '${jb.beanName}' (${jb.methods.length} method(s)${jb.isBusinessRuleValidator ? ' · BusinessRuleValidator' : ''})`,
      });
      if (hasMockJs) {
        const mockFile = beanNameToPluginFile.get(jb.beanName)!;
        addUniqueRef(references, {
          path: mockFile,
          relationZh: '瀏覽器端模擬實作檔',
          relationEn: 'In-browser mock implementation',
        });
      }
      extractedItems.push(
        { kind: 'java-bean', label: jb.beanName, meta: jb.className },
        ...jb.methods.slice(0, 6).map((m) => ({ kind: 'method', label: `${m}()` }))
      );
    }
    // 9. Reconciliation profiles
    else if (reconByFile.has(vf.path)) {
      const prof = reconByFile.get(vf.path)!;
      role = 'reconciliation';
      status = 'active';
      const hostIds = prof.hosts.map((h) => h.hostId);
      reasonZh = `定義多主機對帳設定（${prof.hosts.length} 個主機：${hostIds.join(', ')}），驅動狀態稽核頁對帳表與 CSV 匯出。`;
      reasonEn = `Defines multi-host reconciliation profile (${prof.hosts.length} host(s): ${hostIds.join(', ')}) powering Audit table & CSV export.`;
      usedBy.push({
        section: 'audit',
        sectionZh: '狀態與稽核（多主機對帳視圖）',
        sectionEn: 'State & Audit (Reconciliation View)',
        detailsZh: `${prof.hosts.length} 個主機欄位（${hostIds.join(', ')}）與 UTF-8 BOM CSV 匯出`,
        detailsEn: `${prof.hosts.length} host column(s) (${hostIds.join(', ')}) & CSV export`,
        jumpAction: { tab: 'audit' },
      });
      if (prof.workflowId && stateLangById.has(prof.workflowId)) {
        addUniqueRef(references, {
          path: stateLangById.get(prof.workflowId)!.file,
          relationZh: `對帳目標工作流程 ${prof.workflowId}`,
          relationEn: `Reconciles workflow ${prof.workflowId}`,
        });
      }
      for (const h of prof.hosts) {
        extractedItems.push({ kind: 'host', label: h.hostId, meta: h.label });
      }
    }
    // 10. Scenarios YAML
    else if (bundle.scenariosFile?.path === vf.path) {
      role = 'scenarios';
      status = 'active';
      const yamlScenarios = scenarios.filter((s) => s.source === 'scenarios-yaml');
      reasonZh = `定義 ${yamlScenarios.length} 個 E2E 測試劇本與預設載荷，同時供應入口工作台的快速情境預設按鈕。`;
      reasonEn = `Defines ${yamlScenarios.length} E2E scenario(s) & defaults, also feeding Quick Fill Presets in Entry API Studio.`;
      usedBy.push({
        section: 'scenarios',
        sectionZh: '劇本 E2E',
        sectionEn: 'Scenarios',
        detailsZh: `${yamlScenarios.length} 個自動化情境劇本與斷言矩陣`,
        detailsEn: `${yamlScenarios.length} automated scenario(s) & assertion matrix`,
        jumpAction: { tab: 'scenarios' },
      });
      usedBy.push({
        section: 'api-flow',
        sectionZh: 'API 與流程模擬（快速帶入預設）',
        sectionEn: 'API & Flow (Quick Fill Presets)',
        detailsZh: `前 ${Math.min(10, yamlScenarios.length)} 個情境作為一鍵帶入載荷按鈕`,
        detailsEn: `Top ${Math.min(10, yamlScenarios.length)} scenario(s) exposed as Quick Fill preset buttons`,
        jumpAction: { tab: 'api-flow' },
      });
      for (const sc of yamlScenarios.slice(0, 8)) {
        extractedItems.push({ kind: 'scenario', label: sc.id, meta: `${sc.steps.length} steps` });
      }
      if (yamlScenarios.length > 8) {
        extractedItems.push({ kind: 'more', label: `+${yamlScenarios.length - 8} more` });
      }
    }
    // 11. Spec parse error / StateLang parse error
    else if (specParseErrByFile.has(vf.path)) {
      const err = specParseErrByFile.get(vf.path)!;
      role = err.isInternal ? 'internal-api' : 'external-api';
      status = 'error';
      reasonZh = `OpenAPI 規格解析失敗：${err.message}`;
      reasonEn = `OpenAPI spec failed to parse: ${err.message}`;
    } else if (stateLangParseErrByFile.has(vf.path)) {
      role = 'statelang';
      status = 'error';
      const msg = stateLangParseErrByFile.get(vf.path)!;
      reasonZh = `Saga 狀態機定義解析失敗：${msg}`;
      reasonEn = `StateLang definition failed to parse: ${msg}`;
    }
    // 12. Unused files (classified into expected auxiliary vs orphan/unrecognized)
    else {
      status = 'unused';
      if (lower.includes('/_mocks/') || lower.startsWith('_mocks/') || lower.endsWith('.rules.yaml') || lower.endsWith('.rules.yml') || lower.endsWith('.rules.json')) {
        role = 'mock-rules';
        unusedKind = 'orphan-or-disabled';
        reasonZh =
          '孤立的 Mock 規則檔 — 未被任何 External OpenAPI 的 x-mock-rules-include 引用，且檔名未對應任何 operationId 慣例探索。';
        reasonEn =
          'Orphan mock rules file — not referenced by any External OpenAPI x-mock-rules-include and does not match any operationId by convention.';
      } else if (lower.startsWith('docs/') || extension === '.md' || extension === '.txt') {
        role = 'docs';
        unusedKind = 'expected-auxiliary';
        reasonZh = '說明／規格文件檔 — 供團隊閱讀與參考，專案模擬器執行期不會解析此檔案。';
        reasonEn = 'Documentation file — for human reference only; not parsed by the simulator runtime.';
      } else if (lower.startsWith('db/') || extension === '.sql') {
        role = 'database';
        unusedKind = 'expected-auxiliary';
        reasonZh = '資料庫 SQL 腳本 — 專案模式於瀏覽器記憶體 ProjectStateStore 模擬帳本與視圖，不直接執行 SQL。';
        reasonEn = 'Database SQL script — Project Mode simulates ledgers and views in-memory via ProjectStateStore without executing SQL.';
      } else if ((lower.startsWith('tests/') || lower.startsWith('test/')) && extension === '.java') {
        role = 'test-code';
        unusedKind = 'expected-auxiliary';
        reasonZh = 'Java 單元／整合測試程式碼 — 瀏覽器端不執行 JUnit，自動化驗證請使用 tests/scenarios.yaml。';
        reasonEn = 'Java test source — JUnit tests are not executed in-browser; use tests/scenarios.yaml for E2E verification.';
      } else {
        role = 'other';
        unusedKind = 'orphan-or-disabled';
        reasonZh =
          '未被專案模式任何模組載入 — 未符合 feature.yaml、OpenAPI 3.0、Seata StateLang、Mock 規則、對帳設定或劇本格式。';
        reasonEn =
          'Not loaded by any Project Mode module — does not match feature.yaml, OpenAPI 3.0, Seata StateLang, mock rules, reconciliation profile, or scenarios schema.';
      }
    }

    const entry: ProjectFileLineageEntry = {
      path: vf.path,
      name,
      directory,
      extension,
      sizeBytes,
      lineCount,
      role,
      status,
      unusedKind,
      reasonZh,
      reasonEn,
      usedBy,
      references,
      referencedBy: [],
      issueIds: issuesByFile.get(vf.path) ?? [],
      extractedItems,
    };

    entries.push(entry);
    byPath[vf.path] = entry;
  }

  // Populate inverse `referencedBy` links
  for (const entry of entries) {
    for (const ref of entry.references) {
      const target = byPath[ref.path];
      if (target) {
        addUniqueRef(target.referencedBy, {
          path: entry.path,
          relationZh: ref.relationZh,
          relationEn: ref.relationEn,
        });
      }
    }
  }

  // Build synthetic / runtime-only sources list
  const syntheticSources: SyntheticSourceItem[] = [];

  if (!bundle.feature.featureYamlPath) {
    syntheticSources.push({
      id: 'synth-feature-meta',
      section: 'ribbon',
      sectionZh: '頂部專案 Ribbon',
      sectionEn: 'Project Ribbon',
      kind: 'synthetic',
      titleZh: '專案 Metadata（自動推導）',
      titleEn: 'Project Metadata (Auto-Inferred)',
      detailZh: `資料夾未含 feature.yaml，已依目錄名稱 '${bundle.feature.id}' 與平台預設告警狀態自動推導。`,
      detailEn: `No feature.yaml found; inferred project identity '${bundle.feature.id}' and default alert statuses.`,
    });
  }

  const directOps = effectiveEntryOps.filter((o) => o.isSyntheticDirect);
  if (directOps.length > 0) {
    syntheticSources.push({
      id: 'synth-direct-entry',
      section: 'api-flow',
      sectionZh: 'API 與流程模擬',
      sectionEn: 'API & Flow',
      kind: 'synthetic',
      titleZh: `直接工作流程入口 (${directOps.length} 端點)`,
      titleEn: `Direct Workflow Entrypoints (${directOps.length})`,
      detailZh: `未包含 specs/internal/*.yaml，已由 statelang/*.saga.yaml 自動合成 POST /_direct/{machineName}。`,
      detailEn: `No specs/internal/*.yaml found; auto-synthesized POST /_direct/{machineName} from StateLang definitions.`,
      jumpAction: { tab: 'api-flow', opId: directOps[0]?.opId },
    });
  }

  const synthScenarios = scenarios.filter((s) => s.source === 'synthesized-sentinel');
  if (synthScenarios.length > 0) {
    syntheticSources.push({
      id: 'synth-scenarios',
      section: 'scenarios',
      sectionZh: '劇本 E2E',
      sectionEn: 'Scenarios',
      kind: 'synthetic',
      titleZh: `自動哨兵測試劇本 (${synthScenarios.length} 組)`,
      titleEn: `Auto-Synthesized Sentinel Scenarios (${synthScenarios.length})`,
      detailZh: '未包含 tests/scenarios.yaml，已從外部 Mock 規則 SpEL 哨兵自動合成可執行測試劇本。',
      detailEn: 'No tests/scenarios.yaml found; auto-synthesized executable scenarios from External Mock rule sentinels.',
      jumpAction: { tab: 'scenarios' },
    });
  }

  const rulelessExternalOps = bundle.externalOps.filter((o) => o.rules.length === 0);
  if (rulelessExternalOps.length > 0) {
    syntheticSources.push({
      id: 'synth-mock-fallback',
      section: 'mocks',
      sectionZh: 'Mock Server',
      sectionEn: 'Mock Server',
      kind: 'synthetic',
      titleZh: `OpenAPI 2xx 預設回應合成 (${rulelessExternalOps.length} 端點)`,
      titleEn: `OpenAPI 2xx Fallback Synthesis (${rulelessExternalOps.length} op(s))`,
      detailZh: `${rulelessExternalOps.map((o) => o.opId).join(', ')} 未配置 Mock 規則，呼叫時自動由 OpenAPI 2xx 範例／Schema 合成回應。`,
      detailEn: `${rulelessExternalOps.map((o) => o.opId).join(', ')} have no mock rules; responses are synthesized from OpenAPI 2xx examples/schemas.`,
      jumpAction: { tab: 'mocks', opId: rulelessExternalOps[0]?.opId },
    });
  }

  if (designerSyncEnabled && designerOverriddenMachines.length > 0) {
    syntheticSources.push({
      id: 'override-designer-sync',
      section: 'api-flow',
      sectionZh: 'API 與流程模擬（畫布熱套用）',
      sectionEn: 'API & Flow (Live Canvas Override)',
      kind: 'override',
      titleZh: `畫布設計熱套用覆寫 (${designerOverriddenMachines.length} 支狀態機)`,
      titleEn: `Designer Live-Sync Override (${designerOverriddenMachines.length} machine(s))`,
      detailZh: `目前以「畫布設計」記憶體版本覆寫檔案定義：${designerOverriddenMachines.join(', ')}。`,
      detailEn: `In-memory Designer Canvas graphs override project files for: ${designerOverriddenMachines.join(', ')}.`,
      jumpAction: { tab: 'api-flow', machineName: designerOverriddenMachines[0] },
    });
  }

  const stubKeys = Object.keys(config.customBeanStubs);
  if (stubKeys.length > 0) {
    syntheticSources.push({
      id: 'stub-custom-beans',
      section: 'validator',
      sectionZh: '契約診斷（記憶體 Stub）',
      sectionEn: 'Contract Diagnostics (In-Memory Stubs)',
      kind: 'stub',
      titleZh: `自訂 Fallback Bean Stub (${stubKeys.length} 個)`,
      titleEn: `Custom Fallback Bean Stubs (${stubKeys.length})`,
      detailZh: `記憶體自訂回傳：${stubKeys.join(', ')}（未寫入專案檔案）。`,
      detailEn: `In-memory return stubs: ${stubKeys.join(', ')} (not persisted to project files).`,
    });
  }

  const active = entries.filter((e) => e.status === 'active').length;
  const metadataOnly = entries.filter((e) => e.status === 'metadata-only').length;
  const error = entries.filter((e) => e.status === 'error').length;
  const unusedEntries = entries.filter((e) => e.status === 'unused');
  const unusedAuxiliary = unusedEntries.filter((e) => e.unusedKind === 'expected-auxiliary').length;
  const unusedOrphan = unusedEntries.filter((e) => e.unusedKind === 'orphan-or-disabled').length;

  return {
    analyzedAt: new Date().toISOString(),
    totalFiles: entries.length,
    counts: {
      active,
      metadataOnly,
      error,
      unused: unusedEntries.length,
      unusedAuxiliary,
      unusedOrphan,
    },
    files: entries,
    byPath,
    syntheticSources,
    skippedFiles: bundle.skippedFiles ?? [],
  };
}
