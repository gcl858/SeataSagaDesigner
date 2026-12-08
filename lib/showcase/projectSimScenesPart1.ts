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
// PS Chapter 01: Feature Bundle Auto-Discovery & 5-Tab Workbench Architecture
// ============================================================================
export function renderPsDiscoveryScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, pointer, hitboxes, emitCue } = s;

  drawSceneCaption(
    ctx,
    '01',
    'Feature 專案自動探索 · 五大工作分頁零後端裝配',
    'omni-cash-transaction (23+ 檔案) → ProjectLoader → 瀏覽器端 ProjectSimulatorSession 全鏈路引擎'
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 82;
  const stageW = width - padX * 2;
  const stageH = height - topY - 34;

  const leftW = Math.min(238, stageW * 0.29);
  const rightW = Math.min(248, stageW * 0.3);
  const centerW = stageW - leftW - rightW - 56;
  const leftX = padX;
  const centerX = leftX + leftW + 28;
  const rightX = centerX + centerW + 28;

  const tLeft = easeOutCubic(segment(progress, 0.02, 0.22));
  const tCenter = easeOutBack(segment(progress, 0.2, 0.44));
  const tRight = easeOutCubic(segment(progress, 0.42, 0.78));

  if (tCenter > 0.4) emitCue('pulse', 'ps1-core', 2);

  // Left: Feature Project Folder (23+ files)
  drawPanelFrame(
    ctx,
    leftX,
    topY,
    leftW,
    stageH,
    'Feature 資料夾 · 23+ 檔案',
    PALETTE.cyan,
    tLeft
  );

  const fileGroups = [
    { id: 'fg-meta', file: 'feature.yaml', desc: '專案中繼與入口宣告', accent: PALETTE.cyan, tab: 'tab-validator' },
    { id: 'fg-internal', file: 'specs/internal/*.yaml', desc: '2 支內部入口 OpenAPI', accent: PALETTE.cobaltBright, tab: 'tab-api' },
    { id: 'fg-external', file: 'specs/external/*.yaml', desc: '6 支外部主機 OpenAPI', accent: PALETTE.amberBright, tab: 'tab-mock' },
    { id: 'fg-mocks', file: '_mocks/*.rules.yaml', desc: '6 份 SpringEL 條件規則', accent: PALETTE.amberBright, tab: 'tab-mock' },
    { id: 'fg-saga', file: 'statelang/*.saga.yaml', desc: '1 父 2 子 Seata 狀態機', accent: PALETTE.emeraldBright, tab: 'tab-api' },
    { id: 'fg-services', file: 'services/*.java / .js', desc: '真實業務規則驗證器', accent: PALETTE.indigo, tab: 'tab-validator' },
    { id: 'fg-recon', file: 'reconciliation/ · db/', desc: '對帳設定與 SQLite View', accent: PALETTE.indigo, tab: 'tab-audit' },
    { id: 'fg-tests', file: 'tests/scenarios.yaml', desc: '21 組 E2E 自動化劇本', accent: PALETTE.emeraldBright, tab: 'tab-e2e' },
  ];

  const rowH = Math.min(38, (stageH - 46) / fileGroups.length - 4);
  const fileAnchors = new Map<string, { x: number; y: number; accent: string; tab: string }>();

  fileGroups.forEach((fg, idx) => {
    const ry = topY + 36 + idx * (rowH + 4);
    const rx = leftX + 10;
    const rw = leftW - 20;
    const hovered = pointer.hoveredId === fg.id || pointer.hoveredId === fg.tab;
    fileAnchors.set(fg.id, { x: rx + rw, y: ry + rowH / 2, accent: fg.accent, tab: fg.tab });
    hitboxes.push({ id: fg.id, kind: 'module', x: rx, y: ry, w: rw, h: rowH });

    ctx.save();
    ctx.globalAlpha = tLeft;
    ctx.fillStyle = hovered ? PALETTE.surfaceRaised : 'rgba(7, 12, 23, 0.72)';
    roundRectPath(ctx, rx, ry, rw, rowH, 5);
    ctx.fill();
    ctx.strokeStyle = hovered ? fg.accent : PALETTE.border;
    ctx.lineWidth = hovered ? 1.4 : 1;
    ctx.stroke();

    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = fg.accent;
    ctx.textBaseline = 'top';
    ctx.fillText(truncateCanvasText(ctx, fg.file, rw - 16), rx + 8, ry + 6);

    ctx.font = '400 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(truncateCanvasText(ctx, fg.desc, rw - 16), rx + 8, ry + 20);
    ctx.restore();
  });

  // Center: In-Browser ProjectSimulatorSession Core
  const coreH = Math.min(230, stageH * 0.62);
  const coreY = topY + (stageH - coreH) / 2;

  ctx.save();
  ctx.globalAlpha = clamp01(tCenter);
  drawPanelFrame(
    ctx,
    centerX,
    coreY,
    centerW,
    coreH,
    'ProjectSimulatorSession',
    PALETTE.cobaltBright,
    clamp01(tCenter)
  );

  const subEngines = [
    { label: 'Entry API Gateway', sub: 'OpenAPI · BusinessKey · 防偽', accent: PALETTE.cobaltBright },
    { label: 'Saga Runtime Engine', sub: '父子狀態機 · LIFO 補償執行', accent: PALETTE.emeraldBright },
    { label: 'SpringEL Mock Engine', sub: 'AST 求值 · Chaos 故障注入', accent: PALETTE.amberBright },
    { label: 'L1–L3 State Store', sub: '實例 · 稽核 · 鎖 · 四眼工單', accent: PALETTE.indigo },
  ];
  const engH = Math.min(38, (coreH - 46) / 4 - 5);
  subEngines.forEach((eng, idx) => {
    const ey = coreY + 36 + idx * (engH + 5);
    ctx.fillStyle = 'rgba(7, 12, 23, 0.78)';
    roundRectPath(ctx, centerX + 10, ey, centerW - 20, engH, 5);
    ctx.fill();
    ctx.strokeStyle = PALETTE.border;
    ctx.stroke();
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillStyle = eng.accent;
    ctx.textBaseline = 'top';
    ctx.fillText(truncateCanvasText(ctx, eng.label, centerW - 34), centerX + 18, ey + 6);
    ctx.font = '400 9px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(truncateCanvasText(ctx, eng.sub, centerW - 34), centerX + 18, ey + 21);
  });
  ctx.restore();

  // Right: 5 Integrated Workspace Tabs
  drawPanelFrame(
    ctx,
    rightX,
    topY,
    rightW,
    stageH,
    '五大核心工作分頁',
    PALETTE.emeraldBright,
    tRight
  );

  const tabs = [
    { id: 'tab-api', num: '01', title: 'API 與流程模擬', sub: 'Entry 表單 · Crash 注入 · 除錯軸', accent: PALETTE.cobaltBright },
    { id: 'tab-mock', num: '02', title: 'Mock Server', sub: '6 外部端點 · SpringEL AST · Chaos', accent: PALETTE.amberBright },
    { id: 'tab-e2e', num: '03', title: '劇本 E2E 矩陣', sub: '21 劇本 · 93% 節點覆蓋率', accent: PALETTE.emeraldBright },
    { id: 'tab-audit', num: '04', title: '狀態與稽核帳本', sub: 'L1–L3 · 四眼覆核 · 對帳 CSV', accent: PALETTE.indigo },
    { id: 'tab-validator', num: '05', title: '契約診斷與血緣', sub: '0 ERR · 23 檔血緣 · 本機 Port', accent: PALETTE.cyan },
  ];

  const tabH = Math.min(62, (stageH - 48) / 5 - 7);
  const tabAnchors = new Map<string, { x: number; y: number; accent: string }>();

  tabs.forEach((tb, idx) => {
    const ty = topY + 38 + idx * (tabH + 7);
    const tx = rightX + 10;
    const tw = rightW - 20;
    const itemT = easeOutBack(segment(progress, 0.4 + idx * 0.06, 0.56 + idx * 0.06));
    if (itemT > 0.3) emitCue('pulse', `ps1-tab-${idx}`, idx);
    const hovered =
      pointer.hoveredId === tb.id ||
      fileGroups.some((fg) => fg.id === pointer.hoveredId && fg.tab === tb.id);

    tabAnchors.set(tb.id, { x: tx, y: ty + tabH / 2, accent: tb.accent });
    hitboxes.push({ id: tb.id, kind: 'pillar', x: tx, y: ty, w: tw, h: tabH });

    drawSagaNode(ctx, {
      x: tx,
      y: ty,
      w: tw,
      h: tabH,
      typeLabel: `TAB ${tb.num}`,
      title: tb.title,
      subtitle: tb.sub,
      accentColor: tb.accent,
      alpha: clamp01(itemT),
      hovered,
      highlighted: hovered || (progress > 0.76 && Math.floor(((progress - 0.76) / 0.24) * 5) % 5 === idx),
    });
  });

  // Connect Left Files -> Center Core -> Right Tabs
  const centerLeftPt = { x: centerX, y: coreY + coreH / 2 };
  const centerRightPt = { x: centerX + centerW, y: coreY + coreH / 2 };

  fileGroups.forEach((fg, idx) => {
    const anchor = fileAnchors.get(fg.id)!;
    const active = pointer.hoveredId === fg.id || pointer.hoveredId === fg.tab;
    drawFlowEdge(ctx, {
      from: { x: anchor.x, y: anchor.y },
      to: { x: centerLeftPt.x, y: coreY + 40 + (idx / 7) * (coreH - 60) },
      color: fg.accent,
      drawProgress: clamp01(tCenter),
      alpha: pointer.hoveredId ? (active ? 0.95 : 0.14) : 0.42,
      pulseT:
        !reducedMotion && (active || !pointer.hoveredId)
          ? ((timeMs * 0.00075 + idx * 0.12) % 1)
          : null,
    });
  });

  tabs.forEach((tb, idx) => {
    const anchor = tabAnchors.get(tb.id)!;
    const active =
      pointer.hoveredId === tb.id ||
      fileGroups.some((fg) => fg.id === pointer.hoveredId && fg.tab === tb.id);
    drawFlowEdge(ctx, {
      from: { x: centerRightPt.x, y: coreY + 46 + (idx / 4) * (coreH - 72) },
      to: { x: anchor.x, y: anchor.y },
      color: tb.accent,
      drawProgress: tRight,
      alpha: pointer.hoveredId ? (active ? 0.95 : 0.14) : 0.65,
      pulseT:
        !reducedMotion && tRight > 0.8
          ? ((timeMs * 0.0008 + idx * 0.19) % 1)
          : null,
    });
  });
}

// ============================================================================
// PS Chapter 02: Tab 1 — Entry API Gateway, Pre-Flight & Crash Fault Injection
// ============================================================================
export function renderPsEntryGatewayScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, interactive, emitCue } = s;

  const crashOn = interactive.psCrashInject;

  drawSceneCaption(
    ctx,
    '02',
    '分頁 1：Entry API 入口閘道、防偽淨化與 Crash 故障注入',
    crashOn
      ? 'Crash 注入模式：請求通過入口防護進入畫布，於核心入帳中段引爆崩潰並觸發 LIFO 回沖'
      : 'A1 正向繳款模式：自動生成 OpenAPI 表單 → 4 道入口防護 → 父子畫布 #1–#17 翠綠高亮'
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 80;
  const stageW = width - padX * 2;
  const stageH = height - topY - 36;

  // Left: Entry API Request Builder (28%)
  const formW = Math.min(244, stageW * 0.29);
  const rightW = stageW - formW - 20;
  const rightX = padX + formW + 20;

  drawPanelFrame(
    ctx,
    padX,
    topY,
    formW,
    stageH,
    'Entry API · OpenAPI 自動表單',
    PALETTE.cobaltBright,
    easeOutCubic(segment(progress, 0, 0.15))
  );

  // Inside Entry Form
  const fields = [
    { k: 'ENDPOINT', v: 'POST /Omni/{id}/Repayment', color: PALETTE.cobaltBright },
    { k: 'PRESET', v: crashOn ? 'A4 · 核心入帳中段崩潰' : 'A1 · 臨櫃現金繳款正向', color: crashOn ? PALETTE.roseBright : PALETTE.emeraldBright },
    { k: 'sequenceNumber', v: `SEQ-20261208-${String(104 + Math.floor(progress * 4)).padStart(3, '0')}`, color: PALETTE.cyan },
    { k: 'amount / ccy', v: '12,500 TWD (Regex OK)', color: PALETTE.textPrimary },
    { k: 'X-Crash-Node', v: crashOn ? 'CoreLedgerPost (INJECT)' : 'OFF (Normal Run)', color: crashOn ? PALETTE.roseBright : PALETTE.textMuted },
  ];

  fields.forEach((f, idx) => {
    const fy = topY + 40 + idx * Math.min(54, (stageH - 94) / 5);
    ctx.save();
    ctx.fillStyle = 'rgba(7, 12, 23, 0.76)';
    roundRectPath(ctx, padX + 12, fy, formW - 24, 42, 6);
    ctx.fill();
    ctx.strokeStyle = idx === 4 && crashOn ? PALETTE.roseBright : PALETTE.border;
    ctx.stroke();

    ctx.font = '500 9px "JetBrains Mono", monospace';
    ctx.fillStyle = PALETTE.textMuted;
    ctx.textBaseline = 'top';
    ctx.fillText(f.k, padX + 20, fy + 6);

    ctx.font = '600 10.5px "JetBrains Mono", monospace';
    ctx.fillStyle = f.color;
    ctx.fillText(truncateCanvasText(ctx, f.v, formW - 40), padX + 20, fy + 21);
    ctx.restore();
  });

  // Send button indicator at bottom of Entry form
  const sent = progress >= 0.14;
  ctx.save();
  ctx.fillStyle = sent ? PALETTE.cobalt : PALETTE.surfaceRaised;
  roundRectPath(ctx, padX + 12, topY + stageH - 42, formW - 24, 30, 6);
  ctx.fill();
  ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = PALETTE.textPrimary;
  ctx.textBaseline = 'middle';
  const btnLabel = sent ? '已送出 Entry API 請求 →' : '送出 Entry API 請求';
  const bw = ctx.measureText(btnLabel).width;
  ctx.fillText(btnLabel, padX + formW / 2 - bw / 2, topY + stageH - 27);
  ctx.restore();

  // Top-Right: 4-Stage Entry Gateway Guard Pipeline
  const guardH = 98;
  drawPanelFrame(ctx, rightX, topY, rightW, guardH, 'Entry Gateway 四道前置防護管線', PALETTE.cyan, 1);

  const guards = [
    { label: 'Schema 檢核', sub: 'Strict / Lenient', tAt: 0.18 },
    { label: '保留鍵淨化', sub: '清除防偽鍵', tAt: 0.27 },
    { label: 'BusinessKey', sub: '4 模式 + 冪等', tAt: 0.36 },
    { label: 'In-Flight 鎖', sub: '防並發重入', tAt: 0.44 },
  ];
  const gGap = 10;
  const gW = (rightW - 24 - gGap * 3) / 4;
  guards.forEach((g, idx) => {
    const gx = rightX + 12 + idx * (gW + gGap);
    const gy = topY + 38;
    const passed = progress >= g.tAt;
    if (passed) emitCue('pulse', `ps2-g-${idx}`, idx);
    if (idx < 3) {
      drawFlowEdge(ctx, {
        from: { x: gx + gW, y: gy + 24 },
        to: { x: gx + gW + gGap, y: gy + 24 },
        color: passed ? PALETTE.emeraldBright : PALETTE.borderStrong,
      });
    }
    drawSagaNode(ctx, {
      x: gx,
      y: gy,
      w: gW,
      h: 48,
      typeLabel: `GUARD 0${idx + 1}`,
      title: g.label,
      subtitle: g.sub,
      accentColor: passed ? PALETTE.emeraldBright : PALETTE.textMuted,
      highlighted: progress >= g.tAt - 0.04 && progress < g.tAt + 0.08,
      statusTag: passed ? 'OK' : undefined,
    });
  });

  // Bottom-Right: Live Canvas Execution Highlight (#1..#17 or Crash + LIFO)
  const canvasY = topY + guardH + 14;
  const canvasH = stageH - guardH - 14;
  drawPanelFrame(
    ctx,
    rightX,
    canvasY,
    rightW,
    canvasH,
    crashOn ? '畫布執行回放 · Crash 故障攔截與回沖' : '畫布執行回放 · #1–#17 翠綠終態 SU',
    crashOn ? PALETTE.roseBright : PALETTE.emeraldBright,
    1
  );

  const flowNodes = [
    { id: 'n1', step: '#1', title: '參數與規則檢核', sub: 'OmniCashValidator', tAt: 0.5 },
    { id: 'n2', step: '#5', title: '信用卡主機繳款', sub: 'cardHost.repay', tAt: 0.6 },
    { id: 'n3', step: '#11', title: '核心主機現金入帳', sub: crashOn ? 'CRASH INJECTED' : 'coreHost.deposit', tAt: 0.72 },
    { id: 'n4', step: crashOn ? 'COMP' : '#17', title: crashOn ? '取消信用卡繳款' : '終態 SU (HTTP 200)', sub: crashOn ? 'LIFO Compensate' : '_finalHttpCode=200', tAt: 0.85 },
  ];

  const fnW = Math.min(132, (rightW - 60) / 4);
  const fnH = 60;
  const fnGap = (rightW - 28 - fnW * 4) / 3;
  const fnY = canvasY + canvasH * 0.56 - fnH / 2;

  const crashed = crashOn && progress >= 0.72;
  const rolledBack = crashOn && progress >= 0.85;
  if (crashed) emitCue('fault', 'ps2-crash');
  if (rolledBack) emitCue('compensate', 'ps2-rollback', 1);

  flowNodes.forEach((fn, idx) => {
    const fx = rightX + 14 + idx * (fnW + fnGap);
    const reached = progress >= fn.tAt;
    const isCrashNode = crashOn && idx === 2 && reached;
    const isCompNode = crashOn && idx === 3;

    if (idx < 3) {
      const edgePulse = segment(progress, fn.tAt, flowNodes[idx + 1].tAt);
      const isCompEdge = crashOn && idx === 2;
      drawFlowEdge(ctx, {
        from: { x: fx + fnW, y: fnY + fnH / 2 },
        to: { x: fx + fnW + fnGap, y: fnY + fnH / 2 },
        color: isCompEdge
          ? crashed
            ? PALETTE.roseBright
            : PALETTE.textMuted
          : reached
            ? PALETTE.emeraldBright
            : PALETTE.borderStrong,
        dashed: isCompEdge,
        pulseT: edgePulse > 0 && edgePulse < 1 ? edgePulse : null,
      });
    }

    drawSagaNode(ctx, {
      x: fx,
      y: fnY,
      w: fnW,
      h: fnH,
      typeLabel: fn.step,
      title: fn.title,
      subtitle: fn.sub,
      accentColor: isCrashNode
        ? PALETTE.roseBright
        : isCompNode
          ? rolledBack
            ? PALETTE.amberBright
            : PALETTE.textMuted
          : reached
            ? PALETTE.emeraldBright
            : PALETTE.cobaltBright,
      highlighted: isCrashNode || (reached && idx === 3),
      pulsePhase: isCrashNode && !reducedMotion ? (timeMs % 1000) / 1000 : undefined,
      statusTag: isCrashNode ? 'CRASH' : reached ? (isCompNode ? '補償完成' : 'PASS') : undefined,
      statusColor: isCrashNode ? PALETTE.roseBright : isCompNode ? PALETTE.amberBright : PALETTE.emeraldBright,
    });
  });

  // Bridge from Entry Form to Guard Pipeline
  drawFlowEdge(ctx, {
    from: { x: padX + formW, y: topY + guardH / 2 },
    to: { x: rightX, y: topY + guardH / 2 },
    color: PALETTE.cobaltBright,
    pulseT: !reducedMotion && sent ? (timeMs * 0.0011) % 1 : null,
  });
}

// ============================================================================
// PS Chapter 03: 4-Dimension Debug Dock & Parent/Child Step-Through
// ============================================================================
const DEBUG_STEPS = [
  { num: '#1', machine: '父流程', node: 'ValidateRequest', diff: '+ businessKey: "CASH-104"', spel: 'amount > 0 && ccy == "TWD" → true', stack: '[空]', http: '內部 Bean 呼叫 (2ms)' },
  { num: '#2', machine: '父流程', node: 'AcquireBizLock', diff: '+ lockToken: "LK-8891"', spel: 'lockStatus == "ACQUIRED" → true', stack: '[1] ReleaseBizLock', http: 'In-Memory Lock (1ms)' },
  { num: '#3', machine: '父流程', node: 'InvokeRepaySub', diff: '→ 進入子流程 cash_repayment', spel: 'action == "REPAY" → true', stack: '[1] ReleaseBizLock', http: 'SubStateMachine 轉移' },
  { num: '#4', machine: '子流程', node: 'QueryCardLimit', diff: '+ availLimit: 180000', spel: 'resp.code == "0000" → true', stack: '[1] ReleaseBizLock', http: 'GET /card/limit → 200 (18ms)' },
  { num: '#5', machine: '子流程', node: 'CardHostRepay', diff: '+ cardTxId: "CRD-9021"', spel: 'resp.status == "POSTED" → true', stack: '[2] CardHostCancel', http: 'POST /card/repay → 200 (42ms)' },
  { num: '#6', machine: '子流程', node: 'CoreCashDeposit', diff: '+ coreRef: "COR-7740"', spel: 'coreCode == "0000" → true', stack: '[3] CoreCashReverse', http: 'POST /core/deposit → 200 (36ms)' },
  { num: '#7', machine: '父流程', node: 'AssembleTerminal', diff: '+ _finalHttpCode: 200', spel: 'subResult == "SU" → true', stack: '[已提交清空]', http: 'workflowTerminalAssembler' },
  { num: '#8', machine: '父流程', node: 'Succeed (SU)', diff: 'status: RUNNING → SU', spel: '全流程 0 異常完成', stack: '[已提交清空]', http: 'HTTP 200 OK · 總耗時 108ms' },
];

export function renderPsDebugDockScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, pointer, interactive, hitboxes, emitCue } = s;

  const autoStep = Math.min(DEBUG_STEPS.length - 1, Math.floor(progress * DEBUG_STEPS.length));
  const activeStepIdx = interactive.psSelectedStep ?? autoStep;
  const activeStep = DEBUG_STEPS[activeStepIdx];

  emitCue('pulse', `ps3-step-${activeStepIdx}`, activeStepIdx);

  drawSceneCaption(
    ctx,
    '03',
    '四維除錯時間軸 · 父子狀態機逐格追蹤與原始碼定位',
    `當前檢視步驟 ${activeStep.num}（${activeStep.machine} · ${activeStep.node}）— 點擊底部任意步驟色塊可即時切換快照`
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 80;
  const stageW = width - padX * 2;
  const stageH = height - topY - 30;

  // Top Zone (44%): Parent & Child Machine Split Track
  const topZoneH = Math.min(stageH * 0.45, 194);
  const halfGap = 14;
  const halfW = (stageW - halfGap) / 2;
  const isChildActive = activeStep.machine === '子流程';

  drawPanelFrame(
    ctx,
    padX,
    topY,
    halfW,
    topZoneH,
    '父狀態機 · omni_cash_transaction',
    !isChildActive ? PALETTE.cobaltBright : PALETTE.textMuted,
    1
  );
  drawPanelFrame(
    ctx,
    padX + halfW + halfGap,
    topY,
    halfW,
    topZoneH,
    '子狀態機 · cash_repayment_subflow',
    isChildActive ? PALETTE.indigo : PALETTE.textMuted,
    1
  );

  // Draw Parent mini-nodes
  const pNodes = [
    { stepIdx: 0, title: '參數檢核', tag: '#1' },
    { stepIdx: 1, title: '業務鎖定', tag: '#2' },
    { stepIdx: 2, title: '呼叫子流程', tag: '#3' },
    { stepIdx: 7, title: '終態 SU', tag: '#8' },
  ];
  const mnW = (halfW - 44) / 2;
  const mnH = 54;
  pNodes.forEach((pn, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const nx = padX + 14 + col * (mnW + 16);
    const ny = topY + 42 + row * (mnH + 14);
    const isNow = activeStepIdx === pn.stepIdx || (idx === 3 && activeStepIdx === 6);
    const isPast = activeStepIdx > pn.stepIdx;
    drawSagaNode(ctx, {
      x: nx,
      y: ny,
      w: mnW,
      h: mnH,
      typeLabel: pn.tag,
      title: pn.title,
      accentColor: isNow ? PALETTE.cobaltBright : isPast ? PALETTE.emeraldBright : PALETTE.textMuted,
      highlighted: isNow,
      pulsePhase: isNow && !reducedMotion ? (timeMs % 1200) / 1200 : undefined,
      statusTag: isNow ? '焦點' : isPast ? '完成' : undefined,
    });
  });

  // Draw Child mini-nodes
  const cX0 = padX + halfW + halfGap;
  const cNodes = [
    { stepIdx: 3, title: '查詢卡片額度', tag: '#4' },
    { stepIdx: 4, title: '信用卡主機繳款', tag: '#5' },
    { stepIdx: 5, title: '核心主機入帳', tag: '#6' },
  ];
  const cnW = (halfW - 48) / 3;
  const cnY = topY + topZoneH / 2 - 22;
  cNodes.forEach((cn, idx) => {
    const nx = cX0 + 14 + idx * (cnW + 10);
    const isNow = activeStepIdx === cn.stepIdx;
    const isPast = activeStepIdx > cn.stepIdx;
    if (idx < 2) {
      drawFlowEdge(ctx, {
        from: { x: nx + cnW, y: cnY + 30 },
        to: { x: nx + cnW + 10, y: cnY + 30 },
        color: isPast ? PALETTE.emeraldBright : PALETTE.indigo,
      });
    }
    drawSagaNode(ctx, {
      x: nx,
      y: cnY,
      w: cnW,
      h: 60,
      typeLabel: cn.tag,
      title: cn.title,
      accentColor: isNow ? PALETTE.indigo : isPast ? PALETTE.emeraldBright : PALETTE.textMuted,
      highlighted: isNow,
      pulsePhase: isNow && !reducedMotion ? (timeMs % 1200) / 1200 : undefined,
      statusTag: isNow ? '執行' : isPast ? 'OK' : undefined,
    });
  });

  // Cross-machine jump arrow
  drawFlowEdge(ctx, {
    from: { x: padX + halfW, y: topY + topZoneH * 0.56 },
    to: { x: cX0, y: topY + topZoneH * 0.56 },
    color: isChildActive ? PALETTE.indigo : PALETTE.cobaltBright,
    dashed: true,
    pulseT: !reducedMotion ? (timeMs * 0.001) % 1 : null,
  });

  // Bottom Zone: 4-Dimension Debug Dock + Interactive Step Scrubber
  const dockY = topY + topZoneH + 14;
  const dockH = stageH - topZoneH - 14;
  drawPanelFrame(
    ctx,
    padX,
    dockY,
    stageW,
    dockH,
    '底部四維除錯時間軸與診斷 · 點擊步驟色塊檢視詳情',
    PALETTE.cyan,
    1
  );

  // Interactive step cells row (#1..#8)
  const stepGap = 8;
  const stepRowX = padX + 12;
  const stepRowY = dockY + 38;
  const stepRowW = stageW - 24;
  const stepCellW = (stepRowW - stepGap * (DEBUG_STEPS.length - 1)) / DEBUG_STEPS.length;
  const stepCellH = 38;

  DEBUG_STEPS.forEach((st, idx) => {
    const sx = stepRowX + idx * (stepCellW + stepGap);
    const isNow = idx === activeStepIdx;
    const isPast = idx < activeStepIdx;
    const hovered = pointer.hoveredId === `ps-step-${idx}`;

    hitboxes.push({
      id: `ps-step-${idx}`,
      kind: 'code-line',
      x: sx,
      y: stepRowY,
      w: stepCellW,
      h: stepCellH,
    });

    ctx.save();
    ctx.fillStyle = isNow
      ? PALETTE.cobaltSoft
      : isPast
        ? 'rgba(16, 185, 129, 0.12)'
        : 'rgba(7, 12, 23, 0.72)';
    roundRectPath(ctx, sx, stepRowY, stepCellW, stepCellH, 5);
    ctx.fill();
    ctx.strokeStyle = isNow || hovered ? PALETTE.cobaltBright : isPast ? 'rgba(16, 185, 129, 0.4)' : PALETTE.border;
    ctx.lineWidth = isNow ? 1.5 : 1;
    ctx.stroke();

    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillStyle = isNow ? PALETTE.cobaltBright : isPast ? PALETTE.emeraldBright : PALETTE.textMuted;
    ctx.textBaseline = 'top';
    ctx.fillText(st.num, sx + 8, stepRowY + 6);

    ctx.font = '500 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = isNow ? PALETTE.textPrimary : PALETTE.textSecondary;
    ctx.fillText(truncateCanvasText(ctx, st.node, stepCellW - 14), sx + 8, stepRowY + 21);
    ctx.restore();
  });

  // 4-Dimension Inspector Cards below the step strip
  const cardY = stepRowY + stepCellH + 12;
  const cardH = Math.max(66, dockY + dockH - cardY - 12);
  const cardGap = 10;
  const cardW = (stepRowW - cardGap * 3) / 4;

  const dims = [
    { label: '1. Context 差異 (Diff)', value: activeStep.diff, color: PALETTE.emeraldBright },
    { label: '2. SpEL 決策與求值', value: activeStep.spel, color: PALETTE.cobaltBright },
    { label: '3. LIFO 補償堆疊', value: activeStep.stack, color: PALETTE.roseBright },
    { label: '4. 外部 HTTP 往返', value: activeStep.http, color: PALETTE.amberBright },
  ];

  dims.forEach((d, idx) => {
    const cx = stepRowX + idx * (cardW + cardGap);
    ctx.save();
    ctx.fillStyle = 'rgba(7, 12, 23, 0.8)';
    roundRectPath(ctx, cx, cardY, cardW, cardH, 6);
    ctx.fill();
    ctx.strokeStyle = PALETTE.border;
    ctx.stroke();

    ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = d.color;
    ctx.textBaseline = 'top';
    ctx.fillText(d.label, cx + 10, cardY + 10);

    ctx.font = '500 10.5px "JetBrains Mono", monospace';
    ctx.fillStyle = PALETTE.textPrimary;
    ctx.fillText(truncateCanvasText(ctx, d.value, cardW - 20), cx + 10, cardY + 32);
    ctx.restore();
  });
}

// ============================================================================
// PS Chapter 04: Tab 2 — External Mock Server, SpringEL AST & Chaos Injection
// ============================================================================
export function renderPsMockChaosScene(s: SceneRenderContext): void {
  const { ctx, width, height, progress, timeMs, reducedMotion, interactive, emitCue } = s;

  const mode = interactive.psChaosMode;

  drawSceneCaption(
    ctx,
    '04',
    '分頁 2：外部主機 Mock Server · SpringEL AST 求值樹與 Chaos 注入',
    mode === 'stable'
      ? '虛擬化 6 支外部主機端點：SpringEL Dry-Run AST 精準命中規則並穩定回傳 JSON'
      : mode === 'delay'
        ? 'Chaos 延遲注入 (+800ms)：即時驗證流程逾時反查與慢回應耐受度'
        : 'Chaos 強制 HTTP 500 / Timeout：即刻觸發主流程 Retry 重試與 LIFO 補償演練'
  );

  const padX = Math.max(26, width * 0.045);
  const topY = 80;
  const stageW = width - padX * 2;
  const stageH = height - topY - 34;

  const gap = 14;
  const leftW = stageW * 0.28;
  const midW = stageW * 0.41;
  const rightW = stageW - leftW - midW - gap * 2;
  const midX = padX + leftW + gap;
  const rightX = midX + midW + gap;

  // Left: 6 External Host Endpoints
  drawPanelFrame(ctx, padX, topY, leftW, stageH, '6 支外部主機端點 (OpenAPI)', PALETTE.amberBright, 1);

  const endpoints = [
    { method: 'POST', path: '/core/cash/deposit', host: '核心入帳' },
    { method: 'POST', path: '/core/cash/reverse', host: '核心沖銷' },
    { method: 'POST', path: '/card/repay/execute', host: '信用卡繳款' },
    { method: 'POST', path: '/card/repay/cancel', host: '信用卡取消' },
    { method: 'GET', path: '/card/repay/query', host: '逾時反查' },
    { method: 'POST', path: '/risk/aml/check', host: '風控檢核' },
  ];

  const activeEpIdx = Math.floor(segment(progress, 0.05, 0.95) * endpoints.length) % endpoints.length;
  emitCue('pulse', `ps4-ep-${activeEpIdx}`, activeEpIdx);

  const epH = Math.min(48, (stageH - 46) / 6 - 5);
  endpoints.forEach((ep, idx) => {
    const ey = topY + 38 + idx * (epH + 5);
    const isAct = idx === activeEpIdx;
    ctx.save();
    ctx.fillStyle = isAct ? PALETTE.surfaceRaised : 'rgba(7, 12, 23, 0.72)';
    roundRectPath(ctx, padX + 10, ey, leftW - 20, epH, 6);
    ctx.fill();
    ctx.strokeStyle = isAct ? PALETTE.amberBright : PALETTE.border;
    ctx.lineWidth = isAct ? 1.4 : 1;
    ctx.stroke();

    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = ep.method === 'GET' ? PALETTE.cyan : PALETTE.emeraldBright;
    ctx.textBaseline = 'top';
    ctx.fillText(ep.method, padX + 18, ey + 7);

    ctx.fillStyle = PALETTE.textMuted;
    const hostW = ctx.measureText(ep.host).width;
    ctx.fillText(ep.host, padX + leftW - 18 - hostW, ey + 7);

    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.fillStyle = isAct ? PALETTE.textPrimary : PALETTE.textSecondary;
    ctx.fillText(truncateCanvasText(ctx, ep.path, leftW - 36), padX + 18, ey + 23);
    ctx.restore();
  });

  // Middle: Live SpringEL Dry-Run AST Evaluation Tree
  drawPanelFrame(ctx, midX, topY, midW, stageH, 'SpringEL Dry-Run AST 求值樹', PALETTE.cobaltBright, 1);

  const treeCx = midX + midW / 2;
  const rootY = topY + 52;
  const midNodeY = topY + 132;
  const leafY = topY + 218;

  const evalStep = segment(progress, 0.12, 0.72);
  const rootEval = evalStep > 0.65;
  const leftEval = evalStep > 0.2;
  const rightEval = evalStep > 0.42;

  const nRoot = { x: treeCx - 76, y: rootY, w: 152, h: 46 };
  const nL = { x: midX + 16, y: midNodeY, w: midW * 0.43, h: 50 };
  const nR = { x: midX + midW - midW * 0.43 - 16, y: midNodeY, w: midW * 0.43, h: 50 };
  const nResult = { x: midX + 20, y: leafY, w: midW - 40, h: Math.max(66, stageH - 196) };

  // AST edges
  drawFlowEdge(ctx, {
    from: { x: nL.x + nL.w / 2, y: nL.y },
    to: { x: nRoot.x + nRoot.w * 0.3, y: nRoot.y + nRoot.h },
    color: leftEval ? PALETTE.emeraldBright : PALETTE.borderStrong,
    pulseT: !reducedMotion && leftEval ? (timeMs * 0.0009) % 1 : null,
  });
  drawFlowEdge(ctx, {
    from: { x: nR.x + nR.w / 2, y: nR.y },
    to: { x: nRoot.x + nRoot.w * 0.7, y: nRoot.y + nRoot.h },
    color: rightEval ? PALETTE.emeraldBright : PALETTE.borderStrong,
    pulseT: !reducedMotion && rightEval ? ((timeMs * 0.0009 + 0.4) % 1) : null,
  });
  drawFlowEdge(ctx, {
    from: { x: treeCx, y: nRoot.y + nRoot.h },
    to: { x: treeCx, y: nResult.y },
    color: rootEval ? PALETTE.cobaltBright : PALETTE.borderStrong,
    dashed: true,
    pulseT: !reducedMotion && rootEval ? (timeMs * 0.001) % 1 : null,
  });

  drawSagaNode(ctx, {
    x: nRoot.x,
    y: nRoot.y,
    w: nRoot.w,
    h: nRoot.h,
    typeLabel: 'AND (&&)',
    title: '條件規則匹配結果',
    accentColor: rootEval ? PALETTE.emeraldBright : PALETTE.cobaltBright,
    highlighted: rootEval,
    statusTag: rootEval ? 'TRUE' : 'EVAL',
  });
  drawSagaNode(ctx, {
    x: nL.x,
    y: nL.y,
    w: nL.w,
    h: nL.h,
    typeLabel: 'COMPARE (>)',
    title: "#body['amount'] > 0",
    accentColor: leftEval ? PALETTE.emeraldBright : PALETTE.textMuted,
    statusTag: leftEval ? 'TRUE' : undefined,
  });
  drawSagaNode(ctx, {
    x: nR.x,
    y: nR.y,
    w: nR.w,
    h: nR.h,
    typeLabel: 'EQUALS (==)',
    title: "channel == 'OMNI'",
    accentColor: rightEval ? PALETTE.emeraldBright : PALETTE.textMuted,
    statusTag: rightEval ? 'TRUE' : undefined,
  });

  // Matched Mock Rule JSON Output box
  ctx.save();
  ctx.fillStyle = 'rgba(7, 12, 23, 0.85)';
  roundRectPath(ctx, nResult.x, nResult.y, nResult.w, nResult.h, 6);
  ctx.fill();
  ctx.strokeStyle = rootEval ? PALETTE.emeraldBright : PALETTE.border;
  ctx.stroke();

  const ruleText =
    mode === 'fault-500'
      ? ['[Chaos 覆寫攔截] HTTP 500 Internal Error', '{ "code": "HOST_TIMEOUT", "retryable": true }']
      : [
          '命中規則：_mocks/card_repay.rules.yaml #R1',
          'HTTP 200 · { "code": "0000", "txId": "CRD-9021" }',
        ];
  ctx.font = '600 10px "JetBrains Mono", monospace';
  ctx.fillStyle = mode === 'fault-500' ? PALETTE.roseBright : PALETTE.emeraldBright;
  ctx.textBaseline = 'top';
  ctx.fillText(truncateCanvasText(ctx, ruleText[0], nResult.w - 20), nResult.x + 10, nResult.y + 12);
  ctx.font = '400 10px "JetBrains Mono", monospace';
  ctx.fillStyle = PALETTE.textPrimary;
  ctx.fillText(truncateCanvasText(ctx, ruleText[1], nResult.w - 20), nResult.x + 10, nResult.y + 32);
  ctx.restore();

  // Right: Chaos Injection & Live Traffic Log
  const chaosAccent =
    mode === 'fault-500'
      ? PALETTE.roseBright
      : mode === 'delay'
        ? PALETTE.amberBright
        : PALETTE.emeraldBright;

  drawPanelFrame(
    ctx,
    rightX,
    topY,
    rightW,
    stageH,
    'Chaos 故障注入與流量日誌',
    chaosAccent,
    1
  );

  // Latency Waveform Box
  const wX = rightX + 12;
  const wY = topY + 42;
  const wW = rightW - 24;
  const wH = Math.min(110, stageH * 0.34);

  ctx.save();
  ctx.fillStyle = 'rgba(7, 12, 23, 0.78)';
  roundRectPath(ctx, wX, wY, wW, wH, 6);
  ctx.fill();
  ctx.strokeStyle = PALETTE.border;
  ctx.stroke();

  const baseMid = wY + wH * 0.62;
  ctx.strokeStyle = chaosAccent;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  const phase = reducedMotion ? 0 : timeMs * 0.0045;
  for (let i = 0; i <= 44; i++) {
    const px = wX + 6 + (i / 44) * (wW - 12);
    const t = i * 0.36 + phase;
    let dy = Math.sin(t) * (mode === 'stable' ? 5 : 10);
    if (mode === 'delay' && Math.sin(t * 0.9) > 0.5) dy -= 28;
    if (mode === 'fault-500' && Math.sin(t * 1.9) > 0.65) dy -= 44;
    if (i === 0) ctx.moveTo(px, baseMid + dy);
    else ctx.lineTo(px, baseMid + dy);
  }
  ctx.stroke();

  ctx.font = '600 9.5px "JetBrains Mono", monospace';
  ctx.fillStyle = chaosAccent;
  ctx.textBaseline = 'top';
  ctx.fillText(
    mode === 'stable' ? 'AVG 24ms · 200 OK' : mode === 'delay' ? 'DELAY +800ms · RETRY' : 'HTTP 500 · TIMEOUT',
    wX + 8,
    wY + 8
  );
  ctx.restore();

  // Live Traffic Log Stream below waveform
  const logY = wY + wH + 14;
  const logs = [
    { code: mode === 'fault-500' ? '500' : '200', path: '/card/repay', ms: mode === 'delay' ? '824ms' : '38ms' },
    { code: '200', path: '/core/deposit', ms: mode === 'delay' ? '812ms' : '29ms' },
    { code: mode === 'fault-500' ? '504' : '200', path: '/card/query', ms: mode === 'fault-500' ? '3000ms' : '18ms' },
    { code: '200', path: '/risk/aml', ms: '15ms' },
  ];
  logs.forEach((lg, idx) => {
    const ly = logY + idx * 32;
    if (ly + 24 > topY + stageH - 8) return;
    const isErr = lg.code !== '200';
    ctx.save();
    ctx.fillStyle = 'rgba(7, 12, 23, 0.72)';
    roundRectPath(ctx, wX, ly, wW, 25, 4);
    ctx.fill();
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = isErr ? PALETTE.roseBright : PALETTE.emeraldBright;
    ctx.textBaseline = 'middle';
    ctx.fillText(lg.code, wX + 8, ly + 12.5);
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(truncateCanvasText(ctx, lg.path, wW - 92), wX + 38, ly + 12.5);
    ctx.fillStyle = PALETTE.textMuted;
    const mw = ctx.measureText(lg.ms).width;
    ctx.fillText(lg.ms, wX + wW - 8 - mw, ly + 12.5);
    ctx.restore();
  });
}
