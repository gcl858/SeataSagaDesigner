import {
  PALETTE,
  SceneRenderContext,
  clamp01,
  drawFlowEdge,
  drawPanelFrame,
  drawSagaNode,
  drawSceneCaption,
  easeOutBack,
  easeOutCubic,
  roundRectPath,
  segment,
  truncateCanvasText,
} from './canvasPrimitives';

// ============================================================================
// Chapter 05: Live Topology Validation & LIFO Distributed Compensation
// ============================================================================
export function renderLifoSimulationScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, interactive, emitCue } = s;

  const isFaultMode = interactive.simMode === 'fault-lifo';

  drawSceneCaption(
    ctx,
    '05',
    '即時拓樸驗證與 LIFO 分散式補償模擬引擎',
    isFaultMode
      ? '故障演練模式：正向依序壓棧 → 核心入帳觸發異常 Catch → LIFO 嚴格逆序補償回沖'
      : '正向提交模式：依序通過額度鎖定、庫存扣減與核心入帳，驗證零異常提交路徑'
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 82;
  const stageW = width - padX * 2;
  const stageH = height - topY - 36;

  // Layout: Left 68% Transaction Topology | Right 30% LIFO Compensation Stack
  const stackW = Math.min(220, Math.max(166, stageW * 0.27));
  const graphW = stageW - stackW - 18;
  const stackX = padX + graphW + 18;

  // Timeline phases inside chapter [0..1]
  // 0.00 - 0.16: Step 1 鎖定額度 (Push #1)
  // 0.16 - 0.32: Step 2 扣減庫存 (Push #2)
  // 0.32 - 0.46: Step 3 核心入帳 (Fault in fault-lifo mode, or Succeed in happy-path)
  // 0.46 - 0.56: Catch -> CompensationTrigger
  // 0.56 - 0.70: Pop #3 沖正入帳
  // 0.70 - 0.84: Pop #2 回補庫存
  // 0.84 - 0.96: Pop #1 釋放額度
  const s1Done = progress >= 0.14;
  const s2Done = progress >= 0.28;
  const s3Reached = progress >= 0.42;
  const faultFired = isFaultMode && progress >= 0.46;
  const comp1Done = isFaultMode && progress >= 0.62;
  const comp2Done = isFaultMode && progress >= 0.76;
  const comp3Done = isFaultMode && progress >= 0.89;
  const happyDone = !isFaultMode && progress >= 0.64;

  if (s1Done) emitCue('pulse', 'ch5-s1', 0);
  if (s2Done) emitCue('pulse', 'ch5-s2', 1);
  if (s3Reached && !isFaultMode) emitCue('pulse', 'ch5-s3-ok', 3);
  if (faultFired) emitCue('fault', 'ch5-fault');
  if (comp1Done) emitCue('compensate', 'ch5-c1', 0);
  if (comp2Done) emitCue('compensate', 'ch5-c2', 1);
  if (comp3Done) emitCue('compensate', 'ch5-c3', 2);

  // Forward chain geometry
  const nW = Math.min(138, (graphW - 56) / 3.4);
  const nH = 56;
  const row1Y = topY + stageH * 0.24 - nH / 2;
  const row2Y = topY + stageH * 0.72 - nH / 2;
  const colGap = (graphW - nW * 3) / 3.2;

  const f1 = { x: padX + 8, y: row1Y };
  const f2 = { x: padX + 8 + nW + colGap, y: row1Y };
  const f3 = { x: padX + 8 + (nW + colGap) * 2, y: row1Y };

  const c1 = { x: f1.x, y: row2Y };
  const c2 = { x: f2.x, y: row2Y };
  const c3 = { x: f3.x, y: row2Y };

  // Forward edges
  const e12Pulse = segment(progress, 0.12, 0.28);
  const e23Pulse = segment(progress, 0.26, 0.42);
  drawFlowEdge(ctx, {
    from: { x: f1.x + nW, y: f1.y + nH / 2 },
    to: { x: f2.x, y: f2.y + nH / 2 },
    color: s1Done ? PALETTE.emeraldBright : PALETTE.cobaltBright,
    pulseT: e12Pulse > 0 && e12Pulse < 1 ? e12Pulse : null,
  });
  drawFlowEdge(ctx, {
    from: { x: f2.x + nW, y: f2.y + nH / 2 },
    to: { x: f3.x, y: f3.y + nH / 2 },
    color: s2Done ? PALETTE.emeraldBright : PALETTE.cobaltBright,
    pulseT: e23Pulse > 0 && e23Pulse < 1 ? e23Pulse : null,
  });

  // Catch edge from f3 -> c3 (CompensationTrigger / Undo Ledger)
  const catchPulse = isFaultMode ? segment(progress, 0.46, 0.6) : 0;
  drawFlowEdge(ctx, {
    from: { x: f3.x + nW / 2, y: f3.y + nH },
    to: { x: c3.x + nW / 2, y: c3.y },
    color: faultFired ? PALETTE.amberBright : PALETTE.textMuted,
    dashed: true,
    lineWidth: faultFired ? 2.2 : 1.3,
    alpha: faultFired ? 1 : 0.4,
    pulseT: catchPulse > 0 && catchPulse < 1 ? catchPulse : null,
    label: faultFired ? 'Catch 異常' : 'Catch',
  });

  // Reverse LIFO edges: c3 -> c2 -> c1
  const r32Pulse = isFaultMode ? segment(progress, 0.62, 0.76) : 0;
  const r21Pulse = isFaultMode ? segment(progress, 0.76, 0.89) : 0;
  drawFlowEdge(ctx, {
    from: { x: c3.x, y: c3.y + nH / 2 },
    to: { x: c2.x + nW, y: c2.y + nH / 2 },
    color: comp1Done ? PALETTE.roseBright : PALETTE.textMuted,
    dashed: true,
    lineWidth: comp1Done ? 2.2 : 1.2,
    alpha: comp1Done ? 1 : 0.35,
    pulseT: r32Pulse > 0 && r32Pulse < 1 ? r32Pulse : null,
    label: comp1Done ? 'LIFO #2' : undefined,
  });
  drawFlowEdge(ctx, {
    from: { x: c2.x, y: c2.y + nH / 2 },
    to: { x: c1.x + nW, y: c1.y + nH / 2 },
    color: comp2Done ? PALETTE.roseBright : PALETTE.textMuted,
    dashed: true,
    lineWidth: comp2Done ? 2.2 : 1.2,
    alpha: comp2Done ? 1 : 0.35,
    pulseT: r21Pulse > 0 && r21Pulse < 1 ? r21Pulse : null,
    label: comp2Done ? 'LIFO #3' : undefined,
  });

  // Forward nodes
  drawSagaNode(ctx, {
    x: f1.x,
    y: f1.y,
    w: nW,
    h: nH,
    typeLabel: 'ServiceTask',
    title: '鎖定額度',
    subtitle: 'quotaService.lock',
    accentColor: s1Done ? PALETTE.emeraldBright : PALETTE.cobaltBright,
    highlighted: progress > 0.04 && progress < 0.2,
    statusTag: s1Done ? 'OK' : undefined,
  });
  drawSagaNode(ctx, {
    x: f2.x,
    y: f2.y,
    w: nW,
    h: nH,
    typeLabel: 'ServiceTask',
    title: '扣減庫存',
    subtitle: 'stockService.deduct',
    accentColor: s2Done ? PALETTE.emeraldBright : PALETTE.cobaltBright,
    highlighted: progress >= 0.2 && progress < 0.36,
    statusTag: s2Done ? 'OK' : undefined,
  });
  drawSagaNode(ctx, {
    x: f3.x,
    y: f3.y,
    w: nW,
    h: nH,
    typeLabel: 'ServiceTask',
    title: '核心入帳',
    subtitle: faultFired ? 'TimeoutException' : 'ledgerService.post',
    accentColor: faultFired
      ? PALETTE.roseBright
      : happyDone
        ? PALETTE.emeraldBright
        : PALETTE.cobaltBright,
    highlighted: (progress >= 0.36 && progress < 0.56) || happyDone,
    pulsePhase: faultFired && !reducedMotion ? (timeMs % 1100) / 1100 : undefined,
    statusTag: faultFired ? 'FAULT' : happyDone ? 'COMMITTED' : undefined,
    statusColor: faultFired ? PALETTE.roseBright : PALETTE.emeraldBright,
  });

  // Compensation row nodes
  drawSagaNode(ctx, {
    x: c3.x,
    y: c3.y,
    w: nW,
    h: nH,
    typeLabel: 'Compensate #1',
    title: '沖正核心入帳',
    subtitle: 'ledger.reverse',
    accentColor: comp1Done ? PALETTE.roseBright : PALETTE.textMuted,
    alpha: isFaultMode ? (faultFired ? 1 : 0.45) : 0.25,
    highlighted: isFaultMode && progress >= 0.54 && progress < 0.72,
    statusTag: comp1Done ? '已回沖' : undefined,
  });
  drawSagaNode(ctx, {
    x: c2.x,
    y: c2.y,
    w: nW,
    h: nH,
    typeLabel: 'Compensate #2',
    title: '回補商品庫存',
    subtitle: 'stock.restore',
    accentColor: comp2Done ? PALETTE.roseBright : PALETTE.textMuted,
    alpha: isFaultMode ? (faultFired ? 1 : 0.45) : 0.25,
    highlighted: isFaultMode && progress >= 0.68 && progress < 0.85,
    statusTag: comp2Done ? '已回補' : undefined,
  });
  drawSagaNode(ctx, {
    x: c1.x,
    y: c1.y,
    w: nW,
    h: nH,
    typeLabel: 'Compensate #3',
    title: '釋放鎖定額度',
    subtitle: 'quota.unlock',
    accentColor: comp3Done ? PALETTE.roseBright : PALETTE.textMuted,
    alpha: isFaultMode ? (faultFired ? 1 : 0.45) : 0.25,
    highlighted: isFaultMode && progress >= 0.82,
    statusTag: comp3Done ? '已釋放' : undefined,
  });

  // Right Panel: Animated LIFO Compensation Stack
  drawPanelFrame(
    ctx,
    stackX,
    topY,
    stackW,
    stageH,
    'LIFO 補償執行堆疊',
    isFaultMode && faultFired ? PALETTE.roseBright : PALETTE.cobaltBright,
    1
  );

  const stackItems = [
    {
      label: '01 · 釋放鎖定額度',
      sub: 'quota.unlock',
      pushed: s1Done,
      popped: comp3Done,
      popping: isFaultMode && progress >= 0.82 && progress < 0.92,
    },
    {
      label: '02 · 回補商品庫存',
      sub: 'stock.restore',
      pushed: s2Done,
      popped: comp2Done,
      popping: isFaultMode && progress >= 0.68 && progress < 0.79,
    },
    {
      label: '03 · 沖正核心入帳',
      sub: 'ledger.reverse',
      pushed: s3Reached,
      popped: comp1Done,
      popping: isFaultMode && progress >= 0.54 && progress < 0.65,
    },
  ];

  const slotH = 52;
  const baseBottomY = topY + stageH - 54;

  stackItems.forEach((item, idx) => {
    const sy = baseBottomY - idx * (slotH + 10) - slotH;
    const sx = stackX + 12;
    const sw = stackW - 24;

    if (!item.pushed) {
      // Empty dashed stack slot
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      roundRectPath(ctx, sx, sy, sw, slotH, 6);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      return;
    }

    ctx.save();
    const alpha = item.popped ? 0.35 : 1;
    ctx.globalAlpha = alpha;
    const offsetX = item.popping ? -10 : 0;

    ctx.fillStyle = item.popping
      ? PALETTE.roseSoft
      : item.popped
        ? 'rgba(15, 23, 42, 0.5)'
        : PALETTE.surfaceRaised;
    roundRectPath(ctx, sx + offsetX, sy, sw, slotH, 6);
    ctx.fill();
    ctx.strokeStyle = item.popping
      ? PALETTE.roseBright
      : item.popped
        ? PALETTE.border
        : PALETTE.cobaltBright;
    ctx.lineWidth = item.popping ? 1.5 : 1;
    ctx.stroke();

    ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = PALETTE.textPrimary;
    ctx.textBaseline = 'top';
    ctx.fillText(truncateCanvasText(ctx, item.label, sw - 18), sx + offsetX + 10, sy + 9);

    ctx.font = '500 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = item.popped
      ? PALETTE.roseBright
      : item.popping
        ? PALETTE.amberBright
        : PALETTE.emeraldBright;
    const statusText = item.popped
      ? 'POPPED · 已補償'
      : item.popping
        ? 'POPPING · 執行中'
        : 'PUSHED · 待命';
    ctx.fillText(statusText, sx + offsetX + 10, sy + 30);
    ctx.restore();
  });

  // Final outcome summary line at bottom of stack panel
  ctx.save();
  ctx.font = '600 10.5px "Plus Jakarta Sans", sans-serif';
  ctx.textBaseline = 'middle';
  const summaryY = topY + stageH - 24;
  if (comp3Done) {
    ctx.fillStyle = PALETTE.roseBright;
    ctx.fillText('補償完成 · 資料最終一致', stackX + 14, summaryY);
  } else if (happyDone) {
    ctx.fillStyle = PALETTE.emeraldBright;
    ctx.fillText('正向提交 · 無需觸發補償', stackX + 14, summaryY);
  } else {
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText('依序壓棧追蹤補償上下文…', stackX + 14, summaryY);
  }
  ctx.restore();
}

// ============================================================================
// Chapter 06: Project Simulator Workbench, Chaos Injection & 21 E2E Matrix
// ============================================================================
const SCENARIO_CODES = [
  'S01 正向入帳', 'S02 額度拒絕', 'S03 逾時反查', 'S04 異常回沖', 'S05 回沖開案', 'S06 取消解鎖', 'S07 冪等重放',
  'S08 並發互斥', 'S09 契約攔截', 'S10 四眼覆核', 'S11 帳務對帳', 'S12 外部503', 'S13 重試恢復', 'S14 風控攔截',
  'S15 子圖遞迴', 'S16 保留鍵清除', 'S17 查詢端點', 'S18 CSV匯出', 'S19 血緣追蹤', 'S20 降級回退', 'S21 端對端壓測',
];

export function renderProjectSimScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, interactive, emitCue } = s;

  const chaosOn = interactive.chaosActive;

  drawSceneCaption(
    ctx,
    '06',
    '專案模擬工作台 · Mock Chaos 注入與 21 組 E2E 斷言矩陣',
    '載入完整 omni-cash-transaction Feature 資料夾：實機 HTTP 監聽、契約診斷與四眼稽核帳本'
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 80;
  const stageW = width - padX * 2;
  const stageH = height - topY - 30;
  const gap = 14;

  // Top row: Entry Gateway (:8080) -> Mock & Chaos Server (:8091) -> L1/L2/L3 Audit Ledger
  const topRowH = Math.min(stageH * 0.44, 178);
  const colW = (stageW - gap * 2) / 3;

  const r1 = easeOutCubic(segment(progress, 0.02, 0.2));
  const r2 = easeOutCubic(segment(progress, 0.1, 0.28));
  const r3 = easeOutCubic(segment(progress, 0.18, 0.36));

  // Panel 1: Entry API Gateway (:8080)
  drawPanelFrame(ctx, padX, topY, colW, topRowH, '入口閘道 · localhost:8080', PALETTE.cobaltBright, r1);
  if (r1 > 0.2) {
    ctx.save();
    ctx.globalAlpha = r1;
    const rows = [
      { k: 'POST /api/cash/tx', v: 'OpenAPI 3.1' },
      { k: 'BusinessKey Guard', v: 'In-Flight 鎖定' },
      { k: 'SpEL Dry-Run AST', v: '語意驗證通過' },
      { k: '保留鍵防偽淨化', v: '_finalHttpCode' },
    ];
    rows.forEach((rw, idx) => {
      const ry = topY + 42 + idx * Math.min(30, (topRowH - 52) / 4);
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillStyle = PALETTE.textPrimary;
      ctx.fillText(truncateCanvasText(ctx, rw.k, colW * 0.62), padX + 12, ry);
      ctx.fillStyle = PALETTE.cobaltBright;
      const vw = ctx.measureText(rw.v).width;
      ctx.fillText(rw.v, padX + colW - 12 - vw, ry);
    });
    ctx.restore();
  }

  // Panel 2: Mock Server (:8091) + Chaos Waveform
  const p2X = padX + colW + gap;
  drawPanelFrame(
    ctx,
    p2X,
    topY,
    colW,
    topRowH,
    chaosOn ? 'Mock :8091 · Chaos 注入中' : 'Mock :8091 · 穩定回應',
    chaosOn ? PALETTE.amberBright : PALETTE.emeraldBright,
    r2
  );
  if (r2 > 0.2) {
    ctx.save();
    ctx.globalAlpha = r2;
    const waveX = p2X + 12;
    const waveY = topY + 42;
    const waveW = colW - 24;
    const waveH = topRowH - 82;

    // Waveform box
    ctx.fillStyle = 'rgba(7, 12, 23, 0.72)';
    roundRectPath(ctx, waveX, waveY, waveW, waveH, 6);
    ctx.fill();
    ctx.strokeStyle = PALETTE.border;
    ctx.stroke();

    // Baseline
    const midY = waveY + waveH * 0.56;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.beginPath();
    ctx.moveTo(waveX + 6, midY);
    ctx.lineTo(waveX + waveW - 6, midY);
    ctx.stroke();

    // Animated telemetry waveform
    ctx.strokeStyle = chaosOn ? PALETTE.amberBright : PALETTE.emeraldBright;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    const phase = reducedMotion ? 0 : timeMs * 0.004;
    const samples = 48;
    for (let i = 0; i <= samples; i++) {
      const fx = waveX + 6 + (i / samples) * (waveW - 12);
      const t = i * 0.35 + phase;
      const spike = chaosOn && Math.sin(t * 1.7) > 0.78 ? -waveH * 0.36 : 0;
      const amp = chaosOn ? waveH * 0.14 : waveH * 0.07;
      const fy = midY + Math.sin(t) * amp + spike;
      if (i === 0) ctx.moveTo(fx, fy);
      else ctx.lineTo(fx, fy);
    }
    ctx.stroke();

    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.fillStyle = chaosOn ? PALETTE.amberBright : PALETTE.textSecondary;
    ctx.fillText(
      chaosOn ? '注入：延遲 +800ms · 503 逾時反查' : '6 份 Mock 規則 · 0% 人工故障率',
      waveX,
      waveY + waveH + 16
    );
    ctx.restore();
  }

  // Panel 3: Audit Ledger & Four-Eyes Review
  const p3X = padX + (colW + gap) * 2;
  drawPanelFrame(ctx, p3X, topY, colW, topRowH, 'L1–L3 稽核帳本與四眼覆核', PALETTE.indigo, r3);
  if (r3 > 0.2) {
    ctx.save();
    ctx.globalAlpha = r3;
    const items = [
      { label: 'L1 交易實例帳本', state: 'SYNC', color: PALETTE.emeraldBright },
      { label: 'L2 拒絕與契約稽核', state: 'LOGGED', color: PALETTE.cobaltBright },
      { label: 'L3 Step Journal 軌跡', state: 'RECORD', color: PALETTE.cyan },
      { label: '四眼覆核異常工單', state: chaosOn ? 'OPEN' : 'CLEAN', color: chaosOn ? PALETTE.amberBright : PALETTE.emeraldBright },
    ];
    items.forEach((it, idx) => {
      const iy = topY + 42 + idx * Math.min(30, (topRowH - 52) / 4);
      ctx.font = '500 10.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = PALETTE.textPrimary;
      ctx.fillText(truncateCanvasText(ctx, it.label, colW - 72), p3X + 12, iy);
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = it.color;
      const sw = ctx.measureText(it.state).width;
      ctx.fillText(it.state, p3X + colW - 12 - sw, iy);
    });
    ctx.restore();
  }

  // Connectors between top panels
  drawFlowEdge(ctx, {
    from: { x: padX + colW, y: topY + topRowH / 2 },
    to: { x: p2X, y: topY + topRowH / 2 },
    color: PALETTE.cobaltBright,
    pulseT: reducedMotion ? 0.5 : (timeMs * 0.0009) % 1,
  });
  drawFlowEdge(ctx, {
    from: { x: p2X + colW, y: topY + topRowH / 2 },
    to: { x: p3X, y: topY + topRowH / 2 },
    color: chaosOn ? PALETTE.amberBright : PALETTE.emeraldBright,
    pulseT: reducedMotion ? 0.5 : ((timeMs * 0.0009 + 0.5) % 1),
  });

  // Bottom Panel: 21-Scenario E2E Assertion Matrix
  const matY = topY + topRowH + 16;
  const matH = Math.max(134, stageH - topRowH - 16);
  const matReveal = easeOutCubic(segment(progress, 0.22, 0.36));
  const passedCount = Math.floor(segment(progress, 0.3, 0.92) * 21.99);

  if (passedCount > 0 && passedCount <= 21) {
    emitCue('pass', `ch6-pass-${passedCount}`, passedCount);
  }

  drawPanelFrame(
    ctx,
    padX,
    matY,
    stageW,
    matH,
    `21 組 E2E 劇本斷言矩陣 · ${Math.min(21, passedCount)} / 21 通過（共 86 項深度斷言）`,
    PALETTE.emeraldBright,
    matReveal
  );

  if (matReveal > 0.2) {
    const cols = 7;
    const rows = 3;
    const cellGap = 8;
    const gridX = padX + 12;
    const gridY = matY + 38;
    const gridW = stageW - 24;
    const gridH = matH - 48;
    const cellW = (gridW - cellGap * (cols - 1)) / cols;
    const cellH = (gridH - cellGap * (rows - 1)) / rows;

    SCENARIO_CODES.forEach((label, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const cx = gridX + c * (cellW + cellGap);
      const cy = gridY + r * (cellH + cellGap);
      const passed = idx < passedCount;
      const running = idx === passedCount && progress < 0.94;

      ctx.save();
      ctx.globalAlpha = matReveal;
      ctx.fillStyle = passed
        ? 'rgba(16, 185, 129, 0.14)'
        : running
          ? PALETTE.cobaltSoft
          : 'rgba(7, 12, 23, 0.65)';
      roundRectPath(ctx, cx, cy, cellW, cellH, 5);
      ctx.fill();
      ctx.strokeStyle = passed
        ? 'rgba(16, 185, 129, 0.45)'
        : running
          ? PALETTE.cobaltBright
          : PALETTE.border;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.font = '500 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = passed
        ? PALETTE.emeraldBright
        : running
          ? PALETTE.cobaltBright
          : PALETTE.textMuted;
      ctx.textBaseline = 'top';
      ctx.fillText(passed ? 'PASS' : running ? 'RUN' : 'WAIT', cx + 7, cy + 6);

      ctx.font = '500 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = passed ? PALETTE.textPrimary : PALETTE.textSecondary;
      ctx.fillText(truncateCanvasText(ctx, label, cellW - 14), cx + 7, cy + Math.min(20, cellH - 14));
      ctx.restore();
    });
  }
}

// ============================================================================
// Chapter 07: Multi-Target IR Compiler & Pure Java Spring Boot 3.4 Export
// ============================================================================
export function renderCodegenIrScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, pointer, hitboxes, emitCue } = s;

  drawSceneCaption(
    ctx,
    '07',
    '多目標 IR 編譯器 · 純 Java Spring Boot 3.4 專案匯出',
    '語言無關 FeatureBlueprintIR + CFG 結構化降階 → 基底與 Feature 嚴格物理分離（零 Seata 引擎依賴）'
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 80;
  const stageW = width - padX * 2;
  const stageH = height - topY - 34;

  const colGap = 24;
  const leftW = stageW * 0.25;
  const midW = stageW * 0.31;
  const rightW = stageW - leftW - midW - colGap * 2;
  const leftX = padX;
  const midX = leftX + leftW + colGap;
  const rightX = midX + midW + colGap;

  const t1 = easeOutCubic(segment(progress, 0.02, 0.2));
  const t2 = easeOutCubic(segment(progress, 0.18, 0.42));
  const t3 = easeOutCubic(segment(progress, 0.42, 0.72));
  const t4 = easeOutCubic(segment(progress, 0.7, 0.92));

  if (t2 > 0.5) emitCue('pulse', 'ch7-ir', 2);
  if (t3 > 0.5) emitCue('pulse', 'ch7-modules', 4);

  // Stage 1 (Left): Feature Bundle Input
  drawPanelFrame(ctx, leftX, topY, leftW, stageH, 'Front-End 輸入資產', PALETTE.cyan, t1);
  const inputs = [
    { id: 'in-yaml', title: '*.saga.yaml', sub: '狀態機圖與補償拓樸' },
    { id: 'in-api', title: 'OpenAPI 3.1', sub: '強型別 DTO 與驗證規則' },
    { id: 'in-spel', title: 'SpEL AST', sub: '運算式靜態型別推導' },
    { id: 'in-java', title: 'Validator.java', sub: '既有真實程式碼無損融合' },
  ];
  const inH = Math.min(62, (stageH - 54) / 4 - 8);
  inputs.forEach((inp, idx) => {
    const iy = topY + 40 + idx * (inH + 8);
    drawSagaNode(ctx, {
      x: leftX + 10,
      y: iy,
      w: leftW - 20,
      h: inH,
      typeLabel: `INPUT 0${idx + 1}`,
      title: inp.title,
      subtitle: inp.sub,
      accentColor: PALETTE.cyan,
      alpha: t1,
    });
  });

  // Stage 2 (Middle): Language-Agnostic FeatureBlueprintIR & CFG Lowering
  drawPanelFrame(ctx, midX, topY, midW, stageH, 'Middle-End · FeatureBlueprintIR', PALETTE.indigo, t2);
  if (t2 > 0.15) {
    const irBoxX = midX + 12;
    const irBoxW = midW - 24;
    const irTopH = stageH * 0.4;

    drawSagaNode(ctx, {
      x: irBoxX,
      y: topY + 40,
      w: irBoxW,
      h: 56,
      typeLabel: 'CFG STRUCTURED LOWERING',
      title: '狀態圖 → 結構化流程 AST',
      subtitle: 'Sequence · TryCatch · Compensable',
      accentColor: PALETTE.indigo,
      alpha: t2,
      highlighted: progress > 0.28 && progress < 0.6,
    });

    // Live generated pure Java preview box inside Middle-End
    const codeY = topY + 108;
    const codeH = Math.max(120, stageH - 122);
    ctx.save();
    ctx.globalAlpha = t2;
    ctx.fillStyle = 'rgba(7, 12, 23, 0.84)';
    roundRectPath(ctx, irBoxX, codeY, irBoxW, codeH, 6);
    ctx.fill();
    ctx.strokeStyle = PALETTE.border;
    ctx.stroke();

    const javaLines = [
      '// 純 Java 21 · 零狀態機引擎依賴',
      'public CashResult execute(CashCmd cmd) {',
      '  var lock = lockService.acquire(cmd);',
      '  try {',
      '    stockClient.deduct(cmd.items());',
      '    return ledgerClient.post(cmd);',
      '  } catch (LedgerTimeoutException e) {',
      '    stockClient.restore(cmd.items());',
      '    lockService.release(lock);',
      '    throw e;',
      '  }',
      '}',
    ];
    const revealLines = Math.floor(segment(progress, 0.25, 0.72) * javaLines.length);
    const lh = Math.min(17, (codeH - 18) / javaLines.length);
    javaLines.forEach((line, idx) => {
      if (idx > revealLines) return;
      ctx.font = '400 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = line.startsWith('//')
        ? PALETTE.emeraldBright
        : line.includes('catch') || line.includes('restore') || line.includes('release')
          ? PALETTE.roseBright
          : PALETTE.textPrimary;
      ctx.textBaseline = 'top';
      ctx.fillText(truncateCanvasText(ctx, line, irBoxW - 16), irBoxX + 9, codeY + 10 + idx * lh);
    });
    ctx.restore();
    void irTopH;
  }

  // Stage 3 (Right): Strictly Separated Maven Multi-Module + .NET 9 Reserve Port
  drawPanelFrame(
    ctx,
    rightX,
    topY,
    rightW,
    stageH,
    'Back-End · 基底與 Feature 嚴格分離',
    PALETTE.emeraldBright,
    t3
  );

  if (t3 > 0.1) {
    const mX = rightX + 12;
    const mW = rightW - 24;
    const mH = 56;
    const baseModY = topY + 42;
    const featModY = baseModY + mH + 30;
    const dotNetY = featModY + mH + 16;

    hitboxes.push(
      { id: 'mod-base', kind: 'module', x: mX, y: baseModY, w: mW, h: mH },
      { id: 'mod-feat', kind: 'module', x: mX, y: featModY, w: mW, h: mH },
      { id: 'mod-dotnet', kind: 'module', x: mX, y: dotNetY, w: mW, h: 48 }
    );

    drawSagaNode(ctx, {
      x: mX,
      y: baseModY,
      w: mW,
      h: mH,
      typeLabel: 'ENTERPRISE PLATFORM BASE',
      title: 'platform-spi + platform-core',
      subtitle: 'EntryGateway · 稽核帳本 · 四眼覆核',
      accentColor: PALETTE.cobaltBright,
      alpha: t3,
      hovered: pointer.hoveredId === 'mod-base',
      highlighted: pointer.hoveredId === 'mod-base',
    });

    // Strict physical isolation boundary line
    const sepY = baseModY + mH + 15;
    ctx.save();
    ctx.globalAlpha = t3;
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = PALETTE.amberBright;
    ctx.beginPath();
    ctx.moveTo(mX, sepY);
    ctx.lineTo(mX + mW, sepY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = PALETTE.amberBright;
    ctx.textBaseline = 'middle';
    const bLabel = 'SPI 物理隔離邊界 · 新增 Feature 零侵入基底';
    const bw = ctx.measureText(bLabel).width;
    ctx.fillStyle = PALETTE.surface;
    ctx.fillRect(mX + (mW - bw) / 2 - 6, sepY - 7, bw + 12, 14);
    ctx.fillStyle = PALETTE.amberBright;
    ctx.fillText(bLabel, mX + (mW - bw) / 2, sepY);
    ctx.restore();

    drawSagaNode(ctx, {
      x: mX,
      y: featModY,
      w: mW,
      h: mH,
      typeLabel: 'PLUGGABLE FEATURE MODULE',
      title: 'features/feature-omni-cash',
      subtitle: 'Spring Boot 3.4 · JUnit 5 · ArchUnit',
      accentColor: PALETTE.emeraldBright,
      alpha: t3,
      hovered: pointer.hoveredId === 'mod-feat',
      highlighted: pointer.hoveredId === 'mod-feat' || progress > 0.68,
      statusTag: t4 > 0.5 ? '21/21 PASS' : undefined,
    });

    // Extensible .NET 9 target port
    drawSagaNode(ctx, {
      x: mX,
      y: dotNetY,
      w: mW,
      h: 48,
      typeLabel: 'EXTENSIBLE TARGET PLUGIN',
      title: 'DotNetAspNetCore (.NET 9 預留)',
      accentColor: PALETTE.indigo,
      alpha: t4 * 0.85,
      hovered: pointer.hoveredId === 'mod-dotnet',
    });

    // Bottom Incremental Diff safety bar
    const diffY = topY + stageH - 36;
    ctx.save();
    ctx.globalAlpha = t4;
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.fillStyle = PALETTE.emeraldBright;
    ctx.textBaseline = 'middle';
    ctx.fillText(
      truncateCanvasText(ctx, '.codegen-manifest.json · 增量合併保護人工客製碼', mW),
      mX + 2,
      diffY + 10
    );
    ctx.restore();
  }

  // Pipeline connecting arrows
  const pipeMidY = topY + stageH * 0.42;
  drawFlowEdge(ctx, {
    from: { x: leftX + leftW, y: pipeMidY },
    to: { x: midX, y: pipeMidY },
    color: PALETTE.cyan,
    drawProgress: t2,
    pulseT: !reducedMotion && t2 > 0.8 ? (timeMs * 0.00095) % 1 : null,
  });
  drawFlowEdge(ctx, {
    from: { x: midX + midW, y: pipeMidY },
    to: { x: rightX, y: pipeMidY },
    color: PALETTE.emeraldBright,
    drawProgress: t3,
    pulseT: !reducedMotion && t3 > 0.8 ? ((timeMs * 0.00095 + 0.45) % 1) : null,
  });
}

// ============================================================================
// Chapter 08: 3-Runtime Offline Delivery & Call to Action
// ============================================================================
export function renderDeploymentScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, emitCue } = s;

  drawSceneCaption(
    ctx,
    '08',
    '三端離線交付 · 一套同源引擎隨處運行',
    'Web 設計器工作台 · GitHub Pages 零後端靜態部署 · VS Code 離線 .vsix 本地伺服器擴充'
  );

  const cx = width / 2;
  const cy = height * 0.54;
  const radiusX = Math.min(width * 0.31, 270);
  const radiusY = Math.min(height * 0.28, 138);

  const coreReveal = easeOutBack(segment(progress, 0.04, 0.24));

  // Concentric blueprint orbital rings
  ctx.save();
  ctx.globalAlpha = clamp01(coreReveal) * 0.5;
  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.ellipse(cx, cy, radiusX, radiusY, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  const targets = [
    {
      title: 'Web 完整設計器工作台',
      type: 'NEXT.JS APP ROUTER',
      sub: 'AI 排版 · 實機監聽 · 本機直寫',
      angle: -Math.PI / 2,
      accent: PALETTE.cobaltBright,
      reveal: 0.22,
    },
    {
      title: 'GitHub Pages 靜態部署',
      type: 'STATIC ZERO-BACKEND',
      sub: '純瀏覽器離線運行 · 一鍵 ZIP 匯出',
      angle: Math.PI * 0.22,
      accent: PALETTE.emeraldBright,
      reveal: 0.36,
    },
    {
      title: 'VS Code 離線 .vsix 擴充',
      type: 'EMBEDDED LOCAL SERVER',
      sub: 'Custom Editor 雙向同步 · 內網可用',
      angle: Math.PI * 0.78,
      accent: PALETTE.amberBright,
      reveal: 0.5,
    },
  ];

  const cardW = Math.min(204, width * 0.27);
  const cardH = 66;

  targets.forEach((tg, idx) => {
    const t = easeOutBack(segment(progress, tg.reveal, tg.reveal + 0.18));
    if (t > 0.3) emitCue('pulse', `ch8-target-${idx}`, idx + 1);
    const drift = reducedMotion ? 0 : Math.sin(timeMs * 0.0012 + idx * 2) * 4;
    const tx = cx + Math.cos(tg.angle) * radiusX - cardW / 2;
    const ty = cy + Math.sin(tg.angle) * radiusY - cardH / 2 + drift;

    // Connect core to runtime target
    drawFlowEdge(ctx, {
      from: { x: cx, y: cy },
      to: { x: tx + cardW / 2, y: ty + cardH / 2 },
      color: tg.accent,
      drawProgress: clamp01(t),
      alpha: 0.8,
      pulseT: !reducedMotion && t > 0.85 ? ((timeMs * 0.0006 + idx * 0.33) % 1) : null,
    });

    drawSagaNode(ctx, {
      x: tx,
      y: ty,
      w: cardW,
      h: cardH,
      typeLabel: tg.type,
      title: tg.title,
      subtitle: tg.sub,
      accentColor: tg.accent,
      alpha: clamp01(t),
      highlighted: progress > 0.72,
    });
  });

  // Central Unified Engine Core
  const coreW = Math.min(212, width * 0.28);
  const coreH = 72;
  const corePulse = !reducedMotion ? (timeMs % 2200) / 2200 : undefined;
  drawSagaNode(ctx, {
    x: cx - coreW / 2,
    y: cy - coreH / 2,
    w: coreW,
    h: coreH,
    typeLabel: 'UNIFIED CORE ENGINE',
    title: 'Seata Saga 同源核心',
    subtitle: '畫布 · 模擬 · IR 編譯 · 100% 離線',
    accentColor: PALETTE.cobaltBright,
    alpha: clamp01(coreReveal),
    highlighted: true,
    pulsePhase: corePulse,
  });
}
