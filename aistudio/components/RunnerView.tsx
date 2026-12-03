'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  FolderOpen,
  History,
  Layers,
  Play,
  Plus,
  Send,
  ShieldAlert,
  Square,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  CommandPolicy,
  CommandPreset,
  CommandRunRecord,
  CommandSnippet,
  ScheduledTask,
} from '@/aistudio/lib/types';
import { formatDuration, OpsApiError, opsFetch } from './api-client';
import { useOps } from './OpsContext';

interface RunChunk {
  ts: number;
  stream: 'stdout' | 'stderr' | 'system';
  text: string;
}

interface TemplateVar {
  name: string;
  defaultValue: string;
}

function parseTemplateVarsClient(tpl: string): TemplateVar[] {
  const map = new Map<string, string>();
  const re = /\{\{([A-Z0-9_]+)(?::([^}]*))?\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tpl)) !== null) {
    if (!map.has(m[1])) map.set(m[1], m[2] ?? '');
  }
  return Array.from(map.entries()).map(([name, defaultValue]) => ({ name, defaultValue }));
}

function stripAnsi(text: string): string {
  return text.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
}

export function RunnerView() {
  const { pushToast, sendToAiChat, pendingCommandDraft, consumePendingCommandDraft } = useOps();

  const [tab, setTab] = useState<'terminal' | 'snippets' | 'schedules'>('terminal');
  const [commandInput, setCommandInput] = useState('echo "AI Studio Universal Ops Ready" && node -v && pwd');
  const [cwd, setCwd] = useState('');
  const [envOverride, setEnvOverride] = useState('');
  const [showEnvBox, setShowEnvBox] = useState(false);

  const [policy, setPolicy] = useState<CommandPolicy>('standard');
  const [presets, setPresets] = useState<CommandPreset[]>([]);
  const [history, setHistory] = useState<CommandRunRecord[]>([]);
  const [snippets, setSnippets] = useState<CommandSnippet[]>([]);
  const [schedules, setSchedules] = useState<ScheduledTask[]>([]);

  const [selectedRun, setSelectedRun] = useState<CommandRunRecord | null>(null);
  const [chunks, setChunks] = useState<RunChunk[]>([]);
  const [stdinText, setStdinText] = useState('');
  const [cmdHistoryIdx, setCmdHistoryIdx] = useState(-1);

  // Parameterized template modal
  const [templatePrompt, setTemplatePrompt] = useState<{
    label: string;
    command: string;
    vars: TemplateVar[];
    values: Record<string, string>;
  } | null>(null);

  // High-risk confirmation modal
  const [riskConfirm, setRiskConfirm] = useState<{
    command: string;
    reason: string;
    displayLabel?: string;
    params?: Record<string, string>;
  } | null>(null);

  // New snippet / schedule forms
  const [newSnippetName, setNewSnippetName] = useState('');
  const [newSnippetCmd, setNewSnippetCmd] = useState('');
  const [newSchedName, setNewSchedName] = useState('');
  const [newSchedCmd, setNewSchedCmd] = useState('');
  const [newSchedSec, setNewSchedSec] = useState('120');

  const terminalEndRef = useRef<HTMLDivElement | null>(null);
  const activeEventSource = useRef<EventSource | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const [runsData, snipsData, schedsData] = await Promise.all([
        opsFetch<{
          currentCwd: string;
          policy: CommandPolicy;
          presets: CommandPreset[];
          history: CommandRunRecord[];
        }>('/aistudio/api/runs'),
        opsFetch<{ snippets: CommandSnippet[] }>('/aistudio/api/snippets'),
        opsFetch<{ schedules: ScheduledTask[] }>('/aistudio/api/schedules'),
      ]);
      setCwd(runsData.currentCwd);
      setPolicy(runsData.policy);
      setPresets(runsData.presets);
      setHistory(runsData.history);
      setSnippets(snipsData.snippets);
      setSchedules(schedsData.schedules);
    } catch (err) {
      if (err instanceof OpsApiError && err.status !== 401) {
        pushToast('error', err.message);
      }
    }
  }, [pushToast]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadOverview();
    }, 0);
    return () => {
      clearTimeout(t);
      activeEventSource.current?.close();
    };
  }, [loadOverview]);

  // Consume cross-module prefill (e.g., from AI Chat code block or Files view)
  useEffect(() => {
    if (!pendingCommandDraft) return;
    const t = setTimeout(() => {
      const draft = consumePendingCommandDraft();
      if (draft) {
        setTab('terminal');
        if (draft.command) setCommandInput(draft.command);
        if (draft.cwd) setCwd(draft.cwd);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [pendingCommandDraft, consumePendingCommandDraft]);

  useEffect(() => {
    terminalEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chunks.length]);

  const attachToRunStream = useCallback(
    (runId: string) => {
      activeEventSource.current?.close();
      const es = new EventSource(`/aistudio/api/runs/${encodeURIComponent(runId)}/stream`);
      activeEventSource.current = es;

      es.addEventListener('init', (evt) => {
        try {
          const data = JSON.parse((evt as MessageEvent).data) as {
            record: CommandRunRecord;
            chunks: RunChunk[];
          };
          setSelectedRun(data.record);
          setChunks(data.chunks);
        } catch {
          // ignore
        }
      });

      es.addEventListener('chunk', (evt) => {
        try {
          const chunk = JSON.parse((evt as MessageEvent).data) as RunChunk;
          setChunks((prev) => [...prev.slice(-2500), chunk]);
        } catch {
          // ignore
        }
      });

      es.addEventListener('done', (evt) => {
        try {
          const data = JSON.parse((evt as MessageEvent).data) as { record: CommandRunRecord };
          setSelectedRun(data.record);
          if (data.record.cwdAfter) setCwd(data.record.cwdAfter);
          es.close();
          loadOverview();
        } catch {
          es.close();
        }
      });

      es.onerror = () => {
        es.close();
      };
    },
    [loadOverview]
  );

  const parseEnvInput = (): Record<string, string> | undefined => {
    const lines = envOverride
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && l.includes('='));
    if (lines.length === 0) return undefined;
    const out: Record<string, string> = {};
    for (const line of lines) {
      const idx = line.indexOf('=');
      out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
    return out;
  };

  const executeCommand = async (
    rawCmd: string,
    opts?: { displayLabel?: string; params?: Record<string, string>; confirmed?: boolean }
  ) => {
    const trimmed = rawCmd.trim();
    if (!trimmed) return;

    // Check for template variables if params not yet provided
    const vars = parseTemplateVarsClient(trimmed);
    if (vars.length > 0 && !opts?.params) {
      const defaults: Record<string, string> = {};
      for (const v of vars) defaults[v.name] = v.defaultValue;
      setTemplatePrompt({
        label: opts?.displayLabel || '參數化指令展開',
        command: trimmed,
        vars,
        values: defaults,
      });
      return;
    }

    try {
      const res = await opsFetch<{ run: CommandRunRecord }>('/aistudio/api/runs', {
        method: 'POST',
        body: JSON.stringify({
          command: trimmed,
          displayLabel: opts?.displayLabel,
          cwd: cwd || undefined,
          env: parseEnvInput(),
          params: opts?.params,
          confirmed: opts?.confirmed,
        }),
      });
      setTab('terminal');
      setSelectedRun(res.run);
      setChunks([]);
      attachToRunStream(res.run.id);
      loadOverview();
    } catch (err) {
      if (err instanceof OpsApiError && err.code === 'CONFIRMATION_REQUIRED') {
        setRiskConfirm({
          command: trimmed,
          reason: err.message,
          displayLabel: opts?.displayLabel,
          params: opts?.params,
        });
        return;
      }
      pushToast('error', err instanceof Error ? err.message : '無法啟動指令');
    }
  };

  const handleAbort = async (signal: 'SIGINT' | 'SIGTERM' | 'SIGKILL' = 'SIGTERM') => {
    if (!selectedRun) return;
    try {
      await opsFetch(`/aistudio/api/runs/${encodeURIComponent(selectedRun.id)}/abort`, {
        method: 'POST',
        body: JSON.stringify({ signal }),
      });
      pushToast('warn', `已發送 ${signal} 中止任務`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '中止任務失敗');
    }
  };

  const handleSendStdin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRun || !stdinText) return;
    try {
      await opsFetch(`/aistudio/api/runs/${encodeURIComponent(selectedRun.id)}/stdin`, {
        method: 'POST',
        body: JSON.stringify({ input: `${stdinText}\n` }),
      });
      setStdinText('');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '標準輸入送出失敗');
    }
  };

  const handleSelectHistory = async (run: CommandRunRecord) => {
    setTab('terminal');
    if (run.status === 'running') {
      attachToRunStream(run.id);
      return;
    }
    try {
      const data = await opsFetch<{ record: CommandRunRecord; chunks: RunChunk[] }>(
        `/aistudio/api/runs/${encodeURIComponent(run.id)}`
      );
      setSelectedRun(data.record);
      setChunks(data.chunks);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '讀取執行紀錄失敗');
    }
  };

  const handleDownloadLog = async (runId: string) => {
    try {
      const ticketRes = await opsFetch<{ ticket: string }>('/aistudio/api/auth/ticket', { method: 'POST' });
      const url = `/aistudio/api/runs/${encodeURIComponent(runId)}/log?ticket=${encodeURIComponent(ticketRes.ticket)}`;
      const a = document.createElement('a');
      a.href = url;
      a.download = `${runId}.log`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '無法下載日誌');
    }
  };

  const handleDiagnoseWithAi = () => {
    if (!selectedRun) return;
    const text = stripAnsi(chunks.map((c) => c.text).join('')).slice(-8000);
    sendToAiChat(
      {
        id: `run-${selectedRun.id}`,
        kind: 'run',
        title: selectedRun.displayLabel || selectedRun.command.slice(0, 48),
        subtitle: `Exit ${selectedRun.exitCode ?? 'running'} · ${formatDuration(selectedRun.durationMs)}`,
        content: `Command: ${selectedRun.command}\nCWD: ${selectedRun.cwd}\nExitCode: ${selectedRun.exitCode}\n\n--- Output ---\n${text}`,
      },
      selectedRun.exitCode === 0
        ? '請協助檢閱此指令輸出並指出有無需要注意的警告或優化空間。'
        : '此指令執行失敗，請協助定位錯誤原因並提供可直接驗證的修復指令。'
    );
  };

  const handleSaveSnippet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSnippetName.trim() || !newSnippetCmd.trim()) return;
    try {
      await opsFetch('/aistudio/api/snippets', {
        method: 'POST',
        body: JSON.stringify({
          name: newSnippetName.trim(),
          command: newSnippetCmd.trim(),
          category: 'custom',
          tags: ['custom'],
        }),
      });
      setNewSnippetName('');
      setNewSnippetCmd('');
      pushToast('success', '已儲存自訂指令範本');
      loadOverview();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '儲存範本失敗');
    }
  };

  const handleDeleteSnippet = async (id: string) => {
    await opsFetch(`/aistudio/api/snippets?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    pushToast('info', '已刪除範本');
    loadOverview();
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSchedName.trim() || !newSchedCmd.trim()) return;
    try {
      await opsFetch('/aistudio/api/schedules', {
        method: 'POST',
        body: JSON.stringify({
          name: newSchedName.trim(),
          command: newSchedCmd.trim(),
          intervalSec: Number(newSchedSec) || 120,
          enabled: true,
        }),
      });
      setNewSchedName('');
      setNewSchedCmd('');
      pushToast('success', '已建立排程任務');
      loadOverview();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '建立排程失敗');
    }
  };

  const handleToggleSchedule = async (task: ScheduledTask) => {
    await opsFetch('/aistudio/api/schedules', {
      method: 'POST',
      body: JSON.stringify({ ...task, enabled: !task.enabled }),
    });
    loadOverview();
  };

  const handleDeleteSchedule = async (id: string) => {
    await opsFetch(`/aistudio/api/schedules?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    loadOverview();
  };

  const handleKeyDownInput = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      executeCommand(commandInput);
      setCmdHistoryIdx(-1);
    } else if (e.key === 'ArrowUp' && history.length > 0) {
      e.preventDefault();
      const next = Math.min(cmdHistoryIdx + 1, history.length - 1);
      setCmdHistoryIdx(next);
      setCommandInput(history[next].command);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.max(cmdHistoryIdx - 1, -1);
      setCmdHistoryIdx(next);
      setCommandInput(next === -1 ? '' : history[next].command);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Sub-tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            指令中心與任務管理
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
            <span>安全策略：{policy}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">獨立行程群組隔離 · CWD 追蹤 · 超過 1 MB 自動磁碟溢寫</span>
          </div>
        </div>

        <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/90 text-xs w-fit">
          <button
            type="button"
            onClick={() => setTab('terminal')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'terminal'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            執行終端
          </button>
          <button
            type="button"
            onClick={() => setTab('snippets')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'snippets'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            範本與 Pipeline ({snippets.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('schedules')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'schedules'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            排程任務 ({schedules.length})
          </button>
        </div>
      </div>

      {/* Tab 1: Terminal Runner */}
      {tab === 'terminal' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left / Main Terminal Column */}
          <div className="xl:col-span-8 space-y-4 min-w-0">
            {/* Auto-discovered & Quick Presets */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  自動探索與快捷指令（點擊立即執行或填入參數）
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  {presets.length} Presets
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => executeCommand(p.command, { displayLabel: p.label })}
                    title={p.command}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 hover:border-blue-500/50 hover:text-blue-600 dark:hover:text-blue-400 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Command Input Bar */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-1.5 min-w-0">
                  <FolderOpen className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                  <span className="font-mono truncate" title={cwd}>
                    CWD: {cwd || '.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEnvBox((v) => !v)}
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {showEnvBox ? '隱藏環境變數覆寫' : '+ 臨時環境變數'}
                </button>
              </div>

              {showEnvBox && (
                <textarea
                  value={envOverride}
                  onChange={(e) => setEnvOverride(e.target.value)}
                  rows={2}
                  placeholder="每行一組 KEY=VALUE，例如：DEBUG=app:*"
                  aria-label="臨時環境變數"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              )}

              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-blue-600 dark:text-blue-400 select-none">
                    $
                  </span>
                  <input
                    type="text"
                    value={commandInput}
                    onChange={(e) => setCommandInput(e.target.value)}
                    onKeyDown={handleKeyDownInput}
                    placeholder="輸入 bash 指令（支援 Up/Down 歷史瀏覽與 {{VAR:default}} 變數）"
                    aria-label="Shell 指令輸入框"
                    className="w-full pl-7 pr-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => executeCommand(commandInput)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  執行指令
                </button>
              </div>
            </div>

            {/* Live Output Console */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-slate-950 text-slate-100 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-900 border-b border-slate-800 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Terminal className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <span className="font-mono text-slate-200 truncate">
                    {selectedRun ? selectedRun.displayLabel || selectedRun.command : '等待執行指令...'}
                  </span>
                  {selectedRun && (
                    <span
                      className={`font-mono text-[11px] shrink-0 ${
                        selectedRun.status === 'running'
                          ? 'text-blue-400'
                          : selectedRun.status === 'completed'
                            ? 'text-emerald-400'
                            : 'text-red-400'
                      }`}
                    >
                      · {selectedRun.status} ({selectedRun.exitCode ?? '...'} · {formatDuration(selectedRun.durationMs)})
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {selectedRun?.status === 'running' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleAbort('SIGTERM')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 text-[11px] font-medium cursor-pointer"
                      >
                        <Square className="w-3 h-3" />
                        中止
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAbort('SIGKILL')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-500/20 text-red-300 hover:bg-red-500/30 text-[11px] font-medium cursor-pointer"
                      >
                        強殺 -PID
                      </button>
                    </>
                  )}
                  {selectedRun && selectedRun.status !== 'running' && (
                    <>
                      <button
                        type="button"
                        onClick={handleDiagnoseWithAi}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600/25 text-blue-300 hover:bg-blue-600/40 text-[11px] font-medium cursor-pointer"
                      >
                        <Bot className="w-3 h-3" />
                        請 AI 診斷此輸出
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadLog(selectedRun.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 text-slate-300 hover:bg-slate-700 text-[11px] cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        完整日誌
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Parsed Summary Strip */}
              {selectedRun?.summary && (
                <div className="px-4 py-2 bg-slate-900/70 border-b border-slate-800/80 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono">
                  <span className="text-slate-400">摘要解析：{selectedRun.summary.parser}</span>
                  <span
                    className={
                      selectedRun.summary.status === 'pass'
                        ? 'text-emerald-400'
                        : selectedRun.summary.status === 'fail'
                          ? 'text-red-400'
                          : 'text-sky-400'
                    }
                  >
                    {selectedRun.summary.highlights.join(' · ')}
                  </span>
                </div>
              )}

              {/* Console Output Stream */}
              <div
                className="h-[340px] overflow-y-auto p-4 font-mono text-xs leading-5 whitespace-pre-wrap break-all"
                data-testid="runner-terminal-output"
              >
                {chunks.length === 0 ? (
                  <div className="text-slate-500">
                    尚未選取或執行任何指令。點擊上方快捷按鈕或於輸入框按下 Enter 開始即時串流。
                  </div>
                ) : (
                  chunks.map((c, idx) => (
                    <span
                      key={idx}
                      className={
                        c.stream === 'stderr'
                          ? 'text-amber-300'
                          : c.stream === 'system'
                            ? 'text-blue-400'
                            : 'text-slate-100'
                      }
                    >
                      {stripAnsi(c.text)}
                    </span>
                  ))
                )}
                <div ref={terminalEndRef} />
              </div>

              {/* Interactive Stdin Pipe (active only while running) */}
              {selectedRun?.status === 'running' && (
                <form
                  onSubmit={handleSendStdin}
                  className="flex items-center gap-2 px-3 py-2 bg-slate-900 border-t border-slate-800"
                >
                  <input
                    type="text"
                    value={stdinText}
                    onChange={(e) => setStdinText(e.target.value)}
                    placeholder="送出標準輸入 (stdin)，例如 y 後按 Enter..."
                    aria-label="標準輸入 stdin"
                    className="flex-1 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    送出
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Right Column: Persistent Execution History */}
          <aside className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] flex flex-col overflow-hidden max-h-[600px]">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <History className="w-3.5 h-3.5 text-slate-400" />
                執行歷史（跨重啟持久化）
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">{history.length} 筆</span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 overflow-y-auto flex-1">
              {history.map((run) => {
                const active = selectedRun?.id === run.id;
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => handleSelectHistory(run)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50/80 dark:bg-blue-500/10'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {run.displayLabel || run.command}
                      </span>
                      {run.status === 'completed' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : run.status === 'running' ? (
                        <Clock className="w-3.5 h-3.5 text-blue-500 shrink-0 animate-spin" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                      )}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      $ {run.command}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                      <span>exit {run.exitCode ?? '...'} · {formatDuration(run.durationMs)}</span>
                      <span>{new Date(run.startedAt).toLocaleTimeString('zh-TW', { hour12: false })}</span>
                    </div>
                  </button>
                );
              })}
              {history.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  尚無執行紀錄，試著執行上方任一快捷指令。
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Tab 2: Custom Snippets & Pipelines */}
      {tab === 'snippets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSaveSnippet}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4 space-y-3 h-fit"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              新增參數化指令範本
            </h2>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">範本名稱</label>
              <input
                type="text"
                required
                value={newSnippetName}
                onChange={(e) => setNewSnippetName(e.target.value)}
                placeholder="例如：查詢最近 Git 紀錄"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                指令內容（支援 {'{{VAR:default}}'} 插槽）
              </label>
              <textarea
                required
                rows={4}
                value={newSnippetCmd}
                onChange={(e) => setNewSnippetCmd(e.target.value)}
                placeholder={'git log -n {{LIMIT:10}} --grep="{{KEYWORD}}"'}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              儲存範本
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {snippets.map((snip) => (
              <div
                key={snip.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{snip.name}</span>
                    {snip.isPipeline && (
                      <span className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">
                        · Pipeline ({snip.steps?.length ?? 2} steps)
                      </span>
                    )}
                  </div>
                  {snip.description && <p className="text-xs text-slate-500 dark:text-slate-400">{snip.description}</p>}
                  <pre className="mt-2 rounded bg-slate-100 dark:bg-slate-950 px-3 py-2 font-mono text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto">
                    {snip.command}
                  </pre>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => executeCommand(snip.command, { displayLabel: snip.name })}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    執行
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSnippet(snip.id)}
                    aria-label={`刪除範本 ${snip.name}`}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Lightweight Scheduler */}
      {tab === 'schedules' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleCreateSchedule}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4 space-y-3 h-fit"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <CalendarClock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              新增輕量背景排程
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              僅於工作台運行期間生效，不更動主機系統 crontab。
            </p>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">排程名稱</label>
              <input
                type="text"
                required
                value={newSchedName}
                onChange={(e) => setNewSchedName(e.target.value)}
                placeholder="例如：每 2 分鐘檢查磁碟空間"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">執行指令</label>
              <input
                type="text"
                required
                value={newSchedCmd}
                onChange={(e) => setNewSchedCmd(e.target.value)}
                placeholder="df -h . | tail -n 1"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">間隔秒數（最低 15 秒）</label>
              <input
                type="number"
                min={15}
                max={86400}
                value={newSchedSec}
                onChange={(e) => setNewSchedSec(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs tabular-nums"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
            >
              建立並啟用排程
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {schedules.map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{s.name}</span>
                    <span className={`text-xs font-medium ${s.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                      · {s.enabled ? `啟用中 (每 ${s.intervalSec}s)` : '已停用'}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400 truncate">$ {s.command}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => executeCommand(s.command, { displayLabel: `[手動觸發] ${s.name}` })}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    立即執行
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleSchedule(s)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      s.enabled
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {s.enabled ? '暫停' : '啟用'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSchedule(s.id)}
                    aria-label={`刪除排程 ${s.name}`}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Parameterized Template Expansion Modal */}
      {templatePrompt && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{templatePrompt.label}</h3>
            <div className="space-y-3">
              {templatePrompt.vars.map((v) => (
                <div key={v.name}>
                  <label className="block text-xs font-mono text-slate-600 dark:text-slate-400 mb-1">
                    {v.name}
                  </label>
                  <input
                    type="text"
                    value={templatePrompt.values[v.name] ?? ''}
                    onChange={(e) =>
                      setTemplatePrompt((prev) =>
                        prev ? { ...prev, values: { ...prev.values, [v.name]: e.target.value } } : null
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
                  />
                </div>
              ))}
            </div>
            <div className="rounded-lg bg-slate-950 p-3 font-mono text-xs text-slate-200 overflow-x-auto">
              {templatePrompt.command.replace(/\{\{([A-Z0-9_]+)(?::([^}]*))?\}\}/g, (_, k: string, d?: string) =>
                templatePrompt.values[k] || d || ''
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTemplatePrompt(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const snap = templatePrompt;
                  setTemplatePrompt(null);
                  executeCommand(snap.command, { displayLabel: snap.label, params: snap.values });
                }}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
              >
                確認展開並執行
              </button>
            </div>
          </div>
        </div>
      )}

      {/* High-Risk Confirmation Dialog */}
      {riskConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-amber-500/40 bg-white dark:bg-[#0F1623] p-5 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">高風險指令二次確認</h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{riskConfirm.reason}</p>
              </div>
            </div>
            <pre className="rounded-lg bg-slate-950 p-3 font-mono text-xs text-amber-300 overflow-x-auto">
              {riskConfirm.command}
            </pre>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRiskConfirm(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const pending = riskConfirm;
                  setRiskConfirm(null);
                  executeCommand(pending.command, {
                    displayLabel: pending.displayLabel,
                    params: pending.params,
                    confirmed: true,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                確認風險並執行
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
