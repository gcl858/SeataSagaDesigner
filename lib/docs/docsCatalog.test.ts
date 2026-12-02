import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ArchitectureDiagramId,
  buildDocsMarkdownFiles,
  buildDocsZipArchive,
  getDocsChapterBySlug,
  getDocsChapters,
  resolveDocsChapterSlug,
  searchDocsChapters,
  searchDocsEntries,
} from './docsCatalog';

test('docsCatalog ships 10 complete bilingual chapters with aligned slugs, sections, diagrams, and disk screenshots', () => {
  const zh = getDocsChapters('zh-TW');
  const en = getDocsChapters('en');

  assert.equal(zh.length, 10);
  assert.equal(en.length, 10);

  const slugsZh = zh.map((c) => c.slug);
  const slugsEn = en.map((c) => c.slug);
  assert.deepEqual(slugsZh, slugsEn);

  const expectedDiagrams = new Set<ArchitectureDiagramId>([
    'saga-lifecycle',
    'yaml-ast-pipeline',
    'submachine-stack',
    'vscode-bridge',
    'layout-routing-pipeline',
    'relation-spotlight-flow',
  ]);
  const seenDiagrams = new Set<ArchitectureDiagramId>();
  const referencedImages = new Set<string>();

  for (let i = 0; i < zh.length; i += 1) {
    const chZh = zh[i];
    const chEn = en[i];
    assert.ok(chZh.title.length > 0);
    assert.ok(chEn.title.length > 0);
    assert.ok(chZh.sections.length >= 2);
    assert.deepEqual(
      chZh.sections.map((s) => s.id),
      chEn.sections.map((s) => s.id),
      `Section IDs must align between zh-TW and en for chapter ${chZh.slug}`
    );

    for (const sec of chZh.sections) {
      if (sec.diagram) {
        seenDiagrams.add(sec.diagram.id);
      }
      for (const fig of sec.figures ?? []) {
        referencedImages.add(fig.src);
        const absPath = path.join(
          process.cwd(),
          'public',
          fig.src.replace(/^\//, '')
        );
        assert.ok(
          fs.existsSync(absPath),
          `Expected screenshot asset to exist on disk: ${absPath}`
        );
        const stat = fs.statSync(absPath);
        assert.ok(stat.size > 10_000, `Screenshot too small: ${absPath}`);
      }
    }
  }

  assert.ok(
    referencedImages.size >= 12,
    'Expected at least 12 unique illustrated screenshots'
  );
  for (const diag of expectedDiagrams) {
    assert.ok(
      seenDiagrams.has(diag),
      `Expected architecture diagram "${diag}" to be referenced in docsCatalog`
    );
  }
});

test('resolveDocsChapterSlug and getDocsChapterBySlug maintain backward compatibility with legacy 9-chapter slugs', () => {
  assert.equal(
    resolveDocsChapterSlug('09-auto-layout-and-ai'),
    '06-auto-layout-and-ai'
  );
  assert.equal(
    resolveDocsChapterSlug('06-validation-and-simulation'),
    '07-validation-and-simulation'
  );
  assert.equal(
    resolveDocsChapterSlug('07-vscode-extension'),
    '08-vscode-extension'
  );
  assert.equal(
    resolveDocsChapterSlug('08-schema-and-faq'),
    '09-schema-and-deployment'
  );
  assert.equal(
    resolveDocsChapterSlug('unknown-chapter-slug'),
    '01-getting-started'
  );

  const legacyAuto = getDocsChapterBySlug('09-auto-layout-and-ai', 'zh-TW');
  assert.ok(legacyAuto);
  assert.equal(legacyAuto.slug, '06-auto-layout-and-ai');
  assert.equal(legacyAuto.index, '06');

  const ch10En = getDocsChapterBySlug('10-troubleshooting-and-faq', 'en');
  assert.ok(ch10En);
  assert.equal(ch10En.index, '10');
});

test('searchDocsChapters and searchDocsEntries accurately rank section-level hits for new and core features', () => {
  // New feature: Canvas Relation Spotlight
  const spotlightHits = searchDocsEntries('Spotlight', 'zh-TW');
  assert.ok(spotlightHits.length > 0);
  assert.equal(spotlightHits[0].chapterSlug, '02-canvas-and-states');

  // New feature: High-res PNG 2x/3x & clipboard export
  const pngHits = searchDocsEntries('PNG 3x', 'zh-TW');
  assert.ok(pngHits.some((h) => h.chapterSlug === '04-yaml-comments'));

  // New feature: AI layout preference presets & diagnostics
  const aiPresetHits = searchDocsEntries('MiniMax 偏好', 'zh-TW');
  assert.ok(aiPresetHits.some((h) => h.chapterSlug === '06-auto-layout-and-ai'));

  const anchorEn = searchDocsEntries('sourceAnchor', 'en');
  assert.ok(anchorEn.some((h) => h.chapterSlug === '06-auto-layout-and-ai'));

  // Updated VS Code offline HTTP local server
  const vscPort = searchDocsEntries('18090', 'zh-TW');
  assert.ok(vscPort.some((h) => h.chapterSlug === '08-vscode-extension'));

  const vscEn = searchDocsChapters('VSIX', 'en');
  assert.ok(vscEn.some((c) => c.slug === '08-vscode-extension'));

  // Schema & sidecar layout
  const sidecarZh = searchDocsChapters('SEATA_SAGA_LAYOUT', 'zh-TW');
  assert.ok(sidecarZh.some((c) => c.slug === '09-schema-and-deployment'));

  // SubStateMachine & LIFO simulation
  const subZh = searchDocsChapters('SubStateMachine', 'zh-TW');
  assert.ok(subZh.some((c) => c.slug === '05-sub-state-machine'));

  const lifoEn = searchDocsEntries('LIFO', 'en');
  assert.ok(lifoEn.some((h) => h.chapterSlug === '07-validation-and-simulation'));

  // Non-existent query returns empty array
  assert.equal(searchDocsChapters('zzz_no_such_topic_xyz', 'zh-TW').length, 0);
  assert.equal(searchDocsEntries('zzz_no_such_topic_xyz', 'zh-TW').length, 0);
});

test('buildDocsMarkdownFiles and buildDocsZipArchive stay 100% synced with /docs on disk', () => {
  const files = buildDocsMarkdownFiles('zh-TW');
  assert.equal(files.length, 11); // README.md + 10 chapters
  assert.equal(files[0].path, 'README.md');
  assert.ok(String(files[0].content).includes('01-getting-started.md'));
  assert.ok(String(files[0].content).includes('06-auto-layout-and-ai.md'));
  assert.ok(String(files[0].content).includes('10-troubleshooting-and-faq.md'));

  const docsDir = path.join(process.cwd(), 'docs');
  const diskFiles = fs
    .readdirSync(docsDir)
    .filter((f) => f.endsWith('.md'))
    .sort();
  const expectedFiles = files.map((f) => f.path).sort();
  assert.deepEqual(
    diskFiles,
    expectedFiles,
    'Static /docs/*.md file set must match docsCatalog with no stale legacy files'
  );

  for (const entry of files) {
    const diskPath = path.join(docsDir, entry.path);
    const diskContent = fs.readFileSync(diskPath, 'utf8');
    assert.equal(
      diskContent,
      String(entry.content),
      `Markdown file out of sync with docsCatalog: ${entry.path}`
    );
  }

  const zip = buildDocsZipArchive('zh-TW');
  assert.equal(zip[0], 0x50); // 'P'
  assert.equal(zip[1], 0x4b); // 'K'
  assert.equal(zip[2], 0x03);
  assert.equal(zip[3], 0x04);
  assert.ok(zip.byteLength > 10_000);
});
