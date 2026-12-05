import type { LoadedProjectBundle } from '../../types';
import type {
  FeatureBlueprintIR,
  ReadinessFinding,
  ReadinessReport,
  StructuredStmtIR,
} from './types';

function collectScriptStats(flows: FeatureBlueprintIR['flows']) {
  let exact = 0;
  let partial = 0;
  let manual = 0;
  const warnings: Array<{ flowId: string; nodeId: string; confidence: string; detail: string }> = [];

  const visit = (flowId: string, stmts: StructuredStmtIR[]) => {
    for (const s of stmts) {
      if (s.kind === 'script') {
        if (s.script.confidence === 'exact') exact += 1;
        else if (s.script.confidence === 'partial') {
          partial += 1;
          warnings.push({
            flowId,
            nodeId: s.nodeId,
            confidence: 'partial',
            detail: s.script.warnings.join('; ') || '部分語法使用安全回退模式',
          });
        } else {
          manual += 1;
          warnings.push({
            flowId,
            nodeId: s.nodeId,
            confidence: 'manual-review',
            detail: s.script.warnings.join('; ') || '需人工檢視轉換結果',
          });
        }
      } else if (s.kind === 'branch') {
        for (const c of s.cases) visit(flowId, c.body);
        visit(flowId, s.defaultBody);
      } else if (s.kind === 'service-call' || s.kind === 'sub-flow-call') {
        for (const ch of s.catchHandlers) visit(flowId, ch.body);
      } else if (s.kind === 'bounded-loop') {
        visit(flowId, s.body);
      }
    }
  };

  for (const flow of flows) {
    visit(flow.id, flow.body);
    for (const h of flow.helpers) visit(flow.id, h.body);
  }

  return { exact, partial, manual, warnings };
}

/**
 * Analyzes a FeatureBlueprintIR (and optional source bundle) before export to report
 * blockers, warnings, and quantitative conversion readiness metrics.
 */
export function analyzeCodegenReadiness(
  blueprint: FeatureBlueprintIR,
  bundle?: LoadedProjectBundle
): ReadinessReport {
  const findings: ReadinessFinding[] = [];
  let fid = 1;
  const push = (f: Omit<ReadinessFinding, 'id'>) => {
    findings.push({ id: `RD-${String(fid++).padStart(3, '0')}`, ...f });
  };

  // 1. Check OpenAPI spec parse errors
  if (bundle && bundle.specParseErrors.length > 0) {
    for (const err of bundle.specParseErrors) {
      push({
        severity: 'blocker',
        category: 'contract',
        file: err.file,
        messageZh: `OpenAPI 規格檔解析失敗：${err.message}`,
        messageEn: `Failed to parse OpenAPI spec: ${err.message}`,
        remediationZh: '請先修正 OpenAPI YAML/JSON 語法錯誤後再進行程式碼匯出。',
        remediationEn: 'Fix the OpenAPI YAML/JSON syntax error before exporting.',
      });
    }
  }

  // 2. Check flows presence
  if (blueprint.flows.length === 0) {
    push({
      severity: 'blocker',
      category: 'control-flow',
      messageZh: '專案中未偵測到任何流程定義（statelang/*.saga.yaml），無法生成純 Java 編排器。',
      messageEn: 'No orchestration flows found (statelang/*.saga.yaml); cannot emit orchestrator classes.',
      remediationZh: '請確認專案包含 statelang 目錄及至少一個有效流程定義。',
      remediationEn: 'Ensure the feature includes at least one valid flow under statelang/.',
    });
  }

  // 3. Check external operation references in flows
  const knownExternalOpIds = new Set(
    blueprint.externalHostGroups.flatMap((g) => g.operations.map((o) => o.opId))
  );
  const checkExternalRefs = (flowId: string, stmts: StructuredStmtIR[]) => {
    for (const s of stmts) {
      if (s.kind === 'service-call') {
        if (s.serviceKind === 'external-api' && s.externalOpId && !knownExternalOpIds.has(s.externalOpId)) {
          push({
            severity: 'warning',
            category: 'contract',
            target: `${flowId}.${s.nodeId}`,
            messageZh: `步驟 ${s.nodeId} 呼叫了外部操作 "${s.externalOpId}"，但 specs/external/ 中找不到對應的 operationId。`,
            messageEn: `Step ${s.nodeId} calls external operation "${s.externalOpId}" not found in specs/external/.`,
            remediationZh: '匯出器將回退至通用 ExternalApiClient 呼叫；建議補齊外部 OpenAPI 規格以取得強型別 Client。',
            remediationEn: 'Emitter will fall back to generic ExternalApiClient; add external OpenAPI spec for typed client generation.',
          });
        }
        if (s.compensation?.externalOpId && !knownExternalOpIds.has(s.compensation.externalOpId)) {
          push({
            severity: 'warning',
            category: 'contract',
            target: `${flowId}.${s.compensation.compNodeId}`,
            messageZh: `補償步驟 ${s.compensation.compNodeId} 參照的外部操作 "${s.compensation.externalOpId}" 未定義於 specs/external/。`,
            messageEn: `Compensation step ${s.compensation.compNodeId} references external operation "${s.compensation.externalOpId}" not found in specs/external/.`,
          });
        }
        for (const ch of s.catchHandlers) checkExternalRefs(flowId, ch.body);
      } else if (s.kind === 'branch') {
        for (const c of s.cases) checkExternalRefs(flowId, c.body);
        checkExternalRefs(flowId, s.defaultBody);
      } else if (s.kind === 'sub-flow-call') {
        for (const ch of s.catchHandlers) checkExternalRefs(flowId, ch.body);
      }
    }
  };
  for (const flow of blueprint.flows) {
    checkExternalRefs(flow.id, flow.body);
    for (const h of flow.helpers) checkExternalRefs(flow.id, h.body);
  }

  // 4. Control-flow cycles
  const hasBackEdgeCycles = blueprint.flows.some((f) => f.hasBackEdgeCycles);
  for (const flow of blueprint.flows) {
    if (flow.hasBackEdgeCycles) {
      push({
        severity: 'warning',
        category: 'control-flow',
        file: flow.sourceFile,
        target: flow.id,
        messageZh: `流程 ${flow.id} 含有迴圈回邊（Back-Edge），已自動降階為具上限保護的純 Java 迴圈結構。`,
        messageEn: `Flow ${flow.id} contains back-edge cycles; lowered to bounded Java loop guard.`,
        remediationZh: '建議匯出後檢視迴圈終止條件是否符合業務預期。',
        remediationEn: 'Review loop exit conditions in the generated flow class after export.',
      });
    }
  }

  // 5. ScriptTask transpilation fidelity
  const scriptStats = collectScriptStats(blueprint.flows);
  if (scriptStats.exact > 0 && scriptStats.partial === 0 && scriptStats.manual === 0) {
    push({
      severity: 'info',
      category: 'script',
      messageZh: `${scriptStats.exact} 個 Groovy ScriptTask 已 100% 精確轉換為原生純 Java 程式碼（免 Groovy Runtime）。`,
      messageEn: `${scriptStats.exact} Groovy ScriptTask(s) cleanly transpiled to pure Java (no Groovy runtime needed).`,
    });
  }
  for (const sw of scriptStats.warnings) {
    push({
      severity: 'warning',
      category: 'script',
      target: `${sw.flowId}.${sw.nodeId}`,
      messageZh: `ScriptTask ${sw.nodeId} 轉換為部分/人工複核模式：${sw.detail}`,
      messageEn: `ScriptTask ${sw.nodeId} transpiled with ${sw.confidence} confidence: ${sw.detail}`,
      remediationZh: '已在生成的純 Java 方法旁保留原始 Groovy 註解供核對與微調。',
      remediationEn: 'Original Groovy source is preserved as a comment beside the generated Java method.',
    });
  }

  // 6. Custom Services / Java Beans / .mock.js parity
  let javaServiceCount = 0;
  let mockJsOnlyBeanCount = 0;
  let missingBeanCount = 0;

  for (const svc of blueprint.customServices) {
    if (svc.kind === 'java-source') {
      javaServiceCount += 1;
      push({
        severity: 'info',
        category: 'bean',
        file: svc.sourceFile,
        target: svc.beanName,
        messageZh: `偵測到既有 Java 業務元件 ${svc.className}（bean: ${svc.beanName}），將自動適配 package/SPI import 並直接納入 Feature 模組編譯。`,
        messageEn: `Found existing Java service ${svc.className} (bean: ${svc.beanName}); package & SPI imports will be adapted directly into the feature module.`,
      });
    } else if (svc.kind === 'mock-js-only') {
      mockJsOnlyBeanCount += 1;
      push({
        severity: 'warning',
        category: 'bean',
        file: svc.sourceFile,
        target: svc.beanName,
        messageZh: `元件 "${svc.beanName}" 目前僅有模擬器用 .mock.js，缺少正式 Java 實作。`,
        messageEn: `Bean "${svc.beanName}" only exists as a simulator .mock.js plugin without a Java class.`,
        remediationZh: '匯出器將自動生成可編譯的 Java Service 骨架類別（標記為 user-scaffold），請於匯出後補齊正式業務邏輯。',
        remediationEn: 'Emitter generates a compilable Java service skeleton (user-scaffold); implement production logic after export.',
      });
    } else {
      missingBeanCount += 1;
      push({
        severity: 'warning',
        category: 'bean',
        target: svc.beanName,
        messageZh: `流程呼叫了自訂元件 "${svc.beanName}"（方法：${svc.methods.join(', ')}），但專案中未找到對應 Java 原始檔。`,
        messageEn: `Flow invokes custom bean "${svc.beanName}" (${svc.methods.join(', ')}) with no Java source file in the project.`,
        remediationZh: '匯出器將生成可編譯的預設 Stub 實作以確保專案可建置通過，請依需求實作其方法。',
        remediationEn: 'Emitter generates a compilable stub bean so the project builds cleanly; replace with real implementation.',
      });
    }
  }

  // 7. Synthetic entry notice
  if (blueprint.entryEndpoints.some((e) => e.isSyntheticDirect)) {
    push({
      severity: 'info',
      category: 'contract',
      messageZh: '專案未包含 specs/internal/ OpenAPI 規格，將自動合成標準 REST Controller 入口端點。',
      messageEn: 'No specs/internal/ OpenAPI found; a standard REST controller endpoint will be synthesized.',
    });
  }

  // 8. Scenario tests notice
  if (blueprint.scenarios.length > 0) {
    push({
      severity: 'info',
      category: 'scenarios',
      messageZh: `已就緒 ${blueprint.scenarios.length} 個端對端測試情境，將轉換為 JUnit 5 + MockMvc 自動化測試。`,
      messageEn: `${blueprint.scenarios.length} E2E scenario(s) ready for JUnit 5 + MockMvc test generation.`,
    });
  } else {
    push({
      severity: 'info',
      category: 'scenarios',
      messageZh: '未提供 tests/scenarios.yaml，將生成基礎 Spring Boot Smoke Test 與 ArchUnit 模組邊界測試。',
      messageEn: 'No tests/scenarios.yaml found; generating smoke test and ArchUnit module boundary test.',
    });
  }

  const blockerCount = findings.filter((f) => f.severity === 'blocker').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const infoCount = findings.filter((f) => f.severity === 'info').length;

  return {
    ready: blockerCount === 0,
    blockerCount,
    warningCount,
    infoCount,
    metrics: {
      entryEndpointCount: blueprint.entryEndpoints.length,
      flowCount: blueprint.flows.length,
      externalHostCount: blueprint.externalHostGroups.length,
      externalOpCount: blueprint.externalHostGroups.reduce((s, g) => s + g.operations.length, 0),
      modelCount: blueprint.models.length,
      javaServiceCount,
      mockJsOnlyBeanCount,
      missingBeanCount,
      scenarioCount: blueprint.scenarios.length,
      exactScriptCount: scriptStats.exact,
      manualReviewScriptCount: scriptStats.partial + scriptStats.manual,
      hasBackEdgeCycles,
    },
    findings,
  };
}
