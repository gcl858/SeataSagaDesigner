'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  Folder,
  FolderOpen,
  GitBranch,
  ListTree,
  Search,
  Workflow,
  X,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type {
  FlowNodeCodeLocation,
  GeneratedFile,
  GeneratedFileCategory,
  GeneratedProjectTree,
} from '@/lib/projectSim/codegen/ir/types';
import { renderHighlightedLine } from './syntaxHighlight';

interface GeneratedFileTreePreviewProps {
  locale: Locale;
  tree: GeneratedProjectTree;
  selectedPathOverride?: string | null;
  highlightRange?: { start: number; end: number; label?: string } | null;
  onSelectPath?: (path: string) => void;
  onClearHighlight?: () => void;
}

const CATEGORY_ORDER: GeneratedFileCategory[] = [
  'feature-module',
  'platform-spi',
  'platform-core',
  'app-runtime',
  'tests',
  'mock-server',
  'root-build',
  'devops',
  'docs',
];

interface FolderTreeNode {
  name: string;
  fullPath: string;
  folders: Map<string, FolderTreeNode>;
  files: GeneratedFile[];
}

function buildDirectoryTree(files: GeneratedFile[]): FolderTreeNode {
  const root: FolderTreeNode = { name: '', fullPath: '', folders: new Map(), files: [] };
  for (const file of files) {
    const parts = file.path.split('/').filter(Boolean);
    let current = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      const nextPath = current.fullPath ? `${current.fullPath}/${seg}` : seg;
      let child = current.folders.get(seg);
      if (!child) {
        child = { name: seg, fullPath: nextPath, folders: new Map(), files: [] };
        current.folders.set(seg, child);
      }
      current = child;
    }
    current.files.push(file);
  }
  return root;
}

function collectAllFolderPaths(node: FolderTreeNode): string[] {
  const out: string[] = [];
  for (const child of node.folders.values()) {
    out.push(child.fullPath);
    out.push(...collectAllFolderPaths(child));
  }
  return out;
}

export default function GeneratedFileTreePreview({
  locale,
  tree,
  selectedPathOverride,
  highlightRange,
  onSelectPath,
  onClearHighlight,
}: GeneratedFileTreePreviewProps) {
  const isZh = locale === 'zh-TW';
  const [sidebarMode, setSidebarMode] = useState<'files' | 'trace'>('files');
  const [treeStyle, setTreeStyle] = useState<'tree' | 'category'>('tree');
  const [searchMode, setSearchMode] = useState<'path' | 'content'>('path');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<GeneratedFileCategory | 'all'>('all');
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(() => new Set());
  const [internalSelectedPath, setInternalSelectedPath] = useState<string>(() => {
    const flowFile =
      tree.files.find(
        (f) =>
          f.category === 'feature-module' &&
          f.path.includes('/flow/') &&
          f.path.endsWith('Orchestrator.java')
      ) ??
      tree.files.find(
        (f) =>
          f.category === 'feature-module' &&
          f.path.includes('/flow/') &&
          f.path.endsWith('Flow.java')
      ) ??
      tree.files[0];
    return flowFile?.path ?? '';
  });
  const [localHighlight, setLocalHighlight] = useState<{
    start: number;
    end: number;
    label?: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const codeContainerRef = useRef<HTMLDivElement>(null);

  const effectiveSelectedPath = selectedPathOverride || internalSelectedPath;
  const effectiveHighlight = highlightRange ?? localHighlight;

  const selectFile = (path: string, range?: { start: number; end: number; label?: string } | null) => {
    setInternalSelectedPath(path);
    onSelectPath?.(path);
    if (range) {
      setLocalHighlight(range);
    } else {
      setLocalHighlight(null);
      onClearHighlight?.();
    }
  };

  const categoryLabels: Record<GeneratedFileCategory, string> = {
    'root-build': isZh ? '根建置' : 'Root Build',
    'platform-spi': 'platform-spi',
    'platform-core': 'platform-core',
    'feature-module': isZh ? 'Feature 模組' : 'Feature Module',
    'app-runtime': 'app-runtime',
    'mock-server': 'mock-server',
    tests: isZh ? '測試套件' : 'Tests',
    devops: 'DevOps',
    docs: isZh ? '文件' : 'Docs',
  };

  const contentSearchMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (searchMode !== 'content' || !q) return new Map<string, number[]>();
    const map = new Map<string, number[]>();
    for (const f of tree.files) {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) continue;
      const lines = f.content.split('\n');
      const matchedLines: number[] = [];
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(q)) {
          matchedLines.push(i + 1);
          if (matchedLines.length >= 20) break;
        }
      }
      if (matchedLines.length > 0) map.set(f.path, matchedLines);
    }
    return map;
  }, [tree.files, search, searchMode, categoryFilter]);

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tree.files.filter((f) => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (!q) return true;
      if (searchMode === 'content') {
        return contentSearchMatches.has(f.path);
      }
      return (
        f.path.toLowerCase().includes(q) ||
        (f.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [tree.files, search, searchMode, categoryFilter, contentSearchMatches]);

  const activeFile: GeneratedFile | undefined = useMemo(() => {
    return (
      filteredFiles.find((f) => f.path === effectiveSelectedPath) ??
      tree.files.find((f) => f.path === effectiveSelectedPath) ??
      filteredFiles[0]
    );
  }, [filteredFiles, tree.files, effectiveSelectedPath]);

  const dirTree = useMemo(() => buildDirectoryTree(filteredFiles), [filteredFiles]);

  const groupedByCategory = useMemo(() => {
    const groups = new Map<GeneratedFileCategory, GeneratedFile[]>();
    for (const cat of CATEGORY_ORDER) {
      const list = filteredFiles.filter((f) => f.category === cat);
      if (list.length > 0) groups.set(cat, list);
    }
    return Array.from(groups.entries());
  }, [filteredFiles]);

  const groupedNodeLocations = useMemo(() => {
    const locs = tree.nodeLocations ?? [];
    const q = search.trim().toLowerCase();
    const groups = new Map<string, { flowClassName: string; filePath: string; nodes: FlowNodeCodeLocation[] }>();
    for (const loc of locs) {
      if (
        q &&
        !loc.nodeId.toLowerCase().includes(q) &&
        !loc.label.toLowerCase().includes(q) &&
        !loc.flowId.toLowerCase().includes(q)
      ) {
        continue;
      }
      let g = groups.get(loc.flowId);
      if (!g) {
        g = { flowClassName: loc.flowClassName, filePath: loc.filePath, nodes: [] };
        groups.set(loc.flowId, g);
      }
      g.nodes.push(loc);
    }
    return Array.from(groups.entries());
  }, [tree.nodeLocations, search]);

  // Auto-scroll to highlighted line when jump target changes
  useEffect(() => {
    if (!effectiveHighlight || !codeContainerRef.current) return;
    const row = codeContainerRef.current.querySelector(
      `[data-code-line="${effectiveHighlight.start}"]`
    );
    if (row && typeof (row as HTMLElement).scrollIntoView === 'function') {
      (row as HTMLElement).scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [effectiveHighlight, activeFile?.path]);

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in some iframe contexts
    }
  };

  const handleDownloadSingleFile = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path.split('/').pop() || 'file.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const toggleDir = (dirPath: string) => {
    setCollapsedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const expandAllDirs = () => setCollapsedDirs(new Set());
  const collapseAllDirs = () => setCollapsedDirs(new Set(collectAllFolderPaths(dirTree)));

  const renderTreeFolder = (node: FolderTreeNode, depth: number): React.ReactNode => {
    const folders = Array.from(node.folders.values()).sort((a, b) => a.name.localeCompare(b.name));
    const files = [...node.files].sort((a, b) => a.path.localeCompare(b.path));

    return (
      <>
        {folders.map((folder) => {
          // Collapse single-child folder chains (like src/main/java/com/example/platform) for compact reading
          let displayNode = folder;
          let displayName = folder.name;
          while (displayNode.files.length === 0 && displayNode.folders.size === 1) {
            const onlyChild = Array.from(displayNode.folders.values())[0];
            displayName = `${displayName}/${onlyChild.name}`;
            displayNode = onlyChild;
          }
          const collapsed = collapsedDirs.has(displayNode.fullPath);
          return (
            <div key={displayNode.fullPath}>
              <button
                type="button"
                onClick={() => toggleDir(displayNode.fullPath)}
                style={{ paddingLeft: `${depth * 12 + 6}px` }}
                className="w-full text-left py-1 pr-2 rounded flex items-center gap-1.5 text-[11px] font-mono text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 cursor-pointer"
                title={displayNode.fullPath}
              >
                {collapsed ? (
                  <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
                ) : (
                  <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                )}
                {collapsed ? (
                  <Folder className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                ) : (
                  <FolderOpen className="w-3.5 h-3.5 text-blue-500/80 shrink-0" />
                )}
                <span className="truncate">{displayName}</span>
              </button>
              {!collapsed && renderTreeFolder(displayNode, depth + 1)}
            </div>
          );
        })}

        {files.map((file) => {
          const selected = activeFile?.path === file.path;
          const shortName = file.path.split('/').pop() || file.path;
          const matchLines = contentSearchMatches.get(file.path);
          return (
            <button
              key={file.path}
              type="button"
              onClick={() =>
                selectFile(
                  file.path,
                  matchLines && matchLines.length > 0
                    ? { start: matchLines[0], end: matchLines[0] }
                    : null
                )
              }
              style={{ paddingLeft: `${depth * 12 + 18}px` }}
              title={file.path}
              className={`w-full text-left py-1 pr-2 rounded flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                selected
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                <span className="text-xs font-mono truncate">{shortName}</span>
              </span>
              {matchLines && matchLines.length > 0 && (
                <span className="text-[10px] font-mono text-blue-600 dark:text-blue-400 shrink-0 tabular-nums">
                  {matchLines.length}
                </span>
              )}
            </button>
          );
        })}
      </>
    );
  };

  const lines = activeFile ? activeFile.content.split('\n') : [];
  const totalNodesCount = tree.nodeLocations?.length ?? 0;

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* Left Explorer / Traceability Panel */}
      <div className="w-80 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col min-h-0">
        {/* Top Mode Switcher: Files vs Saga Node Traceability */}
        <div className="p-2 border-b border-slate-100 dark:border-slate-800 space-y-2">
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSidebarMode('files')}
              className={`px-2 py-1 text-[11px] font-medium rounded flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                sidebarMode === 'files'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <ListTree className="w-3 h-3" />
              <span>
                {isZh ? '檔案總管' : 'Files'} ({tree.files.length})
              </span>
            </button>
            <button
              type="button"
              data-testid="btn-preview-node-trace"
              onClick={() => setSidebarMode('trace')}
              className={`px-2 py-1 text-[11px] font-medium rounded flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                sidebarMode === 'trace'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Workflow className="w-3 h-3" />
              <span>
                {isZh ? '節點追蹤' : 'Node Trace'} ({totalNodesCount})
              </span>
            </button>
          </div>

          {/* Search Input + Path/Content Mode Toggle */}
          <div className="flex items-center gap-1">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  sidebarMode === 'trace'
                    ? isZh
                      ? '搜尋 Saga 節點或流程...'
                      : 'Filter Saga nodes...'
                    : searchMode === 'content'
                      ? isZh
                        ? '全文搜尋生成程式碼...'
                        : 'Search inside code...'
                      : isZh
                        ? '搜尋檔名或類別...'
                        : 'Filter file paths...'
                }
                className="w-full pl-8 pr-6 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label={isZh ? '清除搜尋' : 'Clear search'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            {sidebarMode === 'files' && (
              <button
                type="button"
                onClick={() => setSearchMode((m) => (m === 'path' ? 'content' : 'path'))}
                title={
                  searchMode === 'content'
                    ? isZh
                      ? '目前：全文搜尋（點擊切換回檔名篩選）'
                      : 'Mode: Full-text search'
                    : isZh
                      ? '目前：檔名篩選（點擊切換全文搜尋）'
                      : 'Mode: File path filter'
                }
                className={`px-2 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  searchMode === 'content'
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {searchMode === 'content' ? (isZh ? '全文' : 'Text') : isZh ? '檔名' : 'Path'}
              </button>
            )}
          </div>

          {/* Tree Style & Category Filters (only in files mode) */}
          {sidebarMode === 'files' && (
            <>
              <div className="flex items-center justify-between text-[11px]">
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setTreeStyle('tree')}
                    className={`px-1.5 py-0.5 rounded cursor-pointer ${
                      treeStyle === 'tree'
                        ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {isZh ? '目錄樹' : 'Tree'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTreeStyle('category')}
                    className={`px-1.5 py-0.5 rounded cursor-pointer ${
                      treeStyle === 'category'
                        ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {isZh ? '模組分類' : 'Grouped'}
                  </button>
                </div>
                {treeStyle === 'tree' && (
                  <div className="inline-flex items-center gap-2 text-slate-400">
                    <button
                      type="button"
                      onClick={expandAllDirs}
                      className="hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {isZh ? '全展' : 'Expand'}
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={collapseAllDirs}
                      className="hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {isZh ? '全收' : 'Collapse'}
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setCategoryFilter('all')}
                  className={`px-2 py-0.5 text-[11px] rounded border cursor-pointer transition-colors ${
                    categoryFilter === 'all'
                      ? 'bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-100'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {isZh ? '全部' : 'All'} ({tree.files.length})
                </button>
                {CATEGORY_ORDER.filter((c) => tree.stats.byCategory[c] > 0).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2 py-0.5 text-[11px] rounded border cursor-pointer transition-colors ${
                      categoryFilter === cat
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {categoryLabels[cat]} ({tree.stats.byCategory[cat]})
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Explorer Body */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sidebarMode === 'trace' ? (
            groupedNodeLocations.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400">
                {isZh
                  ? '目前匯出模式無流程節點可追蹤（請選擇含 Feature 模組的模式）'
                  : 'No orchestration nodes to trace in this packaging mode.'}
              </div>
            ) : (
              <div className="space-y-3">
                {groupedNodeLocations.map(([flowId, group]) => (
                  <div key={flowId}>
                    <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1.5 truncate font-mono">
                        <GitBranch className="w-3 h-3 shrink-0 text-blue-500" />
                        <span className="truncate">{group.flowClassName}</span>
                      </span>
                      <span className="font-mono tabular-nums">{group.nodes.length}</span>
                    </div>
                    <div className="space-y-0.5 mt-0.5">
                      {group.nodes.map((loc) => {
                        const isActiveNode =
                          activeFile?.path === loc.filePath &&
                          effectiveHighlight?.start === loc.startLine;
                        return (
                          <button
                            key={`${loc.flowId}-${loc.nodeId}-${loc.startLine}`}
                            type="button"
                            onClick={() =>
                              selectFile(loc.filePath, {
                                start: loc.startLine,
                                end: loc.endLine,
                                label: `${loc.flowId} · ${loc.nodeId}`,
                              })
                            }
                            className={`w-full text-left px-2 py-1.5 rounded-md cursor-pointer transition-colors ${
                              isActiveNode
                                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-mono font-medium truncate">
                                {loc.nodeId}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400 shrink-0 tabular-nums">
                                L{loc.startLine}–{loc.endLine}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {loc.nodeKind} · {loc.label}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : treeStyle === 'tree' ? (
            filteredFiles.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400">
                {isZh ? '沒有符合條件的檔案' : 'No matching files'}
              </div>
            ) : (
              renderTreeFolder(dirTree, 0)
            )
          ) : (
            <div className="space-y-3">
              {groupedByCategory.map(([cat, list]) => (
                <div key={cat}>
                  <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <Folder className="w-3 h-3" />
                      {categoryLabels[cat]}
                    </span>
                    <span className="font-mono tabular-nums">{list.length}</span>
                  </div>
                  <div className="space-y-0.5 mt-0.5">
                    {list.map((file) => {
                      const selected = activeFile?.path === file.path;
                      const shortName = file.path.split('/').pop() || file.path;
                      const dirHint = file.path.includes('/')
                        ? file.path.slice(0, file.path.lastIndexOf('/'))
                        : '';
                      return (
                        <button
                          key={file.path}
                          type="button"
                          onClick={() => selectFile(file.path, null)}
                          title={file.path}
                          className={`w-full text-left px-2 py-1.5 rounded-md flex items-start gap-2 cursor-pointer transition-colors ${
                            selected
                              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <FileCode2 className="w-3.5 h-3.5 mt-0.5 shrink-0 opacity-70" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-mono font-medium truncate">{shortName}</div>
                            {dirHint && (
                              <div className="text-[10px] font-mono text-slate-400 truncate">
                                {dirHint}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right Code Viewer */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-slate-50 dark:bg-slate-950">
        {activeFile ? (
          <>
            <div className="px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {activeFile.path}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 truncate">
                  {activeFile.ownership} · {activeFile.language.toUpperCase()} · {lines.length}{' '}
                  {isZh ? '行' : 'lines'}
                  {activeFile.description ? ` · ${activeFile.description}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {effectiveHighlight && (
                  <button
                    type="button"
                    onClick={() => {
                      setLocalHighlight(null);
                      onClearHighlight?.();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 cursor-pointer whitespace-nowrap"
                  >
                    <span>
                      {effectiveHighlight.label
                        ? `${effectiveHighlight.label} (L${effectiveHighlight.start}–${effectiveHighlight.end})`
                        : `L${effectiveHighlight.start}–${effectiveHighlight.end}`}
                    </span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownloadSingleFile}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isZh ? '下載此檔' : 'Download'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? (isZh ? '已複製' : 'Copied') : isZh ? '複製程式碼' : 'Copy'}</span>
                </button>
              </div>
            </div>
            <div ref={codeContainerRef} className="flex-1 overflow-auto p-3 font-mono text-[12px] leading-5">
              <table className="w-full border-collapse">
                <tbody>
                  {lines.map((line, i) => {
                    const lineNo = i + 1;
                    const isHighlighted =
                      effectiveHighlight !== null &&
                      lineNo >= effectiveHighlight.start &&
                      lineNo <= effectiveHighlight.end;
                    return (
                      <tr
                        key={i}
                        data-code-line={lineNo}
                        className={
                          isHighlighted
                            ? 'bg-blue-500/15 dark:bg-blue-400/15'
                            : 'hover:bg-slate-200/40 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td
                          className={`select-none pr-3 text-right text-[11px] w-11 align-top tabular-nums ${
                            isHighlighted
                              ? 'text-blue-700 dark:text-blue-300 font-semibold'
                              : 'text-slate-400'
                          }`}
                        >
                          {lineNo}
                        </td>
                        <td className="whitespace-pre">
                          {renderHighlightedLine(line, activeFile.language)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
            {isZh ? '沒有符合條件的檔案' : 'No matching files'}
          </div>
        )}
      </div>
    </div>
  );
}
