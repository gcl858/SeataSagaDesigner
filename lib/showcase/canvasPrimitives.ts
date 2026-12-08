export const PALETTE = {
  bg: '#070C17',
  bgMid: '#0B1222',
  surface: '#0F172A',
  surfaceRaised: '#152036',
  border: 'rgba(148, 163, 184, 0.16)',
  borderStrong: 'rgba(148, 163, 184, 0.34)',
  gridMinor: 'rgba(148, 163, 184, 0.045)',
  gridMajor: 'rgba(148, 163, 184, 0.09)',
  gridCross: 'rgba(148, 163, 184, 0.18)',
  textPrimary: '#F1F5F9',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  cobalt: '#3B82F6',
  cobaltBright: '#60A5FA',
  cobaltSoft: 'rgba(59, 130, 246, 0.16)',
  emerald: '#10B981',
  emeraldBright: '#34D399',
  emeraldSoft: 'rgba(16, 185, 129, 0.16)',
  amber: '#F59E0B',
  amberBright: '#FBBF24',
  amberSoft: 'rgba(245, 158, 11, 0.16)',
  rose: '#F43F5E',
  roseBright: '#FB7185',
  roseSoft: 'rgba(244, 63, 94, 0.16)',
  indigo: '#818CF8',
  cyan: '#38BDF8',
} as const;

export interface CanvasHitbox {
  id: string;
  kind: 'node' | 'code-line' | 'pillar' | 'module';
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
}

export interface CanvasPointerState {
  x: number;
  y: number;
  inside: boolean;
  hoveredId: string | null;
}

export interface InteractiveSceneState {
  /** Chapter 2 (suite): user-selected spotlight node id (null = auto choreography) */
  spotlightNodeId: string | null;
  /** Chapter 3 (suite): user-selected code block index (null = auto choreography) */
  selectedCodeBlock: number | null;
  /** Chapter 4 (suite): increment to re-trigger scramble -> 5-layer layout spring */
  layoutPulseNonce: number;
  layoutPulseTimeMs: number;
  /** Chapter 5 (suite): fault + LIFO compensation vs happy commit path */
  simMode: 'fault-lifo' | 'happy-path';
  /** Chapter 6 (suite): toggle chaos fault injection waveform */
  chaosActive: boolean;

  // --- Project Simulator Deep-Dive Track interactive states ---
  /** PS Ch 2: A1 happy path vs Crash fault injection */
  psCrashInject: boolean;
  /** PS Ch 3: clicked debug timeline step index (null = auto) */
  psSelectedStep: number | null;
  /** PS Ch 4: Mock Server Chaos mode */
  psChaosMode: 'stable' | 'delay' | 'fault-500';
  /** PS Ch 5: E2E scenario group filter */
  psScenarioGroup: 'ALL' | 'A' | 'U' | 'B' | 'CDE';
  /** PS Ch 6: Four-Eyes self-approval block replay trigger */
  psFourEyesNonce: number;
  psFourEyesTimeMs: number;
  /** PS Ch 7: Live local HTTP ports (:8080/:8091) vs browser-only mode */
  psLivePortsActive: boolean;
  /** PS Ch 8: Codegen export packaging view */
  psExportView: 'full-stack' | 'feature-diff';
}

export interface SceneRenderContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  /** Normalized progress within current chapter [0, 1] */
  progress: number;
  /** Global animation clock in ms (continuous even when paused if desired, or tied to timeline) */
  timeMs: number;
  /** Reduced motion flag */
  reducedMotion: boolean;
  pointer: CanvasPointerState;
  interactive: InteractiveSceneState;
  hitboxes: CanvasHitbox[];
  emitCue: (cue: 'pulse' | 'fault' | 'compensate' | 'pass', key: string, arg?: number) => void;
}

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function segment(progress: number, start: number, end: number): number {
  if (end <= start) return progress >= end ? 1 : 0;
  return clamp01((progress - start) / (end - start));
}

export function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function easeOutBack(t: number): number {
  const c = clamp01(t);
  const c1 = 1.45;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

export function cubicBezierPoint(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  t: number
): { x: number; y: number } {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

export function cubicBezierTangent(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  t: number
): { x: number; y: number } {
  const u = 1 - t;
  return {
    x:
      3 * u * u * (p1.x - p0.x) +
      6 * u * t * (p2.x - p1.x) +
      3 * t * t * (p3.x - p2.x),
    y:
      3 * u * u * (p1.y - p0.y) +
      6 * u * t * (p2.y - p1.y) +
      3 * t * t * (p3.y - p2.y),
  };
}

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function drawBlueprintBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeMs: number,
  reducedMotion: boolean
): void {
  // Base deep blueprint slate
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural radial vignette (very measured, non-neon)
  const rad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.46,
    Math.min(width, height) * 0.08,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.78
  );
  rad.addColorStop(0, 'rgba(30, 58, 138, 0.14)');
  rad.addColorStop(0.55, 'rgba(15, 23, 42, 0.04)');
  rad.addColorStop(1, 'rgba(2, 6, 23, 0.45)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, width, height);

  // Minor grid (28px) & major drafting grid (112px)
  const minor = 28;
  const major = 112;
  const drift = reducedMotion ? 0 : (timeMs * 0.004) % minor;

  ctx.save();
  ctx.lineWidth = 1;

  ctx.strokeStyle = PALETTE.gridMinor;
  ctx.beginPath();
  for (let x = drift; x < width; x += minor) {
    const px = Math.round(x) + 0.5;
    ctx.moveTo(px, 0);
    ctx.lineTo(px, height);
  }
  for (let y = drift; y < height; y += minor) {
    const py = Math.round(y) + 0.5;
    ctx.moveTo(0, py);
    ctx.lineTo(width, py);
  }
  ctx.stroke();

  ctx.strokeStyle = PALETTE.gridMajor;
  ctx.beginPath();
  for (let x = major; x < width; x += major) {
    const px = Math.round(x) + 0.5;
    ctx.moveTo(px, 0);
    ctx.lineTo(px, height);
  }
  for (let y = major; y < height; y += major) {
    const py = Math.round(y) + 0.5;
    ctx.moveTo(0, py);
    ctx.lineTo(width, py);
  }
  ctx.stroke();

  // Subtle registration crosshairs at major intersections
  ctx.strokeStyle = PALETTE.gridCross;
  ctx.beginPath();
  for (let x = major; x < width; x += major) {
    for (let y = major; y < height; y += major) {
      ctx.moveTo(x - 3.5, y + 0.5);
      ctx.lineTo(x + 4.5, y + 0.5);
      ctx.moveTo(x + 0.5, y - 3.5);
      ctx.lineTo(x + 0.5, y + 4.5);
    }
  }
  ctx.stroke();

  // Subtle corner frame drafting ticks
  const m = 16;
  const tick = 10;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.beginPath();
  // Top-left
  ctx.moveTo(m, m + tick);
  ctx.lineTo(m, m);
  ctx.lineTo(m + tick, m);
  // Top-right
  ctx.moveTo(width - m - tick, m);
  ctx.lineTo(width - m, m);
  ctx.lineTo(width - m, m + tick);
  // Bottom-left
  ctx.moveTo(m, height - m - tick);
  ctx.lineTo(m, height - m);
  ctx.lineTo(m + tick, height - m);
  // Bottom-right
  ctx.moveTo(width - m - tick, height - m);
  ctx.lineTo(width - m, height - m);
  ctx.lineTo(width - m, height - m - tick);
  ctx.stroke();

  ctx.restore();
}

export function drawSceneCaption(
  ctx: CanvasRenderingContext2D,
  chapterNum: string,
  title: string,
  stageSubLabel: string
): void {
  ctx.save();
  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.fillStyle = PALETTE.cobaltBright;
  ctx.textBaseline = 'top';
  ctx.fillText(chapterNum, 28, 24);

  const numW = ctx.measureText(chapterNum).width;
  ctx.fillStyle = PALETTE.textMuted;
  ctx.fillText(' · ', 28 + numW, 24);

  const sepW = ctx.measureText(' · ').width;
  ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = PALETTE.textPrimary;
  ctx.fillText(title, 28 + numW + sepW, 23);

  ctx.font = '400 11.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = PALETTE.textSecondary;
  ctx.fillText(stageSubLabel, 28, 43);
  ctx.restore();
}

export interface SagaNodeDrawOptions {
  x: number;
  y: number;
  w: number;
  h: number;
  typeLabel: string;
  title: string;
  subtitle?: string;
  accentColor: string;
  alpha?: number;
  scale?: number;
  highlighted?: boolean;
  hovered?: boolean;
  pulsePhase?: number; // 0..1 expanding halo ring
  statusTag?: string;
  statusColor?: string;
}

export function drawSagaNode(
  ctx: CanvasRenderingContext2D,
  opts: SagaNodeDrawOptions
): void {
  const {
    x,
    y,
    w,
    h,
    typeLabel,
    title,
    subtitle,
    accentColor,
    alpha = 1,
    scale = 1,
    highlighted = false,
    hovered = false,
    pulsePhase,
    statusTag,
    statusColor,
  } = opts;

  if (alpha <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  const cx = x + w / 2;
  const cy = y + h / 2;
  if (scale !== 1) {
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);
  }

  // Optional radar locate ring
  if (pulsePhase !== undefined && pulsePhase > 0 && pulsePhase < 1) {
    const expand = pulsePhase * 16;
    ctx.save();
    ctx.globalAlpha = alpha * (1 - pulsePhase) * 0.7;
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2;
    roundRectPath(ctx, x - expand, y - expand, w + expand * 2, h + expand * 2, 10 + expand * 0.4);
    ctx.stroke();
    ctx.restore();
  }

  // Subtle focus halo when highlighted or hovered
  if (highlighted || hovered) {
    ctx.save();
    ctx.shadowColor = accentColor;
    ctx.shadowBlur = hovered ? 20 : 14;
    ctx.fillStyle = PALETTE.surfaceRaised;
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.restore();
  }

  // Main surface
  ctx.fillStyle = highlighted || hovered ? PALETTE.surfaceRaised : PALETTE.surface;
  roundRectPath(ctx, x, y, w, h, 8);
  ctx.fill();

  // Top hairline semantic accent bar (inside clip)
  ctx.save();
  roundRectPath(ctx, x, y, w, h, 8);
  ctx.clip();
  ctx.fillStyle = accentColor;
  ctx.fillRect(x, y, w, highlighted || hovered ? 2.5 : 2);
  ctx.restore();

  // Crisp 1px perimeter border
  ctx.strokeStyle = highlighted || hovered ? accentColor : PALETTE.borderStrong;
  ctx.lineWidth = highlighted || hovered ? 1.4 : 1;
  roundRectPath(ctx, x, y, w, h, 8);
  ctx.stroke();

  // Type label (top-left quiet monospace)
  ctx.font = '500 9.5px "JetBrains Mono", monospace';
  ctx.fillStyle = accentColor;
  ctx.textBaseline = 'top';
  ctx.fillText(typeLabel, x + 11, y + 8);

  // Optional right-aligned state text (dual-coded text, no pill enclosure)
  if (statusTag) {
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = statusColor ?? accentColor;
    const tw = ctx.measureText(statusTag).width;
    ctx.fillText(statusTag, x + w - 10 - tw, y + 8);
  }

  // Title
  ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = PALETTE.textPrimary;
  ctx.fillText(truncateCanvasText(ctx, title, w - 22), x + 11, y + 23);

  // Subtitle
  if (subtitle) {
    ctx.font = '400 10px "JetBrains Mono", monospace';
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(truncateCanvasText(ctx, subtitle, w - 22), x + 11, y + 40);
  }

  ctx.restore();
}

export function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

export interface FlowEdgeOptions {
  from: { x: number; y: number };
  to: { x: number; y: number };
  cp1?: { x: number; y: number };
  cp2?: { x: number; y: number };
  color: string;
  dashed?: boolean;
  alpha?: number;
  lineWidth?: number;
  drawProgress?: number; // 0..1 progressive reveal
  pulseT?: number | null; // 0..1 moving light photon along edge
  label?: string;
}

export function drawFlowEdge(
  ctx: CanvasRenderingContext2D,
  opts: FlowEdgeOptions
): void {
  const {
    from,
    to,
    color,
    dashed = false,
    alpha = 1,
    lineWidth = 1.6,
    drawProgress = 1,
    pulseT = null,
    label,
  } = opts;

  if (alpha <= 0.01 || drawProgress <= 0.005) return;

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const cp1 = opts.cp1 ?? { x: from.x + dx * 0.45, y: from.y + dy * 0.05 };
  const cp2 = opts.cp2 ?? { x: to.x - dx * 0.45, y: to.y - dy * 0.05 };

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  if (dashed) {
    ctx.setLineDash([5, 4]);
  }

  // Sample partial bezier up to drawProgress
  const steps = 28;
  const maxStep = Math.max(1, Math.floor(steps * clamp01(drawProgress)));
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  let lastPt = from;
  for (let i = 1; i <= maxStep; i++) {
    const t = (i / steps) * Math.min(1, drawProgress / (maxStep / steps));
    const pt = cubicBezierPoint(from, cp1, cp2, to, Math.min(drawProgress, t));
    ctx.lineTo(pt.x, pt.y);
    lastPt = pt;
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Arrowhead at end of drawn curve
  if (drawProgress > 0.15) {
    const tan = cubicBezierTangent(from, cp1, cp2, to, Math.min(1, drawProgress));
    const angle = Math.atan2(tan.y, tan.x);
    const headLen = 7.5;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(lastPt.x, lastPt.y);
    ctx.lineTo(
      lastPt.x - headLen * Math.cos(angle - Math.PI / 6),
      lastPt.y - headLen * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      lastPt.x - headLen * Math.cos(angle + Math.PI / 6),
      lastPt.y - headLen * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fill();
  }

  // Animated photon pulse along the edge
  if (pulseT !== null && pulseT >= 0 && pulseT <= 1 && drawProgress > 0.85) {
    const pt = cubicBezierPoint(from, cp1, cp2, to, pulseT);
    // Short glowing trail
    for (let k = 1; k <= 5; k++) {
      const trailT = Math.max(0, pulseT - k * 0.025);
      const tPt = cubicBezierPoint(from, cp1, cp2, to, trailT);
      ctx.beginPath();
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha * (0.55 - k * 0.1);
      ctx.arc(tPt.x, tPt.y, 3.2 - k * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = alpha;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 3.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // Optional edge label at midpoint
  if (label && drawProgress > 0.7) {
    const mid = cubicBezierPoint(from, cp1, cp2, to, 0.5);
    ctx.font = '500 9.5px "JetBrains Mono", monospace';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(7, 12, 23, 0.88)';
    roundRectPath(ctx, mid.x - tw / 2 - 5, mid.y - 8, tw + 10, 16, 4);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(label, mid.x - tw / 2, mid.y);
  }

  ctx.restore();
}

export function drawPanelFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  accentColor: string = PALETTE.cobalt,
  alpha = 1
): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  roundRectPath(ctx, x, y, w, h, 8);
  ctx.fill();

  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1;
  roundRectPath(ctx, x, y, w, h, 8);
  ctx.stroke();

  // Header divider
  ctx.beginPath();
  ctx.moveTo(x, y + 28);
  ctx.lineTo(x + w, y + 28);
  ctx.strokeStyle = PALETTE.border;
  ctx.stroke();

  // Clean header title (no fake traffic lights or pulsing dots)
  ctx.font = '600 10.5px "JetBrains Mono", monospace';
  ctx.fillStyle = accentColor;
  ctx.textBaseline = 'middle';
  ctx.fillText(title, x + 12, y + 14.5);

  ctx.restore();
}
