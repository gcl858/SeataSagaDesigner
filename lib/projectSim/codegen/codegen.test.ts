import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { extractZipArchive } from '../../saga/zipBuilder';
import { loadProjectBundle } from '../projectLoader';
import type { VirtualProjectFile } from '../types';
import { parseGroovyScriptToIR } from './ir/groovySubsetParser';
import { buildFeatureBlueprintIR } from './ir/irBuilder';
import { analyzeCodegenReadiness } from './ir/readinessAnalyzer';
import { parseSpelToExprIR } from './ir/spelToIr';
import { DEFAULT_CODEGEN_OPTIONS } from './ir/types';
import { computeMergePlan, mergeMarkedPomXml, sha256Hex } from './manifest';
import { buildProjectZipBytes, compileBundlesToProject, listCodegenTargets } from './registry';
import { runSandboxedMavenVerify } from './server/localVerifyRunner';
import { emitJavaExpr } from './targets/javaSpringBoot/javaExprEmitter';

function readFeatureDirFiles(rootDir: string): VirtualProjectFile[] {
  const files: VirtualProjectFile[] = [];
  const walk = (dir: string, relPrefix = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (['.yaml', '.yml', '.json', '.js', '.java', '.sql', '.md'].includes(ext)) {
          files.push({ path: rel, content: fs.readFileSync(full, 'utf8') });
        }
      }
    }
  };
  walk(rootDir);
  return files;
}

function loadOmniCashBundle() {
  const dir = path.resolve(process.cwd(), 'examples/features/omni-cash-transaction');
  const files = readFeatureDirFiles(dir);
  return loadProjectBundle(files, 'omni-cash-transaction');
}

function createSyntheticSecondFeatureBundle() {
  const files: VirtualProjectFile[] = [
    {
      path: 'feature.yaml',
      content: `id: order-refund
name: Order Refund Flow
version: 1.0.0
domain: commerce
businessKeyField: refundId
`,
    },
    {
      path: 'statelang/order_refund.saga.yaml',
      content: `Name: order_refund
Comment: Order refund orchestration
StartState: CallRefundHost
Version: 1.0.0
States:
  CallRefundHost:
    Type: ServiceTask
    ServiceName: myOpenApiService
    ServiceMethod: callExternalApi
    CompensateState: ReverseRefundHost
    Input:
      - executeRefund
      - $.#root
    Output:
      refundResult: $.#root
    Status:
      "[status] == 'SU'": SU
      "[status] == 'FA'": FA
    Next: CheckResult
  ReverseRefundHost:
    Type: ServiceTask
    IsForCompensation: true
    ServiceName: myOpenApiService
    ServiceMethod: callExternalApi
    Input:
      - reverseRefund
      - $.#root
  CheckResult:
    Type: Choice
    Choices:
      - Expression: "[refundResult]?.get('status') == 'SU'"
        Next: DoneOk
    Default: TriggerComp
  TriggerComp:
    Type: CompensationTrigger
    Next: DoneFail
  DoneOk:
    Type: Succeed
  DoneFail:
    Type: Fail
    ErrorCode: REFUND_FAILED
    Message: Refund failed
`,
    },
  ];
  return loadProjectBundle(files, 'order-refund');
}

function assertBalancedJavaBraces(filePath: string, code: string) {
  let depth = 0;
  let inString = false;
  let inChar = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (inString) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inString = false;
      continue;
    }
    if (inChar) {
      if (ch === '\\') i += 1;
      else if (ch === "'") inChar = false;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "'") {
      inChar = true;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    assert.ok(depth >= 0, `Negative brace depth in ${filePath} at index ${i}`);
  }
  assert.equal(depth, 0, `Unbalanced braces (depth=${depth}) in ${filePath}`);
}

describe('Feature-to-SpringBoot Pure Java Codegen', () => {
  it('transpiles Seata SpEL expressions cleanly to null-safe Java ExprOps', () => {
    const expr = parseSpelToExprIR("[depositResult]?.get('status') == 'SU' && [amount] != null");
    assert.notEqual(expr.kind, 'raw-fallback');
    const javaCode = emitJavaExpr(expr, { rootVar: 'ctx.asMap()' });
    assert.match(javaCode, /ExprOps\.eq/);
    assert.match(javaCode, /ExprOps\.neq/);
    assert.doesNotMatch(javaCode, /TODO/);
  });

  it('transpiles omni-cash-transaction AssembleOutputAndEnd Groovy script with exact confidence', () => {
    const bundle = loadOmniCashBundle();
    const bp = buildFeatureBlueprintIR(bundle);
    const parentFlow = bp.flows.find((f) => f.id === 'omni_cash_transaction');
    assert.ok(parentFlow, 'Expected parent flow omni_cash_transaction');

    const findScripts = (stmts: typeof parentFlow.body): Array<Extract<(typeof stmts)[number], { kind: 'script' }>> => {
      const out: Array<Extract<(typeof stmts)[number], { kind: 'script' }>> = [];
      for (const s of stmts) {
        if (s.kind === 'script') out.push(s);
        else if (s.kind === 'branch') {
          for (const c of s.cases) out.push(...findScripts(c.body));
          out.push(...findScripts(s.defaultBody));
        }
      }
      return out;
    };

    const allScripts = [
      ...findScripts(parentFlow.body),
      ...parentFlow.helpers.flatMap((h) => findScripts(h.body)),
    ];
    assert.ok(allScripts.length >= 1, 'Expected at least 1 ScriptTask');
    for (const sc of allScripts) {
      assert.equal(sc.script.confidence, 'exact', `Expected exact Groovy transpilation for ${sc.nodeId}`);
    }

    // Standalone direct test of groovy parser with Elvis + instanceof + map literal + remove
    const parsed = parseGroovyScriptToIR(`
      int httpCode = 200
      String fs = finalStatus ?: 'FAILED'
      def resp = [
        status: fs,
        _finalHttpCode: httpCode
      ]
      if (validationErrors instanceof List && !validationErrors.isEmpty()) {
        resp.remove('extra')
      }
      return resp
    `);
    assert.equal(parsed.confidence, 'exact');
    assert.ok(parsed.statements.length >= 5);
  });

  it('compiles omni-cash-transaction into a complete, pure Java multi-module Spring Boot project with zero state machine', async () => {
    const bundle = loadOmniCashBundle();
    const { blueprints, readinessReports, tree } = compileBundlesToProject([bundle], {
      ...DEFAULT_CODEGEN_OPTIONS,
      packageMode: 'full-project',
    });

    assert.equal(blueprints.length, 1);
    const report = readinessReports['omni-cash-transaction'];
    assert.ok(report.ready, 'omni-cash-transaction should be export-ready with 0 blockers');
    assert.equal(report.blockerCount, 0);
    assert.equal(report.warningCount, 0, 'Expected zero warnings on omni-cash-transaction');
    assert.equal(report.metrics.javaServiceCount, 1);
    assert.equal(report.metrics.scenarioCount, 21);

    // 1. Verify strict multi-module separation and 100% unique file paths
    const paths = new Set(tree.files.map((f) => f.path));
    assert.equal(paths.size, tree.files.length, 'Every generated file path must be unique');
    assert.ok(paths.has('pom.xml'));
    assert.ok(paths.has('platform-spi/pom.xml'));
    assert.ok(paths.has('platform-core/pom.xml'));
    assert.ok(paths.has('app-runtime/pom.xml'));
    assert.ok(paths.has('mock-server-app/pom.xml'));
    assert.ok(paths.has('features/feature-omni-cash-transaction/pom.xml'));
    assert.ok(paths.has('.codegen-manifest.json'));
    assert.ok(paths.has('scripts/register-feature.sh'));
    assert.ok(paths.has('scripts/register-feature.ps1'));

    // 2. Verify ZERO Seata Saga runtime dependencies or imports in generated production code / POMs
    for (const f of tree.files) {
      if (f.category === 'tests' || f.path.includes('/resources/features/')) continue;
      if (f.language === 'xml' || f.language === 'java') {
        assert.doesNotMatch(
          f.content,
          /seata-saga-engine|io\.seata\.saga|org\.apache\.seata\.saga|StateMachineEngine/,
          `Generated production file ${f.path} must not reference Seata Saga engine`
        );
      }
    }

    // 3. Verify every generated Java file has balanced braces and valid package declaration
    const javaFiles = tree.files.filter((f) => f.language === 'java');
    assert.ok(javaFiles.length >= 30, `Expected >=30 Java files, got ${javaFiles.length}`);
    for (const jf of javaFiles) {
      assert.match(jf.content, /^package\s+[a-z0-9_.]+;/m, `Missing package in ${jf.path}`);
      assertBalancedJavaBraces(jf.path, jf.content);
    }

    // 4. Verify pure Java Orchestrator & Child Flows + LIFO CompensationScope + typed Host Clients
    const depositFlow = tree.files.find((f) => f.path.endsWith('/RepaymentCashDepositFlow.java'));
    assert.ok(depositFlow, 'Expected RepaymentCashDepositFlow.java');
    assert.match(depositFlow.content, /coreAccountCashDepositClient\.executeCoreCashDeposit\(/);
    assert.match(depositFlow.content, /creditCardRepaymentClient\.executeCreditCardRepayment\(/);
    assert.match(depositFlow.content, /scope\.register\(/);
    assert.match(depositFlow.content, /scope\.compensateAll\(/);
    assert.doesNotMatch(depositFlow.content, /while\s*\(.*state/);

    // 5. Verify OmniCashBusinessRuleValidator.java was adapted cleanly with platform-spi imports
    const validatorFile = tree.files.find((f) => f.path.endsWith('/OmniCashBusinessRuleValidator.java'));
    assert.ok(validatorFile, 'Expected adapted OmniCashBusinessRuleValidator.java');
    assert.match(validatorFile.content, /package com\.example\.platform\.features\.omnicashtransaction\.service;/);
    assert.match(validatorFile.content, /import com\.example\.platform\.spi\.BusinessRuleValidator;/);
    assert.match(validatorFile.content, /import com\.example\.platform\.spi\.SensitiveDataMasker;/);
    assert.match(validatorFile.content, /import com\.example\.platform\.spi\.ValidationError;/);
    assert.match(validatorFile.content, /validateCancellationMatch/);

    // 6. Verify all 21 E2E scenarios emitted into JUnit 5 test class + ArchUnit test
    const e2eTest = tree.files.find((f) => f.path.endsWith('ScenarioE2ETest.java'));
    assert.ok(e2eTest, 'Expected ScenarioE2ETest.java');
    const testAnnotations = e2eTest.content.match(/@Test/g) ?? [];
    assert.equal(testAnnotations.length, 21, 'Expected 21 @Test methods matching scenarios.yaml');

    const archTest = tree.files.find((f) => f.path.endsWith('ArchitectureTest.java'));
    assert.ok(archTest, 'Expected ArchUnit ArchitectureTest.java');

    // 7. Verify ZIP archive builds & extracts cleanly
    const zipBytes = buildProjectZipBytes(tree);
    assert.ok(zipBytes.length > 10_000);
    const extracted = await extractZipArchive(zipBytes);
    assert.equal(extracted.length, tree.files.length);
  });

  it('supports feature-module-only, platform-base-only, and multi-feature-workspace modes', () => {
    const omni = loadOmniCashBundle();
    const refund = createSyntheticSecondFeatureBundle();

    // Feature-module-only must NOT include platform-spi / platform-core / app-runtime
    const featOnly = compileBundlesToProject([omni], {
      ...DEFAULT_CODEGEN_OPTIONS,
      packageMode: 'feature-module-only',
    }).tree;
    assert.ok(featOnly.files.some((f) => f.path.startsWith('features/feature-omni-cash-transaction/')));
    assert.ok(!featOnly.files.some((f) => f.path.startsWith('platform-spi/')));
    assert.ok(!featOnly.files.some((f) => f.path.startsWith('platform-core/')));
    assert.ok(!featOnly.files.some((f) => f.path.startsWith('app-runtime/')));

    // Platform-base-only must include platform-spi/core/app-runtime and zero features/
    const baseOnly = compileBundlesToProject([omni], {
      ...DEFAULT_CODEGEN_OPTIONS,
      packageMode: 'platform-base-only',
    }).tree;
    assert.ok(baseOnly.files.some((f) => f.path === 'platform-spi/pom.xml'));
    assert.ok(baseOnly.files.some((f) => f.path === 'platform-core/pom.xml'));
    assert.ok(baseOnly.files.some((f) => f.path === 'app-runtime/pom.xml'));
    assert.ok(!baseOnly.files.some((f) => f.path.startsWith('features/')));

    // Multi-feature-workspace bundles both features cleanly into one shared base
    const multi = compileBundlesToProject([omni, refund], {
      ...DEFAULT_CODEGEN_OPTIONS,
      packageMode: 'multi-feature-workspace',
    }).tree;
    const rootPom = multi.files.find((f) => f.path === 'pom.xml')!;
    const appPom = multi.files.find((f) => f.path === 'app-runtime/pom.xml')!;
    assert.match(rootPom.content, /<module>features\/feature-omni-cash-transaction<\/module>/);
    assert.match(rootPom.content, /<module>features\/feature-order-refund<\/module>/);
    assert.match(appPom.content, /<artifactId>feature-omni-cash-transaction<\/artifactId>/);
    assert.match(appPom.content, /<artifactId>feature-order-refund<\/artifactId>/);
  });

  it('protects user edits and incrementally patches pom.xml during round-trip base merges', () => {
    const omni = loadOmniCashBundle();
    const refund = createSyntheticSecondFeatureBundle();

    // 1. Export initial full project with omni-cash-transaction
    const initialTree = compileBundlesToProject([omni], {
      ...DEFAULT_CODEGEN_OPTIONS,
      packageMode: 'full-project',
    }).tree;

    const existingMap: Record<string, string> = {};
    for (const f of initialTree.files) {
      existingMap[f.path] = f.content;
    }

    // 2. Simulate user customizing a user-scaffold file (*FlowHooks.java) AND editing a managed file
    const hooksPath = Object.keys(existingMap).find((p) => p.endsWith('FlowHooks.java'))!;
    existingMap[hooksPath] = existingMap[hooksPath].replace(
      'beforeFlow(',
      '/* team edit */ beforeFlow('
    );
    const controllerPath = Object.keys(existingMap).find((p) => p.endsWith('Controller.java'))!;
    existingMap[controllerPath] = existingMap[controllerPath] + '\n// manual edit on managed file\n';

    // 3. Re-export omni-cash-transaction against the modified workspace
    const reExportPlan = computeMergePlan(
      initialTree.files,
      existingMap,
      ['feature-omni-cash-transaction'],
      DEFAULT_CODEGEN_OPTIONS.groupId
    );
    const hooksEntry = reExportPlan.entries.find((e) => e.path === hooksPath)!;
    assert.equal(hooksEntry.action, 'PRESERVE_SCAFFOLD');
    const ctrlEntry = reExportPlan.entries.find((e) => e.path === controllerPath)!;
    assert.equal(ctrlEntry.action, 'USER_MODIFIED_CONFLICT');

    // 4. Now export feature-order-refund in feature-module-only mode and merge into existing omni base
    const refundOnlyTree = compileBundlesToProject([refund], {
      ...DEFAULT_CODEGEN_OPTIONS,
      packageMode: 'feature-module-only',
    }).tree;
    const addFeaturePlan = computeMergePlan(
      refundOnlyTree.files,
      existingMap,
      ['feature-order-refund'],
      DEFAULT_CODEGEN_OPTIONS.groupId
    );
    const rootPomPatch = addFeaturePlan.entries.find((e) => e.path === 'pom.xml')!;
    assert.equal(rootPomPatch.action, 'POM_PATCH');
    assert.match(rootPomPatch.nextContent, /<module>features\/feature-omni-cash-transaction<\/module>/);
    assert.match(rootPomPatch.nextContent, /<module>features\/feature-order-refund<\/module>/);

    // Idempotent second POM patch produces changed=false
    const secondPatch = mergeMarkedPomXml(
      rootPomPatch.nextContent,
      ['feature-order-refund'],
      DEFAULT_CODEGEN_OPTIONS.groupId,
      'root-modules'
    );
    assert.equal(secondPatch.changed, false);
    assert.equal(sha256Hex('abc').length, 64);
  });

  it('registers .NET ASP.NET Core target parity info and enforces verify runner path safety', async () => {
    const targets = listCodegenTargets();
    const javaTarget = targets.find((t) => t.id === 'java-spring-boot');
    const dotnetTarget = targets.find((t) => t.id === 'dotnet-aspnet-core');
    assert.equal(javaTarget?.status, 'ready');
    assert.equal(dotnetTarget?.status, 'planned');
    assert.ok((dotnetTarget?.architectureMapping.length ?? 0) >= 5);

    // Path traversal rejection in localVerifyRunner (even if toolchain isn't installed, empty/oversized checks work)
    const badGoal = await runSandboxedMavenVerify(
      [{ path: '../escape.txt', content: 'x' }],
      'test-compile'
    );
    assert.equal(badGoal.ok, false);
  });
});
