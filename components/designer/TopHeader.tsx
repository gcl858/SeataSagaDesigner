'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, Download, Link2 } from 'lucide-react';
import { Locale, UI_COPY } from '@/lib/saga/i18n';
import { resolveRuntimeDesignerUrl } from '@/lib/basePath';
import { copyTextToClipboard } from '@/lib/saga/diagramExportClient';

export type WorkspaceView = 'canvas' | 'split' | 'json' | 'simulate' | 'project-simulate';

const IS_STATIC_EXPORT = process.env.NEXT_PUBLIC_IS_STATIC_EXPORT === 'true';

interface TopHeaderProps {
  activeView: WorkspaceView;
  onChangeView: (view: WorkspaceView) => void;
  onPrimaryExport: () => void;
  primaryExportLabel?: string;
  primaryExportTitle?: string;
  onNotify?: (message: string) => void;
  locale: Locale;
}

export default function TopHeader({
  activeView,
  onChangeView,
  onPrimaryExport,
  primaryExportLabel,
  primaryExportTitle,
  onNotify,
  locale,
}: TopHeaderProps) {
  const t = UI_COPY[locale];
  const [copiedUrl, setCopiedUrl] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const handleCopySiteUrl = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const siteUrl = resolveRuntimeDesignerUrl(window.location.origin);
    const ok = await copyTextToClipboard(siteUrl);
    if (ok) {
      setCopiedUrl(true);
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = window.setTimeout(() => {
        setCopiedUrl(false);
        resetTimerRef.current = null;
      }, 2000);
      onNotify?.(
        locale === 'zh-TW'
          ? `${t.copiedSiteUrl}：${siteUrl}`
          : `${t.copiedSiteUrl}: ${siteUrl}`
      );
    } else {
      onNotify?.(t.copySiteUrlFailed);
    }
  }, [locale, onNotify, t.copiedSiteUrl, t.copySiteUrlFailed]);

  const navItems: Array<{ id: WorkspaceView; label: string }> = [
    { id: 'canvas', label: t.navCanvas },
    { id: 'split', label: t.navSplit },
    { id: 'json', label: t.navJson },
    { id: 'simulate', label: t.navSimulate },
    { id: 'project-simulate', label: t.navProjectSimulate },
  ];

  return (
    <header className="h-14 px-5 flex items-center justify-between gap-8 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0 z-30">
      {/* Zone 1: Single text element wordmark */}
      <button
        type="button"
        onClick={() => onChangeView('canvas')}
        className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
      >
        {t.brand}
      </button>

      {/* Zone 2: Clean single-line navigation links + copy site URL icon */}
      <nav
        aria-label="Workspace views"
        className="flex items-center gap-6 overflow-x-auto"
      >
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`nav-view-${item.id}`}
              onClick={() => onChangeView(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative py-4 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                isActive
                  ? 'text-blue-700 dark:text-blue-400'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {item.label}
              {isActive && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-700 dark:bg-blue-400" />
              )}
            </button>
          );
        })}
        <div className="flex items-center gap-6 shrink-0">
          <Link
            href="/showcase"
            data-testid="nav-showcase-link"
            className="relative py-4 text-sm font-medium whitespace-nowrap shrink-0 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {t.navShowcase}
          </Link>
          <Link
            href="/docs"
            data-testid="nav-docs-link"
            className="relative py-4 text-sm font-medium whitespace-nowrap shrink-0 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {t.navDocs}
          </Link>
          {!IS_STATIC_EXPORT && (
            <Link
              href="/aistudio"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="nav-ops-link"
              className="relative py-4 text-sm font-medium whitespace-nowrap shrink-0 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {t.navOps}
            </Link>
          )}
          <button
            type="button"
            data-testid="btn-copy-site-url"
            onClick={handleCopySiteUrl}
            aria-label={copiedUrl ? t.copiedSiteUrl : t.copySiteUrl}
            title={copiedUrl ? t.copiedSiteUrl : t.copySiteUrl}
            className={`inline-flex items-center justify-center w-7 h-7 rounded-md transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              copiedUrl
                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {copiedUrl ? (
              <Check className="w-4 h-4" />
            ) : (
              <Link2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </nav>

      {/* Zone 3: Single Primary Action */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          data-testid="btn-header-primary-export"
          onClick={onPrimaryExport}
          title={primaryExportTitle}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{primaryExportLabel ?? t.exportSplitBundle}</span>
        </button>
      </div>
    </header>
  );
}
