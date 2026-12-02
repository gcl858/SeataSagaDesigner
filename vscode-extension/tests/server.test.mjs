import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const serverModPath = path.resolve(
  process.cwd(),
  'vscode-extension/dist/vscode-extension/src/server.js'
);

test('LocalDesignerServer serves static pages, blocks traversal, falls back on busy port, and stops instantaneously', async () => {
  assert.ok(
    fs.existsSync(serverModPath),
    `Compiled server module not found at ${serverModPath}. Run "npm run build:vsix" first.`
  );
  const { LocalDesignerServer, resolveSafeStaticFile } = require(serverModPath);

  // Create a minimal fixture web-dist directory
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seata-saga-vsix-test-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'index.html'), '<html><body>Seata Saga Root</body></html>');
    fs.mkdirSync(path.join(tmpDir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'docs', 'index.html'), '<html><body>Seata Saga Docs</body></html>');
    fs.writeFileSync(path.join(tmpDir, '404.html'), '<html><body>Custom 404</body></html>');

    // Path traversal guard unit check
    assert.equal(resolveSafeStaticFile(tmpDir, '/../../etc/passwd'), null);
    assert.equal(resolveSafeStaticFile(tmpDir, '/%2e%2e/%2e%2e/etc/passwd'), null);
    assert.ok(resolveSafeStaticFile(tmpDir, '/')?.endsWith('index.html'));
    assert.ok(resolveSafeStaticFile(tmpDir, '/docs')?.endsWith(path.join('docs', 'index.html')));

    // Occupy an ephemeral port to test EADDRINUSE fallback
    const blocker = http.createServer((_req, res) => res.end('busy'));
    await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const busyPort = blocker.address().port;

    const states = [];
    const srv = new LocalDesignerServer({
      webRoot: tmpDir,
      onStateChange: (s) => states.push(s.status),
    });

    try {
      const started = await srv.start({ host: '127.0.0.1', port: busyPort });
      assert.equal(started.status, 'running');
      assert.equal(started.usedFallbackPort, true);
      assert.notEqual(started.port, busyPort);
      assert.ok(started.url);

      // 1. Root HTML
      const rootRes = await fetch(`${started.url}/`);
      assert.equal(rootRes.status, 200);
      assert.match(rootRes.headers.get('content-type') || '', /text\/html/);
      assert.match(await rootRes.text(), /Seata Saga Root/);

      // 2. Docs trailing-slash / clean path
      const docsRes = await fetch(`${started.url}/docs`);
      assert.equal(docsRes.status, 200);
      assert.match(await docsRes.text(), /Seata Saga Docs/);

      // 3. Health endpoint
      const healthRes = await fetch(`${started.url}/api/health`);
      assert.equal(healthRes.status, 200);
      const healthJson = await healthRes.json();
      assert.equal(healthJson.ok, true);
      assert.equal(healthJson.port, started.port);

      // 4. Native /api/saga/ai-layout GET endpoint
      const aiRes = await fetch(`${started.url}/api/saga/ai-layout`);
      assert.equal(aiRes.status, 200);
      const aiJson = await aiRes.json();
      assert.equal(aiJson.ok, true);
      assert.equal(aiJson.runtime, 'vscode-extension-local-server');

      // 5. Missing route returns 404
      const missingRes = await fetch(`${started.url}/does-not-exist`);
      assert.equal(missingRes.status, 404);

      // 6. Stop releases port immediately even after keep-alive fetch connections
      const stopStartedAt = Date.now();
      const stopped = await srv.stop();
      const stopElapsed = Date.now() - stopStartedAt;
      assert.equal(stopped.status, 'stopped');
      assert.equal(stopped.port, null);
      assert.ok(stopElapsed < 1000, `Expected fast stop (<1000ms), took ${stopElapsed}ms`);
      assert.ok(states.includes('starting'));
      assert.ok(states.includes('running'));
      assert.ok(states.includes('stopped'));
    } finally {
      await srv.stop();
      await new Promise((resolve) => blocker.close(resolve));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
