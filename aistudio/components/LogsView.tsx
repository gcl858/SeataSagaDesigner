'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Columns2,
  Pause,
  Play,
  RefreshCw,
  ScrollText,
  Search,
  Trash2,
} from 'lucide-react';
import type { LogSource } from '@/aistudio/lib/types';
import { formatBytes, opsFetch } from './api-client';
import { useOps } from './OpsContext';

type LogLevel = 'ALL' | 'ERROR' | 'WARN' | 'INFO';

function useLogStream(sourcePath: string | null, paused: boolean) {
  const [lines, setLines] = useState<string[]>([]);
  const [connected, setConnected] = useState(false);
  const bufferRef = useRef<string[]>([]);

  useEffect(() => {
    if (!sourcePath) {
      return;
    }

    const es = new EventSource(`/aistudio/api/logs/stream?path=${encodeURIComponent(sourcePath)}`);

    es.addEventListener('init', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as { lines: string[] };
        setLines(data.lines);
        setConnected(true);
      } catch {
        // ignore
      }
    });

    es.addEventListener('lines', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as { lines: string[] };
        if (paused) {
          bufferRef.current.push(...data.lines);
        } else {
          setLines((prev) => [...prev.slice(-2500), ...data.lines]);
        }
      } catch {
        // ignore
      }
    });

    es.onerror = () => setConnected(false);

    return () => {
      es.close();
      setConnected(false);
    };
  }, [sourcePath, paused]);

  useEffect(() => {
    if (!paused && bufferRef.current.length > 0) {
      const t = setTimeout(() => {
        const flushed = bufferRef.current;
        bufferRef.current = [];
        if (flushed.length > 0) {
          setLines((prev) => [...prev.slice(-2500), ...flushed]);
        }
      }, 0);
      return () => clearTimeout(t);
    }
  }, [paused]);

  return { lines: sourcePath ? lines : [], clear: () => setLines([]), connected: sourcePath ? connected : false };
}

export function LogsView() {
  const { sendToAiChat, pendingLogPath, consumePendingLogPath } = useOps();

  const [sources, setSources] = useState<LogSource[]>([]);
  const [primaryPath, setPrimaryPath] = useState<string | null>(null);
  const [secondaryPath, setSecondaryPath] = useState<string | null>(null);
  const [splitView, setSplitView] = useState(false);

  const [level, setLevel] = useState<LogLevel>('ALL');
  const [filterText, setFilterText] = useState('');
  const [paused, setPaused] = useState(false);

  const loadSources = useCallback(async () => {
    try {
      const res = await opsFetch<{ sources: LogSource[] }>('/aistudio/api/logs/sources');
      setSources(res.sources);
      if (!primaryPath && res.sources[0]) {
        setPrimaryPath(res.sources[0].path);
      }
      if (!secondaryPath && res.sources[1]) {
        setSecondaryPath(res.sources[1].path);
      }
    } catch {
      // ignore
    }
  }, [primaryPath, secondaryPath]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadSources();
    }, 0);
    return () => clearTimeout(t);
  }, [loadSources]);

  useEffect(() => {
    if (!pendingLogPath) return;
    const t = setTimeout(() => {
      const p = consumePendingLogPath();
      if (p) setPrimaryPath(p);
    }, 0);
    return () => clearTimeout(t);
  }, [pendingLogPath, consumePendingLogPath]);

  const primaryStream = useLogStream(primaryPath, paused);
  const secondaryStream = useLogStream(splitView ? secondaryPath : null, paused);

  const filterLines = useCallback(
    (rawLines: string[]) => {
      let regex: RegExp | null = null;
      if (filterText.trim()) {
        try {
          regex = new RegExp(filterText.trim(), 'i');
        } catch {
          regex = null;
        }
      }
      return rawLines.filter((line) => {
        if (level !== 'ALL') {
          if (level === 'ERROR' && !/\b(ERROR|FATAL|FAIL|EXCEPTION)\b/i.test(line)) return false;
          if (level === 'WARN' && !/\b(WARN|WARNING)\b/i.test(line)) return false;
          if (level === 'INFO' && !/\b(INFO)\b/i.test(line)) return false;
        }
        if (regex) return regex.test(line);
        if (filterText.trim()) return line.toLowerCase().includes(filterText.trim().toLowerCase());
        return true;
      });
    },
    [level, filterText]
  );

  const filteredPrimary = useMemo(() => filterLines(primaryStream.lines), [filterLines, primaryStream.lines]);
  const filteredSecondary = useMemo(() => filterLines(secondaryStream.lines), [filterLines, secondaryStream.lines]);

  const handleAnalyzeLogs = () => {
    const excerpt = filteredPrimary.slice(-80).join('\n');
    sendToAiChat(
      {
        id: `log-${Date.now()}`,
        kind: 'log',
        title: primaryPath || '即時日誌片段',
        subtitle: `等級 ${level} · ${filteredPrimary.length} 行`,
        content: excerpt || '(目前過濾條件下無日誌輸出)',
      },
      '請分析這段即時日誌內容，歸納主要異常模式與建議處理步驟。'
    );
  };

  const renderLogPane = (
    title: string,
    selectedPath: string | null,
    onChangePath: (p: string) => void,
    lines: string[],
    connected: boolean,
    onClear: () => void
  ) => (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-slate-950 text-slate-100 flex flex-col overflow-hidden min-h-[520px]">
      <div className="px-3.5 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${connected ? 'bg-emerald-500' : 'bg-slate-600'}`}
            aria-hidden="true"
          />
          <select
            value={selectedPath || ''}
            onChange={(e) => onChangePath(e.target.value)}
            aria-label={title}
            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-xs text-slate-200 max-w-[260px]"
          >
            {sources.map((s) => (
              <option key={s.id} value={s.path}>
                {s.name} ({formatBytes(s.size)})
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
          <span className="tabular-nums">{lines.length} lines</span>
          <button
            type="button"
            onClick={onClear}
            aria-label="清除畫面緩衝"
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 font-mono text-xs leading-5 space-y-0.5 max-h-[520px]">
        {lines.length === 0 ? (
          <div className="py-12 text-center text-slate-500">無符合篩選條件的日誌行</div>
        ) : (
          lines.map((line, i) => {
            const tone = /\b(ERROR|FATAL|FAIL|EXCEPTION)\b/i.test(line)
              ? 'text-red-300 bg-red-500/8'
              : /\b(WARN|WARNING)\b/i.test(line)
                ? 'text-amber-300 bg-amber-500/8'
                : 'text-slate-300';
            return (
              <div key={i} className={`px-1.5 py-0.5 rounded break-all ${tone}`}>
                {line}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            通用即時日誌中心
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
            <span>多來源 SSE 即時追蹤</span>
            <span aria-hidden="true">·</span>
            <span>等級過濾 · 正規表達式篩選 · 雙欄對照</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSplitView((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer ${
              splitView
                ? 'border-blue-500 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1623]'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            {splitView ? '單欄模式' : '並排對照'}
          </button>
          <button
            type="button"
            onClick={handleAnalyzeLogs}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5" />
            送往 AI 分析日誌
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-mono">
            {(['ALL', 'ERROR', 'WARN', 'INFO'] as LogLevel[]).map((lv) => (
              <button
                key={lv}
                type="button"
                onClick={() => setLevel(lv)}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  level === lv
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                {lv}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="關鍵字或 Regex 篩選..."
              aria-label="日誌篩選"
              className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs w-56"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
              paused
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {paused ? '恢復捲動' : '暫停串流'}
          </button>
          <button
            type="button"
            onClick={loadSources}
            aria-label="重新掃描日誌來源"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Stream Panes */}
      <div className={`grid grid-cols-1 ${splitView ? 'xl:grid-cols-2' : ''} gap-4`}>
        {renderLogPane(
          '主要日誌來源',
          primaryPath,
          setPrimaryPath,
          filteredPrimary,
          primaryStream.connected,
          primaryStream.clear
        )}
        {splitView &&
          renderLogPane(
            '對照日誌來源',
            secondaryPath,
            setSecondaryPath,
            filteredSecondary,
            secondaryStream.connected,
            secondaryStream.clear
          )}
      </div>

      {sources.length === 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
          <ScrollText className="w-6 h-6 text-slate-400" />
          目前工作區尚未偵測到日誌檔，您也可以在檔案管理中對任意 .log 檔案點擊「即時 Tail」。
        </div>
      )}
    </div>
  );
}
