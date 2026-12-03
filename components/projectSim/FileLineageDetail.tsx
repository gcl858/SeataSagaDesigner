'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  FileCode2,
  GitBranch,
  Link2,
  Sparkles,
  WrapText,
  AlertCircle,
  AlertTriangle,
  Info,
  CheckCircle2,
  CircleSlash,
  ScanSearch,
  Layers,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type {
  FileRoleCategory,
  FileUsageJumpAction,
  FileUsageStatus,
  ProjectFileLineageEntry,
  ProjectFileLineageReport,
  ProjectSimSectionId,
  ProjectValidationIssue,
} from '@/lib/projectSim/types';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function roleLabel(role: FileRoleCategory, isZh: boolean): string {
  const map: Record<FileRoleCategory, [string, string]> = {
    manifest: ['專案清單 (feature.yaml)', 'Project Manifest'],
    'internal-api': ['Internal Entry OpenAPI', 'Internal Entry OpenAPI'],
    'external-api': ['External Host OpenAPI', 'External Host OpenAPI'],
    'mock-rules': ['Mock 規則檔 (SpringEL)', 'Mock Rules (SpringEL)'],
    statelang: ['Saga 狀態機定義', 'Saga StateLang'],
    'layout-sidecar': ['畫布座標側車檔', 'Layout Sidecar'],
    'mock-plugin': ['沙箱 Mock Bean 插件', 'Mock Bean Plugin (.js)'],
    'java-service': ['Java 服務類別（靜態掃描）', 'Java Service (Static Scan)'],
    reconciliation: ['多主機對帳設定', 'Reconciliation Profile'],
    scenarios: ['E2E 測試劇本', 'E2E Scenarios'],
    database: ['資料庫 SQL 腳本', 'Database SQL'],
    docs: ['說明／規格文件', 'Documentation'],
    'test-code': ['Java 測試程式碼', 'Java Test Code'],
    other: ['其他檔案', 'Other File'],
  };
  return isZh ? map[role][0] : map[role][1];
}

export function StatusBadge({
  status,
  unusedKind,
  isZh,
}: {
  status: FileUsageStatus;
  unusedKind?: string;
  isZh: boolean;
}) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900">
        <CheckCircle2 className="w-3 h-3" />
        <span>{isZh ? '已啟用' : 'Active'}</span>
      </span>
    );
  }
  if (status === 'metadata-only') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-900">
        <ScanSearch className="w-3 h-3" />
        <span>{isZh ? '僅靜態分析' : 'Metadata Only'}</span>
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900">
        <AlertCircle className="w-3 h-3" />
        <span>{isZh ? '載入失敗' : 'Load Error'}</span>
      </span>
    );
  }
  const isOrphan = unusedKind === 'orphan-or-disabled';
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
        isOrphan
          ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900'
          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
      }`}
    >
      <CircleSlash className="w-3 h-3" />
      <span>
        {isOrphan
          ? isZh
            ? '未使用（孤立／已停用）'
            : 'Unused (Orphan / Disabled)'
          : isZh
            ? '未使用（輔助檔）'
            : 'Unused (Auxiliary)'}
      </span>
    </span>
  );
}

interface FileLineageDetailProps {
  entry: ProjectFileLineageEntry;
  content: string;
  relatedIssues: ProjectValidationIssue[];
  locale: Locale;
  onSelectFile: (filePath: string) => void;
  onNavigateToUsage?: (action: FileUsageJumpAction) => void;
}

export function FileLineageDetail({
  entry,
  content,
  relatedIssues,
  locale,
  onSelectFile,
  onNavigateToUsage,
}: FileLineageDetailProps) {
  const isZh = locale === 'zh-TW';
  const [copiedPath, setCopiedPath] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [wrapLines, setWrapLines] = useState(false);

  const lines = useMemo(() => content.split(/\r?\n/), [content]);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50/40 dark:bg-slate-950">
      {/* Top File Identity + Lineage Summary (scrollable up to ~52% height if dense) */}
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 overflow-y-auto max-h-[55%] shrink-0">
        {/* Header Row */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <FileCode2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <code className="text-xs font-mono font-bold text-slate-900 dark:text-slate-100 break-all">
                {entry.path}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(entry.path);
                  setCopiedPath(true);
                  setTimeout(() => setCopiedPath(false), 1400);
                }}
                title={isZh ? '複製相對路徑' : 'Copy relative path'}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedPath ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-medium text-slate-700 dark:text-slate-300">
                {roleLabel(entry.role, isZh)}
              </span>
              <span className="font-mono tabular-nums">
                {formatBytes(entry.sizeBytes)} · {entry.lineCount} {isZh ? '行' : 'lines'}
              </span>
            </div>
          </div>
          <StatusBadge status={entry.status} unusedKind={entry.unusedKind} isZh={isZh} />
        </div>

        {/* Reason / Explanation */}
        <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-slate-950/70 px-3 py-2 rounded-lg border border-slate-200/80 dark:border-slate-800">
          {isZh ? entry.reasonZh : entry.reasonEn}
        </p>

        {/* Used By ("用到哪裡") */}
        {entry.usedBy.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{isZh ? `用到哪裡 (${entry.usedBy.length})` : `Where Used (${entry.usedBy.length})`}</span>
            </div>
            <div className="space-y-1">
              {entry.usedBy.map((u, idx) => (
                <div
                  key={`${u.section}-${idx}`}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-800 dark:text-slate-100 mr-1.5">
                      {isZh ? u.sectionZh : u.sectionEn}
                    </span>
                    <span className="text-slate-600 dark:text-slate-400">
                      {isZh ? u.detailsZh : u.detailsEn}
                    </span>
                  </div>
                  {u.jumpAction && onNavigateToUsage && (
                    <button
                      type="button"
                      onClick={() => onNavigateToUsage(u.jumpAction!)}
                      className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 font-medium shrink-0 cursor-pointer"
                    >
                      <span>{isZh ? '前往查看' : 'Open'}</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Bidirectional File Dependencies */}
        {(entry.references.length > 0 || entry.referencedBy.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {entry.referencedBy.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                  <Link2 className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                  <span>
                    {isZh
                      ? `被以下檔案參照 (${entry.referencedBy.length})`
                      : `Referenced By (${entry.referencedBy.length})`}
                  </span>
                </div>
                <div className="space-y-1">
                  {entry.referencedBy.map((ref, idx) => (
                    <button
                      key={`in-${ref.path}-${idx}`}
                      type="button"
                      onClick={() => onSelectFile(ref.path)}
                      className="w-full text-left px-2 py-1 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-400 text-[11px] cursor-pointer"
                    >
                      <div className="font-mono text-blue-700 dark:text-blue-400 truncate">
                        ← {ref.path}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {isZh ? ref.relationZh : ref.relationEn}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {entry.references.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                  <GitBranch className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                  <span>
                    {isZh
                      ? `參照以下檔案 (${entry.references.length})`
                      : `References (${entry.references.length})`}
                  </span>
                </div>
                <div className="space-y-1">
                  {entry.references.map((ref, idx) => (
                    <button
                      key={`out-${ref.path}-${idx}`}
                      type="button"
                      onClick={() => onSelectFile(ref.path)}
                      className="w-full text-left px-2 py-1 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-400 text-[11px] cursor-pointer"
                    >
                      <div className="font-mono text-blue-700 dark:text-blue-400 truncate">
                        → {ref.path}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {isZh ? ref.relationZh : ref.relationEn}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Extracted Items */}
        {entry.extractedItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              {isZh ? '擷取項目：' : 'Extracted:'}
            </span>
            {entry.extractedItems.map((it, idx) => (
              <span
                key={`${it.kind}-${it.label}-${idx}`}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px] text-slate-700 dark:text-slate-300"
              >
                <span className="text-slate-400">{it.kind}</span>
                <span className="font-semibold">{it.label}</span>
                {it.meta && <span className="text-slate-400">({it.meta})</span>}
              </span>
            ))}
          </div>
        )}

        {/* Related Contract Validation Issues */}
        {relatedIssues.length > 0 && (
          <div className="space-y-1">
            {relatedIssues.map((iss) => (
              <div
                key={iss.id}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] flex items-start gap-2 ${
                  iss.severity === 'error'
                    ? 'border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-200'
                    : iss.severity === 'warning'
                      ? 'border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200'
                      : 'border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 text-sky-800 dark:text-sky-200'
                }`}
              >
                {iss.severity === 'error' ? (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : iss.severity === 'warning' ? (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                <div>
                  <strong className="font-mono mr-1.5">{iss.ruleId}</strong>
                  <span>{isZh ? iss.message : iss.messageEn}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Source Code Preview with Line Numbers */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        <div className="px-3.5 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/80 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            {isZh ? '檔案原始內容' : 'Raw File Content'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setWrapLines((v) => !v)}
              aria-pressed={wrapLines}
              title={isZh ? '切換自動換行' : 'Toggle word wrap'}
              className={`p-1 rounded border text-[10px] cursor-pointer ${
                wrapLines
                  ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <WrapText className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(content);
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 1400);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] text-slate-600 dark:text-slate-300 hover:border-blue-400 cursor-pointer"
            >
              {copiedCode ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              <span>{copiedCode ? (isZh ? '已複製' : 'Copied') : isZh ? '複製內容' : 'Copy'}</span>
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-slate-800 dark:text-slate-200">
          <table className="w-full border-collapse">
            <tbody>
              {lines.map((line, i) => (
                <tr key={i} className="hover:bg-slate-200/40 dark:hover:bg-slate-800/40">
                  <td className="select-none pr-3 text-right text-slate-400 dark:text-slate-600 align-top w-9 tabular-nums">
                    {i + 1}
                  </td>
                  <td
                    className={
                      wrapLines
                        ? 'whitespace-pre-wrap break-all align-top'
                        : 'whitespace-pre align-top'
                    }
                  >
                    {line || ' '}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ---- Full-Project Where-Used Matrix View ----

interface ProvenanceMatrixViewProps {
  report: ProjectFileLineageReport;
  locale: Locale;
  onInspectFile: (filePath: string) => void;
  onNavigateToUsage?: (action: FileUsageJumpAction) => void;
}

const SECTION_ORDER: Array<{
  id: ProjectSimSectionId;
  labelZh: string;
  labelEn: string;
  tab?: FileUsageJumpAction['tab'];
}> = [
  { id: 'ribbon', labelZh: '頂部專案 Ribbon（專案資訊）', labelEn: 'Project Context Ribbon' },
  { id: 'api-flow', labelZh: 'API 與流程模擬', labelEn: 'API & Flow', tab: 'api-flow' },
  { id: 'mocks', labelZh: 'Mock Server', labelEn: 'Mock Server', tab: 'mocks' },
  { id: 'scenarios', labelZh: '劇本 E2E', labelEn: 'Scenarios', tab: 'scenarios' },
  { id: 'audit', labelZh: '狀態與稽核', labelEn: 'State & Audit', tab: 'audit' },
  { id: 'validator', labelZh: '契約診斷', labelEn: 'Contract Diagnostics', tab: 'validator' },
  { id: 'live-servers', labelZh: '本機 HTTP 監聽', labelEn: 'Live Local HTTP Servers' },
];

export function ProvenanceMatrixView({
  report,
  locale,
  onInspectFile,
  onNavigateToUsage,
}: ProvenanceMatrixViewProps) {
  const isZh = locale === 'zh-TW';

  const orphanUnused = report.files.filter(
    (f) => f.status === 'unused' && f.unusedKind === 'orphan-or-disabled'
  );
  const auxiliaryUnused = report.files.filter(
    (f) => f.status === 'unused' && f.unusedKind === 'expected-auxiliary'
  );
  const errorFiles = report.files.filter((f) => f.status === 'error');

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/50 dark:bg-slate-950">
      {/* Section 1: Web UI Module -> Source Files Matrix */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>
              {isZh
                ? '各功能頁籤資料來源對照矩陣（網頁區塊 → 專案檔案）'
                : 'Feature-to-File Provenance Matrix (UI Section → Source Files)'}
            </span>
          </h3>
          <span className="text-[11px] text-slate-500">
            {isZh ? '點擊任一檔案路徑即可切換檢視其血緣與內容' : 'Click any file path to inspect its lineage & source'}
          </span>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {SECTION_ORDER.map((sec) => {
            const matchingFiles = report.files.filter((f) =>
              f.usedBy.some((u) => u.section === sec.id)
            );
            const matchingSynth = report.syntheticSources.filter((s) => s.section === sec.id);
            if (matchingFiles.length === 0 && matchingSynth.length === 0) return null;

            return (
              <div key={sec.id} className="p-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
                <div className="md:col-span-3 space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <span>{isZh ? sec.labelZh : sec.labelEn}</span>
                    {sec.tab && onNavigateToUsage && (
                      <button
                        type="button"
                        onClick={() => onNavigateToUsage({ tab: sec.tab! })}
                        className="p-0.5 rounded text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
                        title={isZh ? '切換至此頁籤' : 'Switch to this tab'}
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {matchingFiles.length} {isZh ? '檔' : 'file(s)'}
                    {matchingSynth.length > 0
                      ? ` · ${matchingSynth.length} ${isZh ? '合成/覆寫' : 'synthetic'}`
                      : ''}
                  </div>
                </div>

                <div className="md:col-span-9 space-y-1.5">
                  {matchingFiles.map((file) => {
                    const usage = file.usedBy.find((u) => u.section === sec.id)!;
                    return (
                      <div
                        key={`${sec.id}-${file.path}`}
                        className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800"
                      >
                        <button
                          type="button"
                          onClick={() => onInspectFile(file.path)}
                          className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer text-left"
                        >
                          {file.path}
                        </button>
                        <span className="text-[11px] text-slate-600 dark:text-slate-400">
                          {isZh ? usage.detailsZh : usage.detailsEn}
                        </span>
                      </div>
                    );
                  })}

                  {matchingSynth.map((syn) => (
                    <div
                      key={syn.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-sky-50/60 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-900/70"
                    >
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                        <Sparkles className="w-3 h-3 shrink-0" />
                        <span>{isZh ? syn.titleZh : syn.titleEn}</span>
                      </span>
                      <span className="text-[11px] text-sky-800/80 dark:text-sky-200/80">
                        {isZh ? syn.detailZh : syn.detailEn}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 2: Unused & Errored Files Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Orphan / Disabled / Errored (Actionable) */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
              <span>
                {isZh
                  ? `潛在孤立、停用或載入失敗檔 (${orphanUnused.length + errorFiles.length})`
                  : `Orphan, Disabled, or Errored Files (${orphanUnused.length + errorFiles.length})`}
              </span>
            </h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {orphanUnused.length === 0 && errorFiles.length === 0 ? (
              <div className="p-4 text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {isZh
                    ? '沒有孤立設定檔或解析失敗檔，所有規格與規則檔皆已正確掛載。'
                    : 'No orphan config files or parse errors — all specs & rules are cleanly wired.'}
                </span>
              </div>
            ) : (
              [...errorFiles, ...orphanUnused].map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => onInspectFile(f.path)}
                  className="w-full text-left px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 space-y-1 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400 truncate">
                      {f.path}
                    </span>
                    <StatusBadge status={f.status} unusedKind={f.unusedKind} isZh={isZh} />
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isZh ? f.reasonZh : f.reasonEn}
                  </p>
                </button>
              ))
            )}
          </div>
        </section>

        {/* Expected Auxiliary Unused Files (docs, db, java tests) */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <CircleSlash className="w-3.5 h-3.5 text-slate-400" />
              <span>
                {isZh
                  ? `未使用的專案輔助檔 (${auxiliaryUnused.length})`
                  : `Unused Auxiliary Project Files (${auxiliaryUnused.length})`}
              </span>
            </h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {auxiliaryUnused.length === 0 ? (
              <div className="p-4 text-xs text-slate-400">
                {isZh ? '無未使用輔助檔。' : 'No unused auxiliary files.'}
              </div>
            ) : (
              auxiliaryUnused.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => onInspectFile(f.path)}
                  className="w-full text-left px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 space-y-0.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
                      {f.path}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
                      {roleLabel(f.role, isZh)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isZh ? f.reasonZh : f.reasonEn}
                  </p>
                </button>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
