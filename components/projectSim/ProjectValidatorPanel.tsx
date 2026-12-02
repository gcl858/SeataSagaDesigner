'use client';

import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  AlertCircle,
  AlertTriangle,
  Info,
  FileText,
  Plus,
  Trash2,
  FolderTree,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type { ProjectSimulatorSession } from '@/lib/projectSim/projectSession';
import type { ProjectValidationReport } from '@/lib/projectSim/types';

interface ProjectValidatorPanelProps {
  session: ProjectSimulatorSession;
  report: ProjectValidationReport;
  locale: Locale;
  onStateMutated: () => void;
}

export default function ProjectValidatorPanel({
  session,
  report,
  locale,
  onStateMutated,
}: ProjectValidatorPanelProps) {
  const isZh = locale === 'zh-TW';
  const [selectedFilePath, setSelectedFilePath] = useState<string>(
    session.bundle.files[0]?.path ?? ''
  );
  const [stubDraftKey, setStubDraftKey] = useState<string | null>(null);
  const [stubDraftJson, setStubDraftJson] = useState<string>('{\n  "valid": true,\n  "status": 0\n}');
  const [stubError, setStubError] = useState<string | null>(null);

  const selectedFile = useMemo(
    () => session.bundle.files.find((f) => f.path === selectedFilePath) ?? session.bundle.files[0],
    [session.bundle.files, selectedFilePath]
  );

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

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-slate-50/50 dark:bg-slate-950">
      {/* LEFT HALF: Cross-File Contract Validator + Custom Bean Stubs */}
      <div className="lg:w-1/2 h-full overflow-y-auto p-4 space-y-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800">
        {/* Health Summary */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>{isZh ? '跨檔案專案契約診斷' : 'Cross-File Project Contract Validator'}</span>
            </h2>
            <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
              <span className="text-red-600 dark:text-red-400 font-semibold">
                {report.errorCount} ERR
              </span>
              <span className="text-amber-600 dark:text-amber-400 font-semibold">
                {report.warningCount} WARN
              </span>
              <span className="text-sky-600 dark:text-sky-400">{report.infoCount} INFO</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
            <span className="text-slate-500">{isZh ? '已註冊服務 Bean：' : 'Active Beans:'}</span>
            {report.discoveredBeans.map((b) => (
              <span
                key={b}
                className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
              >
                {b}
              </span>
            ))}
          </div>

          {session.pluginLoadResult.loadedFiles.length > 0 && (
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono">
              ✓ {isZh ? '沙箱已載入插件：' : 'Sandboxed plugins loaded: '}
              {session.pluginLoadResult.loadedFiles.join(', ')}
            </div>
          )}
          {session.pluginLoadResult.errors.map((e) => (
            <div key={e.file} className="text-[11px] text-red-600 font-mono">
              ✗ Plugin {e.file}: {e.error}
            </div>
          ))}
        </div>

        {/* Issues List */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {report.issues.length === 0 ? (
            <div className="p-6 text-center space-y-1">
              <ShieldCheck className="w-7 h-7 text-emerald-500 mx-auto" />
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
                    <div className="space-y-0.5">
                      <div className="font-mono text-[11px] text-slate-500">
                        <strong className="text-slate-700 dark:text-slate-200">{issue.ruleId}</strong>
                        {issue.file && (
                          <button
                            type="button"
                            onClick={() => setSelectedFilePath(issue.file!)}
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

        {/* Custom Bean Fallback Stubs */}
        {(stubDraftKey || Object.keys(customStubs).length > 0) && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {isZh ? '自訂 Fallback Bean Stub（供未實作之自訂服務 Bean）' : 'Custom Fallback Bean Stubs'}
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

      {/* RIGHT HALF: Virtual Project File Explorer */}
      <div className="lg:w-1/2 h-full flex flex-col min-h-0 overflow-hidden bg-white dark:bg-slate-900">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-100 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <FolderTree className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>{isZh ? '已載入專案檔案總管' : 'Loaded Project Files'}</span>
          </span>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            {session.bundle.files.length} {isZh ? '檔' : 'files'}
          </span>
        </div>

        <div className="flex-1 flex min-h-0 overflow-hidden">
          <div className="w-56 shrink-0 border-r border-slate-200 dark:border-slate-800 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
            {session.bundle.files.map((f) => {
              const active = selectedFile?.path === f.path;
              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setSelectedFilePath(f.path)}
                  title={f.path}
                  className={`w-full px-2.5 py-2 text-left text-[11px] font-mono flex items-center gap-1.5 truncate cursor-pointer ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <FileText className="w-3 h-3 shrink-0 opacity-70" />
                  <span className="truncate">{f.path}</span>
                </button>
              );
            })}
          </div>
          <div className="flex-1 overflow-auto p-3 bg-slate-50/50 dark:bg-slate-950">
            {selectedFile ? (
              <div className="space-y-2">
                <div className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                  {selectedFile.path}
                </div>
                <pre className="text-[11px] font-mono text-slate-800 dark:text-slate-200 whitespace-pre overflow-x-auto leading-relaxed">
                  {selectedFile.content}
                </pre>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
