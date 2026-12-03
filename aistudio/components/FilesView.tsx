'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  ChevronRight,
  Download,
  Eye,
  FileCode2,
  FilePlus2,
  Folder,
  FolderPlus,
  GitCompare,
  Pencil,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  ShieldAlert,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { DiffLine, FileReadResult, SearchMatch, TrashItem, WorkspaceEntry } from '@/aistudio/lib/types';
import { formatBytes, OpsApiError, opsFetch } from './api-client';
import { DiffViewer } from './DiffViewer';
import { useOps } from './OpsContext';
import { SafeMarkdown } from './SafeMarkdown';

interface OpenFileTab {
  path: string;
  file: FileReadResult;
  draftContent: string;
  dirty: boolean;
}

export function FilesView() {
  const {
    meta,
    pushToast,
    sendToAiChat,
    prefillCommand,
    tailLogFile,
    pendingFileJump,
    consumePendingFileJump,
  } = useOps();

  const [currentDir, setCurrentDir] = useState('');
  const [entries, setEntries] = useState<WorkspaceEntry[]>([]);
  const [hasGit, setHasGit] = useState(false);
  const [filesMode, setFilesMode] = useState<'rw' | 'ro'>('rw');
  const [showHidden, setShowHidden] = useState(true);
  const [showIgnored, setShowIgnored] = useState(false);
  const [loadingDir, setLoadingDir] = useState(false);

  const [leftTab, setLeftTab] = useState<'tree' | 'search' | 'trash'>('tree');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'name' | 'grep'>('name');
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [searching, setSearching] = useState(false);

  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);

  // Multi-tab editor state
  const [openTabs, setOpenTabs] = useState<OpenFileTab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [editorMode, setEditorMode] = useState<'edit' | 'preview' | 'diff'>('edit');
  const [gitDiffData, setGitDiffData] = useState<{
    available: boolean;
    diff: DiffLine[];
    commits: Array<{ hash: string; author: string; date: string; message: string }>;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  // Conflict modal (409 ETag)
  const [conflictModal, setConflictModal] = useState<{
    path: string;
    diff: DiffLine[];
    serverContent: string;
    currentEtag: string;
  } | null>(null);

  // Create file / dir / rename modal
  const [actionModal, setActionModal] = useState<{
    kind: 'touch' | 'mkdir' | 'rename';
    fromPath?: string;
    value: string;
  } | null>(null);

  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const activeTab = useMemo(
    () => openTabs.find((t) => t.path === activePath) ?? null,
    [openTabs, activePath]
  );

  const loadDirectory = useCallback(
    async (dirPath: string) => {
      setLoadingDir(true);
      try {
        const res = await opsFetch<{
          path: string;
          entries: WorkspaceEntry[];
          hasGit: boolean;
          filesMode: 'rw' | 'ro';
        }>(
          `/aistudio/api/files/list?path=${encodeURIComponent(dirPath)}&hidden=${showHidden ? '1' : '0'}&ignored=${showIgnored ? '1' : '0'}`
        );
        setCurrentDir(res.path);
        setEntries(res.entries);
        setHasGit(res.hasGit);
        setFilesMode(res.filesMode);
      } catch (err) {
        if (err instanceof OpsApiError && err.status !== 401) {
          pushToast('error', err.message);
        }
      } finally {
        setLoadingDir(false);
      }
    },
    [showHidden, showIgnored, pushToast]
  );

  const loadTrash = useCallback(async () => {
    try {
      const res = await opsFetch<{ items: TrashItem[] }>('/aistudio/api/files/trash');
      setTrashItems(res.items);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadDirectory(currentDir);
    }, 0);
    return () => clearTimeout(t);
  }, [currentDir, loadDirectory]);

  useEffect(() => {
    if (leftTab !== 'trash') return;
    const t = setTimeout(() => {
      void loadTrash();
    }, 0);
    return () => clearTimeout(t);
  }, [leftTab, loadTrash]);

  const openFile = useCallback(
    async (relPath: string, offset = 0) => {
      try {
        const file = await opsFetch<FileReadResult>(
          `/aistudio/api/files/read?path=${encodeURIComponent(relPath)}&offset=${offset}`
        );
        setOpenTabs((prev) => {
          const exists = prev.find((t) => t.path === file.path);
          if (exists) {
            return prev.map((t) =>
              t.path === file.path ? { ...t, file, draftContent: file.content, dirty: false } : t
            );
          }
          return [...prev.slice(-7), { path: file.path, file, draftContent: file.content, dirty: false }];
        });
        setActivePath(file.path);
        setEditorMode(file.name.toLowerCase().endsWith('.md') ? 'preview' : 'edit');
        setGitDiffData(null);
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : '無法讀取檔案');
      }
    },
    [pushToast]
  );

  // Consume cross-module file jump
  useEffect(() => {
    if (!pendingFileJump) return;
    const t = setTimeout(() => {
      const jump = consumePendingFileJump();
      if (jump?.path) {
        void openFile(jump.path);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [pendingFileJump, consumePendingFileJump, openFile]);

  const handleSave = useCallback(
    async (force = false) => {
      if (!activeTab || activeTab.file.isBinary || activeTab.file.isTruncated) return;
      setSaving(true);
      try {
        const res = await opsFetch<{ ok: true; etag: string; size: number; mtimeIso: string }>(
          '/aistudio/api/files/write',
          {
            method: 'PUT',
            body: JSON.stringify({
              path: activeTab.path,
              content: activeTab.draftContent,
              expectedEtag: activeTab.file.etag,
              force,
            }),
          }
        );
        setOpenTabs((prev) =>
          prev.map((t) =>
            t.path === activeTab.path
              ? {
                  ...t,
                  dirty: false,
                  file: {
                    ...t.file,
                    content: t.draftContent,
                    etag: res.etag,
                    size: res.size,
                    mtimeIso: res.mtimeIso,
                  },
                }
              : t
          )
        );
        setConflictModal(null);
        pushToast('success', `已儲存 ${activeTab.file.name}`);
        loadDirectory(currentDir);
      } catch (err) {
        if (err instanceof OpsApiError && err.code === 'FILE_CONFLICT' && err.details) {
          setConflictModal({
            path: activeTab.path,
            diff: (err.details.diff as DiffLine[]) ?? [],
            serverContent: String(err.details.serverContent ?? ''),
            currentEtag: String(err.details.currentEtag ?? ''),
          });
        } else {
          pushToast('error', err instanceof Error ? err.message : '儲存失敗');
        }
      } finally {
        setSaving(false);
      }
    },
    [activeTab, currentDir, loadDirectory, pushToast]
  );

  // Ctrl+S shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (activeTab?.dirty) {
          e.preventDefault();
          handleSave(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab?.dirty, handleSave]);

  const handleOpenGitDiff = async () => {
    if (!activeTab) return;
    setEditorMode('diff');
    try {
      const info = await opsFetch<{
        available: boolean;
        diff: DiffLine[];
        commits: Array<{ hash: string; author: string; date: string; message: string }>;
      }>(`/aistudio/api/files/git-diff?path=${encodeURIComponent(activeTab.path)}`);
      setGitDiffData(info);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '無法讀取 Git 差異');
    }
  };

  const handleActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionModal || !actionModal.value.trim()) return;
    const raw = actionModal.value.trim();
    const targetPath =
      actionModal.kind === 'rename'
        ? raw
        : currentDir
          ? `${currentDir}/${raw}`
          : raw;

    try {
      if (actionModal.kind === 'touch') {
        const res = await opsFetch<{ path: string }>('/aistudio/api/files/touch', {
          method: 'POST',
          body: JSON.stringify({ path: targetPath, content: '' }),
        });
        pushToast('success', `已建立檔案：${res.path}`);
        setActionModal(null);
        await loadDirectory(currentDir);
        openFile(res.path);
      } else if (actionModal.kind === 'mkdir') {
        const res = await opsFetch<{ path: string }>('/aistudio/api/files/mkdir', {
          method: 'POST',
          body: JSON.stringify({ path: targetPath }),
        });
        pushToast('success', `已建立目錄：${res.path}`);
        setActionModal(null);
        loadDirectory(currentDir);
      } else if (actionModal.kind === 'rename' && actionModal.fromPath) {
        const res = await opsFetch<{ from: string; to: string }>('/aistudio/api/files/rename', {
          method: 'POST',
          body: JSON.stringify({ from: actionModal.fromPath, to: targetPath }),
        });
        pushToast('success', `已更名為 ${res.to}`);
        setActionModal(null);
        setOpenTabs((prev) => prev.filter((t) => t.path !== res.from));
        if (activePath === res.from) setActivePath(null);
        loadDirectory(currentDir);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '操作失敗');
    }
  };

  const handleSoftDelete = async (relPath: string) => {
    try {
      await opsFetch(`/aistudio/api/files/delete?path=${encodeURIComponent(relPath)}`, {
        method: 'DELETE',
      });
      pushToast('info', `已移至回收桶：${relPath}`);
      setOpenTabs((prev) => prev.filter((t) => t.path !== relPath));
      if (activePath === relPath) setActivePath(null);
      loadDirectory(currentDir);
      loadTrash();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '移至回收桶失敗');
    }
  };

  const handleRestoreTrash = async (id: string) => {
    try {
      const res = await opsFetch<{ restoredPath: string }>('/aistudio/api/files/trash', {
        method: 'POST',
        body: JSON.stringify({ id }),
      });
      pushToast('success', `已還原至 ${res.restoredPath}`);
      loadTrash();
      loadDirectory(currentDir);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '還原失敗');
    }
  };

  const handlePurgeTrash = async (id?: string) => {
    try {
      await opsFetch(`/aistudio/api/files/trash${id ? `?id=${encodeURIComponent(id)}` : ''}`, {
        method: 'DELETE',
      });
      pushToast('info', id ? '已永久移除此項目' : '已清空回收桶');
      loadTrash();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '清理回收桶失敗');
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const form = new FormData();
    form.append('dir', currentDir);
    for (let i = 0; i < files.length; i++) {
      form.append('files', files[i]);
    }
    try {
      const res = await opsFetch<{ uploaded: Array<{ name: string }> }>('/aistudio/api/files/upload', {
        method: 'POST',
        body: form,
      });
      pushToast('success', `已上傳 ${res.uploaded.length} 個檔案`);
      loadDirectory(currentDir);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '上傳失敗');
    }
  };

  const handleDownloadFile = async (relPath: string, name: string) => {
    try {
      const ticketRes = await opsFetch<{ ticket: string }>('/aistudio/api/auth/ticket', { method: 'POST' });
      const url = `/aistudio/api/files/download?path=${encodeURIComponent(relPath)}&ticket=${encodeURIComponent(ticketRes.ticket)}`;
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '下載失敗');
    }
  };

  const handleRunSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await opsFetch<{ matches: SearchMatch[] }>(
        `/aistudio/api/files/search?q=${encodeURIComponent(searchQuery)}&mode=${searchMode}&ignored=${showIgnored ? '1' : '0'}`
      );
      setSearchMatches(res.matches);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '搜尋失敗');
    } finally {
      setSearching(false);
    }
  };

  // JSON syntax check for active JSON file
  const jsonValidationError = useMemo(() => {
    if (!activeTab || !activeTab.file.name.endsWith('.json')) return null;
    try {
      JSON.parse(activeTab.draftContent);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'JSON 語法錯誤';
    }
  }, [activeTab]);

  const breadcrumbs = currentDir ? currentDir.split('/').filter(Boolean) : [];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            工作區檔案管理與編輯器
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
            <span>realpath 沙箱隔離</span>
            <span aria-hidden="true">·</span>
            <span>模式：{filesMode === 'rw' ? '可讀寫 (RW)' : '唯讀 (RO)'}</span>
            <span aria-hidden="true">·</span>
            <span>ETag 樂觀鎖 · 軟刪除回收桶</span>
          </div>
        </div>

        {/* Quick Directory Jumps */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(meta?.workspace.quickJumps ?? ['']).map((dir) => (
            <button
              key={dir || 'root'}
              type="button"
              onClick={() => {
                setLeftTab('tree');
                setCurrentDir(dir);
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors cursor-pointer ${
                currentDir === dir && leftTab === 'tree'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              /{dir}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[600px]">
        {/* Left Sidebar: Explorer / Search / Trash */}
        <div className="lg:col-span-4 xl:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] flex flex-col overflow-hidden max-h-[680px]">
          {/* Switcher */}
          <div className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 text-xs font-medium">
            <button
              type="button"
              onClick={() => setLeftTab('tree')}
              className={`py-2.5 text-center transition-colors cursor-pointer ${
                leftTab === 'tree'
                  ? 'text-blue-600 dark:text-blue-400 border-b-2 border-blue-600 dark:border-blue-400'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              檔案樹
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('search')}
              className={`py-2.5 text-center transition-colors cursor-pointer ${
                leftTab === 'search'
                  ? 'text-blue-600 dark:text-blue-400 border-b-2 border-blue-600 dark:border-blue-400'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              全域搜尋
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('trash')}
              className={`py-2.5 text-center transition-colors cursor-pointer ${
                leftTab === 'trash'
                  ? 'text-blue-600 dark:text-blue-400 border-b-2 border-blue-600 dark:border-blue-400'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              回收桶 ({trashItems.length})
            </button>
          </div>

          {/* Left Tab 1: File Tree */}
          {leftTab === 'tree' && (
            <>
              {/* Toolbar */}
              <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-1">
                <div className="flex items-center gap-1 overflow-x-auto text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={() => setCurrentDir('')}
                    className="hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                  >
                    root
                  </button>
                  {breadcrumbs.map((seg, i) => {
                    const target = breadcrumbs.slice(0, i + 1).join('/');
                    return (
                      <React.Fragment key={target}>
                        <ChevronRight className="w-3 h-3 shrink-0 text-slate-400" />
                        <button
                          type="button"
                          onClick={() => setCurrentDir(target)}
                          className="hover:text-blue-600 dark:hover:text-blue-400 truncate cursor-pointer"
                        >
                          {seg}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {filesMode === 'rw' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setActionModal({ kind: 'touch', value: '' })}
                        title="新建檔案"
                        aria-label="新建檔案"
                        className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        <FilePlus2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActionModal({ kind: 'mkdir', value: '' })}
                        title="新建目錄"
                        aria-label="新建目錄"
                        className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => uploadInputRef.current?.click()}
                        title="上傳檔案至此目錄"
                        aria-label="上傳檔案"
                        className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                      </button>
                      <input
                        ref={uploadInputRef}
                        type="file"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          handleUploadFiles(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => loadDirectory(currentDir)}
                    title="重新整理"
                    aria-label="重新整理目錄"
                    className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingDir ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Filter Toggles */}
              <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showHidden}
                      onChange={(e) => setShowHidden(e.target.checked)}
                    />
                    隱藏檔
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showIgnored}
                      onChange={(e) => setShowIgnored(e.target.checked)}
                    />
                    Ignored
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => prefillCommand('ls -la', currentDir || '.')}
                  className="hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                >
                  於指令台開啟
                </button>
              </div>

              {/* Entries List */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100/70 dark:divide-slate-800/60">
                {currentDir && (
                  <button
                    type="button"
                    onClick={() => {
                      const parts = currentDir.split('/');
                      parts.pop();
                      setCurrentDir(parts.join('/'));
                    }}
                    className="w-full px-3 py-2 text-left text-xs font-mono text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/40 flex items-center gap-2 cursor-pointer"
                  >
                    <Folder className="w-3.5 h-3.5 text-slate-400" />
                    ..
                  </button>
                )}
                {entries.map((entry) => {
                  const isActive = activePath === entry.path;
                  return (
                    <div
                      key={entry.path}
                      className={`group flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors ${
                        isActive
                          ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          entry.type === 'directory' ? setCurrentDir(entry.path) : openFile(entry.path)
                        }
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        {entry.type === 'directory' ? (
                          <Folder className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                        ) : (
                          <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="font-mono truncate">{entry.name}</span>
                        {entry.gitStatus && (
                          <span
                            className={`font-mono text-[10px] font-bold shrink-0 ${
                              entry.gitStatus === 'M'
                                ? 'text-amber-500'
                                : entry.gitStatus === '?'
                                  ? 'text-emerald-500'
                                  : 'text-sky-500'
                            }`}
                          >
                            {entry.gitStatus}
                          </span>
                        )}
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-[10px] font-mono tabular-nums text-slate-400 group-hover:hidden">
                          {entry.type === 'directory' ? '' : formatBytes(entry.size)}
                        </span>
                        {filesMode === 'rw' && !entry.isProtected && (
                          <div className="hidden group-hover:flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                setActionModal({ kind: 'rename', fromPath: entry.path, value: entry.path })
                              }
                              aria-label={`重新命名 ${entry.name}`}
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSoftDelete(entry.path)}
                              aria-label={`刪除 ${entry.name}`}
                              className="p-1 rounded text-red-500 hover:bg-red-500/15 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* Left Tab 2: Global Search */}
          {leftTab === 'search' && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <form onSubmit={handleRunSearch} className="p-3 space-y-2 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSearchMode('name')}
                    className={`flex-1 py-1 rounded-md font-medium cursor-pointer ${
                      searchMode === 'name'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                        : 'text-slate-500'
                    }`}
                  >
                    檔名快搜
                  </button>
                  <button
                    type="button"
                    onClick={() => setSearchMode('grep')}
                    className={`flex-1 py-1 rounded-md font-medium cursor-pointer ${
                      searchMode === 'grep'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                        : 'text-slate-500'
                    }`}
                  >
                    全文 Grep
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={searchMode === 'name' ? '輸入檔名關鍵字...' : '輸入程式碼或文字...'}
                    aria-label="工作區搜尋關鍵字"
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={searching}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                {searchMatches.map((m, idx) => (
                  <button
                    key={`${m.path}-${m.line ?? 0}-${idx}`}
                    type="button"
                    onClick={() => openFile(m.path)}
                    className="w-full text-left px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <div className="font-mono text-xs text-blue-600 dark:text-blue-400 truncate">
                      {m.path}
                      {m.line ? `:${m.line}` : ''}
                    </div>
                    {m.preview && (
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {m.preview}
                      </div>
                    )}
                  </button>
                ))}
                {!searching && searchMatches.length === 0 && (
                  <div className="p-6 text-center text-xs text-slate-400">
                    輸入關鍵字並按 Enter 搜尋工作區檔案
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Left Tab 3: Recycle Bin */}
          {leftTab === 'trash' && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="text-slate-500">軟刪除暫存區</span>
                {trashItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handlePurgeTrash()}
                    className="text-red-500 hover:underline font-medium cursor-pointer"
                  >
                    清空回收桶
                  </button>
                )}
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                {trashItems.map((item) => (
                  <div key={item.id} className="px-3 py-2.5 space-y-1.5">
                    <div className="font-mono text-xs text-slate-900 dark:text-slate-100 truncate" title={item.originalPath}>
                      {item.originalPath}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-mono tabular-nums">{formatBytes(item.size)}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleRestoreTrash(item.id)}
                          className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          還原
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePurgeTrash(item.id)}
                          className="text-red-500 hover:underline cursor-pointer"
                        >
                          永久刪除
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                {trashItems.length === 0 && (
                  <div className="p-8 text-center text-xs text-slate-400">回收桶目前為空</div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Editor & Preview Pane */}
        <div className="lg:col-span-8 xl:col-span-9 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] flex flex-col overflow-hidden min-h-[560px]">
          {/* Open File Tabs */}
          {openTabs.length > 0 && (
            <div className="flex items-center overflow-x-auto border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
              {openTabs.map((t) => {
                const isAct = t.path === activePath;
                return (
                  <div
                    key={t.path}
                    className={`flex items-center gap-2 px-3 py-2 text-xs font-mono border-r border-slate-200 dark:border-slate-800 shrink-0 ${
                      isAct
                        ? 'bg-white dark:bg-[#0F1623] text-slate-900 dark:text-slate-100 font-medium'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActivePath(t.path);
                        setEditorMode(t.file.name.endsWith('.md') ? 'preview' : 'edit');
                      }}
                      className="cursor-pointer"
                    >
                      {t.file.name}
                      {t.dirty ? ' *' : ''}
                    </button>
                    <button
                      type="button"
                      aria-label={`關閉分頁 ${t.file.name}`}
                      onClick={() => {
                        const rest = openTabs.filter((x) => x.path !== t.path);
                        setOpenTabs(rest);
                        if (activePath === t.path) {
                          setActivePath(rest[rest.length - 1]?.path ?? null);
                        }
                      }}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {!activeTab ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-3">
              <FileCode2 className="w-9 h-9 text-slate-300 dark:text-slate-700" />
              <div className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                從左側檔案樹點選任意檔案開始瀏覽或編輯
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
                支援線上編輯與 Ctrl+S 存檔（ETag 並發保護）、Markdown 即時渲染、JSON 語法檢核、Git Diff、大檔分段瀏覽與二進位 Hex 預覽。
              </p>
              <button
                type="button"
                onClick={() => openFile('package.json')}
                className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
              >
                開啟 package.json 檢視
              </button>
            </div>
          ) : (
            <>
              {/* Active File Action Toolbar */}
              <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-slate-800 dark:text-slate-200 truncate">{activeTab.path}</span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-400 shrink-0">
                    · {formatBytes(activeTab.file.size)} · {activeTab.file.totalLines} lines · {activeTab.file.lineEnding}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {!activeTab.file.isBinary && (
                    <div className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setEditorMode('edit')}
                        className={`px-2 py-1 rounded cursor-pointer ${
                          editorMode === 'edit' ? 'bg-white dark:bg-slate-900 font-medium' : 'text-slate-500'
                        }`}
                      >
                        編輯
                      </button>
                      {activeTab.file.name.toLowerCase().endsWith('.md') && (
                        <button
                          type="button"
                          onClick={() => setEditorMode('preview')}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded cursor-pointer ${
                            editorMode === 'preview' ? 'bg-white dark:bg-slate-900 font-medium' : 'text-slate-500'
                          }`}
                        >
                          <Eye className="w-3 h-3" />
                          預覽
                        </button>
                      )}
                      {hasGit && (
                        <button
                          type="button"
                          onClick={handleOpenGitDiff}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded cursor-pointer ${
                            editorMode === 'diff' ? 'bg-white dark:bg-slate-900 font-medium' : 'text-slate-500'
                          }`}
                        >
                          <GitCompare className="w-3 h-3" />
                          Git Diff
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      sendToAiChat(
                        {
                          id: `file-${activeTab.path}`,
                          kind: 'file',
                          title: activeTab.file.name,
                          subtitle: activeTab.path,
                          path: activeTab.path,
                          content: activeTab.draftContent.slice(0, 14000),
                        },
                        `請協助檢閱 \`${activeTab.path}\` 的程式碼結構與潛在問題。`
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-blue-600 dark:text-blue-400 font-medium cursor-pointer"
                  >
                    <Bot className="w-3.5 h-3.5" />
                    附加至 AI
                  </button>

                  {/\.(log|out|txt|jsonl)$/i.test(activeTab.file.name) && (
                    <button
                      type="button"
                      onClick={() => tailLogFile(activeTab.path)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <ScrollText className="w-3.5 h-3.5" />
                      即時 Tail
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDownloadFile(activeTab.path, activeTab.file.name)}
                    aria-label="下載檔案"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>

                  {!activeTab.file.isBinary && !activeTab.file.isTruncated && filesMode === 'rw' && !activeTab.file.isProtected && (
                    <button
                      type="button"
                      onClick={() => handleSave(false)}
                      disabled={saving || !activeTab.dirty}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-45 text-white font-medium cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? '儲存中...' : '儲存'}
                    </button>
                  )}
                </div>
              </div>

              {/* Sensitive File / JSON Warning Strip */}
              {activeTab.file.isSensitive && (
                <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/30 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  偵測到敏感設定／金鑰檔案，修改與分享前請務必確認憑證安全。
                </div>
              )}
              {jsonValidationError && (
                <div className="px-4 py-2 bg-red-500/10 border-b border-red-500/30 flex items-center gap-2 text-xs font-mono text-red-700 dark:text-red-300">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  JSON 語法檢核失敗：{jsonValidationError}
                </div>
              )}

              {/* Editor Body */}
              <div className="flex-1 overflow-auto">
                {activeTab.file.isBinary ? (
                  <div className="p-4 space-y-4">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      二進位檔案 ({activeTab.file.mimeType}) · {formatBytes(activeTab.file.size)}
                      {activeTab.file.sha256 ? ` · SHA-256: ${activeTab.file.sha256.slice(0, 16)}...` : ''}
                    </div>
                    {activeTab.file.archiveEntries && activeTab.file.archiveEntries.length > 0 && (
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                        <div className="text-xs font-semibold">壓縮檔內部清單（前 {activeTab.file.archiveEntries.length} 項）</div>
                        {activeTab.file.archiveEntries.map((ae, i) => (
                          <div key={i} className="flex justify-between font-mono text-[11px] text-slate-600 dark:text-slate-400">
                            <span className="truncate">{ae.name}</span>
                            <span className="tabular-nums">{formatBytes(ae.size)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <pre className="rounded-lg bg-slate-950 p-4 font-mono text-[11px] leading-5 text-slate-200 overflow-x-auto">
                      {activeTab.file.hexPreview}
                    </pre>
                  </div>
                ) : editorMode === 'preview' ? (
                  <div className="p-6 max-w-3xl">
                    <SafeMarkdown content={activeTab.draftContent} onPrefillCommand={(c) => prefillCommand(c)} />
                  </div>
                ) : editorMode === 'diff' ? (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    <DiffViewer
                      lines={gitDiffData?.diff ?? []}
                      emptyMessage="與 Git HEAD 相比無任何變更（或此目錄非 Git 儲存庫）。"
                    />
                    {gitDiffData && gitDiffData.commits.length > 0 && (
                      <div className="p-4 space-y-2">
                        <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">最近提交紀錄</div>
                        <div className="space-y-1.5">
                          {gitDiffData.commits.map((c) => (
                            <div key={c.hash} className="flex items-center justify-between gap-2 text-xs">
                              <div className="truncate">
                                <span className="font-mono text-blue-600 dark:text-blue-400 mr-2">{c.hash}</span>
                                <span className="text-slate-700 dark:text-slate-300">{c.message}</span>
                              </div>
                              <span className="font-mono text-[11px] text-slate-400 shrink-0">
                                {c.author} · {c.date}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <textarea
                    value={activeTab.draftContent}
                    readOnly={filesMode === 'ro' || activeTab.file.isProtected || activeTab.file.isTruncated}
                    onChange={(e) => {
                      const val = e.target.value;
                      setOpenTabs((prev) =>
                        prev.map((t) =>
                          t.path === activeTab.path
                            ? { ...t, draftContent: val, dirty: val !== t.file.content }
                            : t
                        )
                      );
                    }}
                    spellCheck={false}
                    aria-label={`編輯器 ${activeTab.path}`}
                    className="w-full h-full min-h-[480px] p-4 font-mono text-xs leading-6 bg-white dark:bg-[#0B111E] text-slate-900 dark:text-slate-100 focus:outline-none resize-none"
                  />
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create / Rename Modal */}
      {actionModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleActionSubmit}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {actionModal.kind === 'touch'
                ? '新建工作區檔案'
                : actionModal.kind === 'mkdir'
                  ? '新建目錄'
                  : '重新命名 / 移動'}
            </h3>
            <input
              type="text"
              autoFocus
              required
              value={actionModal.value}
              onChange={(e) => setActionModal((prev) => (prev ? { ...prev, value: e.target.value } : null))}
              placeholder={actionModal.kind === 'mkdir' ? '例如：scripts/checks' : '例如：notes.md'}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
              >
                確認
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 409 ETag Conflict Diff Modal */}
      {conflictModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-xl border border-amber-500/40 bg-white dark:bg-[#0F1623] overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-600 dark:text-amber-400">
                <AlertTriangle className="w-4 h-4" />
                檔案衝突 (HTTP 409) — {conflictModal.path} 已被外部修改
              </div>
              <button type="button" onClick={() => setConflictModal(null)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto">
              <DiffViewer lines={conflictModal.diff} />
            </div>
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = conflictModal.path;
                  setConflictModal(null);
                  openFile(target);
                }}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                放棄修改並載入新版
              </button>
              <button
                type="button"
                onClick={() => handleSave(true)}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium cursor-pointer"
              >
                強制覆寫儲存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
