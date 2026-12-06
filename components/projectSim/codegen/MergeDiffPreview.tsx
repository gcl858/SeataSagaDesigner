'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Columns2,
  Download,
  FolderGit2,
  FolderSync,
  GitCompareArrows,
  Rows2,
  Shield,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import { computeMergePlan, sha256Hex } from '@/lib/projectSim/codegen/manifest';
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
  onWriteMergedFiles: (
    entries: MergeDiffEntry[],
    conflictResolutions: Record<string, 'keep' | 'overwrite'>
  ) => Promise<void>;
  onDownloadPatchZip: (
    entries: MergeDiffEntry[],
    conflictResolutions: Record<string, 'keep' | 'overwrite'>
  ) => void;
  writeBusy: boolean;
  writeResultMsg: string | null;
}

type DiffViewMode = 'unified' | 'split';

interface SplitDiffRow {
  leftText: string;
  leftType: 'ctx' | 'del' | 'empty';
  rightText: string;
  rightType: 'ctx' | 'add' | 'empty';
}

function buildSplitRows(diffLines: MergeDiffEntry['diffLines']): SplitDiffRow[] {
  const rows: SplitDiffRow[] = [];
  let i = 0;
  while (i < diffLines.length) {
    const cur = diffLines[i];
    if (cur.type === 'ctx') {
      rows.push({
        leftText: cur.text,
        leftType: 'ctx',
        rightText: cur.text,
        rightType: 'ctx',
      });
      i += 1;
      continue;
    }
    const dels: string[] = [];
    const adds: string[] = [];
    while (i < diffLines.length && diffLines[i].type === 'del') {
      dels.push(diffLines[i].text);
      i += 1;
    }
    while (i < diffLines.length && diffLines[i].type === 'add') {
      adds.push(diffLines[i].text);
      i += 1;
    }
    const maxLen = Math.max(dels.length, adds.length);
    for (let k = 0; k < maxLen; k++) {
      rows.push({
        leftText: dels[k] ?? '',
        leftType: k < dels.length ? 'del' : 'empty',
        rightText: adds[k] ?? '',
        rightType: k < adds.length ? 'add' : 'empty',
      });
    }
  }
  return rows;
}

export default function MergeDiffPreview({
  locale,
  tree,
  existingFiles,
  targetDirLabel,
  onPickTargetFolder,
  onWriteMergedFiles,
  onDownloadPatchZip,
  writeBusy,
  writeResultMsg,
}: MergeDiffPreviewProps) {
  const isZh = locale === 'zh-TW';
  const [conflictResolutions, setConflictResolutions] = useState<
    Record<string, 'keep' | 'overwrite'>
  >({});
  const [actionFilter, setActionFilter] = useState<MergeActionKind | 'ALL'>('ALL');
  const [diffMode, setDiffMode] = useState<DiffViewMode>('unified');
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
    // Simulate a previously installed feature manifest so user sees MANIFEST_MERGE preserving prior features
    const simulatedPriorManifest = {
      schemaVersion: '1.0',
      target: tree.target,
      packageMode: 'full-project',
      basePackage: tree.options.basePackage,
      groupId: tree.options.groupId,
      artifactId: tree.options.artifactId,
      projectVersion: tree.options.projectVersion,
      features: [
        {
          featureId: 'existing-payments-core',
          moduleArtifactId: 'feature-existing-payments-core',
          version: '1.0.0',
        },
      ],
      files: [
        {
          path: 'features/feature-existing-payments-core/pom.xml',
          ownership: 'generated-managed',
          sha256: sha256Hex('<project/>'),
          featureId: 'existing-payments-core',
        },
      ],
    };
    map['.codegen-manifest.json'] = JSON.stringify(simulatedPriorManifest, null, 2) + '\n';

    // Simulate a previously customized user-scaffold file so user can see PRESERVE_SCAFFOLD in action
    const hooksFile = tree.files.find(
      (f) => f.ownership === 'user-scaffold' && f.path.endsWith('Hooks.java')
    );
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
    const base =
      actionFilter === 'ALL'
        ? mergePlan.entries.filter((e) => e.action !== 'UNCHANGED')
        : mergePlan.entries.filter((e) => e.action === actionFilter);
    return base.length > 0 ? base : actionFilter === 'ALL' ? mergePlan.entries : [];
  }, [mergePlan, actionFilter]);

  const activeEntry = useMemo(() => {
    if (visibleEntries.length === 0) return null;
    return visibleEntries.find((e) => e.path === selectedPath) ?? visibleEntries[0];
  }, [visibleEntries, selectedPath]);

  const splitRows = useMemo(
    () => (activeEntry ? buildSplitRows(activeEntry.diffLines) : []),
    [activeEntry]
  );

  const setConflictChoice = (path: string, choice: 'keep' | 'overwrite') => {
    setConflictResolutions((prev) => ({ ...prev, [path]: choice }));
  };

  const setAllConflicts = (choice: 'keep' | 'overwrite') => {
    if (!mergePlan) return;
    const next: Record<string, 'keep' | 'overwrite'> = { ...conflictResolutions };
    for (const e of mergePlan.entries) {
      if (e.action === 'USER_MODIFIED_CONFLICT') {
        next[e.path] = choice;
      }
    }
    setConflictResolutions(next);
  };

  const actionMeta = (action: MergeActionKind) => {
    switch (action) {
      case 'CREATE':
        return { label: isZh ? '新增' : 'CREATE', cls: 'text-emerald-700 dark:text-emerald-400' };
      case 'POM_PATCH':
        return { label: isZh ? 'POM 增量掛載' : 'POM PATCH', cls: 'text-blue-700 dark:text-blue-400' };
      case 'MANIFEST_MERGE':
        return {
          label: isZh ? 'Manifest 合併' : 'MANIFEST MERGE',
          cls: 'text-indigo-700 dark:text-indigo-400',
        };
      case 'SAFE_UPDATE':
        return { label: isZh ? '安全更新' : 'SAFE UPDATE', cls: 'text-sky-700 dark:text-sky-400' };
      case 'PRESERVE_SCAFFOLD':
        return {
          label: isZh ? '保留自訂骨架' : 'PRESERVED',
          cls: 'text-slate-600 dark:text-slate-400',
        };
      case 'USER_MODIFIED_CONFLICT':
        return {
          label: isZh ? '人工修改衝突' : 'CONFLICT',
          cls: 'text-amber-700 dark:text-amber-400',
        };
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
                ? '基底專案增量合併與差異預覽（保護人工修改、既有 Feature 與 Manifest）'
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
                  ? '目前顯示模擬既有基底專案的增量掛載預覽（含 Manifest 跨 Feature 合併與骨架保留）'
                  : 'Previewing simulated merge against an existing base project (in-memory)'
                : isZh
                  ? '選擇本機既有的 Spring Boot 基底資料夾即可自動比對 .codegen-manifest.json、增量修補 pom.xml 並逐檔解算衝突。'
                  : 'Pick an existing local Spring Boot base directory to diff against .codegen-manifest.json and incrementally patch pom.xml.'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!existingFiles && (
            <button
              type="button"
              data-testid="btn-merge-simulate-base"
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
            {isZh ? '安全雙向合併與跨 Feature Manifest 保護' : 'Safe Round-Trip Merge Protection'}
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mt-1.5 leading-relaxed">
            {isZh
              ? '當您未來匯出新 Feature 並合併至既有基底專案時，系統會增量合併 .codegen-manifest.json 保留既有的所有 Feature 雜湊基準、自動保護 user-scaffold（如 *FlowHooks.java、services/*.java）、僅修補 pom.xml 中的 @codegen 標記區塊，並支援逐檔衝突解算與離線補丁 ZIP 下載。'
              : 'Merging a new Feature into an existing base incrementally merges .codegen-manifest.json, preserves user-scaffold files, patches @codegen markers in pom.xml, and supports per-file conflict resolution and offline Patch ZIP export.'}
          </p>
        </div>
      ) : (
        <>
          {/* Merge Plan Summary & Action Filter Strip */}
          <div className="px-4 py-2 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex flex-wrap items-center gap-1">
              {[
                { id: 'ALL' as const, label: isZh ? '全部變更' : 'Changed', count: mergePlan.entries.filter((e) => e.action !== 'UNCHANGED').length },
                { id: 'CREATE' as const, label: isZh ? '新增' : 'Create', count: mergePlan.createCount },
                { id: 'POM_PATCH' as const, label: isZh ? 'POM 修補' : 'POM', count: mergePlan.pomPatchCount },
                { id: 'MANIFEST_MERGE' as const, label: 'Manifest', count: mergePlan.manifestMergeCount },
                { id: 'SAFE_UPDATE' as const, label: isZh ? '安全更新' : 'Update', count: mergePlan.safeUpdateCount },
                { id: 'PRESERVE_SCAFFOLD' as const, label: isZh ? '保留骨架' : 'Preserved', count: mergePlan.preserveScaffoldCount },
                { id: 'USER_MODIFIED_CONFLICT' as const, label: isZh ? '衝突' : 'Conflicts', count: mergePlan.conflictCount },
              ]
                .filter((item) => item.id === 'ALL' || item.count > 0)
                .map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActionFilter(item.id)}
                    className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer transition-colors whitespace-nowrap tabular-nums ${
                      actionFilter === item.id
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {item.label} ({item.count})
                  </button>
                ))}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {mergePlan.conflictCount > 0 && (
                <div className="inline-flex items-center gap-1 text-[11px] border-r border-slate-200 dark:border-slate-700 pr-2">
                  <button
                    type="button"
                    onClick={() => setAllConflicts('keep')}
                    className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    {isZh ? '衝突全保留' : 'Keep All'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllConflicts('overwrite')}
                    className="px-2 py-0.5 rounded border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer whitespace-nowrap"
                  >
                    {isZh ? '衝突全採用新版' : 'Overwrite All'}
                  </button>
                </div>
              )}

              <button
                type="button"
                data-testid="btn-download-patch-zip"
                onClick={() => onDownloadPatchZip(mergePlan.entries, conflictResolutions)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isZh ? '下載增量補丁 ZIP' : 'Download Patch ZIP'}</span>
              </button>

              {existingFiles && (
                <button
                  type="button"
                  disabled={writeBusy}
                  onClick={() => void onWriteMergedFiles(mergePlan.entries, conflictResolutions)}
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
              )}
            </div>
          </div>

          {writeResultMsg && (
            <div className="px-4 py-2 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
              {writeResultMsg}
            </div>
          )}

          {/* Split File List + Diff Viewer */}
          <div className="flex-1 flex min-h-0 overflow-hidden">
            <div className="w-80 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-y-auto p-2 space-y-0.5">
              {visibleEntries.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400">
                  {isZh ? '此篩選分類下無檔案' : 'No files in this filter category'}
                </div>
              ) : (
                visibleEntries.map((entry) => {
                  const meta = actionMeta(entry.action);
                  const selected = activeEntry?.path === entry.path;
                  const resolution = conflictResolutions[entry.path] ?? 'keep';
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
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className="text-[10px] font-mono text-slate-400 truncate">
                          {entry.path}
                        </span>
                        {entry.action === 'USER_MODIFIED_CONFLICT' && (
                          <span className="text-[10px] font-mono text-amber-700 dark:text-amber-400 shrink-0">
                            {resolution === 'overwrite'
                              ? isZh
                                ? '→ 新版'
                                : '→ New'
                              : isZh
                                ? '→ 保留'
                                : '→ Keep'}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-slate-50 dark:bg-slate-950">
              {activeEntry ? (
                <>
                  <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {activeEntry.path}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                        {activeEntry.action === 'USER_MODIFIED_CONFLICT' && (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        )}
                        <span>{isZh ? activeEntry.reasonZh : activeEntry.reasonEn}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {activeEntry.action === 'USER_MODIFIED_CONFLICT' && (
                        <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px]">
                          <button
                            type="button"
                            onClick={() => setConflictChoice(activeEntry.path, 'keep')}
                            className={`px-2 py-1 cursor-pointer whitespace-nowrap ${
                              (conflictResolutions[activeEntry.path] ?? 'keep') === 'keep'
                                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {isZh ? '保留本機' : 'Keep Local'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConflictChoice(activeEntry.path, 'overwrite')}
                            className={`px-2 py-1 cursor-pointer whitespace-nowrap ${
                              conflictResolutions[activeEntry.path] === 'overwrite'
                                ? 'bg-amber-600 text-white font-medium'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {isZh ? '採用新版' : 'Use Generated'}
                          </button>
                        </div>
                      )}

                      {activeEntry.diffLines.length > 0 && (
                        <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px]">
                          <button
                            type="button"
                            onClick={() => setDiffMode('unified')}
                            className={`px-2 py-1 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                              diffMode === 'unified'
                                ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                          >
                            <Rows2 className="w-3 h-3" />
                            <span>{isZh ? '統一' : 'Unified'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDiffMode('split')}
                            className={`px-2 py-1 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                              diffMode === 'split'
                                ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                          >
                            <Columns2 className="w-3 h-3" />
                            <span>{isZh ? '雙欄' : 'Split'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 overflow-auto p-3 font-mono text-[12px] leading-5">
                    {activeEntry.diffLines.length === 0 ? (
                      <div className="text-xs text-slate-400 p-4">
                        {isZh
                          ? '無內容變更（將維持現有檔案內容）'
                          : 'No content changes (existing file preserved)'}
                      </div>
                    ) : diffMode === 'unified' ? (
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
                    ) : (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                        <div className="grid grid-cols-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                          <div className="px-3 py-1 border-r border-slate-200 dark:border-slate-800">
                            {isZh ? '既有基底檔案' : 'Existing Base File'}
                          </div>
                          <div className="px-3 py-1">
                            {isZh ? '合併後結果' : 'Merged Result'}
                          </div>
                        </div>
                        {splitRows.map((row, idx) => (
                          <div
                            key={idx}
                            className="grid grid-cols-2 border-b border-slate-100/60 dark:border-slate-900/60"
                          >
                            <div
                              className={`px-2 whitespace-pre overflow-x-auto border-r border-slate-200 dark:border-slate-800 ${
                                row.leftType === 'del'
                                  ? 'bg-red-500/10 text-red-800 dark:text-red-300'
                                  : row.leftType === 'empty'
                                    ? 'bg-slate-100/60 dark:bg-slate-900/50'
                                    : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {row.leftType === 'del' ? '- ' : row.leftType === 'ctx' ? '  ' : ''}
                              {row.leftText}
                            </div>
                            <div
                              className={`px-2 whitespace-pre overflow-x-auto ${
                                row.rightType === 'add'
                                  ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                                  : row.rightType === 'empty'
                                    ? 'bg-slate-100/60 dark:bg-slate-900/50'
                                    : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {row.rightType === 'add' ? '+ ' : row.rightType === 'ctx' ? '  ' : ''}
                              {row.rightText}
                            </div>
                          </div>
                        ))}
                      </div>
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
