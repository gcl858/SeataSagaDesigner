'use client';

import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Server,
  Zap,
  Play,
  FlaskConical,
  Plus,
  Trash2,
  RotateCcw,
  Download,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  Copy,
  Check,
  Search,
  Shield,
  ShieldOff,
  AlertTriangle,
  CheckCircle2,
  Clock,
  XCircle,
  Edit3,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type { ProjectSimulatorSession } from '@/lib/projectSim/projectSession';
import {
  buildOperationSampleRequest,
  extractOperationFieldDescriptors,
} from '@/lib/projectSim/openApiValidator';
import { buildCurlSnippet } from '@/lib/projectSim/mockServer';
import {
  DEFAULT_LIVE_HOST_PORT,
  joinOpenApiPath,
  parseOperationServerTarget,
} from '@/lib/projectSim/liveServerPlanner';
import { resolveOperationPath } from '@/lib/projectSim/entryGateway';
import TrafficLogInspector, {
  formatLogTimeFull,
  formatLogTimeShort,
} from './TrafficLogInspector';
import DataSourceChip from './DataSourceChip';
import type {
  ChaosOverrideMode,
  DryRunRuleResult,
  MockRule,
  SpelExplainNode,
  TrafficLogEntry,
} from '@/lib/projectSim/types';

const SIDEBAR_WIDTH_STORAGE_KEY = 'seata-mock-sidebar-width';
const DEFAULT_SIDEBAR_WIDTH = 356;
const MIN_SIDEBAR_WIDTH = 260;
const MAX_SIDEBAR_WIDTH = 640;

type SidebarTabId = 'endpoints' | 'journal';

interface ExternalMockServerPanelProps {
  session: ProjectSimulatorSession;
  locale: Locale;
  focusedOpId?: string | null;
  focusedRuleIndex?: number | null;
  livePortMap?: Record<number, number>;
  onInspectSourceFile?: (filePath: string) => void;
  onStateMutated: () => void;
}

function ExplainTreeView({ node, depth = 0 }: { node: SpelExplainNode; depth?: number }) {
  return (
    <div style={{ paddingLeft: depth * 14 }} className="font-mono text-[11px] leading-relaxed">
      <div className="flex items-center gap-1.5">
        <span className="text-slate-400">{depth > 0 ? '└' : '•'}</span>
        <span className="text-slate-500 dark:text-slate-400">[{node.nodeType}]</span>
        <span className="text-slate-800 dark:text-slate-200 break-all">{node.expression}</span>
        <span className="text-slate-400">⇒</span>
        <span
          className={
            node.error
              ? 'text-red-600 dark:text-red-400 font-semibold'
              : node.result === true
                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                : node.result === false
                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                  : 'text-blue-700 dark:text-blue-400 font-semibold'
          }
        >
          {node.error ? `ERROR: ${node.error}` : JSON.stringify(node.result)}
        </span>
      </div>
      {node.children?.map((child, idx) => (
        <ExplainTreeView key={idx} node={child} depth={depth + 1} />
      ))}
    </div>
  );
}

export default function ExternalMockServerPanel({
  session,
  locale,
  focusedOpId,
  focusedRuleIndex,
  livePortMap,
  onInspectSourceFile,
  onStateMutated,
}: ExternalMockServerPanelProps) {
  const isZh = locale === 'zh-TW';
  const externalOps = session.mockServer.getExternalOps();
  const opUniqueKey = (op: { specFile: string; opId: string }) => `${op.specFile}#${op.opId}`;
  const [opSearch, setOpSearch] = useState('');
  const initialOp =
    (focusedOpId
      ? externalOps.find((o) => opUniqueKey(o) === focusedOpId || o.opId === focusedOpId)
      : undefined) ?? externalOps[0];
  const [selectedOpKey, setSelectedOpKey] = useState<string>(
    initialOp ? opUniqueKey(initialOp) : ''
  );

  const selectedOp = useMemo(
    () => externalOps.find((o) => `${o.specFile}#${o.opId}` === selectedOpKey) ?? externalOps[0],
    [externalOps, selectedOpKey]
  );
  const selectedOpRef = selectedOp ? `${selectedOp.specFile}#${selectedOp.opId}` : '';

  const filteredOps = useMemo(() => {
    const q = opSearch.trim().toLowerCase();
    if (!q) return externalOps;
    return externalOps.filter(
      (o) =>
        o.opId.toLowerCase().includes(q) ||
        o.path.toLowerCase().includes(q) ||
        o.method.toLowerCase().includes(q)
    );
  }, [externalOps, opSearch]);

  // Rule inline editor state
  const [editingRuleIdx, setEditingRuleIdx] = useState<number | null>(null);
  const [editWhen, setEditWhen] = useState('');
  const [editHttpCode, setEditHttpCode] = useState('200');
  const [editDelayMs, setEditDelayMs] = useState('0');
  const [editName, setEditName] = useState('');
  const [editBodyJson, setEditBodyJson] = useState('{}');
  const [editError, setEditError] = useState<string | null>(null);

  // Live Tester & Dry-Run state (initialized lazily from initialOp)
  const [testPathParams, setTestPathParams] = useState<Record<string, string>>(() =>
    initialOp ? buildOperationSampleRequest(initialOp).pathParams : {}
  );
  const [testQueryParams, setTestQueryParams] = useState<Record<string, string>>(() =>
    initialOp ? buildOperationSampleRequest(initialOp).queryParams : {}
  );
  const [testBodyText, setTestBodyText] = useState<string>(() =>
    initialOp ? JSON.stringify(buildOperationSampleRequest(initialOp).body, null, 2) : '{}'
  );
  const [chaosHeader, setChaosHeader] = useState<string>('');
  const [adHocSpel, setAdHocSpel] = useState('');
  const [dryRunResults, setDryRunResults] = useState<{
    results: DryRunRuleResult[];
    winningIndex: number | null;
    adHocResult?: { value: unknown; booleanValue: boolean; trace: SpelExplainNode; error?: string };
  } | null>(null);
  const [liveTestRes, setLiveTestRes] = useState<{
    status: number;
    latencyMs: number;
    matchedRuleIndex: number | null;
    overrideApplied?: string;
    body: unknown;
    logId?: string;
  } | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);

  // Sidebar tab & resizable width state
  const [sidebarTab, setSidebarTab] = useState<SidebarTabId>('endpoints');
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    if (typeof window === 'undefined') return DEFAULT_SIDEBAR_WIDTH;
    try {
      const saved = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
      if (saved) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed >= MIN_SIDEBAR_WIDTH && parsed <= MAX_SIDEBAR_WIDTH) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage access failures in restricted environments
    }
    return DEFAULT_SIDEBAR_WIDTH;
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const resizingSidebarRef = useRef<{ startX: number; startW: number } | null>(null);
  const endpointsTabRef = useRef<HTMLButtonElement | null>(null);
  const journalTabRef = useRef<HTMLButtonElement | null>(null);

  const clampSidebarWidth = useCallback((w: number) => {
    const viewportCap =
      typeof window !== 'undefined'
        ? Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, window.innerWidth - 420))
        : MAX_SIDEBAR_WIDTH;
    return Math.round(Math.max(MIN_SIDEBAR_WIDTH, Math.min(viewportCap, w)));
  }, []);

  const persistSidebarWidth = useCallback((w: number) => {
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(w));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleStartSidebarResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    resizingSidebarRef.current = { startX: e.clientX, startW: sidebarWidth };
    setIsResizingSidebar(true);
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    let latestWidth = sidebarWidth;
    const onMove = (ev: PointerEvent) => {
      if (!resizingSidebarRef.current) return;
      const delta = ev.clientX - resizingSidebarRef.current.startX;
      latestWidth = clampSidebarWidth(resizingSidebarRef.current.startW + delta);
      setSidebarWidth(latestWidth);
    };
    const onUp = () => {
      resizingSidebarRef.current = null;
      setIsResizingSidebar(false);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      persistSidebarWidth(latestWidth);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleSidebarResizerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 40 : 16;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = clampSidebarWidth(sidebarWidth - step);
      setSidebarWidth(next);
      persistSidebarWidth(next);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = clampSidebarWidth(sidebarWidth + step);
      setSidebarWidth(next);
      persistSidebarWidth(next);
    } else if (e.key === 'Home' || e.key === 'Enter') {
      e.preventDefault();
      const next = clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
      setSidebarWidth(next);
      persistSidebarWidth(next);
    }
  };

  const handleSidebarTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const nextTab: SidebarTabId =
        e.key === 'Home'
          ? 'endpoints'
          : e.key === 'End'
            ? 'journal'
            : sidebarTab === 'endpoints'
              ? 'journal'
              : 'endpoints';
      setSidebarTab(nextTab);
      (nextTab === 'endpoints' ? endpointsTabRef : journalTabRef).current?.focus();
    }
  };

  // Traffic Journal filter & selection state
  const [journalSearch, setJournalSearch] = useState('');
  const [journalStatus, setJournalStatus] = useState<'' | '2xx' | '4xx' | '5xx'>('');
  const [journalOrigin, setJournalOrigin] = useState<'' | TrafficLogEntry['origin']>('');
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);
  const customRuleSeqRef = useRef(0);

  const handleSelectOp = (nextKey: string) => {
    setSelectedOpKey(nextKey);
    const nextOp = externalOps.find((o) => `${o.specFile}#${o.opId}` === nextKey);
    if (nextOp) {
      const sample = buildOperationSampleRequest(nextOp);
      setTestPathParams(sample.pathParams);
      setTestQueryParams(sample.queryParams);
      setTestBodyText(JSON.stringify(sample.body, null, 2));
    }
    setDryRunResults(null);
    setLiveTestRes(null);
    setEditingRuleIdx(null);
  };

  const selectedOpParamDescriptors = useMemo(
    () =>
      selectedOp
        ? extractOperationFieldDescriptors(selectedOp).filter(
            (f) => f.in === 'path' || f.in === 'query'
          )
        : [],
    [selectedOp]
  );

  const rules = selectedOpRef ? session.mockServer.getRulesForOp(selectedOpRef) : [];
  const inspections = selectedOpRef ? session.mockServer.getRuleInspections(selectedOpRef) : [];
  const globalChaos = session.mockServer.listChaosOverrides().find((c) => c.key === '*');
  const opChaos = selectedOp
    ? session.mockServer
        .listChaosOverrides()
        .find((c) => c.key === selectedOpRef || c.key === selectedOp.opId)
    : undefined;

  const startEditRule = (idx: number) => {
    const r = rules[idx];
    if (!r) return;
    setEditingRuleIdx(idx);
    setEditName(r.name ?? '');
    setEditWhen(String(r.when ?? ''));
    setEditHttpCode(String(r.httpcode ?? r.statusCode ?? r.status ?? 200));
    setEditDelayMs(String(r.delayMs ?? 0));
    setEditBodyJson(JSON.stringify(r.body ?? {}, null, 2));
    setEditError(null);
  };

  const saveEditedRule = () => {
    if (!selectedOp || editingRuleIdx === null) return;
    try {
      const parsedBody = JSON.parse(editBodyJson);
      const next = [...rules];
      next[editingRuleIdx] = {
        ...next[editingRuleIdx],
        name: editName.trim() || undefined,
        when: editWhen.trim() || 'true',
        httpcode: Number(editHttpCode) || 200,
        delayMs: Number(editDelayMs) || 0,
        body: parsedBody,
      };
      session.mockServer.setRulesForOp(selectedOpRef, next);
      setEditingRuleIdx(null);
      setEditError(null);
      onStateMutated();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Invalid JSON body');
    }
  };

  const handleToggleRule = (idx: number) => {
    if (!selectedOpRef) return;
    const next = rules.map((r, i) => (i === idx ? { ...r, enabled: r.enabled === false } : r));
    session.mockServer.setRulesForOp(selectedOpRef, next);
    onStateMutated();
  };

  const handleMoveRule = (idx: number, dir: -1 | 1) => {
    if (!selectedOpRef) return;
    const target = idx + dir;
    if (target < 0 || target >= rules.length) return;
    const next = [...rules];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    session.mockServer.setRulesForOp(selectedOpRef, next);
    onStateMutated();
  };

  const handleAddRule = () => {
    if (!selectedOp) return;
    customRuleSeqRef.current += 1;
    const fields = extractOperationFieldDescriptors(selectedOp);
    const firstBody = fields.find((f) => f.in === 'body');
    const firstPath = fields.find((f) => f.in === 'path');
    const firstQuery = fields.find((f) => f.in === 'query');
    const sampleVal = (v: unknown) =>
      typeof v === 'number' || typeof v === 'boolean' ? String(v) : `'${String(v ?? 'sample')}'`;
    const defaultWhen = firstBody
      ? `#root['${firstBody.name}'] == ${sampleVal(firstBody.example ?? 'sample')}`
      : firstPath
        ? `#path['${firstPath.name}'] == ${sampleVal(firstPath.example ?? 'sample')}`
        : firstQuery
          ? `#query['${firstQuery.name}'] == ${sampleVal(firstQuery.example ?? 'sample')}`
          : 'true';

    const templateBody =
      rules.length > 0 && rules[rules.length - 1]?.body && typeof rules[rules.length - 1].body === 'object'
        ? structuredClone(rules[rules.length - 1].body)
        : {
            status: 'CUSTOM_MOCK',
            message: 'Custom runtime mock rule matched',
          };

    const newRule: MockRule = {
      id: `${selectedOp.opId}#custom-${customRuleSeqRef.current}`,
      name: 'Custom Rule',
      when: defaultWhen,
      httpcode: 200,
      delayMs: 0,
      enabled: true,
      body: templateBody,
    };
    const next = [newRule, ...rules];
    session.mockServer.setRulesForOp(selectedOpRef, next);
    onStateMutated();
    setTimeout(() => startEditRule(0), 0);
  };

  const handleDeleteRule = (idx: number) => {
    if (!selectedOpRef) return;
    const next = rules.filter((_, i) => i !== idx);
    session.mockServer.setRulesForOp(selectedOpRef, next);
    if (editingRuleIdx === idx) setEditingRuleIdx(null);
    onStateMutated();
  };

  const handleDownloadRulesYaml = () => {
    if (!selectedOp || !selectedOpRef) return;
    const yaml = session.mockServer.exportRulesAsYaml(selectedOpRef);
    const blob = new Blob([yaml], { type: 'application/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedOp.opId}.rules.yaml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const setChaos = (key: string, mode: ChaosOverrideMode, extra?: { httpCode?: number; delayMs?: number; ruleIndex?: number }) => {
    session.mockServer.setChaosOverride({ key, mode, ...extra });
    onStateMutated();
  };

  const handleDryRun = () => {
    if (!selectedOp) return;
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(testBodyText);
    } catch {
      return;
    }
    const headers: Record<string, string> = chaosHeader ? { 'X-Mock-Scenario': chaosHeader } : {};
    const res = session.mockServer.dryRun(selectedOpRef, payload, {
      pathParams: testPathParams,
      queryParams: testQueryParams,
      headers,
      adHocSpel,
    });
    setDryRunResults(res);
  };

  const handleSendLiveTest = async () => {
    if (!selectedOp || !selectedOpRef) return;
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(testBodyText);
    } catch {
      return;
    }
    const headers: Record<string, string> = chaosHeader ? { 'X-Mock-Scenario': chaosHeader } : {};
    const resolvedPath = resolveOperationPath(selectedOp.path, testPathParams, testQueryParams);
    const res = await session.mockServer.execute(selectedOpRef, {
      method: selectedOp.method,
      path: resolvedPath,
      body: payload,
      pathParams: testPathParams,
      queryParams: testQueryParams,
      headers,
      origin: 'mock-tester',
    });
    setLiveTestRes({
      status: res.status,
      latencyMs: res.latencyMs,
      matchedRuleIndex: res.matchedRuleIndex,
      overrideApplied: res.overrideApplied,
      body: res.body,
      logId: res.logEntry?.id,
    });
    onStateMutated();
  };

  const allLogs = session.mockServer.getLogs();
  const errorLogCount = useMemo(
    () => allLogs.filter((l) => l.responseStatus >= 400).length,
    [allLogs]
  );
  const qJournal = journalSearch.trim().toLowerCase();
  const filteredLogs = useMemo(
    () =>
      allLogs.filter((log) => {
        if (journalStatus === '2xx' && (log.responseStatus < 200 || log.responseStatus >= 300))
          return false;
        if (journalStatus === '4xx' && (log.responseStatus < 400 || log.responseStatus >= 500))
          return false;
        if (journalStatus === '5xx' && log.responseStatus < 500) return false;
        if (journalOrigin && log.origin !== journalOrigin) return false;
        if (!qJournal) return true;
        return (
          log.opId.toLowerCase().includes(qJournal) ||
          log.path.toLowerCase().includes(qJournal) ||
          (log.sagaStateName ?? '').toLowerCase().includes(qJournal) ||
          (log.executionId ?? '').toLowerCase().includes(qJournal) ||
          String(log.responseStatus).includes(qJournal)
        );
      }),
    [allLogs, journalStatus, journalOrigin, qJournal]
  );

  const selectedLogIndex = useMemo(() => {
    if (filteredLogs.length === 0) return -1;
    if (selectedLogId) {
      const idx = filteredLogs.findIndex((l) => l.id === selectedLogId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [filteredLogs, selectedLogId]);

  const selectedLog: TrafficLogEntry | null =
    selectedLogIndex >= 0 ? filteredLogs[selectedLogIndex] : null;

  const findExternalOpForLog = useCallback(
    (log: TrafficLogEntry) =>
      externalOps.find((o) => o.opId === log.opId || `${o.specFile}#${o.opId}` === log.opId),
    [externalOps]
  );

  const handleOpenLogInTester = (log: TrafficLogEntry) => {
    const matchedOp = findExternalOpForLog(log);
    if (!matchedOp) return;
    const key = `${matchedOp.specFile}#${matchedOp.opId}`;
    setSelectedOpKey(key);
    setTestPathParams(log.pathParams ? { ...log.pathParams } : {});
    setTestQueryParams(log.queryParams ? { ...log.queryParams } : {});
    setTestBodyText(
      log.requestBody !== undefined ? JSON.stringify(log.requestBody, null, 2) : '{}'
    );
    setDryRunResults(null);
    setLiveTestRes(null);
    setEditingRuleIdx(null);
    setSidebarTab('endpoints');
  };

  const handleJumpToLogEndpoint = (log: TrafficLogEntry) => {
    const matchedOp = findExternalOpForLog(log);
    if (!matchedOp) return;
    handleSelectOp(`${matchedOp.specFile}#${matchedOp.opId}`);
    setSidebarTab('endpoints');
  };

  const handleExportFilteredLogs = () => {
    const blob = new Blob([JSON.stringify(filteredLogs, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `traffic-journal-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const maskPii = session.mockServer.getMaskPiiInLogs();

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden bg-slate-50/50 dark:bg-slate-950">
      {/* LEFT SIDEBAR: Tabbed Master Pane (External Mock Endpoints | Live Traffic Journal) */}
      <aside
        style={{ width: sidebarWidth }}
        className="shrink-0 h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
      >
        {/* Sidebar Tablist */}
        <div
          role="tablist"
          aria-label={isZh ? 'Mock Server 左側檢視切換' : 'Mock Server sidebar views'}
          className="flex flex-nowrap border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 shrink-0"
        >
          <button
            ref={endpointsTabRef}
            id="mock-sidebar-tab-endpoints"
            type="button"
            role="tab"
            aria-selected={sidebarTab === 'endpoints'}
            tabIndex={sidebarTab === 'endpoints' ? 0 : -1}
            data-testid="mock-tab-endpoints"
            onClick={() => setSidebarTab('endpoints')}
            onKeyDown={handleSidebarTabKeyDown}
            title={isZh ? 'External Mock 端點' : 'External Mock Endpoints'}
            className={`relative flex-1 min-w-0 flex items-center justify-center gap-1.5 px-2.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
              sidebarTab === 'endpoints'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 after:content-[""] after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-blue-600 dark:after:border-blue-400'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/40'
            }`}
          >
            <Server className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{isZh ? 'External Mock 端點' : 'Mock Endpoints'}</span>
            <span className="font-mono text-[10px] px-1.5 py-0.25 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
              {externalOps.length}
            </span>
          </button>

          <button
            ref={journalTabRef}
            id="mock-sidebar-tab-journal"
            type="button"
            role="tab"
            aria-selected={sidebarTab === 'journal'}
            tabIndex={sidebarTab === 'journal' ? 0 : -1}
            data-testid="mock-tab-journal"
            onClick={() => setSidebarTab('journal')}
            onKeyDown={handleSidebarTabKeyDown}
            title={isZh ? '即時流量日誌 (Live Traffic Journal)' : 'Live Traffic Journal'}
            className={`relative flex-1 min-w-0 flex items-center justify-center gap-1.5 px-2.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
              sidebarTab === 'journal'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 after:content-[""] after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-blue-600 dark:after:border-blue-400'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/40'
            }`}
          >
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{isZh ? '即時流量日誌' : 'Live Traffic'}</span>
            <span
              className={`font-mono text-[10px] px-1.5 py-0.25 rounded-full tabular-nums shrink-0 ${
                errorLogCount > 0
                  ? 'bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300'
                  : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {allLogs.length}
            </span>
          </button>
        </div>

        {/* TAB PANEL 1: External Mock Endpoints */}
        {sidebarTab === 'endpoints' && (
          <div
            role="tabpanel"
            aria-labelledby="mock-sidebar-tab-endpoints"
            className="flex-1 flex flex-col min-h-0 overflow-hidden"
          >
            <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={opSearch}
                  onChange={(e) => setOpSearch(e.target.value)}
                  placeholder={isZh ? '搜尋 opId 或路徑…' : 'Search opId or path…'}
                  className="w-full h-7 pl-7 pr-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredOps.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
                  {isZh ? '無符合的外部端點。' : 'No external mock operations found.'}
                </div>
              ) : (
                filteredOps.map((op) => {
                  const opRef = `${op.specFile}#${op.opId}`;
                  const isSelected = opRef === selectedOpRef;
                  const chaos = session.mockServer
                    .listChaosOverrides()
                    .find((c) => c.key === opRef || c.key === op.opId);
                  const attempts = session.mockServer.getAttemptCount(opRef);
                  return (
                    <button
                      key={opRef}
                      type="button"
                      onClick={() => handleSelectOp(opRef)}
                      className={`w-full text-left px-3 py-2.5 transition-colors cursor-pointer space-y-1 ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/40 border-l-2 border-blue-600'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {op.opId}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 shrink-0 tabular-nums">
                          {op.rules.length}R · #{attempts}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        <span className="font-semibold text-blue-700 dark:text-blue-400 mr-1">
                          {op.method}
                        </span>
                        {op.path}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 dark:text-slate-500 truncate" title={op.specFile}>
                        {op.specFile.split('/').pop()}
                        {op.rulesFile ? ` · ${op.rulesFile.split('/').pop()}` : ''}
                      </div>
                      {chaos && (
                        <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-mono font-semibold">
                          <Zap className="w-2.5 h-2.5" />
                          <span>
                            {chaos.mode}
                            {chaos.httpCode ? `:${chaos.httpCode}` : ''}
                          </span>
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Global Chaos Override Bar */}
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2 shrink-0">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  <span>{isZh ? '全域 Chaos 注入 (*)' : 'Global Chaos (*)'}</span>
                </span>
                <span className="font-mono text-[10px] text-amber-700 dark:text-amber-400">
                  {globalChaos ? globalChaos.mode : 'OFF'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setChaos('*', 'FORCE_HTTP', { httpCode: 500 })}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  Global 500
                </button>
                <button
                  type="button"
                  onClick={() => setChaos('*', 'FORCE_DELAY', { delayMs: 1500 })}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-amber-200 dark:border-amber-900 bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                >
                  Delay 1.5s
                </button>
                <button
                  type="button"
                  onClick={() => setChaos('*', 'FORCE_BUSINESS_FAIL')}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-orange-200 dark:border-orange-900 bg-white dark:bg-slate-900 text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer"
                >
                  Biz Fail
                </button>
                <button
                  type="button"
                  onClick={() => {
                    session.mockServer.clearAllChaosOverrides();
                    onStateMutated();
                  }}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {isZh ? '清除全部' : 'Clear All'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  session.mockServer.resetAttemptCounters();
                  onStateMutated();
                }}
                className="w-full py-1 text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                {isZh ? '重設所有 #attempt 計數器' : 'Reset All #attempt Counters'}
              </button>
            </div>
          </div>
        )}

        {/* TAB PANEL 2: Live Traffic Journal */}
        {sidebarTab === 'journal' && (
          <div
            role="tabpanel"
            aria-labelledby="mock-sidebar-tab-journal"
            className="flex-1 flex flex-col min-h-0 overflow-hidden"
          >
            {/* Compact Filter & Action Header */}
            <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2 shrink-0 bg-slate-50/40 dark:bg-slate-950/30">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={journalSearch}
                  onChange={(e) => setJournalSearch(e.target.value)}
                  placeholder={isZh ? '篩選 opId、路徑、節點、狀態…' : 'Filter opId, path, state, status…'}
                  className="w-full h-7 pl-7 pr-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <select
                  aria-label={isZh ? '篩選 HTTP 狀態' : 'Filter HTTP status'}
                  value={journalStatus}
                  onChange={(e) => setJournalStatus(e.target.value as '' | '2xx' | '4xx' | '5xx')}
                  className="h-7 px-2 text-[11px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  <option value="">{isZh ? '全部狀態' : 'All Status'}</option>
                  <option value="2xx">2xx</option>
                  <option value="4xx">4xx</option>
                  <option value="5xx">5xx</option>
                </select>
                <select
                  aria-label={isZh ? '篩選流量來源' : 'Filter traffic origin'}
                  value={journalOrigin}
                  onChange={(e) =>
                    setJournalOrigin(e.target.value as '' | TrafficLogEntry['origin'])
                  }
                  className="h-7 px-2 text-[11px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  <option value="">{isZh ? '全部來源' : 'All Origins'}</option>
                  <option value="entry-api">entry-api</option>
                  <option value="saga-internal">saga-internal</option>
                  <option value="mock-tester">mock-tester</option>
                  <option value="scenario-runner">scenario-runner</option>
                </select>
              </div>

              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    session.updateConfig({ maskPiiInLogs: !maskPii });
                    onStateMutated();
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border cursor-pointer ${
                    maskPii
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {maskPii ? <Shield className="w-3 h-3" /> : <ShieldOff className="w-3 h-3" />}
                  <span>{isZh ? 'PII 遮罩' : 'PII Mask'}</span>
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={filteredLogs.length === 0}
                    onClick={handleExportFilteredLogs}
                    title={isZh ? '匯出目前篩選結果 (JSON)' : 'Export filtered logs (JSON)'}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>{isZh ? '匯出' : 'Export'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={allLogs.length === 0}
                    onClick={() => {
                      session.mockServer.clearLogs();
                      setSelectedLogId(null);
                      onStateMutated();
                    }}
                    className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    {isZh ? '清空' : 'Clear'}
                  </button>
                </div>
              </div>
            </div>

            {/* Active Global Chaos Awareness Strip */}
            {globalChaos && (
              <div className="px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 flex items-center justify-between gap-2 text-[11px] shrink-0">
                <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-800 dark:text-amber-300 truncate">
                  <Zap className="w-3 h-3 shrink-0" />
                  <span>Chaos: {globalChaos.mode}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    session.mockServer.clearAllChaosOverrides();
                    onStateMutated();
                  }}
                  className="text-[10px] font-medium text-amber-700 dark:text-amber-300 hover:underline shrink-0 cursor-pointer"
                >
                  {isZh ? '清除' : 'Clear'}
                </button>
              </div>
            )}

            {/* Traffic Log Master List */}
            <div
              role="listbox"
              aria-label={isZh ? '即時流量日誌清單' : 'Live traffic journal list'}
              className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80"
              onKeyDown={(e) => {
                if (filteredLogs.length === 0) return;
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  const nextIdx = Math.min(filteredLogs.length - 1, selectedLogIndex + 1);
                  setSelectedLogId(filteredLogs[nextIdx].id);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  const prevIdx = Math.max(0, selectedLogIndex - 1);
                  setSelectedLogId(filteredLogs[prevIdx].id);
                }
              }}
            >
              {filteredLogs.length === 0 ? (
                <div className="p-6 text-xs text-slate-400 text-center space-y-1">
                  <div>
                    {allLogs.length === 0
                      ? isZh
                        ? '尚無流量紀錄。'
                        : 'No traffic entries yet.'
                      : isZh
                        ? '無符合篩選條件的流量紀錄。'
                        : 'No traffic entries match your filters.'}
                  </div>
                  {(journalSearch || journalStatus || journalOrigin) && (
                    <button
                      type="button"
                      onClick={() => {
                        setJournalSearch('');
                        setJournalStatus('');
                        setJournalOrigin('');
                      }}
                      className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {isZh ? '重設篩選條件' : 'Reset filters'}
                    </button>
                  )}
                </div>
              ) : (
                filteredLogs.map((log: TrafficLogEntry) => {
                  const isSelected = selectedLog?.id === log.id;
                  const isSuccess = log.responseStatus >= 200 && log.responseStatus < 300;
                  const hasWarnings = (log.validationWarnings?.length ?? 0) > 0;
                  return (
                    <button
                      key={log.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-testid={`traffic-log-item-${log.id}`}
                      onClick={() => setSelectedLogId(log.id)}
                      className={`w-full text-left px-3 py-2 transition-colors cursor-pointer space-y-1 ${
                        isSelected
                          ? 'bg-blue-50/80 dark:bg-blue-950/40 border-l-2 border-blue-600'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      {/* Row 1: Status + Timestamp + Latency/Rule */}
                      <div className="flex items-center justify-between gap-1.5 font-mono text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isSuccess ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                          )}
                          <span
                            className={`font-bold tabular-nums ${
                              isSuccess
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : log.responseStatus >= 500
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-orange-600 dark:text-orange-400'
                            }`}
                          >
                            {log.responseStatus}
                          </span>
                          <span
                            title={formatLogTimeFull(log.timestamp)}
                            className="inline-flex items-center gap-0.5 text-[10px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0"
                          >
                            <Clock className="w-2.5 h-2.5 text-slate-400" />
                            <span>{formatLogTimeShort(log.timestamp)}</span>
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-slate-500 shrink-0 tabular-nums">
                          {hasWarnings && (
                            <span title={isZh ? '含契約驗證警告' : 'Has validation warnings'}>
                              <AlertTriangle className="w-3 h-3 text-amber-500" />
                            </span>
                          )}
                          {log.matchedRuleIndex !== null && (
                            <span className="text-slate-500 dark:text-slate-400">
                              R#{log.matchedRuleIndex + 1}
                            </span>
                          )}
                          {log.overrideApplied && (
                            <span className="text-amber-600 dark:text-amber-400 font-semibold">
                              {log.overrideApplied}
                            </span>
                          )}
                          <span>{log.latencyMs}ms</span>
                        </div>
                      </div>

                      {/* Row 2: Method + Path */}
                      <div className="font-mono text-[11px] truncate text-slate-800 dark:text-slate-200">
                        <span className="font-semibold text-blue-700 dark:text-blue-400 mr-1.5">
                          {log.method}
                        </span>
                        <span title={log.path}>{log.path}</span>
                      </div>

                      {/* Row 3: Origin + Saga State / opId */}
                      <div className="flex items-center gap-1.5 min-w-0 font-mono text-[10px]">
                        <span className="px-1 py-0.25 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                          {log.origin}
                        </span>
                        {log.sagaStateName ? (
                          <span className="text-sky-600 dark:text-sky-400 truncate">
                            @{log.sagaStateName}
                          </span>
                        ) : (
                          log.opId && (
                            <span className="text-slate-400 dark:text-slate-500 truncate">
                              {log.opId}
                            </span>
                          )
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </aside>

      {/* VERTICAL DRAG RESIZE HANDLE */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={isZh ? '調整左側面板寬度（雙擊重設）' : 'Resize sidebar width (double-click to reset)'}
        aria-valuenow={sidebarWidth}
        aria-valuemin={MIN_SIDEBAR_WIDTH}
        aria-valuemax={MAX_SIDEBAR_WIDTH}
        tabIndex={0}
        data-testid="mock-sidebar-resizer"
        title={isZh ? '拖曳調整寬度（雙擊重設預設寬度）' : 'Drag to resize (double-click to reset)'}
        onPointerDown={handleStartSidebarResize}
        onDoubleClick={() => {
          const next = clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
          setSidebarWidth(next);
          persistSidebarWidth(next);
        }}
        onKeyDown={handleSidebarResizerKeyDown}
        className={`w-1.5 shrink-0 cursor-col-resize relative group transition-colors focus-visible:outline-none focus-visible:bg-blue-500/60 ${
          isResizingSidebar
            ? 'bg-blue-500/60'
            : 'bg-transparent hover:bg-blue-500/35'
        }`}
      >
        <div
          className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-8 rounded-full transition-opacity ${
            isResizingSidebar
              ? 'bg-blue-600 opacity-100'
              : 'bg-slate-400/70 dark:bg-slate-600 opacity-0 group-hover:opacity-100'
          }`}
        />
      </div>

      {/* MAIN CONTENT: Context-aware based on active sidebar tab */}
      {sidebarTab === 'journal' ? (
        <TrafficLogInspector
          log={selectedLog}
          totalFilteredCount={filteredLogs.length}
          currentIndex={selectedLogIndex}
          locale={locale}
          maskPii={maskPii}
          canOpenInTester={Boolean(selectedLog && findExternalOpForLog(selectedLog))}
          sourceSpecFile={selectedLog ? findExternalOpForLog(selectedLog)?.specFile : undefined}
          sourceRuleFile={(() => {
            if (!selectedLog) return undefined;
            const matchedOp = findExternalOpForLog(selectedLog);
            if (!matchedOp || selectedLog.matchedRuleIndex === null) return undefined;
            const opKey = `${matchedOp.specFile}#${matchedOp.opId}`;
            return session.mockServer.getRulesForOp(opKey)[selectedLog.matchedRuleIndex]?.sourceFile;
          })()}
          onInspectSourceFile={onInspectSourceFile}
          onSelectPrev={() => {
            if (selectedLogIndex > 0) {
              setSelectedLogId(filteredLogs[selectedLogIndex - 1].id);
            }
          }}
          onSelectNext={() => {
            if (selectedLogIndex >= 0 && selectedLogIndex < filteredLogs.length - 1) {
              setSelectedLogId(filteredLogs[selectedLogIndex + 1].id);
            }
          }}
          onOpenInTester={handleOpenLogInTester}
          onJumpToEndpoint={handleJumpToLogEndpoint}
        />
      ) : (
        <div className="flex-1 min-w-0 overflow-y-auto p-4 space-y-4">
        {selectedOp && (
          <>
            {/* SECTION 1: Rule Chain & Per-Op Chaos */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-mono text-[11px] font-semibold">
                      {selectedOp.method}
                    </span>
                    <h2 className="text-sm font-semibold font-mono text-slate-900 dark:text-slate-100 truncate">
                      {selectedOp.opId}
                    </h2>
                    <span className="text-xs font-mono text-slate-500 truncate">
                      {selectedOp.path}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <DataSourceChip
                      locale={locale}
                      prefix="OpenAPI"
                      path={selectedOp.specFile}
                      onInspectFile={onInspectSourceFile}
                    />
                    {selectedOp.rulesFiles.length > 0 ? (
                      selectedOp.rulesFiles.map((rf) => (
                        <DataSourceChip
                          key={rf}
                          locale={locale}
                          prefix={isZh ? '規則檔' : 'Rules'}
                          path={rf}
                          detail={
                            selectedOp.ruleDiscoveryMode === 'convention'
                              ? isZh
                                ? '依慣例命名自動探索載入'
                                : 'Auto-discovered by convention'
                              : isZh
                                ? '透過 x-mock-rules-include 載入'
                                : 'Loaded via x-mock-rules-include'
                          }
                          onInspectFile={onInspectSourceFile}
                        />
                      ))
                    ) : selectedOp.ruleDiscoveryMode === 'inline' ? (
                      <DataSourceChip
                        locale={locale}
                        prefix={isZh ? '規則' : 'Rules'}
                        path={selectedOp.specFile}
                        label={isZh ? '內嵌 x-mock-rules' : 'Inline x-mock-rules'}
                        onInspectFile={onInspectSourceFile}
                      />
                    ) : (
                      <DataSourceChip
                        locale={locale}
                        kind="synthetic"
                        label={isZh ? '無規則檔（OpenAPI 2xx 合成）' : 'No rules (OpenAPI 2xx fallback)'}
                      />
                    )}
                  </div>
                </div>

                {/* Per-Operation Chaos + Rule Actions */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      opChaos?.mode === 'FORCE_HTTP'
                        ? setChaos(selectedOpRef, 'NORMAL')
                        : setChaos(selectedOpRef, 'FORCE_HTTP', { httpCode: 500 })
                    }
                    className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                      opChaos?.mode === 'FORCE_HTTP'
                        ? 'bg-red-600 text-white border-red-600'
                        : 'border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                    }`}
                  >
                    Force 500
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      opChaos?.mode === 'FORCE_BUSINESS_FAIL'
                        ? setChaos(selectedOpRef, 'NORMAL')
                        : setChaos(selectedOpRef, 'FORCE_BUSINESS_FAIL')
                    }
                    className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                      opChaos?.mode === 'FORCE_BUSINESS_FAIL'
                        ? 'bg-orange-600 text-white border-orange-600'
                        : 'border-orange-200 dark:border-orange-900 text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40'
                    }`}
                  >
                    Biz Fail
                  </button>
                  {opChaos && (
                    <button
                      type="button"
                      onClick={() => setChaos(selectedOpRef, 'NORMAL')}
                      className="px-2 py-1 text-[11px] font-medium rounded bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100 cursor-pointer"
                    >
                      {isZh ? '恢復正常' : 'Normal'}
                    </button>
                  )}
                  <span className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
                  <button
                    type="button"
                    onClick={handleAddRule}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{isZh ? '新增規則' : 'Add Rule'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      session.mockServer.resetRulesForOp(selectedOpRef);
                      setEditingRuleIdx(null);
                      onStateMutated();
                    }}
                    title={isZh ? '還原專案原始規則' : 'Reset to original rules'}
                    className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadRulesYaml}
                    title={isZh ? '下載修改後的 .rules.yaml' : 'Export .rules.yaml'}
                    className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {rules.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
                    {isZh
                      ? '此端點未設定 SpringEL 規則，將自動使用 OpenAPI 2xx 範例或 Schema 合成預設回應。'
                      : 'No SpringEL rules configured. Calls fall back to OpenAPI 2xx example/schema synthesis.'}
                  </div>
                ) : (
                  rules.map((rule, idx) => {
                    const insp = inspections[idx];
                    const isForced = opChaos?.mode === 'FORCE_RULE' && opChaos.ruleIndex === idx;
                    const isFocused = focusedOpId === selectedOp.opId && focusedRuleIndex === idx;
                    const isEditing = editingRuleIdx === idx;
                    const httpCode = Number(rule.httpcode ?? rule.statusCode ?? rule.status ?? 200);
                    const dryMatch = dryRunResults?.results[idx];

                    return (
                      <div
                        key={rule.id}
                        className={`p-3 text-xs transition-colors ${
                          isFocused
                            ? 'bg-blue-50/60 dark:bg-blue-950/30'
                            : rule.enabled === false
                              ? 'opacity-50 bg-slate-50/40 dark:bg-slate-950/40'
                              : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={rule.enabled !== false}
                              onChange={() => handleToggleRule(idx)}
                              aria-label={`Toggle rule ${idx + 1}`}
                              className="rounded cursor-pointer"
                            />
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              #{idx + 1}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold ${
                                httpCode >= 500
                                  ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                  : httpCode >= 400
                                    ? 'bg-orange-100 text-orange-700'
                                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              }`}
                            >
                              HTTP {httpCode}
                            </span>
                            <code className="font-mono text-xs text-slate-800 dark:text-slate-100 break-all">
                              {rule.when}
                            </code>
                            {insp && !insp.valid && (
                              <span
                                title={insp.error}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px]"
                              >
                                <AlertTriangle className="w-3 h-3" />
                                SpEL Error
                              </span>
                            )}
                            {insp?.valid && Object.keys(insp.sentinels).length > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-mono text-[10px]">
                                {Object.entries(insp.sentinels)
                                  .map(([k, v]) => `${k}=${String(v)}`)
                                  .join(', ')}
                              </span>
                            )}
                            {dryMatch && (
                              <span
                                className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold ${
                                  dryMatch.status === 'MATCHED'
                                    ? 'bg-emerald-600 text-white'
                                    : dryMatch.status === 'ERROR'
                                      ? 'bg-red-600 text-white'
                                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {dryMatch.status}
                                {dryRunResults?.winningIndex === idx ? ' ★' : ''}
                              </span>
                            )}
                            {!rule.sourceFile ? (
                              <DataSourceChip
                                locale={locale}
                                kind="override"
                                label={isZh ? '記憶體新增' : 'In-Memory'}
                              />
                            ) : selectedOp.rulesFiles.length > 1 ? (
                              <DataSourceChip
                                locale={locale}
                                path={rule.sourceFile}
                                compact
                                onInspectFile={onInspectSourceFile}
                              />
                            ) : null}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                isForced
                                  ? setChaos(selectedOpRef, 'NORMAL')
                                  : setChaos(selectedOpRef, 'FORCE_RULE', { ruleIndex: idx })
                              }
                              className={`px-1.5 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                                isForced
                                  ? 'bg-indigo-600 text-white'
                                  : 'text-indigo-700 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50'
                              }`}
                            >
                              {isForced ? (isZh ? '已強制命中' : 'Forced') : isZh ? '強制命中' : 'Force'}
                            </button>
                            <button
                              type="button"
                              onClick={() => (isEditing ? setEditingRuleIdx(null) : startEditRule(idx))}
                              className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title={isZh ? '編輯規則' : 'Edit rule'}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMoveRule(idx, -1)}
                              className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                              title={isZh ? '上移' : 'Move up'}
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === rules.length - 1}
                              onClick={() => handleMoveRule(idx, 1)}
                              className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                              title={isZh ? '下移' : 'Move down'}
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRule(idx)}
                              className="p-1 rounded text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              title={isZh ? '刪除規則' : 'Delete rule'}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* Inline Rule Editor */}
                        {isEditing ? (
                          <div className="mt-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-blue-200 dark:border-blue-900 space-y-2">
                            <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                              <label className="md:col-span-2 block space-y-0.5">
                                <span className="text-[11px] font-mono text-slate-500">when (SpEL)</span>
                                <input
                                  type="text"
                                  value={editWhen}
                                  onChange={(e) => setEditWhen(e.target.value)}
                                  className="w-full h-7 px-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                                />
                              </label>
                              <label className="block space-y-0.5">
                                <span className="text-[11px] font-mono text-slate-500">httpcode</span>
                                <input
                                  type="number"
                                  value={editHttpCode}
                                  onChange={(e) => setEditHttpCode(e.target.value)}
                                  className="w-full h-7 px-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                                />
                              </label>
                              <label className="block space-y-0.5">
                                <span className="text-[11px] font-mono text-slate-500">delayMs</span>
                                <input
                                  type="number"
                                  value={editDelayMs}
                                  onChange={(e) => setEditDelayMs(e.target.value)}
                                  className="w-full h-7 px-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                                />
                              </label>
                            </div>
                            <label className="block space-y-0.5">
                              <span className="text-[11px] font-mono text-slate-500">
                                body (JSON, supports ${'{#root[...]}'})
                              </span>
                              <textarea
                                rows={5}
                                spellCheck={false}
                                value={editBodyJson}
                                onChange={(e) => setEditBodyJson(e.target.value)}
                                className="w-full p-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                              />
                            </label>
                            {editError && (
                              <p className="text-[11px] text-red-600 font-mono">{editError}</p>
                            )}
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingRuleIdx(null)}
                                className="px-2.5 py-1 text-xs rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {isZh ? '取消' : 'Cancel'}
                              </button>
                              <button
                                type="button"
                                onClick={saveEditedRule}
                                className="px-3 py-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
                              >
                                {isZh ? '套用至記憶體規則' : 'Save Rule'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <pre className="mt-1.5 ml-6 p-2 rounded bg-slate-50 dark:bg-slate-950 text-[11px] font-mono text-slate-600 dark:text-slate-300 overflow-x-auto max-h-24">
                            {JSON.stringify(rule.body, null, 2)}
                          </pre>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* SECTION 2: Mock API Tester & SpEL Dry-Run explain() */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <FlaskConical className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>{isZh ? '單點 Mock 測試與 SpEL Dry-Run AST 除錯' : 'Live Mock Tester & SpEL Dry-Run (explain)'}</span>
                </h3>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Per-request X-Mock-Scenario"
                    value={chaosHeader}
                    onChange={(e) => setChaosHeader(e.target.value)}
                    className="h-7 px-2 text-[11px] font-mono bg-slate-100 dark:bg-slate-800 rounded border-0"
                  >
                    <option value="">X-Mock-Scenario: (None)</option>
                    <option value="http:500">http:500</option>
                    <option value="transport">transport</option>
                    <option value="business">business</option>
                    <option value="success">success</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleDryRun}
                    data-testid="btn-mock-dry-run"
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 cursor-pointer"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    <span>Dry-Run (explain)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSendLiveTest}
                    data-testid="btn-mock-send-live"
                    className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded-md bg-blue-700 hover:bg-blue-800 text-white cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{isZh ? '送出測試' : 'Send Test'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-2">
                  <input
                    type="text"
                    value={adHocSpel}
                    onChange={(e) => setAdHocSpel(e.target.value)}
                    placeholder={
                      isZh
                        ? "選填 Ad-hoc SpEL 測試（例如 #root['field'] == 'value' || #path['id'] == '123'）"
                        : "Optional ad-hoc SpEL (e.g. #root['field'] == 'value' || #path['id'] == '123')"
                    }
                    className="w-full h-7 px-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                  />
                  {selectedOpParamDescriptors.length > 0 && (
                    <div className="grid grid-cols-2 gap-1.5 p-2 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      {selectedOpParamDescriptors.map((p) => {
                        const val =
                          p.in === 'path'
                            ? (testPathParams[p.name] ?? '')
                            : (testQueryParams[p.name] ?? '');
                        return (
                          <label key={`${p.in}-${p.name}`} className="block space-y-0.5">
                            <span className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                              <span className="truncate">{p.name}</span>
                              <span className="uppercase">{p.in}</span>
                            </span>
                            <input
                              type="text"
                              value={val}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                if (p.in === 'path') {
                                  setTestPathParams((prev) => ({ ...prev, [p.name]: nextVal }));
                                } else {
                                  setTestQueryParams((prev) => ({ ...prev, [p.name]: nextVal }));
                                }
                              }}
                              className="w-full h-6 px-1.5 text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                            />
                          </label>
                        );
                      })}
                    </div>
                  )}
                  <textarea
                    rows={7}
                    spellCheck={false}
                    value={testBodyText}
                    onChange={(e) => setTestBodyText(e.target.value)}
                    className="w-full p-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                  />
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        let bodyParsed: unknown;
                        try {
                          bodyParsed = JSON.parse(testBodyText);
                        } catch {
                          bodyParsed = {};
                        }
                        const target = parseOperationServerTarget(selectedOp, DEFAULT_LIVE_HOST_PORT);
                        const liveBoundPort = livePortMap?.[target.port];
                        const serverBase = liveBoundPort
                          ? `http://localhost:${liveBoundPort}`
                          : (selectedOp.spec?.servers as Array<{ url?: string }> | undefined)?.[0]?.url?.replace(
                              /\/+$/,
                              ''
                            ) || `http://localhost:${target.port}`;
                        const fullPath = liveBoundPort
                          ? joinOpenApiPath(target.basePath, selectedOp.path)
                          : selectedOp.path;
                        const snippet = buildCurlSnippet('bash', {
                          method: selectedOp.method,
                          url: `${serverBase}${resolveOperationPath(fullPath, testPathParams, testQueryParams)}`,
                          headers: chaosHeader ? { 'X-Mock-Scenario': chaosHeader } : {},
                          body: selectedOp.method === 'GET' ? undefined : bodyParsed,
                        });
                        navigator.clipboard?.writeText(snippet);
                        setCopiedCurl(true);
                        setTimeout(() => setCopiedCurl(false), 1500);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-blue-700 cursor-pointer"
                    >
                      {copiedCurl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedCurl ? (isZh ? '已複製 cURL' : 'Copied cURL') : 'Copy cURL'}</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {dryRunResults ? (
                    <div className="p-2.5 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 max-h-56 overflow-y-auto">
                      <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-400">
                        {dryRunResults.winningIndex !== null
                          ? isZh
                            ? `Dry-Run 命中規則 #${dryRunResults.winningIndex + 1}`
                            : `Dry-Run Matched Rule #${dryRunResults.winningIndex + 1}`
                          : isZh
                            ? '未命中任何規則（將走 OpenAPI 預設回應）'
                            : 'No rule matched (OpenAPI fallback)'}
                      </div>
                      {dryRunResults.adHocResult && (
                        <div className="p-2 rounded bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900">
                          <div className="text-[10px] font-semibold text-indigo-600 mb-1">
                            Ad-hoc SpEL AST Explain
                          </div>
                          <ExplainTreeView node={dryRunResults.adHocResult.trace} />
                        </div>
                      )}
                      {dryRunResults.results.map((r) => (
                        <div
                          key={r.ruleId}
                          className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1"
                        >
                          <div className="flex items-center justify-between text-[11px] font-mono">
                            <span>Rule #{r.index + 1} (HTTP {r.httpcode})</span>
                            <span
                              className={
                                r.status === 'MATCHED'
                                  ? 'text-emerald-600 font-bold'
                                  : r.status === 'ERROR'
                                    ? 'text-red-600 font-bold'
                                    : 'text-slate-400'
                              }
                            >
                              {r.status}
                            </span>
                          </div>
                          {r.explainTrace && <ExplainTreeView node={r.explainTrace} />}
                        </div>
                      ))}
                    </div>
                  ) : liveTestRes ? (
                    <div className="p-2.5 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="font-bold text-slate-800 dark:text-slate-100">
                          HTTP {liveTestRes.status} · {liveTestRes.latencyMs}ms
                        </span>
                        <span className="text-slate-500">
                          {liveTestRes.overrideApplied
                            ? `Override: ${liveTestRes.overrideApplied}`
                            : liveTestRes.matchedRuleIndex !== null
                              ? `Rule #${liveTestRes.matchedRuleIndex + 1}`
                              : 'Fallback'}
                        </span>
                      </div>
                      <pre className="text-[11px] font-mono text-slate-700 dark:text-slate-300 overflow-x-auto max-h-48">
                        {JSON.stringify(liveTestRes.body, null, 2)}
                      </pre>
                      {liveTestRes.logId && (
                        <div className="pt-1 border-t border-slate-200 dark:border-slate-800 flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedLogId(liveTestRes.logId ?? null);
                              setSidebarTab('journal');
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            <span>{isZh ? '在即時流量日誌檢視' : 'Inspect in Live Traffic'}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="h-full min-h-[140px] flex items-center justify-center rounded-md border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-400">
                      {isZh
                        ? '點擊「Dry-Run」檢視每條規則 AST 求值樹，或「送出測試」模擬真實回應。'
                        : 'Click Dry-Run to inspect AST explain traces, or Send Test for a live mock response.'}
                    </div>
                  )}
                </div>
              </div>
            </section>
          </>
        )}
        </div>
      )}
    </div>
  );
}
