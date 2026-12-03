'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  Command,
  Copy,
  FolderTree,
  Lock,
  Menu,
  Moon,
  ScrollText,
  ServerOff,
  Sun,
  Terminal,
  Unlock,
  Wrench,
  X,
} from 'lucide-react';
import { AiChatView } from './AiChatView';
import { AuthModal, CommandPalette } from './CommandPalette';
import { FilesView } from './FilesView';
import { LogsView } from './LogsView';
import { MonitorView } from './MonitorView';
import { type OpsModuleId, OpsProvider, useOps } from './OpsContext';
import { RunnerView } from './RunnerView';
import { ToolsView } from './ToolsView';

const NAV_ITEMS: Array<{
  id: OpsModuleId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'monitor', label: '系統監控', shortLabel: '監控', icon: Activity },
  { id: 'commands', label: '指令中心', shortLabel: '指令', icon: Terminal },
  { id: 'files', label: '檔案管理', shortLabel: '檔案', icon: FolderTree },
  { id: 'ai', label: 'AI Chat', shortLabel: 'AI', icon: Bot },
  { id: 'logs', label: '即時日誌', shortLabel: '日誌', icon: ScrollText },
  { id: 'tools', label: '工具與診斷', shortLabel: '工具', icon: Wrench },
];

function WorkbenchShell() {
  const {
    activeModule,
    setActiveModule,
    theme,
    toggleTheme,
    meta,
    apiUnavailable,
    snapshot,
    sseConnected,
    toasts,
    dismissToast,
    setCommandPaletteOpen,
    setAuthModalOpen,
    aiActiveRuns,
  } = useOps();

  const runningAiCount = Object.values(aiActiveRuns).filter((r) => r.status === 'running').length;

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const handleCopyDevCmd = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText('npm run dev');
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    }
  };

  if (apiUnavailable) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100">
        <div className="max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C121F] p-6 sm:p-8 shadow-sm space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
              <ServerOff className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight">
                Universal Ops Workbench 需要本地 Node.js 伺服器
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                目前處於靜態匯出或無 Ops API 後端環境
              </p>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            系統監控、指令任務引擎、檔案管理、即時日誌與 AI Chat 需要本地 Next.js Node.js 伺服器提供{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px]">
              /aistudio/api/*
            </code>{' '}
            端點。請在專案根目錄啟動開發或生產伺服器後造訪本頁：
          </p>

          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-xs">
            <span className="text-slate-800 dark:text-slate-200 select-all">npm run dev</span>
            <button
              type="button"
              onClick={handleCopyDevCmd}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-sans font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedCmd ? '已複製' : '複製指令'}
            </button>
          </div>

          <div className="flex items-center justify-between pt-2">
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              返回 Seata Saga Designer
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? '切換至淺色模式' : '切換至深色模式'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeNav = NAV_ITEMS.find((i) => i.id === activeModule) ?? NAV_ITEMS[0];

  const handleSelectModule = (id: OpsModuleId) => {
    setActiveModule(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0C121F] transition-all duration-200 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[244px]'
        }`}
      >
        {/* Brand Row */}
        <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/90">
          {!sidebarCollapsed && (
            <span className="font-bold text-sm tracking-tight text-slate-900 dark:text-slate-100 truncate">
              Universal Ops
            </span>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? '展開側邊欄' : '收合側邊欄'}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* Navigation Links */}
        <nav aria-label="主要功能模組" className="flex-1 p-2.5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectModule(item.id)}
                title={item.label}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="flex-1 text-left">{item.label}</span>}
                {item.id === 'ai' && runningAiCount > 0 && (
                  <span
                    className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"
                    title="AI 背景生成中"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Compact Live Resource Footer inside Sidebar */}
        <div className="p-2.5 border-t border-slate-200 dark:border-slate-800/90 space-y-2.5 text-[11px]">
          <Link
            href="/"
            title="返回 Seata Saga Designer"
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span className="truncate">返回 Saga Designer</span>}
          </Link>
          {!sidebarCollapsed && (
            <div className="px-1 space-y-2">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span>{meta?.basePath || '/aistudio'}</span>
                <span className="font-mono">{meta?.mode || 'in-process'}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                <div className="rounded-md bg-slate-100 dark:bg-slate-900 px-2 py-1.5">
                  <div className="text-[10px] text-slate-400">CPU</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {snapshot ? `${snapshot.cpuPct.toFixed(0)}%` : '--'}
                  </div>
                </div>
                <div className="rounded-md bg-slate-100 dark:bg-slate-900 px-2 py-1.5">
                  <div className="text-[10px] text-slate-400">MEM</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {snapshot ? `${snapshot.memory.usedPct.toFixed(0)}%` : '--'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 lg:hidden bg-slate-950/60 backdrop-blur-xs flex"
            onClick={() => setMobileMenuOpen(false)}
          >
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-64 bg-white dark:bg-[#0C121F] border-r border-slate-200 dark:border-slate-800 flex flex-col h-full"
            >
              <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
                <span className="font-bold text-sm">Universal Ops</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="關閉選單"
                  className="p-2 rounded-lg text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="flex-1 p-3 space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeModule === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectModule(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium cursor-pointer ${
                        active
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {item.label}
                    </button>
                  );
                })}
              </nav>
              <div className="p-3 border-t border-slate-200 dark:border-slate-800">
                <Link
                  href="/"
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                  返回 Saga Designer
                </Link>
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Single-Row Top Bar (Breadcrumb + Quick Search + Actions) */}
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/90 bg-white/90 dark:bg-[#0C121F]/90 backdrop-blur-md flex items-center justify-between gap-4">
          {/* Zone 1: Mobile Menu + Breadcrumb */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="開啟導覽選單"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {meta?.projectName || 'AI Studio Universal Ops'}
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">/</span>
              <span className="text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
                {activeNav.label}
              </span>
            </div>
          </div>

          {/* Zone 2: Command Palette Trigger */}
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            className="hidden md:flex items-center justify-between gap-4 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-xs text-slate-500 hover:border-slate-300 dark:hover:border-slate-700 transition-colors w-64 cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Command className="w-3.5 h-3.5 shrink-0" />
              快速跳轉模組或檔案...
            </span>
            <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              Ctrl K
            </kbd>
          </button>

          {/* Zone 3: Compact Utility Controls */}
          <div className="flex items-center gap-2 shrink-0">
            {runningAiCount > 0 && activeModule !== 'ai' && (
              <button
                type="button"
                onClick={() => setActiveModule('ai')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-300 text-[11px] font-medium hover:bg-blue-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="點擊切換回 AI Chat 檢視即時推理進度"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" aria-hidden="true" />
                AI 推理生成中 ({runningAiCount})
              </button>
            )}

            <span
              className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mr-1"
              title={sseConnected ? 'SSE 監控串流連線中' : '重新連線中'}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${sseConnected ? 'bg-emerald-500' : 'bg-amber-500'}`}
                aria-hidden="true"
              />
              {snapshot ? `CPU ${snapshot.cpuPct.toFixed(0)}%` : 'Sync'}
            </span>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? '切換至淺色模式' : '切換至深色模式'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {meta?.authEnforced ? <Lock className="w-3.5 h-3.5 text-emerald-500" /> : <Unlock className="w-3.5 h-3.5 text-slate-400" />}
              <span className="hidden sm:inline">{meta?.authEnforced ? meta.role || '已驗證' : '本機模式'}</span>
            </button>
          </div>
        </header>

        {/* Smooth Animated Module Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeModule}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeModule === 'monitor' && <MonitorView />}
              {activeModule === 'commands' && <RunnerView />}
              {activeModule === 'files' && <FilesView />}
              {activeModule === 'ai' && <AiChatView />}
              {activeModule === 'logs' && <LogsView />}
              {activeModule === 'tools' && <ToolsView />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Global Overlays */}
      <CommandPalette />
      <AuthModal />

      {/* Non-intrusive Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
        <AnimatePresence>
          {toasts.map((t) => {
            const toneStyle =
              t.tone === 'success'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-500/50 dark:bg-emerald-950 dark:text-emerald-50'
                : t.tone === 'error'
                  ? 'border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-500/60 dark:bg-rose-950 dark:text-rose-50'
                  : t.tone === 'warn'
                    ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-500/50 dark:bg-amber-950 dark:text-amber-50'
                    : 'border-slate-300 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';
            return (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.18 }}
                className={`pointer-events-auto rounded-lg border px-3.5 py-2.5 text-xs shadow-lg flex items-start justify-between gap-3 ${toneStyle}`}
              >
                <span className="break-words line-clamp-4 leading-relaxed">{t.message}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="關閉通知"
                  className="opacity-70 hover:opacity-100 shrink-0 mt-0.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}

export function UniversalOpsWorkbench() {
  return (
    <OpsProvider>
      <WorkbenchShell />
    </OpsProvider>
  );
}
