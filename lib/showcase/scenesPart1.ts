import {
  PALETTE,
  SceneRenderContext,
  clamp01,
  drawFlowEdge,
  drawPanelFrame,
  drawSagaNode,
  drawSceneCaption,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  lerp,
  roundRectPath,
  segment,
  truncateCanvasText,
} from './canvasPrimitives';

// ============================================================================
// Chapter 01: Project Overview & 4-Zone Engineering Workspace
// ============================================================================
export function renderOverviewScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, pointer, hitboxes, emitCue } = s;

  drawSceneCaption(
    ctx,
    '01',
    '專案全景與四區域工程工作區',
    'Apache Seata Saga State Machine Designer · 設計期視覺建模至交付期純碼落地'
  );

  // Blueprint sweep scanline on entrance
  const sweepT = easeOutCubic(segment(progress, 0, 0.2));
  if (sweepT > 0 && sweepT < 1 && !reducedMotion) {
    const sweepX = width * sweepT;
    const grad = ctx.createLinearGradient(sweepX - 90, 0, sweepX, 0);
    grad.addColorStop(0, 'rgba(59, 130, 246, 0)');
    grad.addColorStop(1, 'rgba(59, 130, 246, 0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(sweepX - 90, 0, 90, height);
  }

  const padX = Math.max(28, width * 0.055);
  const topY = 76;
  const stageW = width - padX * 2;
  const stageH = height - topY - 40;

  // Top wireframe: 4-Zone Engineering Workspace Miniature
  const wsH = Math.min(stageH * 0.56, 290);
  const wsReveal = easeOutCubic(segment(progress, 0.04, 0.28));

  drawPanelFrame(
    ctx,
    padX,
    topY,
    stageW,
    wsH,
    '四區域工程工作區 · Seata Saga Workbench',
    PALETTE.cobaltBright,
    wsReveal
  );

  if (wsReveal > 0.1) {
    const innerX = padX + 12;
    const innerY = topY + 38;
    const innerW = stageW - 24;
    const innerH = wsH - 50;

    const leftW = Math.max(88, innerW * 0.15);
    const rightW = Math.max(118, innerW * 0.22);
    const centerW = innerW - leftW - rightW - 20;

    const z1Alpha = easeOutCubic(segment(progress, 0.1, 0.26));
    const z2Alpha = easeOutCubic(segment(progress, 0.16, 0.34));
    const z3Alpha = easeOutCubic(segment(progress, 0.22, 0.4));

    // Zone 1: Palette
    drawSubZone(ctx, innerX, innerY, leftW, innerH, '狀態節點庫', PALETTE.cobalt, z1Alpha);
    if (z1Alpha > 0.3) {
      const paletteItems = ['ServiceTask', 'SubMachine', 'Choice', 'Catch', 'Compensate'];
      ctx.save();
      ctx.globalAlpha = z1Alpha;
      paletteItems.forEach((label, idx) => {
        const iy = innerY + 30 + idx * Math.min(26, (innerH - 38) / 5);
        ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
        roundRectPath(ctx, innerX + 8, iy, leftW - 16, 20, 4);
        ctx.fill();
        ctx.font = '500 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = idx === 3 ? PALETTE.amberBright : idx === 4 ? PALETTE.roseBright : PALETTE.textSecondary;
        ctx.textBaseline = 'middle';
        ctx.fillText(truncateCanvasText(ctx, label, leftW - 26), innerX + 14, iy + 10);
      });
      ctx.restore();
    }

    // Zone 2: Interactive Visual Canvas
    const cX = innerX + leftW + 10;
    drawSubZone(ctx, cX, innerY, centerW, innerH, '視覺拓樸畫布 · Spotlight + 5層排版', PALETTE.emeraldBright, z2Alpha);
    if (z2Alpha > 0.25) {
      const nW = Math.min(108, centerW * 0.27);
      const nH = 44;
      const nY = innerY + innerH * 0.34 - nH / 2;
      const n1 = { x: cX + centerW * 0.08, y: nY };
      const n2 = { x: cX + centerW * 0.38, y: nY };
      const n3 = { x: cX + centerW * 0.68, y: nY };
      const compY = innerY + innerH * 0.75 - nH / 2;
      const nComp = { x: cX + centerW * 0.38, y: compY };

      const flowPulse = reducedMotion ? 0.5 : (timeMs * 0.00055) % 1;
      drawFlowEdge(ctx, {
        from: { x: n1.x + nW, y: n1.y + nH / 2 },
        to: { x: n2.x, y: n2.y + nH / 2 },
        color: PALETTE.cobaltBright,
        alpha: z2Alpha,
        pulseT: flowPulse,
      });
      drawFlowEdge(ctx, {
        from: { x: n2.x + nW, y: n2.y + nH / 2 },
        to: { x: n3.x, y: n3.y + nH / 2 },
        color: PALETTE.emeraldBright,
        alpha: z2Alpha,
        pulseT: (flowPulse + 0.35) % 1,
      });
      drawFlowEdge(ctx, {
        from: { x: n2.x + nW / 2, y: n2.y + nH },
        to: { x: nComp.x + nW / 2, y: nComp.y },
        color: PALETTE.roseBright,
        dashed: true,
        alpha: z2Alpha * 0.9,
        pulseT: (flowPulse + 0.65) % 1,
      });

      drawSagaNode(ctx, {
        x: n1.x,
        y: n1.y,
        w: nW,
        h: nH,
        typeLabel: 'ServiceTask',
        title: '建立訂單',
        accentColor: PALETTE.cobaltBright,
        alpha: z2Alpha,
      });
      drawSagaNode(ctx, {
        x: n2.x,
        y: n2.y,
        w: nW,
        h: nH,
        typeLabel: 'SubMachine',
        title: '支付結算',
        accentColor: PALETTE.indigo,
        alpha: z2Alpha,
        highlighted: progress > 0.35 && progress < 0.65,
      });
      drawSagaNode(ctx, {
        x: n3.x,
        y: n3.y,
        w: nW,
        h: nH,
        typeLabel: 'Succeed',
        title: '完成履約',
        accentColor: PALETTE.emeraldBright,
        alpha: z2Alpha,
      });
      drawSagaNode(ctx, {
        x: nComp.x,
        y: nComp.y,
        w: nW,
        h: nH,
        typeLabel: 'Compensate',
        title: '釋放額度',
        accentColor: PALETTE.roseBright,
        alpha: z2Alpha,
      });
    }

    // Zone 3: YAML / Inspector Panel
    const rX = cX + centerW + 10;
    drawSubZone(ctx, rX, innerY, rightW, innerH, 'YAML 同步 & 模擬', PALETTE.amberBright, z3Alpha);
    if (z3Alpha > 0.3) {
      const codeLines = [
        'Name: OrderFlow',
        'StartState: Create',
        'States:',
        '  # 保留註解',
        '  PaySettle:',
        '    Type: SubMachine',
        '    Compensate: Undo',
      ];
      ctx.save();
      ctx.globalAlpha = z3Alpha;
      const activeIdx = Math.floor((timeMs / 950) % codeLines.length);
      codeLines.forEach((line, idx) => {
        const ly = innerY + 32 + idx * Math.min(20, (innerH - 42) / codeLines.length);
        if (idx === activeIdx) {
          ctx.fillStyle = PALETTE.cobaltSoft;
          ctx.fillRect(rX + 6, ly - 8, rightW - 12, 16);
        }
        ctx.font = '400 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = line.trim().startsWith('#')
          ? PALETTE.emeraldBright
          : idx === activeIdx
            ? PALETTE.textPrimary
            : PALETTE.textSecondary;
        ctx.textBaseline = 'middle';
        ctx.fillText(truncateCanvasText(ctx, line, rightW - 18), rX + 10, ly);
      });
      ctx.restore();
    }
  }

  // Bottom Section: 4 Core Lifecycle Pillars with luminous data bus
  const pillarsY = topY + wsH + 26;
  const pillarsH = Math.max(92, stageH - wsH - 26);
  const gap = 14;
  const cardW = (stageW - gap * 3) / 4;

  const pillars = [
    {
      id: 'pillar-visual',
      step: '01',
      title: '視覺拓樸建模',
      detail: '8 類節點 · Spotlight · 5 層排版',
      accent: PALETTE.cobaltBright,
      revealStart: 0.36,
    },
    {
      id: 'pillar-sync',
      step: '02',
      title: '雙欄游標同步',
      detail: '拆分雙檔 · YAML AST 註解保留',
      accent: PALETTE.cyan,
      revealStart: 0.46,
    },
    {
      id: 'pillar-sim',
      step: '03',
      title: '專案與 LIFO 模擬',
      detail: '21 劇本矩陣 · Chaos · 四眼覆核',
      accent: PALETTE.amberBright,
      revealStart: 0.56,
    },
    {
      id: 'pillar-codegen',
      step: '04',
      title: '多目標純碼交付',
      detail: 'Spring Boot 3.4 · 基底分離 · IR',
      accent: PALETTE.emeraldBright,
      revealStart: 0.66,
    },
  ];

  // Draw bus connectors between pillars
  for (let i = 0; i < pillars.length - 1; i++) {
    const pA = pillars[i];
    const connT = easeOutCubic(segment(progress, pA.revealStart + 0.05, pA.revealStart + 0.16));
    const fromX = padX + i * (cardW + gap) + cardW;
    const toX = padX + (i + 1) * (cardW + gap);
    const midY = pillarsY + pillarsH / 2;
    const busPulse = reducedMotion ? 0.5 : ((timeMs * 0.00075 - i * 0.25) % 1 + 1) % 1;
    drawFlowEdge(ctx, {
      from: { x: fromX, y: midY },
      to: { x: toX, y: midY },
      color: pA.accent,
      drawProgress: connT,
      pulseT: connT > 0.9 ? busPulse : null,
      alpha: 0.85,
    });
  }

  pillars.forEach((p, idx) => {
    const t = easeOutBack(segment(progress, p.revealStart, p.revealStart + 0.14));
    if (t > 0.2) {
      emitCue('pulse', `ch1-pillar-${idx}`, idx);
    }
    const px = padX + idx * (cardW + gap);
    const py = pillarsY + (1 - clamp01(t)) * 16;
    const hovered = pointer.hoveredId === p.id;
    const autoHighlight =
      progress > 0.78 && Math.floor(((progress - 0.78) / 0.22) * 4) % 4 === idx;

    hitboxes.push({
      id: p.id,
      kind: 'pillar',
      x: px,
      y: pillarsY,
      w: cardW,
      h: pillarsH,
      label: p.title,
    });

    ctx.save();
    ctx.globalAlpha = clamp01(t);

    // Upward data beam to workbench when hovered
    if (hovered) {
      drawFlowEdge(ctx, {
        from: { x: px + cardW / 2, y: py },
        to: { x: px + cardW / 2, y: topY + wsH },
        color: p.accent,
        dashed: true,
        alpha: 0.85,
        pulseT: reducedMotion ? 0.5 : (timeMs * 0.0014) % 1,
      });
    }

    ctx.fillStyle = hovered || autoHighlight ? PALETTE.surfaceRaised : PALETTE.surface;
    roundRectPath(ctx, px, py, cardW, pillarsH, 8);
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, px, py, cardW, pillarsH, 8);
    ctx.clip();
    ctx.fillStyle = p.accent;
    ctx.fillRect(px, py, cardW, hovered || autoHighlight ? 2.5 : 1.5);
    ctx.restore();

    ctx.strokeStyle = hovered || autoHighlight ? p.accent : PALETTE.border;
    ctx.lineWidth = hovered || autoHighlight ? 1.4 : 1;
    roundRectPath(ctx, px, py, cardW, pillarsH, 8);
    ctx.stroke();

    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillStyle = p.accent;
    ctx.textBaseline = 'top';
    ctx.fillText(`階段 ${p.step}`, px + 14, py + 14);

    ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = PALETTE.textPrimary;
    ctx.fillText(truncateCanvasText(ctx, p.title, cardW - 28), px + 14, py + 33);

    ctx.font = '400 10.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(truncateCanvasText(ctx, p.detail, cardW - 28), px + 14, py + 56);

    ctx.restore();
  });
}

function drawSubZone(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  accent: string,
  alpha: number
): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(7, 12, 23, 0.72)';
  roundRectPath(ctx, x, y, w, h, 6);
  ctx.fill();
  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1;
  roundRectPath(ctx, x, y, w, h, 6);
  ctx.stroke();

  ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = accent;
  ctx.textBaseline = 'top';
  ctx.fillText(truncateCanvasText(ctx, title, w - 16), x + 9, y + 8);
  ctx.restore();
}

// ============================================================================
// Chapter 02: Visual Canvas, 8 State Types & Spotlight Relation Tracking
// ============================================================================
interface DemoNodeSpec {
  id: string;
  type: string;
  title: string;
  sub: string;
  nx: number; // normalized [0..1]
  ny: number;
  accent: string;
  appearAt: number;
}

interface DemoEdgeSpec {
  from: string;
  to: string;
  kind: 'next' | 'choice' | 'catch' | 'compensate';
  label?: string;
}

const CH2_NODES: DemoNodeSpec[] = [
  { id: 'loop', type: 'LoopStart', title: '批次拆單迴圈', sub: 'ParallelBatch', nx: 0.04, ny: 0.24, accent: PALETTE.cyan, appearAt: 0.04 },
  { id: 'script', type: 'ScriptTask', title: '風控額度計算', sub: 'Groovy / SpEL', nx: 0.27, ny: 0.24, accent: PALETTE.cobaltBright, appearAt: 0.1 },
  { id: 'choice', type: 'Choice', title: '核准條件路由', sub: 'amount <= limit', nx: 0.51, ny: 0.24, accent: PALETTE.indigo, appearAt: 0.16 },
  { id: 'sub', type: 'SubStateMachine', title: '支付結算子流程', sub: 'PaymentSubFlow', nx: 0.75, ny: 0.14, accent: PALETTE.indigo, appearAt: 0.22 },
  { id: 'service', type: 'ServiceTask', title: '核心帳務入帳', sub: 'ledgerService', nx: 0.75, ny: 0.44, accent: PALETTE.cobaltBright, appearAt: 0.28 },
  { id: 'compTrig', type: 'CompensationTrigger', title: '觸發逆向補償', sub: 'LIFO Trigger', nx: 0.48, ny: 0.66, accent: PALETTE.amberBright, appearAt: 0.34 },
  { id: 'succeed', type: 'Succeed', title: '交易提交完成', sub: 'HTTP 200 OK', nx: 0.76, ny: 0.75, accent: PALETTE.emeraldBright, appearAt: 0.39 },
  { id: 'fail', type: 'Fail', title: '交易終止回報', sub: 'ERR_DECLINED', nx: 0.14, ny: 0.66, accent: PALETTE.roseBright, appearAt: 0.44 },
];

const CH2_EDGES: DemoEdgeSpec[] = [
  { from: 'loop', to: 'script', kind: 'next' },
  { from: 'script', to: 'choice', kind: 'next' },
  { from: 'choice', to: 'sub', kind: 'choice', label: '通過' },
  { from: 'choice', to: 'fail', kind: 'choice', label: '拒決' },
  { from: 'sub', to: 'service', kind: 'next' },
  { from: 'service', to: 'succeed', kind: 'next' },
  { from: 'service', to: 'compTrig', kind: 'catch', label: 'Catch' },
  { from: 'compTrig', to: 'fail', kind: 'compensate', label: 'Compensate' },
];

function computeLineage(focusId: string): { nodes: Set<string>; edges: Set<number> } {
  const relatedNodes = new Set<string>([focusId]);
  const relatedEdges = new Set<number>();

  // Walk upstream
  const upQueue = [focusId];
  while (upQueue.length > 0) {
    const cur = upQueue.shift()!;
    CH2_EDGES.forEach((e, idx) => {
      if (e.to === cur) {
        relatedEdges.add(idx);
        if (!relatedNodes.has(e.from)) {
          relatedNodes.add(e.from);
          upQueue.push(e.from);
        }
      }
    });
  }

  // Walk downstream
  const downQueue = [focusId];
  while (downQueue.length > 0) {
    const cur = downQueue.shift()!;
    CH2_EDGES.forEach((e, idx) => {
      if (e.from === cur) {
        relatedEdges.add(idx);
        if (!relatedNodes.has(e.to)) {
          relatedNodes.add(e.to);
          downQueue.push(e.to);
        }
      }
    });
  }

  return { nodes: relatedNodes, edges: relatedEdges };
}

export function renderCanvasStatesScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, pointer, interactive, hitboxes, emitCue } = s;

  // Determine Spotlight target: user click overrides auto choreography
  const autoSpotlightActive = progress >= 0.56;
  const autoFocusId = progress < 0.78 ? 'service' : 'choice';
  const activeFocusId = interactive.spotlightNodeId ?? (autoSpotlightActive ? autoFocusId : null);

  if (autoSpotlightActive && !interactive.spotlightNodeId) {
    emitCue('pulse', `ch2-spot-${autoFocusId}`, autoFocusId === 'service' ? 2 : 4);
  }

  const spotlight = activeFocusId ? computeLineage(activeFocusId) : null;

  drawSceneCaption(
    ctx,
    '02',
    '視覺化畫布 · 8 類官方狀態節點與 Spotlight 關聯聚焦',
    activeFocusId
      ? `Spotlight 完整血緣追蹤啟動中 · 焦點節點：${CH2_NODES.find((n) => n.id === activeFocusId)?.title ?? activeFocusId}`
      : '8 類 Apache Seata 狀態節點 × 4 種語意轉移連線（點選任意節點可即時聚焦）'
  );

  const marginX = Math.max(26, width * 0.04);
  const topY = 82;
  const usableW = width - marginX * 2;
  const usableH = height - topY - 64;
  const nodeW = Math.min(162, Math.max(118, usableW * 0.21));
  const nodeH = 58;

  const nodeRects = new Map<string, { x: number; y: number; w: number; h: number; spec: DemoNodeSpec }>();
  CH2_NODES.forEach((spec) => {
    const x = marginX + spec.nx * (usableW - nodeW);
    const y = topY + spec.ny * (usableH - nodeH);
    nodeRects.set(spec.id, { x, y, w: nodeW, h: nodeH, spec });
    hitboxes.push({
      id: spec.id,
      kind: 'node',
      x,
      y,
      w: nodeW,
      h: nodeH,
      label: spec.title,
    });
  });

  // Draw edges first
  CH2_EDGES.forEach((edge, idx) => {
    const fromR = nodeRects.get(edge.from);
    const toR = nodeRects.get(edge.to);
    if (!fromR || !toR) return;

    const edgeReveal = easeOutCubic(
      segment(progress, Math.max(fromR.spec.appearAt, toR.spec.appearAt) + 0.02, 0.54)
    );
    const isRelated = !spotlight || spotlight.edges.has(idx);
    const alpha = edgeReveal * (isRelated ? 0.95 : 0.14);

    // Anchor smartly based on relative coordinates
    const dx = toR.x - fromR.x;
    const dy = toR.y - fromR.y;
    let fromPt: { x: number; y: number };
    let toPt: { x: number; y: number };

    if (Math.abs(dx) >= Math.abs(dy)) {
      if (dx >= 0) {
        fromPt = { x: fromR.x + fromR.w, y: fromR.y + fromR.h / 2 };
        toPt = { x: toR.x, y: toR.y + toR.h / 2 };
      } else {
        fromPt = { x: fromR.x, y: fromR.y + fromR.h / 2 };
        toPt = { x: toR.x + toR.w, y: toR.y + toR.h / 2 };
      }
    } else if (dy >= 0) {
      fromPt = { x: fromR.x + fromR.w / 2, y: fromR.y + fromR.h };
      toPt = { x: toR.x + toR.w / 2, y: toR.y };
    } else {
      fromPt = { x: fromR.x + fromR.w / 2, y: fromR.y };
      toPt = { x: toR.x + toR.w / 2, y: toR.y + toR.h };
    }

    const color =
      edge.kind === 'catch'
        ? PALETTE.amberBright
        : edge.kind === 'compensate'
          ? PALETTE.roseBright
          : edge.kind === 'choice'
            ? PALETTE.indigo
            : PALETTE.cobaltBright;

    const pulseT =
      !reducedMotion && isRelated && edgeReveal > 0.85
        ? ((timeMs * 0.00065 - idx * 0.14) % 1 + 1) % 1
        : null;

    drawFlowEdge(ctx, {
      from: fromPt,
      to: toPt,
      color,
      dashed: edge.kind === 'catch' || edge.kind === 'compensate',
      alpha,
      lineWidth: spotlight && isRelated ? 2.1 : 1.5,
      drawProgress: edgeReveal,
      pulseT,
      label: edge.label,
    });
  });

  // Draw 8 nodes
  CH2_NODES.forEach((spec, idx) => {
    const r = nodeRects.get(spec.id)!;
    const appear = easeOutBack(segment(progress, spec.appearAt, spec.appearAt + 0.12));
    if (appear > 0.35) {
      emitCue('pulse', `ch2-node-${idx}`, idx);
    }

    const isFocus = activeFocusId === spec.id;
    const isRelated = !spotlight || spotlight.nodes.has(spec.id);
    const hovered = pointer.hoveredId === spec.id;
    const pulsePhase = isFocus && !reducedMotion ? (timeMs % 1600) / 1600 : undefined;

    drawSagaNode(ctx, {
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
      typeLabel: spec.type,
      title: spec.title,
      subtitle: spec.sub,
      accentColor: spec.accent,
      alpha: clamp01(appear) * (isRelated ? 1 : 0.17),
      scale: lerp(0.9, 1, clamp01(appear)),
      highlighted: isFocus,
      hovered,
      pulsePhase,
      statusTag: isFocus ? '聚焦' : undefined,
    });
  });

  // Bottom clean typographic semantic legend (no pills)
  const legendY = height - 28;
  const legendItems = [
    { label: 'Next 主線轉移', color: PALETTE.cobaltBright, dashed: false },
    { label: 'Choice 條件分支', color: PALETTE.indigo, dashed: false },
    { label: 'Catch 例外捕獲', color: PALETTE.amberBright, dashed: true },
    { label: 'Compensate 補償綁定', color: PALETTE.roseBright, dashed: true },
  ];
  let lx = marginX;
  ctx.save();
  ctx.font = '500 10.5px "Plus Jakarta Sans", sans-serif';
  ctx.textBaseline = 'middle';
  legendItems.forEach((item) => {
    ctx.strokeStyle = item.color;
    ctx.lineWidth = 2;
    if (item.dashed) ctx.setLineDash([4, 3]);
    else ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(lx, legendY);
    ctx.lineTo(lx + 18, legendY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(item.label, lx + 24, legendY);
    lx += 24 + ctx.measureText(item.label).width + 22;
  });
  ctx.restore();
}

// ============================================================================
// Chapter 03: Split-View Cursor Sync, Layout Sidecar & Lossless YAML AST
// ============================================================================
const YAML_BLOCKS = [
  {
    nodeId: 'reserve',
    label: 'ReserveInventory',
    lines: [
      { text: '  # 保留商品庫存（YAML v2 AST 註解無損保留）', isComment: true },
      { text: '  ReserveInventory:', isKey: true },
      { text: '    Type: ServiceTask' },
      { text: '    ServiceName: inventoryService' },
      { text: '    CompensateState: ReleaseInventory' },
    ],
  },
  {
    nodeId: 'charge',
    label: 'ChargeAccount',
    lines: [
      { text: '  # 呼叫支付核心扣款並綁定例外捕獲', isComment: true },
      { text: '  ChargeAccount:', isKey: true },
      { text: '    Type: ServiceTask' },
      { text: '    Next: OrderSucceed' },
      { text: '    Catch: [TimeoutException -> Compensate]' },
    ],
  },
  {
    nodeId: 'release',
    label: 'ReleaseInventory',
    lines: [
      { text: '  # 逆向回補庫存補償節點', isComment: true },
      { text: '  ReleaseInventory:', isKey: true },
      { text: '    Type: ServiceTask' },
      { text: '    IsForCompensation: true' },
    ],
  },
];

export function renderSplitSyncScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, pointer, interactive, hitboxes, emitCue } = s;

  drawSceneCaption(
    ctx,
    '03',
    '雙欄游標雙向同步 · 拆分側車座標與 YAML 註解無損保留',
    '移動程式碼游標即時定位畫布節點，並將規格檔與座標檔分離（支援 SVG / PNG 3x 匯出）'
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 78;
  const totalW = width - padX * 2;
  const mainH = Math.min(height - topY - 122, 316);
  const gap = 22;
  const leftW = totalW * 0.49 - gap / 2;
  const rightW = totalW * 0.51 - gap / 2;
  const leftX = padX;
  const rightX = padX + leftW + gap;

  const autoBlockIdx = Math.floor(segment(progress, 0.06, 0.72) * 3) % 3;
  const activeBlockIdx = interactive.selectedCodeBlock ?? autoBlockIdx;
  emitCue('pulse', `ch3-block-${activeBlockIdx}`, activeBlockIdx + 1);

  // Left Panel: YAML Code Editor
  drawPanelFrame(
    ctx,
    leftX,
    topY,
    leftW,
    mainH,
    'order_fulfillment.saga.yaml · 雙向游標同步',
    PALETTE.cyan,
    easeOutCubic(segment(progress, 0, 0.14))
  );

  // Right Panel: Synchronized Canvas
  drawPanelFrame(
    ctx,
    rightX,
    topY,
    rightW,
    mainH,
    '即時同步畫布 · Radar Locate',
    PALETTE.cobaltBright,
    easeOutCubic(segment(progress, 0.04, 0.18))
  );

  const lineH = Math.min(18, (mainH - 44) / 15);
  let lineCursorY = topY + 38;
  let lineNum = 12;
  let activeCodeAnchorY = lineCursorY + 24;

  YAML_BLOCKS.forEach((block, bIdx) => {
    const blockStartY = lineCursorY;
    const blockH = block.lines.length * lineH + 6;
    const isActive = bIdx === activeBlockIdx;
    const isHovered = pointer.hoveredId === `code-${bIdx}`;

    hitboxes.push({
      id: `code-${bIdx}`,
      kind: 'code-line',
      x: leftX + 6,
      y: blockStartY - 3,
      w: leftW - 12,
      h: blockH,
      label: block.label,
    });

    if (isActive || isHovered) {
      ctx.save();
      ctx.fillStyle = isActive ? 'rgba(59, 130, 246, 0.18)' : 'rgba(148, 163, 184, 0.08)';
      roundRectPath(ctx, leftX + 6, blockStartY - 3, leftW - 12, blockH, 4);
      ctx.fill();
      ctx.strokeStyle = isActive ? PALETTE.cobaltBright : PALETTE.border;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      if (isActive) {
        activeCodeAnchorY = blockStartY + blockH / 2;
      }
    }

    block.lines.forEach((ln) => {
      ctx.save();
      ctx.font = '400 9.5px "JetBrains Mono", monospace';
      ctx.textBaseline = 'top';
      ctx.fillStyle = PALETTE.textMuted;
      ctx.fillText(String(lineNum).padStart(2, ' '), leftX + 12, lineCursorY);

      ctx.fillStyle = ln.isComment
        ? PALETTE.emeraldBright
        : ln.isKey
          ? PALETTE.cobaltBright
          : PALETTE.textPrimary;
      ctx.fillText(
        truncateCanvasText(ctx, ln.text, leftW - 44),
        leftX + 34,
        lineCursorY
      );
      ctx.restore();
      lineCursorY += lineH;
      lineNum += 1;
    });
    lineCursorY += 6;
  });

  // Right Canvas Nodes
  const nW = Math.min(156, rightW * 0.43);
  const nH = 54;
  const nodeMap: Record<string, { x: number; y: number; title: string; type: string; accent: string }> = {
    reserve: {
      x: rightX + 20,
      y: topY + 58,
      title: '保留商品庫存',
      type: 'ServiceTask',
      accent: PALETTE.cobaltBright,
    },
    charge: {
      x: rightX + rightW - nW - 20,
      y: topY + 120,
      title: '支付核心扣款',
      type: 'ServiceTask',
      accent: PALETTE.indigo,
    },
    release: {
      x: rightX + 20,
      y: topY + mainH - nH - 28,
      title: '回補商品庫存',
      type: 'Compensate',
      accent: PALETTE.roseBright,
    },
  };

  drawFlowEdge(ctx, {
    from: { x: nodeMap.reserve.x + nW, y: nodeMap.reserve.y + nH / 2 },
    to: { x: nodeMap.charge.x, y: nodeMap.charge.y + nH / 2 },
    color: PALETTE.cobaltBright,
    pulseT: reducedMotion ? 0.5 : (timeMs * 0.0007) % 1,
  });
  drawFlowEdge(ctx, {
    from: { x: nodeMap.reserve.x + nW / 2, y: nodeMap.reserve.y + nH },
    to: { x: nodeMap.release.x + nW / 2, y: nodeMap.release.y },
    color: PALETTE.roseBright,
    dashed: true,
    pulseT: reducedMotion ? 0.5 : ((timeMs * 0.0007 + 0.5) % 1),
  });

  const activeNodeId = YAML_BLOCKS[activeBlockIdx].nodeId;
  Object.entries(nodeMap).forEach(([id, nd]) => {
    const isTarget = id === activeNodeId;
    const pulsePhase = isTarget && !reducedMotion ? (timeMs % 1200) / 1200 : undefined;
    drawSagaNode(ctx, {
      x: nd.x,
      y: nd.y,
      w: nW,
      h: nH,
      typeLabel: nd.type,
      title: nd.title,
      accentColor: nd.accent,
      highlighted: isTarget,
      pulsePhase,
      statusTag: isTarget ? '已定位' : undefined,
    });
  });

  // Glowing bidirectional sync bridge arc from active code row to active canvas node
  const targetNode = nodeMap[activeNodeId];
  drawFlowEdge(ctx, {
    from: { x: leftX + leftW - 4, y: activeCodeAnchorY },
    to: { x: targetNode.x, y: targetNode.y + nH / 2 },
    color: PALETTE.cyan,
    lineWidth: 2,
    alpha: 0.92,
    pulseT: reducedMotion ? 0.5 : (timeMs * 0.0012) % 1,
    label: '雙向同步',
  });

  // Bottom strip: Split Sidecar Architecture + High-Res Export
  const bottomY = topY + mainH + 18;
  const bottomH = Math.max(76, height - bottomY - 22);
  const splitT = easeOutCubic(segment(progress, 0.36, 0.62));
  const exportT = easeOutCubic(segment(progress, 0.65, 0.88));

  const cardGap = 14;
  const bCardW = (totalW - cardGap * 2) / 3;

  // Card 1: Pure YAML Spec
  drawArtifactCard(
    ctx,
    padX,
    bottomY,
    bCardW,
    bottomH,
    '拆分檔 A · 純淨業務規格',
    'order_flow.saga.yaml',
    '零座標雜訊 · YAML AST # 註解 100% 保留',
    PALETTE.emeraldBright,
    splitT
  );
  // Card 2: Layout Sidecar
  drawArtifactCard(
    ctx,
    padX + bCardW + cardGap,
    bottomY,
    bCardW,
    bottomH,
    '拆分檔 B · 側車座標檔',
    'order_flow.layout.json',
    'SEATA_SAGA_LAYOUT 獨立管理座標與泳道',
    PALETTE.cobaltBright,
    splitT
  );
  // Card 3: High-res Diagram Export
  drawArtifactCard(
    ctx,
    padX + (bCardW + cardGap) * 2,
    bottomY,
    bCardW,
    bottomH,
    '文件與簡報一鍵圖表匯出',
    'SVG · PNG 2x / 3x · 剪貼簿',
    '純白高對比向量渲染 · 附語意圖例',
    PALETTE.amberBright,
    exportT
  );
}

function drawArtifactCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  kicker: string,
  title: string,
  desc: string,
  accent: string,
  alpha: number
): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = PALETTE.surface;
  roundRectPath(ctx, x, y, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = '500 10px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = accent;
  ctx.textBaseline = 'top';
  ctx.fillText(truncateCanvasText(ctx, kicker, w - 24), x + 12, y + 11);

  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.fillStyle = PALETTE.textPrimary;
  ctx.fillText(truncateCanvasText(ctx, title, w - 24), x + 12, y + 29);

  ctx.font = '400 10px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = PALETTE.textSecondary;
  ctx.fillText(truncateCanvasText(ctx, desc, w - 24), x + 12, y + 50);
  ctx.restore();
}

// ============================================================================
// Chapter 04: Multi-Level SubStateMachine Drill-Down & 5-Layer Semantic Layout
// ============================================================================
export function renderSubMachineLayoutScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, interactive, emitCue } = s;

  // If user clicked the interactive re-layout button, force Phase B spring playback
  const manualAge = interactive.layoutPulseNonce > 0 ? timeMs - interactive.layoutPulseTimeMs : 99999;
  const forcePhaseB = manualAge < 5200;
  const inPhaseB = forcePhaseB || progress >= 0.46;

  drawSceneCaption(
    ctx,
    '04',
    inPhaseB
      ? '五層語意泳道自動排版 · 360° Catch 錨點與 MiniMax AI 偏好'
      : '多層 SubStateMachine 巢狀鑽取與麵包屑上下文追蹤',
    inPhaseB
      ? '物理彈簧自動將凌亂拓樸梳理為五層語意泳道，搭配無遮擋 360° 正交繞道'
      : '雙擊子狀態機節點逐層進入：訂單履約 (L1) → 支付結算 (L2) → 反詐欺驗證 (L3)'
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 82;
  const stageW = width - padX * 2;
  const stageH = height - topY - 34;

  if (!inPhaseB) {
    // Phase A: 3-Level Nested SubStateMachine Drill-Down
    const drillT = segment(progress, 0.02, 0.44);
    const activeDepth = drillT < 0.34 ? 0 : drillT < 0.68 ? 1 : 2;
    emitCue('pulse', `ch4-depth-${activeDepth}`, activeDepth + 1);

    const levels = [
      { name: '訂單履約 (L1)', accent: PALETTE.cobaltBright, nodes: ['建立訂單', '支付結算 ⤵', '通知出貨'] },
      { name: '支付結算 (L2)', accent: PALETTE.indigo, nodes: ['額度檢核', '反詐欺驗證 ⤵', '帳務清算'] },
      { name: '反詐欺驗證 (L3)', accent: PALETTE.emeraldBright, nodes: ['特徵萃取', '風險評分規則', '核准簽章'] },
    ];

    // Breadcrumb trail bar
    ctx.save();
    let bx = padX;
    const by = topY + 6;
    levels.forEach((lv, idx) => {
      const reached = idx <= activeDepth;
      ctx.font = reached ? '600 11.5px "Plus Jakarta Sans", sans-serif' : '400 11.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = idx === activeDepth ? lv.accent : reached ? PALETTE.textPrimary : PALETTE.textMuted;
      ctx.textBaseline = 'middle';
      ctx.fillText(lv.name, bx, by);
      bx += ctx.measureText(lv.name).width;
      if (idx < levels.length - 1) {
        ctx.fillStyle = PALETTE.textMuted;
        ctx.fillText('  /  ', bx, by);
        bx += ctx.measureText('  /  ').width;
      }
    });
    ctx.restore();

    // Draw nested telescoping frames
    levels.forEach((lv, idx) => {
      const inset = idx * 24;
      const fx = padX + inset;
      const fy = topY + 28 + idx * 26;
      const fw = stageW - inset * 2;
      const fh = stageH - 36 - idx * 26;

      const appear = idx === 0 ? 1 : easeOutCubic(segment(drillT, idx * 0.31, idx * 0.31 + 0.14));
      if (appear <= 0.02) return;

      const isCurrent = idx === activeDepth;
      ctx.save();
      ctx.globalAlpha = appear * (isCurrent ? 1 : 0.45);
      ctx.fillStyle = isCurrent ? 'rgba(15, 23, 42, 0.94)' : 'rgba(11, 18, 34, 0.7)';
      roundRectPath(ctx, fx, fy, fw, fh, 10);
      ctx.fill();
      ctx.strokeStyle = isCurrent ? lv.accent : PALETTE.border;
      ctx.lineWidth = isCurrent ? 1.6 : 1;
      ctx.stroke();

      ctx.font = '600 10.5px "JetBrains Mono", monospace';
      ctx.fillStyle = lv.accent;
      ctx.textBaseline = 'top';
      ctx.fillText(`DEPTH ${idx + 1} · ${lv.name}`, fx + 14, fy + 10);

      // Render nodes inside current active level
      if (isCurrent) {
        const nW = Math.min(156, (fw - 110) / 3);
        const nH = 58;
        const nY = fy + fh * 0.52 - nH / 2;
        const stepX = (fw - nW * 3 - 48) / 2;

        lv.nodes.forEach((title, nIdx) => {
          const nx = fx + 24 + nIdx * (nW + stepX);
          const isSub = title.includes('⤵');
          if (nIdx < 2) {
            drawFlowEdge(ctx, {
              from: { x: nx + nW, y: nY + nH / 2 },
              to: { x: nx + nW + stepX, y: nY + nH / 2 },
              color: lv.accent,
              pulseT: reducedMotion ? 0.5 : ((timeMs * 0.0008 + nIdx * 0.3) % 1),
            });
          }
          drawSagaNode(ctx, {
            x: nx,
            y: nY,
            w: nW,
            h: nH,
            typeLabel: isSub ? 'SubStateMachine' : 'ServiceTask',
            title: title.replace(' ⤵', ''),
            subtitle: isSub ? '雙擊鑽取子流程' : '原子業務節點',
            accentColor: isSub ? PALETTE.amberBright : lv.accent,
            highlighted: isSub,
            pulsePhase: isSub && !reducedMotion ? (timeMs % 1400) / 1400 : undefined,
          });
        });
      }
      ctx.restore();
    });
  } else {
    // Phase B: 5-Layer Semantic Swimlane Auto-Layout + 360° Catch Anchor
    const localT = forcePhaseB
      ? clamp01(manualAge / 3400)
      : segment(progress, 0.48, 0.96);
    const springT = easeInOutCubic(segment(localT, 0.14, 0.62));
    if (springT > 0.25 && springT < 0.75) {
      emitCue('pulse', `ch4-spring-${interactive.layoutPulseNonce}`, 3);
    }

    const lanes = [
      { label: 'L1 · 主流程泳道', color: PALETTE.cobaltBright },
      { label: 'L2 · 子狀態機層', color: PALETTE.indigo },
      { label: 'L3 · 例外捕獲 (Catch)', color: PALETTE.amberBright },
      { label: 'L4 · 反向補償泳道', color: PALETTE.roseBright },
      { label: 'L5 · 終止與結案層', color: PALETTE.emeraldBright },
    ];

    const laneH = stageH / 5;
    // Draw 5 faint semantic swimlane bands as spring settles
    lanes.forEach((lane, idx) => {
      const ly = topY + idx * laneH;
      ctx.save();
      ctx.globalAlpha = springT * 0.9;
      ctx.fillStyle = idx % 2 === 0 ? 'rgba(15, 23, 42, 0.45)' : 'rgba(15, 23, 42, 0.22)';
      ctx.fillRect(padX, ly, stageW, laneH - 4);
      ctx.strokeStyle = PALETTE.border;
      ctx.beginPath();
      ctx.moveTo(padX, ly + laneH - 4);
      ctx.lineTo(padX + stageW, ly + laneH - 4);
      ctx.stroke();

      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = lane.color;
      ctx.textBaseline = 'middle';
      ctx.fillText(lane.label, padX + 10, ly + laneH / 2 - 2);
      ctx.restore();
    });

    const laneLabelW = 148;
    const areaX = padX + laneLabelW;
    const areaW = stageW - laneLabelW - 14;
    const nW = Math.min(136, areaW * 0.25);
    const nH = Math.min(44, laneH - 12);

    const layoutNodes = [
      { id: 'n1', title: '檢核與鎖定', type: 'ServiceTask', accent: PALETTE.cobaltBright, messy: [0.58, 0.56], lane: 0, col: 0.04 },
      { id: 'n2', title: '核心帳務處理', type: 'ServiceTask', accent: PALETTE.cobaltBright, messy: [0.16, 0.34], lane: 0, col: 0.38 },
      { id: 'n3', title: '通知結算子圖', type: 'SubMachine', accent: PALETTE.indigo, messy: [0.68, 0.14], lane: 1, col: 0.38 },
      { id: 'n4', title: '逾時異常捕獲', type: 'CatchRouter', accent: PALETTE.amberBright, messy: [0.24, 0.72], lane: 2, col: 0.52 },
      { id: 'n5', title: '釋放鎖定補償', type: 'Compensate', accent: PALETTE.roseBright, messy: [0.46, 0.22], lane: 3, col: 0.22 },
      { id: 'n6', title: '完成交易結案', type: 'Succeed', accent: PALETTE.emeraldBright, messy: [0.08, 0.62], lane: 4, col: 0.72 },
    ];

    const coords = new Map<string, { x: number; y: number }>();
    layoutNodes.forEach((nd) => {
      const startX = areaX + nd.messy[0] * (areaW - nW);
      const startY = topY + nd.messy[1] * (stageH - nH);
      const targetX = areaX + nd.col * (areaW - nW);
      const targetY = topY + nd.lane * laneH + (laneH - nH - 4) / 2;
      coords.set(nd.id, {
        x: lerp(startX, targetX, springT),
        y: lerp(startY, targetY, springT),
      });
    });

    const p1 = coords.get('n1')!;
    const p2 = coords.get('n2')!;
    const p3 = coords.get('n3')!;
    const p4 = coords.get('n4')!;
    const p5 = coords.get('n5')!;
    const p6 = coords.get('n6')!;

    drawFlowEdge(ctx, {
      from: { x: p1.x + nW, y: p1.y + nH / 2 },
      to: { x: p2.x, y: p2.y + nH / 2 },
      color: PALETTE.cobaltBright,
      pulseT: reducedMotion ? 0.5 : (timeMs * 0.0007) % 1,
    });
    drawFlowEdge(ctx, {
      from: { x: p2.x + nW / 2, y: p2.y + nH },
      to: { x: p3.x + nW / 2, y: p3.y },
      color: PALETTE.indigo,
    });
    drawFlowEdge(ctx, {
      from: { x: p4.x, y: p4.y + nH / 2 },
      to: { x: p5.x + nW, y: p5.y + nH / 2 },
      color: PALETTE.roseBright,
      dashed: true,
    });
    drawFlowEdge(ctx, {
      from: { x: p3.x + nW, y: p3.y + nH / 2 },
      to: { x: p6.x + nW / 2, y: p6.y },
      color: PALETTE.emeraldBright,
    });

    // 360° Catch Anchor orbiting around n2 and routing cleanly to n4
    const orbitAngle = reducedMotion ? Math.PI * 0.25 : (timeMs * 0.0014) % (Math.PI * 2);
    const n2Cx = p2.x + nW / 2;
    const n2Cy = p2.y + nH / 2;
    const anchorX = n2Cx + Math.cos(orbitAngle) * (nW / 2 + 4);
    const anchorY = n2Cy + Math.sin(orbitAngle) * (nH / 2 + 4);

    drawFlowEdge(ctx, {
      from: { x: anchorX, y: anchorY },
      to: { x: p4.x + nW / 2, y: p4.y },
      cp1: { x: anchorX + Math.cos(orbitAngle) * 58, y: anchorY + Math.sin(orbitAngle) * 42 },
      cp2: { x: p4.x + nW / 2 + 30, y: p4.y - 36 },
      color: PALETTE.amberBright,
      dashed: true,
      lineWidth: 1.9,
      pulseT: reducedMotion ? 0.5 : (timeMs * 0.0011) % 1,
      label: springT > 0.7 ? '360° Catch 錨點' : undefined,
    });

    // Draw nodes
    layoutNodes.forEach((nd) => {
      const pos = coords.get(nd.id)!;
      drawSagaNode(ctx, {
        x: pos.x,
        y: pos.y,
        w: nW,
        h: nH,
        typeLabel: nd.type,
        title: nd.title,
        accentColor: nd.accent,
        highlighted: nd.id === 'n2' && springT > 0.65,
      });
    });

    // Draw glowing 360° Catch Anchor handle on n2 perimeter
    ctx.save();
    ctx.shadowColor = PALETTE.amberBright;
    ctx.shadowBlur = 10;
    ctx.fillStyle = PALETTE.amberBright;
    ctx.beginPath();
    ctx.arc(anchorX, anchorY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.bg;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }
}
