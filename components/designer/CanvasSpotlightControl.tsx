'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Waypoints,
  SlidersHorizontal,
  Check,
  Sparkles,
  Pin,
  Info,
} from 'lucide-react';
import { Locale, UI_COPY } from '@/lib/saga/i18n';
import { RelationHighlightScope } from '@/lib/saga/relationHighlight';

interface CanvasSpotlightControlProps {
  enabled: boolean;
  scope: RelationHighlightScope;
  animateFlow: boolean;
  isPinned: boolean;
  simulationActive: boolean;
  locale: Locale;
  onToggleEnabled: () => void;
  onChangeScope: (scope: RelationHighlightScope) => void;
  onToggleAnimateFlow: () => void;
}

export default function CanvasSpotlightControl({
  enabled,
  scope,
  animateFlow,
  isPinned,
  simulationActive,
  locale,
  onToggleEnabled,
  onChangeScope,
  onToggleAnimateFlow,
}: CanvasSpotlightControlProps) {
  const t = UI_COPY[locale];
  const [settingsOpen, setSettingsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const handlePointerDown = (ev: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(ev.target as Node)
      ) {
        setSettingsOpen(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setSettingsOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [settingsOpen]);

  return (
    <div
      ref={popoverRef}
      data-testid="canvas-spotlight-control"
      onMouseDown={(e) => e.stopPropagation()}
      className="relative flex items-center gap-1 p-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-xs backdrop-blur-xs"
    >
      {/* Master Toggle */}
      <button
        type="button"
        data-testid="btn-toggle-spotlight"
        aria-pressed={enabled}
        title={enabled ? t.spotlightOnHint : t.spotlightOffHint}
        onClick={onToggleEnabled}
        className={`inline-flex items-center gap-1.5 h-7 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
          enabled
            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/80'
            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent'
        }`}
      >
        <Waypoints className="w-3.5 h-3.5 shrink-0" />
        <span>{t.spotlightLabel}</span>
        {isPinned && enabled && (
          <Pin
            aria-label={t.spotlightPinnedBadge}
            className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0"
          />
        )}
      </button>

      {/* Inline Scope Segmented Switch when enabled */}
      {enabled && (
        <div
          role="group"
          aria-label={t.spotlightSettingsTitle}
          className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800/90"
        >
          <button
            type="button"
            data-testid="btn-spotlight-scope-direct"
            aria-pressed={scope === 'direct'}
            title={`${t.spotlightScopeDirect} (L)`}
            onClick={() => onChangeScope('direct')}
            className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              scope === 'direct'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {t.spotlightScopeDirect}
          </button>
          <button
            type="button"
            data-testid="btn-spotlight-scope-lineage"
            aria-pressed={scope === 'lineage'}
            title={`${t.spotlightScopeLineage} (L)`}
            onClick={() => onChangeScope('lineage')}
            className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              scope === 'lineage'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {t.spotlightScopeLineage}
          </button>
        </div>
      )}

      {/* Quick Settings Popover Trigger */}
      <button
        type="button"
        data-testid="btn-spotlight-settings"
        aria-expanded={settingsOpen}
        aria-haspopup="dialog"
        aria-label={t.spotlightSettingsTitle}
        title={t.spotlightSettingsTitle}
        onClick={() => setSettingsOpen((prev) => !prev)}
        className={`inline-flex items-center justify-center w-7 h-7 rounded-md transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
          settingsOpen
            ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
      </button>

      {/* Upward Quick Settings Popover */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-label={t.spotlightSettingsTitle}
          data-testid="spotlight-settings-popover"
          className="absolute right-0 bottom-full mb-2 z-40 w-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-3 text-left"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {t.spotlightSettingsTitle}
            </span>
            <button
              type="button"
              onClick={onToggleEnabled}
              className={`text-[11px] font-medium px-2 py-0.5 rounded transition-colors cursor-pointer whitespace-nowrap ${
                enabled
                  ? 'bg-blue-600 text-white hover:bg-blue-700'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {enabled
                ? locale === 'zh-TW'
                  ? '已開啟'
                  : 'On'
                : locale === 'zh-TW'
                  ? '已關閉'
                  : 'Off'}
            </button>
          </div>

          {simulationActive && (
            <div className="mt-2.5 px-2.5 py-1.5 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-1.5 leading-snug">
              <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{t.spotlightSimPriority}</span>
            </div>
          )}

          {/* Scope Options */}
          <div className="mt-2.5 space-y-1">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={scope === 'direct'}
              data-testid="popover-scope-direct"
              onClick={() => onChangeScope('direct')}
              className={`w-full text-left px-2.5 py-2 rounded-lg flex items-start gap-2 transition-colors cursor-pointer ${
                scope === 'direct'
                  ? 'bg-blue-50/80 dark:bg-blue-950/40'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800/80'
              }`}
            >
              <span className="mt-0.5 w-3.5 h-3.5 shrink-0 flex items-center justify-center text-blue-600 dark:text-blue-400">
                {scope === 'direct' && <Check className="w-3.5 h-3.5" />}
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {t.spotlightScopeDirect}
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                  {t.spotlightScopeDirectDesc}
                </span>
              </span>
            </button>

            <button
              type="button"
              role="menuitemradio"
              aria-checked={scope === 'lineage'}
              data-testid="popover-scope-lineage"
              onClick={() => onChangeScope('lineage')}
              className={`w-full text-left px-2.5 py-2 rounded-lg flex items-start gap-2 transition-colors cursor-pointer ${
                scope === 'lineage'
                  ? 'bg-blue-50/80 dark:bg-blue-950/40'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800/80'
              }`}
            >
              <span className="mt-0.5 w-3.5 h-3.5 shrink-0 flex items-center justify-center text-blue-600 dark:text-blue-400">
                {scope === 'lineage' && <Check className="w-3.5 h-3.5" />}
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {t.spotlightScopeLineage}
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                  {t.spotlightScopeLineageDesc}
                </span>
              </span>
            </button>
          </div>

          {/* Flow Animation Toggle */}
          <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              role="switch"
              aria-checked={animateFlow}
              data-testid="popover-toggle-flow-anim"
              onClick={onToggleAnimateFlow}
              className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800/80 flex items-start justify-between gap-2 transition-colors cursor-pointer"
            >
              <span className="flex items-start gap-2 min-w-0">
                <Sparkles className="w-3.5 h-3.5 mt-0.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-slate-800 dark:text-slate-100">
                    {t.spotlightFlowAnim}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    {t.spotlightFlowAnimDesc}
                  </span>
                </span>
              </span>
              <span
                aria-hidden="true"
                className={`mt-0.5 w-7 h-4 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  animateFlow
                    ? 'bg-blue-600 justify-end'
                    : 'bg-slate-300 dark:bg-slate-700 justify-start'
                }`}
              >
                <span className="w-3 h-3 rounded-full bg-white shadow-2xs" />
              </span>
            </button>
          </div>

          {/* Color Semantics Key */}
          <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-cyan-600 dark:bg-cyan-400 inline-block" />
              {t.spotlightUpstream}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-emerald-600 dark:bg-emerald-400 inline-block" />
              {t.spotlightDownstream}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0 border-t-2 border-dotted border-amber-500 inline-block" />
              Catch
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0 border-t-2 border-dashed border-indigo-500 inline-block" />
              Compensate
            </span>
          </div>

          {/* Keyboard Shortcuts */}
          <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono">
            <span>
              <strong className="text-slate-700 dark:text-slate-200">H</strong>{' '}
              <span className="font-sans">
                {locale === 'zh-TW' ? '開關' : 'Toggle'}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-slate-700 dark:text-slate-200">L</strong>{' '}
              <span className="font-sans">
                {locale === 'zh-TW' ? '1層/全路徑' : 'Scope'}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-slate-700 dark:text-slate-200">P</strong>{' '}
              <span className="font-sans">
                {locale === 'zh-TW' ? '釘選' : 'Pin'}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-slate-700 dark:text-slate-200">Esc</strong>{' '}
              <span className="font-sans">
                {locale === 'zh-TW' ? '清除' : 'Clear'}
              </span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
