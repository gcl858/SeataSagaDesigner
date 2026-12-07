'use client';

import React, { useMemo, useState } from 'react';
import {
  Activity,
  Lock,
  Unlock,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Play,
  Undo2,
  Download,
  Eye,
  ShieldCheck,
  Search,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type { SimulationResult } from '@/lib/saga/types';
import type { ProjectSimulatorSession } from '@/lib/projectSim/projectSession';
import DataSourceChip from './DataSourceChip';

interface ProjectAuditPanelProps {
  session: ProjectSimulatorSession;
  locale: Locale;
  onReplaySimulationOnCanvas: (
    sim: SimulationResult,
    meta?: { instanceId: string; businessKey?: string }
  ) => void;
  onInspectSourceFile?: (filePath: string) => void;
  onStateMutated: () => void;
}

export default function ProjectAuditPanel({
  session,
  locale,
  onReplaySimulationOnCanvas,
  onInspectSourceFile,
  onStateMutated,
}: ProjectAuditPanelProps) {
  const isZh = locale === 'zh-TW';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [operatorId, setOperatorId] = useState('opA');
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [expandedInstId, setExpandedInstId] = useState<string | null>(null);

  const rootInstances = session.stateStore.listRootInstances();
  const locks = [...session.stateStore.locks.values()];
  const cases = session.stateStore.exceptionCases;
  const reconRows = session.stateStore.buildReconciliationRows(
    session.bundle.reconciliationProfiles
  );
  const reconSummaryKeys = useMemo(() => {
    const keys: string[] = [];
    const seen = new Set<string>();
    for (const row of reconRows) {
      for (const k of Object.keys(row.summaryFields ?? {})) {
        if (!seen.has(k)) {
          seen.add(k);
          keys.push(k);
        }
      }
    }
    return keys;
  }, [reconRows]);
  const reconHosts = session.bundle.reconciliationProfiles[0]?.hosts ?? [];
  const reconSourceFile = session.bundle.reconciliationProfiles[0]?.file;
  const stateLangFileById = useMemo(
    () => new Map(session.bundle.stateLangs.map((s) => [s.id, s.file])),
    [session.bundle.stateLangs]
  );
  const alertStatusHint =
    session.bundle.feature.alertStatuses && session.bundle.feature.alertStatuses.length > 0
      ? session.bundle.feature.alertStatuses.join(' / ')
      : 'ROLLBACK_FAILED / PENDING_RECONCILIATION';

  const kpi = useMemo(() => {
    const total = rootInstances.length;
    const su = rootInstances.filter((i) => i.status === 'SU').length;
    const fa = rootInstances.filter((i) => i.status === 'FA').length;
    const un = rootInstances.filter((i) => i.status === 'UN' || i.isRunning).length;
    return { total, su, fa, un };
  }, [rootInstances]);

  const filteredInstances = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rootInstances.filter((inst) => {
      if (statusFilter && inst.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inst.id.toLowerCase().includes(q) ||
        inst.machineName.toLowerCase().includes(q) ||
        (inst.businessKey ?? '').toLowerCase().includes(q) ||
        (inst.correlationId ?? '').toLowerCase().includes(q)
      );
    });
  }, [rootInstances, search, statusFilter]);

  const handleRecover = async (instanceId: string, action: 'forward' | 'compensate') => {
    try {
      const res = await session.recoverInstance(instanceId, action);
      setActionMessage(
        isZh
          ? `實例 ${instanceId} 已完成 ${action === 'forward' ? 'Forward 向前' : 'Compensate 補償'} 恢復（最終狀態：${res.instance.status}）。`
          : `Recovered instance ${instanceId} via ${action} (status: ${res.instance.status}).`
      );
      onStateMutated();
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportCsv = () => {
    const csv = session.stateStore.exportReconciliationCsv(
      session.bundle.reconciliationProfiles
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${session.bundle.feature.id}-reconciliation.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50/50 dark:bg-slate-950 p-4 space-y-4">
      {actionMessage && (
        <div
          role="status"
          className="px-3.5 py-2 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/80 dark:bg-blue-950/40 text-xs text-blue-800 dark:text-blue-200 flex items-center justify-between gap-2"
        >
          <span>{actionMessage}</span>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="text-[11px] underline cursor-pointer"
          >
            {isZh ? '關閉' : 'Dismiss'}
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        {[
          { label: isZh ? '執行總筆數' : 'Total Runs', val: kpi.total, tone: 'text-slate-900 dark:text-slate-100' },
          { label: isZh ? '成功 (SU)' : 'Succeeded (SU)', val: kpi.su, tone: 'text-emerald-600 dark:text-emerald-400' },
          { label: isZh ? '失敗/補償 (FA)' : 'Failed (FA)', val: kpi.fa, tone: 'text-red-600 dark:text-red-400' },
          { label: isZh ? '待恢復 (UN)' : 'Uncertain (UN)', val: kpi.un, tone: 'text-amber-600 dark:text-amber-400' },
          { label: isZh ? '業務鎖 (Locks)' : 'Business Locks', val: locks.length, tone: 'text-indigo-600 dark:text-indigo-400' },
          { label: isZh ? '異常工單 (Cases)' : 'Exception Cases', val: cases.length, tone: 'text-orange-600 dark:text-orange-400' },
        ].map((card) => (
          <div
            key={card.label}
            className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          >
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{card.label}</div>
            <div className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${card.tone}`}>
              {card.val}
            </div>
          </div>
        ))}
      </div>

      {/* SECTION 1: StateLogStore Instances & Crash Recovery */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>
              {isZh
                ? 'L1/L3 執行實例帳本（含 Crash Forward / Compensate 恢復）'
                : 'StateLogStore Instances (with Forward / Compensate Recovery)'}
            </span>
          </h2>
          <div className="flex items-center gap-1.5">
            <div className="relative">
              <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isZh ? '搜尋 businessKey / ID…' : 'Search key or ID…'}
                className="h-7 pl-6 pr-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md w-44"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-7 px-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <option value="">{isZh ? '全部狀態' : 'All'}</option>
              <option value="SU">SU</option>
              <option value="FA">FA</option>
              <option value="UN">UN</option>
            </select>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
          {filteredInstances.length === 0 ? (
            <div className="p-4 text-xs text-slate-400 text-center">
              {isZh
                ? '尚未執行任何工作流程實例。請至「API 與流程模擬」或「劇本 E2E」執行流程。'
                : 'No execution instances yet. Run a request in API & Flow or Scenarios.'}
            </div>
          ) : (
            filteredInstances.map((inst) => {
              const wfData = (inst.endParams?.workflowdata ?? inst.context) as Record<string, unknown>;
              const l3Steps = session.stateStore.stepJournals.filter(
                (s) =>
                  s.instanceId === inst.id ||
                  (inst.businessKey && s.businessKey === inst.businessKey)
              );
              const needsRecovery = inst.status === 'UN' || Boolean(inst.crashedAtNode);
              const expanded = expandedInstId === inst.id;

              return (
                <div key={inst.id} className="text-xs">
                  <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <button
                      type="button"
                      onClick={() => setExpandedInstId(expanded ? null : inst.id)}
                      className="flex items-center gap-2 min-w-0 text-left font-mono cursor-pointer"
                    >
                      {inst.status === 'SU' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : inst.status === 'UN' ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                      )}
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {inst.businessKey || inst.id}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span
                        className="text-sky-700 dark:text-sky-400"
                        title={stateLangFileById.get(inst.machineName) ?? inst.machineName}
                      >
                        {inst.machineName}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
                        {String(wfData?.finalStatus ?? inst.status)}
                      </span>
                      {inst.crashedAtNode && (
                        <span className="text-[11px] text-amber-600 font-semibold">
                          ⚡ Crashed@{inst.crashedAtNode.nodeId}
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {l3Steps.length} steps · {inst.durationMs}ms
                      </span>
                      {needsRecovery && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleRecover(inst.id, 'forward')}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            <span>Forward</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRecover(inst.id, 'compensate')}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>Compensate</span>
                          </button>
                        </>
                      )}
                      {inst.simulationResult && (
                        <button
                          type="button"
                          onClick={() =>
                            onReplaySimulationOnCanvas(inst.simulationResult!, {
                              instanceId: inst.id,
                              businessKey: inst.businessKey ?? undefined,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          <span>{isZh ? '畫布回放' : 'Replay'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {expanded && (
                    <div className="px-6 pb-3 pt-1 bg-slate-50/70 dark:bg-slate-950/60 space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        L3 Step Journal ({l3Steps.length})
                      </div>
                      <div className="space-y-1 font-mono text-[11px]">
                        {l3Steps.map((s) => (
                          <div
                            key={s.id}
                            className="px-2.5 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                          >
                            <span>
                              [{s.phase}] <strong>{s.machineName}.{s.stepName}</strong>
                              {s.forwardStepName ? ` (compensates ${s.forwardStepName})` : ''}
                            </span>
                            <span
                              className={
                                s.status === 'COMMITTED'
                                  ? 'text-emerald-600'
                                  : s.status === 'UNCONFIRMED'
                                    ? 'text-amber-600'
                                    : 'text-red-600'
                              }
                            >
                              {s.status} ({s.engineStatus}) · {s.durationMs}ms
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* SECTION 2: Business Locks & Four-Eyes Exception Cases */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Business Locks */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>{isZh ? '業務互斥鎖 (Business Locks)' : 'Business Locks'}</span>
            </h3>
            <span className="font-mono text-[11px] text-slate-500">{locks.length}</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
            {locks.length === 0 ? (
              <div className="p-4 text-xs text-slate-400 text-center">
                {isZh ? '目前無作用中的業務鎖。' : 'No active or committed business locks.'}
              </div>
            ) : (
              locks.map((lk) => (
                <div
                  key={lk.key}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 font-mono">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {lk.lockType}: {lk.targetKey}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      owner={lk.ownerSeq} · {lk.workflowId}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold ${
                        lk.status === 'COMMITTED'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {lk.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        session.stateStore.forceReleaseLock(lk.key);
                        onStateMutated();
                      }}
                      title={isZh ? '強制釋放此鎖' : 'Force release lock'}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    >
                      <Unlock className="w-3 h-3" />
                      <span>{isZh ? '強制解鎖' : 'Release'}</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Four-Eyes Exception Cases */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                <span>{isZh ? '異常工單與四眼覆核 (Maker-Checker)' : 'Exception Cases (Four-Eyes)'}</span>
              </h3>
              {session.bundle.feature.featureYamlPath ? (
                <DataSourceChip
                  locale={locale}
                  prefix={isZh ? '告警規則' : 'Alerts'}
                  path={session.bundle.feature.featureYamlPath}
                  compact
                  onInspectFile={onInspectSourceFile}
                />
              ) : (
                <DataSourceChip
                  locale={locale}
                  kind="synthetic"
                  label={isZh ? '平台預設告警狀態' : 'Default Alert Statuses'}
                />
              )}
            </div>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <span>{isZh ? '目前操作員:' : 'Operator:'}</span>
              <input
                type="text"
                value={operatorId}
                onChange={(e) => setOperatorId(e.target.value)}
                className="w-20 h-6 px-1.5 font-mono text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </label>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
            {cases.length === 0 ? (
              <div className="p-4 text-xs text-slate-400 text-center">
                {isZh
                  ? `目前無異常工單（觸發 ${alertStatusHint} 等告警狀態時將自動開立）。`
                  : `No exception cases yet (auto-opened on ${alertStatusHint}).`}
              </div>
            ) : (
              cases.map((c) => (
                <div key={c.id} className="px-3.5 py-2.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-mono min-w-0">
                      <span className="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-[10px] font-bold">
                        {c.severity}
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {c.id} · {c.businessKey}
                      </span>
                    </div>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px] font-semibold">
                      {c.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    [{c.finalStatus}] {c.message}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(c.status === 'OPEN' || c.status === 'REJECTED') && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const r = session.stateStore.proposeExceptionCaseAction(
                              c.id,
                              operatorId,
                              'COMPENSATE'
                            );
                            setActionMessage(
                              r.ok
                                ? isZh
                                  ? `${c.id} 已由 ${operatorId} 送出補償覆核`
                                  : `${c.id} proposed for compensation by ${operatorId}`
                                : r.error ?? 'Error'
                            );
                            onStateMutated();
                          }}
                          className="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-medium cursor-pointer"
                        >
                          {isZh ? '送審：補償 (Maker)' : 'Propose Compensate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const r = session.stateStore.proposeExceptionCaseAction(
                              c.id,
                              operatorId,
                              'MANUAL_CLOSE'
                            );
                            setActionMessage(
                              r.ok
                                ? isZh
                                  ? `${c.id} 已由 ${operatorId} 送出人工結案覆核`
                                  : `${c.id} proposed for manual close by ${operatorId}`
                                : r.error ?? 'Error'
                            );
                            onStateMutated();
                          }}
                          className="px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-800 text-white text-[11px] font-medium cursor-pointer"
                        >
                          {isZh ? '送審：人工結案' : 'Propose Close'}
                        </button>
                      </>
                    )}
                    {c.status === 'PENDING_APPROVAL' && (
                      <>
                        <span className="text-[10px] font-mono text-amber-600">
                          Maker: {c.makerId} → {c.proposedAction}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const r = session.stateStore.decideExceptionCase(
                              c.id,
                              operatorId,
                              'APPROVE'
                            );
                            setActionMessage(
                              r.ok
                                ? isZh
                                  ? `${c.id} 已由 ${operatorId} 核准結案 (RESOLVED)`
                                  : `${c.id} approved and resolved by ${operatorId}`
                                : r.error ?? 'Error'
                            );
                            onStateMutated();
                          }}
                          className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium cursor-pointer"
                        >
                          {isZh ? '核准 (Checker)' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const r = session.stateStore.decideExceptionCase(
                              c.id,
                              operatorId,
                              'REJECT'
                            );
                            setActionMessage(
                              r.ok
                                ? isZh
                                  ? `${c.id} 已退回`
                                  : `${c.id} rejected`
                                : r.error ?? 'Error'
                            );
                            onStateMutated();
                          }}
                          className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium cursor-pointer"
                        >
                          {isZh ? '退回' : 'Reject'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* SECTION 3: Reconciliation View */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {reconHosts.length > 0
                ? isZh
                  ? '多主機對帳視圖 (Reconciliation View)'
                  : 'Multi-Host Reconciliation View'
                : isZh
                  ? '執行摘要與對帳匯出 (Execution Summary & CSV)'
                  : 'Execution Summary & CSV Export'}
            </h3>
            {reconSourceFile ? (
              <DataSourceChip
                locale={locale}
                prefix={isZh ? '對帳設定' : 'Profile'}
                path={reconSourceFile}
                onInspectFile={onInspectSourceFile}
              />
            ) : (
              <DataSourceChip
                locale={locale}
                kind="synthetic"
                label={isZh ? '無對帳檔（動態摘要欄位）' : 'No profile (dynamic summary)'}
              />
            )}
          </div>
          <button
            type="button"
            disabled={reconRows.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>{isZh ? '匯出 CSV (UTF-8 BOM)' : 'Export CSV (BOM)'}</span>
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                <th className="py-2 px-3 font-medium">BusinessKey</th>
                <th className="py-2 px-3 font-medium">FinalStatus</th>
                {reconSummaryKeys.map((col) => (
                  <th key={col} className="py-2 px-3 font-medium">
                    {col}
                  </th>
                ))}
                {reconHosts.map((h) => (
                  <th key={h.hostId} className="py-2 px-3 font-medium">
                    {h.hostId}
                  </th>
                ))}
                <th className="py-2 px-3 font-medium">Comp / Case</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
              {reconRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={3 + reconSummaryKeys.length + reconHosts.length}
                    className="py-4 text-center font-sans text-slate-400"
                  >
                    {isZh ? '尚無對帳資料。' : 'No reconciliation rows yet.'}
                  </td>
                </tr>
              ) : (
                reconRows.map((row) => (
                  <tr key={row.businessKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-1.5 px-3 font-semibold text-slate-800 dark:text-slate-100">
                      {row.businessKey}
                    </td>
                    <td className="py-1.5 px-3">{row.finalStatus}</td>
                    {reconSummaryKeys.map((col) => (
                      <td key={col} className="py-1.5 px-3 tabular-nums">
                        {row.summaryFields?.[col] || '—'}
                      </td>
                    ))}
                    {reconHosts.map((h) => (
                      <td key={h.hostId} className="py-1.5 px-3">
                        {row.hostStatuses[h.hostId] ?? '—'}
                      </td>
                    ))}
                    <td className="py-1.5 px-3">
                      {row.hasCompensation ? 'COMP ' : ''}
                      {row.hasExceptionCase ? '⚠ CASE' : ''}
                      {!row.hasCompensation && !row.hasExceptionCase ? '—' : ''}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
