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
// PS Chapter 05: Tab 3 — 21 E2E Scenarios Assertion Matrix & 93% Coverage
// ============================================================================
const PS_SCENARIOS: Array<{ code: string; name: string; group: 'A' | 'U' | 'B' | 'CDE' }> = [
  { code: 'A1', name: '正向現金繳款', group: 'A' },
  { code: 'A2', name: '核心失敗回沖', group: 'A' },
  { code: 'A3', name: '回沖失敗開案', group: 'A' },
  { code: 'A4', name: '額度不足拒決', group: 'A' },
  { code: 'A5', name: '風控攔截退回', group: 'A' },
  { code: 'U1', name: '逾時反查成功', group: 'U' },
  { code: 'U2', name: '逾時反查失敗', group: 'U' },
  { code: 'U3', name: '待查證開工單', group: 'U' },
  { code: 'B1', name: '當日取消成功', group: 'B' },
  { code: 'B2', name: '取消鎖防重入', group: 'B' },
  { code: 'B3', name: '跨日禁止取消', group: 'B' },
  { code: 'B4', name: '取消沖銷補償', group: 'B' },
  { code: 'B5', name: '重複取消冪等', group: 'B' },
  { code: 'B6', name: '原單不存在', group: 'B' },
  { code: 'C1', name: 'Schema 必填攔截', group: 'CDE' },
  { code: 'C2', name: '金額正則檢核', group: 'CDE' },
  { code: 'C3', name: '保留鍵防偽清除', group: 'CDE' },
  { code: 'D1', name: '冪等重放回傳', group: 'CDE' },
  { code: 'D2', name: 'In-Flight 併發鎖', group: 'CDE' },
  { code: 'E1', name: '四眼自審阻擋', group: 'CDE' },
  { code: 'E2', name: '覆核放行對帳', group: 'CDE' },
];

export function renderPsScenariosE2eScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, interactive, emitCue } = s;

  const groupFilter = interactive.psScenarioGroup;

  drawSceneCaption(
    ctx,
    '05',
    '分頁 3：21 組劇本 E2E 斷言矩陣 · 93% 節點覆蓋率熱力圖',
    `tests/scenarios.yaml 全劇本自動迴歸驗證 · 當前篩選群組：${
      groupFilter === 'ALL' ? '全部 21 劇本' : `${groupFilter} 類情境`
    }`
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 80;
  const stageW = width - padX * 2;
  const stageH = height - topY - 34;

  const passedTotal = Math.min(21, Math.floor(segment(progress, 0.06, 0.78) * 21.99));
  if (passedTotal > 0) emitCue('pass', `ps5-pass-${passedTotal}`, passedTotal);

  const covNodes = Math.min(51, Math.round((passedTotal / 21) * 51));
  const covPct = Math.round((covNodes / 55) * 100);

  // Top Metric Strip (Coverage Gauge + Assertion Counters)
  const topBarH = 74;
  drawPanelFrame(
    ctx,
    padX,
    topY,
    stageW,
    topBarH,
    `批次執行統計 · ${passedTotal} PASS / 0 FAIL · 節點覆蓋率 ${covNodes}/55 (${covPct}%)`,
    PALETTE.emeraldBright,
    1
  );

  const barX = padX + 14;
  const barY = topY + 42;
  const barW = stageW - 28;
  ctx.save();
  ctx.fillStyle = 'rgba(7, 12, 23, 0.8)';
  roundRectPath(ctx, barX, barY, barW, 14, 7);
  ctx.fill();
  ctx.fillStyle = PALETTE.emerald;
  roundRectPath(ctx, barX, barY, Math.max(8, barW * (covPct / 100)), 14, 7);
  ctx.fill();

  ctx.font = '600 9.5px "JetBrains Mono", monospace';
  ctx.fillStyle = PALETTE.bg;
  ctx.textBaseline = 'middle';
  if (covPct > 18) {
    ctx.fillText(`NODE COVERAGE ${covPct}% (${covNodes}/55)`, barX + 10, barY + 7.5);
  }
  ctx.restore();

  // Bottom 2-Column Split: Left 72% 21-Scenario Grid | Right 26% Live Assertion & Coverage Heatmap
  const bodyY = topY + topBarH + 14;
  const bodyH = stageH - topBarH - 14;
  const rightW = Math.min(230, stageW * 0.28);
  const leftW = stageW - rightW - 14;
  const rightX = padX + leftW + 14;

  drawPanelFrame(ctx, padX, bodyY, leftW, bodyH, '21 組業務情境自動化矩陣', PALETTE.cobaltBright, 1);

  const cols = 3;
  const rows = 7;
  const cellGap = 7;
  const gx = padX + 12;
  const gy = bodyY + 38;
  const gw = leftW - 24;
  const gh = bodyH - 48;
  const cw = (gw - cellGap * (cols - 1)) / cols;
  const ch = (gh - cellGap * (rows - 1)) / rows;

  PS_SCENARIOS.forEach((sc, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = gx + c * (cw + cellGap);
    const y = gy + r * (ch + cellGap);
    const passed = idx < passedTotal;
    const running = idx === passedTotal && passedTotal < 21;
    const matchesFilter = groupFilter === 'ALL' || sc.group === groupFilter;

    ctx.save();
    ctx.globalAlpha = matchesFilter ? 1 : 0.2;
    ctx.fillStyle = passed
      ? 'rgba(16, 185, 129, 0.14)'
      : running
        ? PALETTE.cobaltSoft
        : 'rgba(7, 12, 23, 0.72)';
    roundRectPath(ctx, x, y, cw, ch, 5);
    ctx.fill();
    ctx.strokeStyle = passed
      ? 'rgba(16, 185, 129, 0.48)'
      : running
        ? PALETTE.cobaltBright
        : PALETTE.border;
    ctx.stroke();

    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = passed ? PALETTE.emeraldBright : running ? PALETTE.cobaltBright : PALETTE.textMuted;
    ctx.textBaseline = 'middle';
    ctx.fillText(sc.code, x + 7, y + ch / 2);

    ctx.font = '500 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = passed ? PALETTE.textPrimary : PALETTE.textSecondary;
    ctx.fillText(truncateCanvasText(ctx, sc.name, cw - 66), x + 30, y + ch / 2);

    const statusStr = passed ? 'PASS' : running ? 'RUN' : 'WAIT';
    const sw = ctx.measureText(statusStr).width;
    ctx.font = '600 9px "JetBrains Mono", monospace';
    ctx.fillStyle = passed ? PALETTE.emeraldBright : PALETTE.textMuted;
    ctx.fillText(statusStr, x + cw - 7 - sw, y + ch / 2);
    ctx.restore();
  });

  // Right: 55-Node Mini Coverage Heatmap + Report Export
  drawPanelFrame(ctx, rightX, bodyY, rightW, bodyH, '55 節點覆蓋熱力與斷言', PALETTE.indigo, 1);

  const heatCols = 5;
  const heatRows = 11;
  const hx0 = rightX + 14;
  const hy0 = bodyY + 42;
  const hw = rightW - 28;
  const hh = Math.min(148, bodyH * 0.52);
  const hCellW = (hw - 4 * (heatCols - 1)) / heatCols;
  const hCellH = (hh - 4 * (heatRows - 1)) / heatRows;

  for (let i = 0; i < 55; i++) {
    const rr = Math.floor(i / heatCols);
    const cc = i % heatCols;
    const isCovered = i < covNodes;
    ctx.fillStyle = isCovered ? PALETTE.emerald : 'rgba(51, 65, 85, 0.45)';
    roundRectPath(ctx, hx0 + cc * (hCellW + 4), hy0 + rr * (hCellH + 4), hCellW, hCellH, 2.5);
    ctx.fill();
  }

  // Assertion Verification Checklist below heatmap
  const checkY = hy0 + hh + 14;
  const checks = [
    'HTTP 狀態碼與回傳欄位比對',
    'L1 / L2 / L3 帳本斷言驗證',
    '異常工單與四眼開案驗證',
    '支援 Markdown / JSON 匯出',
  ];
  checks.forEach((ck, idx) => {
    const cy = checkY + idx * 22;
    if (cy + 14 > bodyY + bodyH - 8) return;
    ctx.font = '500 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = passedTotal > idx * 5 ? PALETTE.emeraldBright : PALETTE.textMuted;
    ctx.textBaseline = 'top';
    ctx.fillText(passedTotal > idx * 5 ? '✓' : '·', rightX + 14, cy);
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(truncateCanvasText(ctx, ck, rightW - 38), rightX + 28, cy);
  });
}

// ============================================================================
// PS Chapter 06: Tab 4 — L1–L3 Ledger, Four-Eyes Maker-Checker & Recon CSV
// ============================================================================
export function renderPsAuditFourEyesScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, interactive, emitCue } = s;

  const manualAge = interactive.psFourEyesNonce > 0 ? timeMs - interactive.psFourEyesTimeMs : 99999;
  const localT = manualAge < 6500 ? clamp01(manualAge / 6000) : progress;

  const caseOpened = localT >= 0.14;
  const makerSubmitted = localT >= 0.34;
  const selfApproveBlocked = localT >= 0.52;
  const checkerApproved = localT >= 0.74;
  const reconAligned = localT >= 0.86;

  if (caseOpened) emitCue('pulse', `ps6-open-${interactive.psFourEyesNonce}`, 1);
  if (selfApproveBlocked) emitCue('fault', `ps6-block-${interactive.psFourEyesNonce}`);
  if (checkerApproved) emitCue('pass', `ps6-approve-${interactive.psFourEyesNonce}`, 5);

  drawSceneCaption(
    ctx,
    '06',
    '分頁 4：L1–L3 企業稽核帳本 · 四眼覆核防自審與跨主機對帳',
    checkerApproved
      ? '覆核員 supervisor_02 放行結案 → 核心主機與信用卡主機對帳視圖 100% 齊平（可匯出 CSV）'
      : selfApproveBlocked
        ? '安全攔截：經辦 teller_01 嘗試自行核准工單 → 系統強制阻斷（四眼覆核原則）'
        : '即時寫入 L1 實例、L2 拒絕稽核、L3 Step Journal 與業務鎖，自動開立異常工單'
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 80;
  const stageW = width - padX * 2;
  const stageH = height - topY - 34;

  // Top Row: 4 Enterprise Ledger Stores
  const topH = Math.min(110, stageH * 0.31);
  const gap = 12;
  const lCardW = (stageW - gap * 3) / 4;

  const ledgers = [
    { id: 'L1', title: 'L1 流程實例帳本', metric: 'SU: 18 · COMP: 3', sub: 'engineStatus · correlationId', accent: PALETTE.cobaltBright },
    { id: 'L2', title: 'L2 前置拒絕稽核', metric: 'REJECTED: 4', sub: 'Schema / 業務檢核阻擋紀錄', accent: PALETTE.amberBright },
    { id: 'L3', title: 'L3 Step Journal', metric: 'STEPS: 164', sub: '每步外部 HTTP 呼叫歷程', accent: PALETTE.cyan },
    { id: 'LOCK', title: '業務鎖與維運告警', metric: checkerApproved ? 'ALERTS: 0' : 'CASE OPEN: 1', sub: 'BusinessLock · OpsAlert', accent: checkerApproved ? PALETTE.emeraldBright : PALETTE.roseBright },
  ];

  ledgers.forEach((lg, idx) => {
    const lx = padX + idx * (lCardW + gap);
    ctx.save();
    ctx.fillStyle = PALETTE.surface;
    roundRectPath(ctx, lx, topY, lCardW, topH, 8);
    ctx.fill();
    ctx.save();
    roundRectPath(ctx, lx, topY, lCardW, topH, 8);
    ctx.clip();
    ctx.fillStyle = lg.accent;
    ctx.fillRect(lx, topY, lCardW, 2);
    ctx.restore();
    ctx.strokeStyle = PALETTE.border;
    ctx.stroke();

    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = lg.accent;
    ctx.textBaseline = 'top';
    ctx.fillText(lg.id, lx + 12, topY + 11);

    ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = PALETTE.textPrimary;
    ctx.fillText(truncateCanvasText(ctx, lg.title, lCardW - 24), lx + 12, topY + 28);

    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillStyle = lg.accent;
    ctx.fillText(lg.metric, lx + 12, topY + 52);

    ctx.font = '400 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(truncateCanvasText(ctx, lg.sub, lCardW - 24), lx + 12, topY + 74);
    ctx.restore();
  });

  // Bottom Split: Left 64% Four-Eyes Maker-Checker Workflow | Right 34% Core vs Card Reconciliation CSV
  const botY = topY + topH + 16;
  const botH = stageH - topH - 16;
  const reconW = Math.min(276, stageW * 0.34);
  const fourW = stageW - reconW - 14;
  const reconX = padX + fourW + 14;

  drawPanelFrame(
    ctx,
    padX,
    botY,
    fourW,
    botH,
    '四眼覆核（Maker-Checker）異常工單處置流程',
    checkerApproved ? PALETTE.emeraldBright : selfApproveBlocked ? PALETTE.roseBright : PALETTE.amberBright,
    1
  );

  const fNodeW = Math.min(138, (fourW - 60) / 3);
  const fNodeH = 58;
  const fGap = (fourW - 36 - fNodeW * 3) / 2;
  const fRow1Y = botY + 48;
  const fRow2Y = botY + botH - fNodeH - 26;

  const pCase = { x: padX + 18, y: fRow1Y };
  const pMaker = { x: padX + 18 + fNodeW + fGap, y: fRow1Y };
  const pBlock = { x: padX + 18 + (fNodeW + fGap) * 2, y: fRow1Y };
  const pChecker = { x: padX + 18 + fNodeW + fGap, y: fRow2Y };
  const pClosed = { x: padX + 18 + (fNodeW + fGap) * 2, y: fRow2Y };

  // Edges for Four-Eyes flow
  drawFlowEdge(ctx, {
    from: { x: pCase.x + fNodeW, y: pCase.y + fNodeH / 2 },
    to: { x: pMaker.x, y: pMaker.y + fNodeH / 2 },
    color: makerSubmitted ? PALETTE.cobaltBright : PALETTE.borderStrong,
  });
  drawFlowEdge(ctx, {
    from: { x: pMaker.x + fNodeW, y: pMaker.y + fNodeH / 2 },
    to: { x: pBlock.x, y: pBlock.y + fNodeH / 2 },
    color: selfApproveBlocked ? PALETTE.roseBright : PALETTE.textMuted,
    dashed: true,
    label: selfApproveBlocked ? '同人攔截' : undefined,
  });
  drawFlowEdge(ctx, {
    from: { x: pMaker.x + fNodeW / 2, y: pMaker.y + fNodeH },
    to: { x: pChecker.x + fNodeW / 2, y: pChecker.y },
    color: checkerApproved ? PALETTE.emeraldBright : PALETTE.cobaltBright,
    pulseT: !reducedMotion && selfApproveBlocked && !checkerApproved ? (timeMs * 0.0012) % 1 : null,
  });
  drawFlowEdge(ctx, {
    from: { x: pChecker.x + fNodeW, y: pChecker.y + fNodeH / 2 },
    to: { x: pClosed.x, y: pClosed.y + fNodeH / 2 },
    color: checkerApproved ? PALETTE.emeraldBright : PALETTE.borderStrong,
  });

  drawSagaNode(ctx, {
    x: pCase.x,
    y: pCase.y,
    w: fNodeW,
    h: fNodeH,
    typeLabel: 'OPS CASE',
    title: '回沖失敗開案',
    subtitle: 'CASE-2026-009',
    accentColor: caseOpened ? PALETTE.amberBright : PALETTE.textMuted,
    statusTag: caseOpened ? 'OPEN' : undefined,
  });
  drawSagaNode(ctx, {
    x: pMaker.x,
    y: pMaker.y,
    w: fNodeW,
    h: fNodeH,
    typeLabel: 'MAKER 經辦',
    title: 'teller_01 提交',
    subtitle: '人工調帳決議',
    accentColor: makerSubmitted ? PALETTE.cobaltBright : PALETTE.textMuted,
    highlighted: makerSubmitted && !selfApproveBlocked,
  });
  drawSagaNode(ctx, {
    x: pBlock.x,
    y: pBlock.y,
    w: fNodeW,
    h: fNodeH,
    typeLabel: 'SELF-APPROVE',
    title: 'teller_01 自審',
    subtitle: '403 四眼規則阻斷',
    accentColor: selfApproveBlocked ? PALETTE.roseBright : PALETTE.textMuted,
    alpha: selfApproveBlocked ? 1 : 0.4,
    highlighted: selfApproveBlocked && !checkerApproved,
    pulsePhase: selfApproveBlocked && !checkerApproved && !reducedMotion ? (timeMs % 1000) / 1000 : undefined,
    statusTag: selfApproveBlocked ? 'BLOCKED' : undefined,
  });
  drawSagaNode(ctx, {
    x: pChecker.x,
    y: pChecker.y,
    w: fNodeW,
    h: fNodeH,
    typeLabel: 'CHECKER 覆核',
    title: 'supervisor_02',
    subtitle: '獨立身分複核放行',
    accentColor: checkerApproved ? PALETTE.emeraldBright : PALETTE.indigo,
    highlighted: checkerApproved,
  });
  drawSagaNode(ctx, {
    x: pClosed.x,
    y: pClosed.y,
    w: fNodeW,
    h: fNodeH,
    typeLabel: 'RESOLVED',
    title: '工單核准結案',
    subtitle: '寫入稽核不可變紀錄',
    accentColor: checkerApproved ? PALETTE.emeraldBright : PALETTE.textMuted,
    alpha: checkerApproved ? 1 : 0.4,
    statusTag: checkerApproved ? 'CLOSED' : undefined,
  });

  // Right: Reconciliation CSV Matrix
  drawPanelFrame(ctx, reconX, botY, reconW, botH, '跨主機對帳視圖 · CSV 匯出', PALETTE.emeraldBright, 1);

  const reconRows = [
    { id: 'TX-104', core: 'POSTED', card: 'POSTED', match: true },
    { id: 'TX-105', core: 'REVERSED', card: 'CANCELLED', match: true },
    { id: 'TX-106', core: 'MANUAL_FIX', card: checkerApproved ? 'ALIGNED' : 'PENDING', match: checkerApproved },
    { id: 'TX-107', core: 'POSTED', card: 'POSTED', match: true },
  ];

  reconRows.forEach((rw, idx) => {
    const ry = botY + 44 + idx * 34;
    if (ry + 28 > botY + botH - 36) return;
    ctx.save();
    ctx.fillStyle = rw.match ? 'rgba(16, 185, 129, 0.1)' : 'rgba(245, 158, 11, 0.14)';
    roundRectPath(ctx, reconX + 12, ry, reconW - 24, 27, 5);
    ctx.fill();
    ctx.strokeStyle = rw.match ? 'rgba(16, 185, 129, 0.35)' : PALETTE.amberBright;
    ctx.stroke();

    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = PALETTE.textPrimary;
    ctx.textBaseline = 'middle';
    ctx.fillText(rw.id, reconX + 20, ry + 13.5);
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(`${rw.core} / ${rw.card}`, reconX + 70, ry + 13.5);
    ctx.fillStyle = rw.match ? PALETTE.emeraldBright : PALETTE.amberBright;
    const tag = rw.match ? '平帳' : '待核';
    const tw = ctx.measureText(tag).width;
    ctx.fillText(tag, reconX + reconW - 20 - tw, ry + 13.5);
    ctx.restore();
  });

  ctx.save();
  ctx.font = '600 10px "JetBrains Mono", monospace';
  ctx.fillStyle = reconAligned ? PALETTE.emeraldBright : PALETTE.textMuted;
  ctx.textBaseline = 'middle';
  ctx.fillText(
    reconAligned ? 'reconciliation_20261208.csv · 已就緒' : '等待異常工單結案以產出對帳報表…',
    reconX + 14,
    botY + botH - 18
  );
  ctx.restore();
}

// ============================================================================
// PS Chapter 07: Tab 5 — Contract Diagnostics, 23-File Lineage & Live Ports
// ============================================================================
export function renderPsDiagnosticsLiveScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, interactive, emitCue } = s;

  const liveOn = interactive.psLivePortsActive;

  drawSceneCaption(
    ctx,
    '07',
    '分頁 5：契約診斷、23 檔血緣與本機實機 HTTP Port 監聽',
    liveOn
      ? '本機實機模式：啟動真實 localhost:8080 (Entry) 與 :8091 (Mock) 供 curl / Postman 實測並熱套用畫布'
      : '純瀏覽器離線模式：跨檔案契約診斷 0 ERR · 0 WARN，零後端依賴即可相容 GitHub Pages 執行'
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 80;
  const stageW = width - padX * 2;
  const stageH = height - topY - 34;

  const gap = 16;
  const leftW = stageW * 0.52 - gap / 2;
  const rightW = stageW * 0.48 - gap / 2;
  const rightX = padX + leftW + gap;

  // Left: Contract Diagnostics & 23-File Cross-Reference Lineage Graph
  drawPanelFrame(
    ctx,
    padX,
    topY,
    leftW,
    stageH,
    '跨檔案契約診斷 · 0 ERR · 0 WARN · 23 檔血緣',
    PALETTE.emeraldBright,
    1
  );

  const lCx = padX + leftW / 2;
  const lCy = topY + stageH * 0.44;
  const rx = Math.min(leftW * 0.31, 138);
  const ry = Math.min(stageH * 0.24, 86);
  const nw = Math.min(134, leftW * 0.36);
  const nh = 52;

  const domains = [
    { label: 'OPENAPI', title: '2 內 + 6 外契約', sub: 'operationId 100% 對應', angle: -Math.PI * 0.72, accent: PALETTE.cobaltBright },
    { label: 'MOCK RULES', title: '6 份規則全覆蓋', sub: 'SpringEL 語法 0 錯', angle: -Math.PI * 0.28, accent: PALETTE.amberBright },
    { label: 'SAGA GRAPH', title: '1 父 2 子狀態機', sub: '節點與補償目標齊全', angle: Math.PI * 0.28, accent: PALETTE.emeraldBright },
    { label: 'JAVA BEANS', title: 'Bean 與 JSON Stub', sub: 'OmniCashValidator', angle: Math.PI * 0.72, accent: PALETTE.indigo },
  ];

  // Draw lineage mesh edges between all 4 domains
  const pts = domains.map((d) => ({
    x: lCx + Math.cos(d.angle) * rx,
    y: lCy + Math.sin(d.angle) * ry,
  }));
  for (let i = 0; i < pts.length; i++) {
    const next = pts[(i + 1) % pts.length];
    drawFlowEdge(ctx, {
      from: pts[i],
      to: next,
      color: domains[i].accent,
      alpha: 0.72,
      pulseT: !reducedMotion ? ((timeMs * 0.0007 + i * 0.25) % 1) : null,
    });
  }

  domains.forEach((d, idx) => {
    const pt = pts[idx];
    const t = easeOutBack(segment(progress, 0.06 + idx * 0.08, 0.22 + idx * 0.08));
    if (t > 0.4) emitCue('pulse', `ps7-dom-${idx}`, idx);
    drawSagaNode(ctx, {
      x: pt.x - nw / 2,
      y: pt.y - nh / 2,
      w: nw,
      h: nh,
      typeLabel: d.label,
      title: d.title,
      subtitle: d.sub,
      accentColor: d.accent,
      alpha: clamp01(t),
      statusTag: '0 ERR',
    });
  });

  // File lineage status bar at bottom of left panel
  ctx.save();
  ctx.fillStyle = 'rgba(7, 12, 23, 0.8)';
  roundRectPath(ctx, padX + 12, topY + stageH - 52, leftW - 24, 38, 6);
  ctx.fill();
  ctx.strokeStyle = PALETTE.border;
  ctx.stroke();
  ctx.font = '500 10px "JetBrains Mono", monospace';
  ctx.fillStyle = PALETTE.emeraldBright;
  ctx.textBaseline = 'middle';
  ctx.fillText(
    truncateCanvasText(ctx, '23 檔案盤點：19 執行期啟用 · 3 靜態契約 · 1 輔助腳本', leftW - 44),
    padX + 22,
    topY + stageH - 33
  );
  ctx.restore();

  // Right: Live Local HTTP Ports (:8080 / :8091) + Live Canvas Sync
  drawPanelFrame(
    ctx,
    rightX,
    topY,
    rightW,
    stageH,
    liveOn ? '本機 HTTP 實機監聽 · LISTENING' : '純瀏覽器離線模式（靜態相容）',
    liveOn ? PALETTE.emeraldBright : PALETTE.cyan,
    1
  );

  const pW = rightW - 32;
  const pX = rightX + 16;

  // External Client (curl / Postman) -> Port :8080 -> ProjectSession -> Port :8091
  const box1Y = topY + 46;
  const box2Y = box1Y + 86;
  const box3Y = box2Y + 86;

  drawFlowEdge(ctx, {
    from: { x: pX + pW / 2, y: box1Y + 52 },
    to: { x: pX + pW / 2, y: box2Y },
    color: liveOn ? PALETTE.emeraldBright : PALETTE.textMuted,
    pulseT: !reducedMotion && liveOn ? (timeMs * 0.001) % 1 : null,
    label: liveOn ? '真實 TCP HTTP' : '瀏覽器內部呼叫',
  });
  drawFlowEdge(ctx, {
    from: { x: pX + pW / 2, y: box2Y + 52 },
    to: { x: pX + pW / 2, y: box3Y },
    color: PALETTE.cobaltBright,
    dashed: true,
    pulseT: !reducedMotion ? ((timeMs * 0.001 + 0.5) % 1) : null,
    label: '熱套用畫布雙向同步',
  });

  drawSagaNode(ctx, {
    x: pX,
    y: box1Y,
    w: pW,
    h: 52,
    typeLabel: liveOn ? 'EXTERNAL CLIENT' : 'IN-BROWSER UI',
    title: liveOn ? 'curl / Postman / 自動化腳本' : '瀏覽器端 Entry API 工作台',
    subtitle: liveOn ? 'POST http://localhost:8080/Omni/...' : '無須啟動本地 TCP 連接埠',
    accentColor: liveOn ? PALETTE.emeraldBright : PALETTE.cyan,
    highlighted: liveOn,
  });

  drawSagaNode(ctx, {
    x: pX,
    y: box2Y,
    w: pW,
    h: 52,
    typeLabel: liveOn ? 'LIVE HTTP LISTENERS' : 'VIRTUAL RUNTIME',
    title: liveOn ? 'Entry :8080  ·  Mock Server :8091' : '瀏覽器同源 ProjectSession',
    subtitle: liveOn ? '與瀏覽器畫面即時同步執行歷程' : '100% 離線相容 GitHub Pages',
    accentColor: liveOn ? PALETTE.emeraldBright : PALETTE.cobaltBright,
    pulsePhase: liveOn && !reducedMotion ? (timeMs % 1500) / 1500 : undefined,
    statusTag: liveOn ? 'ACTIVE' : 'OFFLINE',
  });

  drawSagaNode(ctx, {
    x: pX,
    y: box3Y,
    w: pW,
    h: 52,
    typeLabel: 'LIVE CANVAS SYNC',
    title: '畫布編輯 ↔ 模擬器即時熱套用',
    subtitle: '修改狀態機免重匯資料夾即刻生效',
    accentColor: PALETTE.indigo,
  });
}

// ============================================================================
// PS Chapter 08: Pure Java Spring Boot 3.4 Export Studio & Safe Merge Diff
// ============================================================================
export function renderPsCodegenExportScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, interactive, emitCue } = s;

  const isDiffView = interactive.psExportView === 'feature-diff';

  drawSceneCaption(
    ctx,
    '08',
    isDiffView
      ? '延伸交付：僅匯出 Feature 模組 · 安全增量合併 Diff 與 6 項靜態稽核'
      : '延伸交付：純 Java Spring Boot 3.4 多模組專案匯出與節點碼追蹤',
    isDiffView
      ? 'SHA-256 .codegen-manifest.json 保護人工客製碼 · @codegen POM 標記自動掛載 · Patch ZIP 下載'
      : '零 Seata 狀態機引擎依賴 · 基底與 Feature 嚴格物理分離 · 6/6 免 JDK 離線靜態稽核 · ./mvnw test'
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 80;
  const stageW = width - padX * 2;
  const stageH = height - topY - 34;

  const gap = 16;
  const leftW = stageW * 0.45 - gap / 2;
  const rightW = stageW * 0.55 - gap / 2;
  const rightX = padX + leftW + gap;

  if (!isDiffView) {
    // View A: Full Pure Java Spring Boot Multi-Module + Node Traceability
    drawPanelFrame(
      ctx,
      padX,
      topY,
      leftW,
      stageH,
      'Saga 節點 → 純 Java 行號追蹤',
      PALETTE.cobaltBright,
      1
    );

    const tracePairs = [
      { saga: 'ValidateBusinessRule', java: 'L42–51  validator.validate(cmd);' },
      { saga: 'CardHostRepay', java: 'L54–68  scope.register(card::cancel);' },
      { saga: 'CoreCashDeposit', java: 'L71–85  coreClient.deposit(cmd);' },
      { saga: 'CompensationScope', java: 'L88–96  catch (e) { scope.rollback(); }' },
    ];
    const activePairIdx = Math.floor(segment(progress, 0.05, 0.95) * tracePairs.length) % tracePairs.length;
    emitCue('pulse', `ps8-trace-${activePairIdx}`, activePairIdx);

    const rowH = Math.min(62, (stageH - 54) / 4 - 8);
    tracePairs.forEach((tp, idx) => {
      const ty = topY + 40 + idx * (rowH + 8);
      const isAct = idx === activePairIdx;
      ctx.save();
      ctx.fillStyle = isAct ? PALETTE.cobaltSoft : 'rgba(7, 12, 23, 0.76)';
      roundRectPath(ctx, padX + 12, ty, leftW - 24, rowH, 6);
      ctx.fill();
      ctx.strokeStyle = isAct ? PALETTE.cobaltBright : PALETTE.border;
      ctx.lineWidth = isAct ? 1.4 : 1;
      ctx.stroke();

      ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = isAct ? PALETTE.cobaltBright : PALETTE.textSecondary;
      ctx.textBaseline = 'top';
      ctx.fillText(`Saga 節點 · ${tp.saga}`, padX + 20, ty + 9);

      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillStyle = isAct ? PALETTE.textPrimary : PALETTE.textMuted;
      ctx.fillText(truncateCanvasText(ctx, tp.java, leftW - 44), padX + 20, ty + 29);
      ctx.restore();
    });

    // Right: 5 Maven Modules + 6/6 Offline Static Audit
    drawPanelFrame(
      ctx,
      rightX,
      topY,
      rightW,
      stageH,
      'Spring Boot 3.4 多模組產出（零狀態機引擎）',
      PALETTE.emeraldBright,
      1
    );

    const mods = [
      { id: 'platform-spi/', desc: '共用介面契約（單向依賴邊界）', accent: PALETTE.cobaltBright },
      { id: 'platform-core/', desc: 'ExprOps · CompensationScope · 四眼稽核 · Flyway', accent: PALETTE.cobaltBright },
      { id: 'features/feature-omni-cash/', desc: '純 Java Orchestrator · Record/POJO · 21 JUnit + ArchUnit', accent: PALETTE.emeraldBright },
      { id: 'app-runtime/ + mock-server-app/', desc: 'Spring Boot 3.4 啟動殼層 · Swagger · CI · Dockerfile', accent: PALETTE.amberBright },
    ];
    const mH = 48;
    mods.forEach((m, idx) => {
      const my = topY + 40 + idx * (mH + 8);
      const rev = easeOutCubic(segment(progress, 0.08 + idx * 0.1, 0.24 + idx * 0.1));
      drawSagaNode(ctx, {
        x: rightX + 12,
        y: my,
        w: rightW - 24,
        h: mH,
        typeLabel: idx < 2 ? 'PLATFORM BASE' : idx === 2 ? 'FEATURE MODULE' : 'RUNTIME & CI',
        title: m.id,
        subtitle: m.desc,
        accentColor: m.accent,
        alpha: rev,
        highlighted: idx === 2 && progress > 0.5,
      });
    });

    // 6-Point Offline Static Audit strip at bottom right
    const auditY = topY + stageH - 54;
    ctx.save();
    ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
    roundRectPath(ctx, rightX + 12, auditY, rightW - 24, 40, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.45)';
    ctx.stroke();
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillStyle = PALETTE.emeraldBright;
    ctx.textBaseline = 'middle';
    ctx.fillText(
      truncateCanvasText(ctx, '✓ 6/6 免 JDK 離線靜態稽核通過 · ./mvnw test 21/21 PASS', rightW - 44),
      rightX + 22,
      auditY + 20
    );
    ctx.restore();
  } else {
    // View B: Incremental Feature Merge Diff & SHA-256 Manifest Protection
    drawPanelFrame(
      ctx,
      padX,
      topY,
      leftW,
      stageH,
      'app-runtime/pom.xml · @codegen 增量修補',
      PALETTE.amberBright,
      1
    );

    const diffLines = [
      { sign: ' ', text: '<dependencies>' },
      { sign: ' ', text: '  <!-- @codegen:feature-dependencies:start -->' },
      { sign: ' ', text: '  <dependency>feature-omni-cash</dependency>' },
      { sign: '+', text: '  <dependency>feature-atm-withdrawal</dependency>' },
      { sign: ' ', text: '  <!-- @codegen:feature-dependencies:end -->' },
      { sign: ' ', text: '</dependencies>' },
      { sign: ' ', text: '' },
      { sign: ' ', text: '# .codegen-manifest.json (SHA-256)' },
      { sign: '+', text: 'MANIFEST_MERGE · 保留既有 Feature 雜湊基準' },
      { sign: '✓', text: '*FlowHooks.java · 永久保留人工客製碼' },
    ];
    const lh = Math.min(24, (stageH - 52) / diffLines.length);
    diffLines.forEach((dl, idx) => {
      const ly = topY + 42 + idx * lh;
      ctx.save();
      if (dl.sign === '+') {
        ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
        ctx.fillRect(padX + 8, ly - 3, leftW - 16, lh - 2);
      }
      ctx.font = '500 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle =
        dl.sign === '+'
          ? PALETTE.emeraldBright
          : dl.sign === '✓'
            ? PALETTE.cyan
            : PALETTE.textSecondary;
      ctx.textBaseline = 'top';
      ctx.fillText(truncateCanvasText(ctx, `${dl.sign} ${dl.text}`, leftW - 24), padX + 14, ly);
      ctx.restore();
    });

    drawPanelFrame(
      ctx,
      rightX,
      topY,
      rightW,
      stageH,
      '逐檔衝突裁決與 6 項離線靜態稽核',
      PALETTE.emeraldBright,
      1
    );

    const rules = [
      { k: 'JAVA 詞法與括號閉合', v: 'PASS' },
      { k: 'Package 與目錄一致性', v: 'PASS' },
      { k: '零 Seata 狀態機引擎依賴', v: 'PASS' },
      { k: 'POM @codegen 標記完整', v: 'PASS' },
      { k: 'AutoConfiguration SPI 對應', v: 'PASS' },
      { k: 'Patch ZIP 補丁與衝突裁決', v: 'READY' },
    ];
    rules.forEach((r, idx) => {
      const ry = topY + 44 + idx * Math.min(44, (stageH - 58) / 6);
      ctx.save();
      ctx.fillStyle = 'rgba(7, 12, 23, 0.76)';
      roundRectPath(ctx, rightX + 12, ry, rightW - 24, 34, 6);
      ctx.fill();
      ctx.strokeStyle = PALETTE.border;
      ctx.stroke();

      ctx.font = '500 10.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = PALETTE.textPrimary;
      ctx.textBaseline = 'middle';
      ctx.fillText(truncateCanvasText(ctx, r.k, rightW - 92), rightX + 22, ry + 17);

      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = PALETTE.emeraldBright;
      const vw = ctx.measureText(r.v).width;
      ctx.fillText(r.v, rightX + rightW - 22 - vw, ry + 17);
      ctx.restore();
    });
  }

  // Subtle connecting beam between Left and Right panels
  drawFlowEdge(ctx, {
    from: { x: padX + leftW, y: topY + stageH * 0.48 },
    to: { x: rightX, y: topY + stageH * 0.48 },
    color: PALETTE.cobaltBright,
    pulseT: !reducedMotion ? (timeMs * 0.001) % 1 : null,
  });
}
