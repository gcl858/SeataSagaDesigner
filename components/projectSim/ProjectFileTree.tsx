'use client';

import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FileCode2,
  FileText,
  FileJson,
  Database,
  BookOpen,
  Search,
  ChevronsDownUp,
  ChevronsUpDown,
  AlertCircle,
  EyeOff,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type {
  FileRoleCategory,
  FileUsageStatus,
  ProjectFileLineageEntry,
  SkippedProjectFile,
} from '@/lib/projectSim/types';

export type FileStatusFilter = 'all' | FileUsageStatus;

interface ProjectFileTreeProps {
  entries: ProjectFileLineageEntry[];
  skippedFiles?: SkippedProjectFile[];
  selectedPath: string;
  statusFilter: FileStatusFilter;
  locale: Locale;
  onSelectFile: (filePath: string) => void;
}

interface FolderNode {
  kind: 'folder';
  name: string;
  path: string;
  children: TreeNode[];
  counts: {
    total: number;
    active: number;
    metadataOnly: number;
    error: number;
    unused: number;
  };
}

interface FileLeafNode {
  kind: 'file';
  entry: ProjectFileLineageEntry;
}

type TreeNode = FolderNode | FileLeafNode;

function buildTree(entries: ProjectFileLineageEntry[]): FolderNode {
  const root: FolderNode = {
    kind: 'folder',
    name: '',
    path: '',
    children: [],
    counts: { total: 0, active: 0, metadataOnly: 0, error: 0, unused: 0 },
  };

  const folderMap = new Map<string, FolderNode>();
  folderMap.set('', root);

  const ensureFolder = (folderPath: string): FolderNode => {
    const existing = folderMap.get(folderPath);
    if (existing) return existing;
    const slash = folderPath.lastIndexOf('/');
    const parentPath = slash >= 0 ? folderPath.slice(0, slash) : '';
    const name = slash >= 0 ? folderPath.slice(slash + 1) : folderPath;
    const parent = ensureFolder(parentPath);
    const node: FolderNode = {
      kind: 'folder',
      name,
      path: folderPath,
      children: [],
      counts: { total: 0, active: 0, metadataOnly: 0, error: 0, unused: 0 },
    };
    parent.children.push(node);
    folderMap.set(folderPath, node);
    return node;
  };

  for (const entry of entries) {
    const parent = ensureFolder(entry.directory);
    parent.children.push({ kind: 'file', entry });

    // Bubble counts up to root
    let curPath: string | null = entry.directory;
    while (curPath !== null) {
      const f = folderMap.get(curPath);
      if (f) {
        f.counts.total += 1;
        if (entry.status === 'active') f.counts.active += 1;
        else if (entry.status === 'metadata-only') f.counts.metadataOnly += 1;
        else if (entry.status === 'error') f.counts.error += 1;
        else f.counts.unused += 1;
      }
      if (curPath === '') break;
      const slash = curPath.lastIndexOf('/');
      curPath = slash >= 0 ? curPath.slice(0, slash) : '';
    }
  }

  const sortChildren = (node: FolderNode) => {
    node.children.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      const na = a.kind === 'folder' ? a.name : a.entry.name;
      const nb = b.kind === 'folder' ? b.name : b.entry.name;
      return na.localeCompare(nb);
    });
    for (const c of node.children) {
      if (c.kind === 'folder') sortChildren(c);
    }
  };
  sortChildren(root);

  return root;
}

function collectAllFolderPaths(node: FolderNode): string[] {
  const out: string[] = [];
  for (const c of node.children) {
    if (c.kind === 'folder') {
      out.push(c.path);
      out.push(...collectAllFolderPaths(c));
    }
  }
  return out;
}

function roleIcon(role: FileRoleCategory) {
  switch (role) {
    case 'database':
      return Database;
    case 'docs':
      return BookOpen;
    case 'layout-sidecar':
      return FileJson;
    case 'manifest':
    case 'internal-api':
    case 'external-api':
    case 'mock-rules':
    case 'statelang':
    case 'mock-plugin':
    case 'java-service':
    case 'reconciliation':
    case 'scenarios':
      return FileCode2;
    default:
      return FileText;
  }
}

function statusDotClass(status: FileUsageStatus, unusedKind?: string): string {
  switch (status) {
    case 'active':
      return 'bg-emerald-500';
    case 'metadata-only':
      return 'bg-sky-500';
    case 'error':
      return 'bg-red-500';
    case 'unused':
      return unusedKind === 'orphan-or-disabled' ? 'bg-amber-400' : 'bg-slate-300 dark:bg-slate-600';
  }
}

export default function ProjectFileTree({
  entries,
  skippedFiles = [],
  selectedPath,
  statusFilter,
  locale,
  onSelectFile,
}: ProjectFileTreeProps) {
  const isZh = locale === 'zh-TW';
  const [search, setSearch] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set());
  const [skippedOpen, setSkippedOpen] = useState(false);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (!q) return true;
      return (
        e.path.toLowerCase().includes(q) ||
        e.reasonZh.toLowerCase().includes(q) ||
        e.reasonEn.toLowerCase().includes(q) ||
        e.usedBy.some(
          (u) =>
            u.sectionZh.toLowerCase().includes(q) ||
            u.sectionEn.toLowerCase().includes(q) ||
            u.detailsZh.toLowerCase().includes(q)
        )
      );
    });
  }, [entries, statusFilter, search]);

  const tree = useMemo(() => buildTree(filteredEntries), [filteredEntries]);
  const allFolderPaths = useMemo(() => collectAllFolderPaths(tree), [tree]);

  // Ensure ancestor folders of selectedPath are never hidden when searching or jumping
  const selectedAncestors = useMemo(() => {
    const set = new Set<string>();
    const parts = selectedPath.split('/');
    for (let i = 1; i < parts.length; i++) {
      set.add(parts.slice(0, i).join('/'));
    }
    return set;
  }, [selectedPath]);

  const toggleFolder = (folderPath: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  const isFolderExpanded = (folderPath: string) => {
    if (search.trim()) return true;
    if (!collapsedFolders.has(folderPath)) return true;
    return false;
  };

  const renderNode = (node: TreeNode, depth: number): React.ReactNode => {
    if (node.kind === 'folder') {
      const expanded = isFolderExpanded(node.path) || (selectedAncestors.has(node.path) && !collapsedFolders.has(node.path));
      const allActive = node.counts.active === node.counts.total && node.counts.total > 0;
      const allUnused = node.counts.unused === node.counts.total && node.counts.total > 0;
      const hasError = node.counts.error > 0;

      return (
        <div key={`dir:${node.path}`}>
          <button
            type="button"
            onClick={() => toggleFolder(node.path)}
            style={{ paddingLeft: 8 + depth * 14 }}
            className="w-full pr-2 py-1.5 text-left text-[11px] font-mono flex items-center justify-between gap-1.5 hover:bg-slate-100/80 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <span className="flex items-center gap-1 min-w-0">
              {expanded ? (
                <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
              ) : (
                <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
              )}
              {expanded ? (
                <FolderOpen className="w-3.5 h-3.5 text-amber-500/90 dark:text-amber-400/90 shrink-0" />
              ) : (
                <Folder className="w-3.5 h-3.5 text-amber-500/80 dark:text-amber-400/80 shrink-0" />
              )}
              <span className="truncate font-semibold">{node.name}</span>
            </span>
            <span
              className={`text-[10px] tabular-nums shrink-0 px-1 rounded ${
                hasError
                  ? 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40'
                  : allActive
                    ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50/80 dark:bg-emerald-950/40'
                    : allUnused
                      ? 'text-slate-400 dark:text-slate-500'
                      : 'text-sky-700 dark:text-sky-400 bg-sky-50/80 dark:bg-sky-950/40'
              }`}
              title={
                isZh
                  ? `已啟用 ${node.counts.active} / 共 ${node.counts.total} 檔`
                  : `${node.counts.active} active / ${node.counts.total} total`
              }
            >
              {node.counts.active + node.counts.metadataOnly}/{node.counts.total}
            </span>
          </button>
          {expanded && node.children.map((child) => renderNode(child, depth + 1))}
        </div>
      );
    }

    const { entry } = node;
    const active = entry.path === selectedPath;
    const Icon = roleIcon(entry.role);
    const hasIssues = entry.issueIds.length > 0;

    return (
      <button
        key={`file:${entry.path}`}
        type="button"
        onClick={() => onSelectFile(entry.path)}
        title={`${entry.path}\n${isZh ? entry.reasonZh : entry.reasonEn}`}
        data-testid={`validator-tree-file-${entry.path}`}
        style={{ paddingLeft: 18 + depth * 14 }}
        className={`w-full pr-2 py-1.5 text-left text-[11px] font-mono flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
          active
            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold border-l-2 border-blue-600'
            : entry.status === 'unused'
              ? 'text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/40 hover:text-slate-700 dark:hover:text-slate-300'
              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass(entry.status, entry.unusedKind)}`}
          />
          <Icon className="w-3 h-3 shrink-0 opacity-70" />
          <span className="truncate">{entry.name}</span>
        </span>
        <span className="flex items-center gap-1 shrink-0 text-[10px] tabular-nums">
          {hasIssues && <AlertCircle className="w-3 h-3 text-amber-500 shrink-0" />}
          {entry.status === 'active' ? (
            <span className="text-emerald-600 dark:text-emerald-400">
              {entry.usedBy.length > 0 ? `${entry.usedBy.length}${isZh ? '處' : 'x'}` : '✓'}
            </span>
          ) : entry.status === 'metadata-only' ? (
            <span className="text-sky-600 dark:text-sky-400">{isZh ? '靜態' : 'meta'}</span>
          ) : entry.status === 'error' ? (
            <span className="text-red-600 dark:text-red-400">ERR</span>
          ) : entry.unusedKind === 'orphan-or-disabled' ? (
            <span className="text-amber-600 dark:text-amber-400">{isZh ? '孤立' : 'orphan'}</span>
          ) : (
            <span className="text-slate-400">{isZh ? '未用' : 'unused'}</span>
          )}
        </span>
      </button>
    );
  };

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden bg-white dark:bg-slate-900">
      {/* Search + Expand/Collapse Toolbar */}
      <div className="p-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 shrink-0">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isZh ? '篩選檔案路徑或用途…' : 'Filter files or usage…'}
            className="w-full h-7 pl-6 pr-2 text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-600"
          />
        </div>
        <button
          type="button"
          onClick={() => setCollapsedFolders(new Set())}
          title={isZh ? '全部展開' : 'Expand all'}
          aria-label={isZh ? '全部展開資料夾' : 'Expand all folders'}
          className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
        >
          <ChevronsUpDown className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setCollapsedFolders(new Set(allFolderPaths))}
          title={isZh ? '全部收合' : 'Collapse all'}
          aria-label={isZh ? '全部收合資料夾' : 'Collapse all folders'}
          className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
        >
          <ChevronsDownUp className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Recursive File Tree */}
      <div className="flex-1 overflow-y-auto py-1">
        {tree.children.length === 0 ? (
          <div className="p-4 text-center text-[11px] text-slate-400">
            {isZh ? '無符合條件的專案檔案。' : 'No matching project files.'}
          </div>
        ) : (
          tree.children.map((node) => renderNode(node, 0))
        )}
      </div>

      {/* Optional Skipped Files Footer */}
      {skippedFiles.length > 0 && (
        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 shrink-0">
          <button
            type="button"
            onClick={() => setSkippedOpen((v) => !v)}
            className="w-full px-2.5 py-1.5 text-left text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1 hover:bg-slate-100 dark:hover:bg-slate-800/60 cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <EyeOff className="w-3 h-3 shrink-0" />
              <span>
                {isZh
                  ? `載入時略過之非規格檔 (${skippedFiles.length})`
                  : `Skipped on import (${skippedFiles.length})`}
              </span>
            </span>
            {skippedOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </button>
          {skippedOpen && (
            <div className="max-h-28 overflow-y-auto px-2.5 pb-2 space-y-0.5 font-mono text-[10px] text-slate-400">
              {skippedFiles.map((sf) => (
                <div key={sf.path} className="flex items-center justify-between gap-2 truncate">
                  <span className="truncate" title={sf.path}>
                    {sf.path}
                  </span>
                  <span className="shrink-0 opacity-75">{sf.reason}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
