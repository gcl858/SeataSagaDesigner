import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_LAYOUT_MAX_PRESETS,
  AI_LAYOUT_PROMPT_MAX_LENGTH,
  appendPromptSnippet,
  createEmptyPreferencesStore,
  createPresetInStore,
  deletePresetFromStore,
  importPresetsFromJson,
  isPresetDirty,
  markPresetUsedInStore,
  normalizePreferencesStore,
  resolveStartupPreferences,
  restoreDeletedPresetInStore,
  serializePresetsForExport,
  sortPresetsForDisplay,
  suggestPresetName,
  toggleDefaultPresetInStore,
  updateLastDraftInStore,
  updatePresetInStore,
} from './aiLayoutPresets';

test('createPresetInStore creates prompt-only and bound presets with default toggle', () => {
  const empty = createEmptyPreferencesStore();

  const res1 = createPresetInStore(
    empty,
    {
      name: '  補償對齊規範  ',
      prompt: '  所有補償節點正對齊原任務正下方  ',
    },
    '2026-12-01T10:00:00.000Z'
  );
  assert.ok(res1.preset);
  assert.equal(res1.preset.name, '補償對齊規範');
  assert.equal(res1.preset.prompt, '所有補償節點正對齊原任務正下方');
  assert.equal(res1.preset.boundStyle, undefined);
  assert.equal(res1.preset.boundModel, undefined);
  assert.equal(res1.store.defaultPresetId, null);

  const res2 = createPresetInStore(
    res1.store,
    {
      name: '簡報截圖版',
      prompt: '保持 16:9 寬高比且留白均衡',
      boundStyle: 'compact-executive',
      boundModel: 'MiniMax-M3',
      setAsDefault: true,
    },
    '2026-12-01T10:05:00.000Z'
  );
  assert.ok(res2.preset);
  assert.equal(res2.preset.boundStyle, 'compact-executive');
  assert.equal(res2.preset.boundModel, 'MiniMax-M3');
  assert.equal(res2.store.defaultPresetId, res2.preset.id);
  assert.equal(res2.store.presets.length, 2);
});

test('resolveStartupPreferences prioritizes default preset over last draft and falls back cleanly', () => {
  let store = createEmptyPreferencesStore();
  assert.equal(resolveStartupPreferences(store).source, 'clean');

  // With lastDraft only
  store = updateLastDraftInStore(
    store,
    {
      prompt: '上次輸入的草稿內容',
      style: 'vertical-flowchart',
      model: 'MiniMax-M2.5',
    },
    '2026-12-01T11:00:00.000Z'
  );
  const draftResolved = resolveStartupPreferences(store);
  assert.equal(draftResolved.source, 'last-draft');
  assert.equal(draftResolved.prompt, '上次輸入的草稿內容');
  assert.equal(draftResolved.style, 'vertical-flowchart');
  assert.equal(draftResolved.model, 'MiniMax-M2.5');
  assert.equal(draftResolved.activePresetId, null);

  // Add default preset without bound model (should inherit lastDraft model)
  const created = createPresetInStore(
    store,
    {
      name: '預設稽核版',
      prompt: '強化正向與補償配對',
      boundStyle: 'compensation-aligned',
      setAsDefault: true,
    },
    '2026-12-01T11:05:00.000Z'
  );
  assert.ok(created.preset);
  const defaultResolved = resolveStartupPreferences(created.store);
  assert.equal(defaultResolved.source, 'default-preset');
  assert.equal(defaultResolved.prompt, '強化正向與補償配對');
  assert.equal(defaultResolved.style, 'compensation-aligned');
  assert.equal(defaultResolved.model, 'MiniMax-M2.5');
  assert.equal(defaultResolved.activePresetId, created.preset.id);
  assert.equal(defaultResolved.appliedBoundStyle, true);
  assert.equal(defaultResolved.appliedBoundModel, false);
});

test('isPresetDirty accurately detects prompt edits and bound strategy/model drift', () => {
  const created = createPresetInStore(
    createEmptyPreferencesStore(),
    {
      name: '固定策略',
      prompt: '主幹拉直',
      boundStyle: 'horizontal-swimlane',
    },
    '2026-12-01T12:00:00.000Z'
  );
  const preset = created.preset!;

  // Same prompt, same bound style, different model (model is NOT bound -> clean)
  assert.equal(
    isPresetDirty(preset, {
      prompt: '主幹拉直',
      style: 'horizontal-swimlane',
      model: 'MiniMax-M3',
    }),
    false
  );

  // Prompt modified -> dirty
  assert.equal(
    isPresetDirty(preset, {
      prompt: '主幹拉直並加大間距',
      style: 'horizontal-swimlane',
      model: 'MiniMax-M3.1-Flash',
    }),
    true
  );

  // Bound style modified -> dirty
  assert.equal(
    isPresetDirty(preset, {
      prompt: '主幹拉直',
      style: 'vertical-flowchart',
      model: 'MiniMax-M3.1-Flash',
    }),
    true
  );
});

test('updatePresetInStore, toggleDefault, delete and undo restore preserve ordering and default flag', () => {
  let store = createEmptyPreferencesStore();
  const a = createPresetInStore(
    store,
    { name: 'A', prompt: '規則 A', setAsDefault: true },
    '2026-12-01T09:00:00.000Z'
  );
  store = a.store;
  const b = createPresetInStore(
    store,
    { name: 'B', prompt: '規則 B', boundStyle: 'vertical-flowchart' },
    '2026-12-01T09:01:00.000Z'
  );
  store = b.store;

  // Update B: unbind style and set as default
  const updated = updatePresetInStore(
    store,
    b.preset!.id,
    {
      name: 'B 強化版',
      prompt: '規則 B 更新',
      boundStyle: null,
      boundModel: 'MiniMax-M3',
      setAsDefault: true,
    },
    '2026-12-01T09:02:00.000Z'
  );
  assert.ok(updated.preset);
  assert.equal(updated.preset.boundStyle, undefined);
  assert.equal(updated.preset.boundModel, 'MiniMax-M3');
  assert.equal(updated.store.defaultPresetId, b.preset!.id);

  // Delete B (which was default)
  const del = deletePresetFromStore(updated.store, b.preset!.id);
  assert.ok(del.deleted);
  assert.equal(del.wasDefault, true);
  assert.equal(del.store.defaultPresetId, null);
  assert.equal(del.store.presets.length, 1);

  // Restore B
  const restored = restoreDeletedPresetInStore(
    del.store,
    del.deleted,
    del.deletedIndex,
    del.wasDefault
  );
  assert.equal(restored.presets.length, 2);
  assert.equal(restored.defaultPresetId, b.preset!.id);

  // Toggle default off
  const toggledOff = toggleDefaultPresetInStore(restored, b.preset!.id);
  assert.equal(toggledOff.defaultPresetId, null);
});

test('sortPresetsForDisplay puts default preset first then most recently used', () => {
  let store = createEmptyPreferencesStore();
  const p1 = createPresetInStore(
    store,
    { name: 'Oldest', prompt: 'P1' },
    '2026-12-01T08:00:00.000Z'
  );
  store = p1.store;
  const p2 = createPresetInStore(
    store,
    { name: 'Middle', prompt: 'P2' },
    '2026-12-01T09:00:00.000Z'
  );
  store = p2.store;
  const p3 = createPresetInStore(
    store,
    { name: 'DefaultOne', prompt: 'P3', setAsDefault: true },
    '2026-12-01T07:00:00.000Z'
  );
  store = p3.store;

  store = markPresetUsedInStore(store, p1.preset!.id, '2026-12-01T12:00:00.000Z');
  const sorted = sortPresetsForDisplay(store.presets, store.defaultPresetId);
  assert.deepEqual(
    sorted.map((p) => p.name),
    ['DefaultOne', 'Oldest', 'Middle']
  );
});

test('export and import JSON deduplicates cleanly, preserves existing items, and rejects malformed payloads', () => {
  let store = createEmptyPreferencesStore();
  const p1 = createPresetInStore(
    store,
    {
      name: '主幹拉直',
      prompt: '主成功路徑水平拉直',
      boundStyle: 'horizontal-swimlane',
      setAsDefault: true,
    },
    '2026-12-01T10:00:00.000Z'
  );
  store = p1.store;

  const exportedJson = serializePresetsForExport(store, '2026-12-01T10:05:00.000Z');

  // Re-importing into same store skips duplicate
  const sameImport = importPresetsFromJson(store, exportedJson);
  assert.equal(sameImport.ok, true);
  if (sameImport.ok) {
    assert.equal(sameImport.addedCount, 0);
    assert.equal(sameImport.skippedDuplicates, 1);
    assert.equal(sameImport.totalAfter, 1);
  }

  // Importing into fresh store imports item and adopts defaultPresetId
  const freshImport = importPresetsFromJson(createEmptyPreferencesStore(), exportedJson);
  assert.equal(freshImport.ok, true);
  if (freshImport.ok) {
    assert.equal(freshImport.addedCount, 1);
    assert.equal(freshImport.nextStore.presets.length, 1);
    assert.equal(
      freshImport.nextStore.defaultPresetId,
      freshImport.nextStore.presets[0].id
    );
  }

  // Malformed JSON and invalid schema
  const badJson = importPresetsFromJson(store, '{not valid json');
  assert.equal(badJson.ok, false);
  if (!badJson.ok) assert.equal(badJson.errorCode, 'invalid-json');

  const wrongSchema = importPresetsFromJson(
    store,
    JSON.stringify({ schema: 'other-app', presets: [] })
  );
  assert.equal(wrongSchema.ok, false);
  if (!wrongSchema.ok) assert.equal(wrongSchema.errorCode, 'invalid-schema');
});

test('normalizePreferencesStore sanitizes invalid fields, oversized prompts, and max preset cap', () => {
  const longPrompt = '字'.repeat(AI_LAYOUT_PROMPT_MAX_LENGTH + 80);
  const rawList = Array.from({ length: AI_LAYOUT_MAX_PRESETS + 5 }, (_, idx) => ({
    id: `p-${idx}`,
    name: `Preset ${idx}`,
    prompt: idx === 0 ? longPrompt : `Prompt ${idx}`,
    boundStyle: idx === 0 ? 'not-a-valid-style' : 'compact-executive',
    boundModel: idx === 0 ? 'Unknown-Model-99' : 'MiniMax-M3',
  }));

  const normalized = normalizePreferencesStore({
    version: 1,
    defaultPresetId: 'non-existent-id',
    presets: rawList,
    lastDraft: {
      prompt: longPrompt,
      style: 'invalid-style',
      model: 'invalid-model',
    },
  });

  assert.equal(normalized.presets.length, AI_LAYOUT_MAX_PRESETS);
  assert.equal(normalized.presets[0].prompt.length, AI_LAYOUT_PROMPT_MAX_LENGTH);
  assert.equal(normalized.presets[0].boundStyle, undefined);
  assert.equal(normalized.presets[0].boundModel, undefined);
  assert.equal(normalized.presets[1].boundStyle, 'compact-executive');
  assert.equal(normalized.presets[1].boundModel, 'MiniMax-M3');
  assert.equal(normalized.defaultPresetId, null);
  assert.equal(normalized.lastDraft?.prompt.length, AI_LAYOUT_PROMPT_MAX_LENGTH);
  assert.equal(normalized.lastDraft?.style, 'horizontal-swimlane');
});

test('appendPromptSnippet and suggestPresetName handle punctuation, duplicates, and truncation', () => {
  assert.equal(
    suggestPresetName('主成功路徑水平拉直，例外與失敗集中在下方泳道', 'zh-TW'),
    '主成功路徑水平拉直'
  );
  assert.equal(
    suggestPresetName('Align happy path horizontally, group catch nodes below', 'en'),
    'Align happy path horizontally'
  );

  const appended = appendPromptSnippet(
    '主成功路徑水平拉直',
    '補償節點對齊正下方',
    'zh-TW'
  );
  assert.equal(appended.nextPrompt, '主成功路徑水平拉直；補償節點對齊正下方');
  assert.equal(appended.truncated, false);
  assert.equal(appended.alreadyIncluded, false);

  const dup = appendPromptSnippet(
    appended.nextPrompt,
    '補償節點對齊正下方',
    'zh-TW'
  );
  assert.equal(dup.alreadyIncluded, true);
  assert.equal(dup.nextPrompt, appended.nextPrompt);
});
