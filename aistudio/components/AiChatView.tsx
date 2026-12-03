'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  FileCode2,
  KeyRound,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Pin,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AiContextAttachment,
  AiConversation,
  AiKeyMode,
  AiProfile,
  AiProviderType,
  AiToolMode,
} from '@/aistudio/lib/types';
import { formatDuration, opsFetch } from './api-client';
import { useOps } from './OpsContext';
import { SafeMarkdown } from './SafeMarkdown';

interface SystemPreset {
  id: string;
  name: string;
  prompt: string;
}

const TOOL_MODE_LABELS: Record<AiToolMode, { label: string; desc: string }> = {
  chat_only: { label: 'Chat Only', desc: '純對話（僅讀取手動附加內容）' },
  read_only: { label: 'Read-Only Assist', desc: '允許 AI 主動呼叫唯讀監控與查碼工具' },
  supervised_agent: { label: 'Supervised Agent', desc: '寫入或執行指令前強制暫停人工核准' },
};

const HISTORY_STORAGE_KEY = 'aistudio.ai.historyOpen';
const SELECTED_PROFILE_STORAGE_KEY = 'aistudio.ai.selectedProfileId';

export function AiChatView() {
  const {
    snapshot,
    pushToast,
    pendingAiDraft,
    consumePendingAiDraft,
    prefillCommand,
    openFileAt,
    aiActiveRuns,
    aiRunVersion,
    startAiChatRun,
    abortAiChatRun,
    approveAiChatTool,
    clearFinishedAiRuns,
  } = useOps();

  const [profiles, setProfiles] = useState<AiProfile[]>([]);
  const [vaultPersistent, setVaultPersistent] = useState(true);
  const [systemPresets, setSystemPresets] = useState<SystemPreset[]>([]);
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string>('');
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [toolMode, setToolMode] = useState<AiToolMode>('chat_only');
  const [systemPresetId, setSystemPresetId] = useState<string>('ops-debugger');
  const [redactionEnabled, setRedactionEnabled] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(true);

  const [promptInput, setPromptInput] = useState('');
  const [attachments, setAttachments] = useState<AiContextAttachment[]>([]);
  const [expandedReasoning, setExpandedReasoning] = useState<Record<string, boolean>>({});
  const [liveReasoningExpanded, setLiveReasoningExpanded] = useState(true);
  const [tickNow, setTickNow] = useState<number>(() => Date.now());

  // File picker popup
  const [filePickerOpen, setFilePickerOpen] = useState(false);
  const [fileSearch, setFileSearch] = useState('');
  const [fileResults, setFileResults] = useState<Array<{ path: string }>>([]);

  // Profile Config Modal
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<{
    id?: string;
    name: string;
    provider: AiProviderType;
    baseUrl: string;
    apiKey: string;
    apiKeyMode: AiKeyMode;
    model: string;
    extraHeadersJson: string;
    temperature: number;
    maxTokens: number;
    timeoutMs: number;
    isDefault: boolean;
  }>({
    name: '',
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    apiKeyMode: 'vault',
    model: 'gpt-4o-mini',
    extraHeadersJson: '{}',
    temperature: 0.3,
    maxTokens: 16384,
    timeoutMs: 0,
    isDefault: false,
  });
  const [testResult, setTestResult] = useState<{ ok: boolean; latencyMs: number; message: string } | null>(null);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [testingConn, setTestingConn] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const selectedProfileIdRef = useRef<string>('');
  const activeConvIdRef = useRef<string>('');

  useEffect(() => {
    selectedProfileIdRef.current = selectedProfileId;
  }, [selectedProfileId]);

  useEffect(() => {
    activeConvIdRef.current = activeConvId;
  }, [activeConvId]);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConvId) ?? conversations[0] ?? null,
    [conversations, activeConvId]
  );

  const activeDraft = activeConv ? aiActiveRuns[activeConv.id] ?? null : null;
  const isRunning = activeDraft?.status === 'running';

  // Restore saved history sidebar preference asynchronously
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(HISTORY_STORAGE_KEY);
        if (saved === 'false') setHistoryOpen(false);
      } catch {
        // ignore storage errors
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const toggleHistorySidebar = () => {
    setHistoryOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(HISTORY_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const selectProfile = useCallback((id: string) => {
    selectedProfileIdRef.current = id;
    setSelectedProfileId(id);
    try {
      if (id) window.localStorage.setItem(SELECTED_PROFILE_STORAGE_KEY, id);
    } catch {
      // ignore storage errors
    }
  }, []);

  const loadAll = useCallback(
    async (preferredProfileId?: string) => {
      try {
        const [profRes, convRes] = await Promise.all([
          opsFetch<{ profiles: AiProfile[]; systemPresets: SystemPreset[]; vaultPersistent?: boolean }>(
            '/aistudio/api/ai/profiles'
          ),
          opsFetch<{ conversations: AiConversation[] }>('/aistudio/api/ai/conversations'),
        ]);
        setProfiles(profRes.profiles);
        setVaultPersistent(profRes.vaultPersistent ?? true);
        setSystemPresets(profRes.systemPresets);
        setConversations(convRes.conversations);

        let savedProfile = '';
        try {
          savedProfile = window.localStorage.getItem(SELECTED_PROFILE_STORAGE_KEY) || '';
        } catch {
          // ignore
        }

        const pickValid = (candidate?: string) =>
          candidate && profRes.profiles.some((p) => p.id === candidate) ? candidate : '';

        const chosenProf =
          pickValid(preferredProfileId) ||
          pickValid(selectedProfileIdRef.current) ||
          pickValid(savedProfile) ||
          pickValid(convRes.conversations[0]?.profileId) ||
          (profRes.profiles.find((p) => p.isDefault) || profRes.profiles[0])?.id ||
          '';

        if (!activeConvIdRef.current && convRes.conversations[0]) {
          activeConvIdRef.current = convRes.conversations[0].id;
          setActiveConvId(convRes.conversations[0].id);
          setToolMode(convRes.conversations[0].toolMode || 'chat_only');
        }
        if (chosenProf) {
          selectProfile(chosenProf);
        }
      } catch {
        // ignore if unauthenticated
      }
    },
    [selectProfile]
  );

  // Reload conversations on mount and whenever any background AI run finishes/errors
  useEffect(() => {
    const t = setTimeout(() => {
      void loadAll().then(() => {
        clearFinishedAiRuns();
      });
    }, 0);
    return () => clearTimeout(t);
  }, [loadAll, aiRunVersion, clearFinishedAiRuns]);

  // Live 1s elapsed timer while reasoning/streaming
  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => {
      setTickNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunning]);

  // Consume incoming Context Bus attachment
  useEffect(() => {
    if (!pendingAiDraft) return;
    const t = setTimeout(() => {
      const draft = consumePendingAiDraft();
      if (!draft) return;
      if (draft.attachment) {
        setAttachments((prev) => [...prev.filter((a) => a.id !== draft.attachment!.id), draft.attachment!]);
      }
      if (draft.suggestedPrompt) {
        setPromptInput(draft.suggestedPrompt);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [pendingAiDraft, consumePendingAiDraft]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeConv?.messages.length, activeDraft?.content, activeDraft?.reasoning]);

  const handleNewConversation = async () => {
    try {
      const res = await opsFetch<{ conversation: AiConversation }>('/aistudio/api/ai/conversations', {
        method: 'POST',
        body: JSON.stringify({ profileId: selectedProfileId, toolMode }),
      });
      setConversations((prev) => [res.conversation, ...prev]);
      setActiveConvId(res.conversation.id);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '建立對話失敗');
    }
  };

  const handleTogglePin = async (conv: AiConversation) => {
    await opsFetch('/aistudio/api/ai/conversations', {
      method: 'PATCH',
      body: JSON.stringify({ id: conv.id, pinned: !conv.pinned }),
    });
    loadAll();
  };

  const handleDeleteConversation = async (id: string) => {
    await opsFetch(`/aistudio/api/ai/conversations?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (activeConvId === id) setActiveConvId('');
    loadAll();
  };

  const handleExportMarkdown = () => {
    if (!activeConv) return;
    const lines = [
      `# ${activeConv.title}`,
      '',
      ...activeConv.messages.flatMap((m) => [
        `## ${m.role === 'user' ? 'User' : `Assistant (${m.model || 'AI'})`}`,
        '',
        m.reasoning ? `<details><summary>推理過程</summary>\n\n${m.reasoning}\n\n</details>\n` : '',
        m.content,
        '',
      ]),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeConv.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAttachMonitorSnapshot = () => {
    if (!snapshot) return;
    const att: AiContextAttachment = {
      id: `mon-${Date.now()}`,
      kind: 'monitor',
      title: `主機即時監控快照 (${snapshot.hostname})`,
      subtitle: `CPU ${snapshot.cpuPct}% · Mem ${snapshot.memory.usedPct}%`,
      content: JSON.stringify(
        {
          memorySource: snapshot.memorySource,
          cpuPct: snapshot.cpuPct,
          loadAvg: snapshot.loadAvg,
          memoryUsedPct: snapshot.memory.usedPct,
          diskUsedPct: snapshot.disk.usedPct,
          activeRuns: snapshot.activeRuns,
        },
        null,
        2
      ),
    };
    setAttachments((prev) => [...prev, att]);
    pushToast('info', '已附加主機監控快照');
  };

  const handleSearchFilesForAttach = async (q: string) => {
    setFileSearch(q);
    try {
      const res = await opsFetch<{ matches: Array<{ path: string }> }>(
        `/aistudio/api/files/search?q=${encodeURIComponent(q || '.')}&mode=name`
      );
      setFileResults(res.matches.slice(0, 15));
    } catch {
      setFileResults([]);
    }
  };

  const handleAttachFile = async (relPath: string) => {
    try {
      const file = await opsFetch<{ path: string; name: string; content: string }>(
        `/aistudio/api/files/read?path=${encodeURIComponent(relPath)}`
      );
      setAttachments((prev) => [
        ...prev.filter((a) => a.path !== file.path),
        {
          id: `file-${file.path}`,
          kind: 'file',
          title: file.name,
          subtitle: file.path,
          path: file.path,
          content: file.content.slice(0, 14000),
        },
      ]);
      setFilePickerOpen(false);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '無法附加檔案');
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const prompt = promptInput.trim();
    if (!prompt || isRunning || !activeConv) return;

    const currentAttachments = attachments;
    const sysPreset = systemPresets.find((s) => s.id === systemPresetId);
    const chosenProfile = profiles.find((p) => p.id === (selectedProfileId || activeConv.profileId));

    setPromptInput('');
    setAttachments([]);
    setTickNow(Date.now());
    setLiveReasoningExpanded(true);

    // Delegate lifecycle to OpsProvider so switching tabs or navigating away never cancels generation
    void startAiChatRun({
      conversationId: activeConv.id,
      prompt,
      profileId: selectedProfileId || activeConv.profileId,
      toolMode,
      redactionEnabled,
      attachments: currentAttachments,
      systemPromptOverride: sysPreset?.prompt,
      modelLabel: chosenProfile?.model,
    });
  };

  const handleAbortStream = async () => {
    if (!activeDraft?.runId) return;
    await abortAiChatRun(activeDraft.runId);
  };

  const handleApproveTool = async (callId: string, approved: boolean) => {
    if (!activeDraft?.runId) return;
    await approveAiChatTool(activeDraft.runId, callId, approved);
  };

  // Profile Modal Actions
  const openEditProfile = (prof?: AiProfile) => {
    setTestResult(null);
    setFetchedModels([]);
    if (prof) {
      setEditingProfile({
        id: prof.id,
        name: prof.name,
        provider: prof.provider,
        baseUrl: prof.baseUrl,
        apiKey: '',
        apiKeyMode: prof.apiKeyMode,
        model: prof.model,
        extraHeadersJson: JSON.stringify(prof.extraHeaders ?? {}, null, 2),
        temperature: prof.params.temperature,
        maxTokens: prof.params.maxTokens,
        timeoutMs: prof.params.timeoutMs ?? 0,
        isDefault: Boolean(prof.isDefault),
      });
    } else {
      setEditingProfile({
        name: '自訂 OpenAI / Ollama 端點',
        provider: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:11434/v1',
        apiKey: '',
        apiKeyMode: 'vault',
        model: 'qwen2.5-coder:7b',
        extraHeadersJson: '{}',
        temperature: 0.3,
        maxTokens: 16384,
        timeoutMs: 0,
        isDefault: false,
      });
    }
    setProfileModalOpen(true);
  };

  const parseExtraHeaders = (): Record<string, string> => {
    try {
      const parsed = JSON.parse(editingProfile.extraHeadersJson || '{}') as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string') out[k] = v;
      }
      return out;
    } catch {
      return {};
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setTestResult(null);
    try {
      const res = await opsFetch<{ ok: boolean; latencyMs: number; message: string; models?: string[] }>(
        `/aistudio/api/ai/profiles/${encodeURIComponent(editingProfile.id || 'draft')}/test`,
        {
          method: 'POST',
          body: JSON.stringify({
            provider: editingProfile.provider,
            baseUrl: editingProfile.baseUrl,
            apiKey: editingProfile.apiKey || undefined,
            model: editingProfile.model,
            extraHeaders: parseExtraHeaders(),
          }),
        }
      );
      setTestResult(res);
      if (res.models && res.models.length > 0) {
        setFetchedModels(res.models);
      }
    } catch (err) {
      setTestResult({ ok: false, latencyMs: 0, message: err instanceof Error ? err.message : '測試失敗' });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await opsFetch<{ profile: AiProfile }>('/aistudio/api/ai/profiles', {
        method: 'POST',
        body: JSON.stringify({
          id: editingProfile.id,
          name: editingProfile.name,
          provider: editingProfile.provider,
          baseUrl: editingProfile.baseUrl,
          apiKey: editingProfile.apiKey || undefined,
          apiKeyMode: editingProfile.apiKeyMode,
          model: editingProfile.model,
          extraHeaders: parseExtraHeaders(),
          params: {
            temperature: editingProfile.temperature,
            maxTokens: editingProfile.maxTokens,
            timeoutMs:
              editingProfile.timeoutMs <= 0
                ? 0
                : Math.min(3600000, Math.max(5000, Math.trunc(editingProfile.timeoutMs))),
          },
          isDefault: editingProfile.isDefault,
        }),
      });
      selectProfile(res.profile.id);
      setProfileModalOpen(false);
      pushToast('success', `已儲存連線設定檔：${res.profile.name}`);
      await loadAll(res.profile.id);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '儲存設定檔失敗');
    }
  };

  const handleDeleteProfile = async (id: string) => {
    try {
      await opsFetch(`/aistudio/api/ai/profiles?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      setProfileModalOpen(false);
      pushToast('info', '已刪除自訂端點設定檔');
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '刪除端點失敗');
    }
  };

  const selectedProfile = profiles.find((p) => p.id === selectedProfileId) || profiles[0];

  const showOptimisticUser = Boolean(
    activeDraft?.optimisticUserMessage &&
      !activeConv?.messages.some(
        (m) =>
          m.role === 'user' &&
          m.content === activeDraft.optimisticUserMessage!.content &&
          Math.abs(Date.parse(m.createdAt) - Date.parse(activeDraft.optimisticUserMessage!.createdAt)) < 15000
      )
  );

  const liveElapsedMs = activeDraft?.startedAt ? Math.max(0, tickNow - activeDraft.startedAt) : 0;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            AI Chat 工程助手
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
            <span>自訂 API Key 與 Base URL</span>
            <span aria-hidden="true">·</span>
            <span>後端背景長連線串流（切換分頁不中斷 + SSRF 防護 + 憑證脫敏）</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedProfileId}
            onChange={(e) => selectProfile(e.target.value)}
            aria-label="選擇 AI 供應商連線設定檔"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1623] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 max-w-[240px]"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.model}){p.needsKeyReentry ? ' · 需重填金鑰' : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => openEditProfile(selectedProfile)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1623] text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            連線設定
          </button>
          <button
            type="button"
            onClick={() => openEditProfile(undefined)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            新增端點
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[600px]">
        {/* Left Conversation Sidebar (Collapsible) */}
        {historyOpen && (
          <aside
            data-testid="ai-history-sidebar"
            className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] flex flex-col overflow-hidden max-h-[660px]"
          >
            <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">對話紀錄</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleNewConversation}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-medium cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  新對話
                </button>
                <button
                  type="button"
                  onClick={toggleHistorySidebar}
                  aria-label="隱藏對話紀錄面板"
                  title="隱藏對話紀錄面板"
                  className="p-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <PanelLeftClose className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
              {conversations.map((c) => {
                const isAct = c.id === activeConv?.id;
                const convRunning = aiActiveRuns[c.id]?.status === 'running';
                return (
                  <div
                    key={c.id}
                    className={`group flex items-center justify-between gap-2 px-3 py-2.5 transition-colors ${
                      isAct ? 'bg-blue-50/90 dark:bg-blue-500/15' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveConvId(c.id);
                        setToolMode(c.toolMode || 'chat_only');
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {convRunning && (
                          <span
                            className="w-2 h-2 rounded-full bg-blue-500 animate-pulse shrink-0"
                            title="背景推理生成中"
                          />
                        )}
                        <span className="truncate">
                          {c.pinned ? '📌 ' : ''}
                          {c.title}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-400">
                        {convRunning ? '生成中...' : `${c.messages.length} 則訊息`}
                      </div>
                    </button>
                    <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTogglePin(c)}
                        aria-label={`置頂對話 ${c.title}`}
                        className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
                      >
                        <Pin className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteConversation(c.id)}
                        aria-label={`刪除對話 ${c.title}`}
                        className="p-1 rounded hover:bg-red-500/15 text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        )}

        {/* Right Chat Area */}
        <div
          data-testid="ai-chat-pane"
          className={`${
            historyOpen ? 'lg:col-span-9' : 'lg:col-span-12'
          } rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] flex flex-col overflow-hidden max-h-[660px] transition-all duration-200`}
        >
          {/* Safety & Mode Control Bar */}
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50/70 dark:bg-slate-900/50">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleHistorySidebar}
                aria-expanded={historyOpen}
                aria-label={historyOpen ? '隱藏對話紀錄' : '顯示對話紀錄'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {historyOpen ? (
                  <>
                    <PanelLeftClose className="w-3.5 h-3.5 text-slate-500" />
                    <span>隱藏紀錄</span>
                  </>
                ) : (
                  <>
                    <PanelLeftOpen className="w-3.5 h-3.5 text-blue-500" />
                    <span>顯示對話紀錄</span>
                  </>
                )}
              </button>

              {!historyOpen && (
                <button
                  type="button"
                  onClick={handleNewConversation}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  新對話
                </button>
              )}

              {/* 3-Tier Tool Authorization Mode */}
              <div className="flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-[11px]">
                {(['chat_only', 'read_only', 'supervised_agent'] as AiToolMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setToolMode(m)}
                    title={TOOL_MODE_LABELS[m].desc}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      toolMode === m
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {TOOL_MODE_LABELS[m].label}
                  </button>
                ))}
              </div>

              <select
                value={systemPresetId}
                onChange={(e) => setSystemPresetId(e.target.value)}
                aria-label="系統提示詞範本"
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]"
              >
                {systemPresets.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    角色：{sp.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={redactionEnabled}
                  onChange={(e) => setRedactionEnabled(e.target.checked)}
                />
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                出站憑證脫敏
              </label>
              <button
                type="button"
                onClick={handleExportMarkdown}
                className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                匯出 MD
              </button>
            </div>
          </div>

          {/* Messages Viewport */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5" data-testid="ai-chat-messages">
            {(!activeConv || activeConv.messages.length === 0) && !activeDraft && (
              <div className="py-12 text-center max-w-lg mx-auto space-y-3">
                <Bot className="w-9 h-9 mx-auto text-blue-600 dark:text-blue-400" />
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  跨模組工程診斷與多模型 AI 工作台
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  可直接使用內建本機維運分析引擎體驗串流、工具核准與程式碼動作，或點擊右上角「連線設定」接入您自訂的 OpenAI / Gemini / Anthropic / Ollama 端點。支援背景執行與超長推理時間不中斷。
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-2">
                  {[
                    '檢查目前系統資源與容器記憶體狀態',
                    '請說明如何安全地在既有專案免開新 Port 掛載 /aistudio',
                    '執行靜態檢查並驗證工作區狀態',
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => setPromptInput(sample)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500/50 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeConv?.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col gap-1.5 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono">
                  <span>{msg.role === 'user' ? '工程師' : msg.model || 'AI 助手'}</span>
                  {msg.durationMs ? <span>· {formatDuration(msg.durationMs)}</span> : null}
                  {msg.usage?.totalTokens ? <span className="tabular-nums">· {msg.usage.totalTokens} tokens</span> : null}
                  {msg.redactedCount ? (
                    <span className="text-emerald-500">· 已脫敏 {msg.redactedCount} 處</span>
                  ) : null}
                </div>

                {msg.role === 'user' ? (
                  <div className="max-w-2xl rounded-xl bg-blue-600 text-white px-4 py-3 text-sm space-y-2">
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pb-1 border-b border-blue-500/50 text-[11px] font-mono">
                        {msg.attachments.map((att) => (
                          <span key={att.id} className="bg-blue-700/70 rounded px-2 py-0.5">
                            [{att.kind}] {att.title}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  </div>
                ) : (
                  <div className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 p-4 space-y-3">
                    {msg.reasoning && (
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedReasoning((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                          }
                          aria-expanded={Boolean(expandedReasoning[msg.id])}
                          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {expandedReasoning[msg.id] ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                            推理與診斷過程
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {msg.reasoning.length} 字元
                          </span>
                        </button>
                        {expandedReasoning[msg.id] && (
                          <pre className="px-3 pb-2.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-pre-wrap max-h-96 overflow-y-auto">
                            {msg.reasoning}
                          </pre>
                        )}
                      </div>
                    )}

                    {msg.toolCalls && msg.toolCalls.length > 0 && (
                      <div className="space-y-1.5">
                        {msg.toolCalls.map((tc) => (
                          <div
                            key={tc.callId}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs flex items-center justify-between gap-2 bg-white dark:bg-slate-950/70"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Wrench className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                              <span className="font-mono font-medium">{tc.name}</span>
                              <span className="text-slate-500 truncate">{tc.summary}</span>
                            </div>
                            <span className="font-mono text-[11px] text-slate-400 shrink-0">{tc.status}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.content && (
                      <SafeMarkdown
                        content={msg.content}
                        onPrefillCommand={(cmd) => prefillCommand(cmd)}
                        onOpenFilePath={(p, line) => openFileAt(p, line)}
                      />
                    )}
                  </div>
                )}
              </div>
            ))}

            {/* Optimistic User Message (when user just submitted and conversation hasn't reloaded yet) */}
            {showOptimisticUser && activeDraft?.optimisticUserMessage && (
              <div className="flex flex-col gap-1.5 items-end">
                <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono">
                  <span>工程師</span>
                </div>
                <div className="max-w-2xl rounded-xl bg-blue-600 text-white px-4 py-3 text-sm space-y-2">
                  {activeDraft.optimisticUserMessage.attachments &&
                    activeDraft.optimisticUserMessage.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pb-1 border-b border-blue-500/50 text-[11px] font-mono">
                        {activeDraft.optimisticUserMessage.attachments.map((att) => (
                          <span key={att.id} className="bg-blue-700/70 rounded px-2 py-0.5">
                            [{att.kind}] {att.title}
                          </span>
                        ))}
                      </div>
                    )}
                  <div className="whitespace-pre-wrap">{activeDraft.optimisticUserMessage.content}</div>
                </div>
              </div>
            )}

            {/* Live Background Streaming Assistant Response */}
            {activeDraft && activeDraft.status === 'running' && (
              <div
                data-testid="ai-live-stream-card"
                className="w-full max-w-3xl rounded-xl border border-blue-500/35 bg-slate-50/70 dark:bg-slate-900/70 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-blue-600 dark:text-blue-400">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" aria-hidden="true" />
                    背景串流生成中 ({activeDraft.model || selectedProfile?.model})...
                  </span>
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                      <Clock className="w-3 h-3" />
                      已運行 {formatDuration(liveElapsedMs)}
                    </span>
                    {activeDraft.redactedCount > 0 && (
                      <span className="text-emerald-500">已脫敏 {activeDraft.redactedCount} 處</span>
                    )}
                  </div>
                </div>

                {activeDraft.reasoning ? (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/70 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setLiveReasoningExpanded((v) => !v)}
                      className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {liveReasoningExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        推理與診斷過程（即時串流中）
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {activeDraft.reasoning.length} 字元
                      </span>
                    </button>
                    {liveReasoningExpanded && (
                      <pre className="px-3 pb-2.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-pre-wrap max-h-80 overflow-y-auto">
                        {activeDraft.reasoning}
                      </pre>
                    )}
                  </div>
                ) : (
                  !activeDraft.content && (
                    <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                      正在等待模型深度思考或首個串流分片（背景長連線保持中，切換分頁不會中斷）...
                    </div>
                  )
                )}

                {activeDraft.toolCalls.map((tc) => (
                  <div
                    key={tc.callId}
                    className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                        工具請求：{tc.name}
                      </span>
                      <span className="font-mono text-[11px]">{tc.status}</span>
                    </div>
                    <pre className="rounded bg-slate-950 p-2 font-mono text-[11px] text-slate-200 overflow-x-auto">
                      {JSON.stringify(tc.args, null, 2)}
                    </pre>
                    {tc.requiresApproval && tc.status === 'pending' && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleApproveTool(tc.callId, true)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          核准執行
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApproveTool(tc.callId, false)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-medium cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          拒絕
                        </button>
                      </div>
                    )}
                    {tc.summary && <div className="text-[11px] text-slate-600 dark:text-slate-300">{tc.summary}</div>}
                  </div>
                ))}

                {activeDraft.content && (
                  <SafeMarkdown
                    content={activeDraft.content}
                    onPrefillCommand={(cmd) => prefillCommand(cmd)}
                    onOpenFilePath={(p, line) => openFileAt(p, line)}
                  />
                )}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Context Attachments & Prompt Composer */}
          <form
            onSubmit={handleSendMessage}
            className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2.5"
          >
            {/* Attached Context Chips */}
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {attachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-mono text-slate-700 dark:text-slate-300"
                  >
                    <Paperclip className="w-3 h-3 text-blue-500" />
                    {att.title}
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                      aria-label={`移除附件 ${att.title}`}
                      className="text-slate-400 hover:text-red-500 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFilePickerOpen((v) => !v);
                  handleSearchFilesForAttach('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5 text-blue-500" />
                附加檔案
              </button>
              <button
                type="button"
                onClick={handleAttachMonitorSnapshot}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5 text-emerald-500" />
                附加系統快照
              </button>
            </div>

            {filePickerOpen && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 space-y-2">
                <input
                  type="text"
                  value={fileSearch}
                  onChange={(e) => handleSearchFilesForAttach(e.target.value)}
                  placeholder="搜尋工作區檔名以附加至上下文..."
                  className="w-full rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs"
                />
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {fileResults.map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => handleAttachFile(f.path)}
                      className="w-full text-left px-2 py-1.5 font-mono text-xs hover:bg-slate-100 dark:hover:bg-slate-800 truncate cursor-pointer"
                    >
                      {f.path}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder="輸入維運問題、貼上錯誤日誌或要求產生指令（Enter 送出，Shift+Enter 換行）..."
                aria-label="AI 對話輸入框"
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-none"
              />
              {isRunning ? (
                <button
                  type="button"
                  onClick={handleAbortStream}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  停止生成
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!promptInput.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-45 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  送出
                </button>
              )}
            </div>
          </form>
        </div>
      </div>

      {/* Multi-Provider Custom Endpoint & API Key Configuration Modal */}
      {profileModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  AI 供應商與自訂端點設定（AES-256-GCM 加密儲存）
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                aria-label="關閉設定視窗"
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">設定檔名稱</label>
                <input
                  type="text"
                  required
                  value={editingProfile.name}
                  onChange={(e) => setEditingProfile((p) => ({ ...p, name: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">協議轉接器 (Provider)</label>
                <select
                  value={editingProfile.provider}
                  onChange={(e) => {
                    const nextProv = e.target.value as AiProviderType;
                    const defaultUrls: Record<AiProviderType, string> = {
                      'openai-compatible': 'https://api.openai.com/v1',
                      gemini: 'https://generativelanguage.googleapis.com/v1beta',
                      anthropic: 'https://api.anthropic.com/v1',
                      'local-analyzer': 'local://aistudio-ops-analyzer',
                    };
                    setEditingProfile((p) => ({
                      ...p,
                      provider: nextProv,
                      baseUrl: defaultUrls[nextProv],
                    }));
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="openai-compatible">OpenAI 相容 (OpenAI / vLLM / Ollama / LiteLLM)</option>
                  <option value="gemini">Google Gemini API</option>
                  <option value="anthropic">Anthropic Claude API</option>
                  <option value="local-analyzer">內建本機維運分析引擎</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                自訂 API Base URL（受 SSRF Guard 保護，封鎖雲端 Metadata 位址）
              </label>
              <input
                type="text"
                required
                value={editingProfile.baseUrl}
                onChange={(e) => setEditingProfile((p) => ({ ...p, baseUrl: e.target.value }))}
                placeholder="https://api.openai.com/v1 或 http://127.0.0.1:11434/v1"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  className="text-xs text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1"
                  title="寫入後僅顯示遮罩，留空可保留原金鑰或連接免金鑰 Ollama"
                >
                  <KeyRound className="w-3 h-3 shrink-0" />
                  <span className="truncate">API Key（Write-Only · 留空不變）</span>
                </label>
                <input
                  type="password"
                  value={editingProfile.apiKey}
                  onChange={(e) => setEditingProfile((p) => ({ ...p, apiKey: e.target.value }))}
                  placeholder="sk-... 或留空（免金鑰 Ollama）"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">金鑰存放模式</label>
                <select
                  value={editingProfile.apiKeyMode}
                  onChange={(e) => setEditingProfile((p) => ({ ...p, apiKeyMode: e.target.value as AiKeyMode }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="vault">後端加密 Vault (AES-256-GCM)</option>
                  <option value="session">純記憶體 Session（重啟銷毀）</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">預設模型名稱</label>
                <input
                  type="text"
                  required
                  value={editingProfile.model}
                  onChange={(e) => setEditingProfile((p) => ({ ...p, model: e.target.value }))}
                  list="aistudio-fetched-models"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
                />
                <datalist id="aistudio-fetched-models">
                  {fetchedModels.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testingConn}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 text-xs font-medium hover:bg-blue-500/20 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testingConn ? 'animate-spin' : ''}`} />
                  測試連線並拉取模型清單
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Temperature</label>
                <input
                  type="number"
                  min={0}
                  max={2}
                  step="any"
                  value={editingProfile.temperature}
                  onChange={(e) =>
                    setEditingProfile((p) => ({ ...p, temperature: Number(e.target.value) || 0 }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Max Tokens</label>
                <input
                  type="number"
                  min={64}
                  max={128000}
                  step={1}
                  value={editingProfile.maxTokens}
                  onChange={(e) =>
                    setEditingProfile((p) => ({ ...p, maxTokens: Math.max(64, Number(e.target.value) || 16384) }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label
                  className="block text-xs text-slate-600 dark:text-slate-400 mb-1"
                  title="設為 0 代表不設限，適合長推理模型"
                >
                  逾時限制 ms (0=無限制)
                </label>
                <input
                  type="number"
                  min={0}
                  max={3600000}
                  step={1}
                  value={editingProfile.timeoutMs}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setEditingProfile((p) => ({
                      ...p,
                      timeoutMs: Number.isFinite(v) ? Math.max(0, Math.min(3600000, Math.trunc(v))) : 0,
                    }));
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            {testResult && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-mono ${
                  testResult.ok
                    ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300'
                }`}
              >
                {testResult.message} ({testResult.latencyMs}ms)
              </div>
            )}

            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                自訂額外標頭 Extra Headers (JSON)
              </label>
              <textarea
                rows={2}
                value={editingProfile.extraHeadersJson}
                onChange={(e) => setEditingProfile((p) => ({ ...p, extraHeadersJson: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
              />
            </div>

            {!vaultPersistent && (
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed">
                未設定環境變數 <code className="font-mono">AISTUDIO_VAULT_KEY</code>：端點設定（名稱、Base URL、模型、參數）會永久保留，但儲存的 API Key 僅於此次伺服器進程期間有效，重啟後需重新輸入金鑰。
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingProfile.isDefault}
                    onChange={(e) => setEditingProfile((p) => ({ ...p, isDefault: e.target.checked }))}
                  />
                  設為預設設定檔
                </label>
                {editingProfile.id && editingProfile.id !== 'prof-local-analyzer' && (
                  <button
                    type="button"
                    onClick={() => handleDeleteProfile(editingProfile.id!)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-500/40 text-red-500 hover:bg-red-500/10 text-xs font-medium cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    刪除端點
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProfileModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                >
                  儲存設定檔
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
