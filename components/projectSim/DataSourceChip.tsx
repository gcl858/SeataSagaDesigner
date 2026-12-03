'use client';

import React from 'react';
import { FileCode2, Sparkles, RefreshCw, ArrowUpRight } from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';

export interface DataSourceChipProps {
  locale: Locale;
  /** 'file' = project folder file; 'synthetic' = auto-synthesized/fallback; 'override' = live canvas or in-memory override */
  kind?: 'file' | 'synthetic' | 'override';
  /** Relative file path (when kind === 'file') or short label */
  path?: string;
  /** Optional prefix label, e.g. "規格" or "規則" */
  prefix?: string;
  /** Custom display text overriding basename/path */
  label?: string;
  /** Show only filename instead of full relative path (full path remains in tooltip) */
  compact?: boolean;
  /** Additional tooltip detail */
  detail?: string;
  /** Click handler — for file chips, typically jumps to Contract Diagnostics and selects this file */
  onInspectFile?: (filePath: string) => void;
  className?: string;
}

function getBasename(p: string): string {
  const clean = p.includes('#') ? p.split('#')[0] : p;
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export default function DataSourceChip({
  locale,
  kind = 'file',
  path,
  prefix,
  label,
  compact = false,
  detail,
  onInspectFile,
  className = '',
}: DataSourceChipProps) {
  const isZh = locale === 'zh-TW';
  const cleanFilePath = path ? (path.includes('#') ? path.split('#')[0] : path) : undefined;
  const displayText =
    label ??
    (path ? (compact ? getBasename(path) : path) : kind === 'synthetic' ? (isZh ? '自動合成' : 'Synthesized') : '');

  const clickable = kind === 'file' && Boolean(cleanFilePath && onInspectFile);

  const tooltip = [
    prefix ? `${prefix}: ${path ?? displayText}` : path ?? displayText,
    detail,
    clickable
      ? isZh
        ? '點擊前往「契約診斷」檢視檔案結構與資料來源明細'
        : 'Click to inspect file lineage & source in Validator'
      : undefined,
  ]
    .filter(Boolean)
    .join(' — ');

  const toneClass =
    kind === 'override'
      ? 'bg-emerald-50/90 dark:bg-emerald-950/50 border-emerald-200/90 dark:border-emerald-800/80 text-emerald-700 dark:text-emerald-300'
      : kind === 'synthetic'
        ? 'bg-sky-50/80 dark:bg-sky-950/40 border-sky-200/80 dark:border-sky-900/80 text-sky-700 dark:text-sky-300'
        : clickable
          ? 'bg-slate-100/80 dark:bg-slate-800/80 border-slate-200/90 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:border-blue-300 dark:hover:border-blue-700 hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer'
          : 'bg-slate-100/80 dark:bg-slate-800/80 border-slate-200/90 dark:border-slate-700/80 text-slate-600 dark:text-slate-300';

  const Icon = kind === 'override' ? RefreshCw : kind === 'synthetic' ? Sparkles : FileCode2;

  const inner = (
    <>
      <Icon className="w-3 h-3 shrink-0 opacity-75" />
      {prefix && <span className="font-sans opacity-75 shrink-0">{prefix}:</span>}
      <span className="truncate max-w-[260px]">{displayText}</span>
      {clickable && <ArrowUpRight className="w-2.5 h-2.5 shrink-0 opacity-60" />}
    </>
  );

  const baseClass = `inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono leading-tight max-w-full transition-colors ${toneClass} ${className}`;

  if (clickable && cleanFilePath && onInspectFile) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onInspectFile(cleanFilePath);
        }}
        title={tooltip}
        data-source-file={cleanFilePath}
        className={baseClass}
      >
        {inner}
      </button>
    );
  }

  return (
    <span title={tooltip} className={baseClass}>
      {inner}
    </span>
  );
}
