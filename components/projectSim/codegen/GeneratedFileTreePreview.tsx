'use client';

import React, { useMemo, useState } from 'react';
import { Check, Copy, FileCode2, Folder, Search } from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type {
  GeneratedFile,
  GeneratedFileCategory,
  GeneratedProjectTree,
} from '@/lib/projectSim/codegen/ir/types';

interface GeneratedFileTreePreviewProps {
  locale: Locale;
  tree: GeneratedProjectTree;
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

export default function GeneratedFileTreePreview({
  locale,
  tree,
}: GeneratedFileTreePreviewProps) {
  const isZh = locale === 'zh-TW';
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<GeneratedFileCategory | 'all'>('all');
  const [selectedPath, setSelectedPath] = useState<string>(() => {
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
  const [copied, setCopied] = useState(false);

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

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tree.files.filter((f) => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (q && !f.path.toLowerCase().includes(q) && !(f.description ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [tree.files, search, categoryFilter]);

  const activeFile: GeneratedFile | undefined = useMemo(() => {
    return (
      filteredFiles.find((f) => f.path === selectedPath) ??
      tree.files.find((f) => f.path === selectedPath) ??
      filteredFiles[0]
    );
  }, [filteredFiles, tree.files, selectedPath]);

  const groupedByCategory = useMemo(() => {
    const groups = new Map<GeneratedFileCategory, GeneratedFile[]>();
    for (const cat of CATEGORY_ORDER) {
      const list = filteredFiles.filter((f) => f.category === cat);
      if (list.length > 0) groups.set(cat, list);
    }
    return Array.from(groups.entries());
  }, [filteredFiles]);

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

  const lines = activeFile ? activeFile.content.split('\n') : [];

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* Left File Explorer */}
      <div className="w-80 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col min-h-0">
        <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isZh ? '搜尋檔名或類別...' : 'Filter files...'}
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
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
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-3">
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
                      onClick={() => setSelectedPath(file.path)}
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
                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                  {activeFile.ownership} · {lines.length} {isZh ? '行' : 'lines'}
                  {activeFile.description ? ` · ${activeFile.description}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? (isZh ? '已複製' : 'Copied') : isZh ? '複製程式碼' : 'Copy'}</span>
              </button>
            </div>
            <div className="flex-1 overflow-auto p-3 font-mono text-[12px] leading-5">
              <table className="w-full border-collapse">
                <tbody>
                  {lines.map((line, i) => (
                    <tr key={i} className="hover:bg-slate-200/40 dark:hover:bg-slate-800/40">
                      <td className="select-none pr-3 text-right text-[11px] text-slate-400 w-10 align-top tabular-nums">
                        {i + 1}
                      </td>
                      <td className="whitespace-pre text-slate-800 dark:text-slate-200">{line}</td>
                    </tr>
                  ))}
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
