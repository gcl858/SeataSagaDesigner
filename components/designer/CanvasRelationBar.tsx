'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  AlertOctagon,
  Undo2,
  Pin,
  PinOff,
  X,
  ChevronDown,
  Repeat2,
  GitFork,
} from 'lucide-react';
import { Locale, UI_COPY } from '@/lib/saga/i18n';
import {
  RelationHighlightResult,
  RelationHighlightScope,
  RelationNeighborItem,
} from '@/lib/saga/relationHighlight';

interface CanvasRelationBarProps {
  highlight: RelationHighlightResult;
  isPinned: boolean;
  locale: Locale;
  hasBannerAbove?: boolean;
  onJumpToNode: (nodeId: string) => void;
  onToggleScope: () => void;
  onTogglePin: () => void;
  onClear: () => void;
}

const MAX_INLINE_NEIGHBORS = 3;

function renderEdgeTypeGlyph(item: RelationNeighborItem) {
  if (item.primaryEdgeType === 'Catch') {
    return (
      <AlertOctagon
        aria-hidden="true"
        className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0"
      />
    );
  }
  if (item.primaryEdgeType === 'Compensation') {
    return (
      <Undo2
        aria-hidden="true"
        className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0"
      />
    );
  }
  if (item.isBidirectional) {
    return (
      <Repeat2
        aria-hidden="true"
        className="w-3 h-3 text-violet-600 dark:text-violet-400 shrink-0"
      />
    );
  }
  return null;
}

interface NeighborClusterProps {
  direction: 'upstream' | 'downstream';
  label: string;
  emptyLabel: string;
  items: RelationNeighborItem[];
  scope: RelationHighlightScope;
  moreLabel: string;
  onJumpToNode: (nodeId: string) => void;
}

function NeighborCluster({
  direction,
  label,
  emptyLabel,
  items,
  scope,
  moreLabel,
  onJumpToNode,
}: NeighborClusterProps) {
  const [overflowOpen, setOverflowOpen] = useState(false);
  const overflowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!overflowOpen) return;
    const handlePointerDown = (ev: MouseEvent) => {
      if (
        overflowRef.current &&
        !overflowRef.current.contains(ev.target as Node)
      ) {
        setOverflowOpen(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOverflowOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [overflowOpen]);

  const inlineItems = items.slice(0, MAX_INLINE_NEIGHBORS);
  const overflowItems = items.slice(MAX_INLINE_NEIGHBORS);

  const isUp = direction === 'upstream';
  const accentText = isUp
    ? 'text-cyan-700 dark:text-cyan-300'
    : 'text-emerald-700 dark:text-emerald-300';
  const btnHover = isUp
    ? 'hover:border-cyan-500/80 hover:bg-cyan-50/70 dark:hover:bg-cyan-950/50'
    : 'hover:border-emerald-500/80 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/50';

  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <span
        className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap shrink-0 ${accentText}`}
      >
        {isUp ? (
          <ArrowLeft className="w-3 h-3 shrink-0" />
        ) : (
          <ArrowRight className="w-3 h-3 shrink-0" />
        )}
        <span>{label}</span>
        <span className="font-mono tabular-nums opacity-80">{items.length}</span>
      </span>

      {items.length === 0 ? (
        <span className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
          {emptyLabel}
        </span>
      ) : (
        <div className="flex items-center gap-1 min-w-0">
          {inlineItems.map((item) => (
            <button
              key={`${direction}-${item.nodeId}`}
              type="button"
              data-testid={`relation-jump-${direction}-${item.nodeId}`}
              title={`${item.nodeName} (${item.primaryEdgeType}${
                scope === 'lineage' && item.distance > 1
                  ? ` · +${item.distance}`
                  : ''
              })`}
              onClick={() => onJumpToNode(item.nodeId)}
              className={`inline-flex items-center gap-1 h-6 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/80 text-[11px] font-mono text-slate-800 dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap max-w-[132px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${btnHover}`}
            >
              {renderEdgeTypeGlyph(item)}
              <span className="truncate">{item.nodeName}</span>
              {scope === 'lineage' && item.distance > 1 && (
                <span className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                  ·{item.distance}
                </span>
              )}
            </button>
          ))}

          {overflowItems.length > 0 && (
            <div ref={overflowRef} className="relative">
              <button
                type="button"
                data-testid={`relation-overflow-${direction}`}
                aria-expanded={overflowOpen}
                aria-haspopup="menu"
                aria-label={`${moreLabel} (+${overflowItems.length})`}
                onClick={() => setOverflowOpen((prev) => !prev)}
                className={`inline-flex items-center gap-0.5 h-6 px-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${btnHover}`}
              >
                <span>+{overflowItems.length}</span>
                <ChevronDown className="w-3 h-3" />
              </button>

              {overflowOpen && (
                <div
                  role="menu"
                  data-testid={`relation-overflow-menu-${direction}`}
                  className={`absolute top-full mt-1.5 z-40 w-56 max-h-64 overflow-y-auto rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1 ${
                    isUp ? 'left-0' : 'right-0'
                  }`}
                >
                  {overflowItems.map((item) => (
                    <button
                      key={`ov-${direction}-${item.nodeId}`}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOverflowOpen(false);
                        onJumpToNode(item.nodeId);
                      }}
                      className="w-full text-left px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0 font-mono text-slate-800 dark:text-slate-100">
                        {renderEdgeTypeGlyph(item)}
                        <span className="truncate">{item.nodeName}</span>
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                        {scope === 'lineage' && item.distance > 1
                          ? `L${item.distance}`
                          : item.primaryEdgeType === 'Transition'
                            ? ''
                            : item.primaryEdgeType}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function CanvasRelationBar({
  highlight,
  isPinned,
  locale,
  hasBannerAbove = false,
  onJumpToNode,
  onToggleScope,
  onTogglePin,
  onClear,
}: CanvasRelationBarProps) {
  const t = UI_COPY[locale];

  if (!highlight.active || !highlight.anchor) return null;

  const isEdgeFocus = highlight.edgeFocus !== null;
  const topClass = hasBannerAbove ? 'top-14' : 'top-3';

  return (
    <motion.div
      data-testid="canvas-relation-bar"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      onMouseDown={(e) => e.stopPropagation()}
      className={`absolute ${topClass} left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-24px)] px-2.5 py-1.5 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700/90 shadow-md backdrop-blur-xs flex items-center gap-2.5`}
    >
      {isEdgeFocus && highlight.edgeFocus ? (
        <>
          {/* Edge Source Endpoint */}
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-medium text-cyan-700 dark:text-cyan-300 whitespace-nowrap shrink-0">
              {t.spotlightSource}
            </span>
            <button
              type="button"
              data-testid={`relation-edge-source-${highlight.edgeFocus.sourceNodeId}`}
              onClick={() => onJumpToNode(highlight.edgeFocus!.sourceNodeId)}
              className="inline-flex items-center h-6 px-2 rounded-md border border-cyan-200 dark:border-cyan-800/80 bg-cyan-50/70 dark:bg-cyan-950/40 hover:border-cyan-500 text-[11px] font-mono font-medium text-slate-900 dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap max-w-[160px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <span className="truncate">
                {highlight.edgeFocus.sourceNodeName}
              </span>
            </button>
          </div>

          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap max-w-[140px]">
            <ArrowRight className="w-3 h-3 shrink-0 text-blue-600 dark:text-blue-400" />
            <span className="truncate">{highlight.edgeFocus.label}</span>
          </span>

          {/* Edge Target Endpoint */}
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0">
              {t.spotlightTarget}
            </span>
            <button
              type="button"
              data-testid={`relation-edge-target-${highlight.edgeFocus.targetNodeId}`}
              onClick={() => onJumpToNode(highlight.edgeFocus!.targetNodeId)}
              className="inline-flex items-center h-6 px-2 rounded-md border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/40 hover:border-emerald-500 text-[11px] font-mono font-medium text-slate-900 dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap max-w-[160px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <span className="truncate">
                {highlight.edgeFocus.targetNodeName}
              </span>
            </button>
          </div>
        </>
      ) : (
        <>
          {/* Upstream Cluster */}
          <NeighborCluster
            direction="upstream"
            label={t.spotlightUpstream}
            emptyLabel={t.spotlightNoUpstream}
            items={highlight.upstreamItems}
            scope={highlight.scope}
            moreLabel={t.spotlightMoreNodes}
            onJumpToNode={onJumpToNode}
          />

          <div
            aria-hidden="true"
            className="h-4 w-px bg-slate-200 dark:bg-slate-700 shrink-0"
          />

          {/* Center Focal Node Identity */}
          <div className="flex items-center gap-1.5 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (highlight.anchor?.kind === 'node') {
                  onJumpToNode(highlight.anchor.id);
                }
              }}
              title={highlight.focusNodeName ?? undefined}
              className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-300 hover:underline truncate max-w-[150px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
            >
              {highlight.focusNodeName}
            </button>
          </div>

          <div
            aria-hidden="true"
            className="h-4 w-px bg-slate-200 dark:bg-slate-700 shrink-0"
          />

          {/* Downstream Cluster */}
          <NeighborCluster
            direction="downstream"
            label={t.spotlightDownstream}
            emptyLabel={t.spotlightNoDownstream}
            items={highlight.downstreamItems}
            scope={highlight.scope}
            moreLabel={t.spotlightMoreNodes}
            onJumpToNode={onJumpToNode}
          />
        </>
      )}

      {/* Action Controls: Scope Quick-Toggle · Pin · Clear */}
      <div className="flex items-center gap-1 pl-2 border-l border-slate-200 dark:border-slate-700 shrink-0">
        <button
          type="button"
          data-testid="relation-bar-toggle-scope"
          title={`${
            highlight.scope === 'direct'
              ? t.spotlightScopeLineage
              : t.spotlightScopeDirect
          } (L)`}
          onClick={onToggleScope}
          className={`inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
            highlight.scope === 'lineage'
              ? 'bg-blue-600 text-white hover:bg-blue-700'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700'
          }`}
        >
          <GitFork className="w-3 h-3 shrink-0" />
          <span>
            {highlight.scope === 'direct'
              ? t.spotlightScopeDirect
              : t.spotlightScopeLineage}
          </span>
        </button>

        <button
          type="button"
          data-testid="relation-bar-pin"
          aria-pressed={isPinned}
          title={`${isPinned ? t.spotlightUnpin : t.spotlightPin} (P)`}
          onClick={onTogglePin}
          className={`inline-flex items-center gap-1 h-6 px-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
            isPinned
              ? 'bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-300 dark:border-blue-700'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent'
          }`}
        >
          {isPinned ? (
            <PinOff className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Pin className="w-3.5 h-3.5 shrink-0" />
          )}
          {isPinned && <span className="hidden md:inline">{t.spotlightPinnedBadge}</span>}
        </button>

        <button
          type="button"
          data-testid="relation-bar-clear"
          aria-label={t.spotlightClear}
          title={`${t.spotlightClear} (Esc)`}
          onClick={onClear}
          className="inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </motion.div>
  );
}
