'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  Download,
  FileCode,
  GitCompareArrows,
  Package,
  Play,
  Plus,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import { withBasePath } from '@/lib/basePath';
import type { ProjectSimulatorSession } from '@/lib/projectSim/projectSession';
import { loadProjectBundle } from '@/lib/projectSim/projectLoader';
import {
  canUseShowDirectoryPicker,
  isDirectoryPickerSecurityError,
  pickDirectoryWithFsAccess,
  readProjectFilesFromFileList,
} from '@/lib/projectSim/browserFileLoader';
import type { LoadedProjectBundle } from '@/lib/projectSim/types';
import {
  DEFAULT_CODEGEN_OPTIONS,
  type CodegenOptions,
  type DatabaseDialect,
  type ExportPackageMode,
  type MergeDiffEntry,
  type TargetRuntimeId,
} from '@/lib/projectSim/codegen/ir/types';
import {
  buildProjectZipBytes,
  compileBundlesToProject,
  listCodegenTargets,
} from '@/lib/projectSim/codegen/registry';
import ExportReadinessView from './ExportReadinessView';
import GeneratedFileTreePreview from './GeneratedFileTreePreview';
import MergeDiffPreview from './MergeDiffPreview';

interface ProjectExportStudioDialogProps {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  session: ProjectSimulatorSession;
  locale: Locale;
  isStaticExport: boolean;
}

type StudioTab = 'readiness' | 'preview' | 'merge' | 'verify';

interface VerifyToolchainInfo {
  available: boolean;
  javaVersion: string | null;
  mavenVersion: string | null;
  reason?: string;
}

interface VerifyRunOutput {
  ok: boolean;
  goal: string;
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
  error?: string;
}

interface DirectoryHandleLike {
  name: string;
  entries(): AsyncIterable<[string, FileSystemHandle]>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
  }>;
}

async function readDirectoryFilesMap(
  handle: DirectoryHandleLike,
  prefix = ''
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for await (const [name, entry] of handle.entries()) {
    if (name === 'target' || name === '.git' || name === 'node_modules') continue;
    const rel = prefix ? `${prefix}/${name}` : name;
    if (entry.kind === 'directory') {
      Object.assign(out, await readDirectoryFilesMap(entry as unknown as DirectoryHandleLike, rel));
    } else if (entry.kind === 'file') {
      try {
        const file = await (entry as FileSystemFileHandle).getFile();
        if (file.size <= 2 * 1024 * 1024) {
          out[rel] = await file.text();
        }
      } catch {
        // Skip unreadable binary files
      }
    }
  }
  return out;
}

async function writeRelativeFile(
  rootHandle: DirectoryHandleLike,
  relPath: string,
  content: string
): Promise<void> {
  const parts = relPath.split('/').filter(Boolean);
  let dir = rootHandle;
  for (let i = 0; i < parts.length - 1; i++) {
    dir = await dir.getDirectoryHandle(parts[i], { create: true });
  }
  const fh = await dir.getFileHandle(parts[parts.length - 1], { create: true });
  const writable = await fh.createWritable();
  await writable.write(content);
  await writable.close();
}

export default function ProjectExportStudioDialog({
  dialogRef,
  session,
  locale,
  isStaticExport,
}: ProjectExportStudioDialogProps) {
  const isZh = locale === 'zh-TW';
  const headingId = useId();
  const targets = useMemo(() => listCodegenTargets(), []);

  const [activeTab, setActiveTab] = useState<StudioTab>('readiness');
  const [options, setOptions] = useState<CodegenOptions>(() => ({
    ...DEFAULT_CODEGEN_OPTIONS,
    artifactId: session.bundle.feature.id
      ? `${session.bundle.feature.id.replace(/[^a-z0-9-]/gi, '-').toLowerCase()}-platform`
      : 'saga-platform',
    validationModeDefault: session.getConfig().validationMode,
  }));
  const [extraBundles, setExtraBundles] = useState<LoadedProjectBundle[]>([]);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Target folder handle for direct write / merge via File System Access API
  const targetDirHandleRef = useRef<DirectoryHandleLike | null>(null);
  const extraFeatureDirInputRef = useRef<HTMLInputElement>(null);
  const [targetDirLabel, setTargetDirLabel] = useState<string | null>(null);
  const [existingTargetFiles, setExistingTargetFiles] = useState<Record<string, string> | null>(null);
  const [writeBusy, setWriteBusy] = useState(false);
  const [writeResultMsg, setWriteResultMsg] = useState<string | null>(null);

  // Optional local Maven verification probe & state
  const [fetchedToolchain, setFetchedToolchain] = useState<VerifyToolchainInfo | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyOutput, setVerifyOutput] = useState<VerifyRunOutput | null>(null);

  const toolchain = useMemo<VerifyToolchainInfo | null>(() => {
    if (isStaticExport) {
      return {
        available: false,
        javaVersion: null,
        mavenVersion: null,
        reason: isZh
          ? '目前為靜態模式；請下載 ZIP 後於本機執行 mvn test。'
          : 'Static export mode; download ZIP and run mvn test locally.',
      };
    }
    return fetchedToolchain;
  }, [isStaticExport, isZh, fetchedToolchain]);

  useEffect(() => {
    if (isStaticExport) return;
    let cancelled = false;
    void fetch(withBasePath('/api/project-sim/codegen/verify'), { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok || cancelled) return;
        const data = (await r.json()) as VerifyToolchainInfo;
        if (!cancelled) setFetchedToolchain(data);
      })
      .catch(() => {
        if (!cancelled) {
          setFetchedToolchain({
            available: false,
            javaVersion: null,
            mavenVersion: null,
            reason: 'Verification API unreachable.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isStaticExport]);

  const activeBundles = useMemo(() => {
    const primary = session.bundle;
    if (options.packageMode === 'multi-feature-workspace') {
      const seen = new Set([primary.feature.id]);
      const extras = extraBundles.filter((b) => {
        if (seen.has(b.feature.id)) return false;
        seen.add(b.feature.id);
        return true;
      });
      return [primary, ...extras];
    }
    return [primary];
  }, [session.bundle, extraBundles, options.packageMode]);

  const effectiveTargetForCompile: TargetRuntimeId =
    options.target === 'dotnet-aspnet-core' ? 'java-spring-boot' : options.target;

  const compilation = useMemo(() => {
    return compileBundlesToProject(activeBundles, {
      ...options,
      target: effectiveTargetForCompile,
    });
  }, [activeBundles, options, effectiveTargetForCompile]);

  const isPlannedTargetSelected = options.target === 'dotnet-aspnet-core';

  const handleDownloadZip = () => {
    if (isPlannedTargetSelected) return;
    const bytes = buildProjectZipBytes(compilation.tree);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${compilation.tree.rootFolderName}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatusNotice(
      isZh
        ? `已下載 ${compilation.tree.rootFolderName}.zip（共 ${compilation.tree.stats.totalFiles} 個檔案）`
        : `Downloaded ${compilation.tree.rootFolderName}.zip (${compilation.tree.stats.totalFiles} files)`
    );
  };

  const appendExtraFeatureFromFiles = (
    label: string,
    files: { path: string; content: string }[]
  ) => {
    if (files.length === 0) return;
    const bundle = loadProjectBundle(files, label);
    setExtraBundles((prev) => {
      const filtered = prev.filter((b) => b.feature.id !== bundle.feature.id);
      return [...filtered, bundle];
    });
    setOptions((prev) => ({ ...prev, packageMode: 'multi-feature-workspace' }));
    setStatusNotice(
      isZh
        ? `已加入額外 Feature：${bundle.feature.id}`
        : `Added extra feature: ${bundle.feature.id}`
    );
  };

  const handleAddExtraFeatureFolder = async () => {
    if (canUseShowDirectoryPicker()) {
      try {
        const picked = await pickDirectoryWithFsAccess();
        if (picked && picked.files.length > 0) {
          appendExtraFeatureFromFiles(picked.label, picked.files);
        }
        return;
      } catch (err) {
        if (isDirectoryPickerSecurityError(err)) {
          extraFeatureDirInputRef.current?.click();
          return;
        }
        setStatusNotice(err instanceof Error ? err.message : String(err));
        return;
      }
    }
    extraFeatureDirInputRef.current?.click();
  };

  const handleExtraFeatureFolderFallbackChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0) return;
    try {
      const result = await readProjectFilesFromFileList(fileList);
      if (result.files.length === 0) {
        setStatusNotice(
          isZh
            ? '所選目錄中未找到可用的 Feature 專案檔案。'
            : 'No valid feature project files found in the selected directory.'
        );
      } else {
        appendExtraFeatureFromFiles(result.label, result.files);
      }
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const showDirectWriteUnavailableNotice = () => {
    setStatusNotice(
      isZh
        ? '目前環境（如嵌入式預覽視窗或不支援 File System Access API 的瀏覽器）無法直接寫入本機資料夾；請於獨立分頁開啟，或改用「下載可執行專案 ZIP」後執行 scripts/register-feature.sh。'
        : 'Direct local directory write is unavailable in this environment (e.g. embedded cross-origin iframe or unsupported browser). Open in a standalone tab, or download the ZIP and run scripts/register-feature.sh.'
    );
  };

  const handlePickTargetFolder = async () => {
    if (!canUseShowDirectoryPicker()) {
      showDirectWriteUnavailableNotice();
      return;
    }
    try {
      const picker = (window as unknown as { showDirectoryPicker: (o?: unknown) => Promise<DirectoryHandleLike> })
        .showDirectoryPicker;
      const dirHandle = await picker({ mode: 'readwrite' });
      targetDirHandleRef.current = dirHandle;
      setTargetDirLabel(dirHandle.name);
      const existing = await readDirectoryFilesMap(dirHandle);
      setExistingTargetFiles(existing);
      setWriteResultMsg(null);
      setActiveTab('merge');
    } catch (err) {
      if (isDirectoryPickerSecurityError(err)) {
        showDirectWriteUnavailableNotice();
      }
      // Otherwise user cancelled picker
    }
  };

  const handleWriteMergedFiles = async (
    entries: MergeDiffEntry[],
    overwriteConflicts: boolean
  ) => {
    const dirHandle = targetDirHandleRef.current;
    if (!dirHandle) return;
    setWriteBusy(true);
    setWriteResultMsg(null);
    let written = 0;
    let skipped = 0;
    try {
      for (const entry of entries) {
        if (entry.action === 'UNCHANGED' || entry.action === 'PRESERVE_SCAFFOLD') {
          skipped += 1;
          continue;
        }
        if (entry.action === 'USER_MODIFIED_CONFLICT' && !overwriteConflicts) {
          skipped += 1;
          continue;
        }
        await writeRelativeFile(dirHandle, entry.path, entry.nextContent);
        written += 1;
      }
      const refreshed = await readDirectoryFilesMap(dirHandle);
      setExistingTargetFiles(refreshed);
      setWriteResultMsg(
        isZh
          ? `合併完成：已寫入 ${written} 個檔案，保留／略過 ${skipped} 個檔案。`
          : `Merge complete: wrote ${written} file(s), preserved/skipped ${skipped} file(s).`
      );
    } catch (err) {
      setWriteResultMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setWriteBusy(false);
    }
  };

  const handleRunLocalVerify = async (goal: 'test-compile' | 'test') => {
    if (isStaticExport || verifyBusy || isPlannedTargetSelected) return;
    setVerifyBusy(true);
    setVerifyOutput(null);
    try {
      const res = await fetch(withBasePath('/api/project-sim/codegen/verify'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal,
          files: compilation.tree.files.map((f) => ({ path: f.path, content: f.content })),
        }),
      });
      const data = (await res.json()) as VerifyRunOutput;
      setVerifyOutput(data);
    } catch (err) {
      setVerifyOutput({
        ok: false,
        goal,
        exitCode: -1,
        durationMs: 0,
        stdout: '',
        stderr: '',
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setVerifyBusy(false);
    }
  };

  const modeOptions: Array<{ id: ExportPackageMode; labelZh: string; labelEn: string; descZh: string; descEn: string }> = [
    {
      id: 'full-project',
      labelZh: '完整專案（基底 + Feature）',
      labelEn: 'Full Project (Base + Feature)',
      descZh: '包含 platform-spi、platform-core、Feature 模組與 app-runtime，可獨立編譯執行',
      descEn: 'Standalone multi-module project with platform base, feature module, and app-runtime',
    },
    {
      id: 'feature-module-only',
      labelZh: '僅匯出 Feature 模組',
      labelEn: 'Feature Module Only',
      descZh: '僅輸出 features/feature-<id>/，供掛載至既有基底專案（支援自動修補 pom.xml）',
      descEn: 'Emits only features/feature-<id>/ for drop-in registration into an existing base',
    },
    {
      id: 'platform-base-only',
      labelZh: '僅匯出共用基底骨架',
      labelEn: 'Platform Base Only',
      descZh: '輸出不含特定 Feature 的 platform-spi + platform-core + app-runtime 企業基底',
      descEn: 'Emits reusable platform-spi + platform-core + app-runtime base without features',
    },
    {
      id: 'multi-feature-workspace',
      labelZh: '多 Feature 合併工作區',
      labelEn: 'Multi-Feature Workspace',
      descZh: '共用一套平台基底並同時打包多個獨立 Feature 模組',
      descEn: 'Bundles multiple independent feature modules on top of one shared platform base',
    },
  ];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      data-testid="project-export-studio-dialog"
      className="m-auto w-[96vw] max-w-[1260px] h-[88vh] max-h-[900px] p-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl backdrop:bg-slate-950/60 overflow-hidden"
    >
      <input
        ref={extraFeatureDirInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        className="hidden"
        onChange={handleExtraFeatureFolderFallbackChange}
      />
      <div className="flex flex-col h-full">
        {/* Top Studio Header */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-slate-900">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 id={headingId} className="text-sm font-semibold truncate">
                {isZh
                  ? '專案程式碼匯出工作台（純 Java Spring Boot · 基底與 Feature 分離）'
                  : 'Project Code Export Studio (Pure Java Spring Boot · Base + Feature Separation)'}
              </h2>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums truncate">
              {compilation.tree.rootFolderName} · {compilation.tree.stats.totalFiles}{' '}
              {isZh ? '檔案' : 'files'} · {compilation.tree.stats.javaFiles} Java ·{' '}
              {compilation.tree.stats.totalLines.toLocaleString()} {isZh ? '行' : 'lines'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={isPlannedTargetSelected}
              data-testid="btn-export-download-zip"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isZh ? '下載可執行專案 ZIP' : 'Download Project ZIP'}</span>
            </button>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label={isZh ? '關閉匯出工作台' : 'Close export studio'}
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {statusNotice && (
          <div className="px-5 py-1.5 bg-blue-50 dark:bg-blue-950/50 border-b border-blue-200/80 dark:border-blue-900 flex items-center justify-between text-xs text-blue-800 dark:text-blue-200 shrink-0">
            <span>{statusNotice}</span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="text-[11px] underline cursor-pointer"
            >
              {isZh ? '關閉' : 'Dismiss'}
            </button>
          </div>
        )}

        {/* Main Split Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Configuration Rail */}
          <aside className="w-80 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-y-auto p-4 space-y-4">
            {/* 1. Target Runtime */}
            <section className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {isZh ? '目標技術棧（多目標 IR 架構）' : 'Target Runtime'}
              </div>
              <div className="space-y-1.5">
                {targets.map((t) => {
                  const selected = options.target === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      data-testid={`export-target-${t.id}`}
                      onClick={() => setOptions((prev) => ({ ...prev, target: t.id }))}
                      className={`w-full text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                        selected
                          ? 'border-blue-500 bg-blue-50/80 dark:bg-blue-950/50 text-slate-900 dark:text-slate-100'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="text-xs font-semibold flex items-center justify-between gap-2">
                        <span>{isZh ? t.labelZh : t.labelEn}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {t.stackSummary}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 2. Export Package Mode */}
            <section className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {isZh ? '封裝與分離模式' : 'Packaging Mode'}
              </div>
              <div className="space-y-1.5">
                {modeOptions.map((m) => {
                  const selected = options.packageMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`export-mode-${m.id}`}
                      onClick={() => setOptions((prev) => ({ ...prev, packageMode: m.id }))}
                      className={`w-full text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                        selected
                          ? 'border-blue-500 bg-blue-50/80 dark:bg-blue-950/50 text-slate-900 dark:text-slate-100'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="text-xs font-semibold">{isZh ? m.labelZh : m.labelEn}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {isZh ? m.descZh : m.descEn}
                      </div>
                    </button>
                  );
                })}
              </div>

              {options.packageMode === 'multi-feature-workspace' && (
                <div className="mt-2 p-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                      {isZh ? `已納入 Feature (${activeBundles.length})` : `Included Features (${activeBundles.length})`}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleAddExtraFeatureFolder()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>{isZh ? '加入 Feature 資料夾' : 'Add Folder'}</span>
                    </button>
                  </div>
                  <div className="space-y-1">
                    {activeBundles.map((b, idx) => (
                      <div
                        key={b.feature.id}
                        className="flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-300"
                      >
                        <span className="truncate">{b.feature.id}</span>
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExtraBundles((prev) =>
                                prev.filter((item) => item.feature.id !== b.feature.id)
                              )
                            }
                            aria-label={`Remove ${b.feature.id}`}
                            className="text-slate-400 hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* 3. Maven Coordinates */}
            <section className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {isZh ? '專案座標與版本' : 'Project Coordinates'}
              </div>
              <div className="space-y-2">
                <label className="block">
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">Group ID</span>
                  <input
                    type="text"
                    value={options.groupId}
                    onChange={(e) => setOptions((p) => ({ ...p, groupId: e.target.value }))}
                    className="mt-0.5 w-full px-2.5 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">Base Package</span>
                  <input
                    type="text"
                    value={options.basePackage}
                    onChange={(e) => setOptions((p) => ({ ...p, basePackage: e.target.value }))}
                    className="mt-0.5 w-full px-2.5 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">Artifact ID</span>
                    <input
                      type="text"
                      value={options.artifactId}
                      onChange={(e) => setOptions((p) => ({ ...p, artifactId: e.target.value }))}
                      className="mt-0.5 w-full px-2 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">Java</span>
                    <select
                      value={options.javaVersion}
                      onChange={(e) =>
                        setOptions((p) => ({ ...p, javaVersion: e.target.value as '21' | '17' }))
                      }
                      className="mt-0.5 w-full px-2 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="21">Java 21 LTS</option>
                      <option value="17">Java 17 LTS</option>
                    </select>
                  </label>
                </div>
                <label className="block">
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    {isZh ? '資料庫方言' : 'Database Dialect'}
                  </span>
                  <select
                    value={options.databaseDialect}
                    onChange={(e) =>
                      setOptions((p) => ({
                        ...p,
                        databaseDialect: e.target.value as DatabaseDialect,
                      }))
                    }
                    className="mt-0.5 w-full px-2 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="h2">H2 (Zero-Config Local Default)</option>
                    <option value="postgresql">PostgreSQL + Flyway</option>
                    <option value="sqlite">SQLite</option>
                    <option value="mssql">SQL Server + Flyway</option>
                  </select>
                </label>
              </div>
            </section>

            {/* 4. Optional Deliverables */}
            <section className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {isZh ? '附加產出模組' : 'Optional Deliverables'}
              </div>
              <div className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                {[
                  {
                    key: 'includeScenarioTests' as const,
                    label: isZh ? 'JUnit 5 + MockMvc 劇本測試' : 'JUnit 5 + MockMvc E2E Tests',
                  },
                  {
                    key: 'includeArchUnitTests' as const,
                    label: isZh ? 'ArchUnit 模組邊界與無狀態機檢查' : 'ArchUnit Boundary Tests',
                  },
                  {
                    key: 'includeMockServer' as const,
                    label: isZh ? '獨立 SpringEL Mock Server' : 'Standalone SpEL Mock Server',
                  },
                  {
                    key: 'includeDocker' as const,
                    label: isZh ? 'Dockerfile 與 docker-compose.yml' : 'Dockerfile & docker-compose',
                  },
                ].map((opt) => (
                  <label key={opt.key} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={options[opt.key]}
                      onChange={(e) =>
                        setOptions((p) => ({ ...p, [opt.key]: e.target.checked }))
                      }
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </section>
          </aside>

          {/* Right Workspace */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            {/* Sub-Tab Bar */}
            <div className="px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1" role="tablist">
                {[
                  {
                    id: 'readiness' as const,
                    icon: ShieldCheck,
                    label: isZh ? '轉換就緒與架構' : 'Readiness & Arch',
                  },
                  {
                    id: 'preview' as const,
                    icon: FileCode,
                    label: isZh
                      ? `程式碼預覽 (${compilation.tree.stats.totalFiles})`
                      : `Code Preview (${compilation.tree.stats.totalFiles})`,
                  },
                  {
                    id: 'merge' as const,
                    icon: GitCompareArrows,
                    label: isZh ? '基底合併 Diff' : 'Base Merge Diff',
                  },
                  {
                    id: 'verify' as const,
                    icon: Terminal,
                    label: isZh ? '本機編譯驗證' : 'Local Verify',
                  },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`export-tab-${tab.id}`}
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative px-3 h-10 inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                        active
                          ? 'text-blue-700 dark:text-blue-400 after:content-[""] after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-blue-600'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
              {isPlannedTargetSelected && (
                <span className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                  {isZh
                    ? '.NET 目標為架構預覽模式，切換回 Java Spring Boot 即可下載'
                    : '.NET target is in architecture preview; switch to Java Spring Boot to export'}
                </span>
              )}
            </div>

            {activeTab === 'readiness' && (
              <ExportReadinessView
                locale={locale}
                reportsByFeature={compilation.readinessReports}
                targets={targets}
                selectedTargetId={options.target}
              />
            )}

            {activeTab === 'preview' && (
              <GeneratedFileTreePreview locale={locale} tree={compilation.tree} />
            )}

            {activeTab === 'merge' && (
              <MergeDiffPreview
                locale={locale}
                tree={compilation.tree}
                existingFiles={existingTargetFiles}
                targetDirLabel={targetDirLabel}
                onPickTargetFolder={() => void handlePickTargetFolder()}
                onWriteMergedFiles={handleWriteMergedFiles}
                writeBusy={writeBusy}
                writeResultMsg={writeResultMsg}
              />
            )}

            {activeTab === 'verify' && (
              <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/40 dark:bg-slate-950/40">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <Code2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                        <span>
                          {isZh
                            ? '本機 Maven 編譯與測試驗證（選配）'
                            : 'Optional Local Maven Compile & Test Verification'}
                        </span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {toolchain?.available
                          ? `${toolchain.javaVersion} · ${toolchain.mavenVersion}`
                          : toolchain?.reason ||
                            (isZh
                              ? '正在偵測本機 JDK / Maven 環境...'
                              : 'Probing local JDK / Maven toolchain...')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!toolchain?.available || verifyBusy || isPlannedTargetSelected}
                        onClick={() => void handleRunLocalVerify('test-compile')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>mvn test-compile</span>
                      </button>
                      <button
                        type="button"
                        disabled={!toolchain?.available || verifyBusy || isPlannedTargetSelected}
                        onClick={() => void handleRunLocalVerify('test')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>mvn test</span>
                      </button>
                    </div>
                  </div>

                  {!toolchain?.available && (
                    <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs space-y-2">
                      <p className="text-slate-600 dark:text-slate-300">
                        {isZh
                          ? '本執行環境未安裝 JDK / Maven，您仍可直接下載完整專案 ZIP，並於本機執行以下指令立即編譯、跑測試與啟動服務：'
                          : 'JDK / Maven is not installed in this server environment. Download the project ZIP and run these commands locally:'}
                      </p>
                      <pre className="p-2.5 rounded bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
{`unzip ${compilation.tree.rootFolderName}.zip
cd ${compilation.tree.rootFolderName}
mvn test
mvn -pl app-runtime spring-boot:run -Dspring-boot.run.profiles=local`}
                      </pre>
                    </div>
                  )}

                  {verifyOutput && (
                    <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between text-xs">
                        <span
                          className={`font-semibold ${
                            verifyOutput.ok
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {verifyOutput.ok
                            ? `BUILD SUCCESS (mvn ${verifyOutput.goal})`
                            : `BUILD FAILED (exit=${verifyOutput.exitCode})`}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {verifyOutput.durationMs} ms
                        </span>
                      </div>
                      <pre className="p-3 rounded-md bg-slate-950 text-slate-100 font-mono text-[11px] max-h-96 overflow-auto whitespace-pre-wrap">
                        {verifyOutput.stdout || verifyOutput.stderr || verifyOutput.error}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
