'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Play,
  Radio,
  RefreshCw,
  Search,
  Shield,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { AuditEntry, EnvDiagnostics } from '@/aistudio/lib/types';
import { formatBytes, OpsApiError, opsFetch } from './api-client';
import { useOps } from './OpsContext';

type ToolTab = 'env' | 'prober' | 'sqlite' | 'audit';

export function ToolsView() {
  const { pushToast, pendingProbeUrl, consumePendingProbeUrl } = useOps();
  const [tab, setTab] = useState<ToolTab>('env');

  // Env diagnostics
  const [envDiag, setEnvDiag] = useState<EnvDiagnostics | null>(null);
  const [envFilter, setEnvFilter] = useState('');

  // Local Loopback Prober
  const [probeMethod, setProbeMethod] = useState('GET');
  const [probeUrl, setProbeUrl] = useState('http://127.0.0.1:3000/aistudio/api/meta');
  const [probeBody, setProbeBody] = useState('');
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<{
    status: number;
    statusText: string;
    durationMs: number;
    headers: Record<string, string>;
    body: string;
    curl: string;
  } | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);

  // SQLite Read-Only Inspector
  const [dbs, setDbs] = useState<Array<{ name: string; path: string; size: number; mtimeIso: string }>>([]);
  const [selectedDb, setSelectedDb] = useState('');
  const [tables, setTables] = useState<Array<{ name: string; sql: string }>>([]);
  const [sqlText, setSqlText] = useState("SELECT name, type FROM sqlite_master WHERE type='table' LIMIT 20;");
  const [sqlResult, setSqlResult] = useState<{
    columns: string[];
    rows: Record<string, unknown>[];
    durationMs: number;
  } | null>(null);

  // Audit Trail
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [auditQuery, setAuditQuery] = useState('');

  const loadEnv = useCallback(async () => {
    try {
      const data = await opsFetch<EnvDiagnostics>('/aistudio/api/monitor/env');
      setEnvDiag(data);
    } catch {
      // ignore
    }
  }, []);

  const loadDbs = useCallback(async () => {
    try {
      const data = await opsFetch<{ databases: typeof dbs }>('/aistudio/api/sqlite/dbs');
      setDbs(data.databases);
      if (data.databases[0] && !selectedDb) {
        setSelectedDb(data.databases[0].path);
      }
    } catch {
      // ignore
    }
  }, [selectedDb]);

  const loadAudit = useCallback(async () => {
    try {
      const data = await opsFetch<{ entries: AuditEntry[] }>(
        `/aistudio/api/audit?limit=120&query=${encodeURIComponent(auditQuery)}`
      );
      setAuditEntries(data.entries);
    } catch (err) {
      if (err instanceof OpsApiError && err.status !== 401 && err.status !== 403) {
        pushToast('error', err.message);
      }
    }
  }, [auditQuery, pushToast]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (tab === 'env') void loadEnv();
      if (tab === 'sqlite') void loadDbs();
      if (tab === 'audit') void loadAudit();
    }, 0);
    return () => clearTimeout(t);
  }, [tab, loadEnv, loadDbs, loadAudit]);

  useEffect(() => {
    if (!pendingProbeUrl) return;
    const t = setTimeout(() => {
      const url = consumePendingProbeUrl();
      if (url) {
        setTab('prober');
        setProbeUrl(url);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [pendingProbeUrl, consumePendingProbeUrl]);

  useEffect(() => {
    if (!selectedDb) {
      const t = setTimeout(() => setTables([]), 0);
      return () => clearTimeout(t);
    }
    let cancelled = false;
    opsFetch<{ tables: Array<{ name: string; sql: string }> }>(
      `/aistudio/api/sqlite/tables?path=${encodeURIComponent(selectedDb)}`
    )
      .then((res) => {
        if (!cancelled) setTables(res.tables);
      })
      .catch(() => {
        if (!cancelled) setTables([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDb]);

  const handleRunProbe = async (e: React.FormEvent) => {
    e.preventDefault();
    setProbing(true);
    try {
      const res = await opsFetch<NonNullable<typeof probeResult>>('/aistudio/api/prober/request', {
        method: 'POST',
        body: JSON.stringify({
          method: probeMethod,
          url: probeUrl,
          body: probeBody || undefined,
        }),
      });
      setProbeResult(res);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '探測請求失敗');
    } finally {
      setProbing(false);
    }
  };

  const handleRunSql = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDb) {
      pushToast('warn', '目前工作區未偵測到 SQLite 檔案');
      return;
    }
    try {
      const res = await opsFetch<NonNullable<typeof sqlResult>>('/aistudio/api/sqlite/query', {
        method: 'POST',
        body: JSON.stringify({ path: selectedDb, sql: sqlText }),
      });
      setSqlResult(res);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '唯讀查詢失敗');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            協同診斷與稽核工具
          </h1>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            工具鏈偵測 · 遮罩環境變數 · 本地迴環 API 探測 · 唯讀 SQLite 查詢 · 不可變安全稽核軌跡
          </div>
        </div>

        <div className="flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/90 text-xs w-fit">
          {(
            [
              { id: 'env', label: '環境診斷' },
              { id: 'prober', label: '本地 API 探測' },
              { id: 'sqlite', label: 'SQLite 唯讀查詢' },
              { id: 'audit', label: '安全稽核日誌' },
            ] as Array<{ id: ToolTab; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab 1: Environment & Toolchain Diagnostics */}
      {tab === 'env' && (
        <div className="space-y-5">
          {/* Discovered Stacks + Toolchains */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Wrench className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  自動探索宿主專案技術棧
                </h2>
                <span className="font-mono text-[11px] text-slate-400">
                  {envDiag?.stacks.length ?? 0} Detected
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {(envDiag?.stacks ?? []).map((st) => (
                  <div key={st.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">{st.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">偵測依據：{st.indicatorFile}</div>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-blue-600 dark:text-blue-400">
                      {st.scriptsCount} tasks
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                主機／容器工具鏈探測
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {(envDiag?.toolchains ?? []).map((tc) => (
                  <div
                    key={tc.name}
                    className="rounded-lg border border-slate-200/80 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2 shrink-0">
                      {tc.available ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {tc.name}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 truncate min-w-0 text-right" title={tc.version}>
                      {tc.version}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Masked Environment Variables */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                執行期環境變數（敏感金鑰已自動遮罩）
              </span>
              <input
                type="text"
                value={envFilter}
                onChange={(e) => setEnvFilter(e.target.value)}
                placeholder="篩選變數名稱..."
                aria-label="篩選環境變數"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-xs w-48"
              />
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70 font-mono text-xs">
              {(envDiag?.envVars ?? [])
                .filter((v) => !envFilter.trim() || v.key.toLowerCase().includes(envFilter.toLowerCase()))
                .map((v) => (
                  <div key={v.key} className="px-4 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <span className="font-medium text-slate-900 dark:text-slate-100">{v.key}</span>
                    <span className={`truncate max-w-xl ${v.masked ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'}`}>
                      {v.value}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Local Loopback HTTP Prober */}
      {tab === 'prober' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Radio className="w-4 h-4 text-blue-500" />
            僅限探測本機迴環位址 (<span className="font-mono">127.0.0.1</span> / <span className="font-mono">localhost</span>)，防止出站 SSRF。
          </div>

          <form onSubmit={handleRunProbe} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={probeMethod}
                onChange={(e) => setProbeMethod(e.target.value)}
                aria-label="HTTP 方法"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs font-semibold sm:w-28"
              >
                {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={probeUrl}
                onChange={(e) => setProbeUrl(e.target.value)}
                aria-label="本地探測 URL"
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
              />
              <button
                type="submit"
                disabled={probing}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {probing ? '探測中...' : '發送探測'}
              </button>
            </div>

            {!['GET', 'HEAD'].includes(probeMethod) && (
              <textarea
                rows={3}
                value={probeBody}
                onChange={(e) => setProbeBody(e.target.value)}
                placeholder='{"key": "value"}'
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
              />
            )}
          </form>

          {probeResult && (
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <div className="flex items-center gap-3">
                  <span
                    className={`font-semibold ${
                      probeResult.status >= 200 && probeResult.status < 300
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    HTTP {probeResult.status} {probeResult.statusText}
                  </span>
                  <span className="text-slate-500 tabular-nums">{probeResult.durationMs} ms</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(probeResult.curl);
                    setCopiedCurl(true);
                    setTimeout(() => setCopiedCurl(false), 1500);
                  }}
                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {copiedCurl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCurl ? '已複製 cURL' : '複製 cURL 指令'}
                </button>
              </div>
              <pre className="rounded-lg bg-slate-950 p-4 font-mono text-xs text-slate-200 overflow-x-auto max-h-80">
                {(() => {
                  try {
                    return JSON.stringify(JSON.parse(probeResult.body), null, 2);
                  } catch {
                    return probeResult.body;
                  }
                })()}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Read-Only SQLite Inspector */}
      {tab === 'sqlite' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <Database className="w-4 h-4 text-blue-500" />
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                SQLite 嚴格唯讀檢視台 (URI mode=ro · 僅限 SELECT / PRAGMA / EXPLAIN)
              </span>
            </div>
            <select
              value={selectedDb}
              onChange={(e) => setSelectedDb(e.target.value)}
              aria-label="選擇 SQLite 資料庫"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 font-mono text-xs"
            >
              {dbs.length === 0 ? (
                <option value="">工作區內未偵測到 .db / .sqlite 檔案</option>
              ) : (
                dbs.map((db) => (
                  <option key={db.path} value={db.path}>
                    {db.path} ({formatBytes(db.size)})
                  </option>
                ))
              )}
            </select>
          </div>

          {tables.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {tables.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => setSqlText(`SELECT * FROM "${t.name}" LIMIT 50;`)}
                  className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 font-mono text-xs hover:text-blue-600 cursor-pointer"
                >
                  {t.name}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleRunSql} className="space-y-2">
            <textarea
              rows={3}
              value={sqlText}
              onChange={(e) => setSqlText(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs"
            />
            <button
              type="submit"
              disabled={!selectedDb}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-45 text-white text-xs font-medium cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              執行唯讀查詢
            </button>
          </form>

          {sqlResult && (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="px-3 py-2 text-[11px] font-mono text-slate-500 border-b border-slate-200 dark:border-slate-800">
                回傳 {sqlResult.rows.length} 筆結果 · {sqlResult.durationMs}ms
              </div>
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-slate-50 dark:bg-slate-900">
                  <tr>
                    {sqlResult.columns.map((c) => (
                      <th key={c} className="px-3 py-2 font-semibold border-b border-slate-200 dark:border-slate-800">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sqlResult.rows.map((r, i) => (
                    <tr key={i}>
                      {sqlResult.columns.map((c) => (
                        <td key={c} className="px-3 py-2 text-slate-700 dark:text-slate-300 max-w-xs truncate">
                          {String(r[c] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Security Audit Trail */}
      {tab === 'audit' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Shield className="w-4 h-4 text-emerald-500" />
              不可變安全稽核軌跡 (aistudio/.runtime/audit.jsonl)
            </span>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                  placeholder="搜尋動作或目標..."
                  className="pl-8 pr-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs w-48"
                />
              </div>
              <button
                type="button"
                onClick={loadAudit}
                aria-label="重新整理稽核紀錄"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">時間</th>
                  <th className="py-2.5 px-3 font-medium">角色</th>
                  <th className="py-2.5 px-3 font-medium">動作</th>
                  <th className="py-2.5 px-3 font-medium">目標</th>
                  <th className="py-2.5 px-4 font-medium text-right">結果</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono">
                {auditEntries.map((entry) => (
                  <tr key={entry.eventId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <td className="py-2 px-4 tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(entry.timestamp).toLocaleTimeString('zh-TW', { hour12: false })}
                    </td>
                    <td className="py-2 px-3 text-slate-700 dark:text-slate-300">{entry.actorRole}</td>
                    <td className="py-2 px-3 text-blue-600 dark:text-blue-400">{entry.action}</td>
                    <td className="py-2 px-3 text-slate-700 dark:text-slate-300 max-w-md truncate">{entry.target}</td>
                    <td className="py-2 px-4 text-right">
                      <span
                        className={
                          entry.status === 'ok'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : entry.status === 'denied'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-red-600 dark:text-red-400'
                        }
                      >
                        {entry.status}
                      </span>
                    </td>
                  </tr>
                ))}
                {auditEntries.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center font-sans text-slate-400">
                      尚無稽核紀錄（執行指令、儲存檔案或更新 AI 設定後將自動記錄於此）
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
