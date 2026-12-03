'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  Bot,
  Cpu,
  HardDrive,
  Network,
  Radio,
  RefreshCw,
  RotateCw,
  Search,
  Server,
  Shield,
  Square,
  Terminal,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ListeningPortInfo, ProcessInfo } from '@/aistudio/lib/types';
import { formatBytes, formatUptime, OpsApiError, opsFetch } from './api-client';
import { useOps } from './OpsContext';

type TimeWindow = '1m' | '5m' | '15m';
type SubTab = 'processes' | 'ports' | 'services';

export function MonitorView() {
  const { snapshot, sseConnected, pushToast, sendToAiChat, openLocalProber, setActiveModule } = useOps();
  const [timeWindow, setTimeWindow] = useState<TimeWindow>('5m');
  const [chartMode, setChartMode] = useState<'compute' | 'network'>('compute');
  const [subTab, setSubTab] = useState<SubTab>('processes');

  const [processes, setProcesses] = useState<ProcessInfo[]>([]);
  const [ports, setPorts] = useState<ListeningPortInfo[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [procQuery, setProcQuery] = useState('');
  const [workspaceOnly, setWorkspaceOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'cpuPct' | 'rssKB' | 'pid'>('cpuPct');

  const fetchTables = useCallback(async () => {
    setLoadingList(true);
    try {
      const [procRes, portRes] = await Promise.all([
        opsFetch<{ processes: ProcessInfo[] }>('/aistudio/api/monitor/processes'),
        opsFetch<{ ports: ListeningPortInfo[] }>('/aistudio/api/monitor/ports'),
      ]);
      setProcesses(procRes.processes);
      setPorts(portRes.ports);
    } catch (err) {
      if (err instanceof OpsApiError && err.status !== 401) {
        pushToast('error', err.message);
      }
    } finally {
      setLoadingList(false);
    }
  }, [pushToast]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchTables();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchTables]);

  const chartData = useMemo(() => {
    const all = snapshot?.history ?? [];
    const maxPoints = timeWindow === '1m' ? 30 : timeWindow === '5m' ? 90 : 180;
    return all.slice(-maxPoints);
  }, [snapshot?.history, timeWindow]);

  const filteredProcesses = useMemo(() => {
    const q = procQuery.trim().toLowerCase();
    return processes
      .filter((p) => {
        if (workspaceOnly && !p.isWorkspaceRelated) return false;
        if (!q) return true;
        return (
          String(p.pid).includes(q) ||
          p.command.toLowerCase().includes(q) ||
          p.user.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'pid') return a.pid - b.pid;
        if (sortBy === 'rssKB') return b.rssKB - a.rssKB;
        return b.cpuPct - a.cpuPct;
      })
      .slice(0, 60);
  }, [processes, procQuery, workspaceOnly, sortBy]);

  const handleSignal = async (proc: ProcessInfo, signal: 'SIGTERM' | 'SIGKILL') => {
    try {
      await opsFetch(`/aistudio/api/monitor/processes/${proc.pid}/signal`, {
        method: 'POST',
        body: JSON.stringify({ signal }),
      });
      pushToast('success', `已向 PID ${proc.pid} 發送 ${signal}`);
      fetchTables();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '發送訊號失敗');
    }
  };

  const handleServiceAction = async (name: string, action: 'start' | 'stop' | 'restart') => {
    try {
      await opsFetch(`/aistudio/api/services/${encodeURIComponent(name)}/${action}`, {
        method: 'POST',
      });
      pushToast('success', `服務 ${name} 已執行 ${action}`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '服務控制失敗');
    }
  };

  const handleSendSnapshotToAi = () => {
    if (!snapshot) return;
    const summaryObj = {
      hostname: snapshot.hostname,
      platform: snapshot.platform,
      memorySource: snapshot.memorySource,
      cpuPct: snapshot.cpuPct,
      loadAvg: snapshot.loadAvg,
      memoryUsed: formatBytes(snapshot.memory.usedBytes),
      memoryTotal: formatBytes(snapshot.memory.totalBytes),
      memoryUsedPct: snapshot.memory.usedPct,
      diskUsedPct: snapshot.disk.usedPct,
      topProcesses: processes.slice(0, 8).map((p) => ({
        pid: p.pid,
        cpuPct: p.cpuPct,
        rssMB: Math.round(p.rssKB / 1024),
        cmd: p.command.slice(0, 80),
      })),
      listeningPorts: ports.slice(0, 10),
    };
    sendToAiChat(
      {
        id: `snap-${Date.now()}`,
        kind: 'monitor',
        title: `主機監控快照 (${snapshot.hostname})`,
        subtitle: `CPU ${snapshot.cpuPct}% · Mem ${snapshot.memory.usedPct}%`,
        content: JSON.stringify(summaryObj, null, 2),
      },
      '請分析這份系統資源與行程快照，指出潛在的記憶體、CPU 或埠號風險並提供排查建議。'
    );
  };

  return (
    <div className="space-y-6">
      {/* Operational Overview Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            系統監控與進程總覽
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
              <span
                className={`w-2 h-2 rounded-full ${sseConnected ? 'bg-emerald-500' : 'bg-amber-500'}`}
                aria-hidden="true"
              />
              {sseConnected ? 'SSE 即時串流連線中' : '重新同步中'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{snapshot?.hostname ?? 'localhost'}</span>
            <span aria-hidden="true">·</span>
            <span>{snapshot?.memorySource ?? 'Container / Host'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Node {snapshot?.nodeVersion ?? 'v20'} · Uptime {formatUptime(snapshot?.uptimeSec ?? 0)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveModule('commands')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
            開啟指令台
          </button>
          <button
            type="button"
            onClick={handleSendSnapshotToAi}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5" />
            送往 AI 診斷快照
          </button>
        </div>
      </div>

      {/* Threshold Alerts Banner (only visible when real threshold triggered) */}
      {snapshot && snapshot.alerts.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{snapshot.alerts.map((a) => a.message).join('；')}</span>
          </div>
          <button
            type="button"
            onClick={handleSendSnapshotToAi}
            className="text-xs font-medium text-amber-900 dark:text-amber-100 underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            立即分析異常
          </button>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* CPU */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium">CPU 處理器負載</span>
            <Cpu className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
              {snapshot ? `${snapshot.cpuPct.toFixed(1)}%` : '--'}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {snapshot?.cpuCores ?? '-'} Cores
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
              style={{ width: `${Math.min(100, snapshot?.cpuPct ?? 0)}%` }}
            />
          </div>
          <div className="mt-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Load {snapshot ? snapshot.loadAvg.join(' / ') : '- / - / -'}
          </div>
        </div>

        {/* Memory */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium">記憶體用量</span>
            <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
              {snapshot ? `${snapshot.memory.usedPct.toFixed(1)}%` : '--'}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
              {snapshot ? `${formatBytes(snapshot.memory.usedBytes)} / ${formatBytes(snapshot.memory.totalBytes)}` : '--'}
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                (snapshot?.memory.usedPct ?? 0) >= 85
                  ? 'bg-red-500'
                  : (snapshot?.memory.usedPct ?? 0) >= 75
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.min(100, snapshot?.memory.usedPct ?? 0)}%` }}
            />
          </div>
          <div className="mt-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Node RSS {snapshot ? formatBytes(snapshot.memory.processRssBytes) : '--'} · {snapshot?.memorySource ?? 'OS'}
          </div>
        </div>

        {/* Disk */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium">工作區磁碟空間</span>
            <HardDrive className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
              {snapshot ? `${snapshot.disk.usedPct.toFixed(1)}%` : '--'}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              剩餘 {snapshot ? formatBytes(snapshot.disk.freeBytes) : '--'}
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                (snapshot?.disk.usedPct ?? 0) >= 85 ? 'bg-amber-500' : 'bg-indigo-500'
              }`}
              style={{ width: `${Math.min(100, snapshot?.disk.usedPct ?? 0)}%` }}
            />
          </div>
          <div className="mt-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
            總容量 {snapshot ? formatBytes(snapshot.disk.totalBytes) : '--'}
          </div>
        </div>

        {/* Network & Active Jobs */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium">網路吞吐與執行中任務</span>
            <Network className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
              {snapshot ? `${snapshot.network.rxKBps.toFixed(1)}` : '0.0'}
              <span className="text-xs font-normal text-slate-500 ml-1">KB/s</span>
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              TX {snapshot ? snapshot.network.txKBps.toFixed(1) : '0.0'} KB/s
            </span>
          </div>
          <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800/80 pt-2">
            <span>背景執行任務</span>
            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {snapshot?.activeRuns ?? 0} Running
            </span>
          </div>
        </div>
      </div>

      {/* Interactive Live Time-Series Chart */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              即時資源時序趨勢（Ring Buffer · 每 2 秒採樣）
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {chartMode === 'compute'
                ? '藍線：CPU 使用率 (%) · 綠線：記憶體工作集使用率 (%)'
                : '天藍：網路接收 RX (KB/s) · 靛紫：網路發送 TX (KB/s)'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/90 text-xs">
              <button
                type="button"
                onClick={() => setChartMode('compute')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  chartMode === 'compute'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                CPU &amp; 記憶體
              </button>
              <button
                type="button"
                onClick={() => setChartMode('network')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  chartMode === 'network'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                網路 I/O
              </button>
            </div>

            <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/90 text-xs font-mono">
              {(['1m', '5m', '15m'] as TimeWindow[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setTimeWindow(w)}
                  className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    timeWindow === w
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="h-[260px] w-full" data-testid="monitor-live-chart">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id="opsCpuGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563EB" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#2563EB" stopOpacity={0.01} />
                </linearGradient>
                <linearGradient id="opsMemGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#16A34A" stopOpacity={0.24} />
                  <stop offset="95%" stopColor="#16A34A" stopOpacity={0.01} />
                </linearGradient>
                <linearGradient id="opsRxGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#0EA5E9" stopOpacity={0.01} />
                </linearGradient>
                <linearGradient id="opsTxGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366F1" stopOpacity={0.24} />
                  <stop offset="95%" stopColor="#6366F1" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
              <XAxis
                dataKey="timeLabel"
                tick={{ fontSize: 11, fill: '#94A3B8' }}
                axisLine={false}
                tickLine={false}
                minTickGap={28}
              />
              <YAxis
                domain={chartMode === 'compute' ? [0, 100] : ['auto', 'auto']}
                tick={{ fontSize: 11, fill: '#94A3B8' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v: number) => (chartMode === 'compute' ? `${v}%` : `${v}`)}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0F172A',
                  borderColor: '#1E293B',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: '#F8FAFC',
                  fontFamily: 'var(--font-mono), monospace',
                }}
                labelStyle={{ color: '#94A3B8', marginBottom: '4px' }}
              />
              {chartMode === 'compute' ? (
                <>
                  <Area
                    type="monotone"
                    dataKey="cpuPct"
                    name="CPU %"
                    stroke="#3B82F6"
                    strokeWidth={2}
                    fill="url(#opsCpuGrad)"
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="memPct"
                    name="記憶體 %"
                    stroke="#16A34A"
                    strokeWidth={2}
                    fill="url(#opsMemGrad)"
                    isAnimationActive={false}
                  />
                </>
              ) : (
                <>
                  <Area
                    type="monotone"
                    dataKey="rxKBps"
                    name="接收 RX (KB/s)"
                    stroke="#0EA5E9"
                    strokeWidth={2}
                    fill="url(#opsRxGrad)"
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="txKBps"
                    name="發送 TX (KB/s)"
                    stroke="#6366F1"
                    strokeWidth={2}
                    fill="url(#opsTxGrad)"
                    isAnimationActive={false}
                  />
                </>
              )}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Processes / Ports / Managed Services Panel */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/90 text-xs w-fit">
            <button
              type="button"
              onClick={() => setSubTab('processes')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'processes'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              執行中行程 ({processes.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('ports')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'ports'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              監聽埠號 ({ports.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('services')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'services'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              宣告式服務 ({snapshot?.services.length ?? 0})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {subTab === 'processes' && (
              <>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={procQuery}
                    onChange={(e) => setProcQuery(e.target.value)}
                    placeholder="搜尋 PID 或指令..."
                    aria-label="搜尋行程"
                    className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40 w-44"
                  />
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 select-none cursor-pointer">
                  <input
                    type="checkbox"
                    checked={workspaceOnly}
                    onChange={(e) => setWorkspaceOnly(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                  />
                  僅工作區行程
                </label>
              </>
            )}
            <button
              type="button"
              onClick={fetchTables}
              disabled={loadingList}
              aria-label="重新整理清單"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              重新整理
            </button>
          </div>
        </div>

        {/* SubTab 1: Processes */}
        {subTab === 'processes' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">
                    <button
                      type="button"
                      onClick={() => setSortBy('pid')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                    >
                      PID <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium">使用者</th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => setSortBy('cpuPct')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                    >
                      CPU % <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => setSortBy('rssKB')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                    >
                      記憶體 RSS <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium">執行時間</th>
                  <th className="py-2.5 px-3 font-medium">指令</th>
                  <th className="py-2.5 px-4 font-medium text-right">控制</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredProcesses.map((proc) => (
                  <tr
                    key={proc.pid}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/35 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {proc.pid}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {proc.user}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {proc.cpuPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatBytes(proc.rssKB * 1024)}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {proc.elapsed}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-300 max-w-md truncate" title={proc.command}>
                      {proc.command}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {proc.isProtected ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-slate-500">
                          <Shield className="w-3 h-3" />
                          受保護
                        </span>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSignal(proc, 'SIGTERM')}
                            className="px-2 py-1 rounded text-[11px] font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/15 transition-colors cursor-pointer"
                          >
                            SIGTERM
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSignal(proc, 'SIGKILL')}
                            className="px-2 py-1 rounded text-[11px] font-medium text-red-700 dark:text-red-300 hover:bg-red-500/15 transition-colors cursor-pointer"
                          >
                            KILL
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredProcesses.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                      找不到符合條件的行程紀錄
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* SubTab 2: Listening Ports */}
        {subTab === 'ports' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">埠號 Port</th>
                  <th className="py-2.5 px-3 font-medium">協定 / 繫結位址</th>
                  <th className="py-2.5 px-3 font-medium">PID</th>
                  <th className="py-2.5 px-3 font-medium">行程名稱</th>
                  <th className="py-2.5 px-4 font-medium text-right">快速動作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {ports.map((p, idx) => (
                  <tr key={`${p.port}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/35">
                    <td className="py-2.5 px-4 font-mono font-semibold tabular-nums text-blue-600 dark:text-blue-400">
                      :{p.port}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-400">
                      {p.protocol} · {p.address}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {p.pid ?? '-'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-800 dark:text-slate-200">
                      {p.processName}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openLocalProber(`http://127.0.0.1:${p.port}/`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-500/15 transition-colors cursor-pointer"
                      >
                        <Radio className="w-3 h-3" />
                        HTTP 探測
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* SubTab 3: Managed Services */}
        {subTab === 'services' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">服務名稱</th>
                  <th className="py-2.5 px-3 font-medium">狀態</th>
                  <th className="py-2.5 px-3 font-medium">埠號 / PID</th>
                  <th className="py-2.5 px-3 font-medium">運行時間</th>
                  <th className="py-2.5 px-4 font-medium text-right">生命週期控制</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {(snapshot?.services ?? []).map((svc) => (
                  <tr key={svc.name} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/35">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                        <Server className="w-3.5 h-3.5 text-slate-400" />
                        {svc.label}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">{svc.name}</div>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`text-xs font-medium ${
                          svc.status === 'running'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {svc.status === 'running' ? '運行中 (Healthy)' : '已停止'}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {svc.port ? `:${svc.port}` : '-'} · PID {svc.pid ?? '-'}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {formatUptime(svc.uptimeSec)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleServiceAction(svc.name, 'restart')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-500/15 transition-colors cursor-pointer"
                        >
                          <RotateCw className="w-3 h-3" />
                          健康重檢
                        </button>
                        {!svc.protected && (
                          <button
                            type="button"
                            onClick={() => handleServiceAction(svc.name, 'stop')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium text-red-700 dark:text-red-300 hover:bg-red-500/15 transition-colors cursor-pointer"
                          >
                            <Square className="w-3 h-3" />
                            停止
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
