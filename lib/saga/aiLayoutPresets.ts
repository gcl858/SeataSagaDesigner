import {
  AiLayoutStyle,
  DEFAULT_MINIMAX_MODEL,
  MINIMAX_MODEL_OPTIONS,
  VALID_AI_LAYOUT_STYLES,
} from './aiLayout';
import { Locale } from './i18n';

export const AI_LAYOUT_PRESETS_STORAGE_KEY = 'seata-saga-ai-layout-presets:v1';
export const AI_LAYOUT_PRESETS_SCHEMA = 'seata-saga-ai-layout-presets' as const;
export const AI_LAYOUT_PRESETS_VERSION = 1 as const;
export const AI_LAYOUT_PROMPT_MAX_LENGTH = 400;
export const AI_LAYOUT_PRESET_NAME_MAX_LENGTH = 48;
export const AI_LAYOUT_MAX_PRESETS = 50;

export const DEFAULT_AI_LAYOUT_STYLE: AiLayoutStyle = 'horizontal-swimlane';

const ALLOWED_MODEL_IDS: ReadonlySet<string> = new Set(
  MINIMAX_MODEL_OPTIONS.map((opt) => opt.id)
);

export interface AiLayoutPreferencePreset {
  id: string;
  name: string;
  prompt: string;
  boundStyle?: AiLayoutStyle;
  boundModel?: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
}

export interface AiLayoutLastDraft {
  prompt: string;
  style: AiLayoutStyle;
  model: string;
  updatedAt: string;
}

export interface AiLayoutPreferencesStore {
  version: typeof AI_LAYOUT_PRESETS_VERSION;
  defaultPresetId: string | null;
  presets: AiLayoutPreferencePreset[];
  lastDraft: AiLayoutLastDraft | null;
}

export interface AiLayoutStartupResolution {
  source: 'default-preset' | 'last-draft' | 'clean';
  prompt: string;
  style: AiLayoutStyle;
  model: string;
  activePresetId: string | null;
  activePresetName: string | null;
  appliedBoundStyle: boolean;
  appliedBoundModel: boolean;
}

export interface AiLayoutPresetsExportPayload {
  schema: typeof AI_LAYOUT_PRESETS_SCHEMA;
  version: typeof AI_LAYOUT_PRESETS_VERSION;
  exportedAt: string;
  defaultPresetId: string | null;
  presets: AiLayoutPreferencePreset[];
}

export type ImportPresetsResult =
  | {
      ok: true;
      nextStore: AiLayoutPreferencesStore;
      addedCount: number;
      skippedDuplicates: number;
      invalidCount: number;
      cappedCount: number;
      totalAfter: number;
    }
  | {
      ok: false;
      errorCode: 'invalid-json' | 'invalid-schema' | 'no-valid-presets';
    };

export function isValidLayoutStyle(value: unknown): value is AiLayoutStyle {
  return (
    typeof value === 'string' &&
    VALID_AI_LAYOUT_STYLES.has(value as AiLayoutStyle)
  );
}

export function isValidLayoutModel(value: unknown): value is string {
  return typeof value === 'string' && ALLOWED_MODEL_IDS.has(value);
}

export function sanitizePromptText(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n/g, '\n').trim().slice(0, AI_LAYOUT_PROMPT_MAX_LENGTH);
}

export function sanitizePresetName(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, AI_LAYOUT_PRESET_NAME_MAX_LENGTH);
}

export function generatePresetId(): string {
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `preset-${globalThis.crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `preset-${Date.now().toString(36)}-${rand}`;
}

export function suggestPresetName(prompt: string, locale: Locale): string {
  const cleaned = sanitizePromptText(prompt);
  if (!cleaned) {
    return locale === 'zh-TW' ? '我的排版偏好' : 'My Layout Preset';
  }
  const firstClause = cleaned.split(/[，。；,;、\n]/)[0]?.trim() || cleaned;
  const maxLen = locale === 'zh-TW' ? 18 : 32;
  if (firstClause.length <= maxLen) {
    return sanitizePresetName(firstClause);
  }
  return sanitizePresetName(`${firstClause.slice(0, maxLen).trim()}…`);
}

export function appendPromptSnippet(
  current: string,
  snippet: string,
  locale: Locale
): {
  nextPrompt: string;
  truncated: boolean;
  alreadyIncluded: boolean;
} {
  const cleanSnippet = sanitizePromptText(snippet);
  const trimmedCurrent = current.trim();
  if (!cleanSnippet) {
    return {
      nextPrompt: current.slice(0, AI_LAYOUT_PROMPT_MAX_LENGTH),
      truncated: false,
      alreadyIncluded: false,
    };
  }
  if (!trimmedCurrent) {
    return {
      nextPrompt: cleanSnippet,
      truncated: false,
      alreadyIncluded: false,
    };
  }
  if (trimmedCurrent.includes(cleanSnippet)) {
    return {
      nextPrompt: current.slice(0, AI_LAYOUT_PROMPT_MAX_LENGTH),
      truncated: false,
      alreadyIncluded: true,
    };
  }
  const endsWithPunctuation = /[，。；,;.!！?？]$/.test(trimmedCurrent);
  const separator = endsWithPunctuation
    ? locale === 'zh-TW'
      ? ''
      : ' '
    : locale === 'zh-TW'
      ? '；'
      : '; ';
  const combined = `${trimmedCurrent}${separator}${cleanSnippet}`;
  if (combined.length > AI_LAYOUT_PROMPT_MAX_LENGTH) {
    return {
      nextPrompt: combined.slice(0, AI_LAYOUT_PROMPT_MAX_LENGTH),
      truncated: true,
      alreadyIncluded: false,
    };
  }
  return {
    nextPrompt: combined,
    truncated: false,
    alreadyIncluded: false,
  };
}

export function createEmptyPreferencesStore(): AiLayoutPreferencesStore {
  return {
    version: AI_LAYOUT_PRESETS_VERSION,
    defaultPresetId: null,
    presets: [],
    lastDraft: null,
  };
}

function normalizeIsoTimestamp(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return fallback;
}

function normalizePresetRecord(
  raw: unknown,
  fallbackNow: string
): AiLayoutPreferencePreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const prompt = typeof obj.prompt === 'string' ? sanitizePromptText(obj.prompt) : '';
  if (!prompt) return null;

  const rawName = typeof obj.name === 'string' ? sanitizePresetName(obj.name) : '';
  const name = rawName || suggestPresetName(prompt, 'zh-TW');
  const rawId =
    typeof obj.id === 'string' && obj.id.trim().length > 0
      ? obj.id.trim().slice(0, 80)
      : generatePresetId();

  const preset: AiLayoutPreferencePreset = {
    id: rawId,
    name,
    prompt,
    createdAt: normalizeIsoTimestamp(obj.createdAt, fallbackNow),
    updatedAt: normalizeIsoTimestamp(obj.updatedAt, fallbackNow),
  };

  if (isValidLayoutStyle(obj.boundStyle)) {
    preset.boundStyle = obj.boundStyle;
  }
  if (isValidLayoutModel(obj.boundModel)) {
    preset.boundModel = obj.boundModel;
  }
  if (typeof obj.lastUsedAt === 'string' && !Number.isNaN(Date.parse(obj.lastUsedAt))) {
    preset.lastUsedAt = new Date(Date.parse(obj.lastUsedAt)).toISOString();
  }

  return preset;
}

function normalizeLastDraft(
  raw: unknown,
  fallbackNow: string
): AiLayoutLastDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const prompt = typeof obj.prompt === 'string' ? sanitizePromptText(obj.prompt) : '';
  const style: AiLayoutStyle = isValidLayoutStyle(obj.style)
    ? obj.style
    : DEFAULT_AI_LAYOUT_STYLE;
  const model = isValidLayoutModel(obj.model) ? obj.model : DEFAULT_MINIMAX_MODEL;
  return {
    prompt,
    style,
    model,
    updatedAt: normalizeIsoTimestamp(obj.updatedAt, fallbackNow),
  };
}

export function normalizePreferencesStore(
  raw: unknown,
  nowIso: string = new Date().toISOString()
): AiLayoutPreferencesStore {
  if (!raw || typeof raw !== 'object') {
    return createEmptyPreferencesStore();
  }
  const obj = raw as Record<string, unknown>;
  const rawPresets = Array.isArray(obj.presets) ? obj.presets : [];
  const seenIds = new Set<string>();
  const presets: AiLayoutPreferencePreset[] = [];

  for (const item of rawPresets) {
    if (presets.length >= AI_LAYOUT_MAX_PRESETS) break;
    const normalized = normalizePresetRecord(item, nowIso);
    if (!normalized) continue;
    if (seenIds.has(normalized.id)) continue;
    seenIds.add(normalized.id);
    presets.push(normalized);
  }

  const rawDefaultId =
    typeof obj.defaultPresetId === 'string' ? obj.defaultPresetId : null;
  const defaultPresetId =
    rawDefaultId && seenIds.has(rawDefaultId) ? rawDefaultId : null;

  const lastDraft = normalizeLastDraft(obj.lastDraft, nowIso);

  return {
    version: AI_LAYOUT_PRESETS_VERSION,
    defaultPresetId,
    presets,
    lastDraft,
  };
}

export function resolveStartupPreferences(
  store: AiLayoutPreferencesStore,
  fallbackStyle: AiLayoutStyle = DEFAULT_AI_LAYOUT_STYLE,
  fallbackModel: string = DEFAULT_MINIMAX_MODEL
): AiLayoutStartupResolution {
  const defaultPreset = store.defaultPresetId
    ? store.presets.find((p) => p.id === store.defaultPresetId) || null
    : null;

  if (defaultPreset) {
    const baseStyle = store.lastDraft?.style ?? fallbackStyle;
    const baseModel = store.lastDraft?.model ?? fallbackModel;
    return {
      source: 'default-preset',
      prompt: defaultPreset.prompt,
      style: defaultPreset.boundStyle ?? baseStyle,
      model: defaultPreset.boundModel ?? baseModel,
      activePresetId: defaultPreset.id,
      activePresetName: defaultPreset.name,
      appliedBoundStyle: Boolean(defaultPreset.boundStyle),
      appliedBoundModel: Boolean(defaultPreset.boundModel),
    };
  }

  if (store.lastDraft) {
    const hasMeaningfulDraft =
      store.lastDraft.prompt.length > 0 ||
      store.lastDraft.style !== fallbackStyle ||
      store.lastDraft.model !== fallbackModel;
    if (hasMeaningfulDraft) {
      return {
        source: 'last-draft',
        prompt: store.lastDraft.prompt,
        style: store.lastDraft.style,
        model: store.lastDraft.model,
        activePresetId: null,
        activePresetName: null,
        appliedBoundStyle: false,
        appliedBoundModel: false,
      };
    }
  }

  return {
    source: 'clean',
    prompt: '',
    style: fallbackStyle,
    model: fallbackModel,
    activePresetId: null,
    activePresetName: null,
    appliedBoundStyle: false,
    appliedBoundModel: false,
  };
}

export function sortPresetsForDisplay(
  presets: AiLayoutPreferencePreset[],
  defaultPresetId: string | null
): AiLayoutPreferencePreset[] {
  return [...presets].sort((a, b) => {
    const aIsDefault = a.id === defaultPresetId ? 1 : 0;
    const bIsDefault = b.id === defaultPresetId ? 1 : 0;
    if (aIsDefault !== bIsDefault) return bIsDefault - aIsDefault;
    const aTime = Date.parse(a.lastUsedAt || a.updatedAt || a.createdAt) || 0;
    const bTime = Date.parse(b.lastUsedAt || b.updatedAt || b.createdAt) || 0;
    if (aTime !== bTime) return bTime - aTime;
    return a.name.localeCompare(b.name);
  });
}

export function isPresetDirty(
  preset: AiLayoutPreferencePreset | null,
  current: { prompt: string; style: AiLayoutStyle; model: string }
): boolean {
  if (!preset) return false;
  if (sanitizePromptText(current.prompt) !== preset.prompt) return true;
  if (preset.boundStyle && current.style !== preset.boundStyle) return true;
  if (preset.boundModel && current.model !== preset.boundModel) return true;
  return false;
}

export function createPresetInStore(
  store: AiLayoutPreferencesStore,
  input: {
    name: string;
    prompt: string;
    boundStyle?: AiLayoutStyle;
    boundModel?: string;
    setAsDefault?: boolean;
  },
  nowIso: string = new Date().toISOString()
): {
  store: AiLayoutPreferencesStore;
  preset: AiLayoutPreferencePreset | null;
  limitReached?: boolean;
} {
  if (store.presets.length >= AI_LAYOUT_MAX_PRESETS) {
    return { store, preset: null, limitReached: true };
  }
  const prompt = sanitizePromptText(input.prompt);
  if (!prompt) {
    return { store, preset: null };
  }
  const name = sanitizePresetName(input.name) || suggestPresetName(prompt, 'zh-TW');
  const preset: AiLayoutPreferencePreset = {
    id: generatePresetId(),
    name,
    prompt,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastUsedAt: nowIso,
  };
  if (input.boundStyle && isValidLayoutStyle(input.boundStyle)) {
    preset.boundStyle = input.boundStyle;
  }
  if (input.boundModel && isValidLayoutModel(input.boundModel)) {
    preset.boundModel = input.boundModel;
  }

  return {
    preset,
    store: {
      ...store,
      defaultPresetId: input.setAsDefault ? preset.id : store.defaultPresetId,
      presets: [preset, ...store.presets],
    },
  };
}

export function updatePresetInStore(
  store: AiLayoutPreferencesStore,
  id: string,
  patch: {
    name?: string;
    prompt?: string;
    boundStyle?: AiLayoutStyle | null;
    boundModel?: string | null;
    setAsDefault?: boolean;
  },
  nowIso: string = new Date().toISOString()
): {
  store: AiLayoutPreferencesStore;
  preset: AiLayoutPreferencePreset | null;
} {
  const existing = store.presets.find((p) => p.id === id);
  if (!existing) {
    return { store, preset: null };
  }

  const nextPrompt =
    patch.prompt !== undefined ? sanitizePromptText(patch.prompt) : existing.prompt;
  if (!nextPrompt) {
    return { store, preset: null };
  }

  const nextName =
    patch.name !== undefined
      ? sanitizePresetName(patch.name) || existing.name
      : existing.name;

  const updated: AiLayoutPreferencePreset = {
    ...existing,
    name: nextName,
    prompt: nextPrompt,
    updatedAt: nowIso,
  };

  if (patch.boundStyle === null) {
    delete updated.boundStyle;
  } else if (patch.boundStyle !== undefined && isValidLayoutStyle(patch.boundStyle)) {
    updated.boundStyle = patch.boundStyle;
  }

  if (patch.boundModel === null) {
    delete updated.boundModel;
  } else if (patch.boundModel !== undefined && isValidLayoutModel(patch.boundModel)) {
    updated.boundModel = patch.boundModel;
  }

  let nextDefaultId = store.defaultPresetId;
  if (patch.setAsDefault === true) {
    nextDefaultId = id;
  } else if (patch.setAsDefault === false && store.defaultPresetId === id) {
    nextDefaultId = null;
  }

  return {
    preset: updated,
    store: {
      ...store,
      defaultPresetId: nextDefaultId,
      presets: store.presets.map((p) => (p.id === id ? updated : p)),
    },
  };
}

export function markPresetUsedInStore(
  store: AiLayoutPreferencesStore,
  id: string,
  nowIso: string = new Date().toISOString()
): AiLayoutPreferencesStore {
  if (!store.presets.some((p) => p.id === id)) return store;
  return {
    ...store,
    presets: store.presets.map((p) =>
      p.id === id ? { ...p, lastUsedAt: nowIso } : p
    ),
  };
}

export function toggleDefaultPresetInStore(
  store: AiLayoutPreferencesStore,
  id: string
): AiLayoutPreferencesStore {
  if (!store.presets.some((p) => p.id === id)) return store;
  return {
    ...store,
    defaultPresetId: store.defaultPresetId === id ? null : id,
  };
}

export function deletePresetFromStore(
  store: AiLayoutPreferencesStore,
  id: string
): {
  store: AiLayoutPreferencesStore;
  deleted: AiLayoutPreferencePreset | null;
  deletedIndex: number;
  wasDefault: boolean;
} {
  const idx = store.presets.findIndex((p) => p.id === id);
  if (idx === -1) {
    return { store, deleted: null, deletedIndex: -1, wasDefault: false };
  }
  const deleted = store.presets[idx];
  const wasDefault = store.defaultPresetId === id;
  return {
    deleted,
    deletedIndex: idx,
    wasDefault,
    store: {
      ...store,
      defaultPresetId: wasDefault ? null : store.defaultPresetId,
      presets: store.presets.filter((p) => p.id !== id),
    },
  };
}

export function restoreDeletedPresetInStore(
  store: AiLayoutPreferencesStore,
  deleted: AiLayoutPreferencePreset,
  index: number,
  wasDefault: boolean
): AiLayoutPreferencesStore {
  if (store.presets.some((p) => p.id === deleted.id)) {
    return store;
  }
  const nextPresets = [...store.presets];
  const clampedIndex = Math.max(0, Math.min(index, nextPresets.length));
  nextPresets.splice(clampedIndex, 0, deleted);
  return {
    ...store,
    defaultPresetId: wasDefault ? deleted.id : store.defaultPresetId,
    presets: nextPresets.slice(0, AI_LAYOUT_MAX_PRESETS),
  };
}

export function updateLastDraftInStore(
  store: AiLayoutPreferencesStore,
  draft: { prompt: string; style: AiLayoutStyle; model: string },
  nowIso: string = new Date().toISOString()
): AiLayoutPreferencesStore {
  const prompt = sanitizePromptText(draft.prompt);
  const style = isValidLayoutStyle(draft.style)
    ? draft.style
    : DEFAULT_AI_LAYOUT_STYLE;
  const model = isValidLayoutModel(draft.model)
    ? draft.model
    : DEFAULT_MINIMAX_MODEL;
  return {
    ...store,
    lastDraft: {
      prompt,
      style,
      model,
      updatedAt: nowIso,
    },
  };
}

function getPresetContentSignature(preset: AiLayoutPreferencePreset): string {
  return [
    preset.name.toLowerCase(),
    preset.prompt,
    preset.boundStyle ?? '',
    preset.boundModel ?? '',
  ].join('\u0000');
}

export function serializePresetsForExport(
  store: AiLayoutPreferencesStore,
  nowIso: string = new Date().toISOString()
): string {
  const payload: AiLayoutPresetsExportPayload = {
    schema: AI_LAYOUT_PRESETS_SCHEMA,
    version: AI_LAYOUT_PRESETS_VERSION,
    exportedAt: nowIso,
    defaultPresetId: store.defaultPresetId,
    presets: store.presets,
  };
  return JSON.stringify(payload, null, 2);
}

export function importPresetsFromJson(
  store: AiLayoutPreferencesStore,
  rawJson: string,
  nowIso: string = new Date().toISOString()
): ImportPresetsResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, errorCode: 'invalid-json' };
  }

  let rawList: unknown[] | null = null;
  let importedDefaultId: string | null = null;

  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (
      obj.schema !== undefined &&
      obj.schema !== AI_LAYOUT_PRESETS_SCHEMA
    ) {
      return { ok: false, errorCode: 'invalid-schema' };
    }
    if (Array.isArray(obj.presets)) {
      rawList = obj.presets;
      importedDefaultId =
        typeof obj.defaultPresetId === 'string' ? obj.defaultPresetId : null;
    }
  }

  if (!rawList) {
    return { ok: false, errorCode: 'invalid-schema' };
  }

  const existingIds = new Set(store.presets.map((p) => p.id));
  const existingSignatures = new Set(
    store.presets.map((p) => getPresetContentSignature(p))
  );

  const additions: AiLayoutPreferencePreset[] = [];
  let invalidCount = 0;
  let skippedDuplicates = 0;
  let cappedCount = 0;
  let validFound = 0;
  let mappedDefaultId: string | null = null;

  for (const item of rawList) {
    const normalized = normalizePresetRecord(item, nowIso);
    if (!normalized) {
      invalidCount += 1;
      continue;
    }
    validFound += 1;

    const sig = getPresetContentSignature(normalized);
    if (existingSignatures.has(sig)) {
      skippedDuplicates += 1;
      continue;
    }

    if (store.presets.length + additions.length >= AI_LAYOUT_MAX_PRESETS) {
      cappedCount += 1;
      continue;
    }

    const originalId = normalized.id;
    let finalPreset = normalized;
    if (existingIds.has(finalPreset.id)) {
      finalPreset = { ...finalPreset, id: generatePresetId() };
    }
    existingIds.add(finalPreset.id);
    existingSignatures.add(sig);
    additions.push(finalPreset);

    if (importedDefaultId && originalId === importedDefaultId && !store.defaultPresetId) {
      mappedDefaultId = finalPreset.id;
    }
  }

  if (validFound === 0) {
    return { ok: false, errorCode: 'no-valid-presets' };
  }

  const nextPresets = [...additions, ...store.presets];
  const nextStore: AiLayoutPreferencesStore = {
    ...store,
    defaultPresetId: store.defaultPresetId ?? mappedDefaultId,
    presets: nextPresets,
  };

  return {
    ok: true,
    nextStore,
    addedCount: additions.length,
    skippedDuplicates,
    invalidCount,
    cappedCount,
    totalAfter: nextPresets.length,
  };
}

export function loadAiLayoutPreferencesFromStorage(): {
  store: AiLayoutPreferencesStore;
  storageAvailable: boolean;
} {
  if (typeof window === 'undefined') {
    return { store: createEmptyPreferencesStore(), storageAvailable: false };
  }
  try {
    const raw = window.localStorage.getItem(AI_LAYOUT_PRESETS_STORAGE_KEY);
    if (!raw) {
      return { store: createEmptyPreferencesStore(), storageAvailable: true };
    }
    const parsed: unknown = JSON.parse(raw);
    return {
      store: normalizePreferencesStore(parsed),
      storageAvailable: true,
    };
  } catch {
    return { store: createEmptyPreferencesStore(), storageAvailable: false };
  }
}

export function saveAiLayoutPreferencesToStorage(
  store: AiLayoutPreferencesStore
): { ok: boolean; error?: string } {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'SSR environment' };
  }
  try {
    window.localStorage.setItem(
      AI_LAYOUT_PRESETS_STORAGE_KEY,
      JSON.stringify(store)
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Storage write failed',
    };
  }
}
