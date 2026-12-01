import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  isAllowedDesignerUrl,
  isValidHostMessage,
} from './hostBridge';
import { buildZipArchive, computeCrc32, extractZipArchive } from './zipBuilder';
import {
  buildContentTypesXml,
  buildExtensionIconPng,
  buildExtensionPackageJson,
  buildSeataSagaJsonSchema,
  buildSeataSagaSnippets,
  buildVsCodeExtensionVsix,
  buildVsCodeExtensionVsixEntries,
  buildVsixManifestXml,
  buildWebExtensionBundleJs,
  getVsixFileName,
  isValidPublisher,
  isValidSemVer,
} from './vscodeExtensionGenerator';

test('hostBridge validates allowed designer URLs and host message schemas strictly', () => {
  assert.equal(isAllowedDesignerUrl('https://designer.example.com'), true);
  assert.equal(isAllowedDesignerUrl('http://localhost:3000'), true);
  assert.equal(isAllowedDesignerUrl('http://127.0.0.1:8080'), true);
  assert.equal(isAllowedDesignerUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedDesignerUrl('http://evil.example.com'), false);
  assert.equal(isAllowedDesignerUrl('data:text/html,<script>'), false);

  assert.equal(
    isValidHostMessage({
      type: 'host:loadDocument',
      uri: 'file:///demo.saga.yaml',
      fileName: 'demo.saga.yaml',
      format: 'yaml',
      content: 'Name: demo',
    }),
    true
  );
  assert.equal(isValidHostMessage({ type: 'host:themeChanged', theme: 'dark' }), true);
  assert.equal(
    isValidHostMessage({ type: 'host:cursorChanged', line: 12, fileKind: 'logic' }),
    true
  );
  assert.equal(isValidHostMessage({ type: 'host:loadDocument', format: 'xml' }), false);
  assert.equal(isValidHostMessage(null), false);
});

test('zipBuilder produces valid PKZIP archive with IEEE CRC-32 checksums', () => {
  // Standard CRC-32 test vector: "123456789" -> 0xcbf43926
  const crc = computeCrc32(new TextEncoder().encode('123456789'));
  assert.equal(crc, 0xcbf43926);

  const zip = buildZipArchive([
    { path: 'hello/world.txt', content: 'Seata Saga' },
    { path: 'hello/data.json', content: '{"ok":true}' },
  ]);

  // Local file header signature PK\x03\x04
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  assert.equal(zip[2], 0x03);
  assert.equal(zip[3], 0x04);

  // End of Central Directory signature PK\x05\x06 at tail - 22
  const eocdOffset = zip.length - 22;
  assert.equal(zip[eocdOffset], 0x50);
  assert.equal(zip[eocdOffset + 1], 0x4b);
  assert.equal(zip[eocdOffset + 2], 0x05);
  assert.equal(zip[eocdOffset + 3], 0x06);

  // Entry count in EOCD = 2
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(view.getUint16(eocdOffset + 10, true), 2);
});

test('VSIX metadata validators enforce SemVer, publisher IDs, and deterministic filenames', () => {
  assert.equal(isValidSemVer('1.0.0'), true);
  assert.equal(isValidSemVer('2.3.4-beta.1'), true);
  assert.equal(isValidSemVer('1.0'), false);
  assert.equal(isValidSemVer('v1.0.0'), false);

  assert.equal(isValidPublisher('seata-saga-tools'), true);
  assert.equal(isValidPublisher('my-org-123'), true);
  assert.equal(isValidPublisher('ab'), false);
  assert.equal(isValidPublisher('Bad_Publisher'), false);

  assert.equal(
    getVsixFileName({ extensionVersion: '1.2.3' }),
    'seata-saga-designer-1.2.3.vsix'
  );
  assert.equal(
    getVsixFileName({ extensionVersion: 'invalid' }),
    'seata-saga-designer-1.0.0.vsix'
  );
});

test('compiled .vsix archive conforms to OPC specification and runs cleanly in mocked VS Code host', async () => {
  const opts = {
    designerUrl: 'https://seata-designer.example.com',
    defaultFormat: 'yaml' as const,
    extensionVersion: '1.2.0',
    publisher: 'seata-saga-tools',
    splitLayoutFile: true,
    syncDiagnostics: true,
    autoScanSubMachines: true,
  };

  // Validate package.json
  const pkg = JSON.parse(buildExtensionPackageJson(opts));
  assert.equal(pkg.name, 'seata-saga-designer');
  assert.equal(pkg.version, '1.2.0');
  assert.equal(pkg.publisher, 'seata-saga-tools');
  assert.equal(pkg.main, './dist/extension.js');
  assert.equal(pkg.browser, './dist/extension.js');
  assert.equal(pkg.icon, 'icon.png');
  assert.ok(Array.isArray(pkg.contributes.customEditors));
  assert.ok(Array.isArray(pkg.contributes.jsonValidation));
  assert.ok(Array.isArray(pkg.contributes.snippets));
  assert.equal(
    pkg.contributes.configuration.properties['seataSaga.designerUrl'].default,
    'https://seata-designer.example.com'
  );
  assert.equal(
    pkg.contributes.configuration.properties['seataSaga.splitLayoutFile'].default,
    true
  );

  // Validate JSON Schema, Snippets, and PNG Icon
  const schema = JSON.parse(buildSeataSagaJsonSchema());
  assert.equal(schema.type, 'object');
  assert.ok(schema.required.includes('States'));

  const snippets = JSON.parse(buildSeataSagaSnippets());
  assert.ok(snippets['Seata Saga ServiceTask (YAML)']);

  const iconBytes = buildExtensionIconPng();
  assert.equal(iconBytes[0], 0x89);
  assert.equal(iconBytes[1], 0x50);
  assert.equal(iconBytes[2], 0x4e);
  assert.equal(iconBytes[3], 0x47);

  // Validate OPC XML manifests
  const contentTypesXml = buildContentTypesXml();
  assert.ok(contentTypesXml.includes('Extension=".vsixmanifest"'));
  assert.ok(contentTypesXml.includes('Extension=".png"'));

  const vsixManifestXml = buildVsixManifestXml(opts);
  assert.ok(vsixManifestXml.includes('Id="seata-saga-designer"'));
  assert.ok(vsixManifestXml.includes('Version="1.2.0"'));
  assert.ok(vsixManifestXml.includes('Publisher="seata-saga-tools"'));
  assert.ok(vsixManifestXml.includes('Path="extension/package.json"'));
  assert.ok(vsixManifestXml.includes('Path="extension/icon.png"'));

  // Validate generated JS bundle is Node-free and activates cleanly
  const bundleJs = buildWebExtensionBundleJs(opts);
  assert.equal(/require\(['"](fs|path|child_process|os)['"]\)/.test(bundleJs), false);

  const script = new vm.Script(bundleJs, { filename: 'dist/extension.js' });
  const mockModule: { exports: Record<string, unknown> } = { exports: {} };
  const mockVscode = {
    window: {
      createTextEditorDecorationType: () => ({ dispose() {} }),
      registerCustomEditorProvider: () => ({ dispose() {} }),
      onDidChangeActiveColorTheme: () => ({ dispose() {} }),
      onDidChangeTextEditorSelection: () => ({ dispose() {} }),
      onDidChangeActiveTextEditor: () => ({ dispose() {} }),
      createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }),
      activeColorTheme: { kind: 1 },
      activeTextEditor: undefined,
      visibleTextEditors: [],
    },
    workspace: {
      getConfiguration: () => ({ get: (_k: string, def?: unknown) => def }),
      onDidChangeTextDocument: () => ({ dispose() {} }),
      createFileSystemWatcher: () => ({
        onDidChange() {},
        onDidCreate() {},
        onDidDelete() {},
        dispose() {},
      }),
    },
    languages: {
      createDiagnosticCollection: () => ({ set() {}, delete() {}, dispose() {} }),
      registerCodeLensProvider: () => ({ dispose() {} }),
    },
    commands: {
      registerCommand: () => ({ dispose() {} }),
    },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3 },
    ViewColumn: { Active: 1, Beside: 2 },
    StatusBarAlignment: { Left: 1, Right: 2 },
  };
  const sandbox = {
    module: mockModule,
    exports: mockModule.exports,
    require: (id: string) => {
      if (id === 'vscode') return mockVscode;
      throw new Error(`Unexpected require in extension bundle: ${id}`);
    },
    URL,
    TextEncoder,
    TextDecoder,
    setTimeout,
  };
  script.runInNewContext(sandbox);

  assert.equal(typeof mockModule.exports.activate, 'function');
  assert.equal(typeof mockModule.exports.deactivate, 'function');

  const subscriptions: unknown[] = [];
  (mockModule.exports.activate as (ctx: { subscriptions: unknown[] }) => void)({
    subscriptions,
  });
  assert.ok(
    subscriptions.length >= 8,
    'Should register diagnostics, custom editor, CodeLens, status bar, and commands'
  );

  // Verify full .vsix archive entries and round-trip extraction
  const entries = buildVsCodeExtensionVsixEntries(opts);
  const paths = new Set(entries.map((e) => e.path));
  assert.ok(paths.has('[Content_Types].xml'));
  assert.ok(paths.has('extension.vsixmanifest'));
  assert.ok(paths.has('extension/package.json'));
  assert.ok(paths.has('extension/dist/extension.js'));
  assert.ok(paths.has('extension/schemas/seata-saga.schema.json'));
  assert.ok(paths.has('extension/snippets/seata-saga.code-snippets'));
  assert.ok(paths.has('extension/icon.png'));
  assert.ok(paths.has('extension/LICENSE.txt'));
  assert.ok(paths.has('extension/README.md'));

  const vsixBytes = buildVsCodeExtensionVsix(opts);
  assert.ok(vsixBytes.byteLength > 10_000);
  // PKZIP signature
  assert.equal(vsixBytes[0], 0x50);
  assert.equal(vsixBytes[1], 0x4b);

  const extracted = await extractZipArchive(vsixBytes);
  assert.equal(extracted.length, entries.length);
  const extractedManifest = extracted.find((e) => e.path === 'extension.vsixmanifest');
  assert.ok(extractedManifest?.content.includes('Version="1.2.0"'));
});
