'use client';

import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Code2,
  Copy,
  ListTree,
  WrapText,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import {
  computeJsonStats,
  formatJsonPath,
  formatSeataSpelPath,
  safeJsonStringify,
  searchJsonTree,
  type StepIoLens,
} from '@/lib/saga/stepIo';

export interface JsonPayloadViewerProps {
  /** Role badge label (e.g., "INPUT" or "OUTPUT") */
  directionLabel: string;
  /** Semantic accent tone for the subtle header indicator */
  accent: 'input' | 'output';
  /** Available lenses for this side (first primary lens selected by default) */
  lenses: StepIoLens[];
  /** Currently selected lens ID (controlled or falling back to primary lens) */
  activeLensId?: string;
  onSelectLens?: (lensId: string) => void;
  /** Optional shared search query from the parent Step I/O toolbar */
  searchQuery?: string;
  /** Optional extra action element rendered in the top-right of the header (e.g. "Inspect Mock Rule") */
  headerExtra?: React.ReactNode;
  /** Optional diagnostic banner rendered inside the pane above the JSON body (e.g. SpEL errors) */
  alertBanner?: React.ReactNode;
  locale: Locale;
  /** Container height class override (e.g. fullscreen vs dock mode) */
  bodyHeightClass?: string;
  /** Compact density mode for docked panels (tighter padding, hint shown in tooltip) */
  compact?: boolean;
  testId?: string;
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const clean = query.trim();
  if (!clean) return text;
  const lowerText = text.toLowerCase();
  const lowerQuery = clean.toLowerCase();
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let matchIdx = lowerText.indexOf(lowerQuery, cursor);
  let keyCounter = 0;

  while (matchIdx !== -1) {
    if (matchIdx > cursor) {
      parts.push(text.slice(cursor, matchIdx));
    }
    parts.push(
      <mark
        key={`m-${keyCounter++}`}
        className="bg-amber-200/90 dark:bg-amber-500/35 text-slate-900 dark:text-amber-100 rounded-[2px] px-0.5"
      >
        {text.slice(matchIdx, matchIdx + clean.length)}
      </mark>
    );
    cursor = matchIdx + clean.length;
    matchIdx = lowerText.indexOf(lowerQuery, cursor);
  }
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return parts;
}

interface TreeNodeProps {
  value: unknown;
  keyName?: string | number;
  segments: Array<string | number>;
  depth: number;
  defaultExpandDepth: number;
  expandAllSignal: number;
  collapseAllSignal: number;
  searchQuery: string;
  matchedPaths: Set<string>;
  ancestorPaths: Set<string>;
  copiedPath: string | null;
  onCopyText: (key: string, text: string) => void;
  isZh: boolean;
}

function JsonTreeNode({
  value,
  keyName,
  segments,
  depth,
  defaultExpandDepth,
  expandAllSignal,
  collapseAllSignal,
  searchQuery,
  matchedPaths,
  ancestorPaths,
  copiedPath,
  onCopyText,
  isZh,
}: TreeNodeProps) {
  const path = formatJsonPath(segments);
  const isArray = Array.isArray(value);
  const isObject = value !== null && typeof value === 'object' && !isArray;
  const isComposite = isArray || isObject;

  const [manualOpen, setManualOpen] = useState<{
    open: boolean;
    expandSig: number;
    collapseSig: number;
  } | null>(null);

  const isExpanded = useMemo(() => {
    if (!isComposite) return false;
    // Active search auto-expands ancestor branches
    if (searchQuery.trim() && ancestorPaths.has(path)) {
      return true;
    }
    if (
      manualOpen &&
      manualOpen.expandSig === expandAllSignal &&
      manualOpen.collapseSig === collapseAllSignal
    ) {
      return manualOpen.open;
    }
    if (expandAllSignal > collapseAllSignal) return true;
    if (collapseAllSignal > expandAllSignal) return depth === 0;
    return depth < defaultExpandDepth;
  }, [
    isComposite,
    searchQuery,
    ancestorPaths,
    path,
    manualOpen,
    expandAllSignal,
    collapseAllSignal,
    depth,
    defaultExpandDepth,
  ]);

  const isMatched = matchedPaths.has(path);
  const entries = useMemo<Array<[string | number, unknown]>>(() => {
    if (isArray) return (value as unknown[]).map((item, idx) => [idx, item]);
    if (isObject) return Object.entries(value as Record<string, unknown>);
    return [];
  }, [isArray, isObject, value]);

  const handleToggle = () => {
    setManualOpen({
      open: !isExpanded,
      expandSig: expandAllSignal,
      collapseSig: collapseAllSignal,
    });
  };

  const renderPrimitiveValue = () => {
    if (value === null || value === undefined) {
      return (
        <span className="text-slate-400 dark:text-slate-500 italic">
          {renderHighlightedText('null', searchQuery)}
        </span>
      );
    }
    if (typeof value === 'string') {
      return (
        <span className="text-emerald-700 dark:text-emerald-400 break-all">
          &quot;{renderHighlightedText(value, searchQuery)}&quot;
        </span>
      );
    }
    if (typeof value === 'number') {
      return (
        <span className="text-blue-700 dark:text-blue-400 tabular-nums">
          {renderHighlightedText(String(value), searchQuery)}
        </span>
      );
    }
    if (typeof value === 'boolean') {
      return (
        <span className="text-violet-700 dark:text-violet-400 font-semibold">
          {renderHighlightedText(String(value), searchQuery)}
        </span>
      );
    }
    return <span className="text-slate-700 dark:text-slate-300">{String(value)}</span>;
  };

  const copyPathId = `path:${path}`;
  const copySpelId = `spel:${path}`;
  const copyValId = `val:${path}`;

  return (
    <div className="font-mono text-[11px] leading-5">
      <div
        className={`group flex items-start gap-1 py-0.5 px-1.5 rounded transition-colors ${
          isMatched
            ? 'bg-amber-50/90 dark:bg-amber-950/35'
            : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/60'
        }`}
      >
        {/* Expand / Collapse button for composite values */}
        {isComposite ? (
          <button
            type="button"
            onClick={handleToggle}
            aria-expanded={isExpanded}
            aria-label={
              isExpanded
                ? isZh
                  ? `收合 ${path}`
                  : `Collapse ${path}`
                : isZh
                  ? `展開 ${path}`
                  : `Expand ${path}`
            }
            className="w-4 h-5 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0 cursor-pointer"
          >
            {isExpanded ? (
              <ChevronDown className="w-3 h-3" />
            ) : (
              <ChevronRight className="w-3 h-3" />
            )}
          </button>
        ) : (
          <span className="w-4 shrink-0" aria-hidden="true" />
        )}

        {/* Key + Value */}
        <div className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-1">
          {keyName !== undefined && (
            <>
              <span
                className={
                  typeof keyName === 'number'
                    ? 'text-slate-400 dark:text-slate-500 tabular-nums select-none'
                    : 'text-slate-800 dark:text-slate-200 font-semibold break-all'
                }
              >
                {typeof keyName === 'number'
                  ? `[${keyName}]`
                  : renderHighlightedText(keyName, searchQuery)}
              </span>
              <span className="text-slate-400 dark:text-slate-500 select-none">:</span>
            </>
          )}

          {isComposite ? (
            <button
              type="button"
              onClick={handleToggle}
              className="text-left text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              {isArray ? (
                entries.length === 0 ? (
                  '[]'
                ) : isExpanded ? (
                  <span className="text-[10px] text-slate-400">[{entries.length}]</span>
                ) : (
                  <span>
                    [
                    <span className="text-[10px] text-slate-400 px-0.5 tabular-nums">
                      {entries.length} {isZh ? '項' : 'items'}
                    </span>
                    ]
                  </span>
                )
              ) : entries.length === 0 ? (
                '{}'
              ) : isExpanded ? (
                <span className="text-[10px] text-slate-400">{`{${entries.length}}`}</span>
              ) : (
                <span>
                  &#123;
                  <span className="text-[10px] text-slate-400 px-0.5 tabular-nums">
                    {entries.length} {isZh ? '欄' : 'keys'}
                  </span>
                  &#125;
                </span>
              )}
            </button>
          ) : (
            renderPrimitiveValue()
          )}
        </div>

        {/* Inline hover actions: Copy Path / Copy SpEL / Copy Value */}
        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 shrink-0 select-none">
          {segments.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => onCopyText(copyPathId, path)}
                title={`${isZh ? '複製 JSONPath' : 'Copy JSONPath'}: ${path}`}
                aria-label={`${isZh ? '複製路徑' : 'Copy JSONPath'} ${path}`}
                className="px-1 py-0.2 rounded text-[10px] font-mono text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
              >
                {copiedPath === copyPathId ? '✓' : 'path'}
              </button>
              <button
                type="button"
                onClick={() => onCopyText(copySpelId, formatSeataSpelPath(segments))}
                title={`${isZh ? '複製 Seata SpEL 表達式' : 'Copy Seata SpEL'}: ${formatSeataSpelPath(segments)}`}
                aria-label={`${isZh ? '複製 SpEL' : 'Copy SpEL'} ${formatSeataSpelPath(segments)}`}
                className="px-1 py-0.2 rounded text-[10px] font-mono text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
              >
                {copiedPath === copySpelId ? '✓' : 'SpEL'}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() =>
              onCopyText(
                copyValId,
                typeof value === 'string' ? value : safeJsonStringify(value, true)
              )
            }
            title={isZh ? '複製此節點值' : 'Copy value'}
            aria-label={`${isZh ? '複製值' : 'Copy value'} ${path}`}
            className="p-0.5 rounded text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
          >
            {copiedPath === copyValId ? (
              <Check className="w-3 h-3 text-emerald-600" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
          </button>
        </div>
      </div>

      {isComposite && isExpanded && entries.length > 0 && (
        <div className="pl-3.5 ml-2 border-l border-slate-200/80 dark:border-slate-800">
          {entries.map(([childKey, childVal]) => (
            <JsonTreeNode
              key={String(childKey)}
              value={childVal}
              keyName={childKey}
              segments={[...segments, childKey]}
              depth={depth + 1}
              defaultExpandDepth={defaultExpandDepth}
              expandAllSignal={expandAllSignal}
              collapseAllSignal={collapseAllSignal}
              searchQuery={searchQuery}
              matchedPaths={matchedPaths}
              ancestorPaths={ancestorPaths}
              copiedPath={copiedPath}
              onCopyText={onCopyText}
              isZh={isZh}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function JsonPayloadViewer({
  directionLabel,
  accent,
  lenses,
  activeLensId,
  onSelectLens,
  searchQuery = '',
  headerExtra,
  alertBanner,
  locale,
  bodyHeightClass = 'max-h-[260px]',
  compact = false,
  testId,
}: JsonPayloadViewerProps) {
  const isZh = locale === 'zh-TW';
  const [viewMode, setViewMode] = useState<'tree' | 'raw'>('tree');
  const [wrapLines, setWrapLines] = useState(true);
  const [expandAllSignal, setExpandAllSignal] = useState(0);
  const [collapseAllSignal, setCollapseAllSignal] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const activeLens = useMemo(() => {
    if (lenses.length === 0) return null;
    if (activeLensId) {
      const found = lenses.find((l) => l.id === activeLensId);
      if (found) return found;
    }
    return lenses.find((l) => l.isPrimary) ?? lenses[0];
  }, [lenses, activeLensId]);

  const activeData = activeLens?.data ?? null;

  const stats = useMemo(
    () => computeJsonStats(activeData, isZh),
    [activeData, isZh]
  );

  const prettyJson = useMemo(
    () => safeJsonStringify(activeData, true),
    [activeData]
  );

  const searchResult = useMemo(
    () => searchJsonTree(activeData, searchQuery),
    [activeData, searchQuery]
  );

  const handleCopyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1500);
  };

  const isCompositeRoot =
    activeData !== null && typeof activeData === 'object';

  const activeHint = activeLens ? (isZh ? activeLens.hintZh : activeLens.hintEn) : '';

  return (
    <section
      data-testid={testId}
      className="flex flex-col min-w-0 min-h-0 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
    >
      {/* Row 1: Single-line Direction Badge + Horizontally Scrollable Lens Tabs + Quick Copy */}
      <div className="h-7 px-2 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 flex items-center justify-between gap-1.5 shrink-0 flex-nowrap min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
          <span
            className={`text-[10px] font-mono font-bold tracking-wider px-1.5 py-0.5 rounded shrink-0 leading-none ${
              accent === 'input'
                ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/80 dark:text-sky-300'
                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
            }`}
          >
            {directionLabel}
          </span>

          {/* Single-line Scrollable Lens Switcher */}
          {lenses.length > 0 && (
            <div
              role="tablist"
              aria-label={`${directionLabel} ${isZh ? '檢視切換' : 'payload lenses'}`}
              className="flex items-center gap-0.5 flex-nowrap overflow-x-auto min-w-0 py-0.5"
            >
              {lenses.map((lens) => {
                const selected = activeLens?.id === lens.id;
                return (
                  <button
                    key={lens.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => onSelectLens?.(lens.id)}
                    title={isZh ? lens.hintZh : lens.hintEn}
                    className={`px-1.5 py-0.5 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1 leading-tight ${
                      selected
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold shadow-xs border border-slate-200/90 dark:border-slate-700'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span>{isZh ? lens.labelZh : lens.labelEn}</span>
                    {lens.badgeText && (
                      <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                        ({lens.badgeText})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {headerExtra}
          <button
            type="button"
            onClick={() => handleCopyText('copy-all', prettyJson)}
            title={isZh ? '複製完整 JSON' : 'Copy full JSON'}
            aria-label={`${directionLabel} ${isZh ? '複製 JSON' : 'Copy JSON'}`}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            {copiedKey === 'copy-all' ? (
              <>
                <Check className="w-3 h-3 text-emerald-600" />
                <span className="text-emerald-700 dark:text-emerald-400">
                  {isZh ? '已複製' : 'Copied'}
                </span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>{isZh ? '複製' : 'Copy'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Row 2: Ultra-compact Utility Bar (Size · Search Hits · Hint + Tree/JSON · Expand/Collapse) */}
      <div className="h-6 px-2 border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 shrink-0 flex-nowrap min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden text-[10px]">
          <span className="font-mono text-slate-400 dark:text-slate-500 tabular-nums whitespace-nowrap shrink-0">
            {stats.summaryLabel} · {stats.formattedSize}
          </span>

          {searchQuery.trim() && (
            <>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 shrink-0">
                ·
              </span>
              <span
                className={`font-mono font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                  searchResult.matchCount > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {searchResult.matchCount} {isZh ? '命中' : 'hits'}
              </span>
            </>
          )}

          {!compact && activeHint && (
            <>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 shrink-0 hidden md:inline">
                ·
              </span>
              <span
                className="text-slate-500 dark:text-slate-400 truncate hidden md:inline"
                title={activeHint}
              >
                {activeHint}
              </span>
            </>
          )}
        </div>

        {/* Right Controls: Tree/Raw, Expand/Collapse or Wrap */}
        <div className="flex items-center gap-1 shrink-0">
          {viewMode === 'tree' && isCompositeRoot && (
            <div className="inline-flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setExpandAllSignal((n) => n + 1)}
                title={isZh ? '全部展開' : 'Expand all'}
                aria-label={`${directionLabel} ${isZh ? '全部展開' : 'Expand all'}`}
                className="p-0.5 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ChevronsUpDown className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setCollapseAllSignal((n) => n + 1)}
                title={isZh ? '全部收合' : 'Collapse all'}
                aria-label={`${directionLabel} ${isZh ? '全部收合' : 'Collapse all'}`}
                className="p-0.5 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ChevronsDownUp className="w-3 h-3" />
              </button>
            </div>
          )}

          {viewMode === 'raw' && (
            <button
              type="button"
              onClick={() => setWrapLines((w) => !w)}
              aria-pressed={wrapLines}
              title={isZh ? '切換自動換行' : 'Toggle line wrap'}
              aria-label={`${directionLabel} ${isZh ? '切換自動換行' : 'Toggle line wrap'}`}
              className={`p-0.5 rounded cursor-pointer ${
                wrapLines
                  ? 'text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50'
                  : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <WrapText className="w-3 h-3" />
            </button>
          )}

          {/* Tree / Raw Mode Toggle */}
          <div className="inline-flex items-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
            <button
              type="button"
              data-testid={testId ? `${testId}-mode-tree` : undefined}
              onClick={() => setViewMode('tree')}
              aria-pressed={viewMode === 'tree'}
              title={isZh ? '樹狀展開檢視 (支援點選複製 JSONPath / SpEL)' : 'Interactive JSON Tree'}
              aria-label={`${directionLabel} ${isZh ? '樹狀檢視' : 'Tree view'}`}
              className={`px-1.5 py-0 rounded text-[10px] inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap leading-4 ${
                viewMode === 'tree'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <ListTree className="w-2.5 h-2.5" />
              <span>Tree</span>
            </button>
            <button
              type="button"
              data-testid={testId ? `${testId}-mode-raw` : undefined}
              onClick={() => setViewMode('raw')}
              aria-pressed={viewMode === 'raw'}
              title={isZh ? '原始格式化 JSON' : 'Raw Pretty JSON'}
              aria-label={`${directionLabel} ${isZh ? '原始 JSON 檢視' : 'Raw JSON view'}`}
              className={`px-1.5 py-0 rounded text-[10px] inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap leading-4 ${
                viewMode === 'raw'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Code2 className="w-2.5 h-2.5" />
              <span>JSON</span>
            </button>
          </div>
        </div>
      </div>

      {/* Optional Alert Banner (e.g. SpEL Input/Output errors) */}
      {alertBanner}

      {/* Scrollable JSON Body */}
      <div
        className={`flex-1 min-h-0 overflow-auto bg-slate-50/40 dark:bg-slate-950/40 ${
          compact ? 'p-1.5' : 'p-2'
        } ${bodyHeightClass}`}
      >
        {viewMode === 'tree' ? (
          <JsonTreeNode
            value={activeData}
            segments={[]}
            depth={0}
            defaultExpandDepth={2}
            expandAllSignal={expandAllSignal}
            collapseAllSignal={collapseAllSignal}
            searchQuery={searchQuery}
            matchedPaths={searchResult.matchedPaths}
            ancestorPaths={searchResult.ancestorPaths}
            copiedPath={copiedKey}
            onCopyText={handleCopyText}
            isZh={isZh}
          />
        ) : (
          <pre
            className={`font-mono text-[11px] leading-relaxed text-slate-800 dark:text-slate-200 p-1 ${
              wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
            }`}
          >
            {searchQuery.trim()
              ? renderHighlightedText(prettyJson, searchQuery)
              : prettyJson}
          </pre>
        )}
      </div>
    </section>
  );
}
