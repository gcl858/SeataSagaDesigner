'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderGit2,
  FolderSync,
  GitCompareArrows,
  Shield,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import { computeMergePlan } from '@/lib/projectSim/codegen/manifest';
import { emitPlatformPomsAndRootBuild } from '@/lib/projectSim/codegen/targets/javaSpringBoot/buildFilesEmitter';
import type {
  GeneratedProjectTree,
  MergeActionKind,
  MergeDiffEntry,
} from '@/lib/projectSim/codegen/ir/types';

interface MergeDiffPreviewProps {
  locale: Locale;
  tree: GeneratedProjectTree;
  existingFiles: Record<string, string> | null;
  targetDirLabel: string | null;
  onPickTargetFolder: () => void;
  onWriteMergedFiles: (entries: MergeDiffEntry[], overwriteConflicts: boolean) => Promise<void>;
  writeBusy: boolean;
  writeResultMsg: string | null;
}

export default function MergeDiffPreview({
  locale,
  tree,
  existingFiles,
  targetDirLabel,
  onPickTargetFolder,
  onWriteMergedFiles,
  writeBusy,
  writeResultMsg,
}: MergeDiffPreviewProps) {
  const isZh = locale === 'zh-TW';
  const [overwriteConflicts, setOverwriteConflicts] = useState(false);
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [simulateBaseMode, setSimulateBaseMode] = useState<boolean>(false);

  // When no real local folder is picked yet, let user test-drive a simulated existing Base project merge!
  const effectiveExistingFiles = useMemo(() => {
    if (existingFiles) return existingFiles;
    if (!simulateBaseMode) return null;
    const basePoms = emitPlatformPomsAndRootBuild([], tree.options);
    const map: Record<string, string> = {};
    for (const f of basePoms) {
      map[f.path] = f.content;
    }
    // Simulate a previously customized user-scaffold file so user can see PRESERVE_SCAFFOLD in action
    const hooksFile = tree.files.find((f) => f.ownership === 'user-scaffold' && f.path.endsWith('Hooks.java'));
    if (hooksFile) {
      map[hooksFile.path] = hooksFile.content.replace(
        '// Override to add custom metrics',
        '// Custom production audit hook added by team'
      );
    }
    return map;
  }, [existingFiles, simulateBaseMode, tree]);

  const featureModuleIds = useMemo(
    () => tree.manifest.features.map((f) => f.moduleArtifactId),
    [tree.manifest.features]
  );

  const mergePlan = useMemo(() => {
    if (!effectiveExistingFiles) return null;
    return computeMergePlan(
      tree.files,
      effectiveExistingFiles,
      featureModuleIds,
      tree.options.groupId
    );
  }, [tree.files, effectiveExistingFiles, featureModuleIds, tree.options.groupId]);

  const visibleEntries = useMemo(() => {
    if (!mergePlan) return [];
    const nonUnchanged = mergePlan.entries.filter((e) => e.action !== 'UNCHANGED');
    return nonUnchanged.length > 0 ? nonUnchanged : mergePlan.entries;
  }, [mergePlan]);

  const activeEntry = useMemo(() => {
    if (visibleEntries.length === 0) return null;
    return visibleEntries.find((e) => e.path === selectedPath) ?? visibleEntries[0];
  }, [visibleEntries, selectedPath]);

  const actionMeta = (action: MergeActionKind) => {
    switch (action) {
      case 'CREATE':
        return { label: isZh ? '新增' : 'CREATE', cls: 'text-emerald-700 dark:text-emerald-400' };
      case 'POM_PATCH':
        return { label: isZh ? 'POM 增量掛載' : 'POM PATCH', cls: 'text-blue-700 dark:text-blue-400' };
      case 'SAFE_UPDATE':
        return { label: isZh ? '安全更新' : 'SAFE UPDATE', cls: 'text-sky-700 dark:text-sky-400' };
      case 'PRESERVE_SCAFFOLD':
        return { label: isZh ? '保留自訂骨架' : 'PRESERVED', cls: 'text-slate-600 dark:text-slate-400' };
      case 'USER_MODIFIED_CONFLICT':
        return { label: isZh ? '人工修改衝突' : 'CONFLICT', cls: 'text-amber-700 dark:text-amber-400' };
      default:
        return { label: isZh ? '未變更' : 'UNCHANGED', cls: 'text-slate-400' };
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50/40 dark:bg-slate-950/40">
      {/* Top Action Bar */}
      <div className="px-4 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <GitCompareArrows className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>
              {isZh
                ? '基底專案增量合併與差異預覽（保護人工修改與既有 Feature）'
                : 'Incremental Base Merge & Round-Trip Diff Preview'}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {targetDirLabel
              ? isZh
                ? `已連接本機基底資料夾：${targetDirLabel}`
                : `Connected local base folder: ${targetDirLabel}`
              : simulateBaseMode
                ? isZh
                  ? '目前顯示模擬既有基底專案的增量掛載預覽（不寫入磁碟）'
                  : 'Previewing simulated merge against an existing base project (in-memory)'
                : isZh
                  ? '選擇本機既有的 Spring Boot 基底資料夾即可自動比對 .codegen-manifest.json 並增量修補 pom.xml。'
                  : 'Pick an existing local Spring Boot base directory to diff against .codegen-manifest.json and incrementally patch pom.xml.'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!existingFiles && (
            <button
              type="button"
              onClick={() => setSimulateBaseMode((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <FolderGit2 className="w-3.5 h-3.5" />
              <span>
                {simulateBaseMode
                  ? isZh
                    ? '關閉模擬預覽'
                    : 'Exit Simulation'
                  : isZh
                    ? '模擬掛載至既有基底'
                    : 'Simulate Base Merge'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onPickTargetFolder}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 cursor-pointer whitespace-nowrap"
          >
            <FolderSync className="w-3.5 h-3.5" />
            <span>{isZh ? '選擇本機目標資料夾' : 'Select Local Target Folder'}</span>
          </button>
        </div>
      </div>

      {!mergePlan ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <Shield className="w-10 h-10 text-slate-300 dark:text-slate-700 mb-3" />
          <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {isZh ? '安全雙向合併保護機制' : 'Safe Round-Trip Merge Protection'}
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mt-1.5 leading-relaxed">
            {isZh
              ? '當您未來匯出新 Feature 並合併至既有基底專案時，系統會透過 .codegen-manifest.json 的 SHA-256 雜湊自動保護 user-scaffold（如 *FlowHooks.java、services/*.java），僅增量修補 pom.xml 中的 @codegen 標記區塊，絕不覆蓋其他 Feature 或您的手寫業務邏輯。'
              : 'When merging a new Feature into an existing base project, .codegen-manifest.json SHA-256 checks automatically preserve user-scaffold files (*FlowHooks.java, services/*.java) and only patch @codegen markers inside pom.xml.'}
          </p>
        </div>
      ) : (
        <>
          {/* Merge Plan Summary Strip */}
          <div className="px-4 py-2 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-400">
                +{mergePlan.createCount} {isZh ? '新增' : 'create'}
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-blue-700 dark:text-blue-400">
                ~{mergePlan.pomPatchCount} {isZh ? 'POM 修補' : 'POM patch'}
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-sky-700 dark:text-sky-400">
                ↑{mergePlan.safeUpdateCount} {isZh ? '安全更新' : 'safe update'}
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-slate-600 dark:text-slate-400">
                {mergePlan.preserveScaffoldCount} {isZh ? '保留骨架' : 'preserved'}
              </span>
              {mergePlan.conflictCount > 0 && (
                <>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-amber-700 dark:text-amber-400 font-semibold">
                    !{mergePlan.conflictCount} {isZh ? '人工修改衝突' : 'conflict'}
                  </span>
                </>
              )}
            </div>

            {existingFiles && (
              <div className="flex items-center gap-3">
                {mergePlan.conflictCount > 0 && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overwriteConflicts}
                      onChange={(e) => setOverwriteConflicts(e.target.checked)}
                    />
                    <span>{isZh ? '強制覆蓋人工修改衝突檔' : 'Overwrite modified conflicts'}</span>
                  </label>
                )}
                <button
                  type="button"
                  disabled={writeBusy}
                  onClick={() => void onWriteMergedFiles(mergePlan.entries, overwriteConflicts)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {writeBusy
                      ? isZh
                        ? '寫入合併中...'
                        : 'Writing...'
                      : isZh
                        ? '套用合併寫入資料夾'
                        : 'Apply Merge to Folder'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {writeResultMsg && (
            <div className="px-4 py-2 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
              {writeResultMsg}
            </div>
          )}

          {/* Split File List + Diff Viewer */}
          <div className="flex-1 flex min-h-0 overflow-hidden">
            <div className="w-80 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-y-auto p-2 space-y-0.5">
              {visibleEntries.map((entry) => {
                const meta = actionMeta(entry.action);
                const selected = activeEntry?.path === entry.path;
                return (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => setSelectedPath(entry.path)}
                    className={`w-full text-left px-2.5 py-1.5 rounded-md cursor-pointer transition-colors ${
                      selected
                        ? 'bg-blue-50 dark:bg-blue-950/60'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono text-slate-800 dark:text-slate-100 truncate">
                        {entry.path.split('/').pop()}
                      </span>
                      <span className={`text-[10px] font-mono font-semibold shrink-0 ${meta.cls}`}>
                        {meta.label}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                      {entry.path}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-slate-50 dark:bg-slate-950">
              {activeEntry ? (
                <>
                  <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                    <div className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {activeEntry.path}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                      {activeEntry.action === 'USER_MODIFIED_CONFLICT' && (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      )}
                      <span>{isZh ? activeEntry.reasonZh : activeEntry.reasonEn}</span>
                    </div>
                  </div>
                  <div className="flex-1 overflow-auto p-3 font-mono text-[12px] leading-5">
                    {activeEntry.diffLines.length === 0 ? (
                      <div className="text-xs text-slate-400 p-4">
                        {isZh ? '無內容變更（將維持現有檔案內容）' : 'No content changes (existing file preserved)'}
                      </div>
                    ) : (
                      activeEntry.diffLines.map((dl, idx) => (
                        <div
                          key={idx}
                          className={`px-2 whitespace-pre ${
                            dl.type === 'add'
                              ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                              : dl.type === 'del'
                                ? 'bg-red-500/10 text-red-800 dark:text-red-300'
                                : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {dl.type === 'add' ? '+ ' : dl.type === 'del' ? '- ' : '  '}
                          {dl.text}
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
