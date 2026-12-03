import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { computeFileEtag, isProtectedWritePath, resolveSandboxPath, SandboxError } from './files-service';

test('sandbox blocks directory traversal and encoded traversal', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aistudio-sandbox-'));
  try {
    fs.writeFileSync(path.join(tmpRoot, 'safe.txt'), 'ok');

    const ok = resolveSandboxPath('safe.txt', { root: tmpRoot, mustExist: true });
    assert.equal(ok.relPath, 'safe.txt');

    assert.throws(
      () => resolveSandboxPath('../../etc/passwd', { root: tmpRoot }),
      (err: unknown) => err instanceof SandboxError && err.code === 'PATH_TRAVERSAL'
    );

    assert.throws(
      () => resolveSandboxPath('%2e%2e/%2e%2e/etc/passwd', { root: tmpRoot }),
      (err: unknown) => err instanceof SandboxError && err.code === 'PATH_TRAVERSAL'
    );

    assert.throws(
      () => resolveSandboxPath('safe.txt\0.jpg', { root: tmpRoot }),
      (err: unknown) => err instanceof SandboxError && err.code === 'INVALID_PATH'
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('sandbox blocks symlink escape outside canonical root', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aistudio-symlink-'));
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aistudio-outside-'));
  try {
    const outsideSecret = path.join(outsideDir, 'secret.txt');
    fs.writeFileSync(outsideSecret, 'top-secret');
    fs.symlinkSync(outsideSecret, path.join(tmpRoot, 'escape-link.txt'));
    fs.symlinkSync(outsideDir, path.join(tmpRoot, 'escape-dir'));

    assert.throws(
      () => resolveSandboxPath('escape-link.txt', { root: tmpRoot, mustExist: true }),
      (err: unknown) => err instanceof SandboxError && err.code === 'SYMLINK_ESCAPE'
    );

    assert.throws(
      () => resolveSandboxPath('escape-dir/new-file.txt', { root: tmpRoot }),
      (err: unknown) => err instanceof SandboxError && err.code === 'SYMLINK_ESCAPE'
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('protected write path checks and ETag uniqueness', () => {
  assert.equal(isProtectedWritePath('.git/objects/aa/bb', ['.git/objects/**', 'aistudio/.runtime/**']), true);
  assert.equal(isProtectedWritePath('aistudio/.runtime/ai-profiles.enc.json', ['.git/objects/**', 'aistudio/.runtime/**']), true);
  assert.equal(isProtectedWritePath('src/app.ts', ['.git/objects/**', 'aistudio/.runtime/**']), false);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aistudio-etag-'));
  try {
    const file = path.join(tmpRoot, 'test.txt');
    fs.writeFileSync(file, 'version-1');
    const etag1 = computeFileEtag(fs.statSync(file), fs.readFileSync(file));
    fs.writeFileSync(file, 'version-2-longer');
    const etag2 = computeFileEtag(fs.statSync(file), fs.readFileSync(file));
    assert.notEqual(etag1, etag2);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
