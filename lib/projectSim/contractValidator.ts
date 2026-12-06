import type { SagaGraph } from '../saga/types';
import { validateOpenApiRefs } from './openApiValidator';
import { BUILTIN_PLATFORM_BEAN_METHODS, type ProjectServiceRegistry } from './platformBeans';
import { inspectSpelRule } from './spelEngine';
import type {
  LoadedProjectBundle,
  ProjectValidationIssue,
  ProjectValidationReport,
} from './types';

function safeParseJson<T>(raw: string | undefined): T | undefined {
  if (!raw || !raw.trim()) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

/**
 * Cross-file contract validator inspired by `seata-mock/src/validator/featureValidator.ts`.
 * Checks consistency across feature.yaml, specs/internal, specs/external + _mocks, statelang/*.saga.yaml, and services/*.
 */
export function validateProjectContracts(
  bundle: LoadedProjectBundle,
  machineGraphs: Record<string, SagaGraph>,
  services: ProjectServiceRegistry,
  customBeanStubs: Record<string, unknown> = {}
): ProjectValidationReport {
  const issues: ProjectValidationIssue[] = [];
  let seq = 0;
  const addIssue = (item: Omit<ProjectValidationIssue, 'id'>) => {
    seq += 1;
    issues.push({ id: `pv_${seq}`, ...item });
  };

  // 1. Spec parse errors
  for (const err of bundle.specParseErrors) {
    addIssue({
      ruleId: 'SPEC-01',
      severity: 'error',
      category: err.isInternal ? 'internal-api' : 'external-api',
      file: err.file,
      message: `OpenAPI 規格解析失敗：${err.message}`,
      messageEn: `Failed to parse OpenAPI spec: ${err.message}`,
    });
  }

  // 2. Basic completeness checks
  if (bundle.stateLangs.length === 0) {
    addIssue({
      ruleId: 'FM-01',
      severity: 'error',
      category: 'statelang',
      message: '未偵測到任何 Seata Saga 狀態機定義檔（statelang/*.saga.yaml / .json）。',
      messageEn: 'No Seata Saga state machine definitions found under statelang/.',
    });
  }

  if (bundle.internalOps.length === 0) {
    addIssue({
      ruleId: 'INT-01',
      severity: 'info',
      category: 'internal-api',
      message:
        '未偵測到 Internal Entry OpenAPI 規格（specs/internal/*.yaml），已自動啟用直接工作流程入口模式（POST /_direct/{machineName}）。',
      messageEn:
        'No Internal Entry OpenAPI specs found under specs/internal/; direct workflow entrypoints (POST /_direct/{machineName}) are automatically synthesized.',
    });
  }

  if (!bundle.feature.featureYamlPath) {
    addIssue({
      ruleId: 'FM-02',
      severity: 'info',
      category: 'manifest',
      message: '專案未包含 feature.yaml，已啟用自動探索模式載入 OpenAPI 與狀態機。',
      messageEn: 'No feature.yaml found; loaded specs and state machines using auto-discovery.',
    });
  }

  // 3. Internal Entry OpenAPI checks
  const seenSpecRefs = new Set<string>();
  for (const op of [...bundle.internalOps, ...bundle.externalOps]) {
    if (!seenSpecRefs.has(op.specFile)) {
      seenSpecRefs.add(op.specFile);
      const brokenRefs = validateOpenApiRefs(op.spec);
      for (const ref of brokenRefs) {
        addIssue({
          ruleId: 'OAS-01',
          severity: 'error',
          category: op.isInternal ? 'internal-api' : 'external-api',
          file: op.specFile,
          target: ref,
          message: `OpenAPI 內存在無法解析的 $ref：${ref}`,
          messageEn: `Unresolved OpenAPI $ref: ${ref}`,
        });
      }
    }

    if (op.isInternal) {
      if (op.workflowId && !machineGraphs[op.workflowId]) {
        addIssue({
          ruleId: 'INT-02',
          severity: 'error',
          category: 'internal-api',
          file: op.specFile,
          target: op.opId,
          message: `Entry API '${op.opId}' 指向的 x-workflow-id '${op.workflowId}' 在 statelang/ 中找不到對應狀態機。`,
          messageEn: `Entry API '${op.opId}' references missing x-workflow-id '${op.workflowId}'.`,
        });
      }
      if (!op.hasExplicitOperationId) {
        addIssue({
          ruleId: 'INT-03',
          severity: 'warning',
          category: 'internal-api',
          file: op.specFile,
          target: `${op.method} ${op.path}`,
          message: `Entry 端點 ${op.method} ${op.path} 未明確定義 operationId。`,
          messageEn: `Entry endpoint ${op.method} ${op.path} is missing an explicit operationId.`,
        });
      }
    } else {
      // External OpenAPI + Mock Rules checks
      for (const incErr of op.ruleIncludeErrors) {
        addIssue({
          ruleId: 'MOCK-01',
          severity: 'error',
          category: 'mock-rules',
          file: incErr.file,
          target: incErr.includeRef,
          message: `External Mock 規則載入錯誤：${incErr.reason}`,
          messageEn: `External mock rules include error: ${incErr.reason}`,
        });
      }

      if (op.rules.length === 0) {
        addIssue({
          ruleId: 'MOCK-02',
          severity: 'info',
          category: 'mock-rules',
          file: op.specFile,
          target: op.opId,
          message: `External Operation '${op.opId}' 未配置 Mock 規則，呼叫時將自動使用 OpenAPI 2xx 範例／Schema 合成回應。`,
          messageEn: `External Operation '${op.opId}' has no mock rules; calls will fall back to OpenAPI 2xx example/schema synthesis.`,
        });
      }

      op.rules.forEach((rule, idx) => {
        const insp = inspectSpelRule(String(rule.when ?? ''));
        if (!insp.valid) {
          addIssue({
            ruleId: 'MOCK-03',
            severity: 'error',
            category: 'mock-rules',
            file: rule.sourceFile ?? op.specFile,
            target: `${op.opId} Rule #${idx + 1}`,
            message: `Mock 規則 #${idx + 1} SpEL 條件語法錯誤：${insp.error}`,
            messageEn: `Mock rule #${idx + 1} invalid SpEL condition: ${insp.error}`,
          });
        }
      });
    }
  }

  // 4. StateLang cross-reference checks (External opIds, SubStateMachines, ServiceBeans)
  const externalOpIds = new Set(bundle.externalOps.map((o) => o.opId));
  const javaBeanMap = new Map(bundle.javaBeans.map((b) => [b.beanName, b]));

  for (const [mName, graph] of Object.entries(machineGraphs)) {
    const slEntry = bundle.stateLangs.find((s) => s.id === mName);
    const file = slEntry?.file;

    for (const node of graph.nodes) {
      // 4A. SubStateMachine target check
      if (node.type === 'SubStateMachine') {
        const target = (node.stateMachineName ?? '').trim();
        if (!target || !machineGraphs[target]) {
          addIssue({
            ruleId: 'SL-01',
            severity: 'error',
            category: 'statelang',
            file,
            target: `${mName}.${node.name}`,
            message: `SubStateMachine '${node.name}' 參照的子狀態機 '${target || '(empty)'}' 不存在。`,
            messageEn: `SubStateMachine '${node.name}' references missing machine '${target || '(empty)'}'.`,
          });
        }
      }

      // 4B. ServiceTask checks
      if (node.type === 'ServiceTask') {
        const svcName = (node.serviceName ?? '').trim();
        const methodName = (node.serviceMethod ?? '').trim();

        if (!svcName || !methodName) {
          addIssue({
            ruleId: 'SL-02',
            severity: 'warning',
            category: 'statelang',
            file,
            target: `${mName}.${node.name}`,
            message: `ServiceTask '${node.name}' 缺少 ServiceName 或 ServiceMethod。`,
            messageEn: `ServiceTask '${node.name}' is missing ServiceName or ServiceMethod.`,
          });
          continue;
        }

        // Check myOpenApiService spec#opId (or 2-arg / bare opId) mounting
        if (svcName === 'myOpenApiService') {
          const inputArr = safeParseJson<unknown[]>(node.inputJson);
          let rawRef = '';
          if (Array.isArray(inputArr)) {
            const a0 = typeof inputArr[0] === 'string' ? inputArr[0] : '';
            const a1 = typeof inputArr[1] === 'string' ? inputArr[1] : '';
            if (a1.includes('#') || externalOpIds.has(a1.trim())) {
              rawRef = a1.trim();
            } else if (a0.includes('#') || externalOpIds.has(a0.trim())) {
              rawRef = a0.trim();
            } else {
              rawRef = (a1 || a0).trim();
            }
          }
          if (!rawRef) {
            addIssue({
              ruleId: 'EXT-01',
              severity: 'error',
              category: 'external-api',
              file,
              target: `${mName}.${node.name}`,
              message: `myOpenApiService 節點 '${node.name}' 缺少目標 OpenAPI operationId（須為 specPath#operationId 或 operationId）。`,
              messageEn: `myOpenApiService node '${node.name}' is missing a target OpenAPI operationId.`,
            });
          } else {
            const opId = rawRef.includes('#') ? rawRef.split('#', 2)[1]?.trim() ?? '' : rawRef;
            if (!externalOpIds.has(opId)) {
              addIssue({
                ruleId: 'EXT-02',
                severity: 'error',
                category: 'external-api',
                file,
                target: `${mName}.${node.name}`,
                message: `節點 '${node.name}' 呼叫的外部 operationId '${opId}' 未掛載於 specs/external/。`,
                messageEn: `Node '${node.name}' invokes unmounted external operationId '${opId}'.`,
              });
            }
          }
        }

        // Check Bean registration (or configured Fallback Stub)
        const isRegistered =
          services.has(svcName, methodName) ||
          Object.prototype.hasOwnProperty.call(customBeanStubs, `${svcName}.${methodName}`);
        if (!isRegistered) {
          const javaMatch = javaBeanMap.get(svcName);
          const builtinMethods = BUILTIN_PLATFORM_BEAN_METHODS[svcName];
          const inputArrForFallback = safeParseJson<unknown[]>(node.inputJson);
          const matchedSpecRefOp = Array.isArray(inputArrForFallback)
            ? inputArrForFallback.find((item): item is string => {
                if (typeof item !== 'string' || !item.includes('#')) return false;
                const opPart = item.split('#', 2)[1]?.trim() ?? '';
                return externalOpIds.has(opPart);
              })
            : undefined;
          if (builtinMethods && !builtinMethods.includes(methodName)) {
            addIssue({
              ruleId: 'SV-01',
              severity: 'error',
              category: 'beans',
              file,
              target: `${mName}.${node.name}`,
              message: `平台內建 Bean '${svcName}' 不支援方法 '${methodName}()'。`,
              messageEn: `Platform bean '${svcName}' does not expose method '${methodName}()'.`,
              missingBean: { serviceName: svcName, methodName },
            });
          } else if (externalOpIds.has(methodName) || matchedSpecRefOp) {
            const routedTarget = matchedSpecRefOp ?? methodName;
            addIssue({
              ruleId: 'EXT-03',
              severity: 'info',
              category: 'external-api',
              file,
              target: `${mName}.${node.name}`,
              message: `節點 '${node.name}' 的 '${svcName}.${methodName}()' 未註冊為本地 Bean，執行時將自動轉派至 External OpenAPI '${routedTarget}'。`,
              messageEn: `Node '${node.name}' ('${svcName}.${methodName}()') is not a local bean; runtime will auto-dispatch it to External OpenAPI operation '${routedTarget}'.`,
            });
          } else if (javaMatch) {
            addIssue({
              ruleId: 'SV-02',
              severity: 'warning',
              category: 'beans',
              file: javaMatch.file,
              target: `${svcName}.${methodName}()`,
              message: `偵測到 Java 服務 '${javaMatch.className}'，但專案尚未提供對應的 services/*.mock.js 實作；可點擊下方一鍵建立模擬回傳 Stub。`,
              messageEn: `Found Java service '${javaMatch.className}' without a matching services/*.mock.js; add a fallback mock stub to simulate it.`,
              suggestion: `建立 ${svcName}.${methodName} 模擬回傳 JSON 或新增 services/${svcName}.mock.js`,
              missingBean: { serviceName: svcName, methodName },
            });
          } else {
            addIssue({
              ruleId: 'SV-03',
              severity: 'warning',
              category: 'beans',
              file,
              target: `${mName}.${node.name}`,
              message: `節點 '${node.name}' 呼叫的 Bean '${svcName}.${methodName}()' 尚未註冊，執行時將拋錯（可於此處建立 Fallback Mock Stub）。`,
              messageEn: `Bean '${svcName}.${methodName}()' referenced by '${node.name}' is not registered; add a fallback mock stub.`,
              missingBean: { serviceName: svcName, methodName },
            });
          }
        }
      }

      // 4C. Static StateLang SpEL validation (Input, Output, Status)
      const checkSpelField = (fieldPath: string, rawExpr: string) => {
        const trimmed = rawExpr.trim();
        if (!trimmed || trimmed === '$.#root' || trimmed === '$.$' || trimmed === '$' || trimmed === '#root') {
          return;
        }
        const normalizedForInspect = trimmed.replace(/\$Return\b/g, '#root');
        const insp = inspectSpelRule(normalizedForInspect);
        if (!insp.valid) {
          addIssue({
            ruleId: 'SL-SPEL-01',
            severity: 'error',
            category: 'statelang',
            file,
            target: `${mName}.${node.name} (${fieldPath})`,
            message: `節點 '${node.name}' 的 ${fieldPath} SpringEL 無法解析：${insp.error}（表達式：${trimmed}）`,
            messageEn: `Node '${node.name}' ${fieldPath} SpEL parse error: ${insp.error} (expression: ${trimmed})`,
          });
        }
      };

      const walkTemplateForSpel = (val: unknown, path: string) => {
        if (typeof val === 'string') {
          if (val.trim().startsWith('$.')) {
            checkSpelField(path, val);
          }
          return;
        }
        if (Array.isArray(val)) {
          val.forEach((item, idx) => walkTemplateForSpel(item, `${path}[${idx}]`));
          return;
        }
        if (val && typeof val === 'object') {
          for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
            walkTemplateForSpel(v, `${path}.${k}`);
          }
        }
      };

      const parsedInputForSpel = safeParseJson<unknown[]>(node.inputJson);
      if (Array.isArray(parsedInputForSpel)) {
        parsedInputForSpel.forEach((item, idx) => walkTemplateForSpel(item, `Input[${idx}]`));
      }

      const parsedOutputForSpel = safeParseJson<Record<string, unknown>>(node.outputJson);
      if (parsedOutputForSpel && typeof parsedOutputForSpel === 'object' && !Array.isArray(parsedOutputForSpel)) {
        for (const [k, v] of Object.entries(parsedOutputForSpel)) {
          if (typeof v === 'string' && v.trim().startsWith('$.')) {
            checkSpelField(`Output.${k}`, v);
          }
        }
      }

      if (node.statusMap && node.statusMap.length > 0) {
        for (const rule of node.statusMap) {
          const cond = rule.key.trim();
          if (cond && !cond.startsWith('$Exception{')) {
            checkSpelField(`Status → ${rule.value}`, cond);
          }
        }
      }
    }

    // 4D. Static Choice edge SpEL validation
    for (const edge of graph.edges) {
      if (edge.type === 'Choice' && edge.expression && edge.expression.trim()) {
        const expr = edge.expression.trim();
        const insp = inspectSpelRule(expr);
        if (!insp.valid) {
          addIssue({
            ruleId: 'SL-SPEL-01',
            severity: 'error',
            category: 'statelang',
            file,
            target: `${mName}.${edge.source} → ${edge.target}`,
            message: `Choice 節點 '${edge.source}' 分支條件 SpringEL 無法解析：${insp.error}（表達式：${expr}）`,
            messageEn: `Choice '${edge.source}' branch SpEL parse error: ${insp.error} (expression: ${expr})`,
          });
        }
      }
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    errorCount: issues.filter((i) => i.severity === 'error').length,
    warningCount: issues.filter((i) => i.severity === 'warning').length,
    infoCount: issues.filter((i) => i.severity === 'info').length,
    issues,
    discoveredBeans: services.listServiceNames(),
  };
}
