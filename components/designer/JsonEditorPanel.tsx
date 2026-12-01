'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Crosshair,
  Download,
  FileCode2,
  FolderArchive,
  FolderOpen,
  LayoutTemplate,
  Link2,
  RefreshCw,
  Sparkles,
  Unlink2,
} from 'lucide-react';
import { Locale, UI_COPY } from '@/lib/saga/i18n';
import { FileStorageMode, SagaGraph } from '@/lib/saga/types';
import { formatSeataYaml } from '@/lib/saga/yaml';
import { formatLayoutSidecarYaml } from '@/lib/saga/layoutSidecar';
import {
  getLineNumberAtOffset,
  locateSelectionInLayoutSource,
  locateSelectionInSource,
  resolveSourceCursorToSelection,
  SourceCursorResolution,
  SourceLocateTarget,
} from '@/lib/saga/sourceLocator';

export type SourceFormat = 'json' | 'yaml';
export type SplitEditorTab = 'logic' | 'layout';
export type SelectionSyncOrigin = 'canvas' | 'source' | 'validation' | 'host';

const LINE_HEIGHT_PX = 22;
const EDITOR_PAD_TOP_PX = 16;
const KEYBOARD_SYNC_DEBOUNCE_MS = 120;

interface CodePaneProps {
  paneKind: 'logic' | 'layout' | 'combined';
  format: SourceFormat;
  fileName: string;
  label: string;
  sourceText: string;
  graph?: Pick<SagaGraph, 'nodes' | 'edges'>;
  onApply: (raw: string, format: SourceFormat) => { ok: boolean; error?: string };
  onDownload: () => void;
  locateTarget?: SourceLocateTarget | null;
  locateNonce?: number;
  selectionOrigin?: SelectionSyncOrigin;
  cursorSyncEnabled?: boolean;
  onCursorResolve?: (
    resolution: SourceCursorResolution,
    options: { forceCenter: boolean }
  ) => void;
  onCenterTarget?: (target: SourceLocateTarget) => void;
  onJumpToNode?: (nodeId: string) => void;
  onOpenSubStateMachine?: (nodeId: string) => void;
  locale: Locale;
  showPaneHeader?: boolean;
}

function getTargetKey(target: SourceLocateTarget | null): string | null {
  if (!target) return null;
  return target.kind === 'node'
    ? `node:${target.nodeId}`
    : `edge:${target.edgeId}`;
}

function getResolutionKey(res: SourceCursorResolution | null): string | null {
  if (!res) return null;
  if (res.kind === 'node') return `node:${res.nodeId}`;
  if (res.kind === 'edge') return `edge:${res.edgeId}`;
  return `unapplied:${res.stateName}`;
}

function CodePane({
  paneKind,
  format,
  fileName,
  label,
  sourceText,
  graph,
  onApply,
  onDownload,
  locateTarget = null,
  locateNonce = 0,
  selectionOrigin = 'canvas',
  cursorSyncEnabled = true,
  onCursorResolve,
  onCenterTarget,
  onJumpToNode,
  onOpenSubStateMachine,
  locale,
  showPaneHeader = true,
}: CodePaneProps) {
  const t = UI_COPY[locale];
  const baseKey = `${paneKind}::${format}::${sourceText}`;
  const cursorBaseKey = `${baseKey}::${locateNonce}`;

  const [editState, setEditState] = useState<{
    baseKey: string;
    value: string;
    error: string | null;
  } | null>(null);
  const [cursorState, setCursorState] = useState<{
    cursorBaseKey: string;
    lineNumber: number;
    resolution: SourceCursorResolution | null;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterInnerRef = useRef<HTMLDivElement>(null);
  const highlightInnerRef = useRef<HTMLDivElement>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const lastEmittedKeyRef = useRef<string | null>(null);

  const isActiveEdit = editState !== null && editState.baseKey === baseKey;
  const draft = isActiveEdit ? editState.value : sourceText;
  const dirty = isActiveEdit && editState.value !== sourceText;
  const error = isActiveEdit ? editState.error : null;

  const activeCursor =
    cursorState !== null && cursorState.cursorBaseKey === cursorBaseKey
      ? cursorState
      : null;

  const lineCount = useMemo(() => draft.split('\n').length, [draft]);

  // Keep dedup ref aligned when canvas/validation/host changes selection
  useEffect(() => {
    if (selectionOrigin !== 'source') {
      lastEmittedKeyRef.current = getTargetKey(locateTarget);
    }
  }, [locateTarget, selectionOrigin]);

  // Clear pending debounce timer on unmount or when cursor sync is paused
  useEffect(() => {
    if (!cursorSyncEnabled && debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [cursorSyncEnabled]);

  const highlightedRange = useMemo(() => {
    // When cursor is on an unapplied draft state, highlight that draft block
    if (activeCursor?.resolution && activeCursor.resolution.kind === 'unapplied') {
      return activeCursor.resolution.range;
    }
    if (
      selectionOrigin === 'source' &&
      activeCursor?.resolution &&
      (activeCursor.resolution.kind === 'node' ||
        activeCursor.resolution.kind === 'edge')
    ) {
      return activeCursor.resolution.range;
    }
    if (!locateTarget) return null;
    if (paneKind === 'layout') {
      return locateSelectionInLayoutSource(draft, format, locateTarget);
    }
    return locateSelectionInSource(draft, format, locateTarget);
  }, [draft, format, locateTarget, paneKind, activeCursor, selectionOrigin]);

  const syncScrollOverlays = (scrollTop: number) => {
    if (gutterInnerRef.current) {
      gutterInnerRef.current.style.transform = `translateY(-${scrollTop}px)`;
    }
    if (highlightInnerRef.current) {
      highlightInnerRef.current.style.transform = `translateY(-${scrollTop}px)`;
    }
  };

  // Auto-scroll ONLY when selection came from canvas or validation (never fight user's cursor in source!)
  const startLine = highlightedRange?.startLine ?? null;
  const endLine = highlightedRange?.endLine ?? null;
  useEffect(() => {
    if (selectionOrigin === 'source' || locateNonce <= 0) return;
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
  }, [startLine, endLine, locateNonce, format, paneKind, selectionOrigin]);

  const emitCursorAtLine = useCallback(
    (
      textValue: string,
      lineNumber: number,
      options: { forceCenter: boolean }
    ) => {
      if (!graph) return;
      const resolution = resolveSourceCursorToSelection(
        textValue,
        format,
        paneKind,
        lineNumber,
        graph
      );

      setCursorState({
        cursorBaseKey,
        lineNumber,
        resolution,
      });

      if (!onCursorResolve) return;
      // Clicking the gutter is an explicit manual locate action, so it always syncs;
      // textarea cursor clicks/keys respect the cursorSyncEnabled toggle.
      if (!options.forceCenter && !cursorSyncEnabled) return;

      if (
        resolution &&
        (resolution.kind === 'node' || resolution.kind === 'edge')
      ) {
        const key = getResolutionKey(resolution);
        if (options.forceCenter || key !== lastEmittedKeyRef.current) {
          lastEmittedKeyRef.current = key;
          onCursorResolve(resolution, options);
        }
      }
    },
    [graph, format, paneKind, cursorBaseKey, onCursorResolve, cursorSyncEnabled]
  );

  const scheduleCursorSync = useCallback(
    (
      textValue: string,
      selectionOffset: number,
      immediate: boolean
    ) => {
      if (!graph) return;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      const lineNumber = getLineNumberAtOffset(textValue, selectionOffset);
      if (immediate) {
        emitCursorAtLine(textValue, lineNumber, { forceCenter: false });
        return;
      }

      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        emitCursorAtLine(textValue, lineNumber, { forceCenter: false });
      }, KEYBOARD_SYNC_DEBOUNCE_MS);
    },
    [graph, emitCursorAtLine]
  );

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

  const isUnappliedCursor = activeCursor?.resolution?.kind === 'unapplied';

  const activeNodeMeta = useMemo(() => {
    if (!graph || !locateTarget || locateTarget.kind !== 'node') return null;
    return graph.nodes.find((n) => n.id === locateTarget.nodeId) ?? null;
  }, [graph, locateTarget]);

  const interactiveSyncSupported = Boolean(graph && onCursorResolve);
  const showLocateBar =
    Boolean(highlightedRange) ||
    isUnappliedCursor ||
    (interactiveSyncSupported && activeCursor !== null);

  return (
    <div
      data-testid={`source-pane-${paneKind}`}
      data-highlight-lines={
        highlightedRange
          ? `${highlightedRange.startLine}-${highlightedRange.endLine}`
          : ''
      }
      data-sync-origin={selectionOrigin}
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
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3 h-3" />
              <span>{t.formatSource}</span>
            </button>

            <button
              type="button"
              onClick={handleCopy}
              aria-label={`${t.copySource} ${fileName}`}
              title={t.copySource}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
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
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3 h-3" />
              <span>{t.downloadCurrentFile}</span>
            </button>

            <button
              type="button"
              data-testid={`btn-apply-${paneKind}`}
              onClick={handleApply}
              disabled={!dirty}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-45 disabled:cursor-not-allowed rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>{t.applySource}</span>
            </button>
          </div>
        </div>
      )}

      {/* Interactive Breadcrumb & Quick-Jump Bar */}
      {showLocateBar && (
        <div
          data-testid={`pane-locate-bar-${paneKind}`}
          className={`h-8 px-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] shrink-0 overflow-hidden ${
            isUnappliedCursor
              ? 'bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
              : 'bg-blue-50/55 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
          }`}
        >
          {isUnappliedCursor && activeCursor?.resolution?.kind === 'unapplied' ? (
            <>
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="font-mono font-semibold truncate">
                  {activeCursor.resolution.stateName}
                </span>
                <span aria-hidden="true" className="opacity-50 shrink-0">
                  ·
                </span>
                <span className="truncate">{t.unappliedStateHint}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono tabular-nums opacity-80 whitespace-nowrap">
                  L{activeCursor.resolution.range.startLine}
                  {activeCursor.resolution.range.endLine >
                  activeCursor.resolution.range.startLine
                    ? `–${activeCursor.resolution.range.endLine}`
                    : ''}
                </span>
                {dirty && (
                  <button
                    type="button"
                    data-testid={`btn-quick-apply-${paneKind}`}
                    onClick={handleApply}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:text-amber-100 bg-amber-200/80 dark:bg-amber-900/70 hover:bg-amber-300/80 dark:hover:bg-amber-800 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {t.applyNow}
                  </button>
                )}
              </div>
            </>
          ) : locateTarget && highlightedRange ? (
            <>
              <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                <span
                  title={
                    selectionOrigin === 'source'
                      ? t.syncedFromCode
                      : t.syncedFromCanvas
                  }
                  className="inline-flex items-center shrink-0 opacity-75"
                >
                  {selectionOrigin === 'source' ? (
                    <ArrowLeft className="w-3 h-3" />
                  ) : (
                    <ArrowRight className="w-3 h-3" />
                  )}
                </span>

                {locateTarget.kind === 'edge' ? (
                  <div className="flex items-center gap-1 min-w-0 truncate font-mono">
                    <button
                      type="button"
                      data-testid={`breadcrumb-edge-source-${paneKind}`}
                      onClick={() => onJumpToNode?.(locateTarget.source)}
                      title={`${t.jumpToState}: ${locateTarget.source}`}
                      className="font-semibold hover:underline truncate max-w-[130px] cursor-pointer focus-visible:outline-none focus-visible:underline"
                    >
                      {locateTarget.source}
                    </button>
                    <span aria-hidden="true" className="opacity-60 shrink-0">
                      →
                    </span>
                    <button
                      type="button"
                      data-testid={`breadcrumb-edge-target-${paneKind}`}
                      onClick={() => onJumpToNode?.(locateTarget.target)}
                      title={`${t.jumpToState}: ${locateTarget.target}`}
                      className="font-semibold hover:underline truncate max-w-[130px] cursor-pointer focus-visible:outline-none focus-visible:underline"
                    >
                      {locateTarget.target}
                    </button>
                    <span aria-hidden="true" className="opacity-50 shrink-0 font-sans">
                      ·
                    </span>
                    <span className="font-sans text-blue-600/85 dark:text-blue-400/85 whitespace-nowrap shrink-0">
                      {locateTarget.edgeType}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 min-w-0 truncate">
                    <span className="font-mono font-semibold truncate">
                      {locateTarget.nodeName}
                    </span>
                    {activeNodeMeta && (
                      <>
                        <span aria-hidden="true" className="opacity-50 shrink-0">
                          ·
                        </span>
                        <span className="text-blue-600/85 dark:text-blue-400/85 whitespace-nowrap shrink-0">
                          {activeNodeMeta.isForCompensation
                            ? 'Compensate'
                            : activeNodeMeta.type}
                        </span>
                      </>
                    )}
                    {activeNodeMeta?.type === 'SubStateMachine' &&
                      onOpenSubStateMachine && (
                        <button
                          type="button"
                          onClick={() => onOpenSubStateMachine(activeNodeMeta.id)}
                          title={t.openSubMachine}
                          aria-label={`${t.openSubMachine} ${activeNodeMeta.name}`}
                          className="inline-flex items-center gap-1 ml-1 px-1.5 py-0.5 text-[10.5px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-100/80 dark:hover:bg-sky-900/50 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <FolderOpen className="w-3 h-3" />
                          <span className="hidden sm:inline">{t.openSubMachine}</span>
                        </button>
                      )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-mono tabular-nums text-blue-600/80 dark:text-blue-400/80 whitespace-nowrap">
                  L{highlightedRange.startLine}
                  {highlightedRange.endLine > highlightedRange.startLine
                    ? `–${highlightedRange.endLine}`
                    : ''}
                </span>
                {onCenterTarget && (
                  <button
                    type="button"
                    data-testid={`btn-center-canvas-${paneKind}`}
                    onClick={() => onCenterTarget(locateTarget)}
                    aria-label={t.centerOnCanvas}
                    title={t.centerOnCanvas}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-blue-700 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-900/60 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-600"
                  >
                    <Crosshair className="w-3 h-3" />
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <span className="text-slate-500 dark:text-slate-400 truncate">
                {t.cursorInHeader}
              </span>
              {activeCursor && (
                <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                  L{activeCursor.lineNumber}
                </span>
              )}
            </>
          )}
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
        {/* Synchronized Interactive Line-Number Gutter */}
        <div
          aria-label={interactiveSyncSupported ? t.clickGutterToCenter : undefined}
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

              if (!interactiveSyncSupported) {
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
              }

              return (
                <button
                  key={lineNum}
                  type="button"
                  tabIndex={-1}
                  data-testid={`gutter-line-${paneKind}-${lineNum}`}
                  title={t.clickGutterToCenter}
                  onClick={() =>
                    emitCursorAtLine(draft, lineNum, { forceCenter: true })
                  }
                  style={{
                    height: LINE_HEIGHT_PX,
                    lineHeight: `${LINE_HEIGHT_PX}px`,
                  }}
                  className={`block w-full text-right pr-2.5 cursor-pointer transition-colors hover:bg-blue-500/15 hover:text-blue-700 dark:hover:text-blue-300 ${
                    isHighlighted
                      ? isUnappliedCursor
                        ? 'text-amber-700 dark:text-amber-400 font-semibold bg-amber-500/10'
                        : 'text-blue-700 dark:text-blue-400 font-semibold bg-blue-500/10'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {lineNum}
                </button>
              );
            })}
          </div>
        </div>

        {/* Code Area: Synchronized Flash/Active Backdrop + Editable Textarea */}
        <div className="flex-1 min-w-0 relative overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none overflow-hidden"
          >
            <div ref={highlightInnerRef} className="relative w-full">
              {highlightedRange && (
                <div
                  key={
                    selectionOrigin === 'source'
                      ? `${paneKind}-source-sync`
                      : `${paneKind}-${locateNonce}-${format}-${highlightedRange.startLine}-${highlightedRange.endLine}`
                  }
                  data-testid="source-highlight-block"
                  style={{
                    top: highlightTopPx,
                    height: highlightHeightPx,
                  }}
                  className={`absolute left-0 right-0 ${
                    isUnappliedCursor
                      ? 'bg-amber-500/10'
                      : selectionOrigin === 'source'
                        ? 'saga-code-active-sync'
                        : 'saga-code-flash'
                  }`}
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
            onClick={(e) => {
              scheduleCursorSync(
                e.currentTarget.value,
                e.currentTarget.selectionStart ?? 0,
                true
              );
            }}
            onKeyUp={(e) => {
              if (
                e.key === 'ArrowUp' ||
                e.key === 'ArrowDown' ||
                e.key === 'ArrowLeft' ||
                e.key === 'ArrowRight' ||
                e.key === 'Home' ||
                e.key === 'End' ||
                e.key === 'PageUp' ||
                e.key === 'PageDown'
              ) {
                scheduleCursorSync(
                  e.currentTarget.value,
                  e.currentTarget.selectionStart ?? 0,
                  false
                );
              }
            }}
            onChange={(e) => {
              const nextVal = e.target.value;
              const nextOffset = e.target.selectionStart ?? 0;
              setEditState({
                baseKey,
                value: nextVal,
                error: null,
              });
              scheduleCursorSync(nextVal, nextOffset, false);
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
  graph?: Pick<SagaGraph, 'nodes' | 'edges'>;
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
  selectionOrigin?: SelectionSyncOrigin;
  cursorSyncEnabled?: boolean;
  onToggleCursorSync?: () => void;
  onCursorResolve?: (
    resolution: SourceCursorResolution,
    options: { forceCenter: boolean }
  ) => void;
  onCenterTarget?: (target: SourceLocateTarget) => void;
  onJumpToNode?: (nodeId: string) => void;
  onOpenSubStateMachine?: (nodeId: string) => void;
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
  graph,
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
  selectionOrigin = 'canvas',
  cursorSyncEnabled = true,
  onToggleCursorSync,
  onCursorResolve,
  onCenterTarget,
  onJumpToNode,
  onOpenSubStateMachine,
  locale,
}: JsonEditorPanelProps) {
  const t = UI_COPY[locale];
  const [activeSplitTab, setActiveSplitTab] = useState<SplitEditorTab>('logic');

  const sharedSyncProps = {
    graph,
    locateTarget,
    locateNonce,
    selectionOrigin,
    cursorSyncEnabled,
    onCursorResolve,
    onCenterTarget,
    onJumpToNode,
    onOpenSubStateMachine,
    locale,
  };

  return (
    <section
      aria-label="Seata State Language Source Editor"
      data-testid="source-editor-panel"
      className="flex flex-col h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 min-w-0"
    >
      {/* Top Bar: Format (JSON/YAML) + File Architecture Mode + Cursor Sync Toggle + Quick Bundle Export */}
      <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/80 dark:bg-slate-900 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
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
              className={`px-2.5 py-1 text-xs font-mono font-semibold rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
              className={`px-2.5 py-1 text-xs font-mono font-semibold rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
          {onToggleCursorSync && (
            <button
              type="button"
              data-testid="btn-toggle-cursor-sync"
              aria-pressed={cursorSyncEnabled}
              title={
                cursorSyncEnabled ? t.cursorSyncOnTitle : t.cursorSyncOffTitle
              }
              onClick={onToggleCursorSync}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                cursorSyncEnabled
                  ? 'text-blue-700 dark:text-blue-300 bg-blue-50/85 dark:bg-blue-950/55 border-blue-200 dark:border-blue-800/80 hover:bg-blue-100/80 dark:hover:bg-blue-900/60'
                  : 'text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {cursorSyncEnabled ? (
                <Link2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Unlink2 className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{t.cursorSync}</span>
            </button>
          )}

          {fileMode === 'split' && (
            <button
              type="button"
              data-testid="btn-editor-export-split-zip"
              onClick={onExportSplitZip}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 bg-blue-50/80 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-800/70 hover:bg-blue-100/80 dark:hover:bg-blue-900/60 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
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
            className={`inline-flex items-center gap-1.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
            className={`inline-flex items-center gap-1.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
            {...sharedSyncProps}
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
            {...sharedSyncProps}
          />
          <CodePane
            paneKind="layout"
            format={format}
            fileName={layoutFileName}
            label={t.tabLayoutStyle}
            sourceText={layoutText}
            onApply={onApplyLayoutSource}
            onDownload={onExportLayoutOnly}
            {...sharedSyncProps}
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
            {...sharedSyncProps}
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
            {...sharedSyncProps}
          />
        </div>
      )}
    </section>
  );
}

