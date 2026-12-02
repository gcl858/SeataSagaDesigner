import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedDesignerUrl,
  isValidHostMessage,
} from './hostBridge';
import { buildZipArchive, computeCrc32, extractZipArchive } from './zipBuilder';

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

test('zipBuilder produces valid PKZIP archive with IEEE CRC-32 checksums and round-trips cleanly', async () => {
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

  const extracted = await extractZipArchive(zip);
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].path, 'hello/world.txt');
  assert.equal(extracted[0].content, 'Seata Saga');
  assert.equal(extracted[1].path, 'hello/data.json');
  assert.equal(extracted[1].content, '{"ok":true}');
});
