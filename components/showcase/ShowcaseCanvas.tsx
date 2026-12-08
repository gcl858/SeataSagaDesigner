'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  GitCompare,
  Layers,
  Radio,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Zap,
} from 'lucide-react';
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
import {
  renderPsDebugDockScene,
  renderPsDiscoveryScene,
  renderPsEntryGatewayScene,
  renderPsMockChaosScene,
} from '@/lib/showcase/projectSimScenesPart1';
import {
  renderPsAuditFourEyesScene,
  renderPsCodegenExportScene,
  renderPsDiagnosticsLiveScene,
  renderPsScenariosE2eScene,
} from '@/lib/showcase/projectSimScenesPart2';
import { showcaseSound } from '@/lib/showcase/soundEngine';

export type ShowcaseTrack = 'full-project' | 'project-sim';

const FULL_PROJECT_RENDERERS: Array<(ctx: SceneRenderContext) => void> = [
  renderOverviewScene,
  renderCanvasStatesScene,
  renderSplitSyncScene,
  renderSubMachineLayoutScene,
  renderLifoSimulationScene,
  renderProjectSimScene,
  renderCodegenIrScene,
  renderDeploymentScene,
];

const PROJECT_SIM_RENDERERS: Array<(ctx: SceneRenderContext) => void> = [
  renderPsDiscoveryScene,
  renderPsEntryGatewayScene,
  renderPsDebugDockScene,
  renderPsMockChaosScene,
  renderPsScenariosE2eScene,
  renderPsAuditFourEyesScene,
  renderPsDiagnosticsLiveScene,
  renderPsCodegenExportScene,
];

interface ShowcaseCanvasProps {
  track: ShowcaseTrack;
  chapterIndex: number;
  chapterProgress: number;
  isPlaying: boolean;
  reducedMotion: boolean;
  interactive: InteractiveSceneState;
  onUpdateInteractive: (updater: (prev: InteractiveSceneState) => InteractiveSceneState) => void;
  onJumpToChapterProgress?: (progress: number) => void;
}

export default function ShowcaseCanvas({
  track,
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
  const prevTrackRef = useRef<ShowcaseTrack>(track);
  const prevChapterRef = useRef<number>(chapterIndex);
  const prevProgressRef = useRef<number>(chapterProgress);
  const [cursorPointer, setCursorPointer] = useState(false);

  const latestPropsRef = useRef({
    track,
    chapterIndex,
    chapterProgress,
    isPlaying,
    reducedMotion,
    interactive,
  });

  useEffect(() => {
    latestPropsRef.current = {
      track,
      chapterIndex,
      chapterProgress,
      isPlaying,
      reducedMotion,
      interactive,
    };
  }, [track, chapterIndex, chapterProgress, isPlaying, reducedMotion, interactive]);

  useEffect(() => {
    if (
      prevTrackRef.current !== track ||
      prevChapterRef.current !== chapterIndex ||
      chapterProgress < prevProgressRef.current - 0.05
    ) {
      firedCuesRef.current.clear();
    }
    prevTrackRef.current = track;
    prevChapterRef.current = chapterIndex;
    prevProgressRef.current = chapterProgress;
  }, [track, chapterIndex, chapterProgress]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let resizeRafId = 0;

    const applySize = () => {
      resizeRafId = 0;
      const rect = container.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(320, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextPixelW = Math.floor(width * dpr);
      const nextPixelH = Math.floor(height * dpr);

      if (
        sizeRef.current.width === width &&
        sizeRef.current.height === height &&
        canvas.width === nextPixelW &&
        canvas.height === nextPixelH
      ) {
        return;
      }

      sizeRef.current = { width, height };
      canvas.width = nextPixelW;
      canvas.height = nextPixelH;
    };

    const scheduleSize = () => {
      if (resizeRafId !== 0) return;
      resizeRafId = window.requestAnimationFrame(applySize);
    };

    applySize();
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleSize) : null;
    observer?.observe(container);
    window.addEventListener('resize', scheduleSize);
    return () => {
      if (resizeRafId !== 0) {
        window.cancelAnimationFrame(resizeRafId);
      }
      observer?.disconnect();
      window.removeEventListener('resize', scheduleSize);
    };
  }, []);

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

          const renderers =
            props.track === 'project-sim' ? PROJECT_SIM_RENDERERS : FULL_PROJECT_RENDERERS;
          const renderer = renderers[props.chapterIndex] ?? renderers[0];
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

      if (track === 'full-project') {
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
      } else if (track === 'project-sim') {
        if (chapterIndex === 2 && hit.id.startsWith('ps-step-')) {
          const idx = Number(hit.id.replace('ps-step-', ''));
          if (!Number.isNaN(idx)) {
            showcaseSound.playPulse(idx);
            onUpdateInteractive((prev) => ({
              ...prev,
              psSelectedStep: idx,
            }));
          }
        }
      }
    },
    [track, chapterIndex, hitTest, onUpdateInteractive]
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
        className={`absolute inset-0 block w-full h-full ${cursorPointer ? 'cursor-pointer' : 'cursor-default'}`}
        aria-label="Seata Saga 程式碼即時渲染互動動畫畫布"
      />

      {/* Chapter-specific interactive stage controls */}
      <div className="absolute bottom-3.5 right-4 flex items-center gap-2 z-10">
        {track === 'full-project' && chapterIndex === 1 && interactive.spotlightNodeId && (
          <button
            type="button"
            onClick={() => {
              showcaseSound.playUiClick();
              onUpdateInteractive((prev) => ({ ...prev, spotlightNodeId: null }));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-blue-400" />
            <span>恢復自動聚焦</span>
          </button>
        )}

        {track === 'full-project' && chapterIndex === 2 && interactive.selectedCodeBlock !== null && (
          <button
            type="button"
            onClick={() => {
              showcaseSound.playUiClick();
              onUpdateInteractive((prev) => ({ ...prev, selectedCodeBlock: null }));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
            <span>恢復自動掃描</span>
          </button>
        )}

        {track === 'full-project' && chapterIndex === 3 && (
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Shuffle className="w-3.5 h-3.5 text-blue-400" />
            <span>重播五層語意排版</span>
          </button>
        )}

        {track === 'full-project' && chapterIndex === 4 && (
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

        {track === 'full-project' && chapterIndex === 5 && (
          <button
            type="button"
            onClick={() => {
              showcaseSound.playUiClick();
              onUpdateInteractive((prev) => ({ ...prev, chaosActive: !prev.chaosActive }));
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              interactive.chaosActive
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 hover:bg-amber-500/30'
                : 'bg-slate-900/90 text-slate-200 border-slate-700 hover:bg-slate-800'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{interactive.chaosActive ? '關閉 Chaos 注入' : '開啟 Chaos 注入'}</span>
          </button>
        )}

        {/* --- Project Simulator Deep-Dive Track Interactive Controls --- */}
        {track === 'project-sim' && chapterIndex === 1 && (
          <div className="flex items-center p-0.5 bg-slate-900/95 border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => {
                showcaseSound.playUiClick();
                onUpdateInteractive((prev) => ({ ...prev, psCrashInject: false }));
                onJumpToChapterProgress?.(0.04);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !interactive.psCrashInject
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>A1 正向繳款</span>
            </button>
            <button
              type="button"
              onClick={() => {
                showcaseSound.playUiClick();
                onUpdateInteractive((prev) => ({ ...prev, psCrashInject: true }));
                onJumpToChapterProgress?.(0.04);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                interactive.psCrashInject
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Crash 故障注入</span>
            </button>
          </div>
        )}

        {track === 'project-sim' && chapterIndex === 2 && interactive.psSelectedStep !== null && (
          <button
            type="button"
            onClick={() => {
              showcaseSound.playUiClick();
              onUpdateInteractive((prev) => ({ ...prev, psSelectedStep: null }));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-blue-400" />
            <span>恢復自動步進</span>
          </button>
        )}

        {track === 'project-sim' && chapterIndex === 3 && (
          <div className="flex items-center p-0.5 bg-slate-900/95 border border-slate-800 rounded-lg">
            {(
              [
                { id: 'stable', label: '穩定回應', activeCls: 'bg-emerald-600 text-white' },
                { id: 'delay', label: '延遲 +800ms', activeCls: 'bg-amber-600 text-white' },
                { id: 'fault-500', label: '500 / 逾時', activeCls: 'bg-rose-600 text-white' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  showcaseSound.playUiClick();
                  onUpdateInteractive((prev) => ({ ...prev, psChaosMode: opt.id }));
                }}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  interactive.psChaosMode === opt.id
                    ? opt.activeCls
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {track === 'project-sim' && chapterIndex === 4 && (
          <div className="flex items-center p-0.5 bg-slate-900/95 border border-slate-800 rounded-lg">
            {(
              [
                { id: 'ALL', label: '全部 21' },
                { id: 'A', label: 'A 繳款' },
                { id: 'U', label: 'U 逾時' },
                { id: 'B', label: 'B 取消' },
                { id: 'CDE', label: 'C–E 驗證' },
              ] as const
            ).map((grp) => (
              <button
                key={grp.id}
                type="button"
                onClick={() => {
                  showcaseSound.playUiClick();
                  onUpdateInteractive((prev) => ({ ...prev, psScenarioGroup: grp.id }));
                }}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  interactive.psScenarioGroup === grp.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {grp.label}
              </button>
            ))}
          </div>
        )}

        {track === 'project-sim' && chapterIndex === 5 && (
          <button
            type="button"
            onClick={() => {
              showcaseSound.playUiClick();
              onUpdateInteractive((prev) => ({
                ...prev,
                psFourEyesNonce: prev.psFourEyesNonce + 1,
                psFourEyesTimeMs: performance.now(),
              }));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>重播四眼攔截演練</span>
          </button>
        )}

        {track === 'project-sim' && chapterIndex === 6 && (
          <button
            type="button"
            onClick={() => {
              showcaseSound.playUiClick();
              onUpdateInteractive((prev) => ({
                ...prev,
                psLivePortsActive: !prev.psLivePortsActive,
              }));
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              interactive.psLivePortsActive
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50 hover:bg-emerald-500/30'
                : 'bg-slate-900/90 text-slate-200 border-slate-700 hover:bg-slate-800'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>
              {interactive.psLivePortsActive ? '本機實機監聽中 (:8080/:8091)' : '切換本機實機監聽'}
            </span>
          </button>
        )}

        {track === 'project-sim' && chapterIndex === 7 && (
          <div className="flex items-center p-0.5 bg-slate-900/95 border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => {
                showcaseSound.playUiClick();
                onUpdateInteractive((prev) => ({ ...prev, psExportView: 'full-stack' }));
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                interactive.psExportView === 'full-stack'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>完整多模組專案</span>
            </button>
            <button
              type="button"
              onClick={() => {
                showcaseSound.playUiClick();
                onUpdateInteractive((prev) => ({ ...prev, psExportView: 'feature-diff' }));
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                interactive.psExportView === 'feature-diff'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span>Feature 增量合併 Diff</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
