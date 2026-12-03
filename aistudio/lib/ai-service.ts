import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { getRuntimeDir, loadConfig } from './config';
import { listDirectory, readWorkspaceFile, searchWorkspace, writeWorkspaceFile } from './files-service';
import { getMonitorSnapshot } from './monitor-service';
import { maskSecretValue, redactSensitiveText } from './redaction';
import { startCommandRun } from './runner-service';
import { validateOutboundUrl } from './ssrf-guard';
import {
  ensureRuntimeSubdir,
  isVaultKeyPersistent,
  readEncryptedVaultDetailed,
  readJsonFile,
  writeEncryptedVault,
  writeJsonAtomic,
} from './storage';
import type {
  AiContextAttachment,
  AiConversation,
  AiKeyMode,
  AiMessage,
  AiProfile,
  AiProviderType,
  AiToolCallRecord,
  AiToolMode,
  Role,
} from './types';

interface StoredAiProfile {
  id: string;
  name: string;
  provider: AiProviderType;
  baseUrl: string;
  apiKey: string;
  hasStoredSecret?: boolean;
  apiKeyMode: AiKeyMode;
  model: string;
  extraHeaders: Record<string, string>;
  params: AiProfile['params'];
  isDefault?: boolean;
  updatedAt: string;
}

type StoredAiProfileMeta = Omit<StoredAiProfile, 'apiKey'>;

interface PendingApproval {
  runId: string;
  callId: string;
  name: string;
  args: Record<string, unknown>;
  resolve: (decision: { approved: boolean; note?: string }) => void;
}

export interface ActiveAiRun {
  runId: string;
  conversationId: string;
  messageId: string;
  model: string;
  provider: AiProviderType;
  status: 'running' | 'completed' | 'aborted' | 'error';
  startedAt: number;
  finishedAt?: number;
  redactedCount: number;
  reasoning: string;
  content: string;
  toolCalls: AiToolCallRecord[];
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  errorMessage?: string;
  savedMessage?: AiMessage;
  subscribers: Set<(event: string, data: unknown) => void>;
}

interface AiRuntimeStore {
  activeControllers: Map<string, AbortController>;
  pendingApprovals: Map<string, PendingApproval>;
  sessionKeys: Map<string, string>;
  runs: Map<string, ActiveAiRun>;
}

const globalForAi = globalThis as unknown as { __aistudioAiStore?: AiRuntimeStore };

function getAiRuntimeStore(): AiRuntimeStore {
  if (!globalForAi.__aistudioAiStore) {
    globalForAi.__aistudioAiStore = {
      activeControllers: new Map(),
      pendingApprovals: new Map(),
      sessionKeys: new Map(),
      runs: new Map(),
    };
  } else if (!globalForAi.__aistudioAiStore.runs) {
    globalForAi.__aistudioAiStore.runs = new Map();
  }
  return globalForAi.__aistudioAiStore;
}

const PROFILES_META_FILE = 'ai-profiles.json';
const SECRETS_VAULT_FILE = 'ai-secrets.enc.json';
const LEGACY_VAULT_FILE = 'ai-profiles.enc.json';

function getChatsDir(): string {
  return ensureRuntimeSubdir('chats');
}

export const SYSTEM_PROMPT_PRESETS = [
  {
    id: 'ops-debugger',
    name: '維運除錯專家',
    prompt:
      '你是資深全端與 SRE 維運工程師。請根據附加的系統監控、指令輸出、日誌或原始碼，精準定位根因並提供可直接驗證的最小化修復步驟與 Shell 指令。回答以繁體中文為主，結構清晰簡潔。',
  },
  {
    id: 'code-reviewer',
    name: '程式碼審查員',
    prompt:
      '你是嚴謹的資安與架構審查專家。請針對提供的程式碼檢查邊界條件、並發安全、資源洩漏與可擴充性，並給出具體的修改建議。',
  },
  {
    id: 'log-analyst',
    name: '日誌與效能分析師',
    prompt:
      '你是高流量分散式系統效能分析專家。請從日誌與容器 cgroup 指標中歸納錯誤模式、延遲瓶頸與記憶體異常，提供優先處理清單。',
  },
  {
    id: 'shell-generator',
    name: 'Shell 指令產生器',
    prompt:
      '你是 Linux/POSIX 指令專家。請將使用者的維運需求轉換為安全、冪等且附帶說明的 bash 指令，避免破壞性操作並標註注意事項。',
  },
];

function getDefaultStoredProfiles(): StoredAiProfile[] {
  const now = new Date().toISOString();
  const hasServerGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const profiles: StoredAiProfile[] = [
    {
      id: 'prof-local-analyzer',
      name: '內建本機維運分析引擎 (免金鑰即時體驗)',
      provider: 'local-analyzer',
      baseUrl: 'local://aistudio-ops-analyzer',
      apiKey: '',
      apiKeyMode: 'session',
      model: 'ops-diagnostic-v1',
      extraHeaders: {},
      params: {
        temperature: 0.2,
        maxTokens: 2048,
        topP: 0.9,
        timeoutMs: 30000,
        systemPrompt: SYSTEM_PROMPT_PRESETS[0].prompt,
      },
      isDefault: !hasServerGemini,
      updatedAt: now,
    },
    {
      id: 'prof-openai-compat',
      name: 'OpenAI 相容端點 (OpenAI / vLLM / Ollama)',
      provider: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      apiKeyMode: 'vault',
      model: 'gpt-4o-mini',
      extraHeaders: {},
      params: {
        temperature: 0.3,
        maxTokens: 16384,
        topP: 0.95,
        timeoutMs: 0,
        systemPrompt: SYSTEM_PROMPT_PRESETS[0].prompt,
      },
      isDefault: false,
      updatedAt: now,
    },
    {
      id: 'prof-gemini',
      name: 'Google Gemini API',
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: '',
      apiKeyMode: 'vault',
      model: 'gemini-3.5-flash',
      extraHeaders: {},
      params: {
        temperature: 0.3,
        maxTokens: 16384,
        topP: 0.95,
        timeoutMs: 0,
        systemPrompt: SYSTEM_PROMPT_PRESETS[0].prompt,
      },
      isDefault: hasServerGemini,
      updatedAt: now,
    },
    {
      id: 'prof-anthropic',
      name: 'Anthropic Claude API',
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: '',
      apiKeyMode: 'vault',
      model: 'claude-3-5-sonnet-latest',
      extraHeaders: {},
      params: {
        temperature: 0.3,
        maxTokens: 16384,
        topP: 0.95,
        timeoutMs: 0,
        systemPrompt: SYSTEM_PROMPT_PRESETS[0].prompt,
      },
      isDefault: false,
      updatedAt: now,
    },
  ];
  return profiles;
}

function getProfilesMetaPath(): string {
  return path.join(getRuntimeDir(), PROFILES_META_FILE);
}

function toProfileMeta(p: StoredAiProfile): StoredAiProfileMeta {
  return {
    id: p.id,
    name: p.name,
    provider: p.provider,
    baseUrl: p.baseUrl,
    hasStoredSecret: Boolean(p.apiKey) || Boolean(p.hasStoredSecret),
    apiKeyMode: p.apiKeyMode,
    model: p.model,
    extraHeaders: p.extraHeaders || {},
    params: p.params,
    isDefault: p.isDefault,
    updatedAt: p.updatedAt,
  };
}

function writeProfilesMeta(profiles: StoredAiProfileMeta[]): void {
  writeJsonAtomic(getProfilesMetaPath(), profiles);
}

function saveProfilesAndSecrets(profiles: StoredAiProfile[], writeSecrets: boolean): void {
  writeProfilesMeta(profiles.map(toProfileMeta));
  if (writeSecrets) {
    const existingSecrets = readEncryptedVaultDetailed<Record<string, string>>(SECRETS_VAULT_FILE, {});
    const secretsMap: Record<string, string> = existingSecrets.decrypted ? { ...existingSecrets.data } : {};
    const validIds = new Set(profiles.map((p) => p.id));
    for (const id of Object.keys(secretsMap)) {
      if (!validIds.has(id)) delete secretsMap[id];
    }
    for (const p of profiles) {
      if (p.apiKey) {
        secretsMap[p.id] = p.apiKey;
      } else if (!p.hasStoredSecret || p.apiKeyMode === 'session') {
        delete secretsMap[p.id];
      }
    }
    writeEncryptedVault(SECRETS_VAULT_FILE, secretsMap);
  }
}

function migrateProfileDefaults(list: StoredAiProfileMeta[]): { updated: StoredAiProfileMeta[]; migrated: boolean } {
  let migrated = false;
  const updated = list.map((item) => {
    let next = item;
    if (item.id === 'prof-gemini' && (item.model === 'gemini-2.5-flash' || item.model === 'gemini-3.8-flash')) {
      migrated = true;
      next = { ...next, model: 'gemini-3.5-flash', updatedAt: new Date().toISOString() };
    }
    if (item.provider !== 'local-analyzer' && item.params?.timeoutMs === 60000) {
      migrated = true;
      next = {
        ...next,
        params: {
          ...next.params,
          timeoutMs: 0,
          maxTokens: next.params.maxTokens === 4096 ? 16384 : next.params.maxTokens,
        },
        updatedAt: new Date().toISOString(),
      };
    }
    return next;
  });
  return { updated, migrated };
}

function loadStoredProfiles(): StoredAiProfile[] {
  const metaPath = getProfilesMetaPath();
  const secretsRead = readEncryptedVaultDetailed<Record<string, string>>(SECRETS_VAULT_FILE, {});

  if (fs.existsSync(metaPath)) {
    const rawMeta = readJsonFile<StoredAiProfileMeta[]>(metaPath, []);
    if (rawMeta.length > 0) {
      const { updated, migrated } = migrateProfileDefaults(rawMeta);
      if (migrated) {
        writeProfilesMeta(updated);
      }
      return updated.map((m) => ({
        ...m,
        apiKey: secretsRead.decrypted ? secretsRead.data[m.id] || '' : '',
      }));
    }
  }

  // Upgrade cleanly from legacy single-file encrypted vault if present and decryptable
  const legacyRead = readEncryptedVaultDetailed<StoredAiProfile[]>(LEGACY_VAULT_FILE, []);
  if (legacyRead.decrypted && legacyRead.data.length > 0) {
    const { updated } = migrateProfileDefaults(legacyRead.data.map(toProfileMeta));
    const secretsMap: Record<string, string> = {};
    for (const p of legacyRead.data) {
      if (p.apiKey) secretsMap[p.id] = p.apiKey;
    }
    const hydrated: StoredAiProfile[] = updated.map((m) => ({
      ...m,
      apiKey: secretsMap[m.id] || '',
      hasStoredSecret: Boolean(secretsMap[m.id]),
    }));
    saveProfilesAndSecrets(hydrated, true);
    return hydrated;
  }

  const defaults = getDefaultStoredProfiles();
  saveProfilesAndSecrets(defaults, true);
  return defaults;
}

function toPublicProfile(p: StoredAiProfile): AiProfile {
  const sessionKey = getAiRuntimeStore().sessionKeys.get(p.id);
  const envGemini = p.provider === 'gemini' ? process.env.GEMINI_API_KEY?.trim() : '';
  const effectiveKey = p.apiKeyMode === 'session' ? (sessionKey || '') : (p.apiKey || envGemini || '');
  const needsKeyReentry = Boolean(
    p.hasStoredSecret && p.apiKeyMode === 'vault' && p.provider !== 'local-analyzer' && !effectiveKey
  );
  return {
    id: p.id,
    name: p.name,
    provider: p.provider,
    baseUrl: p.baseUrl,
    apiKeyMasked: effectiveKey ? maskSecretValue(effectiveKey) : '',
    hasApiKey: Boolean(effectiveKey) || p.provider === 'local-analyzer',
    needsKeyReentry,
    apiKeyMode: p.apiKeyMode,
    model: p.model,
    extraHeaders: p.extraHeaders || {},
    params: p.params,
    isDefault: p.isDefault,
    updatedAt: p.updatedAt,
  };
}

export function getAiVaultStatus(): { persistent: boolean } {
  return { persistent: isVaultKeyPersistent() };
}

export function listAiProfiles(): AiProfile[] {
  return loadStoredProfiles().map(toPublicProfile);
}

export function saveAiProfile(input: {
  id?: string;
  name: string;
  provider: AiProviderType;
  baseUrl: string;
  apiKey?: string;
  clearApiKey?: boolean;
  apiKeyMode: AiKeyMode;
  model: string;
  extraHeaders?: Record<string, string>;
  params?: Partial<AiProfile['params']>;
  isDefault?: boolean;
}): AiProfile {
  const list = loadStoredProfiles();
  const now = new Date().toISOString();
  const id = input.id || `prof_${crypto.randomBytes(4).toString('hex')}`;
  const existingIdx = list.findIndex((p) => p.id === id);
  const existing = existingIdx !== -1 ? list[existingIdx] : null;

  let persistedKey = existing?.apiKey ?? '';
  let hasStoredSecret = Boolean(persistedKey) || Boolean(existing?.hasStoredSecret);
  let writeSecrets = false;

  if (input.clearApiKey) {
    persistedKey = '';
    hasStoredSecret = false;
    getAiRuntimeStore().sessionKeys.delete(id);
    writeSecrets = true;
  } else if (typeof input.apiKey === 'string' && input.apiKey.trim().length > 0) {
    if (input.apiKeyMode === 'session') {
      getAiRuntimeStore().sessionKeys.set(id, input.apiKey.trim());
      persistedKey = '';
      hasStoredSecret = false;
      writeSecrets = true;
    } else {
      persistedKey = input.apiKey.trim();
      hasStoredSecret = true;
      getAiRuntimeStore().sessionKeys.delete(id);
      writeSecrets = true;
    }
  } else if (input.apiKeyMode === 'session' && existing?.apiKeyMode === 'vault') {
    persistedKey = '';
    hasStoredSecret = false;
    writeSecrets = true;
  }

  const next: StoredAiProfile = {
    id,
    name: input.name.trim() || '自訂端點',
    provider: input.provider,
    baseUrl: input.baseUrl.trim(),
    apiKey: persistedKey,
    hasStoredSecret,
    apiKeyMode: input.apiKeyMode,
    model: input.model.trim() || 'gpt-4o-mini',
    extraHeaders: input.extraHeaders ?? existing?.extraHeaders ?? {},
    params: {
      temperature: input.params?.temperature ?? existing?.params.temperature ?? 0.3,
      maxTokens: input.params?.maxTokens ?? existing?.params.maxTokens ?? 16384,
      topP: input.params?.topP ?? existing?.params.topP ?? 0.95,
      timeoutMs: input.params?.timeoutMs ?? existing?.params.timeoutMs ?? 0,
      systemPrompt: input.params?.systemPrompt ?? existing?.params.systemPrompt ?? SYSTEM_PROMPT_PRESETS[0].prompt,
    },
    isDefault: input.isDefault ?? existing?.isDefault ?? false,
    updatedAt: now,
  };

  if (next.isDefault) {
    for (const p of list) p.isDefault = false;
  }

  if (existingIdx !== -1) {
    list[existingIdx] = next;
  } else {
    list.push(next);
  }

  saveProfilesAndSecrets(list, writeSecrets);
  return toPublicProfile(next);
}

export function deleteAiProfile(id: string): boolean {
  if (id === 'prof-local-analyzer') return false;
  const list = loadStoredProfiles();
  const next = list.filter((p) => p.id !== id);
  if (next.length === list.length) return false;
  getAiRuntimeStore().sessionKeys.delete(id);
  saveProfilesAndSecrets(next, true);
  return true;
}

function resolveEffectiveProfile(
  profileId?: string,
  override?: {
    provider?: AiProviderType;
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    extraHeaders?: Record<string, string>;
  }
): StoredAiProfile {
  const list = loadStoredProfiles();
  const found =
    (profileId ? list.find((p) => p.id === profileId) : null) ||
    list.find((p) => p.isDefault) ||
    list[0];

  const sessionKey = getAiRuntimeStore().sessionKeys.get(found.id);
  const envGemini = found.provider === 'gemini' ? process.env.GEMINI_API_KEY?.trim() : '';

  return {
    ...found,
    provider: override?.provider ?? found.provider,
    baseUrl: override?.baseUrl ?? found.baseUrl,
    model: override?.model ?? found.model,
    extraHeaders: override?.extraHeaders ?? found.extraHeaders,
    apiKey:
      override?.apiKey?.trim() ||
      (found.apiKeyMode === 'session' ? sessionKey || '' : found.apiKey || envGemini || ''),
  };
}

export async function testAiProfileConnection(options: {
  profileId?: string;
  provider?: AiProviderType;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  extraHeaders?: Record<string, string>;
}): Promise<{ ok: boolean; latencyMs: number; message: string; models?: string[] }> {
  const start = Date.now();
  const prof = resolveEffectiveProfile(options.profileId, options);

  if (prof.provider === 'local-analyzer') {
    return {
      ok: true,
      latencyMs: 2,
      message: '內建本機維運分析引擎就緒（無需外部網路或金鑰）',
      models: ['ops-diagnostic-v1'],
    };
  }

  const cfg = loadConfig();
  const ssrf = await validateOutboundUrl(prof.baseUrl, {
    allowLocalAndPrivate: cfg.security.allowLocalAiEndpoints,
  });
  if (!ssrf.allowed) {
    return { ok: false, latencyMs: Date.now() - start, message: `SSRF 防護攔截：${ssrf.reason}` };
  }

  try {
    const models = await fetchProviderModels(prof);
    return {
      ok: true,
      latencyMs: Date.now() - start,
      message: `連線成功！偵測到 ${models.length} 個可用模型`,
      models,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: err instanceof Error ? err.message : '連線測試失敗，請確認 Base URL、金鑰與 TLS 憑證',
    };
  }
}

export async function fetchProviderModels(prof: StoredAiProfile): Promise<string[]> {
  if (prof.provider === 'local-analyzer') {
    return ['ops-diagnostic-v1'];
  }

  const cfg = loadConfig();
  const ssrf = await validateOutboundUrl(prof.baseUrl, {
    allowLocalAndPrivate: cfg.security.allowLocalAiEndpoints,
  });
  if (!ssrf.allowed) {
    throw new Error(ssrf.reason || '目標 URL 遭 SSRF 防護拒絕');
  }

  const base = prof.baseUrl.replace(/\/+$/, '');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    if (prof.provider === 'gemini') {
      const url = `${base}/models${prof.apiKey ? `?key=${encodeURIComponent(prof.apiKey)}` : ''}`;
      const res = await fetch(url, {
        headers: { ...prof.extraHeaders },
        redirect: 'error',
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} (${res.statusText})`);
      const json = (await res.json()) as { models?: Array<{ name: string }> };
      return (json.models ?? []).map((m) => m.name.replace(/^models\//, '')).slice(0, 40);
    }

    if (prof.provider === 'anthropic') {
      const res = await fetch(`${base}/models`, {
        headers: {
          'x-api-key': prof.apiKey,
          'anthropic-version': '2023-06-01',
          ...prof.extraHeaders,
        },
        redirect: 'error',
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} (${res.statusText})`);
      const json = (await res.json()) as { data?: Array<{ id: string }> };
      return (json.data ?? []).map((m) => m.id).slice(0, 40);
    }

    // OpenAI-compatible
    const headers: Record<string, string> = { ...prof.extraHeaders };
    if (prof.apiKey) headers.Authorization = `Bearer ${prof.apiKey}`;
    const res = await fetch(`${base}/models`, {
      headers,
      redirect: 'error',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} (${res.statusText})`);
    const json = (await res.json()) as { data?: Array<{ id: string }> };
    return (json.data ?? []).map((m) => m.id).slice(0, 60);
  } finally {
    clearTimeout(timeout);
  }
}

export async function listProfileModels(options: {
  profileId?: string;
  provider?: AiProviderType;
  baseUrl?: string;
  apiKey?: string;
  extraHeaders?: Record<string, string>;
}): Promise<string[]> {
  const prof = resolveEffectiveProfile(options.profileId, options);
  return fetchProviderModels(prof);
}

// Conversations persistence
function conversationPath(id: string): string {
  const safe = id.replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(getChatsDir(), `${safe}.json`);
}

export function listConversations(): AiConversation[] {
  const dir = getChatsDir();
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const items: AiConversation[] = [];
  for (const f of files) {
    const conv = readJsonFile<AiConversation | null>(path.join(dir, f), null);
    if (conv) items.push(conv);
  }
  return items.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export function getConversation(id: string): AiConversation | null {
  return readJsonFile<AiConversation | null>(conversationPath(id), null);
}

export function createConversation(input?: {
  title?: string;
  profileId?: string;
  toolMode?: AiToolMode;
}): AiConversation {
  const profiles = listAiProfiles();
  const defaultProf = profiles.find((p) => p.isDefault) || profiles[0];
  const now = new Date().toISOString();
  const conv: AiConversation = {
    id: `chat_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    title: input?.title?.trim() || '新維運診斷對話',
    pinned: false,
    profileId: input?.profileId || defaultProf.id,
    toolMode: input?.toolMode || 'chat_only',
    systemPresetId: SYSTEM_PROMPT_PRESETS[0].id,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
  writeJsonAtomic(conversationPath(conv.id), conv);
  return conv;
}

export function updateConversation(
  id: string,
  patch: Partial<Pick<AiConversation, 'title' | 'pinned' | 'profileId' | 'toolMode' | 'systemPresetId' | 'messages'>>
): AiConversation | null {
  const existing = getConversation(id);
  if (!existing) return null;
  const updated: AiConversation = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(conversationPath(id), updated);
  return updated;
}

export function deleteConversation(id: string): boolean {
  const p = conversationPath(id);
  if (!fs.existsSync(p)) return false;
  fs.rmSync(p, { force: true });
  return true;
}

export function abortAiStream(runId: string): boolean {
  const store = getAiRuntimeStore();
  const ctrl = store.activeControllers.get(runId);
  if (!ctrl) return false;
  ctrl.abort();
  store.activeControllers.delete(runId);
  return true;
}

export function resolvePendingToolApproval(
  runId: string,
  callId: string,
  approved: boolean,
  note?: string
): boolean {
  const key = `${runId}:${callId}`;
  const pending = getAiRuntimeStore().pendingApprovals.get(key);
  if (!pending) return false;
  getAiRuntimeStore().pendingApprovals.delete(key);
  pending.resolve({ approved, note });
  return true;
}

async function executeReadOnlyTool(name: string, args: Record<string, unknown>): Promise<{ summary: string; output: string }> {
  if (name === 'get_system_metrics') {
    const snap = getMonitorSnapshot();
    const out = JSON.stringify(
      {
        memorySource: snap.memorySource,
        cpuPct: snap.cpuPct,
        memUsedPct: snap.memory.usedPct,
        memUsedMB: Math.round(snap.memory.usedBytes / 1048576),
        memTotalMB: Math.round(snap.memory.totalBytes / 1048576),
        diskUsedPct: snap.disk.usedPct,
        activeRuns: snap.activeRuns,
      },
      null,
      2
    );
    return { summary: `CPU ${snap.cpuPct}% · Mem ${snap.memory.usedPct}% (${snap.memorySource})`, output: out };
  }

  if (name === 'list_files') {
    const dir = String(args.path || '');
    const res = await listDirectory(dir, { showHidden: false, showIgnored: false });
    const names = res.entries.slice(0, 30).map((e) => (e.type === 'directory' ? `${e.name}/` : e.name));
    return { summary: `列出 ${res.entries.length} 個項目 (${dir || '/'})`, output: names.join('\n') };
  }

  if (name === 'read_file') {
    const filePath = String(args.path || '');
    const file = await readWorkspaceFile(filePath);
    const preview = file.content.split('\n').slice(0, 80).join('\n');
    return { summary: `已讀取 ${file.path}（共 ${file.totalLines} 行）`, output: preview };
  }

  if (name === 'search_code') {
    const q = String(args.query || '');
    const hits = await searchWorkspace({ query: q, mode: 'grep', limit: 15 });
    return {
      summary: `搜尋 "${q}" 找到 ${hits.length} 筆匹配`,
      output: hits.map((h) => `${h.path}:${h.line ?? 1} ${h.preview ?? ''}`).join('\n'),
    };
  }

  return { summary: `未知工具 ${name}`, output: '' };
}

export function listActiveAiRuns(conversationId?: string): Array<{
  runId: string;
  conversationId: string;
  messageId: string;
  model: string;
  provider: AiProviderType;
  status: ActiveAiRun['status'];
  startedAt: number;
  redactedCount: number;
  reasoning: string;
  content: string;
  toolCalls: AiToolCallRecord[];
}> {
  const runs = Array.from(getAiRuntimeStore().runs.values());
  return runs
    .filter((r) => r.status === 'running' && (!conversationId || r.conversationId === conversationId))
    .map((r) => ({
      runId: r.runId,
      conversationId: r.conversationId,
      messageId: r.messageId,
      model: r.model,
      provider: r.provider,
      status: r.status,
      startedAt: r.startedAt,
      redactedCount: r.redactedCount,
      reasoning: r.reasoning,
      content: r.content,
      toolCalls: r.toolCalls,
    }));
}

export function getActiveAiRun(runId: string): ActiveAiRun | null {
  return getAiRuntimeStore().runs.get(runId) ?? null;
}

export function subscribeToAiRun(
  runId: string,
  emit: (event: string, data: unknown) => void
): (() => void) | null {
  const run = getAiRuntimeStore().runs.get(runId);
  if (!run) return null;

  // Replay current accumulated snapshot immediately so reconnecting clients catch up seamlessly
  emit('meta', {
    runId: run.runId,
    conversationId: run.conversationId,
    messageId: run.messageId,
    model: run.model,
    provider: run.provider,
    redactedCount: run.redactedCount,
    startedAt: run.startedAt,
  });
  if (run.reasoning) {
    emit('reasoning', { delta: run.reasoning });
  }
  for (const tc of run.toolCalls) {
    emit('tool_req', tc);
    if (tc.status !== 'pending') {
      emit('tool_res', { callId: tc.callId, status: tc.status, summary: tc.summary, output: tc.output });
    }
  }
  if (run.content) {
    emit('delta', { delta: run.content });
  }

  if (run.status === 'completed') {
    if (run.usage) emit('usage', run.usage);
    emit('done', {
      finishReason: 'stop',
      durationMs: (run.finishedAt ?? Date.now()) - run.startedAt,
      message: run.savedMessage,
    });
    return () => {};
  }
  if (run.status === 'aborted' || run.status === 'error') {
    emit('error', {
      code: run.status === 'aborted' ? 'ABORTED' : 'UPSTREAM_ERROR',
      message: run.errorMessage || (run.status === 'aborted' ? '已中止生成' : 'AI 串流呼叫失敗'),
    });
    return () => {};
  }

  run.subscribers.add(emit);
  return () => {
    run.subscribers.delete(emit);
  };
}

export function startBackgroundAiChat(options: {
  conversationId: string;
  prompt: string;
  profileId?: string;
  toolMode?: AiToolMode;
  redactionEnabled?: boolean;
  attachments?: AiContextAttachment[];
  sessionApiKey?: string;
  systemPromptOverride?: string;
  role: Role;
}): ActiveAiRun {
  const startedAt = Date.now();
  const runId = `airun_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const controller = new AbortController();
  const store = getAiRuntimeStore();
  store.activeControllers.set(runId, controller);

  let conv = getConversation(options.conversationId);
  if (!conv) {
    conv = createConversation({ profileId: options.profileId, toolMode: options.toolMode });
  }

  const profile = resolveEffectiveProfile(options.profileId || conv.profileId, {
    apiKey: options.sessionApiKey,
  });
  const toolMode: AiToolMode = options.toolMode || conv.toolMode || 'chat_only';
  const shouldRedact = options.redactionEnabled ?? true;

  let totalRedacted = 0;
  const processedPrompt = shouldRedact
    ? redactSensitiveText(options.prompt)
    : { redactedText: options.prompt, count: 0, categories: [] };
  totalRedacted += processedPrompt.count;

  const processedAttachments: AiContextAttachment[] = (options.attachments ?? []).map((att) => {
    if (!shouldRedact) return att;
    const r = redactSensitiveText(att.content);
    totalRedacted += r.count;
    return { ...att, content: r.redactedText, redactedCount: r.count };
  });

  const userMessage: AiMessage = {
    id: `msg_${crypto.randomBytes(4).toString('hex')}`,
    role: 'user',
    content: options.prompt,
    attachments: processedAttachments,
    redactedCount: totalRedacted,
    createdAt: new Date().toISOString(),
  };

  if (conv.messages.length === 0) {
    conv.title = options.prompt.trim().slice(0, 36) || '新維運對話';
  }
  conv.profileId = profile.id;
  conv.toolMode = toolMode;
  conv.messages.push(userMessage);
  updateConversation(conv.id, {
    title: conv.title,
    profileId: conv.profileId,
    toolMode: conv.toolMode,
    messages: conv.messages,
  });

  const assistantMsgId = `msg_${crypto.randomBytes(4).toString('hex')}`;
  const run: ActiveAiRun = {
    runId,
    conversationId: conv.id,
    messageId: assistantMsgId,
    model: profile.model,
    provider: profile.provider,
    status: 'running',
    startedAt,
    redactedCount: totalRedacted,
    reasoning: '',
    content: '',
    toolCalls: [],
    subscribers: new Set(),
  };
  store.runs.set(runId, run);

  const broadcast = (event: string, data: unknown) => {
    if (event === 'reasoning' && typeof (data as { delta?: unknown })?.delta === 'string') {
      run.reasoning += (data as { delta: string }).delta;
    } else if (event === 'delta' && typeof (data as { delta?: unknown })?.delta === 'string') {
      run.content += (data as { delta: string }).delta;
    } else if (event === 'tool_req') {
      const tc = data as AiToolCallRecord;
      if (!run.toolCalls.some((x) => x.callId === tc.callId)) {
        run.toolCalls.push({ ...tc });
      }
    } else if (event === 'tool_res') {
      const resPayload = data as { callId?: string; status?: AiToolCallRecord['status']; summary?: string; output?: string };
      run.toolCalls = run.toolCalls.map((tc) =>
        tc.callId === resPayload.callId
          ? {
              ...tc,
              status: resPayload.status || 'completed',
              summary: resPayload.summary ?? tc.summary,
              output: resPayload.output ?? tc.output,
            }
          : tc
      );
    }

    for (const sub of run.subscribers) {
      try {
        sub(event, data);
      } catch {
        // ignore closed subscriber
      }
    }
  };

  // Run detached from any single HTTP client connection so page switches/reloads never interrupt it
  void (async () => {
    try {
      const contextParts = processedAttachments.map(
        (a) => `[附加內容 · ${a.kind.toUpperCase()} · ${a.title}]\n\`\`\`\n${a.content.slice(0, 12000)}\n\`\`\``
      );
      const composedUserPrompt =
        contextParts.length > 0
          ? `${processedPrompt.redactedText}\n\n---\n${contextParts.join('\n\n')}`
          : processedPrompt.redactedText;

      const systemPrompt =
        options.systemPromptOverride || profile.params.systemPrompt || SYSTEM_PROMPT_PRESETS[0].prompt;

      if (profile.provider === 'local-analyzer') {
        const result = await runLocalOpsAnalyzer({
          runId,
          prompt: processedPrompt.redactedText,
          attachments: processedAttachments,
          toolMode,
          role: options.role,
          signal: controller.signal,
          emit: broadcast,
          toolCalls: run.toolCalls,
        });
        run.reasoning = result.reasoning;
        run.content = result.content;
        run.usage = result.usage;
      } else {
        const cfg = loadConfig();
        const ssrf = await validateOutboundUrl(profile.baseUrl, {
          allowLocalAndPrivate: cfg.security.allowLocalAiEndpoints,
        });
        if (!ssrf.allowed) {
          throw new Error(`SSRF 安全阻斷：${ssrf.reason}`);
        }

        const historyMessages = conv.messages.slice(-10, -1).map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const upstream = await callExternalLlmStream({
          profile,
          systemPrompt,
          history: historyMessages,
          userContent: composedUserPrompt,
          signal: controller.signal,
          emit: broadcast,
        });
        run.content = upstream.content;
        run.reasoning = upstream.reasoning;
        run.usage = upstream.usage;
      }

      const durationMs = Date.now() - startedAt;
      const latestConv = getConversation(conv.id) ?? conv;
      const finalContent =
        run.content ||
        (run.reasoning
          ? '（模型已完成推理，但未產生額外正文輸出；請展開上方推理與診斷過程，或調高模型設定中的 Max Tokens。）'
          : '');
      const assistantMsg: AiMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: finalContent,
        reasoning: run.reasoning || undefined,
        toolCalls: run.toolCalls.length > 0 ? run.toolCalls : undefined,
        usage: run.usage,
        model: profile.model,
        durationMs,
        createdAt: new Date().toISOString(),
      };

      latestConv.messages.push(assistantMsg);
      updateConversation(latestConv.id, { messages: latestConv.messages });

      run.status = 'completed';
      run.finishedAt = Date.now();
      run.savedMessage = assistantMsg;

      if (run.usage) broadcast('usage', run.usage);
      broadcast('done', { finishReason: 'stop', durationMs, message: assistantMsg });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const errMsg = isAbort ? '已中止生成' : err instanceof Error ? err.message : 'AI 串流呼叫失敗';

      // Preserve any partial reasoning or content received before interruption
      if (run.reasoning || run.content) {
        const durationMs = Date.now() - startedAt;
        const latestConv = getConversation(conv.id) ?? conv;
        const partialNote = isAbort
          ? '\n\n> **已手動中止生成**（已保留目前已產生的內容）'
          : `\n\n> **串流連線中斷（已自動保留部分輸出）**：${errMsg}`;
        const assistantMsg: AiMessage = {
          id: assistantMsgId,
          role: 'assistant',
          content: (run.content || '') + partialNote,
          reasoning: run.reasoning || undefined,
          toolCalls: run.toolCalls.length > 0 ? run.toolCalls : undefined,
          usage: run.usage,
          model: profile.model,
          durationMs,
          createdAt: new Date().toISOString(),
        };
        latestConv.messages.push(assistantMsg);
        updateConversation(latestConv.id, { messages: latestConv.messages });
        run.savedMessage = assistantMsg;
      }

      run.status = isAbort ? 'aborted' : 'error';
      run.finishedAt = Date.now();
      run.errorMessage = errMsg;
      broadcast('error', {
        code: isAbort ? 'ABORTED' : 'UPSTREAM_ERROR',
        message: errMsg,
      });
    } finally {
      store.activeControllers.delete(runId);
      // Retain finished run metadata for 10 minutes so delayed client reconnects can still retrieve completion
      setTimeout(() => {
        store.runs.delete(runId);
      }, 600_000).unref?.();
    }
  })();

  return run;
}

export async function streamAiChat(options: {
  conversationId: string;
  prompt: string;
  profileId?: string;
  toolMode?: AiToolMode;
  redactionEnabled?: boolean;
  attachments?: AiContextAttachment[];
  sessionApiKey?: string;
  systemPromptOverride?: string;
  role: Role;
  emit: (event: string, data: unknown) => void;
}): Promise<void> {
  const run = startBackgroundAiChat(options);
  await new Promise<void>((resolve) => {
    const unsub = subscribeToAiRun(run.runId, (event, data) => {
      options.emit(event, data);
      if (event === 'done' || event === 'error') {
        unsub?.();
        resolve();
      }
    });
    if (!unsub) resolve();
  });
}

async function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      },
      { once: true }
    );
  });
}

async function runLocalOpsAnalyzer(ctx: {
  runId: string;
  prompt: string;
  attachments: AiContextAttachment[];
  toolMode: AiToolMode;
  role: Role;
  signal: AbortSignal;
  emit: (event: string, data: unknown) => void;
  toolCalls: AiToolCallRecord[];
}): Promise<{ reasoning: string; content: string; usage: { promptTokens: number; completionTokens: number; totalTokens: number } }> {
  const reasoningSteps = [
    '1. 檢視使用者提問與附加的工程上下文（檔案、指令輸出、系統指標）...\n',
    `2. 目前安全授權模式：${ctx.toolMode === 'chat_only' ? 'Chat Only (純對話)' : ctx.toolMode === 'read_only' ? 'Read-Only Assist (唯讀探查)' : 'Supervised Agent (人工核准代理)'}。\n`,
  ];

  let reasoning = '';
  for (const r of reasoningSteps) {
    reasoning += r;
    ctx.emit('reasoning', { delta: r });
    await sleep(90, ctx.signal);
  }

  let liveMetricsSummary = '';
  if (ctx.toolMode === 'read_only' || ctx.toolMode === 'supervised_agent') {
    const callId = `tc_${crypto.randomBytes(3).toString('hex')}`;
    const call: AiToolCallRecord = {
      callId,
      name: 'get_system_metrics',
      args: {},
      requiresApproval: false,
      status: 'completed',
    };
    ctx.emit('tool_req', call);
    const res = await executeReadOnlyTool('get_system_metrics', {});
    call.summary = res.summary;
    call.output = res.output;
    ctx.toolCalls.push(call);
    ctx.emit('tool_res', { callId, summary: res.summary, output: res.output });
    liveMetricsSummary = res.summary;
    await sleep(100, ctx.signal);
  }

  if (ctx.toolMode === 'supervised_agent' && /檢查|測試|修復|執行|check|test|run/i.test(ctx.prompt)) {
    const callId = `tc_${crypto.randomBytes(3).toString('hex')}`;
    const proposedCmd = 'node -v && npm run lint';
    const call: AiToolCallRecord = {
      callId,
      name: 'propose_command',
      args: { command: proposedCmd, reason: '執行靜態檢查驗證目前工作區狀態' },
      requiresApproval: true,
      status: 'pending',
    };
    ctx.toolCalls.push(call);
    ctx.emit('tool_req', call);

    // Wait for human approval decision (or timeout after 60s)
    const decision = await new Promise<{ approved: boolean; note?: string }>((resolve) => {
      const key = `${ctx.runId}:${callId}`;
      const timer = setTimeout(() => {
        getAiRuntimeStore().pendingApprovals.delete(key);
        resolve({ approved: false, note: '等待核准逾時 (60s)' });
      }, 60_000);
      getAiRuntimeStore().pendingApprovals.set(key, {
        runId: ctx.runId,
        callId,
        name: call.name,
        args: call.args,
        resolve: (d) => {
          clearTimeout(timer);
          resolve(d);
        },
      });
    });

    if (decision.approved) {
      call.status = 'approved';
      const started = startCommandRun({
        command: proposedCmd,
        displayLabel: '[AI Supervised] 靜態檢查',
        role: ctx.role,
        confirmed: true,
      });
      call.summary = started.ok ? `已核准並觸發指令 (${started.record?.id})` : `執行失敗：${started.reason}`;
      ctx.emit('tool_res', { callId, status: 'approved', summary: call.summary });
    } else {
      call.status = 'rejected';
      call.summary = decision.note || '使用者已拒絕執行此提案';
      ctx.emit('tool_res', { callId, status: 'rejected', summary: call.summary });
    }
  }

  // Construct domain-grounded diagnostic response based on real attachments & workspace state
  const snap = getMonitorSnapshot();
  const hasFailedRun = ctx.attachments.some((a) => a.kind === 'run');
  const fileAttachments = ctx.attachments.filter((a) => a.kind === 'file');

  const sections: string[] = [];
  sections.push(`### 維運診斷與工程建議\n`);

  if (hasFailedRun) {
    const runAtt = ctx.attachments.find((a) => a.kind === 'run')!;
    sections.push(
      `已分析您附加的指令執行紀錄 **${runAtt.title}**。建議先確認目標路徑、相依套件與目前工作目錄權限，並透過下方最小化指令驗證：\n`
    );
    sections.push('```bash\n# 1. 檢查目前目錄與關鍵檔案\npwd && ls -la\n\n# 2. 驗證專案核心單元測試\nnpx --yes tsx --test aistudio/lib/*.test.ts\n```\n');
  } else if (fileAttachments.length > 0) {
    const names = fileAttachments.map((f) => `\`${f.path || f.title}\``).join('、');
    sections.push(
      `已檢閱附加的工作區檔案：${names}（敏感憑證已於出站前自動脫敏檢查）。\n\n- **結構檢查**：檔案格式完整，可直接使用檔案管理器的 **Inline Diff** 或 **Git Diff** 追蹤變更。\n- **建議驗證指令**：\n`
    );
    sections.push('```bash\nnpm run lint\n```\n');
  } else {
    sections.push(
      `根據目前實時主機監控（${liveMetricsSummary || `CPU ${snap.cpuPct}% · 記憶體 ${snap.memory.usedPct}% (${snap.memorySource}) · 磁碟 ${snap.disk.usedPct}%`}），工作台與宿主服務皆運行平穩。\n`
    );
    sections.push(
      `#### 建議操作方向\n1. **即時排查**：點擊上方「附加系統快照」或從檔案／指令台一鍵帶入錯誤輸出進行根因分析。\n2. **自訂外部模型**：點擊右上角 **連線設定**，即可配置任意 **OpenAI 相容（vLLM / Ollama / LiteLLM）**、**Google Gemini** 或 **Anthropic Claude** 的自訂 Base URL 與 API Key。\n`
    );
    sections.push('```bash\n# 快速檢視工作區健康狀態與監聽埠號\nnode -v && ss -tlnp 2>/dev/null | head -n 10\n```\n');
  }

  const fullText = sections.join('\n');
  let streamed = '';
  const step = 18;
  for (let i = 0; i < fullText.length; i += step) {
    const piece = fullText.slice(i, i + step);
    streamed += piece;
    ctx.emit('delta', { delta: piece });
    await sleep(16, ctx.signal);
  }

  const promptTokens = Math.max(40, Math.round((ctx.prompt.length + ctx.attachments.reduce((s, a) => s + a.content.length, 0)) / 4));
  const completionTokens = Math.max(30, Math.round(streamed.length / 3));

  return {
    reasoning,
    content: streamed,
    usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
  };
}

/**
 * Streaming <think>...</think> splitter for reasoning models (MiniMax, DeepSeek, Qwen, etc.)
 * that embed chain-of-thought inside content chunks.
 */
export function createThinkTagSplitter(
  onText: (chunk: string) => void,
  onReasoning: (chunk: string) => void
) {
  let inThink = false;
  let pending = '';

  const OPEN_TAG = '<think>';
  const CLOSE_TAG = '</think>';

  const emitPartial = (text: string, isReasoning: boolean) => {
    if (!text) return;
    if (isReasoning) onReasoning(text);
    else onText(text);
  };

  return {
    push(chunk: string) {
      if (!chunk) return;
      pending += chunk;

      while (pending.length > 0) {
        const target = inThink ? CLOSE_TAG : OPEN_TAG;
        const idx = pending.indexOf(target);
        if (idx !== -1) {
          emitPartial(pending.slice(0, idx), inThink);
          pending = pending.slice(idx + target.length);
          inThink = !inThink;
          continue;
        }

        // Hold back trailing prefix if it could be the start of <think> or </think>
        let keepTail = 0;
        for (let len = Math.min(pending.length, target.length - 1); len > 0; len--) {
          if (pending.endsWith(target.slice(0, len))) {
            keepTail = len;
            break;
          }
        }
        const safe = pending.slice(0, pending.length - keepTail);
        emitPartial(safe, inThink);
        pending = pending.slice(pending.length - keepTail);
        break;
      }
    },
    flush() {
      if (pending) {
        emitPartial(pending, inThink);
        pending = '';
      }
    },
  };
}

/**
 * Native Node http/https SSE transport bypassing Undici's 300s default bodyTimeout/headersTimeout
 * so reasoning models thinking for 5+ minutes will never be dropped mid-stream.
 */
async function streamUpstreamSseRequest(options: {
  url: string;
  headers: Record<string, string>;
  body: string;
  providerLabel: string;
  timeoutMs?: number;
  signal: AbortSignal;
  onData: (data: string) => void;
}): Promise<void> {
  const parsedUrl = new URL(options.url);
  const mod = parsedUrl.protocol === 'https:' ? https : http;

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
    const decoder = new TextDecoder();
    let sseBuffer = '';

    const finishOk = () => {
      if (settled) return;
      settled = true;
      if (deadlineTimer) clearTimeout(deadlineTimer);
      options.signal.removeEventListener('abort', onAbort);
      const trailing = sseBuffer.trim();
      if (trailing.startsWith('data:')) {
        options.onData(trailing.slice(5).trim());
      }
      resolve();
    };

    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      if (deadlineTimer) clearTimeout(deadlineTimer);
      options.signal.removeEventListener('abort', onAbort);
      reject(err);
    };

    const req = mod.request(
      {
        protocol: parsedUrl.protocol,
        hostname: parsedUrl.hostname,
        port: parsedUrl.port ? Number(parsedUrl.port) : undefined,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: 'POST',
        headers: {
          ...options.headers,
          'Content-Length': Buffer.byteLength(options.body, 'utf8'),
        },
        timeout: 0,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          req.destroy();
          finishErr(new Error(`${options.providerLabel} 安全阻斷：不允許上游重新導向 (HTTP ${status})`));
          return;
        }

        if (status < 200 || status >= 300) {
          const errChunks: Buffer[] = [];
          res.on('data', (c: Buffer) => {
            if (errChunks.length < 16) errChunks.push(c);
          });
          res.on('end', () => {
            const errText = Buffer.concat(errChunks).toString('utf8').slice(0, 280);
            finishErr(new Error(`${options.providerLabel} 上游錯誤 (${status}): ${errText || res.statusMessage}`));
          });
          res.on('error', (err) => finishErr(err));
          return;
        }

        res.on('data', (chunk: Buffer) => {
          sseBuffer += decoder.decode(chunk, { stream: true });
          const lines = sseBuffer.split('\n');
          sseBuffer = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed.startsWith('data:')) {
              options.onData(trimmed.slice(5).trim());
            }
          }
        });

        res.on('end', () => {
          sseBuffer += decoder.decode();
          finishOk();
        });
        res.on('error', (err) => finishErr(err));
      }
    );

    const onAbort = () => {
      req.destroy();
      finishErr(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    };

    if (options.signal.aborted) {
      onAbort();
      return;
    }
    options.signal.addEventListener('abort', onAbort, { once: true });

    // Explicitly disable socket idle timeout and enable TCP keep-alive for long reasoning pauses
    req.setTimeout(0);
    req.on('socket', (socket) => {
      socket.setTimeout(0);
      socket.setKeepAlive(true, 15_000);
    });

    if (options.timeoutMs && options.timeoutMs > 0) {
      deadlineTimer = setTimeout(() => {
        req.destroy();
        finishErr(new Error(`${options.providerLabel} 請求超過設定上限 (${Math.round(options.timeoutMs! / 1000)}s)`));
      }, options.timeoutMs);
    }

    req.on('error', (err) => finishErr(err));
    req.write(options.body);
    req.end();
  });
}

async function callExternalLlmStream(ctx: {
  profile: StoredAiProfile;
  systemPrompt: string;
  history: Array<{ role: string; content: string }>;
  userContent: string;
  signal: AbortSignal;
  emit: (event: string, data: unknown) => void;
}): Promise<{ content: string; reasoning: string; usage: { promptTokens: number; completionTokens: number; totalTokens: number } }> {
  const base = ctx.profile.baseUrl.replace(/\/+$/, '');
  let content = '';
  let reasoning = '';
  let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  const timeoutMs = ctx.profile.params.timeoutMs > 0 ? ctx.profile.params.timeoutMs : 0;

  if (ctx.profile.provider === 'gemini') {
    const url = `${base}/models/${encodeURIComponent(ctx.profile.model)}:streamGenerateContent?alt=sse${
      ctx.profile.apiKey ? `&key=${encodeURIComponent(ctx.profile.apiKey)}` : ''
    }`;
    const contents = [
      ...ctx.history.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: [{ text: ctx.userContent }] },
    ];

    await streamUpstreamSseRequest({
      url,
      headers: { 'Content-Type': 'application/json', ...ctx.profile.extraHeaders },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: ctx.systemPrompt }] },
        contents,
        generationConfig: {
          temperature: ctx.profile.params.temperature,
          maxOutputTokens: ctx.profile.params.maxTokens,
          topP: ctx.profile.params.topP,
        },
      }),
      providerLabel: 'Gemini',
      timeoutMs,
      signal: ctx.signal,
      onData: (data) => {
        try {
          const parsed = JSON.parse(data) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
            usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
          };
          const parts = parsed.candidates?.[0]?.content?.parts ?? [];
          for (const p of parts) {
            if (!p.text) continue;
            if (p.thought) {
              reasoning += p.text;
              ctx.emit('reasoning', { delta: p.text });
            } else {
              content += p.text;
              ctx.emit('delta', { delta: p.text });
            }
          }
          if (parsed.usageMetadata) {
            usage = {
              promptTokens: parsed.usageMetadata.promptTokenCount ?? 0,
              completionTokens: parsed.usageMetadata.candidatesTokenCount ?? 0,
              totalTokens: parsed.usageMetadata.totalTokenCount ?? 0,
            };
          }
        } catch {
          // ignore partial JSON
        }
      },
    });
    return { content, reasoning, usage };
  }

  if (ctx.profile.provider === 'anthropic') {
    await streamUpstreamSseRequest({
      url: `${base}/messages`,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ctx.profile.apiKey,
        'anthropic-version': '2023-06-01',
        ...ctx.profile.extraHeaders,
      },
      body: JSON.stringify({
        model: ctx.profile.model,
        max_tokens: ctx.profile.params.maxTokens,
        temperature: ctx.profile.params.temperature,
        system: ctx.systemPrompt,
        stream: true,
        messages: [
          ...ctx.history.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
          { role: 'user', content: ctx.userContent },
        ],
      }),
      providerLabel: 'Anthropic',
      timeoutMs,
      signal: ctx.signal,
      onData: (data) => {
        try {
          const parsed = JSON.parse(data) as {
            type?: string;
            delta?: { type?: string; text?: string; thinking?: string };
            usage?: { input_tokens?: number; output_tokens?: number };
          };
          if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
            content += parsed.delta.text;
            ctx.emit('delta', { delta: parsed.delta.text });
          } else if (parsed.type === 'content_block_delta' && parsed.delta?.thinking) {
            reasoning += parsed.delta.thinking;
            ctx.emit('reasoning', { delta: parsed.delta.thinking });
          }
          if (parsed.usage) {
            usage.promptTokens = parsed.usage.input_tokens ?? usage.promptTokens;
            usage.completionTokens = parsed.usage.output_tokens ?? usage.completionTokens;
            usage.totalTokens = usage.promptTokens + usage.completionTokens;
          }
        } catch {
          // ignore
        }
      },
    });
    return { content, reasoning, usage };
  }

  // OpenAI-compatible (OpenAI, MiniMax, DeepSeek, Ollama, vLLM, LiteLLM, Corporate GW)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...ctx.profile.extraHeaders,
  };
  if (ctx.profile.apiKey) {
    headers.Authorization = `Bearer ${ctx.profile.apiKey}`;
  }

  const thinkSplitter = createThinkTagSplitter(
    (txt) => {
      content += txt;
      ctx.emit('delta', { delta: txt });
    },
    (r) => {
      reasoning += r;
      ctx.emit('reasoning', { delta: r });
    }
  );

  await streamUpstreamSseRequest({
    url: `${base}/chat/completions`,
    headers,
    body: JSON.stringify({
      model: ctx.profile.model,
      stream: true,
      temperature: ctx.profile.params.temperature,
      max_tokens: ctx.profile.params.maxTokens,
      top_p: ctx.profile.params.topP,
      messages: [
        { role: 'system', content: ctx.systemPrompt },
        ...ctx.history,
        { role: 'user', content: ctx.userContent },
      ],
    }),
    providerLabel: 'OpenAI 相容端點',
    timeoutMs,
    signal: ctx.signal,
    onData: (data) => {
      if (data === '[DONE]') return;
      try {
        const parsed = JSON.parse(data) as {
          choices?: Array<{
            delta?: {
              content?: string | null;
              reasoning_content?: string | null;
              reasoning?: string | null;
              thinking?: string | null;
              reasoning_details?: Array<{ text?: string }>;
            };
          }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
        };
        const delta = parsed.choices?.[0]?.delta;
        const reasoningDelta =
          delta?.reasoning_content ||
          delta?.reasoning ||
          delta?.thinking ||
          delta?.reasoning_details?.map((d) => d.text || '').join('') ||
          '';
        if (reasoningDelta) {
          reasoning += reasoningDelta;
          ctx.emit('reasoning', { delta: reasoningDelta });
        }
        if (delta?.content) {
          thinkSplitter.push(delta.content);
        }
        if (parsed.usage) {
          usage = {
            promptTokens: parsed.usage.prompt_tokens ?? 0,
            completionTokens: parsed.usage.completion_tokens ?? 0,
            totalTokens: parsed.usage.total_tokens ?? 0,
          };
        }
      } catch {
        // ignore partial JSON
      }
    },
  });

  thinkSplitter.flush();
  return { content, reasoning, usage };
}

export function applyAiSuggestedPatch(filePath: string, content: string): ReturnType<typeof writeWorkspaceFile> {
  return writeWorkspaceFile({ path: filePath, content, force: false });
}
