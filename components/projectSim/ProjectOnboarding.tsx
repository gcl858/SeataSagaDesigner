'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import {
  FolderOpen,
  FolderArchive,
  Sparkles,
  Upload,
  Server,
  Globe,
  GitBranch,
  FileCode2,
  FlaskConical,
  Loader2,
  AlertCircle,
  PlayCircle,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type { BuiltinExampleSummary } from '@/lib/projectSim/browserFileLoader';
import {
  canUseShowDirectoryPicker,
  isDirectoryPickerSecurityError,
  pickDirectoryWithFsAccess,
  readProjectFilesFromDataTransfer,
  readProjectFilesFromFileList,
} from '@/lib/projectSim/browserFileLoader';
import type { SkippedProjectFile, VirtualProjectFile } from '@/lib/projectSim/types';

interface ProjectOnboardingProps {
  locale: Locale;
  examples: BuiltinExampleSummary[];
  loadingExampleId: string | null;
  errorMessage: string | null;
  onLoadProjectFiles: (
    label: string,
    files: VirtualProjectFile[],
    skippedFiles?: SkippedProjectFile[]
  ) => void;
  onLoadBuiltinExample: (exampleId: string) => void;
}

export default function ProjectOnboarding({
  locale,
  examples,
  loadingExampleId,
  errorMessage,
  onLoadProjectFiles,
  onLoadBuiltinExample,
}: ProjectOnboardingProps) {
  const isZh = locale === 'zh-TW';
  const dirInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [readingLocal, setReadingLocal] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSelectFolder = async () => {
    setLocalError(null);
    if (canUseShowDirectoryPicker()) {
      setReadingLocal(true);
      try {
        const picked = await pickDirectoryWithFsAccess();
        if (picked && picked.files.length > 0) {
          onLoadProjectFiles(picked.label, picked.files, picked.skippedFiles);
        } else if (picked && picked.files.length === 0) {
          setLocalError(
            isZh
              ? '所選目錄中未找到可用的 YAML/JSON/JS/Java 專案檔案。'
              : 'No YAML/JSON/JS/Java project files found in the selected directory.'
          );
        }
        return;
      } catch (err) {
        if (isDirectoryPickerSecurityError(err)) {
          setReadingLocal(false);
          dirInputRef.current?.click();
          return;
        }
        setLocalError(err instanceof Error ? err.message : String(err));
        return;
      } finally {
        setReadingLocal(false);
      }
    }
    dirInputRef.current?.click();
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0) return;
    setLocalError(null);
    setReadingLocal(true);
    try {
      const result = await readProjectFilesFromFileList(fileList);
      if (result.files.length === 0) {
        setLocalError(
          isZh
            ? '未在匯入檔案中偵測到可用的專案規格檔。'
            : 'No valid project specification files detected.'
        );
      } else {
        onLoadProjectFiles(result.label, result.files, result.skippedFiles);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setReadingLocal(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    setLocalError(null);
    setReadingLocal(true);
    try {
      const result = await readProjectFilesFromDataTransfer(e.dataTransfer);
      if (result.files.length === 0) {
        setLocalError(
          isZh
            ? '拖曳的項目中未包含可用的 OpenAPI / Saga 檔案。'
            : 'No OpenAPI / Saga files found in dropped item.'
        );
      } else {
        onLoadProjectFiles(result.label, result.files, result.skippedFiles);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setReadingLocal(false);
    }
  };

  const displayError = localError || errorMessage;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50/60 dark:bg-slate-950 p-6 md:p-10">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Hero Header */}
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800">
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {isZh ? '通用端對端 Seata Saga 專案模擬工作台' : 'Universal End-to-End Seata Saga Project Simulator'}
            </span>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 max-w-3xl">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {isZh ? '載入專案目錄，立即啟動全鏈路模擬' : 'Load Any Feature Directory to Run Full-Stack Simulation'}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {isZh
                  ? '自動載入專案內的 External OpenAPI Mock Server（含 SpringEL 規則與 Chaos 注入）、Internal Entry OpenAPI 入口層、Parent/Child Saga 狀態機工作流程、自訂 Mock Bean 與 Scenarios E2E 測試套件，並在瀏覽器內直接執行與視覺化回放。'
                  : 'Automatically mounts External OpenAPI Mock Servers (with SpringEL rules & chaos injection), Internal Entry OpenAPI gateways, Parent/Child Saga workflows, custom mock beans, and E2E scenario suites directly in the browser.'}
              </p>
            </div>
            <Link
              href="/showcase/project-simulator"
              data-testid="link-project-sim-showcase-onboarding"
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-slate-800 border border-blue-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <PlayCircle className="w-4 h-4 shrink-0" />
              <span>{isZh ? '專案模擬動畫導覽' : 'Animated Walkthrough'}</span>
            </Link>
          </div>
        </div>

        {displayError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/80 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{displayError}</span>
          </div>
        )}

        {/* Primary Grid: Dropzone + Built-in Examples */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Folder / ZIP Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`lg:col-span-7 rounded-2xl border-2 border-dashed p-7 flex flex-col justify-between gap-6 transition-colors bg-white dark:bg-slate-900 ${
              dragging
                ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                : 'border-slate-300 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-600'
            }`}
          >
            <div className="space-y-3">
              <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-800 flex items-center justify-center text-blue-700 dark:text-blue-400">
                {readingLocal ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Upload className="w-5 h-5" />
                )}
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {isZh ? '載入本機 Feature 專案資料夾或 ZIP' : 'Open Local Feature Folder or ZIP Archive'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  {isZh
                    ? '拖曳任意 Seata Saga 專案目錄至此處，或點擊下方按鈕選取。支援標準目錄結構、自訂資料夾配置，以及有無 feature.yaml / specs/internal 之自動探索。'
                    : 'Drag and drop any Seata Saga project directory here or browse below. Supports custom directory layouts with or without feature.yaml or specs/internal.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={readingLocal}
                onClick={handleSelectFolder}
                data-testid="btn-project-sim-select-folder"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <FolderOpen className="w-4 h-4" />
                <span>{isZh ? '選取專案資料夾' : 'Select Project Folder'}</span>
              </button>

              <button
                type="button"
                disabled={readingLocal}
                onClick={() => zipInputRef.current?.click()}
                data-testid="btn-project-sim-select-zip"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <FolderArchive className="w-4 h-4" />
                <span>{isZh ? '匯入 .zip 專案包' : 'Import .zip Bundle'}</span>
              </button>

              {/* Hidden fallback inputs */}
              <input
                ref={dirInputRef}
                type="file"
                multiple
                {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                className="hidden"
                onChange={handleFileInputChange}
              />
              <input
                ref={zipInputRef}
                type="file"
                accept=".zip"
                className="hidden"
                onChange={handleFileInputChange}
              />
            </div>
          </div>

          {/* Right: Built-in Sample Projects */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {isZh ? '一鍵載入內建範例專案' : 'Quick-Start Built-in Examples'}
                </h2>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  examples/features/
                </span>
              </div>

              <div className="space-y-2.5">
                {examples.map((ex) => {
                  const isLoading = loadingExampleId === ex.id;
                  return (
                    <button
                      key={ex.id}
                      type="button"
                      disabled={Boolean(loadingExampleId)}
                      onClick={() => onLoadBuiltinExample(ex.id)}
                      data-testid={`btn-load-example-${ex.id}`}
                      className="w-full text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 transition-colors cursor-pointer disabled:opacity-60 group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400 group-hover:underline">
                          {ex.id}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          v{ex.version} · {ex.fileCount} {isZh ? '檔' : 'files'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300 mt-1 font-medium">
                        {ex.name}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{ex.domain || 'seata-saga'}</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-blue-700 dark:text-blue-400">
                          {isLoading ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>{isZh ? '載入中…' : 'Loading…'}</span>
                            </>
                          ) : (
                            <span>{isZh ? '立即啟動模擬 →' : 'Launch Simulator →'}</span>
                          )}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              {isZh
                ? '100% 於瀏覽器端即時運行，不需啟動額外本機 Port，同時支援於設定中切換轉發至遠端 Mock Server。'
                : 'Runs 100% locally in your browser with zero ports needed, with optional remote Mock Server forwarding.'}
            </p>
          </div>
        </div>

        {/* Directory Convention Reference Cards */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {isZh ? '自動探索的專案模組（皆為選配，支援自訂目錄配置）' : 'Auto-Discovered Project Modules (All Optional & Layout-Agnostic)'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              {
                icon: Globe,
                path: 'specs/internal/ · api/ · Direct',
                title: isZh ? 'Entry API 入口層' : 'Entry API Specs',
                desc: isZh
                  ? '支援標準 OpenAPI（無需 x-workflow-id）、Pre-Flight 檢核，或自動合成直接工作流程入口'
                  : 'Standard OpenAPI (with or without x-workflow-id), pre-flight validation, or auto Direct Workflow mode',
              },
              {
                icon: Server,
                path: 'specs/external/ + _mocks/',
                title: isZh ? 'External Mock Server' : 'External Mock Server',
                desc: isZh
                  ? 'OpenAPI 3.0 + SpringEL 規則鏈（含慣例探索）、${...} 樣板、Chaos 注入與 2xx/204 回應'
                  : 'OpenAPI 3.0 + SpringEL rules (incl. convention discovery), ${...} templates, chaos & 2xx/204',
              },
              {
                icon: GitBranch,
                path: 'statelang/ · workflows/',
                title: isZh ? 'Saga 工作流程' : 'Saga Workflows',
                desc: isZh
                  ? '支援 YAML/JSON、Parent/Child 子狀態機、Fail/Catch、Status 矩陣、LIFO 補償與即時畫布追蹤'
                  : 'YAML/JSON, Parent/Child sub-machines, Fail/Catch, Status matrix, LIFO comp & live canvas',
              },
              {
                icon: FileCode2,
                path: 'services/*.mock.js (選配)',
                title: isZh ? '自訂服務與直連' : 'Custom Beans & Routing',
                desc: isZh
                  ? '沙箱載入 .mock.js、自動對映外部 OpenAPI operationId，或於診斷頁一鍵建立 Stub'
                  : 'Sandboxed .mock.js, auto External OpenAPI dispatch, or one-click Fallback Bean Stubs',
              },
              {
                icon: FlaskConical,
                path: 'tests/scenarios.yaml (選配)',
                title: isZh ? '劇本 E2E 與稽核' : 'Scenarios & Audit',
                desc: isZh
                  ? '多步驟斷言矩陣、無劇本自動哨兵合成、Crash 恢復、業務鎖與動態欄位對帳匯出'
                  : 'Multi-step assertions, auto sentinel synthesis, crash recovery, locks & dynamic CSV export',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.path}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5"
                >
                  <div className="flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
                    <Icon className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="text-xs font-semibold">{card.title}</span>
                  </div>
                  <div className="text-[11px] font-mono text-blue-700 dark:text-blue-400 truncate">
                    {card.path}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {card.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
