'use client';

import React, { useEffect, useId, useState } from 'react';
import {
  Radio,
  Power,
  RotateCw,
  X,
  Copy,
  Check,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Loader2,
  Terminal,
  ShieldCheck,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type { ProjectSimulatorSession } from '@/lib/projectSim/projectSession';
import { buildOperationSampleRequest } from '@/lib/projectSim/openApiValidator';
import { resolveOperationPath } from '@/lib/projectSim/entryGateway';
import { buildCurlSnippet } from '@/lib/projectSim/mockServer';
import type {
  EntryExecutionResponse,
  LiveListenerStatus,
  LiveRouteSpec,
  LiveServerStatusSnapshot,
  PlannedPortListener,
} from '@/lib/projectSim/types';
import DataSourceChip from './DataSourceChip';

interface LiveServerControlDialogProps {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  locale: Locale;
  session: ProjectSimulatorSession;
  supported: boolean;
  isStaticExport: boolean;
  busy: boolean;
  error: string | null;
  liveStatus: LiveServerStatusSnapshot | null;
  plannedListeners: PlannedPortListener[];
  portOverrides: Record<number, number>;
  latestExternalExecution: EntryExecutionResponse | null;
  onChangePortOverride: (specPort: number, nextPort: number | null) => void;
  onStart: () => void;
  onStop: () => void;
  onReplayExecution: (exec: EntryExecutionResponse) => void;
  onInspectSourceFile?: (filePath: string) => void;
}

const METHOD_COLOR: Record<string, string> = {
  GET: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  POST: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300',
  PUT: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  PATCH: 'bg-violet-100 text-violet-800 dark:bg-violet-950/70 dark:text-violet-300',
  DELETE: 'bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-300',
};

export default function LiveServerControlDialog({
  dialogRef,
  locale,
  session,
  supported,
  isStaticExport,
  busy,
  error,
  liveStatus,
  plannedListeners,
  portOverrides,
  latestExternalExecution,
  onChangePortOverride,
  onStart,
  onStop,
  onReplayExecution,
  onInspectSourceFile,
}: LiveServerControlDialogProps) {
  const isZh = locale === 'zh-TW';
  const headingId = useId();
  const [expandedPort, setExpandedPort] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Light-dismiss fallback for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || typeof window === 'undefined') return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dlg.close();
    };
    dlg.addEventListener('pointerdown', onDown);
    dlg.addEventListener('pointerup', onUp);
    return () => {
      dlg.removeEventListener('pointerdown', onDown);
      dlg.removeEventListener('pointerup', onUp);
    };
  }, [dialogRef]);

  const isRunning = Boolean(liveStatus?.running);
  const activeBySpecPort = new Map<number, LiveListenerStatus>();
  for (const l of liveStatus?.listeners ?? []) {
    activeBySpecPort.set(l.specPort, l);
  }

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  };

  const buildRouteCurl = (port: number, route: LiveRouteSpec): string => {
    const op =
      route.kind === 'entry'
        ? session.getEffectiveEntryOps().find((o) => o.opId === route.opId)
        : session.mockServer.getOperation(route.refKey);
    const sample = op
      ? buildOperationSampleRequest(op)
      : { pathParams: {}, queryParams: {}, body: {} };
    const resolvedPath = resolveOperationPath(route.fullPath, sample.pathParams, sample.queryParams);
    return buildCurlSnippet('bash', {
      method: route.method,
      url: `http://localhost:${port}${resolvedPath}`,
      body: route.method === 'GET' || route.method === 'DELETE' ? undefined : sample.body,
    });
  };

  const roleBadge = (role: 'entry' | 'host' | 'mixed') => {
    if (role === 'entry') return isZh ? 'Entry API 入口' : 'Entry API';
    if (role === 'host') return isZh ? 'Host Mock API' : 'Host Mock';
    return isZh ? 'Entry + Host 共用' : 'Entry + Host';
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="m-auto w-full max-w-2xl rounded-2xl p-0 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-2xl backdrop:bg-slate-950/50 backdrop:backdrop-blur-[1px]"
    >
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Radio
            className={`w-4 h-4 shrink-0 ${
              isRunning ? 'text-emerald-600 dark:text-emerald-400 animate-pulse' : 'text-slate-400'
            }`}
          />
          <h1 id={headingId} className="text-sm font-semibold truncate">
            {isZh
              ? '本機 HTTP 實機監聽（OpenAPI Path & Port）'
              : 'Live Local HTTP Servers (OpenAPI Path & Port)'}
          </h1>
          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px] text-slate-500">
            127.0.0.1
          </span>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label={isZh ? '關閉視窗' : 'Close dialog'}
          className="p-1 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
        {!supported ? (
          <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 space-y-1.5">
            <div className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {isStaticExport
                  ? isZh
                    ? '目前為純靜態網頁模式（GitHub Pages），維持純瀏覽器記憶體模擬'
                    : 'Static Export Mode — Running 100% In-Browser Simulation'
                  : isZh
                    ? '目前執行環境未啟用本機 Node HTTP 控制 API'
                    : 'Local Node HTTP control API is unavailable in this environment'}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed opacity-90">
              {isZh
                ? '受限於瀏覽器沙箱安全規範，純靜態頁面無法開啟本機 TCP Port。若需直接使用 curl / Postman 實測，請於本機以 npm run dev 或 npm run start 啟動 Next.js Server 模式。'
                : 'Browsers cannot bind local TCP ports in static mode. Run with `npm run dev` or `npm run start` to enable real local HTTP listeners for curl/Postman.'}
            </p>
          </div>
        ) : (
          <>
            {/* Top Master Controls */}
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isRunning ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {isRunning
                      ? isZh
                        ? `監聽中（已接收 ${liveStatus?.requestCount ?? 0} 筆外部請求）`
                        : `Listening (${liveStatus?.requestCount ?? 0} external requests)`
                      : isZh
                        ? '尚未啟動本機 HTTP 監聽'
                        : 'Local HTTP listeners are stopped'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-600 shrink-0" />
                  <span>
                    {isZh
                      ? '自動依 OpenAPI servers 與 paths 掛載，UI 規則／Chaos 修改即時同步，外部請求同步顯示於日誌與畫布。'
                      : 'Bound from OpenAPI servers & paths; UI rules/chaos sync live and external hits appear in Traffic Journal & Audit.'}
                  </span>
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isRunning ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onStart}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium cursor-pointer disabled:opacity-50"
                    >
                      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCw className="w-3.5 h-3.5" />}
                      <span>{isZh ? '套用並重啟' : 'Restart'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onStop}
                      data-testid="btn-live-server-stop"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{isZh ? '停止監聽' : 'Stop'}</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busy || plannedListeners.length === 0}
                    onClick={onStart}
                    data-testid="btn-live-server-start"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Power className="w-3.5 h-3.5" />}
                    <span>{isZh ? '啟動本機伺服器' : 'Start Live Servers'}</span>
                  </button>
                )}
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Latest External Request Quick Replay Banner */}
            {latestExternalExecution && (
              <div className="p-3 rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 flex items-center justify-between gap-2">
                <div className="min-w-0 font-mono text-[11px] text-sky-900 dark:text-sky-200 truncate">
                  <span className="font-semibold mr-1.5">
                    {isZh ? '最新外部請求：' : 'Latest external call:'}
                  </span>
                  <span>
                    {latestExternalExecution.operation.method} {latestExternalExecution.operation.resolvedPath} → HTTP{' '}
                    {latestExternalExecution.httpStatus}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onReplayExecution(latestExternalExecution);
                    dialogRef.current?.close();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-700 text-white font-medium shrink-0 cursor-pointer"
                >
                  <Eye className="w-3 h-3" />
                  <span>{isZh ? '畫布回放' : 'Replay'}</span>
                </button>
              </div>
            )}

            {/* Per-Port Listeners */}
            <div className="space-y-3">
              {plannedListeners.map((plan) => {
                const live = activeBySpecPort.get(plan.specPort);
                const status = live?.status ?? 'STOPPED';
                const activePort = live?.port ?? plan.port;
                const isExpanded = expandedPort === plan.specPort;
                const overrideVal = portOverrides[plan.specPort];

                return (
                  <div
                    key={plan.specPort}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                  >
                    <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold text-[11px]">
                            {roleBadge(plan.role)}
                          </span>
                          <code className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                            http://localhost:{activePort}
                          </code>
                          {status === 'LISTENING' ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-mono text-[10px] font-semibold">
                              <CheckCircle2 className="w-3 h-3" />
                              LISTENING
                            </span>
                          ) : status === 'PORT_IN_USE' || status === 'ERROR' ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-mono text-[10px] font-semibold">
                              <AlertTriangle className="w-3 h-3" />
                              {status}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-mono text-[10px]">
                              STOPPED
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          OpenAPI server: {plan.sourceServerUrls.join(', ') || `:${plan.specPort}`} ·{' '}
                          {plan.routes.length} {isZh ? '條路由' : 'routes'}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          {[...new Set(plan.routes.map((r) => r.specFile).filter((f) => f && !f.startsWith('(')))].map(
                            (sf) => (
                              <DataSourceChip
                                key={sf}
                                locale={locale}
                                path={sf}
                                compact
                                onInspectFile={onInspectSourceFile}
                              />
                            )
                          )}
                        </div>
                        {live?.error && (
                          <div className="text-[11px] text-red-600 dark:text-red-400 font-mono">
                            {live.error}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                          <span>Port:</span>
                          <input
                            type="number"
                            min={1024}
                            max={65535}
                            value={overrideVal ?? plan.specPort}
                            onChange={(e) => {
                              const num = Number(e.target.value);
                              if (!e.target.value || num === plan.specPort) {
                                onChangePortOverride(plan.specPort, null);
                              } else if (Number.isInteger(num) && num >= 1 && num <= 65535) {
                                onChangePortOverride(plan.specPort, num);
                              }
                            }}
                            className="w-20 h-7 px-2 font-mono text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(
                              `routes-${plan.specPort}`,
                              `curl -s http://localhost:${activePort}/__sim/routes`
                            )
                          }
                          title={isZh ? '複製 /__sim/routes 探測指令' : 'Copy /__sim/routes probe'}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {copiedId === `routes-${plan.specPort}` ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Terminal className="w-3 h-3" />
                          )}
                          <span>Probe</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedPort(isExpanded ? null : plan.specPort)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                          <span>{isZh ? '端點清單' : 'Routes'}</span>
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 divide-y divide-slate-200/70 dark:divide-slate-800/80">
                        {plan.routes.map((route) => {
                          const fullUrl = `http://localhost:${activePort}${route.fullPath}`;
                          return (
                            <div
                              key={route.id}
                              className="px-3.5 py-2 flex items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="flex items-center gap-2 min-w-0 font-mono">
                                <span
                                  className={`px-1.5 py-0.5 rounded font-semibold shrink-0 ${
                                    METHOD_COLOR[route.method] ?? 'bg-slate-200 text-slate-700'
                                  }`}
                                >
                                  {route.method}
                                </span>
                                <span className="truncate text-slate-800 dark:text-slate-200" title={fullUrl}>
                                  {route.fullPath}
                                </span>
                                <span className="text-[10px] text-slate-400 shrink-0">
                                  ({route.opId})
                                </span>
                                {route.specFile && !route.specFile.startsWith('(') && (
                                  <DataSourceChip
                                    locale={locale}
                                    path={route.specFile}
                                    compact
                                    onInspectFile={onInspectSourceFile}
                                    className="hidden sm:inline-flex"
                                  />
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => copyText(`url-${route.id}`, fullUrl)}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400 text-[10px] cursor-pointer"
                                >
                                  {copiedId === `url-${route.id}` ? (
                                    <Check className="w-2.5 h-2.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-2.5 h-2.5" />
                                  )}
                                  <span>URL</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyText(`curl-${route.id}`, buildRouteCurl(activePort, route))
                                  }
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400 text-[10px] cursor-pointer"
                                >
                                  {copiedId === `curl-${route.id}` ? (
                                    <Check className="w-2.5 h-2.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-2.5 h-2.5" />
                                  )}
                                  <span>cURL</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Footer */}
      <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
        >
          {isZh ? '關閉' : 'Close'}
        </button>
      </div>
    </dialog>
  );
}
