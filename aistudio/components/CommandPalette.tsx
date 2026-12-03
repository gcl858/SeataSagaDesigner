'use client';

import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  FileCode2,
  FolderTree,
  Lock,
  Moon,
  ScrollText,
  Search,
  Sun,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import { opsFetch, setInMemorySessionToken } from './api-client';
import { type OpsModuleId, useOps } from './OpsContext';

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveModule,
    openFileAt,
    theme,
    toggleTheme,
  } = useOps();

  const [query, setQuery] = useState('');
  const [fileHits, setFileHits] = useState<Array<{ path: string }>>([]);

  useEffect(() => {
    if (!commandPaletteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQuery('');
        setFileHits([]);
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  useEffect(() => {
    if (!commandPaletteOpen || query.trim().length < 2) {
      const resetTimer = setTimeout(() => setFileHits([]), 0);
      return () => clearTimeout(resetTimer);
    }
    const timer = setTimeout(async () => {
      try {
        const res = await opsFetch<{ matches: Array<{ path: string }> }>(
          `/aistudio/api/files/search?q=${encodeURIComponent(query.trim())}&mode=name`
        );
        setFileHits(res.matches.slice(0, 6));
      } catch {
        setFileHits([]);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [commandPaletteOpen, query]);

  if (!commandPaletteOpen) return null;

  const moduleActions: Array<{ id: OpsModuleId; label: string; icon: React.ReactNode }> = [
    { id: 'monitor', label: '切換至：系統監控與行程總覽', icon: <Activity className="w-4 h-4" /> },
    { id: 'commands', label: '切換至：指令中心與任務管理', icon: <Terminal className="w-4 h-4" /> },
    { id: 'files', label: '切換至：工作區檔案管理與編輯器', icon: <FolderTree className="w-4 h-4" /> },
    { id: 'ai', label: '切換至：AI Chat 工程助手', icon: <Bot className="w-4 h-4" /> },
    { id: 'logs', label: '切換至：通用即時日誌中心', icon: <ScrollText className="w-4 h-4" /> },
    { id: 'tools', label: '切換至：協同診斷與稽核工具', icon: <Wrench className="w-4 h-4" /> },
  ];

  const q = query.trim().toLowerCase();
  const filteredMods = moduleActions.filter((m) => !q || m.label.toLowerCase().includes(q));

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-start justify-center pt-[12vh] p-4"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="輸入模組名稱、工作區檔名或動作（Esc 關閉）..."
            aria-label="全域命令面板搜尋"
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(false)}
            aria-label="關閉命令面板"
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filteredMods.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveModule(item.id);
                setCommandPaletteOpen(false);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <span className="text-blue-600 dark:text-blue-400">{item.icon}</span>
              {item.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => {
              toggleTheme();
              setCommandPaletteOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <span className="text-amber-500">
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </span>
            切換外觀主題（目前：{theme === 'dark' ? 'Dark Engineering' : 'Light Daylight'}）
          </button>

          {fileHits.length > 0 && (
            <div className="pt-2 mt-1 border-t border-slate-200 dark:border-slate-800">
              <div className="px-3 pb-1 text-[11px] font-medium text-slate-400">工作區檔案快跳</div>
              {fileHits.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => {
                    openFileAt(f.path);
                    setCommandPaletteOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg font-mono text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{f.path}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function AuthModal() {
  const { authModalOpen, setAuthModalOpen, meta, refreshMeta, pushToast } = useOps();
  const [token, setToken] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!authModalOpen) return null;

  const isClaimMode = Boolean(meta?.canClaimLock && !meta?.authEnforced);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    setSubmitting(true);
    try {
      const res = await opsFetch<{ authenticated: boolean; role: string; sessionToken?: string }>(
        '/aistudio/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ token: token.trim(), claimLock: isClaimMode }),
        }
      );
      if (res.sessionToken) setInMemorySessionToken(res.sessionToken);
      setToken('');
      setAuthModalOpen(false);
      await refreshMeta();
      pushToast('success', isClaimMode ? '已鎖定工作台並啟用管理員認證' : `已驗證身分 (${res.role})`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '驗證失敗');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await opsFetch('/aistudio/api/auth/logout', { method: 'POST' });
    setInMemorySessionToken(null);
    await refreshMeta();
    pushToast('info', '已登出目前工作階段');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            {isClaimMode ? '啟用工作台管理員存取鎖' : '工作台權杖驗證 (RBAC)'}
          </div>
          {(!meta?.authEnforced || meta?.authenticated) && (
            <button
              type="button"
              onClick={() => setAuthModalOpen(false)}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          {isClaimMode
            ? '目前尚未設定 AISTUDIO_OPS_TOKEN 環境變數（本機開發模式）。您可以設定一組至少 6 字元的臨時管理員密碼來鎖定 /aistudio 端點。'
            : '請輸入 Admin、Operator 或 Viewer 存取權杖。通過後將簽發限定 Path=/aistudio 的 HttpOnly Session，絕不影響原系統 Cookie。'}
        </p>

        <input
          type="password"
          required
          autoFocus
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={isClaimMode ? '設定新管理員密碼（至少 6 字元）' : '輸入存取權杖...'}
          aria-label="工作台存取權杖"
          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs"
        />

        <div className="flex items-center justify-between pt-1">
          {meta?.authEnforced && meta?.authenticated ? (
            <button
              type="button"
              onClick={handleLogout}
              className="text-xs text-red-500 hover:underline cursor-pointer"
            >
              登出目前會話
            </button>
          ) : (
            <span className="text-[11px] font-mono text-slate-400">Path=/aistudio · HttpOnly</span>
          )}
          <div className="flex items-center gap-2">
            {(!meta?.authEnforced || meta?.authenticated) && (
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
              >
                關閉
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
            >
              {submitting ? '處理中...' : isClaimMode ? '鎖定並啟用' : '驗證登入'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
