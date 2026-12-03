import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCgroupMemory } from './monitor-service';
import {
  evaluateCommandSafety,
  expandTemplateCommand,
  extractTemplateVariables,
  parseRunOutputSummary,
} from './runner-service';
import { validateReadOnlySql } from './tools-service';

test('command safety blocks fatal commands and protected PIDs', () => {
  const rmRoot = evaluateCommandSafety('rm -rf /', 'standard');
  assert.equal(rmRoot.allowed, false);
  assert.equal(rmRoot.riskLevel, 'blocked');

  const forkBomb = evaluateCommandSafety(':(){ :|:& };:', 'standard');
  assert.equal(forkBomb.allowed, false);

  const protectedKill = evaluateCommandSafety('kill -9 1', 'standard', new Set([1, 4242]));
  assert.equal(protectedKill.allowed, false);

  const highRisk = evaluateCommandSafety('git reset --hard HEAD~1', 'standard');
  assert.equal(highRisk.allowed, true);
  assert.equal(highRisk.requiresConfirmation, true);
  assert.equal(highRisk.riskLevel, 'elevated');

  const readonlyBlock = evaluateCommandSafety('echo hi > /tmp/x', 'readonly');
  assert.equal(readonlyBlock.allowed, false);

  const readonlyOk = evaluateCommandSafety('git status -sb', 'readonly');
  assert.equal(readonlyOk.allowed, true);
});

test('parameterized command template extraction and expansion', () => {
  const tpl = 'git log -n {{LIMIT:20}} --grep="{{KEYWORD:fix}}" -- {{LIMIT:10}}';
  const vars = extractTemplateVariables(tpl);
  assert.deepEqual(vars, [
    { name: 'LIMIT', defaultValue: '20' },
    { name: 'KEYWORD', defaultValue: 'fix' },
  ]);

  const expandedDefault = expandTemplateCommand(tpl, {});
  assert.equal(expandedDefault, 'git log -n 20 --grep="fix" -- 10');

  const expandedCustom = expandTemplateCommand(tpl, { LIMIT: '5', KEYWORD: 'feat' });
  assert.equal(expandedCustom, 'git log -n 5 --grep="feat" -- 5');
});

test('pluggable run output summary parsers', () => {
  const nodeOut = 'ℹ tests 6\nℹ pass 5\nℹ fail 1\n';
  const nodeSummary = parseRunOutputSummary(nodeOut, 1);
  assert.equal(nodeSummary.parser, 'node-test-parser');
  assert.equal(nodeSummary.passed, 5);
  assert.equal(nodeSummary.failed, 1);
  assert.equal(nodeSummary.status, 'fail');

  const mvnOut = '[INFO] Tests run: 12, Failures: 0, Errors: 0, Skipped: 1\n[INFO] BUILD SUCCESS\n';
  const mvnSummary = parseRunOutputSummary(mvnOut, 0);
  assert.equal(mvnSummary.parser, 'maven-parser');
  assert.equal(mvnSummary.passed, 11);
  assert.equal(mvnSummary.status, 'pass');

  const pyOut = '14 passed, 2 skipped in 0.42s';
  const pySummary = parseRunOutputSummary(pyOut, 0);
  assert.equal(pySummary.parser, 'pytest-parser');
  assert.equal(pySummary.passed, 14);
});

test('container cgroup v2 / v1 / Host OS memory parser', () => {
  const v2 = parseCgroupMemory({
    v2Max: '1073741824\n',
    v2Current: '536870912\n',
    v2Stat: 'anon 300000000\ninactive_file 100000000\n',
    hostTotalBytes: 8 * 1024 * 1024 * 1024,
    hostFreeBytes: 4 * 1024 * 1024 * 1024,
  });
  assert.equal(v2.source, 'Container cgroup v2');
  assert.equal(v2.totalBytes, 1073741824);
  assert.equal(v2.usedBytes, 436870912);

  const fallback = parseCgroupMemory({
    v2Max: 'max\n',
    v2Current: '1000\n',
    hostTotalBytes: 4000,
    hostFreeBytes: 1500,
  });
  assert.equal(fallback.source, 'Host OS');
  assert.equal(fallback.usedBytes, 2500);
});

test('SQLite read-only SQL validator blocks mutations and multi-statements', () => {
  assert.equal(validateReadOnlySql('SELECT * FROM users LIMIT 10').ok, true);
  assert.equal(validateReadOnlySql('PRAGMA table_info(users)').ok, true);
  assert.equal(validateReadOnlySql('DELETE FROM users').ok, false);
  assert.equal(validateReadOnlySql('SELECT 1; DROP TABLE users;').ok, false);
});
