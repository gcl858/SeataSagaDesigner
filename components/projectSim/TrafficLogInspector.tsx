'use client';

import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Clock,
  Columns2,
  Copy,
  ExternalLink,
  FlaskConical,
  Rows2,
  Shield,
  Terminal,
  WrapText,
  XCircle,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import { buildCurlSnippet } from '@/lib/projectSim/mockServer';
import type { TrafficLogEntry } from '@/lib/projectSim/types';
import DataSourceChip from './DataSourceChip';

export function formatLogTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

export function formatLogTimeFull(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const yyyy = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mo}-${dd} ${formatLogTimeShort(iso)}`;
}

function formatJsonPayload(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function formatByteSize(text: string): string {
  if (!text) return '0 B';
  const bytes = new TextEncoder().encode(text).length;
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function KeyValueTable({
  entries,
  emptyLabel,
}: {
  entries: Array<[string, string]>;
  emptyLabel: string;
}) {
  if (entries.length === 0) {
    return <div className="p-3 text-xs text-slate-400 italic">{emptyLabel}</div>;
  }
  return (
    <div className="overflow-auto flex-1 min-h-0">
      <table className="w-full text-left border-collapse font-mono text-[11px]">
        <tbody>
          {entries.map(([k, v]) => (
            <tr
              key={k}
              className="border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
            >
              <td className="py-1.5 px-3 text-slate-500 dark:text-slate-400 font-semibold whitespace-nowrap align-top w-1/3">
                {k}
              </td>
              <td className="py-1.5 px-3 text-slate-800 dark:text-slate-200 break-all align-top">
                {v}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface TrafficLogInspectorProps {
  log: TrafficLogEntry | null;
  totalFilteredCount: number;
  currentIndex: number;
  locale: Locale;
  maskPii: boolean;
  canOpenInTester: boolean;
  sourceSpecFile?: string;
  sourceRuleFile?: string;
  onInspectSourceFile?: (filePath: string) => void;
  onSelectPrev: () => void;
  onSelectNext: () => void;
  onOpenInTester?: (log: TrafficLogEntry) => void;
  onJumpToEndpoint?: (log: TrafficLogEntry) => void;
}

export default function TrafficLogInspector({
  log,
  totalFilteredCount,
  currentIndex,
  locale,
  maskPii,
  canOpenInTester,
  sourceSpecFile,
  sourceRuleFile,
  onInspectSourceFile,
  onSelectPrev,
  onSelectNext,
  onOpenInTester,
  onJumpToEndpoint,
}: TrafficLogInspectorProps) {
  const isZh = locale === 'zh-TW';
  const [layoutMode, setLayoutMode] = useState<'side-by-side' | 'stacked'>('side-by-side');
  const [wrapLines, setWrapLines] = useState(true);
  const [reqSubTab, setReqSubTab] = useState<'body' | 'params' | 'headers'>('body');
  const [resSubTab, setResSubTab] = useState<'body' | 'headers'>('body');
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);

  const reqJson = useMemo(() => (log ? formatJsonPayload(log.requestBody) : ''), [log]);
  const resJson = useMemo(() => (log ? formatJsonPayload(log.responseBody) : ''), [log]);

  const paramEntries = useMemo(() => {
    if (!log) return [];
    const list: Array<[string, string]> = [];
    if (log.pathParams) {
      for (const [k, v] of Object.entries(log.pathParams)) {
        list.push([`path:${k}`, v]);
      }
    }
    if (log.queryParams) {
      for (const [k, v] of Object.entries(log.queryParams)) {
        list.push([`query:${k}`, v]);
      }
    }
    return list;
  }, [log]);

  const reqHeaderEntries = useMemo(
    () => (log?.requestHeaders ? Object.entries(log.requestHeaders) : []),
    [log]
  );

  const resHeaderEntries = useMemo(
    () => (log?.responseHeaders ? Object.entries(log.responseHeaders) : []),
    [log]
  );

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedTarget(key);
    setTimeout(() => {
      setCopiedTarget((prev) => (prev === key ? null : prev));
    }, 1500);
  };

  if (!log) {
    return (
      <div
        data-testid="traffic-inspector-empty"
        className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 dark:text-slate-500"
      >
        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center mb-3">
          <Activity className="w-6 h-6 text-slate-400" />
        </div>
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
          {isZh ? '尚未選取流量紀錄' : 'No traffic entry selected'}
        </p>
        <p className="text-xs text-slate-400 dark:text-slate-500 mt-1 max-w-sm">
          {isZh
            ? '從左側「即時流量日誌」清單點選任一請求，即可於此檢視完整的 Request Body、Response Body、Headers 與契約驗證詳情。'
            : 'Select a request from the Live Traffic Journal on the left to inspect its full Request Body, Response Body, headers, and validation details.'}
        </p>
      </div>
    );
  }

  const isSuccess = log.responseStatus >= 200 && log.responseStatus < 300;
  const isClientErr = log.responseStatus >= 400 && log.responseStatus < 500;
  const statusBadgeClass = isSuccess
    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
    : isClientErr
      ? 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200 dark:border-orange-900'
      : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 border-red-200 dark:border-red-900';

  const activeReqSubTab =
    reqSubTab === 'params' && paramEntries.length === 0
      ? 'body'
      : reqSubTab === 'headers' && reqHeaderEntries.length === 0
        ? 'body'
        : reqSubTab;
  const activeResSubTab =
    resSubTab === 'headers' && resHeaderEntries.length === 0 ? 'body' : resSubTab;

  return (
    <div
      data-testid="traffic-inspector"
      className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden p-4 gap-3"
    >
      {/* Inspector Header Card */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5 shrink-0">
        {/* Top Row: Status + Method + Path + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-mono text-xs font-bold shrink-0 ${statusBadgeClass}`}
            >
              {isSuccess ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <XCircle className="w-3.5 h-3.5" />
              )}
              <span>{log.responseStatus}</span>
            </span>
            <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-mono text-[11px] font-semibold shrink-0">
              {log.method}
            </span>
            <code
              title={log.path}
              className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              {log.path}
            </code>
            <button
              type="button"
              onClick={() => copyText('path', log.path)}
              title={isZh ? '複製路徑' : 'Copy path'}
              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
            >
              {copiedTarget === 'path' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {/* Right Toolbar Actions */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {/* Prev / Next Navigation */}
            <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 overflow-hidden">
              <button
                type="button"
                disabled={currentIndex <= 0}
                onClick={onSelectPrev}
                title={isZh ? '上一筆（較新）' : 'Previous (newer)'}
                aria-label={isZh ? '上一筆流量紀錄' : 'Previous traffic entry'}
                className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <span className="px-1.5 font-mono text-[10px] text-slate-500 tabular-nums border-x border-slate-200 dark:border-slate-700">
                {currentIndex >= 0 ? currentIndex + 1 : '-'}/{totalFilteredCount}
              </span>
              <button
                type="button"
                disabled={currentIndex < 0 || currentIndex >= totalFilteredCount - 1}
                onClick={onSelectNext}
                title={isZh ? '下一筆（較舊）' : 'Next (older)'}
                aria-label={isZh ? '下一筆流量紀錄' : 'Next traffic entry'}
                className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Side-by-side vs Stacked Layout */}
            <div
              role="group"
              aria-label={isZh ? '檢視版面' : 'Layout mode'}
              className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setLayoutMode('side-by-side')}
                title={isZh ? '左右並排顯示' : 'Side-by-side layout'}
                aria-pressed={layoutMode === 'side-by-side'}
                className={`p-1 cursor-pointer ${
                  layoutMode === 'side-by-side'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('stacked')}
                title={isZh ? '上下堆疊顯示' : 'Stacked layout'}
                aria-pressed={layoutMode === 'stacked'}
                className={`p-1 cursor-pointer ${
                  layoutMode === 'stacked'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                <Rows2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Word Wrap Toggle */}
            <button
              type="button"
              onClick={() => setWrapLines((v) => !v)}
              title={isZh ? '切換自動換行' : 'Toggle word wrap'}
              aria-pressed={wrapLines}
              className={`p-1.5 rounded-md border text-xs cursor-pointer ${
                wrapLines
                  ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <WrapText className="w-3.5 h-3.5" />
            </button>

            {/* Copy cURL */}
            <button
              type="button"
              onClick={() => {
                const snippet = buildCurlSnippet('bash', {
                  method: log.method,
                  url: log.path,
                  headers: log.requestHeaders ?? {},
                  body: log.method === 'GET' ? undefined : log.requestBody,
                });
                copyText('curl', snippet);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {copiedTarget === 'curl' ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <Terminal className="w-3 h-3" />
              )}
              <span>{copiedTarget === 'curl' ? (isZh ? '已複製' : 'Copied') : 'cURL'}</span>
            </button>

            {/* Bridge to External Mock Endpoint / Tester */}
            {canOpenInTester && onOpenInTester && (
              <button
                type="button"
                onClick={() => onOpenInTester(log)}
                title={
                  isZh
                    ? '切換至對應端點並將此筆 Request 載入單點測試器（可直接 Dry-Run）'
                    : 'Open this endpoint and load this request into the Live Mock Tester'
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-900 cursor-pointer"
              >
                <FlaskConical className="w-3 h-3" />
                <span>{isZh ? '載入至測試器' : 'Load in Tester'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Metadata Strip */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          <span
            className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 tabular-nums"
            title={log.timestamp}
          >
            <Clock className="w-3 h-3 text-slate-400" />
            <span>{formatLogTimeFull(log.timestamp)}</span>
          </span>
          <span className="tabular-nums text-slate-700 dark:text-slate-300 font-semibold">
            {log.latencyMs}ms
          </span>
          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            {log.origin}
          </span>
          {log.opId && (
            <button
              type="button"
              disabled={!canOpenInTester || !onJumpToEndpoint}
              onClick={() => onJumpToEndpoint?.(log)}
              className={`inline-flex items-center gap-1 ${
                canOpenInTester && onJumpToEndpoint
                  ? 'text-blue-700 dark:text-blue-400 hover:underline cursor-pointer'
                  : 'text-slate-600 dark:text-slate-300 cursor-default'
              }`}
              title={
                canOpenInTester
                  ? isZh
                    ? '前往此 External Mock 端點'
                    : 'Go to this External Mock endpoint'
                  : log.opId
              }
            >
              <span>op: {log.opId}</span>
              {canOpenInTester && onJumpToEndpoint && <ExternalLink className="w-2.5 h-2.5" />}
            </button>
          )}
          {log.matchedRuleIndex !== null && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300">
              Rule #{log.matchedRuleIndex + 1}
              {log.matchedRuleName ? ` (${log.matchedRuleName})` : ''}
            </span>
          )}
          {log.overrideApplied && (
            <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-semibold">
              Override: {log.overrideApplied}
            </span>
          )}
          {log.sagaStateName && (
            <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300">
              @{log.sagaStateName}
            </span>
          )}
          {log.executionId && (
            <span className="text-slate-400 truncate max-w-[180px]" title={log.executionId}>
              exec: {log.executionId}
            </span>
          )}
          {sourceSpecFile && (
            <DataSourceChip
              locale={locale}
              prefix="Spec"
              path={sourceSpecFile}
              compact
              onInspectFile={onInspectSourceFile}
            />
          )}
          {sourceRuleFile && (
            <DataSourceChip
              locale={locale}
              prefix={isZh ? '規則' : 'Rule'}
              path={sourceRuleFile}
              compact
              onInspectFile={onInspectSourceFile}
            />
          )}
          {maskPii && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 ml-auto">
              <Shield className="w-3 h-3" />
              <span>{isZh ? 'PII 已遮罩' : 'PII Masked'}</span>
            </span>
          )}
        </div>

        {/* OpenAPI Validation Warnings (if any) */}
        {log.validationWarnings && log.validationWarnings.length > 0 && (
          <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isZh
                  ? `契約驗證警告 (${log.validationWarnings.length})`
                  : `Contract Validation Warnings (${log.validationWarnings.length})`}
              </span>
            </div>
            <ul className="space-y-0.5 pl-5 list-disc text-[11px] font-mono text-amber-900 dark:text-amber-200">
              {log.validationWarnings.map((w, i) => (
                <li key={i}>
                  <span className="font-semibold">{w.field || '(root)'}</span>
                  {w.error_code ? <span className="opacity-75"> [{w.error_code}]</span> : null}:{' '}
                  {w.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Main Split Panels: Request Body & Response Body */}
      <div
        className={`flex-1 min-h-0 grid gap-3 ${
          layoutMode === 'side-by-side' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 grid-rows-2'
        }`}
      >
        {/* REQUEST PANEL */}
        <section
          data-testid="traffic-inspector-request"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col min-h-0 overflow-hidden"
        >
          <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-slate-50/70 dark:bg-slate-950/40">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setReqSubTab('body')}
                className={`px-2 py-0.5 text-xs font-semibold rounded cursor-pointer transition-colors ${
                  activeReqSubTab === 'body'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200 dark:border-slate-700'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Request Body
              </button>
              {paramEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setReqSubTab('params')}
                  className={`px-2 py-0.5 text-xs font-medium rounded cursor-pointer transition-colors ${
                    activeReqSubTab === 'params'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200 dark:border-slate-700'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Params ({paramEntries.length})
                </button>
              )}
              {reqHeaderEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setReqSubTab('headers')}
                  className={`px-2 py-0.5 text-xs font-medium rounded cursor-pointer transition-colors ${
                    activeReqSubTab === 'headers'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200 dark:border-slate-700'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Headers ({reqHeaderEntries.length})
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeReqSubTab === 'body' && (
                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {formatByteSize(reqJson)}
                </span>
              )}
              <button
                type="button"
                onClick={() =>
                  copyText(
                    'req',
                    activeReqSubTab === 'body'
                      ? reqJson
                      : JSON.stringify(
                          Object.fromEntries(
                            activeReqSubTab === 'params' ? paramEntries : reqHeaderEntries
                          ),
                          null,
                          2
                        )
                  )
                }
                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] rounded text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedTarget === 'req' ? (
                  <Check className="w-3 h-3 text-emerald-600" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedTarget === 'req' ? (isZh ? '已複製' : 'Copied') : isZh ? '複製' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {activeReqSubTab === 'body' ? (
            <pre
              className={`flex-1 min-h-0 p-3.5 text-xs font-mono text-slate-800 dark:text-slate-200 overflow-auto leading-relaxed ${
                wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
              }`}
            >
              {reqJson || (
                <span className="text-slate-400 italic">
                  {isZh ? '（無 Request Body）' : '(Empty request body)'}
                </span>
              )}
            </pre>
          ) : activeReqSubTab === 'params' ? (
            <KeyValueTable
              entries={paramEntries}
              emptyLabel={isZh ? '無 Path / Query 參數' : 'No path or query parameters'}
            />
          ) : (
            <KeyValueTable
              entries={reqHeaderEntries}
              emptyLabel={isZh ? '無 Request Headers' : 'No request headers'}
            />
          )}
        </section>

        {/* RESPONSE PANEL */}
        <section
          data-testid="traffic-inspector-response"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col min-h-0 overflow-hidden"
        >
          <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-slate-50/70 dark:bg-slate-950/40">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setResSubTab('body')}
                className={`px-2 py-0.5 text-xs font-semibold rounded cursor-pointer transition-colors ${
                  activeResSubTab === 'body'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200 dark:border-slate-700'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Response Body
              </button>
              {resHeaderEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setResSubTab('headers')}
                  className={`px-2 py-0.5 text-xs font-medium rounded cursor-pointer transition-colors ${
                    activeResSubTab === 'headers'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200 dark:border-slate-700'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Headers ({resHeaderEntries.length})
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeResSubTab === 'body' && (
                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {formatByteSize(resJson)}
                </span>
              )}
              <button
                type="button"
                onClick={() =>
                  copyText(
                    'res',
                    activeResSubTab === 'body'
                      ? resJson
                      : JSON.stringify(Object.fromEntries(resHeaderEntries), null, 2)
                  )
                }
                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] rounded text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedTarget === 'res' ? (
                  <Check className="w-3 h-3 text-emerald-600" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedTarget === 'res' ? (isZh ? '已複製' : 'Copied') : isZh ? '複製' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {activeResSubTab === 'body' ? (
            <pre
              className={`flex-1 min-h-0 p-3.5 text-xs font-mono text-slate-800 dark:text-slate-200 overflow-auto leading-relaxed ${
                wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
              }`}
            >
              {resJson || (
                <span className="text-slate-400 italic">
                  {isZh ? '（無 Response Body）' : '(Empty response body)'}
                </span>
              )}
            </pre>
          ) : (
            <KeyValueTable
              entries={resHeaderEntries}
              emptyLabel={isZh ? '無 Response Headers' : 'No response headers'}
            />
          )}
        </section>
      </div>
    </div>
  );
}
