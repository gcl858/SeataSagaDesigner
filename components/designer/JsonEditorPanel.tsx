'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FolderArchive,
  LayoutTemplate,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { Locale, UI_COPY } from '@/lib/saga/i18n';
import { FileStorageMode } from '@/lib/saga/types';
import { formatSeataYaml } from '@/lib/saga/yaml';
import { formatLayoutSidecarYaml } from '@/lib/saga/layoutSidecar';
import {
  locateSelectionInLayoutSource,
  locateSelectionInSource,
  SourceLocateTarget,
} from '@/lib/saga/sourceLocator';

export type SourceFormat = 'json' | 'yaml';
export type SplitEditorTab = 'logic' | 'layout';

const LINE_HEIGHT_PX = 22;
const EDITOR_PAD_TOP_PX = 16;

interface CodePaneProps {
  paneKind: 'logic' | 'layout' | 'combined';
  format: SourceFormat;
  fileName: string;
  label: string;
  sourceText: string;
  onApply: (raw: string, format: SourceFormat) => { ok: boolean; error?: string };
  onDownload: () => void;
  locateTarget?: SourceLocateTarget | null;
  locateNonce?: number;
  locale: Locale;
  showPaneHeader?: boolean;
}

function CodePane({
  paneKind,
  format,
  fileName,
  label,
  sourceText,
  onApply,
  onDownload,
  locateTarget = null,
  locateNonce = 0,
  locale,
  showPaneHeader = true,
}: CodePaneProps) {
  const t = UI_COPY[locale];
  const baseKey = `${paneKind}::${format}::${sourceText}`;

  const [editState, setEditState] = useState<{
    baseKey: string;
    value: string;
    error: string | null;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterInnerRef = useRef<HTMLDivElement>(null);
  const highlightInnerRef = useRef<HTMLDivElement>(null);

  const isActiveEdit = editState !== null && editState.baseKey === baseKey;
  const draft = isActiveEdit ? editState.value : sourceText;
  const dirty = isActiveEdit && editState.value !== sourceText;
  const error = isActiveEdit ? editState.error : null;

  const lineCount = useMemo(() => draft.split('\n').length, [draft]);

  const highlightedRange = useMemo(() => {
    if (!locateTarget) return null;
    if (paneKind === 'layout') {
      return locateSelectionInLayoutSource(draft, format, locateTarget);
    }
    return locateSelectionInSource(draft, format, locateTarget);
  }, [draft, format, locateTarget, paneKind]);

  const syncScrollOverlays = (scrollTop: number) => {
    if (gutterInnerRef.current) {
      gutterInnerRef.current.style.transform = `translateY(-${scrollTop}px)`;
    }
    if (highlightInnerRef.current) {
      highlightInnerRef.current.style.transform = `translateY(-${scrollTop}px)`;
    }
  };

  const startLine = highlightedRange?.startLine ?? null;
  const endLine = highlightedRange?.endLine ?? null;
  useEffect(() => {
    const el = textareaRef.current;
    if (!el || startLine === null || endLine === null) return;

    const blockTop = EDITOR_PAD_TOP_PX + (startLine - 1) * LINE_HEIGHT_PX;
    const blockHeight = (endLine - startLine + 1) * LINE_HEIGHT_PX;
    const viewportH = el.clientHeight || 400;
    const maxScrollTop = Math.max(0, el.scrollHeight - viewportH);

    const rawDesiredTop =
      blockHeight < viewportH * 0.65
        ? Math.max(0, blockTop - Math.round(viewportH * 0.22))
        : Math.max(0, blockTop - 24);
    const targetTop = Math.min(rawDesiredTop, maxScrollTop);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const fromTop = el.scrollTop;
    const distance = targetTop - fromTop;

    if (prefersReducedMotion || Math.abs(distance) < 2) {
      el.scrollTop = targetTop;
      syncScrollOverlays(el.scrollTop);
      return;
    }

    const durationMs = 240;
    const startTime = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.scrollTop = fromTop + distance * eased;
      syncScrollOverlays(el.scrollTop);
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [startLine, endLine, locateNonce, format, paneKind]);

  const handleApply = () => {
    const res = onApply(draft, format);
    if (!res.ok) {
      setEditState({
        baseKey,
        value: draft,
        error:
          res.error ||
          (paneKind === 'layout'
            ? `Invalid Layout Sidecar ${format.toUpperCase()}`
            : `Invalid Seata State Machine ${format.toUpperCase()}`),
      });
    } else {
      setEditState(null);
    }
  };

  const handleFormat = () => {
    try {
      const formatted =
        format === 'yaml'
          ? paneKind === 'layout'
            ? formatLayoutSidecarYaml(draft)
            : formatSeataYaml(draft)
          : JSON.stringify(JSON.parse(draft), null, 2);
      setEditState({
        baseKey,
        value: formatted,
        error: null,
      });
    } catch (err) {
      setEditState({
        baseKey,
        value: draft,
        error:
          err instanceof Error
            ? err.message
            : `Invalid ${format.toUpperCase()}`,
      });
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API fallback ignored cleanly
    }
  };

  const highlightTopPx = highlightedRange
    ? EDITOR_PAD_TOP_PX + (highlightedRange.startLine - 1) * LINE_HEIGHT_PX
    : 0;
  const highlightHeightPx = highlightedRange
    ? (highlightedRange.endLine - highlightedRange.startLine + 1) *
      LINE_HEIGHT_PX
    : 0;

  return (
    <div
      data-testid={`source-pane-${paneKind}`}
      data-highlight-lines={
        highlightedRange
          ? `${highlightedRange.startLine}-${highlightedRange.endLine}`
          : ''
      }
      className="flex flex-col h-full min-h-0 min-w-0 bg-white dark:bg-slate-900"
    >
      {showPaneHeader && (
        <div className="h-10 px-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/70 flex flex-nowrap items-center justify-between gap-2 shrink-0 overflow-hidden">
          <div className="flex items-center gap-1.5 min-w-0 flex-1 text-xs">
            {paneKind === 'layout' ? (
              <LayoutTemplate className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            ) : (
              <FileCode2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            )}
            <span className="font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0">
              {label}
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600 shrink-0">
              ·
            </span>
            <span
              data-testid={`pane-filename-${paneKind}`}
              className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate min-w-0"
              title={fileName}
            >
              {fileName}
            </span>
            <span
              aria-hidden="true"
              className="text-slate-300 dark:text-slate-600 hidden sm:inline shrink-0"
            >
              ·
            </span>
            <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap hidden sm:inline shrink-0">
              {lineCount}L
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleFormat}
              aria-label={`${t.formatSource} ${fileName}`}
              title={t.formatSource}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3 h-3" />
              <span>{t.formatSource}</span>
            </button>

            <button
              type="button"
              onClick={handleCopy}
              aria-label={`${t.copySource} ${fileName}`}
              title={t.copySource}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer whitespace-nowrap"
            >
              {copied ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>{copied ? t.copied : t.copySource}</span>
            </button>

            <button
              type="button"
              onClick={onDownload}
              aria-label={`${t.downloadCurrentFile} ${fileName}`}
              title={`${t.downloadCurrentFile} (${fileName})`}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3 h-3" />
              <span>{t.downloadCurrentFile}</span>
            </button>

            <button
              type="button"
              data-testid={`btn-apply-${paneKind}`}
              onClick={handleApply}
              disabled={!dirty}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-45 disabled:cursor-not-allowed rounded transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" />
              <span>{t.applySource}</span>
            </button>
          </div>
        </div>
      )}

      {highlightedRange && (
        <div
          data-testid={`pane-locate-bar-${paneKind}`}
          className="px-3.5 py-1 border-b border-slate-200 dark:border-slate-800 bg-blue-50/60 dark:bg-blue-950/30 flex items-center justify-between text-[11px] font-mono text-blue-700 dark:text-blue-300 shrink-0"
        >
          <span className="truncate">{highlightedRange.label}</span>
          <span className="tabular-nums shrink-0 ml-2 text-blue-600/80 dark:text-blue-400/80">
            L{highlightedRange.startLine}
            {highlightedRange.endLine > highlightedRange.startLine
              ? `–${highlightedRange.endLine}`
              : ''}
          </span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="px-3.5 py-2 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border-b border-red-200 dark:border-red-900 font-mono shrink-0"
        >
          {error}
        </div>
      )}

      <div className="flex-1 min-h-0 flex relative overflow-hidden bg-slate-50/40 dark:bg-slate-950">
        {/* Synchronized Line-Number Gutter */}
        <div
          aria-hidden="true"
          className="w-11 shrink-0 overflow-hidden select-none border-r border-slate-200/80 dark:border-slate-800/80 bg-slate-100/60 dark:bg-slate-900/60 text-right font-mono text-[11px] tabular-nums"
        >
          <div
            ref={gutterInnerRef}
            style={{
              paddingTop: EDITOR_PAD_TOP_PX,
              paddingBottom: EDITOR_PAD_TOP_PX,
            }}
          >
            {Array.from({ length: lineCount }, (_, idx) => {
              const lineNum = idx + 1;
              const isHighlighted =
                highlightedRange !== null &&
                lineNum >= highlightedRange.startLine &&
                lineNum <= highlightedRange.endLine;
              return (
                <div
                  key={lineNum}
                  style={{
                    height: LINE_HEIGHT_PX,
                    lineHeight: `${LINE_HEIGHT_PX}px`,
                  }}
                  className={`pr-2.5 ${
                    isHighlighted
                      ? 'text-blue-700 dark:text-blue-400 font-semibold bg-blue-500/10'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {lineNum}
                </div>
              );
            })}
          </div>
        </div>

        {/* Code Area: Synchronized Flash Backdrop + Editable Textarea */}
        <div className="flex-1 min-w-0 relative overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none overflow-hidden"
          >
            <div ref={highlightInnerRef} className="relative w-full">
              {highlightedRange && (
                <div
                  key={`${paneKind}-${locateNonce}-${format}-${highlightedRange.startLine}-${highlightedRange.endLine}`}
                  data-testid="source-highlight-block"
                  style={{
                    top: highlightTopPx,
                    height: highlightHeightPx,
                  }}
                  className="absolute left-0 right-0 saga-code-flash"
                />
              )}
            </div>
          </div>

          <textarea
            ref={textareaRef}
            data-testid={`source-textarea-${paneKind}`}
            aria-label={`${label} (${fileName})`}
            spellCheck={false}
            wrap="off"
            value={draft}
            onScroll={(e) => syncScrollOverlays(e.currentTarget.scrollTop)}
            onChange={(e) => {
              setEditState({
                baseKey,
                value: e.target.value,
                error: null,
              });
            }}
            style={{
              lineHeight: `${LINE_HEIGHT_PX}px`,
              paddingTop: EDITOR_PAD_TOP_PX,
              paddingBottom: EDITOR_PAD_TOP_PX,
            }}
            className="relative z-10 w-full h-full px-3.5 font-mono text-xs bg-transparent text-slate-800 dark:text-slate-200 resize-none focus:outline-none whitespace-pre overflow-auto"
          />
        </div>
      </div>
    </div>
  );
}

interface JsonEditorPanelProps {
  format: SourceFormat;
  onChangeFormat: (format: SourceFormat) => void;
  fileMode: FileStorageMode;
  onChangeFileMode: (mode: FileStorageMode) => void;
  logicText: string;
  layoutText: string;
  combinedText: string;
  logicFileName: string;
  layoutFileName: string;
  onApplyLogicSource: (
    raw: string,
    format: SourceFormat
  ) => { ok: boolean; error?: string };
  onApplyLayoutSource: (
    raw: string,
    format: SourceFormat
  ) => { ok: boolean; error?: string };
  onApplyCombinedSource: (
    raw: string,
    format: SourceFormat
  ) => { ok: boolean; error?: string };
  onExportLogicOnly: () => void;
  onExportLayoutOnly: () => void;
  onExportSplitZip: () => void;
  onExportCombined: () => void;
  displayLayout?: 'tabbed' | 'side-by-side';
  locateTarget?: SourceLocateTarget | null;
  locateNonce?: number;
  locale: Locale;
}

export default function JsonEditorPanel({
  format,
  onChangeFormat,
  fileMode,
  onChangeFileMode,
  logicText,
  layoutText,
  combinedText,
  logicFileName,
  layoutFileName,
  onApplyLogicSource,
  onApplyLayoutSource,
  onApplyCombinedSource,
  onExportLogicOnly,
  onExportLayoutOnly,
  onExportSplitZip,
  onExportCombined,
  displayLayout = 'tabbed',
  locateTarget = null,
  locateNonce = 0,
  locale,
}: JsonEditorPanelProps) {
  const t = UI_COPY[locale];
  const [activeSplitTab, setActiveSplitTab] = useState<SplitEditorTab>('logic');

  return (
    <section
      aria-label="Seata State Language Source Editor"
      data-testid="source-editor-panel"
      className="flex flex-col h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 min-w-0"
    >
      {/* Top Bar: Format (JSON/YAML) + File Architecture Mode (Split / Combined) + Quick Bundle Export */}
      <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/80 dark:bg-slate-900 shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          {/* JSON / YAML Segmented Control */}
          <div
            role="group"
            aria-label="Source format"
            className="inline-flex items-center p-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800"
          >
            <button
              type="button"
              data-testid="btn-format-json"
              onClick={() => onChangeFormat('json')}
              aria-pressed={format === 'json'}
              className={`px-2.5 py-1 text-xs font-mono font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                format === 'json'
                  ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              JSON
            </button>
            <button
              type="button"
              data-testid="btn-format-yaml"
              onClick={() => onChangeFormat('yaml')}
              aria-pressed={format === 'yaml'}
              className={`px-2.5 py-1 text-xs font-mono font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                format === 'yaml'
                  ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              YAML
            </button>
          </div>

          {/* Split Files vs Legacy Combined Segmented Control */}
          <div
            role="group"
            aria-label={locale === 'zh-TW' ? '檔案結構模式' : 'File structure mode'}
            className="inline-flex items-center p-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800"
          >
            <button
              type="button"
              data-testid="btn-filemode-split"
              onClick={() => onChangeFileMode('split')}
              aria-pressed={fileMode === 'split'}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                fileMode === 'split'
                  ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t.fileModeSplit}
            </button>
            <button
              type="button"
              data-testid="btn-filemode-combined"
              onClick={() => onChangeFileMode('combined')}
              aria-pressed={fileMode === 'combined'}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                fileMode === 'combined'
                  ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t.fileModeCombined}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {fileMode === 'split' && (
            <button
              type="button"
              data-testid="btn-editor-export-split-zip"
              onClick={onExportSplitZip}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 bg-blue-50/80 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-800/70 hover:bg-blue-100/80 dark:hover:bg-blue-900/60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <FolderArchive className="w-3.5 h-3.5" />
              <span>{t.downloadSplitZip}</span>
            </button>
          )}
        </div>
      </div>

      {/* Tab Strip when in Split + Tabbed Mode */}
      {fileMode === 'split' && displayLayout === 'tabbed' && (
        <div
          role="tablist"
          aria-label={locale === 'zh-TW' ? '拆分檔案分頁' : 'Split file tabs'}
          className="px-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-5 shrink-0"
        >
          <button
            type="button"
            role="tab"
            data-testid="tab-split-logic"
            aria-selected={activeSplitTab === 'logic'}
            onClick={() => setActiveSplitTab('logic')}
            className={`inline-flex items-center gap-1.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeSplitTab === 'logic'
                ? 'border-blue-600 text-blue-700 dark:text-blue-400'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>{t.tabStateMachine}</span>
          </button>

          <button
            type="button"
            role="tab"
            data-testid="tab-split-layout"
            aria-selected={activeSplitTab === 'layout'}
            onClick={() => setActiveSplitTab('layout')}
            className={`inline-flex items-center gap-1.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeSplitTab === 'layout'
                ? 'border-indigo-600 text-indigo-700 dark:text-indigo-400'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <LayoutTemplate className="w-3.5 h-3.5" />
            <span>{t.tabLayoutStyle}</span>
          </button>
        </div>
      )}

      {/* Editor Body */}
      {fileMode === 'combined' ? (
        <div className="flex-1 min-h-0">
          <CodePane
            paneKind="combined"
            format={format}
            fileName={logicFileName}
            label={t.fileModeCombined}
            sourceText={combinedText}
            onApply={onApplyCombinedSource}
            onDownload={onExportCombined}
            locateTarget={locateTarget}
            locateNonce={locateNonce}
            locale={locale}
          />
        </div>
      ) : displayLayout === 'side-by-side' ? (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          <CodePane
            paneKind="logic"
            format={format}
            fileName={logicFileName}
            label={t.tabStateMachine}
            sourceText={logicText}
            onApply={onApplyLogicSource}
            onDownload={onExportLogicOnly}
            locateTarget={locateTarget}
            locateNonce={locateNonce}
            locale={locale}
          />
          <CodePane
            paneKind="layout"
            format={format}
            fileName={layoutFileName}
            label={t.tabLayoutStyle}
            sourceText={layoutText}
            onApply={onApplyLayoutSource}
            onDownload={onExportLayoutOnly}
            locateTarget={locateTarget}
            locateNonce={locateNonce}
            locale={locale}
          />
        </div>
      ) : activeSplitTab === 'logic' ? (
        <div className="flex-1 min-h-0">
          <CodePane
            paneKind="logic"
            format={format}
            fileName={logicFileName}
            label={t.tabStateMachine}
            sourceText={logicText}
            onApply={onApplyLogicSource}
            onDownload={onExportLogicOnly}
            locateTarget={locateTarget}
            locateNonce={locateNonce}
            locale={locale}
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0">
          <CodePane
            paneKind="layout"
            format={format}
            fileName={layoutFileName}
            label={t.tabLayoutStyle}
            sourceText={layoutText}
            onApply={onApplyLayoutSource}
            onDownload={onExportLayoutOnly}
            locateTarget={locateTarget}
            locateNonce={locateNonce}
            locale={locale}
          />
        </div>
      )}
    </section>
  );
}
