'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Copy,
  CornerDownLeft,
  Download,
  FileText,
  Languages,
  Link2,
  Maximize2,
  Menu,
  Moon,
  Search,
  Sun,
  X,
} from 'lucide-react';
import {
  buildDocsZipArchive,
  DocChapter,
  DocFigure,
  DocSearchResult,
  getDocsChapters,
  resolveDocsChapterSlug,
  searchDocsChapters,
  searchDocsEntries,
} from '@/lib/docs/docsCatalog';
import { Locale } from '@/lib/saga/i18n';
import {
  readStoredDarkMode,
  readStoredLocale,
  writeStoredDarkMode,
  writeStoredLocale,
} from '@/lib/saga/uiPrefs';
import { withBasePath } from '@/lib/basePath';
import ArchitectureDiagram from './ArchitectureDiagrams';

const QUICK_SEARCH_TOPICS_ZH = [
  '專案模擬',
  'Spring Boot',
  '基底分離',
  'Mock Server',
  '關聯聚焦',
  'SubStateMachine',
];

const QUICK_SEARCH_TOPICS_EN = [
  'Project Simulator',
  'Spring Boot',
  'Platform Base',
  'Mock Server',
  'Spotlight',
  'SubStateMachine',
];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return text;
  const pattern = new RegExp(`(${tokens.map(escapeRegex).join('|')})`, 'gi');
  const parts = text.split(pattern);
  const lowerTokens = new Set(tokens.map((t) => t.toLowerCase()));
  return parts.map((part, idx) =>
    lowerTokens.has(part.toLowerCase()) ? (
      <mark
        key={idx}
        className="bg-blue-100 dark:bg-blue-900/70 text-blue-900 dark:text-blue-100 rounded-xs px-0.5"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export default function DocsPortal() {
  const [locale, setLocale] = useState<Locale>('zh-TW');
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [activeSlug, setActiveSlug] = useState<string>('01-getting-started');
  const [activeSectionId, setActiveSectionId] = useState<string>('');
  const [highlightedSectionId, setHighlightedSectionId] = useState<string | null>(
    null
  );
  const [sidebarFilter, setSidebarFilter] = useState<string>('');
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [lightboxFigure, setLightboxFigure] = useState<DocFigure | null>(null);
  const [toastNotice, setToastNotice] = useState<string | null>(null);
  const [readProgress, setReadProgress] = useState<number>(0);

  // Cmd/Ctrl + K Full-Text Search Palette state
  const [commandOpen, setCommandOpen] = useState<boolean>(false);
  const [commandQuery, setCommandQuery] = useState<string>('');
  const [commandSelectedIdx, setCommandSelectedIdx] = useState<number>(0);
  const commandInputRef = useRef<HTMLInputElement>(null);
  const pendingScrollSectionRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const isZh = locale === 'zh-TW';

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastNotice(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToastNotice((curr) => (curr === msg ? null : curr));
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  const flashSectionFocus = useCallback((sectionId: string) => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    setHighlightedSectionId(sectionId);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedSectionId((curr) => (curr === sectionId ? null : curr));
      highlightTimerRef.current = null;
    }, 1800);
  }, []);

  const syncUrl = useCallback((slug: string, sectionId?: string) => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('chapter', slug);
      url.hash = sectionId ? `#${sectionId}` : '';
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore history API restrictions
    }
  }, []);

  // Hydrate shared locale/theme preferences & initial ?chapter=...#section deep link
  useEffect(() => {
    let cancelled = false;
    const rafId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      const storedLocale = readStoredLocale();
      const effectiveLocale: Locale = storedLocale ?? 'zh-TW';
      if (storedLocale) {
        setLocale(storedLocale);
      }
      const storedDark = readStoredDarkMode();
      if (storedDark !== null) {
        setDarkMode(storedDark);
      }

      const params = new URLSearchParams(window.location.search);
      const rawChapter = params.get('chapter');
      const rawHash = window.location.hash.replace(/^#/, '').trim();
      const resolvedSlug = resolveDocsChapterSlug(rawChapter, effectiveLocale);
      if (rawChapter || resolvedSlug !== '01-getting-started') {
        setActiveSlug(resolvedSlug);
      }
      if (rawHash) {
        pendingScrollSectionRef.current = rawHash;
      }
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Sync dark class onto <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const allChapters = useMemo(() => getDocsChapters(locale), [locale]);
  const filteredChapters = useMemo(
    () => searchDocsChapters(sidebarFilter, locale),
    [sidebarFilter, locale]
  );

  const activeChapter: DocChapter = useMemo(() => {
    return (
      allChapters.find((c) => c.slug === activeSlug) ?? allChapters[0]
    );
  }, [allChapters, activeSlug]);

  const commandResults: DocSearchResult[] = useMemo(
    () => searchDocsEntries(commandQuery, locale, 24),
    [commandQuery, locale]
  );

  // Scroll to pending section after chapter switch or initial deep-link load
  useEffect(() => {
    const targetId = pendingScrollSectionRef.current;
    if (!targetId) return;
    pendingScrollSectionRef.current = null;
    const rafId = window.requestAnimationFrame(() => {
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setActiveSectionId(targetId);
        flashSectionFocus(targetId);
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeChapter.slug, flashSectionFocus]);

  // Right-hand TOC IntersectionObserver scroll-spy
  useEffect(() => {
    const sectionIds = activeChapter.sections.map((s) => s.id);
    if (sectionIds.length === 0) return;

    const rafInit = window.requestAnimationFrame(() => {
      setActiveSectionId((curr) =>
        curr && sectionIds.includes(curr) ? curr : sectionIds[0]
      );
    });

    if (typeof IntersectionObserver === 'undefined') {
      return () => window.cancelAnimationFrame(rafInit);
    }

    const visibleMap = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visibleMap.set(entry.target.id, entry.boundingClientRect.top);
          } else {
            visibleMap.delete(entry.target.id);
          }
        }
        if (visibleMap.size > 0) {
          let bestId = sectionIds[0];
          let bestTop = Infinity;
          for (const [id, top] of visibleMap.entries()) {
            const dist = Math.abs(top - 96);
            if (dist < bestTop) {
              bestTop = dist;
              bestId = id;
            }
          }
          setActiveSectionId(bestId);
        }
      },
      {
        rootMargin: '-72px 0px -55% 0px',
        threshold: [0, 0.25, 0.5],
      }
    );

    for (const id of sectionIds) {
      const node = document.getElementById(id);
      if (node) observer.observe(node);
    }

    return () => {
      window.cancelAnimationFrame(rafInit);
      observer.disconnect();
    };
  }, [activeChapter]);

  // Reading progress bar listener
  useEffect(() => {
    let ticking = false;
    const updateProgress = () => {
      ticking = false;
      const doc = document.documentElement;
      const scrollTop = window.scrollY || doc.scrollTop || 0;
      const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
      const next = Math.min(1, Math.max(0, scrollTop / maxScroll));
      setReadProgress(next);
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateProgress);
      }
    };
    updateProgress();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [activeChapter.slug]);

  // Global Cmd/Ctrl + K & Escape shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => {
          const next = !prev;
          if (next) {
            setCommandSelectedIdx(0);
          }
          return next;
        });
        return;
      }
      if (e.key === 'Escape') {
        if (commandOpen) {
          setCommandOpen(false);
        } else if (lightboxFigure) {
          setLightboxFigure(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandOpen, lightboxFigure]);

  // Focus search input when Command Palette opens
  useEffect(() => {
    if (!commandOpen) return;
    const rafId = window.requestAnimationFrame(() => {
      commandInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [commandOpen]);

  const activeIdx = allChapters.findIndex((c) => c.slug === activeChapter.slug);
  const prevChapter = activeIdx > 0 ? allChapters[activeIdx - 1] : null;
  const nextChapter =
    activeIdx >= 0 && activeIdx < allChapters.length - 1
      ? allChapters[activeIdx + 1]
      : null;

  const handleSelectChapter = useCallback(
    (slug: string, sectionId?: string) => {
      const resolved = resolveDocsChapterSlug(slug, locale);
      const isSameChapter = resolved === activeChapter.slug;
      setMobileNavOpen(false);
      setCommandOpen(false);

      if (sectionId) {
        syncUrl(resolved, sectionId);
        if (isSameChapter) {
          const el = document.getElementById(sectionId);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            setActiveSectionId(sectionId);
            flashSectionFocus(sectionId);
          }
        } else {
          pendingScrollSectionRef.current = sectionId;
          setActiveSlug(resolved);
        }
        return;
      }

      setActiveSlug(resolved);
      syncUrl(resolved);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [locale, activeChapter.slug, syncUrl, flashSectionFocus]
  );

  const handleToggleLocale = () => {
    setLocale((prev) => {
      const next: Locale = prev === 'zh-TW' ? 'en' : 'zh-TW';
      writeStoredLocale(next);
      return next;
    });
  };

  const handleToggleTheme = () => {
    setDarkMode((prev) => {
      const next = !prev;
      writeStoredDarkMode(next);
      return next;
    });
  };

  const handleCopyCode = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleCopySectionLink = async (sectionId: string) => {
    syncUrl(activeChapter.slug, sectionId);
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?chapter=${encodeURIComponent(
      activeChapter.slug
    )}#${encodeURIComponent(sectionId)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      const key = `link:${sectionId}`;
      setCopiedKey(key);
      showToast(isZh ? '已複製段落分享連結' : 'Copied section link');
      setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1800);
    } catch {
      showToast(isZh ? '已更新網址列段落錨點' : 'Updated section anchor in URL');
    }
  };

  const handleDownloadDocsZip = () => {
    const zipBytes = buildDocsZipArchive(locale);
    const copy = new Uint8Array(zipBytes.byteLength);
    copy.set(zipBytes);
    const blob = new Blob([copy.buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `seata-saga-designer-docs-${locale}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast(
      isZh
        ? `已下載完整 ${allChapters.length} 章 Markdown 說明文件包 (.zip)`
        : `Downloaded complete ${allChapters.length}-chapter Markdown documentation bundle (.zip)`
    );
  };

  const handleCommandKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (commandResults.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCommandSelectedIdx((prev) => (prev + 1) % commandResults.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCommandSelectedIdx(
        (prev) => (prev - 1 + commandResults.length) % commandResults.length
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen =
        commandResults[
          Math.min(commandSelectedIdx, commandResults.length - 1)
        ];
      if (chosen) {
        handleSelectChapter(chosen.chapterSlug, chosen.sectionId);
      }
    }
  };

  const formatMatchKind = (field: DocSearchResult['matchField']): string => {
    if (isZh) {
      switch (field) {
        case 'chapter':
          return '章節';
        case 'section':
          return '段落標題';
        case 'table':
          return '規格表 / FAQ';
        case 'keyword':
          return '主題關鍵字';
        default:
          return '內文命中';
      }
    }
    switch (field) {
      case 'chapter':
        return 'Chapter';
      case 'section':
        return 'Section';
      case 'table':
        return 'Table / FAQ';
      case 'keyword':
        return 'Keyword';
      default:
        return 'Content';
    }
  };

  const buildDesignerHref = (action: {
    templateId?: string;
    view?: 'canvas' | 'split' | 'json' | 'simulate' | 'project-simulate';
  }): string => {
    const params = new URLSearchParams();
    if (action.templateId) params.set('template', action.templateId);
    if (action.view) params.set('view', action.view);
    const qs = params.toString();
    return qs ? `/?${qs}` : '/';
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Sidebar utility controls: Command Search + Quick Filter + Locale + Theme */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
            <BookOpen className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
            <span>
              {isZh
                ? `完整工程手冊 (${allChapters.length} 章)`
                : `Documentation (${allChapters.length})`}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="docs-toggle-locale"
              onClick={handleToggleLocale}
              aria-label={isZh ? 'Switch to English' : '切換至繁體中文'}
              className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Languages className="w-3.5 h-3.5" />
              <span>{isZh ? 'EN' : '繁中'}</span>
            </button>
            <button
              type="button"
              data-testid="docs-toggle-theme"
              onClick={handleToggleTheme}
              aria-label={darkMode ? 'Light mode' : 'Dark mode'}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            >
              {darkMode ? (
                <Sun className="w-3.5 h-3.5" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Full-Text Cmd+K Search Trigger */}
        <button
          type="button"
          data-testid="docs-open-command-search"
          onClick={() => {
            setCommandSelectedIdx(0);
            setCommandOpen(true);
          }}
          className="w-full h-9 px-2.5 flex items-center justify-between gap-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-500/70 dark:hover:border-blue-500/70 rounded-lg text-slate-500 dark:text-slate-400 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <span className="inline-flex items-center gap-2 min-w-0 truncate">
            <Search className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            <span className="truncate">
              {isZh ? '全文段落檢索...' : 'Search all sections...'}
            </span>
          </span>
          <kbd className="font-mono text-[10px] font-medium text-slate-400 dark:text-slate-500 shrink-0">
            Ctrl K
          </kbd>
        </button>

        {/* Quick Chapter Filter */}
        <div className="relative">
          <input
            type="search"
            data-testid="docs-sidebar-filter"
            value={sidebarFilter}
            onChange={(e) => setSidebarFilter(e.target.value)}
            placeholder={
              isZh ? '篩選章節目錄...' : 'Filter chapters...'
            }
            aria-label={isZh ? '篩選章節目錄' : 'Filter chapters'}
            className="w-full h-8 px-2.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      {/* Chapter list */}
      <nav
        aria-label={isZh ? '文件章節目錄' : 'Documentation chapters'}
        className="flex-1 overflow-y-auto p-3 space-y-1"
      >
        {filteredChapters.length === 0 ? (
          <div className="px-3 py-6 text-center space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isZh
                ? `找不到符合「${sidebarFilter}」的章節。`
                : `No chapters match "${sidebarFilter}".`}
            </p>
            <button
              type="button"
              onClick={() => setSidebarFilter('')}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {isZh ? '清除篩選條件' : 'Clear filter'}
            </button>
          </div>
        ) : (
          filteredChapters.map((ch) => {
            const isActive = ch.slug === activeChapter.slug;
            return (
              <button
                key={ch.slug}
                type="button"
                data-testid={`docs-chapter-${ch.slug}`}
                onClick={() => handleSelectChapter(ch.slug)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors cursor-pointer flex items-start gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-400 dark:text-slate-500 mt-0.5 shrink-0">
                  {ch.index}
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-semibold leading-snug">
                    {ch.title}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {ch.category}
                  </span>
                </span>
              </button>
            );
          })
        )}
      </nav>

      {/* Bottom quick back link */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800">
        <Link
          href="/"
          className="flex items-center justify-center gap-1.5 w-full h-9 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{isZh ? '返回視覺化設計器' : 'Back to Designer'}</span>
        </Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: 1 row, 3 zones, gap-8, whitespace-nowrap */}
      <header className="sticky top-0 z-30 h-14 px-6 flex items-center justify-between gap-8 bg-white/95 dark:bg-slate-950/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800">
        {/* Zone 1: Brand Wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label={isZh ? '開啟文件目錄' : 'Open chapter menu'}
            className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>
          <Link
            href="/"
            className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 hover:opacity-85 transition-opacity"
          >
            Seata Saga Designer
          </Link>
        </div>

        {/* Zone 2: Concise single-line navigation links */}
        <nav
          aria-label="Documentation primary navigation"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300"
        >
          <Link
            href="/"
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            {isZh ? '畫布設計器' : 'Designer'}
          </Link>
          <button
            type="button"
            onClick={() => handleSelectChapter('01-getting-started')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeChapter.slug === '01-getting-started'
                ? 'text-blue-700 dark:text-blue-400 font-semibold'
                : 'hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isZh ? '快速入門' : 'Quick Start'}
          </button>
          <button
            type="button"
            onClick={() => handleSelectChapter('11-project-simulator')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeChapter.slug === '11-project-simulator'
                ? 'text-blue-700 dark:text-blue-400 font-semibold'
                : 'hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isZh ? '專案模擬' : 'Project Sim'}
          </button>
          <button
            type="button"
            onClick={() => handleSelectChapter('12-project-codegen-export')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeChapter.slug === '12-project-codegen-export'
                ? 'text-blue-700 dark:text-blue-400 font-semibold'
                : 'hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isZh ? 'Spring Boot 匯出' : 'Spring Boot Export'}
          </button>
          <button
            type="button"
            onClick={() => handleSelectChapter('08-vscode-extension')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeChapter.slug === '08-vscode-extension'
                ? 'text-blue-700 dark:text-blue-400 font-semibold'
                : 'hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isZh ? 'VS Code 擴充' : 'VS Code Ext'}
          </button>
        </nav>

        {/* Zone 3: 1 primary CTA */}
        <button
          type="button"
          data-testid="btn-download-docs-zip"
          onClick={handleDownloadDocsZip}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{isZh ? '下載完整文件 (.zip)' : 'Download Docs (.zip)'}</span>
        </button>

        {/* Compositor-only 2px Reading Progress Indicator */}
        <div
          aria-hidden="true"
          className="absolute bottom-0 left-0 right-0 h-[2px] bg-transparent overflow-hidden pointer-events-none"
        >
          <div
            className="h-full w-full bg-blue-600 dark:bg-blue-400 origin-left transition-transform duration-100 ease-out"
            style={{ transform: `scaleX(${readProgress})` }}
          />
        </div>
      </header>

      {/* Main 3-Column Documentation Layout */}
      <div className="flex-1 flex max-w-[1440px] w-full mx-auto">
        {/* Left Sidebar (Desktop) */}
        <aside className="hidden lg:block w-72 shrink-0 border-r border-slate-200 dark:border-slate-800 sticky top-14 h-[calc(100vh-3.5rem)]">
          {sidebarContent}
        </aside>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
              onClick={() => setMobileNavOpen(false)}
            />
            <div className="relative z-10 w-80 max-w-[85vw] bg-white dark:bg-slate-950 h-full shadow-xl flex flex-col">
              <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
                <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  {isZh ? '文件章節目錄' : 'Chapters'}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label={isZh ? '關閉目錄' : 'Close menu'}
                  className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0">{sidebarContent}</div>
            </div>
          </div>
        )}

        {/* Center Article Column */}
        <main className="flex-1 min-w-0 px-6 sm:px-10 lg:px-12 py-10">
          <article className="max-w-4xl mx-auto">
            {/* Chapter Header — Clean unboxed metadata (Zero-Pill Discipline) */}
            <header className="pb-8 border-b border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 mb-3">
                <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400 font-semibold">
                  {isZh
                    ? `第 ${activeChapter.index} 章`
                    : `Chapter ${activeChapter.index}`}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeChapter.category}</span>
                <span aria-hidden="true">·</span>
                <span>{activeChapter.readTime}</span>
              </div>

              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
                {activeChapter.title}
              </h1>

              <p className="mt-4 text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
                {activeChapter.summary}
              </p>
            </header>

            {/* Chapter Sections */}
            <div className="mt-10 space-y-12">
              {activeChapter.sections.map((section, secIdx) => {
                const isFlashed = highlightedSectionId === section.id;
                const linkCopied = copiedKey === `link:${section.id}`;
                return (
                  <section
                    key={section.id}
                    id={section.id}
                    className={`scroll-mt-20 space-y-5 rounded-xl transition-colors duration-300 ${
                      isFlashed
                        ? 'bg-blue-50/70 dark:bg-blue-950/30 -mx-4 px-4 py-3'
                        : ''
                    }`}
                  >
                    <div className="group flex items-center gap-2">
                      <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
                        {section.heading}
                      </h2>
                      <button
                        type="button"
                        data-testid={`btn-copy-link-${section.id}`}
                        onClick={() => handleCopySectionLink(section.id)}
                        aria-label={
                          isZh
                            ? `複製段落連結：${section.heading}`
                            : `Copy link to section: ${section.heading}`
                        }
                        title={isZh ? '複製此段落連結' : 'Copy section link'}
                        className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        {linkCopied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    {section.paragraphs.map((para, pIdx) => (
                      <p
                        key={pIdx}
                        className="text-[15px] text-slate-700 dark:text-slate-300 leading-7 max-w-[74ch]"
                      >
                        {para}
                      </p>
                    ))}

                    {/* Numbered Steps */}
                    {section.steps && section.steps.length > 0 && (
                      <ol className="space-y-3 pt-1">
                        {section.steps.map((step, sIdx) => (
                          <li
                            key={sIdx}
                            className="flex items-start gap-3 text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed"
                          >
                            <span className="font-mono tabular-nums text-xs font-semibold text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 w-6 h-6 rounded-md inline-flex items-center justify-center shrink-0 mt-0.5">
                              {sIdx + 1}
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    )}

                    {/* Real High-Resolution Figures with Click-to-Zoom Lightbox */}
                    {section.figures &&
                      section.figures.map((fig, fIdx) => (
                        <figure key={fIdx} className="pt-2 space-y-3">
                          <button
                            type="button"
                            onClick={() => setLightboxFigure(fig)}
                            aria-label={
                              isZh
                                ? `放大檢視圖片：${fig.alt}`
                                : `Zoom image: ${fig.alt}`
                            }
                            className="group relative block w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                          >
                            <div className="relative aspect-[16/10] w-full">
                              <Image
                                src={withBasePath(fig.src)}
                                alt={fig.alt}
                                fill
                                priority={secIdx === 0 && fIdx === 0}
                                sizes="(max-width: 1024px) 100vw, 900px"
                                referrerPolicy="no-referrer"
                                className="object-cover object-top transition-transform duration-300 group-hover:scale-[1.01]"
                              />
                            </div>
                            <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-900/80 text-white text-xs font-medium opacity-0 group-hover:opacity-100 transition-opacity">
                              <Maximize2 className="w-3.5 h-3.5" />
                              <span>{isZh ? '點擊放大' : 'Zoom'}</span>
                            </span>
                          </button>

                          <figcaption className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            {fig.caption}
                          </figcaption>

                          {fig.annotations && fig.annotations.length > 0 && (
                            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                              {fig.annotations.map((ann, aIdx) => (
                                <div key={aIdx} className="space-y-1">
                                  <dt className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                    {aIdx + 1}. {ann.label}
                                  </dt>
                                  <dd className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                    {ann.detail}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          )}
                        </figure>
                      ))}

                    {/* Custom Vector Architecture Diagram */}
                    {section.diagram && (
                      <figure className="pt-2 space-y-2.5">
                        <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 overflow-x-auto">
                          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-3">
                            {section.diagram.title}
                          </div>
                          <ArchitectureDiagram
                            id={section.diagram.id}
                            locale={locale}
                          />
                        </div>
                        <figcaption className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          {section.diagram.caption}
                        </figcaption>
                      </figure>
                    )}

                    {/* Reference Table */}
                    {section.table && (
                      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
                          <thead>
                            <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                              {section.table.headers.map((header, hIdx) => (
                                <th
                                  key={hIdx}
                                  className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap"
                                >
                                  {header}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {section.table.rows.map((row, rIdx) => (
                              <tr
                                key={rIdx}
                                className="bg-white dark:bg-slate-950 hover:bg-slate-50/70 dark:hover:bg-slate-900/50 transition-colors"
                              >
                                {row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className={`px-4 py-3 leading-relaxed align-top ${
                                      cIdx === 0
                                        ? 'font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap'
                                        : 'text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Copyable Code Block */}
                    {section.codeBlock && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-950 text-slate-100">
                        <div className="px-4 py-2.5 flex items-center justify-between gap-4 bg-slate-900 border-b border-slate-800">
                          <span className="text-xs font-mono text-slate-300 truncate">
                            {section.codeBlock.title ||
                              section.codeBlock.language}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyCode(
                                `${activeChapter.slug}:${section.id}`,
                                section.codeBlock!.code
                              )
                            }
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
                          >
                            {copiedKey ===
                            `${activeChapter.slug}:${section.id}` ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span className="text-emerald-400">
                                  {isZh ? '已複製' : 'Copied'}
                                </span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>{isZh ? '複製' : 'Copy'}</span>
                              </>
                            )}
                          </button>
                        </div>
                        <pre className="p-4 text-xs font-mono leading-6 overflow-x-auto text-slate-100">
                          <code>{section.codeBlock.code}</code>
                        </pre>
                      </div>
                    )}

                    {/* Clean All-Around Hairline Callout (Zero thick left borders) */}
                    {section.callout && (
                      <div
                        className={`p-4 rounded-xl border text-sm space-y-1 ${
                          section.callout.kind === 'warning'
                            ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70 text-amber-950 dark:text-amber-100'
                            : section.callout.kind === 'tip'
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70 text-emerald-950 dark:text-emerald-100'
                              : 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800/70 text-blue-950 dark:text-blue-100'
                        }`}
                      >
                        <p className="text-xs font-semibold">
                          {section.callout.title}
                        </p>
                        <p className="text-xs leading-relaxed opacity-90">
                          {section.callout.body}
                        </p>
                      </div>
                    )}

                    {/* Interactive "Try in Designer" Launch Link */}
                    {section.tryInDesigner && (
                      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {section.tryInDesigner.description}
                        </p>
                        <Link
                          href={buildDesignerHref(section.tryInDesigner)}
                          data-testid={`try-in-designer-${section.id}`}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-300 bg-white dark:bg-slate-950 border border-blue-200 dark:border-blue-800 hover:border-blue-500 dark:hover:border-blue-500 transition-colors whitespace-nowrap shrink-0"
                        >
                          <span>{section.tryInDesigner.label}</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    )}
                  </section>
                );
              })}
            </div>

            {/* Previous / Next Chapter Pagination */}
            <footer className="mt-14 pt-8 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {prevChapter ? (
                <button
                  type="button"
                  onClick={() => handleSelectChapter(prevChapter.slug)}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 text-left transition-colors cursor-pointer group"
                >
                  <span className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{isZh ? '上一章' : 'Previous'}</span>
                  </span>
                  <span className="block mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400">
                    {prevChapter.index}. {prevChapter.title}
                  </span>
                </button>
              ) : (
                <div />
              )}

              {nextChapter ? (
                <button
                  type="button"
                  onClick={() => handleSelectChapter(nextChapter.slug)}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 text-right transition-colors cursor-pointer group"
                >
                  <span className="flex items-center justify-end gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>{isZh ? '下一章' : 'Next'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                  <span className="block mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400">
                    {nextChapter.index}. {nextChapter.title}
                  </span>
                </button>
              ) : (
                <Link
                  href="/"
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 text-right transition-colors group"
                >
                  <span className="flex items-center justify-end gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>{isZh ? '開始實作' : 'Start Building'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                  <span className="block mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400">
                    {isZh ? '開啟 Seata Saga 設計器' : 'Open Seata Saga Designer'}
                  </span>
                </Link>
              )}
            </footer>
          </article>
        </main>

        {/* Right On-This-Page Outline with Scroll-Spy (XL+) */}
        <aside className="hidden xl:block w-64 shrink-0 px-5 py-10 sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto">
          <div className="space-y-3">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {isZh ? '本頁目錄' : 'On this page'}
            </h2>
            <ul className="space-y-2 border-l border-slate-200 dark:border-slate-800 pl-3.5">
              {activeChapter.sections.map((sec) => {
                const isActive = activeSectionId === sec.id;
                return (
                  <li key={sec.id}>
                    <a
                      href={`#${sec.id}`}
                      onClick={(e) => {
                        e.preventDefault();
                        handleSelectChapter(activeChapter.slug, sec.id);
                      }}
                      aria-current={isActive ? 'location' : undefined}
                      className={`block text-xs transition-colors leading-snug ${
                        isActive
                          ? 'text-blue-700 dark:text-blue-400 font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400'
                      }`}
                    >
                      {sec.heading}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>
      </div>

      {/* Cmd/Ctrl + K Full-Text Command Search Modal */}
      <AnimatePresence>
        {commandOpen && (
          <motion.div
            key="docs-command-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            role="dialog"
            aria-modal="true"
            aria-label={isZh ? '全文段落快速檢索' : 'Quick documentation search'}
            data-testid="docs-command-modal"
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-start justify-center pt-[10vh] px-4"
            onClick={() => setCommandOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
            >
              {/* Search Header Input */}
              <div className="px-4 py-3 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  ref={commandInputRef}
                  type="text"
                  data-testid="docs-command-input"
                  value={commandQuery}
                  onChange={(e) => {
                    setCommandQuery(e.target.value);
                    setCommandSelectedIdx(0);
                  }}
                  onKeyDown={handleCommandKeyDown}
                  placeholder={
                    isZh
                      ? '搜尋章節、段落、快捷鍵、Schema 或 FAQ（支援空白多詞）...'
                      : 'Search chapters, sections, shortcuts, schema, or FAQ...'
                  }
                  className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                />
                {commandQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setCommandQuery('');
                      setCommandSelectedIdx(0);
                      commandInputRef.current?.focus();
                    }}
                    aria-label={isZh ? '清除輸入' : 'Clear search'}
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCommandOpen(false)}
                  aria-label={isZh ? '關閉搜尋' : 'Close search'}
                  className="px-1.5 py-0.5 text-[11px] font-mono text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                >
                  Esc
                </button>
              </div>

              {/* Results Body */}
              <div className="flex-1 overflow-y-auto p-3">
                {commandQuery.trim().length === 0 ? (
                  <div className="p-3 space-y-4">
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {isZh ? '熱門檢索主題' : 'Popular topics'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {(isZh
                          ? QUICK_SEARCH_TOPICS_ZH
                          : QUICK_SEARCH_TOPICS_EN
                        ).map((topic) => (
                          <button
                            key={topic}
                            type="button"
                            onClick={() => {
                              setCommandQuery(topic);
                              setCommandSelectedIdx(0);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-blue-500 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                          >
                            {topic}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {isZh ? '快速跳轉章節' : 'Jump to chapter'}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                        {allChapters.map((ch) => (
                          <button
                            key={ch.slug}
                            type="button"
                            onClick={() => handleSelectChapter(ch.slug)}
                            className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                          >
                            <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                              {ch.index}
                            </span>
                            <span className="truncate font-medium">
                              {ch.title}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : commandResults.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      {isZh
                        ? `找不到符合「${commandQuery}」的文件段落`
                        : `No matching sections for "${commandQuery}"`}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isZh
                        ? '試試搜尋「關聯聚焦」、「PNG 2x」、「Catch」、「偏好預設集」或「VSIX」。'
                        : 'Try "Spotlight", "PNG 2x", "sourceAnchor", "Presets", or "VSIX".'}
                    </p>
                  </div>
                ) : (
                  <ul
                    role="listbox"
                    data-testid="docs-command-results"
                    className="space-y-1"
                  >
                    {commandResults.map((item, idx) => {
                      const isSelected = idx === commandSelectedIdx;
                      return (
                        <li key={`${item.chapterSlug}-${item.sectionId ?? 'ch'}`}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onMouseEnter={() => setCommandSelectedIdx(idx)}
                            onClick={() =>
                              handleSelectChapter(
                                item.chapterSlug,
                                item.sectionId
                              )
                            }
                            className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                              isSelected
                                ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-100'
                                : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                <FileText className="w-3 h-3 shrink-0" />
                                <span className="font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400">
                                  {item.chapterIndex}
                                </span>
                                <span className="truncate max-w-[220px]">
                                  {item.chapterTitle}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{formatMatchKind(item.matchField)}</span>
                              </div>
                              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {renderHighlightedText(
                                  item.sectionHeading ?? item.chapterTitle,
                                  commandQuery
                                )}
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                                {renderHighlightedText(
                                  item.snippet,
                                  commandQuery
                                )}
                              </p>
                            </div>
                            {isSelected && (
                              <CornerDownLeft className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 mt-1 shrink-0" />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Footer Shortcut Hint */}
              <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-3 font-mono">
                  <span>↑↓ {isZh ? '移動' : 'Navigate'}</span>
                  <span>Enter {isZh ? '跳轉' : 'Open'}</span>
                  <span>Esc {isZh ? '關閉' : 'Close'}</span>
                </div>
                <span className="font-mono tabular-nums">
                  {commandQuery.trim()
                    ? isZh
                      ? `共 ${commandResults.length} 筆命中`
                      : `${commandResults.length} results`
                    : isZh
                      ? `${allChapters.length} 章可檢索`
                      : `${allChapters.length} chapters indexed`}
                </span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Screenshot Zoom Lightbox Modal */}
      {lightboxFigure && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxFigure.alt}
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4 sm:p-8"
          onClick={() => setLightboxFigure(null)}
        >
          <div
            className="relative max-w-6xl w-full bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                {lightboxFigure.caption}
              </p>
              <button
                type="button"
                data-testid="btn-close-lightbox"
                onClick={() => setLightboxFigure(null)}
                aria-label={isZh ? '關閉圖片檢視' : 'Close image viewer'}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative aspect-[16/10] w-full bg-slate-100 dark:bg-slate-950">
              <Image
                src={withBasePath(lightboxFigure.src)}
                alt={lightboxFigure.alt}
                fill
                sizes="100vw"
                referrerPolicy="no-referrer"
                className="object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Subtle Toast Notice */}
      {toastNotice && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium shadow-lg"
        >
          {toastNotice}
        </div>
      )}
    </div>
  );
}
