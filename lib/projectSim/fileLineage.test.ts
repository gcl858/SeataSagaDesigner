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

test('fileLineage classifies omni-cash-transaction files into active, metadata-only, and unused accurately', () => {
  const files = readDirectoryRecursive(OMNI_DIR);
  const session = new ProjectSimulatorSession(files, { sourceLabel: 'omni-cash-transaction' });
  const validation = session.validateContracts();
  const report = session.getFileLineageReport(validation);

  assert.equal(report.totalFiles, files.length);
  assert.equal(report.counts.error, 0);

  // Active files
  const featureEntry = report.byPath['feature.yaml'];
  assert.equal(featureEntry?.status, 'active');
  assert.equal(featureEntry?.role, 'manifest');
  assert.ok(featureEntry.references.some((r) => r.path === 'statelang/omni_cash_transaction.saga.yaml'));

  const internalApi = report.byPath['specs/internal/omni_repayment_api.yaml'];
  assert.equal(internalApi?.status, 'active');
  assert.equal(internalApi?.role, 'internal-api');
  assert.ok(internalApi.usedBy.some((u) => u.section === 'api-flow'));
  assert.ok(internalApi.references.some((r) => r.path === 'statelang/omni_cash_transaction.saga.yaml'));

  const extCoreApi = report.byPath['specs/external/core_account_cash_deposit_api.yaml'];
  assert.equal(extCoreApi?.status, 'active');
  assert.equal(extCoreApi?.role, 'external-api');
  assert.ok(extCoreApi.references.some((r) => r.path.includes('executeCoreCashDeposit.rules.yaml')));
  assert.ok(extCoreApi.usedBy.some((u) => u.section === 'mocks'));

  const mockRule = report.byPath['specs/external/_mocks/executeCoreCashDeposit.rules.yaml'];
  assert.equal(mockRule?.status, 'active');
  assert.equal(mockRule?.role, 'mock-rules');
  assert.ok(mockRule.referencedBy.some((r) => r.path === 'specs/external/core_account_cash_deposit_api.yaml'));

  const parentSaga = report.byPath['statelang/omni_cash_transaction.saga.yaml'];
  assert.equal(parentSaga?.status, 'active');
  assert.equal(parentSaga?.role, 'statelang');
  assert.ok(parentSaga.references.some((r) => r.path === 'statelang/repayment_cash_deposit.saga.yaml'));
  assert.ok(parentSaga.referencedBy.some((r) => r.path === 'specs/internal/omni_repayment_api.yaml'));

  const childSaga = report.byPath['statelang/repayment_cash_deposit.saga.yaml'];
  assert.equal(childSaga?.status, 'active');
  assert.ok(childSaga.referencedBy.some((r) => r.path === 'statelang/omni_cash_transaction.saga.yaml'));

  const mockJs = report.byPath['services/omniCashBusinessRuleValidator.mock.js'];
  assert.equal(mockJs?.status, 'active');
  assert.equal(mockJs?.role, 'mock-plugin');

  const recon = report.byPath['reconciliation/profiles/core_and_card_hosts.yaml'];
  assert.equal(recon?.status, 'active');
  assert.equal(recon?.role, 'reconciliation');
  assert.ok(recon.usedBy.some((u) => u.section === 'audit'));

  const scenarios = report.byPath['tests/scenarios.yaml'];
  assert.equal(scenarios?.status, 'active');
  assert.equal(scenarios?.role, 'scenarios');
  assert.ok(scenarios.usedBy.some((u) => u.section === 'scenarios'));
  assert.ok(scenarios.usedBy.some((u) => u.section === 'api-flow'));

  // Metadata-only Java service
  const javaSvc = report.byPath['services/OmniCashBusinessRuleValidator.java'];
  assert.equal(javaSvc?.status, 'metadata-only');
  assert.equal(javaSvc?.role, 'java-service');

  // Unused auxiliary files (docs, db sql, java unit tests)
  assert.equal(report.byPath['docs/E2E_curl.md']?.status, 'unused');
  assert.equal(report.byPath['docs/E2E_curl.md']?.unusedKind, 'expected-auxiliary');
  assert.equal(report.byPath['db/teardown.sql']?.status, 'unused');
  assert.equal(report.byPath['db/teardown.sql']?.unusedKind, 'expected-auxiliary');
  assert.equal(report.byPath['tests/OmniCashTransactionWorkflowTest.java']?.status, 'unused');
  assert.equal(report.byPath['tests/OmniCashTransactionWorkflowTest.java']?.unusedKind, 'expected-auxiliary');
  assert.equal(report.counts.unusedOrphan, 0);
});

test('fileLineage detects orphan mock rules, disabled mock.js plugins, synthetic sources, and skipped files', () => {
  const files: VirtualProjectFile[] = [
    {
      path: 'statelang/simple_order.saga.yaml',
      content: `Name: simple_order
Comment: Minimal saga
StartState: Done
States:
  Done:
    Type: Succeed
`,
    },
    {
      path: 'specs/external/_mocks/orphanRule.rules.yaml',
      content: `- when: "true"\n  httpcode: 200\n  body: { ok: true }\n`,
    },
    {
      path: 'services/customHelper.mock.js',
      content: `register('customHelper', { check: () => ({ ok: true }) });`,
    },
    {
      path: 'notes/random.yaml',
      content: `foo: bar\n`,
    },
  ];

  const session = new ProjectSimulatorSession(files, {
    sourceLabel: 'minimal-test',
    initialConfig: { enableMockJsPlugins: false },
    skippedFiles: [{ path: 'pom.xml', reason: 'unsupported-extension' }],
  });

  const report = session.getFileLineageReport(session.validateContracts());

  assert.equal(report.byPath['statelang/simple_order.saga.yaml']?.status, 'active');
  assert.equal(report.byPath['specs/external/_mocks/orphanRule.rules.yaml']?.status, 'unused');
  assert.equal(
    report.byPath['specs/external/_mocks/orphanRule.rules.yaml']?.unusedKind,
    'orphan-or-disabled'
  );
  assert.equal(report.byPath['services/customHelper.mock.js']?.status, 'unused');
  assert.equal(report.byPath['services/customHelper.mock.js']?.unusedKind, 'orphan-or-disabled');
  assert.equal(report.byPath['notes/random.yaml']?.status, 'unused');
  assert.equal(report.byPath['notes/random.yaml']?.unusedKind, 'orphan-or-disabled');
  assert.equal(report.counts.unusedOrphan, 3);

  // Synthetic sources: missing feature.yaml, direct workflow entry, auto scenarios
  assert.ok(report.syntheticSources.some((s) => s.id === 'synth-feature-meta'));
  assert.ok(report.syntheticSources.some((s) => s.id === 'synth-direct-entry'));
  assert.ok(report.syntheticSources.some((s) => s.id === 'synth-scenarios'));

  // Skipped files preserved
  assert.equal(report.skippedFiles.length, 1);
  assert.equal(report.skippedFiles[0].path, 'pom.xml');
});
