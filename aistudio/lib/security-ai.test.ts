import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createConversation,
  createThinkTagSplitter,
  deleteAiProfile,
  deleteConversation,
  getConversation,
  listActiveAiRuns,
  listAiProfiles,
  saveAiProfile,
  startBackgroundAiChat,
  subscribeToAiRun,
} from './ai-service';
import { loadConfig } from './config';
import { computeLineDiff } from './diff';
import { parseInlineTokens, parseMarkdownBlocks, sanitizeLinkHref } from './markdown';
import { redactSensitiveText } from './redaction';
import { classifyIpAddress, validateLoopbackProbeUrl, validateOutboundUrl } from './ssrf-guard';

test('SSRF guard permanently blocks cloud metadata, link-local, and illegal schemes', async () => {
  const awsMeta = await validateOutboundUrl('http://169.254.169.254/latest/meta-data/', {
    allowLocalAndPrivate: true,
    skipDnsLookup: true,
  });
  assert.equal(awsMeta.allowed, false);

  const gcpMeta = await validateOutboundUrl('http://metadata.google.internal/computeMetadata/v1/', {
    allowLocalAndPrivate: true,
    skipDnsLookup: true,
  });
  assert.equal(gcpMeta.allowed, false);

  const ipv6Meta = await validateOutboundUrl('http://[fd00:ec2::254]/latest/', {
    allowLocalAndPrivate: true,
    skipDnsLookup: true,
  });
  assert.equal(ipv6Meta.allowed, false);

  const fileScheme = await validateOutboundUrl('file:///etc/passwd', {
    allowLocalAndPrivate: true,
    skipDnsLookup: true,
  });
  assert.equal(fileScheme.allowed, false);

  const localBlocked = await validateOutboundUrl('http://127.0.0.1:11434/v1', {
    allowLocalAndPrivate: false,
    skipDnsLookup: true,
  });
  assert.equal(localBlocked.allowed, false);

  const localAllowed = await validateOutboundUrl('http://127.0.0.1:11434/v1', {
    allowLocalAndPrivate: true,
    skipDnsLookup: true,
  });
  assert.equal(localAllowed.allowed, true);

  assert.equal(classifyIpAddress('::ffff:169.254.169.254'), 'metadata');
  assert.equal(validateLoopbackProbeUrl('http://127.0.0.1:3000/aistudio/api/meta').allowed, true);
  assert.equal(validateLoopbackProbeUrl('https://example.com').allowed, false);
});

test('outbound secret redaction masks API keys, JWTs, Bearer tokens, and DB passwords', () => {
  const sample = [
    'OPENAI_API_KEY=sk-proj-1234567890abcdefghijklmnop',
    'Authorization: Bearer mySuperSecretTokenValue12345',
    'DATABASE_URL=postgres://admin:S3cr3tPass!@db.internal:5432/prod',
    'JWT=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
  ].join('\n');

  const result = redactSensitiveText(sample);
  assert.ok(result.count >= 4);
  assert.ok(!result.redactedText.includes('sk-proj-1234567890'));
  assert.ok(!result.redactedText.includes('mySuperSecretTokenValue12345'));
  assert.ok(!result.redactedText.includes('S3cr3tPass!'));
  assert.ok(!result.redactedText.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'));
});

test('line diff engine accurately computes additions, removals, and context', () => {
  const diff = computeLineDiff('line1\nline2\nline3', 'line1\nline2-mod\nline3\nline4');
  assert.equal(diff.filter((d) => d.type === 'remove').length, 1);
  assert.equal(diff.filter((d) => d.type === 'add').length, 2);
  assert.equal(diff.filter((d) => d.type === 'context').length, 2);
});

test('safe markdown blocks javascript: links and parses code fences cleanly', () => {
  assert.equal(sanitizeLinkHref('javascript:alert(1)'), null);
  assert.equal(sanitizeLinkHref('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeLinkHref('https://example.com/docs'), 'https://example.com/docs');

  const blocks = parseMarkdownBlocks('## 標題\n\n```bash\necho hi\n```\n\n- 項目一\n- 項目二');
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'code');
  assert.equal(blocks[2].type, 'list');

  const tokens = parseInlineTokens('點此 [惡意](javascript:alert(1)) 與 [安全](https://example.com)');
  assert.equal(tokens.filter((t) => t.type === 'link').length, 1);
});

test('createThinkTagSplitter splits <think> blocks cleanly across arbitrary chunk boundaries', () => {
  let content = '';
  let reasoning = '';
  const splitter = createThinkTagSplitter(
    (txt) => {
      content += txt;
    },
    (r) => {
      reasoning += r;
    }
  );

  const chunks = ['前文 ', '<thi', 'nk>深度', '推理步驟 1', '</th', 'ink>', '最終結論與建議'];
  for (const c of chunks) {
    splitter.push(c);
  }
  splitter.flush();

  assert.equal(reasoning, '深度推理步驟 1');
  assert.equal(content, '前文 最終結論與建議');
});

test('detached background AI run survives subscriber disconnect and replays full output on reconnect', async () => {
  const conv = createConversation({
    title: 'unit-test-detached-run',
    profileId: 'prof-local-analyzer',
    toolMode: 'chat_only',
  });

  try {
    const run = startBackgroundAiChat({
      conversationId: conv.id,
      prompt: '請檢查目前系統記憶體與狀態',
      profileId: 'prof-local-analyzer',
      toolMode: 'chat_only',
      role: 'admin',
    });

    const activeList = listActiveAiRuns(conv.id);
    assert.equal(activeList.length, 1);
    assert.equal(activeList[0].runId, run.runId);

    // Simulate client navigating away immediately after first event
    const initialEvents: string[] = [];
    const unsub1 = subscribeToAiRun(run.runId, (evt) => {
      initialEvents.push(evt);
    });
    assert.ok(unsub1);
    unsub1();

    // Wait for detached background run to finish on its own
    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error('Background run timed out')), 10_000);
      const unsub2 = subscribeToAiRun(run.runId, (evt) => {
        if (evt === 'done') {
          clearTimeout(deadline);
          unsub2?.();
          resolve();
        } else if (evt === 'error') {
          clearTimeout(deadline);
          unsub2?.();
          reject(new Error('Unexpected error event'));
        }
      });
    });

    // Late reconnect should replay accumulated reasoning, delta, and done
    const replayEvents: Array<{ evt: string; data: Record<string, unknown> }> = [];
    subscribeToAiRun(run.runId, (evt, data) => {
      replayEvents.push({ evt, data: data as Record<string, unknown> });
    });

    assert.ok(replayEvents.some((e) => e.evt === 'reasoning'));
    assert.ok(replayEvents.some((e) => e.evt === 'delta'));
    assert.ok(replayEvents.some((e) => e.evt === 'done'));

    const persisted = getConversation(conv.id);
    assert.ok(persisted);
    assert.equal(persisted.messages.length, 2);
    assert.equal(persisted.messages[1].role, 'assistant');
    assert.ok((persisted.messages[1].reasoning || '').length > 0);
    assert.ok(persisted.messages[1].content.length > 0);
  } finally {
    deleteConversation(conv.id);
  }
});

test('custom AI endpoints persist across vault key loss without leaking plaintext API keys', () => {
  const prevWorkspace = process.env.AISTUDIO_WORKSPACE;
  const prevVaultKey = process.env.AISTUDIO_VAULT_KEY;
  const globalVault = globalThis as unknown as { __aistudioEphemeralVaultKey?: Buffer };
  const prevEphemeral = globalVault.__aistudioEphemeralVaultKey;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aistudio-profile-persist-'));

  try {
    process.env.AISTUDIO_WORKSPACE = tmpDir;
    delete process.env.AISTUDIO_VAULT_KEY;
    delete globalVault.__aistudioEphemeralVaultKey;
    loadConfig(true);

    const secretKey = 'sk-secret-do-not-leak-plaintext-999';
    const created = saveAiProfile({
      name: 'MiniMax Test Endpoint',
      provider: 'openai-compatible',
      baseUrl: 'https://api.example.com/v1',
      apiKey: secretKey,
      apiKeyMode: 'vault',
      model: 'MiniMax-M3.1-Flash',
    });

    const initialProfiles = listAiProfiles();
    const foundInitial = initialProfiles.find((p) => p.id === created.id);
    assert.ok(foundInitial);
    assert.equal(foundInitial.hasApiKey, true);
    assert.equal(foundInitial.needsKeyReentry, false);

    // Ensure non-secret metadata file contains endpoint but NEVER contains plaintext secret
    const metaPath = path.join(tmpDir, 'aistudio', '.runtime', 'ai-profiles.json');
    assert.equal(fs.existsSync(metaPath), true);
    const metaRaw = fs.readFileSync(metaPath, 'utf8');
    assert.ok(metaRaw.includes('MiniMax Test Endpoint'));
    assert.equal(metaRaw.includes(secretKey), false);

    // Simulate process restart with new ephemeral vault key -> secrets vault undecryptable
    delete globalVault.__aistudioEphemeralVaultKey;

    const afterRestart = listAiProfiles();
    const foundAfterRestart = afterRestart.find((p) => p.id === created.id);
    assert.ok(foundAfterRestart, 'Custom endpoint must still exist after ephemeral vault key rotation');
    assert.equal(foundAfterRestart.name, 'MiniMax Test Endpoint');
    assert.equal(foundAfterRestart.model, 'MiniMax-M3.1-Flash');
    assert.equal(foundAfterRestart.needsKeyReentry, true);

    // Deleting custom endpoint removes it cleanly
    assert.equal(deleteAiProfile(created.id), true);
    assert.equal(listAiProfiles().some((p) => p.id === created.id), false);
  } finally {
    if (prevWorkspace === undefined) delete process.env.AISTUDIO_WORKSPACE;
    else process.env.AISTUDIO_WORKSPACE = prevWorkspace;
    if (prevVaultKey === undefined) delete process.env.AISTUDIO_VAULT_KEY;
    else process.env.AISTUDIO_VAULT_KEY = prevVaultKey;
    if (prevEphemeral === undefined) delete globalVault.__aistudioEphemeralVaultKey;
    else globalVault.__aistudioEphemeralVaultKey = prevEphemeral;
    loadConfig(true);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
