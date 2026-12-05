'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  AlertCircle,
  AlertTriangle,
  Info,
  Plus,
  Trash2,
  FolderTree,
  Columns2,
  Maximize2,
  Table2,
  Sparkles,
  CheckCircle2,
  ScanSearch,
  CircleSlash,
  ArrowUpRight,
  Package,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type { ProjectSimulatorSession } from '@/lib/projectSim/projectSession';
import { BUILTIN_PLATFORM_BEAN_METHODS } from '@/lib/projectSim/platformBeans';
import type {
  FileUsageJumpAction,
  ProjectValidationReport,
} from '@/lib/projectSim/types';
import ProjectFileTree, { type FileStatusFilter } from './ProjectFileTree';
import { FileLineageDetail, ProvenanceMatrixView } from './FileLineageDetail';

type ValidatorViewMode = 'split' | 'files-full' | 'matrix';

interface ProjectValidatorPanelProps {
  session: ProjectSimulatorSession;
  report: ProjectValidationReport;
  locale: Locale;
  focusedFilePath?: string | null;
  focusedFileNonce?: number;
  onNavigateToUsage?: (action: FileUsageJumpAction) => void;
  onOpenExportStudio?: () => void;
  onStateMutated: () => void;
}

export default function ProjectValidatorPanel({
  session,
  report,
  locale,
  focusedFilePath,
  focusedFileNonce,
  onNavigateToUsage,
  onOpenExportStudio,
  onStateMutated,
}: ProjectValidatorPanelProps) {
  const isZh = locale === 'zh-TW';
  const [viewMode, setViewMode] = useState<ValidatorViewMode>('split');
  const [statusFilter, setStatusFilter] = useState<FileStatusFilter>('all');
  const [selectedFilePath, setSelectedFilePath] = useState<string>(
    focusedFilePath || session.bundle.files[0]?.path || ''
  );
  const [stubDraftKey, setStubDraftKey] = useState<string | null>(null);
  const [stubDraftJson, setStubDraftJson] = useState<string>('{\n  "valid": true,\n  "status": 0\n}');
  const [stubError, setStubError] = useState<string | null>(null);

  const lineageReport = useMemo(
    () => session.getFileLineageReport(report),
    [session, report]
  );

  // Sync external focus requests (e.g. clicking a DataSourceChip in another tab)
  useEffect(() => {
    if (!focusedFilePath || !lineageReport.byPath[focusedFilePath]) return;
    const raf = window.requestAnimationFrame(() => {
      setSelectedFilePath(focusedFilePath);
      setStatusFilter('all');
      setViewMode((prev) => (prev === 'matrix' ? 'split' : prev));
    });
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedFilePath, focusedFileNonce]);

  const effectiveSelectedPath = lineageReport.byPath[selectedFilePath]
    ? selectedFilePath
    : session.bundle.files[0]?.path ?? '';

  const selectedFile = useMemo(
    () =>
      session.bundle.files.find((f) => f.path === effectiveSelectedPath) ??
      session.bundle.files[0],
    [session.bundle.files, effectiveSelectedPath]
  );

  const selectedLineage = effectiveSelectedPath
    ? lineageReport.byPath[effectiveSelectedPath]
    : undefined;

  const relatedIssues = useMemo(() => {
    if (!selectedLineage || selectedLineage.issueIds.length === 0) return [];
    const idSet = new Set(selectedLineage.issueIds);
    return report.issues.filter((iss) => idSet.has(iss.id));
  }, [selectedLineage, report.issues]);

  const beanPluginSourceMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of session.bundle.mockPluginFiles) {
      for (const b of p.discoveredBeans) {
        map.set(b, p.file);
      }
    }
    return map;
  }, [session.bundle.mockPluginFiles]);

  const customStubs = session.getConfig().customBeanStubs;

  const handleSaveStub = () => {
    if (!stubDraftKey) return;
    const [svc, method] = stubDraftKey.split('.');
    try {
      const parsed = JSON.parse(stubDraftJson);
      session.setCustomBeanStub(svc, method, parsed);
      setStubDraftKey(null);
      setStubError(null);
      onStateMutated();
    } catch (err) {
      setStubError(err instanceof Error ? err.message : 'Invalid JSON');
    }
  };

  const handleSelectAndRevealFile = (filePath: string) => {
    const clean = filePath.includes('#') ? filePath.split('#')[0] : filePath;
    if (!lineageReport.byPath[clean]) return;
    setSelectedFilePath(clean);
    if (statusFilter !== 'all' && lineageReport.byPath[clean].status !== statusFilter) {
      setStatusFilter('all');
    }
    if (viewMode === 'matrix') {
      setViewMode('split');
    }
  };

  const filterPills: Array<{
    id: FileStatusFilter;
    label: string;
    count: number;
    tone: string;
    activeTone: string;
    icon?: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'all',
      label: isZh ? '全部檔案' : 'All Files',
      count: lineageReport.totalFiles,
      tone: 'text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800',
      activeTone: 'bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-100',
    },
    {
      id: 'active',
      label: isZh ? '已啟用' : 'Active',
      count: lineageReport.counts.active,
      icon: CheckCircle2,
      tone: 'text-emerald-700 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-900/80 hover:bg-emerald-50 dark:hover:bg-emerald-950/40',
      activeTone: 'bg-emerald-600 text-white border-emerald-600',
    },
    {
      id: 'metadata-only',
      label: isZh ? '僅靜態分析' : 'Metadata',
      count: lineageReport.counts.metadataOnly,
      icon: ScanSearch,
      tone: 'text-sky-700 dark:text-sky-400 border-sky-200/80 dark:border-sky-900/80 hover:bg-sky-50 dark:hover:bg-sky-950/40',
      activeTone: 'bg-sky-600 text-white border-sky-600',
    },
    {
      id: 'unused',
      label: isZh ? '未使用' : 'Unused',
      count: lineageReport.counts.unused,
      icon: CircleSlash,
      tone:
        lineageReport.counts.unusedOrphan > 0
          ? 'text-amber-700 dark:text-amber-400 border-amber-200/80 dark:border-amber-900/80 hover:bg-amber-50 dark:hover:bg-amber-950/40'
          : 'text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800',
      activeTone: 'bg-slate-700 dark:bg-slate-200 text-white dark:text-slate-900 border-slate-700',
    },
    ...(lineageReport.counts.error > 0
      ? [
          {
            id: 'error' as const,
            label: isZh ? '載入失敗' : 'Errors',
            count: lineageReport.counts.error,
            icon: AlertCircle,
            tone: 'text-red-700 dark:text-red-400 border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40',
            activeTone: 'bg-red-600 text-white border-red-600',
          },
        ]
      : []),
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50/50 dark:bg-slate-950">
      {/* TOP PROVENANCE SUMMARY & VIEW MODE BAR */}
      <div className="px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Left: Status Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1 hidden sm:inline">
            {isZh ? '檔案使用盤點：' : 'File Audit:'}
          </span>
          {filterPills.map((pill) => {
            const Icon = pill.icon;
            const isActive = statusFilter === pill.id && viewMode !== 'matrix';
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => {
                  setStatusFilter(pill.id);
                  if (viewMode === 'matrix') setViewMode('split');
                }}
                data-testid={`validator-filter-${pill.id}`}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium transition-colors cursor-pointer tabular-nums ${
                  isActive ? pill.activeTone : pill.tone
                }`}
              >
                {Icon && <Icon className="w-3 h-3 shrink-0" />}
                <span>{pill.label}</span>
                <span className="font-mono text-[10px] opacity-90">({pill.count})</span>
              </button>
            );
          })}
          {lineageReport.counts.unusedOrphan > 0 && (
            <span
              className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900"
              title={
                isZh
                  ? '包含孤立的 Mock 規則檔、停用插件或未識別設定檔'
                  : 'Includes orphan mock rules, disabled plugins, or unrecognized configs'
              }
            >
              {isZh
                ? `含 ${lineageReport.counts.unusedOrphan} 孤立/停用`
                : `${lineageReport.counts.unusedOrphan} orphan/disabled`}
            </span>
          )}
        </div>

        {/* Right: Export Shortcut + View Mode Switcher */}
        <div className="flex items-center gap-2">
          {onOpenExportStudio && (
            <button
              type="button"
              onClick={onOpenExportStudio}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 text-white hover:bg-blue-700 text-[11px] font-medium cursor-pointer whitespace-nowrap"
            >
              <Package className="w-3 h-3 shrink-0" />
              <span>{isZh ? '匯出 Spring Boot' : 'Export Spring Boot'}</span>
            </button>
          )}
        <div
          role="group"
          aria-label={isZh ? '契約診斷檢視模式' : 'Validator view mode'}
          className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]"
        >
          <button
            type="button"
            onClick={() => setViewMode('split')}
            data-testid="validator-view-split"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium cursor-pointer transition-colors ${
              viewMode === 'split'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>{isZh ? '雙欄整合' : 'Split'}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('files-full')}
            data-testid="validator-view-files-full"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium cursor-pointer transition-colors ${
              viewMode === 'files-full'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>{isZh ? '全寬檔案與來源' : 'Full File Tree'}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('matrix')}
            data-testid="validator-view-matrix"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium cursor-pointer transition-colors ${
              viewMode === 'matrix'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
            <span>{isZh ? '資料來源總覽矩陣' : 'Where-Used Matrix'}</span>
          </button>
        </div>
        </div>
      </div>

      {/* MAIN BODY */}
      {viewMode === 'matrix' ? (
        <ProvenanceMatrixView
          report={lineageReport}
          locale={locale}
          onInspectFile={handleSelectAndRevealFile}
          onNavigateToUsage={onNavigateToUsage}
        />
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* LEFT PANE: Cross-File Contract Validator + Synthetic Sources + Custom Bean Stubs */}
          {viewMode === 'split' && (
            <div className="lg:w-[40%] xl:w-[38%] h-full overflow-y-auto p-4 space-y-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 shrink-0">
              {/* Health Summary */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>{isZh ? '跨檔案專案契約診斷' : 'Cross-File Project Contract Validator'}</span>
                  </h2>
                  <div className="flex items-center gap-2 font-mono text-xs tabular-nums shrink-0">
                    <span className="text-red-600 dark:text-red-400 font-semibold">
                      {report.errorCount} ERR
                    </span>
                    <span className="text-amber-600 dark:text-amber-400 font-semibold">
                      {report.warningCount} WARN
                    </span>
                    <span className="text-sky-600 dark:text-sky-400">{report.infoCount} INFO</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                  <span className="text-slate-500 font-sans">
                    {isZh ? '已註冊服務 Bean：' : 'Active Beans:'}
                  </span>
                  {report.discoveredBeans.map((b) => {
                    const pluginFile = beanPluginSourceMap.get(b);
                    const isBuiltin = Boolean(BUILTIN_PLATFORM_BEAN_METHODS[b]);
                    if (pluginFile) {
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => handleSelectAndRevealFile(pluginFile)}
                          title={`${isZh ? '來自沙箱插件' : 'From plugin'}: ${pluginFile}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:border-blue-400 cursor-pointer"
                        >
                          <span>{b}</span>
                          <ArrowUpRight className="w-2.5 h-2.5 opacity-70" />
                        </button>
                      );
                    }
                    return (
                      <span
                        key={b}
                        title={isBuiltin ? (isZh ? '平台內建 Bean' : 'Built-in platform bean') : b}
                        className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                      >
                        {b}
                      </span>
                    );
                  })}
                </div>

                {session.pluginLoadResult.loadedFiles.length > 0 && (
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono flex flex-wrap items-center gap-1">
                    <span>✓ {isZh ? '沙箱已載入插件：' : 'Sandboxed plugins loaded:'}</span>
                    {session.pluginLoadResult.loadedFiles.map((pf) => (
                      <button
                        key={pf}
                        type="button"
                        onClick={() => handleSelectAndRevealFile(pf)}
                        className="underline hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer"
                      >
                        {pf}
                      </button>
                    ))}
                  </div>
                )}
                {session.pluginLoadResult.errors.map((e) => (
                  <div key={e.file} className="text-[11px] text-red-600 font-mono">
                    ✗ Plugin{' '}
                    <button
                      type="button"
                      onClick={() => handleSelectAndRevealFile(e.file)}
                      className="underline cursor-pointer"
                    >
                      {e.file}
                    </button>
                    : {e.error}
                  </div>
                ))}
              </div>

              {/* Issues List */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                {report.issues.length === 0 ? (
                  <div className="p-5 text-center space-y-1">
                    <ShieldCheck className="w-6 h-6 text-emerald-500 mx-auto" />
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      {isZh
                        ? '全部跨檔案契約檢查通過！OpenAPI、Mock 規則與 Saga 定義完全一致。'
                        : 'All cross-file contract checks passed!'}
                    </p>
                  </div>
                ) : (
                  report.issues.map((issue) => (
                    <div key={issue.id} className="p-3 text-xs space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          {issue.severity === 'error' ? (
                            <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                          ) : issue.severity === 'warning' ? (
                            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                          ) : (
                            <Info className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
                          )}
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-mono text-[11px] text-slate-500 break-all">
                              <strong className="text-slate-700 dark:text-slate-200">
                                {issue.ruleId}
                              </strong>
                              {issue.file && (
                                <button
                                  type="button"
                                  onClick={() => handleSelectAndRevealFile(issue.file!)}
                                  className="ml-2 text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  {issue.file}
                                </button>
                              )}
                              {issue.target && <span className="ml-1.5">· {issue.target}</span>}
                            </div>
                            <p className="text-slate-800 dark:text-slate-200">
                              {isZh ? issue.message : issue.messageEn}
                            </p>
                          </div>
                        </div>
                        {issue.missingBean && (
                          <button
                            type="button"
                            onClick={() => {
                              setStubDraftKey(
                                `${issue.missingBean!.serviceName}.${issue.missingBean!.methodName}`
                              );
                              setStubError(null);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 shrink-0 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>{isZh ? '建立 Stub' : 'Add Stub'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Synthetic & Runtime-Only Sources Card */}
              {lineageReport.syntheticSources.length > 0 && (
                <div className="rounded-xl border border-sky-200/80 dark:border-sky-900/70 bg-sky-50/40 dark:bg-sky-950/20 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      <span>
                        {isZh
                          ? `非檔案來源／自動合成與覆寫 (${lineageReport.syntheticSources.length})`
                          : `Synthetic & Runtime Overrides (${lineageReport.syntheticSources.length})`}
                      </span>
                    </h3>
                  </div>
                  <div className="space-y-1.5">
                    {lineageReport.syntheticSources.map((syn) => (
                      <div
                        key={syn.id}
                        className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-sky-200/70 dark:border-sky-900/60 text-[11px] space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            {isZh ? syn.titleZh : syn.titleEn}
                          </span>
                          {syn.jumpAction && onNavigateToUsage && (
                            <button
                              type="button"
                              onClick={() => onNavigateToUsage(syn.jumpAction!)}
                              className="inline-flex items-center gap-0.5 text-blue-700 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                            >
                              <span>{isZh ? '查看' : 'Open'}</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                          {isZh ? syn.detailZh : syn.detailEn}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Custom Bean Fallback Stubs */}
              {(stubDraftKey || Object.keys(customStubs).length > 0) && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {isZh
                      ? '自訂 Fallback Bean Stub（供未實作之自訂服務 Bean）'
                      : 'Custom Fallback Bean Stubs'}
                  </h3>

                  {stubDraftKey && (
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-blue-200 dark:border-blue-900 space-y-2">
                      <div className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400">
                        {stubDraftKey}() → return JSON:
                      </div>
                      <textarea
                        rows={4}
                        spellCheck={false}
                        value={stubDraftJson}
                        onChange={(e) => setStubDraftJson(e.target.value)}
                        className="w-full p-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                      />
                      {stubError && <p className="text-[11px] text-red-600">{stubError}</p>}
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setStubDraftKey(null)}
                          className="px-2.5 py-1 text-xs rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {isZh ? '取消' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveStub}
                          className="px-3 py-1 text-xs font-semibold text-white bg-blue-700 rounded cursor-pointer"
                        >
                          {isZh ? '儲存 Stub' : 'Save Stub'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    {Object.entries(customStubs).map(([k, val]) => (
                      <div
                        key={k}
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs font-mono"
                      >
                        <span className="truncate">
                          <strong>{k}()</strong> ⇒ {JSON.stringify(val)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const [svc, method] = k.split('.');
                            session.removeCustomBeanStub(svc, method);
                            onStateMutated();
                          }}
                          className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* RIGHT PANE: Hierarchical Project File Explorer + Data Lineage & Source Inspector */}
          <div className="flex-1 h-full flex flex-col min-w-0 min-h-0 overflow-hidden bg-white dark:bg-slate-900">
            <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-100 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <FolderTree className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>
                  {isZh
                    ? '已載入專案檔案總管與資料來源明細'
                    : 'Loaded Project Files & Data Source Lineage'}
                </span>
              </span>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {session.bundle.files.length} {isZh ? '檔' : 'files'}
                {' · '}
                <span className="text-emerald-600 dark:text-emerald-400">
                  {lineageReport.counts.active} {isZh ? '已用' : 'active'}
                </span>
                {' · '}
                <span className="text-slate-400">
                  {lineageReport.counts.unused} {isZh ? '未用' : 'unused'}
                </span>
              </span>
            </div>

            <div className="flex-1 flex min-h-0 overflow-hidden">
              <div className="w-64 xl:w-72 shrink-0 border-r border-slate-200 dark:border-slate-800 min-h-0 overflow-hidden">
                <ProjectFileTree
                  entries={lineageReport.files}
                  skippedFiles={lineageReport.skippedFiles}
                  selectedPath={effectiveSelectedPath}
                  statusFilter={statusFilter}
                  locale={locale}
                  onSelectFile={(p) => setSelectedFilePath(p)}
                />
              </div>

              {selectedFile && selectedLineage ? (
                <FileLineageDetail
                  entry={selectedLineage}
                  content={selectedFile.content}
                  relatedIssues={relatedIssues}
                  locale={locale}
                  onSelectFile={handleSelectAndRevealFile}
                  onNavigateToUsage={onNavigateToUsage}
                />
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                  {isZh ? '請從左側目錄樹點選任一檔案檢視來源與內容。' : 'Select a file from the directory tree to inspect its lineage and source.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
