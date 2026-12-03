'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type {
  AiContextAttachment,
  AiMessage,
  AiToolCallRecord,
  AiToolMode,
  AttachMode,
  CommandPolicy,
  DiscoveredStack,
  FilesMode,
  MonitorSnapshot,
  Role,
} from '@/aistudio/lib/types';
import { buildOpsHeaders, OpsApiError, opsFetch } from './api-client';

const HOST_DARK_MODE_STORAGE_KEY = 'seata_saga_dark_mode';
const IS_STATIC_EXPORT = process.env.NEXT_PUBLIC_IS_STATIC_EXPORT === 'true';

export type OpsModuleId = 'monitor' | 'commands' | 'files' | 'ai' | 'logs' | 'tools';

export interface WorkbenchMeta {
  projectName: string;
  mode: AttachMode;
  basePath: string;
  authEnforced: boolean;
  canClaimLock: boolean;
  authenticated: boolean;
  role: Role | null;
  security: {
    commandPolicy: CommandPolicy;
    filesMode: FilesMode;
    allowLocalAiEndpoints: boolean;
    enablePty: boolean;
  };
  workspace: {
    quickJumps: string[];
    stacks: DiscoveredStack[];
  };
}

export interface ToastItem {
  id: string;
  tone: 'info' | 'success' | 'warn' | 'error';
  message: string;
}

export interface ActiveAiDraft {
  runId: string;
  conversationId: string;
  model: string;
  startedAt: number;
  status: 'running' | 'completed' | 'aborted' | 'error';
  content: string;
  reasoning: string;
  toolCalls: AiToolCallRecord[];
  redactedCount: number;
  optimisticUserMessage?: AiMessage;
  errorMessage?: string;
}

export interface StartAiChatRunInput {
  conversationId: string;
  prompt: string;
  profileId?: string;
  toolMode?: AiToolMode;
  redactionEnabled?: boolean;
  attachments?: AiContextAttachment[];
  systemPromptOverride?: string;
  modelLabel?: string;
}

interface PendingAiDraft {
  attachment?: AiContextAttachment;
  suggestedPrompt?: string;
}

interface PendingCommandDraft {
  command: string;
  cwd?: string;
}

interface PendingFileJump {
  path: string;
  line?: number;
}

interface OpsContextValue {
  activeModule: OpsModuleId;
  setActiveModule: (mod: OpsModuleId) => void;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  meta: WorkbenchMeta | null;
  apiUnavailable: boolean;
  refreshMeta: () => Promise<void>;
  snapshot: MonitorSnapshot | null;
  sseConnected: boolean;
  toasts: ToastItem[];
  pushToast: (tone: ToastItem['tone'], message: string) => void;
  dismissToast: (id: string) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  // Persistent Background AI Chat Runs
  aiActiveRuns: Record<string, ActiveAiDraft>;
  aiRunVersion: number;
  startAiChatRun: (input: StartAiChatRunInput) => Promise<void>;
  abortAiChatRun: (runId: string) => Promise<void>;
  approveAiChatTool: (runId: string, callId: string, approved: boolean) => Promise<void>;
  clearFinishedAiRuns: () => void;
  // Cross-module Context Bus
  pendingAiDraft: PendingAiDraft | null;
  consumePendingAiDraft: () => PendingAiDraft | null;
  sendToAiChat: (attachment: AiContextAttachment, suggestedPrompt?: string) => void;
  pendingCommandDraft: PendingCommandDraft | null;
  consumePendingCommandDraft: () => PendingCommandDraft | null;
  prefillCommand: (command: string, cwd?: string) => void;
  pendingFileJump: PendingFileJump | null;
  consumePendingFileJump: () => PendingFileJump | null;
  openFileAt: (filePath: string, line?: number) => void;
  pendingLogPath: string | null;
  consumePendingLogPath: () => string | null;
  tailLogFile: (filePath: string) => void;
  pendingProbeUrl: string | null;
  consumePendingProbeUrl: () => string | null;
  openLocalProber: (url: string) => void;
}

const OpsContext = createContext<OpsContextValue | null>(null);

export function OpsProvider({ children }: { children: React.ReactNode }) {
  const [activeModule, setActiveModule] = useState<OpsModuleId>('monitor');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [themeHydrated, setThemeHydrated] = useState(false);
  const [meta, setMeta] = useState<WorkbenchMeta | null>(null);
  const [apiUnavailable, setApiUnavailable] = useState<boolean>(IS_STATIC_EXPORT);
  const [snapshot, setSnapshot] = useState<MonitorSnapshot | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [aiActiveRuns, setAiActiveRuns] = useState<Record<string, ActiveAiDraft>>({});
  const [aiRunVersion, setAiRunVersion] = useState(0);

  const [pendingAiDraft, setPendingAiDraft] = useState<PendingAiDraft | null>(null);
  const [pendingCommandDraft, setPendingCommandDraft] = useState<PendingCommandDraft | null>(null);
  const [pendingFileJump, setPendingFileJump] = useState<PendingFileJump | null>(null);
  const [pendingLogPath, setPendingLogPath] = useState<string | null>(null);
  const [pendingProbeUrl, setPendingProbeUrl] = useState<string | null>(null);

  const toastCounter = useRef(0);
  const activeModuleRef = useRef<OpsModuleId>('monitor');
  const subscribedRunsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    activeModuleRef.current = activeModule;
  }, [activeModule]);

  const pushToast = useCallback((tone: ToastItem['tone'], message: string) => {
    toastCounter.current += 1;
    const id = `toast-${toastCounter.current}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    setTimeout(
      () => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      },
      tone === 'error' || tone === 'warn' ? 6500 : 4200
    );
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Hydrate theme preference from host Seata Saga Designer localStorage if present
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = window.setTimeout(() => {
      try {
        const stored = window.localStorage.getItem(HOST_DARK_MODE_STORAGE_KEY);
        if (stored === '0' || stored === 'false') {
          setTheme('light');
        } else if (stored === '1' || stored === 'true') {
          setTheme('dark');
        }
      } catch {
        // ignore storage restrictions
      }
      setThemeHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!themeHydrated || typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(HOST_DARK_MODE_STORAGE_KEY, theme === 'dark' ? '1' : '0');
    } catch {
      // ignore storage restrictions
    }
  }, [theme, themeHydrated]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const refreshMeta = useCallback(async () => {
    if (IS_STATIC_EXPORT) {
      setApiUnavailable(true);
      return;
    }
    try {
      const data = await opsFetch<WorkbenchMeta>('/aistudio/api/meta');
      setApiUnavailable(false);
      setMeta(data);
      if (data.authEnforced && !data.authenticated) {
        setAuthModalOpen(true);
      }
    } catch (err) {
      if (err instanceof OpsApiError && err.status === 404) {
        setApiUnavailable(true);
      }
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void refreshMeta();
    }, 0);
    return () => clearTimeout(t);
  }, [refreshMeta]);

  const readAiSseResponse = useCallback(
    async (
      body: ReadableStream<Uint8Array>,
      initialConversationId: string,
      resetOnMeta: boolean
    ): Promise<{ runId: string; conversationId: string; terminalReached: boolean }> => {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'message';
      let resolvedRunId = '';
      let resolvedConvId = initialConversationId;
      let terminalReached = false;

      const processLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line) {
          currentEvent = 'message';
          return;
        }
        if (line.startsWith(':')) {
          // SSE heartbeat comment (e.g. ": keepalive")
          return;
        }
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
          return;
        }
        if (!line.startsWith('data:')) return;

        const rawJson = line.slice(5).trim();
        if (!rawJson) return;

        try {
          const payload = JSON.parse(rawJson) as Record<string, unknown>;
          if (currentEvent === 'meta') {
            resolvedRunId = String(payload.runId || resolvedRunId || '');
            resolvedConvId = String(payload.conversationId || resolvedConvId || initialConversationId);
            const redacted = Number(payload.redactedCount || 0);
            const startedAt = Number(payload.startedAt || Date.now());
            const model = String(payload.model || '');

            if (resolvedRunId) {
              subscribedRunsRef.current.add(resolvedRunId);
            }

            setAiActiveRuns((prev) => {
              const existing = prev[resolvedConvId];
              return {
                ...prev,
                [resolvedConvId]: {
                  runId: resolvedRunId || existing?.runId || '',
                  conversationId: resolvedConvId,
                  model: model || existing?.model || '',
                  startedAt,
                  status: 'running',
                  content: resetOnMeta ? '' : existing?.content || '',
                  reasoning: resetOnMeta ? '' : existing?.reasoning || '',
                  toolCalls: resetOnMeta ? [] : existing?.toolCalls || [],
                  redactedCount: redacted,
                  optimisticUserMessage: existing?.optimisticUserMessage,
                },
              };
            });

            if (redacted > 0 && !resetOnMeta) {
              pushToast('info', `已於出站前自動脫敏 ${redacted} 處敏感憑證`);
            }
          } else if (currentEvent === 'reasoning') {
            const delta = String(payload.delta || '');
            if (!delta) return;
            setAiActiveRuns((prev) => {
              const existing = prev[resolvedConvId];
              if (!existing) return prev;
              return {
                ...prev,
                [resolvedConvId]: {
                  ...existing,
                  reasoning: existing.reasoning + delta,
                },
              };
            });
          } else if (currentEvent === 'delta') {
            const delta = String(payload.delta || '');
            if (!delta) return;
            setAiActiveRuns((prev) => {
              const existing = prev[resolvedConvId];
              if (!existing) return prev;
              return {
                ...prev,
                [resolvedConvId]: {
                  ...existing,
                  content: existing.content + delta,
                },
              };
            });
          } else if (currentEvent === 'tool_req') {
            const tc = payload as unknown as AiToolCallRecord;
            setAiActiveRuns((prev) => {
              const existing = prev[resolvedConvId];
              if (!existing) return prev;
              if (existing.toolCalls.some((x) => x.callId === tc.callId)) return prev;
              return {
                ...prev,
                [resolvedConvId]: {
                  ...existing,
                  toolCalls: [...existing.toolCalls, tc],
                },
              };
            });
          } else if (currentEvent === 'tool_res') {
            const callId = String(payload.callId || '');
            setAiActiveRuns((prev) => {
              const existing = prev[resolvedConvId];
              if (!existing) return prev;
              return {
                ...prev,
                [resolvedConvId]: {
                  ...existing,
                  toolCalls: existing.toolCalls.map((tc) =>
                    tc.callId === callId
                      ? {
                          ...tc,
                          status: (payload.status as AiToolCallRecord['status']) || 'completed',
                          summary: String(payload.summary || tc.summary || ''),
                          output: typeof payload.output === 'string' ? payload.output : tc.output,
                        }
                      : tc
                  ),
                },
              };
            });
          } else if (currentEvent === 'error') {
            terminalReached = true;
            const code = String(payload.code || 'UPSTREAM_ERROR');
            const msg = String(payload.message || 'AI 回應異常');
            setAiActiveRuns((prev) => {
              const existing = prev[resolvedConvId];
              if (!existing) return prev;
              return {
                ...prev,
                [resolvedConvId]: {
                  ...existing,
                  status: code === 'ABORTED' ? 'aborted' : 'error',
                  errorMessage: msg,
                },
              };
            });
            setAiRunVersion((v) => v + 1);
            if (code !== 'ABORTED') {
              pushToast('error', msg);
            }
          } else if (currentEvent === 'done') {
            terminalReached = true;
            setAiActiveRuns((prev) => {
              const existing = prev[resolvedConvId];
              if (!existing) return prev;
              return {
                ...prev,
                [resolvedConvId]: {
                  ...existing,
                  status: 'completed',
                },
              };
            });
            setAiRunVersion((v) => v + 1);
            if (activeModuleRef.current !== 'ai') {
              pushToast('success', 'AI 對話回應已於背景生成完成，可切換回 AI Chat 查看');
            }
          }
        } catch {
          // ignore malformed JSON
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const rawLine of lines) {
          processLine(rawLine);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        processLine(buffer);
      }

      return { runId: resolvedRunId, conversationId: resolvedConvId, terminalReached };
    },
    [pushToast]
  );

  const subscribeExistingAiRun = useCallback(
    async (run: {
      runId: string;
      conversationId: string;
      model: string;
      startedAt: number;
      reasoning: string;
      content: string;
      toolCalls: AiToolCallRecord[];
      redactedCount: number;
    }) => {
      if (subscribedRunsRef.current.has(run.runId)) return;
      subscribedRunsRef.current.add(run.runId);

      setAiActiveRuns((prev) => ({
        ...prev,
        [run.conversationId]: prev[run.conversationId] ?? {
          runId: run.runId,
          conversationId: run.conversationId,
          model: run.model,
          startedAt: run.startedAt,
          status: 'running',
          content: run.content,
          reasoning: run.reasoning,
          toolCalls: run.toolCalls,
          redactedCount: run.redactedCount,
        },
      }));

      try {
        const res = await fetch(`/aistudio/api/ai/chat/${encodeURIComponent(run.runId)}/stream`, {
          credentials: 'same-origin',
          headers: buildOpsHeaders(),
        });
        if (!res.ok || !res.body) {
          subscribedRunsRef.current.delete(run.runId);
          return;
        }
        const result = await readAiSseResponse(res.body, run.conversationId, true);
        if (!result.terminalReached) {
          subscribedRunsRef.current.delete(run.runId);
        }
      } catch {
        subscribedRunsRef.current.delete(run.runId);
      }
    },
    [readAiSseResponse]
  );

  const syncActiveAiRuns = useCallback(async () => {
    try {
      const data = await opsFetch<{
        runs: Array<{
          runId: string;
          conversationId: string;
          model: string;
          startedAt: number;
          reasoning: string;
          content: string;
          toolCalls: AiToolCallRecord[];
          redactedCount: number;
        }>;
      }>('/aistudio/api/ai/runs/active');
      for (const run of data.runs) {
        if (!subscribedRunsRef.current.has(run.runId)) {
          void subscribeExistingAiRun(run);
        }
      }
    } catch {
      // ignore if unauthenticated or transient
    }
  }, [subscribeExistingAiRun]);

  // Auto-discover & reconnect to any background AI runs after page reload / auth ready
  useEffect(() => {
    if (apiUnavailable) return;
    const t = setTimeout(() => {
      void syncActiveAiRuns();
    }, 0);
    return () => clearTimeout(t);
  }, [apiUnavailable, meta?.authenticated, syncActiveAiRuns]);

  const startAiChatRun = useCallback(
    async (input: StartAiChatRunInput) => {
      const optimisticUser: AiMessage = {
        id: `opt-${Date.now()}`,
        role: 'user',
        content: input.prompt,
        attachments: input.attachments,
        createdAt: new Date().toISOString(),
      };

      const pendingId = `pending_${Date.now()}`;
      setAiActiveRuns((prev) => ({
        ...prev,
        [input.conversationId]: {
          runId: pendingId,
          conversationId: input.conversationId,
          model: input.modelLabel || 'AI',
          startedAt: Date.now(),
          status: 'running',
          content: '',
          reasoning: '',
          toolCalls: [],
          redactedCount: 0,
          optimisticUserMessage: optimisticUser,
        },
      }));

      try {
        const res = await fetch('/aistudio/api/ai/chat/stream', {
          method: 'POST',
          credentials: 'same-origin',
          headers: buildOpsHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            conversationId: input.conversationId,
            prompt: input.prompt,
            profileId: input.profileId,
            toolMode: input.toolMode,
            redactionEnabled: input.redactionEnabled,
            attachments: input.attachments,
            systemPromptOverride: input.systemPromptOverride,
          }),
        });

        if (!res.ok || !res.body) {
          throw new Error(`串流連線失敗 (HTTP ${res.status})`);
        }

        const result = await readAiSseResponse(res.body, input.conversationId, false);
        if (!result.terminalReached) {
          // Stream transport closed before completion (e.g. idle proxy drop): re-attach via active run discovery
          if (result.runId) subscribedRunsRef.current.delete(result.runId);
          setTimeout(() => {
            void syncActiveAiRuns();
          }, 800);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : '發送訊息失敗';
        setAiActiveRuns((prev) => {
          const existing = prev[input.conversationId];
          if (!existing) return prev;
          return {
            ...prev,
            [input.conversationId]: {
              ...existing,
              status: 'error',
              errorMessage: message,
            },
          };
        });
        setAiRunVersion((v) => v + 1);
        pushToast('error', message);
      }
    },
    [pushToast, readAiSseResponse, syncActiveAiRuns]
  );

  const abortAiChatRun = useCallback(
    async (runId: string) => {
      if (!runId || runId.startsWith('pending_')) return;
      await opsFetch(`/aistudio/api/ai/chat/${encodeURIComponent(runId)}/abort`, { method: 'POST' });
      pushToast('warn', '已中止 AI 生成');
    },
    [pushToast]
  );

  const approveAiChatTool = useCallback(
    async (runId: string, callId: string, approved: boolean) => {
      try {
        await opsFetch(`/aistudio/api/ai/chat/${encodeURIComponent(runId)}/approve`, {
          method: 'POST',
          body: JSON.stringify({ callId, approved }),
        });
        pushToast(approved ? 'success' : 'info', approved ? '已核准執行提案工具' : '已拒絕此工具請求');
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : '核准操作失敗');
      }
    },
    [pushToast]
  );

  const clearFinishedAiRuns = useCallback(() => {
    setAiActiveRuns((prev) => {
      let changed = false;
      const next: Record<string, ActiveAiDraft> = {};
      for (const [convId, draft] of Object.entries(prev)) {
        if (draft.status === 'running') {
          next[convId] = draft;
        } else {
          changed = true;
          if (draft.runId) subscribedRunsRef.current.delete(draft.runId);
        }
      }
      return changed ? next : prev;
    });
  }, []);

  // Connect live Monitor SSE stream
  useEffect(() => {
    if (apiUnavailable) return;
    let es: EventSource | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;

    const loadSnapshotOnce = async () => {
      try {
        const data = await opsFetch<MonitorSnapshot>('/aistudio/api/monitor/snapshot');
        setSnapshot(data);
      } catch {
        // ignore if unauthenticated
      }
    };

    loadSnapshotOnce();

    if (typeof EventSource !== 'undefined') {
      es = new EventSource('/aistudio/api/monitor/stream');
      es.addEventListener('snapshot', (evt) => {
        try {
          const data = JSON.parse((evt as MessageEvent).data) as MonitorSnapshot;
          setSnapshot(data);
          setSseConnected(true);
        } catch {
          // ignore
        }
      });
      es.addEventListener('tick', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as { snapshot: MonitorSnapshot };
          setSnapshot(payload.snapshot);
          setSseConnected(true);
        } catch {
          // ignore
        }
      });
      es.onerror = () => {
        setSseConnected(false);
      };
    } else {
      fallbackTimer = setInterval(loadSnapshotOnce, 3000);
    }

    return () => {
      es?.close();
      if (fallbackTimer) clearInterval(fallbackTimer);
    };
  }, [apiUnavailable, meta?.authenticated]);

  // Global keyboard shortcuts (Ctrl+K / Cmd+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Context Bus dispatchers
  const sendToAiChat = useCallback((attachment: AiContextAttachment, suggestedPrompt?: string) => {
    setPendingAiDraft({ attachment, suggestedPrompt });
    setActiveModule('ai');
    pushToast('info', `已附加「${attachment.title}」至 AI Chat 上下文`);
  }, [pushToast]);

  const consumePendingAiDraft = useCallback(() => {
    const current = pendingAiDraft;
    if (current) setPendingAiDraft(null);
    return current;
  }, [pendingAiDraft]);

  const prefillCommand = useCallback((command: string, cwd?: string) => {
    setPendingCommandDraft({ command, cwd });
    setActiveModule('commands');
    pushToast('info', '已將指令填入執行台（尚未自動執行）');
  }, [pushToast]);

  const consumePendingCommandDraft = useCallback(() => {
    const current = pendingCommandDraft;
    if (current) setPendingCommandDraft(null);
    return current;
  }, [pendingCommandDraft]);

  const openFileAt = useCallback((filePath: string, line?: number) => {
    setPendingFileJump({ path: filePath, line });
    setActiveModule('files');
  }, []);

  const consumePendingFileJump = useCallback(() => {
    const current = pendingFileJump;
    if (current) setPendingFileJump(null);
    return current;
  }, [pendingFileJump]);

  const tailLogFile = useCallback((filePath: string) => {
    setPendingLogPath(filePath);
    setActiveModule('logs');
    pushToast('info', `已切換至即時日誌追蹤：${filePath}`);
  }, [pushToast]);

  const consumePendingLogPath = useCallback(() => {
    const current = pendingLogPath;
    if (current) setPendingLogPath(null);
    return current;
  }, [pendingLogPath]);

  const openLocalProber = useCallback((url: string) => {
    setPendingProbeUrl(url);
    setActiveModule('tools');
  }, []);

  const consumePendingProbeUrl = useCallback(() => {
    const current = pendingProbeUrl;
    if (current) setPendingProbeUrl(null);
    return current;
  }, [pendingProbeUrl]);

  return (
    <OpsContext.Provider
      value={{
        activeModule,
        setActiveModule,
        theme,
        toggleTheme,
        meta,
        apiUnavailable,
        refreshMeta,
        snapshot,
        sseConnected,
        toasts,
        pushToast,
        dismissToast,
        commandPaletteOpen,
        setCommandPaletteOpen,
        authModalOpen,
        setAuthModalOpen,
        aiActiveRuns,
        aiRunVersion,
        startAiChatRun,
        abortAiChatRun,
        approveAiChatTool,
        clearFinishedAiRuns,
        pendingAiDraft,
        consumePendingAiDraft,
        sendToAiChat,
        pendingCommandDraft,
        consumePendingCommandDraft,
        prefillCommand,
        pendingFileJump,
        consumePendingFileJump,
        openFileAt,
        pendingLogPath,
        consumePendingLogPath,
        tailLogFile,
        pendingProbeUrl,
        consumePendingProbeUrl,
        openLocalProber,
      }}
    >
      {children}
    </OpsContext.Provider>
  );
}

export function useOps(): OpsContextValue {
  const ctx = useContext(OpsContext);
  if (!ctx) throw new Error('useOps must be used inside OpsProvider');
  return ctx;
}
