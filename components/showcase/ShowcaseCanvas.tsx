'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, ShieldAlert, Shuffle, Sparkles, Zap } from 'lucide-react';
import {
  CanvasHitbox,
  InteractiveSceneState,
  SceneRenderContext,
  drawBlueprintBackground,
} from '@/lib/showcase/canvasPrimitives';
import {
  renderCanvasStatesScene,
  renderOverviewScene,
  renderSplitSyncScene,
  renderSubMachineLayoutScene,
} from '@/lib/showcase/scenesPart1';
import {
  renderCodegenIrScene,
  renderDeploymentScene,
  renderLifoSimulationScene,
  renderProjectSimScene,
} from '@/lib/showcase/scenesPart2';
import { showcaseSound } from '@/lib/showcase/soundEngine';

const SCENE_RENDERERS: Array<(ctx: SceneRenderContext) => void> = [
  renderOverviewScene,
  renderCanvasStatesScene,
  renderSplitSyncScene,
  renderSubMachineLayoutScene,
  renderLifoSimulationScene,
  renderProjectSimScene,
  renderCodegenIrScene,
  renderDeploymentScene,
];

interface ShowcaseCanvasProps {
  chapterIndex: number;
  chapterProgress: number;
  isPlaying: boolean;
  reducedMotion: boolean;
  interactive: InteractiveSceneState;
  onUpdateInteractive: (updater: (prev: InteractiveSceneState) => InteractiveSceneState) => void;
  onJumpToChapterProgress?: (progress: number) => void;
}

export default function ShowcaseCanvas({
  chapterIndex,
  chapterProgress,
  isPlaying,
  reducedMotion,
  interactive,
  onUpdateInteractive,
  onJumpToChapterProgress,
}: ShowcaseCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 920, height: 540 });
  const pointerRef = useRef<{ x: number; y: number; inside: boolean; hoveredId: string | null }>({
    x: -1000,
    y: -1000,
    inside: false,
    hoveredId: null,
  });
  const hitboxesRef = useRef<CanvasHitbox[]>([]);
  const firedCuesRef = useRef<Set<string>>(new Set());
  const prevChapterRef = useRef<number>(chapterIndex);
  const prevProgressRef = useRef<number>(chapterProgress);
  const [cursorPointer, setCursorPointer] = useState(false);

  // Keep latest props in refs so the render loop doesn't tear down on every progress tick
  const latestPropsRef = useRef({
    chapterIndex,
    chapterProgress,
    isPlaying,
    reducedMotion,
    interactive,
  });

  useEffect(() => {
    latestPropsRef.current = {
      chapterIndex,
      chapterProgress,
      isPlaying,
      reducedMotion,
      interactive,
    };
  }, [chapterIndex, chapterProgress, isPlaying, reducedMotion, interactive]);

  // Reset fired audio cue cache when chapter changes or scrubs backwards
  useEffect(() => {
    if (
      prevChapterRef.current !== chapterIndex ||
      chapterProgress < prevProgressRef.current - 0.05
    ) {
      firedCuesRef.current.clear();
    }
    prevChapterRef.current = chapterIndex;
    prevProgressRef.current = chapterProgress;
  }, [chapterIndex, chapterProgress]);

  // Observe container resize for crisp high-DPI rendering
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(320, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      sizeRef.current = { width, height };
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    window.addEventListener('resize', updateSize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  // Main 60fps Canvas 2D render loop
  useEffect(() => {
    let rafId = 0;

    const renderFrame = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const { width, height } = sizeRef.current;
          const dpr = canvas.width / Math.max(1, width);
          const props = latestPropsRef.current;

          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          drawBlueprintBackground(ctx, width, height, now, props.reducedMotion);

          const hitboxes: CanvasHitbox[] = [];
          const emitCue: SceneRenderContext['emitCue'] = (cue, key, arg) => {
            if (!props.isPlaying) return;
            if (firedCuesRef.current.has(key)) return;
            firedCuesRef.current.add(key);
            if (cue === 'pulse') showcaseSound.playPulse(arg ?? 0);
            else if (cue === 'fault') showcaseSound.playFault();
            else if (cue === 'compensate') showcaseSound.playCompensate(arg ?? 0);
            else if (cue === 'pass') showcaseSound.playPassTick(arg ?? 0);
          };

          const renderer = SCENE_RENDERERS[props.chapterIndex] ?? renderOverviewScene;
          renderer({
            ctx,
            width,
            height,
            progress: props.chapterProgress,
            timeMs: now,
            reducedMotion: props.reducedMotion,
            pointer: pointerRef.current,
            interactive: props.interactive,
            hitboxes,
            emitCue,
          });

          hitboxesRef.current = hitboxes;
          ctx.restore();
        }
      }
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const hitTest = useCallback((clientX: number, clientY: number): CanvasHitbox | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    pointerRef.current.x = x;
    pointerRef.current.y = y;
    pointerRef.current.inside = true;

    const boxes = hitboxesRef.current;
    for (let i = boxes.length - 1; i >= 0; i--) {
      const b = boxes[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        return b;
      }
    }
    return null;
  }, []);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const hit = hitTest(e.clientX, e.clientY);
      const nextId = hit ? hit.id : null;
      if (pointerRef.current.hoveredId !== nextId) {
        pointerRef.current.hoveredId = nextId;
        setCursorPointer(Boolean(hit));
      }
    },
    [hitTest]
  );

  const handlePointerLeave = useCallback(() => {
    pointerRef.current.inside = false;
    pointerRef.current.hoveredId = null;
    setCursorPointer(false);
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const hit = hitTest(e.clientX, e.clientY);
      if (!hit) return;

      if (chapterIndex === 1 && hit.kind === 'node') {
        showcaseSound.playUiClick();
        onUpdateInteractive((prev) => ({
          ...prev,
          spotlightNodeId: prev.spotlightNodeId === hit.id ? null : hit.id,
        }));
      } else if (chapterIndex === 2 && hit.kind === 'code-line') {
        const idx = Number(hit.id.replace('code-', ''));
        if (!Number.isNaN(idx)) {
          showcaseSound.playPulse(idx);
          onUpdateInteractive((prev) => ({
            ...prev,
            selectedCodeBlock: idx,
          }));
        }
      }
    },
    [chapterIndex, hitTest, onUpdateInteractive]
  );

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full min-h-[380px] rounded-xl overflow-hidden border border-slate-800 bg-slate-950 select-none"
    >
      <canvas
        ref={canvasRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onPointerDown={handlePointerDown}
        className={`block w-full h-full ${cursorPointer ? 'cursor-pointer' : 'cursor-default'}`}
        aria-label="Seata Saga 程式碼即時渲染互動動畫畫布"
      />

      {/* Chapter-specific interactive stage controls (only rendered when functional for that scene) */}
      <div className="absolute bottom-3.5 right-4 flex items-center gap-2 z-10">
        {chapterIndex === 1 && interactive.spotlightNodeId && (
          <button
            type="button"
            onClick={() => {
              showcaseSound.playUiClick();
              onUpdateInteractive((prev) => ({ ...prev, spotlightNodeId: null }));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <RotateCcw className="w-3.5 h-3.5 text-blue-400" />
            <span>恢復自動聚焦</span>
          </button>
        )}

        {chapterIndex === 2 && interactive.selectedCodeBlock !== null && (
          <button
            type="button"
            onClick={() => {
              showcaseSound.playUiClick();
              onUpdateInteractive((prev) => ({ ...prev, selectedCodeBlock: null }));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
            <span>恢復自動掃描</span>
          </button>
        )}

        {chapterIndex === 3 && (
          <button
            type="button"
            onClick={() => {
              showcaseSound.playUiClick();
              onUpdateInteractive((prev) => ({
                ...prev,
                layoutPulseNonce: prev.layoutPulseNonce + 1,
                layoutPulseTimeMs: performance.now(),
              }));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <Shuffle className="w-3.5 h-3.5 text-blue-400" />
            <span>重播五層語意排版</span>
          </button>
        )}

        {chapterIndex === 4 && (
          <div className="flex items-center p-0.5 bg-slate-900/95 border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => {
                showcaseSound.playUiClick();
                onUpdateInteractive((prev) => ({ ...prev, simMode: 'fault-lifo' }));
                onJumpToChapterProgress?.(0.02);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                interactive.simMode === 'fault-lifo'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>故障與 LIFO 補償</span>
            </button>
            <button
              type="button"
              onClick={() => {
                showcaseSound.playUiClick();
                onUpdateInteractive((prev) => ({ ...prev, simMode: 'happy-path' }));
                onJumpToChapterProgress?.(0.02);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                interactive.simMode === 'happy-path'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>正向成功提交</span>
            </button>
          </div>
        )}

        {chapterIndex === 5 && (
          <button
            type="button"
            onClick={() => {
              showcaseSound.playUiClick();
              onUpdateInteractive((prev) => ({ ...prev, chaosActive: !prev.chaosActive }));
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              interactive.chaosActive
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 hover:bg-amber-500/30'
                : 'bg-slate-900/90 text-slate-200 border-slate-700 hover:bg-slate-800'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{interactive.chaosActive ? '關閉 Chaos 注入' : '開啟 Chaos 注入'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
