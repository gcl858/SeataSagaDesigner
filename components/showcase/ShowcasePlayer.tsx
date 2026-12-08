'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import ShowcaseCanvas from './ShowcaseCanvas';
import {
  SHOWCASE_CHAPTERS,
  TOTAL_DURATION_MS,
  formatTimecode,
  getChapterAtTime,
} from '@/lib/showcase/chapters';
import { InteractiveSceneState } from '@/lib/showcase/canvasPrimitives';
import { showcaseSound } from '@/lib/showcase/soundEngine';

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5] as const;
type PlaybackRate = (typeof PLAYBACK_RATES)[number];

const INITIAL_INTERACTIVE: InteractiveSceneState = {
  spotlightNodeId: null,
  selectedCodeBlock: null,
  layoutPulseNonce: 0,
  layoutPulseTimeMs: 0,
  simMode: 'fault-lifo',
  chaosActive: true,
};

export default function ShowcasePlayer() {
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [playbackRate, setPlaybackRate] = useState<PlaybackRate>(1);
  const [isLooping, setIsLooping] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [interactive, setInteractive] = useState<InteractiveSceneState>(INITIAL_INTERACTIVE);

  const [hoverTimeMs, setHoverTimeMs] = useState<number | null>(null);
  const [hoverPercent, setHoverPercent] = useState(0);

  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingRef = useRef(false);
  const prevChapterIndexRef = useRef(0);

  // Detect OS prefers-reduced-motion
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      setReducedMotion(mq.matches);
      if (mq.matches) {
        setIsPlaying(false);
      }
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  // Cleanup Web Audio on unmount
  useEffect(() => {
    return () => {
      showcaseSound.dispose();
    };
  }, []);

  // Master timeline clock (requestAnimationFrame with visibility delta clamping)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const rawDelta = now - lastTs;
      lastTs = now;
      const clampedDelta = Math.min(Math.max(rawDelta, 0), 50);

      if (!isScrubbingRef.current) {
        setCurrentTimeMs((prev) => {
          const next = prev + clampedDelta * playbackRate;
          if (next >= TOTAL_DURATION_MS) {
            if (isLooping) {
              return next % TOTAL_DURATION_MS;
            }
            setIsPlaying(false);
            return TOTAL_DURATION_MS;
          }
          return next;
        });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, playbackRate, isLooping]);

  const timelineState = useMemo(() => getChapterAtTime(currentTimeMs), [currentTimeMs]);
  const { chapter, chapterIndex, chapterProgress } = timelineState;

  // Trigger chapter transition chime on chapter change
  useEffect(() => {
    if (prevChapterIndexRef.current !== chapterIndex) {
      prevChapterIndexRef.current = chapterIndex;
      showcaseSound.playChapterTransition();
    }
  }, [chapterIndex]);

  const jumpToChapter = useCallback((idx: number) => {
    const safeIdx = Math.max(0, Math.min(idx, SHOWCASE_CHAPTERS.length - 1));
    const target = SHOWCASE_CHAPTERS[safeIdx];
    showcaseSound.playUiClick();
    setCurrentTimeMs(target.startMs + 20);
    setInteractive((prev) => ({
      ...prev,
      spotlightNodeId: null,
      selectedCodeBlock: null,
    }));
  }, []);

  const handleTogglePlay = useCallback(() => {
    showcaseSound.playUiClick();
    setIsPlaying((prev) => {
      if (!prev && currentTimeMs >= TOTAL_DURATION_MS - 120) {
        setCurrentTimeMs(0);
      }
      return !prev;
    });
  }, [currentTimeMs]);

  const handleReplay = useCallback(() => {
    showcaseSound.playUiClick();
    setCurrentTimeMs(0);
    setInteractive(INITIAL_INTERACTIVE);
    setIsPlaying(true);
  }, []);

  const handleToggleAudio = useCallback(() => {
    setAudioEnabled((prev) => {
      const next = !prev;
      showcaseSound.setEnabled(next);
      return next;
    });
  }, []);

  const handleCycleSpeed = useCallback(() => {
    showcaseSound.playUiClick();
    setPlaybackRate((prev) => {
      const idx = PLAYBACK_RATES.indexOf(prev);
      return PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    });
  }, []);

  const handleJumpWithinChapter = useCallback(
    (localProgress: number) => {
      const clamped = Math.max(0, Math.min(1, localProgress));
      setCurrentTimeMs(chapter.startMs + chapter.durationMs * clamped);
      setIsPlaying(true);
    },
    [chapter]
  );

  // Scrubber pointer math
  const computeScrubTime = useCallback((clientX: number): { timeMs: number; pct: number } => {
    const el = scrubberRef.current;
    if (!el) return { timeMs: 0, pct: 0 };
    const rect = el.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return { timeMs: pct * TOTAL_DURATION_MS, pct };
  }, []);

  const handleScrubPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      isScrubbingRef.current = true;
      const { timeMs } = computeScrubTime(e.clientX);
      setCurrentTimeMs(timeMs);
    },
    [computeScrubTime]
  );

  const handleScrubPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const { timeMs, pct } = computeScrubTime(e.clientX);
      setHoverTimeMs(timeMs);
      setHoverPercent(pct * 100);
      if (isScrubbingRef.current) {
        setCurrentTimeMs(timeMs);
      }
    },
    [computeScrubTime]
  );

  const handleScrubPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (isScrubbingRef.current) {
      isScrubbingRef.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture was already released
      }
    }
  }, []);

  // Keyboard shortcuts: Space, ArrowLeft, ArrowRight, M, R
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        jumpToChapter(Math.max(0, chapterIndex - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        jumpToChapter(Math.min(SHOWCASE_CHAPTERS.length - 1, chapterIndex + 1));
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        handleToggleAudio();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleReplay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chapterIndex, handleReplay, handleToggleAudio, handleTogglePlay, jumpToChapter]);

  const hoverChapter = hoverTimeMs !== null ? getChapterAtTime(hoverTimeMs).chapter : null;
  const globalPercent = (currentTimeMs / TOTAL_DURATION_MS) * 100;

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-slate-950 text-slate-100 overflow-x-hidden lg:overflow-hidden">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-14 px-6 flex items-center justify-between gap-8 border-b border-slate-800/90 bg-slate-950/95 shrink-0 z-30">
        {/* Zone 1: Single text element wordmark */}
        <Link
          href="/"
          className="text-base font-bold tracking-tight text-slate-100 hover:text-blue-400 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
        >
          Seata Saga Designer
        </Link>

        {/* Zone 2: 5 clean single-line navigation links */}
        <nav
          aria-label="動畫章節快速導覽"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400"
        >
          <button
            type="button"
            onClick={() => jumpToChapter(0)}
            className={`py-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer hover:text-slate-100 ${
              chapterIndex === 0 ? 'text-blue-400' : ''
            }`}
          >
            專案全景
          </button>
          <button
            type="button"
            onClick={() => jumpToChapter(1)}
            className={`py-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer hover:text-slate-100 ${
              chapterIndex >= 1 && chapterIndex <= 3 ? 'text-blue-400' : ''
            }`}
          >
            視覺建模
          </button>
          <button
            type="button"
            onClick={() => jumpToChapter(4)}
            className={`py-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer hover:text-slate-100 ${
              chapterIndex === 4 || chapterIndex === 5 ? 'text-blue-400' : ''
            }`}
          >
            模擬與補償
          </button>
          <button
            type="button"
            onClick={() => jumpToChapter(6)}
            className={`py-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer hover:text-slate-100 ${
              chapterIndex >= 6 ? 'text-blue-400' : ''
            }`}
          >
            純碼匯出
          </button>
          <Link
            href="/docs"
            className="py-4 transition-colors whitespace-nowrap shrink-0 hover:text-slate-100"
          >
            說明文件
          </Link>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
          >
            <span>開啟設計器</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </header>

      {/* Main Two-Zone Showcase Workspace */}
      <main className="flex-1 min-h-0 max-w-[1600px] w-full mx-auto px-5 py-4 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Stage (~67% / 8 cols): Real-time Code-Rendered Canvas 2D */}
        <section
          aria-label="即時渲染動畫舞台"
          className="lg:col-span-8 flex flex-col min-h-[420px] lg:min-h-0"
        >
          <ShowcaseCanvas
            chapterIndex={chapterIndex}
            chapterProgress={chapterProgress}
            isPlaying={isPlaying}
            reducedMotion={reducedMotion}
            interactive={interactive}
            onUpdateInteractive={setInteractive}
            onJumpToChapterProgress={handleJumpWithinChapter}
          />
          <div className="mt-2.5 px-1 flex items-center justify-between gap-4 text-xs text-slate-400">
            <p className="truncate">{chapter.interactiveHint}</p>
            <p className="hidden sm:block font-mono text-[11px] text-slate-500 whitespace-nowrap shrink-0">
              快捷鍵：Space 播放 · ←/→ 章節 · M 音效 · R 重播
            </p>
          </div>
        </section>

        {/* Right Concept & Chapter Deck (~33% / 4 cols) */}
        <aside
          aria-label="章節解說與目錄"
          className="lg:col-span-4 flex flex-col min-h-0 rounded-xl border border-slate-800 bg-slate-900/75 overflow-hidden"
        >
          {/* Current Chapter Editorial Narrative */}
          <div className="p-5 border-b border-slate-800 shrink-0">
            <AnimatePresence mode="wait">
              <motion.div
                key={chapter.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="flex items-center gap-2 text-xs font-mono text-slate-400 tabular-nums">
                  <span className="text-blue-400 font-semibold">
                    第 {chapter.numberLabel} / 08 章
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{chapter.docSectionLabel}</span>
                </div>

                <h1 className="mt-2 text-xl font-bold tracking-tight text-slate-50 leading-snug [text-wrap:balance]">
                  {chapter.title}
                </h1>
                <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
                  {chapter.summary}
                </p>

                {/* Real Quantitative Metrics — clean hairline grid, tabular-nums */}
                <div className="mt-4 pt-4 border-t border-slate-800 grid grid-cols-3 gap-3">
                  {chapter.metrics.map((m) => (
                    <div key={m.label}>
                      <div className="font-mono text-lg font-semibold text-blue-400 tabular-nums">
                        {m.value}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400 leading-tight">
                        {m.label}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Concise Key Technical Highlights */}
                <ul className="mt-4 pt-3.5 border-t border-slate-800/80 space-y-2 text-xs text-slate-300 leading-relaxed">
                  {chapter.highlights.map((item, i) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums pt-0.5 shrink-0">
                        0{i + 1}
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                {chapterIndex === SHOWCASE_CHAPTERS.length - 1 && (
                  <div className="mt-4 pt-3.5 border-t border-slate-800 flex items-center gap-3">
                    <Link
                      href="/"
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <span>進入設計器</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      href="/docs"
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 border border-slate-700 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>閱讀 12 章文件</span>
                    </Link>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Interactive 8-Chapter Index List */}
          <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3">
            <div className="px-2 pb-2 flex items-center justify-between text-xs text-slate-400">
              <span className="font-medium">章節目錄</span>
              <span className="font-mono tabular-nums">
                總片長 {formatTimecode(TOTAL_DURATION_MS)}
              </span>
            </div>
            <div className="space-y-1">
              {SHOWCASE_CHAPTERS.map((ch) => {
                const isActive = ch.index === chapterIndex;
                const isPast = ch.index < chapterIndex;
                const fillPct = isActive ? chapterProgress * 100 : isPast ? 100 : 0;

                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => jumpToChapter(ch.index)}
                    aria-current={isActive ? 'step' : undefined}
                    className={`w-full text-left px-3 py-2 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                      isActive
                        ? 'bg-slate-800/90 text-slate-50'
                        : 'text-slate-400 hover:bg-slate-800/45 hover:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`font-mono text-xs tabular-nums shrink-0 ${
                            isActive ? 'text-blue-400 font-semibold' : 'text-slate-500'
                          }`}
                        >
                          {ch.numberLabel}
                        </span>
                        <span className="text-xs font-medium truncate">{ch.shortTitle}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                        {formatTimecode(ch.durationMs)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-0.5 w-full bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-colors ${
                          isActive ? 'bg-blue-500' : 'bg-slate-600'
                        }`}
                        style={{ width: `${fillPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </main>

      {/* Bottom Theater Transport Deck */}
      <footer className="border-t border-slate-800 bg-slate-900/90 px-5 py-3 shrink-0 z-20">
        <div className="max-w-[1600px] mx-auto flex flex-col gap-2.5">
          {/* Interactive Segmented Scrubber */}
          <div className="relative pt-1">
            {hoverChapter && (
              <div
                className="pointer-events-none absolute -top-8 -translate-x-1/2 px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-[11px] text-slate-100 whitespace-nowrap font-medium shadow-md"
                style={{ left: `${Math.max(8, Math.min(92, hoverPercent))}%` }}
              >
                <span className="font-mono text-blue-400 mr-1.5 tabular-nums">
                  {hoverChapter.numberLabel}
                </span>
                <span>{hoverChapter.shortTitle}</span>
                <span className="font-mono text-slate-400 ml-1.5 tabular-nums">
                  {formatTimecode(hoverTimeMs ?? 0)}
                </span>
              </div>
            )}

            <div
              ref={scrubberRef}
              role="slider"
              tabIndex={0}
              aria-label="動畫時間軸進度"
              aria-valuemin={0}
              aria-valuemax={Math.floor(TOTAL_DURATION_MS / 1000)}
              aria-valuenow={Math.floor(currentTimeMs / 1000)}
              onPointerDown={handleScrubPointerDown}
              onPointerMove={handleScrubPointerMove}
              onPointerUp={handleScrubPointerUp}
              onPointerLeave={() => setHoverTimeMs(null)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') {
                  setCurrentTimeMs((t) => Math.min(TOTAL_DURATION_MS, t + 3000));
                } else if (e.key === 'ArrowLeft') {
                  setCurrentTimeMs((t) => Math.max(0, t - 3000));
                }
              }}
              className="relative h-5 flex items-center cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
            >
              {/* Track background */}
              <div className="relative w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-500"
                  style={{ width: `${globalPercent}%` }}
                />
                {/* Chapter divider ticks */}
                {SHOWCASE_CHAPTERS.slice(1).map((ch) => (
                  <span
                    key={ch.id}
                    aria-hidden="true"
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-950"
                    style={{ left: `${(ch.startMs / TOTAL_DURATION_MS) * 100}%` }}
                  />
                ))}
              </div>

              {/* Scrubber thumb */}
              <span
                aria-hidden="true"
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-blue-400 border-2 border-slate-950 shadow transition-transform group-hover:scale-115"
                style={{ left: `${globalPercent}%` }}
              />
            </div>
          </div>

          {/* Transport Controls Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Left controls: Playback & Chapter Navigation */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? '暫停' : '播放'}</span>
              </button>

              <button
                type="button"
                onClick={() => jumpToChapter(chapterIndex - 1)}
                disabled={chapterIndex === 0}
                aria-label="上一章"
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SkipBack className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">上一章</span>
              </button>

              <button
                type="button"
                onClick={() => jumpToChapter(chapterIndex + 1)}
                disabled={chapterIndex === SHOWCASE_CHAPTERS.length - 1}
                aria-label="下一章"
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="hidden sm:inline">下一章</span>
                <SkipForward className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handleReplay}
                aria-label="從頭重播"
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">重播</span>
              </button>

              <div className="ml-2 text-xs font-mono text-slate-400 tabular-nums whitespace-nowrap">
                <span className="text-slate-100">{formatTimecode(currentTimeMs)}</span>
                <span className="mx-1 text-slate-600">/</span>
                <span>{formatTimecode(TOTAL_DURATION_MS)}</span>
              </div>
            </div>

            {/* Right controls: Speed, Loop, Procedural Web Audio */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCycleSpeed}
                aria-label="切換播放倍速"
                className="px-3 py-2 text-xs font-mono font-medium text-slate-200 hover:bg-slate-800 border border-slate-800 rounded-lg transition-colors tabular-nums whitespace-nowrap shrink-0 cursor-pointer"
              >
                {playbackRate.toFixed(2).replace(/\.00$/, '.0')}x
              </button>

              <button
                type="button"
                onClick={() => {
                  showcaseSound.playUiClick();
                  setIsLooping((prev) => !prev);
                }}
                aria-pressed={isLooping}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isLooping
                    ? 'bg-slate-800 text-blue-400 border-slate-700'
                    : 'text-slate-400 border-slate-800 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>循環</span>
              </button>

              <button
                type="button"
                onClick={handleToggleAudio}
                aria-pressed={audioEnabled}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  audioEnabled
                    ? 'bg-blue-600/20 text-blue-300 border-blue-500/50 hover:bg-blue-600/30'
                    : 'text-slate-300 border-slate-800 hover:text-white hover:bg-slate-800'
                }`}
              >
                {audioEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span>{audioEnabled ? '音效開啟' : '音效靜音'}</span>
              </button>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
