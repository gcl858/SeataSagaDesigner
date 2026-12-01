import { SagaEdge, SagaGraph, SagaNode } from './types';
import {
  computeGraphEdgeRoutes,
  estimateEdgeLabelSize,
  RoutedEdge,
} from './edgeRouting';

export interface SvgExportOptions {
  /** Render top title header band with machine name, version, comment & stats. Default: true */
  includeHeader?: boolean;
  /** Render bottom semantic legend bar for edge & node types. Default: true */
  includeLegend?: boolean;
  /** Language for header metadata & legend labels. Default: 'en' */
  locale?: 'zh-TW' | 'en';
  /** Inner canvas padding around the routed graph bounds in px. Default: 44 */
  padding?: number;
}

const SANS_FONT =
  "'Plus Jakarta Sans', 'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const MONO_FONT =
  "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

const PALETTE = {
  bgWhite: '#FFFFFF',
  outerFrame: '#CBD5E1',
  divider: '#E2E8F0',
  titleText: '#0F172A',
  subtitleText: '#475569',
  // Edges
  edgeTransition: '#1E293B',
  edgeChoice: '#1D4ED8',
  edgeDefault: '#1E293B',
  edgeComp: '#4338CA',
  edgeCatch: '#C2410C',
  // Edge label boxes
  labelChoiceBg: '#EFF6FF',
  labelChoiceBorder: '#2563EB',
  labelChoiceText: '#1E3A8A',
  labelCompBg: '#EEF2FF',
  labelCompBorder: '#4338CA',
  labelCompText: '#312E81',
  labelCatchBg: '#FFF7ED',
  labelCatchBorder: '#C2410C',
  labelCatchText: '#9A3412',
  labelDefaultBg: '#F1F5F9',
  labelDefaultBorder: '#475569',
  labelDefaultText: '#0F172A',
  // Nodes (saturated soft tint fills + bold dark strokes)
  serviceBg: '#EFF6FF',
  serviceStroke: '#1D4ED8',
  serviceSubText: '#1E3A8A',
  compTaskBg: '#E0E7FF',
  compTaskStroke: '#4338CA',
  compTaskTitle: '#1E1B4B',
  compTaskSubText: '#3730A3',
  scriptBg: '#CCFBF1',
  scriptStroke: '#0F766E',
  scriptSubText: '#115E59',
  subMachineBg: '#E0F2FE',
  subMachineStroke: '#0369A1',
  subMachineInnerStroke: '#0284C7',
  subMachineTitle: '#0C4A6E',
  subMachineSubText: '#0369A1',
  choiceBg: '#FEF3C7',
  choiceStroke: '#B45309',
  choiceIcon: '#92400E',
  choiceLabel: '#78350F',
  startBg: '#D1FAE5',
  startStroke: '#047857',
  startLabel: '#064E3B',
  succeedBg: '#D1FAE5',
  succeedStroke: '#047857',
  succeedLabel: '#064E3B',
  failBg: '#FEE2E2',
  failStroke: '#B91C1C',
  failLabel: '#7F1D1D',
  compTriggerBg: '#E0E7FF',
  compTriggerStroke: '#4338CA',
  compTriggerIcon: '#3730A3',
  compTriggerLabel: '#312E81',
  catchBadgeBg: '#FFEDD5',
  catchBadgeStroke: '#C2410C',
  catchBadgeText: '#9A3412',
  asyncBg: '#FEF3C7',
  asyncStroke: '#D97706',
  asyncText: '#92400E',
} as const;

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isFullWidthChar(code: number): boolean {
  return (
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef)
  );
}

function measureTextWidthPx(str: string, charPx: number): number {
  let units = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (isFullWidthChar(code)) {
      units += 1.75;
    } else if (code >= 65 && code <= 90) {
      units += 1.08;
    } else {
      units += 0.94;
    }
  }
  return units * charPx;
}

function truncateTextToWidth(str: string, maxPx: number, charPx: number): string {
  if (!str) return '';
  if (measureTextWidthPx(str, charPx) <= maxPx) return str;
  const ellipsisPx = charPx * 1.1;
  let acc = 0;
  let cut = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    const w = (isFullWidthChar(code) ? 1.75 : code >= 65 && code <= 90 ? 1.08 : 0.94) * charPx;
    if (acc + w + ellipsisPx > maxPx) break;
    acc += w;
    cut = i + 1;
  }
  return `${str.slice(0, Math.max(1, cut))}…`;
}

function estimateExportLabelBox(labelText: string): { width: number; height: number; display: string } {
  const display = labelText.length > 36 ? `${labelText.slice(0, 35)}…` : labelText;
  const base = estimateEdgeLabelSize(display);
  const cjkAdjusted = Math.round(measureTextWidthPx(display, 6.9) + 20);
  return {
    display,
    width: Math.max(base.width, cjkAdjusted),
    height: 23,
  };
}

function isCircularNode(n: SagaNode): boolean {
  return (
    n.type === 'StartState' ||
    n.type === 'Succeed' ||
    n.type === 'Fail' ||
    n.type === 'CompensationTrigger'
  );
}

function computeDefaultSlashSvg(edge: SagaEdge, route: RoutedEdge, stroke: string): string {
  const nextPt =
    route.waypoints && route.waypoints.length >= 2
      ? route.waypoints[1]
      : route.control ?? route.end;
  const dx = nextPt.x - route.start.x;
  const dy = nextPt.y - route.start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) {
    return `<line data-default-slash="${escapeXml(edge.id)}" x1="${(route.start.x + 8).toFixed(1)}" y1="${(route.start.y - 6).toFixed(1)}" x2="${(route.start.x + 14).toFixed(1)}" y2="${(route.start.y + 6).toFixed(1)}" stroke="${stroke}" stroke-width="2.25" stroke-linecap="round" />`;
  }
  const ux = dx / len;
  const uy = dy / len;
  // Center of slash 12px along initial direction
  const mx = route.start.x + ux * 12;
  const my = route.start.y + uy * 12;
  // Tilted ~60deg relative to edge tangent (BPMN standard default slash)
  const cosA = 0.45;
  const sinA = 0.89;
  const sx = ux * cosA - uy * sinA;
  const sy = ux * sinA + uy * cosA;
  const halfLen = 6.5;
  return `<line data-default-slash="${escapeXml(edge.id)}" x1="${(mx - sx * halfLen).toFixed(1)}" y1="${(my - sy * halfLen).toFixed(1)}" x2="${(mx + sx * halfLen).toFixed(1)}" y2="${(my + sy * halfLen).toFixed(1)}" stroke="${stroke}" stroke-width="2.25" stroke-linecap="round" />`;
}

function renderTaskTypeIcon(
  kind: 'service' | 'compensate' | 'script' | 'submachine',
  x: number,
  y: number,
  color: string
): string {
  // 12x12 crisp vector glyph anchored at (x, y)
  if (kind === 'service') {
    // Crisp cog / service icon
    return `<g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="6" cy="6" r="2.2" />
      <path d="M6 1.4v1.4M6 9.2v1.4M1.4 6h1.4M9.2 6h1.4M2.7 2.7l1 1M8.3 8.3l1 1M9.3 2.7l-1 1M3.7 8.3l-1 1" />
    </g>`;
  }
  if (kind === 'compensate') {
    // Crisp rollback / undo arrow
    return `<g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3.2 4.4H8a2.7 2.7 0 0 1 0 5.4H5.2" />
      <path d="M5 2.4 2.7 4.4 5 6.4" />
    </g>`;
  }
  if (kind === 'script') {
    // Crisp code </> glyph
    return `<g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})" fill="none" stroke="${color}" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3.8 3.2 1.2 6l2.6 2.8" />
      <path d="M8.2 3.2 10.8 6 8.2 8.8" />
      <path d="M6.8 2.4 5.2 9.6" />
    </g>`;
  }
  // submachine: nested flow layers glyph
  return `<g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <rect x="1.2" y="1.4" width="6.2" height="5" rx="1.2" />
    <path d="M4.6 8.4V10a1 1 0 0 0 1 1h4.2a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1H8.8" />
  </g>`;
}

function renderNodeSvg(n: SagaNode): string {
  const cx = n.x + n.width / 2;
  const cy = n.y + n.height / 2;

  if (n.type === 'StartState') {
    const r = Math.min(n.width, n.height) / 2;
    const playPts = `${(cx - 4.2).toFixed(1)},${(cy - 6.5).toFixed(1)} ${(cx + 7.2).toFixed(1)},${cy.toFixed(1)} ${(cx - 4.2).toFixed(1)},${(cy + 6.5).toFixed(1)}`;
    return `<g data-node-id="${escapeXml(n.id)}" data-node-type="StartState">
    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${PALETTE.startBg}" stroke="${PALETTE.startStroke}" stroke-width="2.5" filter="url(#svg-card-shadow)" />
    <polygon points="${playPts}" fill="${PALETTE.startStroke}" />
    <text x="${cx.toFixed(1)}" y="${(cy + r + 17).toFixed(1)}" font-family="${SANS_FONT}" font-size="12" font-weight="700" fill="${PALETTE.startLabel}" text-anchor="middle" paint-order="stroke" stroke="#FFFFFF" stroke-width="3.5" stroke-linejoin="round">${escapeXml(n.name)}</text>
  </g>`;
  }

  if (n.type === 'Succeed') {
    const r = Math.min(n.width, n.height) / 2;
    const innerR = Math.max(8, r - 4.5);
    const checkPath = `M ${(cx - 6.5).toFixed(1)} ${(cy + 0.5).toFixed(1)} L ${(cx - 1.8).toFixed(1)} ${(cy + 5.2).toFixed(1)} L ${(cx + 7.2).toFixed(1)} ${(cy - 4.8).toFixed(1)}`;
    return `<g data-node-id="${escapeXml(n.id)}" data-node-type="Succeed">
    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${PALETTE.succeedBg}" stroke="${PALETTE.succeedStroke}" stroke-width="3.25" filter="url(#svg-card-shadow)" />
    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${innerR.toFixed(1)}" fill="none" stroke="${PALETTE.succeedStroke}" stroke-width="1.25" />
    <path d="${checkPath}" fill="none" stroke="${PALETTE.succeedStroke}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
    <text x="${cx.toFixed(1)}" y="${(cy + r + 17).toFixed(1)}" font-family="${SANS_FONT}" font-size="12" font-weight="700" fill="${PALETTE.succeedLabel}" text-anchor="middle" paint-order="stroke" stroke="#FFFFFF" stroke-width="3.5" stroke-linejoin="round">${escapeXml(n.name)}</text>
  </g>`;
  }

  if (n.type === 'Fail') {
    const r = Math.min(n.width, n.height) / 2;
    const innerR = Math.max(8, r - 4.5);
    const xPath = `M ${(cx - 5.5).toFixed(1)} ${(cy - 5.5).toFixed(1)} L ${(cx + 5.5).toFixed(1)} ${(cy + 5.5).toFixed(1)} M ${(cx + 5.5).toFixed(1)} ${(cy - 5.5).toFixed(1)} L ${(cx - 5.5).toFixed(1)} ${(cy + 5.5).toFixed(1)}`;
    const errCode = n.errorCode
      ? `<text x="${cx.toFixed(1)}" y="${(cy + r + 31).toFixed(1)}" font-family="${MONO_FONT}" font-size="10" font-weight="600" fill="#991B1B" text-anchor="middle" paint-order="stroke" stroke="#FFFFFF" stroke-width="3">${escapeXml(truncateTextToWidth(n.errorCode, 120, 6.2))}</text>`
      : '';
    return `<g data-node-id="${escapeXml(n.id)}" data-node-type="Fail">
    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${PALETTE.failBg}" stroke="${PALETTE.failStroke}" stroke-width="3.25" filter="url(#svg-card-shadow)" />
    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${innerR.toFixed(1)}" fill="none" stroke="${PALETTE.failStroke}" stroke-width="1.25" />
    <path d="${xPath}" fill="none" stroke="${PALETTE.failStroke}" stroke-width="2.6" stroke-linecap="round" />
    <text x="${cx.toFixed(1)}" y="${(cy + r + 17).toFixed(1)}" font-family="${SANS_FONT}" font-size="12" font-weight="700" fill="${PALETTE.failLabel}" text-anchor="middle" paint-order="stroke" stroke="#FFFFFF" stroke-width="3.5" stroke-linejoin="round">${escapeXml(n.name)}</text>
    ${errCode}
  </g>`;
  }

  if (n.type === 'CompensationTrigger') {
    const r = Math.min(n.width, n.height) / 2;
    const innerR = Math.max(8, r - 4.5);
    // Crisp counter-clockwise rollback arrow icon inside circle
    const rollbackArc = `M ${(cx - 5.5).toFixed(1)} ${(cy - 1.5).toFixed(1)} A 6.2 6.2 0 1 1 ${(cx - 3.5).toFixed(1)} ${(cy + 5.2).toFixed(1)}`;
    const rollbackHead = `M ${(cx - 8.2).toFixed(1)} ${(cy - 4.8).toFixed(1)} L ${(cx - 5.8).toFixed(1)} ${(cy - 0.6).toFixed(1)} L ${(cx - 1.4).toFixed(1)} ${(cy - 2.6).toFixed(1)}`;
    return `<g data-node-id="${escapeXml(n.id)}" data-node-type="CompensationTrigger">
    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${PALETTE.compTriggerBg}" stroke="${PALETTE.compTriggerStroke}" stroke-width="2.75" filter="url(#svg-card-shadow)" />
    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${innerR.toFixed(1)}" fill="none" stroke="${PALETTE.compTriggerStroke}" stroke-width="1.1" stroke-dasharray="3,2.5" />
    <path d="${rollbackArc}" fill="none" stroke="${PALETTE.compTriggerIcon}" stroke-width="2.2" stroke-linecap="round" />
    <path d="${rollbackHead}" fill="none" stroke="${PALETTE.compTriggerIcon}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
    <text x="${cx.toFixed(1)}" y="${(cy + r + 17).toFixed(1)}" font-family="${SANS_FONT}" font-size="12" font-weight="700" fill="${PALETTE.compTriggerLabel}" text-anchor="middle" paint-order="stroke" stroke="#FFFFFF" stroke-width="3.5" stroke-linejoin="round">${escapeXml(n.name)}</text>
  </g>`;
  }

  if (n.type === 'Choice') {
    const pts = `${cx.toFixed(1)},${n.y.toFixed(1)} ${(n.x + n.width).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(n.y + n.height).toFixed(1)} ${n.x.toFixed(1)},${cy.toFixed(1)}`;
    // Crisp branch/split vector glyph inside diamond
    const branchPath = `M ${(cx - 8).toFixed(1)} ${cy.toFixed(1)} H ${(cx - 1.5).toFixed(1)} M ${(cx - 1.5).toFixed(1)} ${cy.toFixed(1)} L ${(cx + 5.5).toFixed(1)} ${(cy - 6).toFixed(1)} M ${(cx - 1.5).toFixed(1)} ${cy.toFixed(1)} L ${(cx + 5.5).toFixed(1)} ${(cy + 6).toFixed(1)} M ${(cx + 2.5).toFixed(1)} ${(cy - 6).toFixed(1)} H ${(cx + 6.2).toFixed(1)} V ${(cy - 2.3).toFixed(1)} M ${(cx + 2.5).toFixed(1)} ${(cy + 6).toFixed(1)} H ${(cx + 6.2).toFixed(1)} V ${(cy + 2.3).toFixed(1)}`;
    return `<g data-node-id="${escapeXml(n.id)}" data-node-type="Choice">
    <polygon points="${pts}" fill="${PALETTE.choiceBg}" stroke="${PALETTE.choiceStroke}" stroke-width="2.5" stroke-linejoin="round" filter="url(#svg-card-shadow)" />
    <path d="${branchPath}" fill="none" stroke="${PALETTE.choiceIcon}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
    <text x="${cx.toFixed(1)}" y="${(n.y + n.height + 17).toFixed(1)}" font-family="${SANS_FONT}" font-size="12" font-weight="700" fill="${PALETTE.choiceLabel}" text-anchor="middle" paint-order="stroke" stroke="#FFFFFF" stroke-width="3.5" stroke-linejoin="round">${escapeXml(n.name)}</text>
  </g>`;
  }

  // Rectangular Task Cards: ServiceTask / Compensate Task / ScriptTask / SubStateMachine
  const isComp = Boolean(n.isForCompensation);
  const isScript = n.type === 'ScriptTask';
  const isSub = n.type === 'SubStateMachine';

  const cardFill = isComp
    ? PALETTE.compTaskBg
    : isScript
      ? PALETTE.scriptBg
      : isSub
        ? PALETTE.subMachineBg
        : PALETTE.serviceBg;
  const cardStroke = isComp
    ? PALETTE.compTaskStroke
    : isScript
      ? PALETTE.scriptStroke
      : isSub
        ? PALETTE.subMachineStroke
        : PALETTE.serviceStroke;
  const titleColor = isComp
    ? PALETTE.compTaskTitle
    : isSub
      ? PALETTE.subMachineTitle
      : PALETTE.titleText;
  const subColor = isComp
    ? PALETTE.compTaskSubText
    : isScript
      ? PALETTE.scriptSubText
      : isSub
        ? PALETTE.subMachineSubText
        : PALETTE.serviceSubText;

  const typeLabel = isComp
    ? 'COMPENSATE'
    : isScript
      ? 'SCRIPT'
      : isSub
        ? 'SUB-SAGA'
        : 'SERVICE';
  const iconKind: 'service' | 'compensate' | 'script' | 'submachine' = isComp
    ? 'compensate'
    : isScript
      ? 'script'
      : isSub
        ? 'submachine'
        : 'service';

  const rawSub =
    n.type === 'ServiceTask'
      ? [n.serviceName, n.serviceMethod].filter(Boolean).join('.') || 'serviceTask'
      : n.type === 'ScriptTask'
        ? `${n.scriptType || 'groovy'} script`
        : n.stateMachineName || 'SubStateMachine';

  const innerTextMaxW = Math.max(60, n.width - 28);
  const displayName = truncateTextToWidth(n.name, innerTextMaxW, 7.6);
  const displaySub = truncateTextToWidth(rawSub, innerTextMaxW, 6.4);

  const dashAttr = isComp ? ' stroke-dasharray="6,4"' : '';
  const strokeWidth = isSub ? '2.5' : '2.25';

  // Inner double-border for SubStateMachine, or crisp left accent bar for tasks
  const accentDetail = isSub
    ? `<rect x="${(n.x + 4.5).toFixed(1)}" y="${(n.y + 4.5).toFixed(1)}" width="${(n.width - 9).toFixed(1)}" height="${(n.height - 9).toFixed(1)}" rx="6.5" fill="none" stroke="${PALETTE.subMachineInnerStroke}" stroke-width="1.15" stroke-opacity="0.7" />`
    : `<rect x="${(n.x + 5).toFixed(1)}" y="${(n.y + 8).toFixed(1)}" width="4" height="${(n.height - 16).toFixed(1)}" rx="2" fill="${cardStroke}" />`;

  const asyncBadge = n.isAsync
    ? `<g data-async-badge="true">
        <rect x="${(n.x + n.width - 46).toFixed(1)}" y="${(n.y + 7).toFixed(1)}" width="38" height="14" rx="4" fill="${PALETTE.asyncBg}" stroke="${PALETTE.asyncStroke}" stroke-width="1" />
        <text x="${(n.x + n.width - 27).toFixed(1)}" y="${(n.y + 17).toFixed(1)}" font-family="${MONO_FONT}" font-size="8.5" font-weight="700" fill="${PALETTE.asyncText}" text-anchor="middle">ASYNC</text>
      </g>`
    : '';

  const iconX = n.x + (isSub ? 11 : 14);
  const iconY = n.y + 8;
  const labelX = iconX + 15;
  const textX = n.x + (isSub ? n.width / 2 : 14);
  const textAnchor = isSub ? 'middle' : 'start';

  // Vertical layout tuned for standard 64px–76px card heights
  const nameY = n.y + Math.round(n.height * 0.56);
  const subY = n.y + Math.round(n.height * 0.82);

  return `<g data-node-id="${escapeXml(n.id)}" data-node-type="${escapeXml(n.type)}"${isComp ? ' data-compensation-task="true"' : ''}>
    <rect x="${n.x.toFixed(1)}" y="${n.y.toFixed(1)}" width="${n.width.toFixed(1)}" height="${n.height.toFixed(1)}" rx="10" fill="${cardFill}" stroke="${cardStroke}" stroke-width="${strokeWidth}"${dashAttr} filter="url(#svg-card-shadow)" />
    ${accentDetail}
    ${renderTaskTypeIcon(iconKind, iconX, iconY, cardStroke)}
    <text x="${labelX.toFixed(1)}" y="${(iconY + 9.5).toFixed(1)}" font-family="${MONO_FONT}" font-size="9" font-weight="700" letter-spacing="0.05em" fill="${cardStroke}">${typeLabel}</text>
    ${asyncBadge}
    <text x="${textX.toFixed(1)}" y="${nameY}" font-family="${SANS_FONT}" font-size="13" font-weight="700" fill="${titleColor}" text-anchor="${textAnchor}">${escapeXml(displayName)}</text>
    <text x="${textX.toFixed(1)}" y="${subY}" font-family="${MONO_FONT}" font-size="10.5" font-weight="500" fill="${subColor}" text-anchor="${textAnchor}">${escapeXml(displaySub)}</text>
  </g>`;
}

function renderHeaderBand(
  graph: SagaGraph,
  totalWidth: number,
  headerHeight: number,
  locale: 'zh-TW' | 'en'
): string {
  const name = graph.meta.name || 'seata-saga-statemachine';
  const version = graph.meta.version || '0.0.1';
  const comment = (graph.meta.comment || '').trim();
  const stateCount = graph.nodes.filter((n) => n.type !== 'StartState').length;
  const edgeCount = graph.edges.length;

  const statsText =
    locale === 'zh-TW'
      ? `${stateCount} 個狀態 · ${edgeCount} 條連線`
      : `${stateCount} States · ${edgeCount} Transitions`;

  const displayName = truncateTextToWidth(name, Math.max(220, totalWidth - 340), 10.5);
  const nameWidthPx = Math.round(measureTextWidthPx(displayName, 10.2));
  const versionLabel = `v${version}`;
  const badgeW = Math.max(46, Math.round(measureTextWidthPx(versionLabel, 6.8) + 14));
  const badgeX = Math.min(totalWidth - 220, 34 + nameWidthPx + 12);

  const commentLine = comment
    ? `<text x="34" y="56" font-family="${SANS_FONT}" font-size="11.5" font-weight="500" fill="${PALETTE.subtitleText}">${escapeXml(truncateTextToWidth(comment, Math.max(260, totalWidth - 80), 6.8))}</text>`
    : '';

  return `<g data-export-header="true">
    <rect x="20" y="16" width="4.5" height="${comment ? 40 : 24}" rx="2.25" fill="${PALETTE.serviceStroke}" />
    <text x="34" y="34" font-family="${SANS_FONT}" font-size="18" font-weight="700" fill="${PALETTE.titleText}">${escapeXml(displayName)}</text>
    <rect x="${badgeX}" y="19" width="${badgeW}" height="19" rx="5" fill="#EFF6FF" stroke="#93C5FD" stroke-width="1" />
    <text x="${badgeX + badgeW / 2}" y="32" font-family="${MONO_FONT}" font-size="10.5" font-weight="700" fill="#1E40AF" text-anchor="middle">${escapeXml(versionLabel)}</text>
    ${commentLine}
    <text x="${totalWidth - 22}" y="33" font-family="${MONO_FONT}" font-size="11" font-weight="600" fill="${PALETTE.subtitleText}" text-anchor="end">${escapeXml(statsText)}</text>
    <line x1="16" y1="${headerHeight}" x2="${totalWidth - 16}" y2="${headerHeight}" stroke="${PALETTE.divider}" stroke-width="1.25" />
  </g>`;
}

function renderLegendBar(
  totalWidth: number,
  legendTopY: number,
  locale: 'zh-TW' | 'en'
): string {
  const isZh = locale === 'zh-TW';
  const row1Y = legendTopY + 23;
  const row2Y = legendTopY + 47;

  // Row 1: Edge semantics
  const edgeItems: Array<{
    label: string;
    color: string;
    dash?: string;
    slash?: boolean;
    catchDot?: boolean;
    marker: string;
  }> = [
    {
      label: isZh ? '一般轉移 (Next)' : 'Next Transition',
      color: PALETTE.edgeTransition,
      marker: 'url(#arrow-transition)',
    },
    {
      label: isZh ? '條件分支 (Choice)' : 'Choice Branch',
      color: PALETTE.edgeChoice,
      marker: 'url(#arrow-choice)',
    },
    {
      label: isZh ? '預設分支 (Default)' : 'Default Branch',
      color: PALETTE.edgeDefault,
      slash: true,
      marker: 'url(#arrow-transition)',
    },
    {
      label: isZh ? '補償關聯 (Compensate)' : 'Compensation',
      color: PALETTE.edgeComp,
      dash: '6,3',
      marker: 'url(#arrow-compensation)',
    },
    {
      label: isZh ? '例外捕獲 (Catch)' : 'Catch Exception',
      color: PALETTE.edgeCatch,
      dash: '4,3',
      catchDot: true,
      marker: 'url(#arrow-catch)',
    },
  ];

  // Row 2: Node types
  const nodeItems: Array<{
    label: string;
    kind: 'service' | 'compensate' | 'script' | 'submachine' | 'choice' | 'start' | 'fail';
  }> = [
    { label: isZh ? '服務任務' : 'ServiceTask', kind: 'service' },
    { label: isZh ? '補償任務' : 'Compensate Task', kind: 'compensate' },
    { label: isZh ? '腳本任務' : 'ScriptTask', kind: 'script' },
    { label: isZh ? '子狀態機' : 'SubStateMachine', kind: 'submachine' },
    { label: isZh ? '決策分支' : 'Choice', kind: 'choice' },
    { label: isZh ? '起點／成功' : 'Start / Succeed', kind: 'start' },
    { label: isZh ? '失敗終點' : 'Fail', kind: 'fail' },
  ];

  let curX = 24;
  const edgeSvgs = edgeItems.map((item) => {
    const startX = curX;
    const lineEndX = startX + 30;
    const dashAttr = item.dash ? ` stroke-dasharray="${item.dash}"` : '';
    const slashSvg = item.slash
      ? `<line x1="${startX + 7}" y1="${row1Y - 4.5}" x2="${startX + 12}" y2="${row1Y + 4.5}" stroke="${item.color}" stroke-width="2" stroke-linecap="round" />`
      : '';
    const catchSvg = item.catchDot
      ? `<circle cx="${startX + 2}" cy="${row1Y}" r="5.5" fill="${PALETTE.catchBadgeBg}" stroke="${PALETTE.catchBadgeStroke}" stroke-width="1.6" /><text x="${startX + 2}" y="${row1Y + 2.8}" font-family="${SANS_FONT}" font-size="8" font-weight="800" fill="${PALETTE.catchBadgeText}" text-anchor="middle">!</text>`
      : '';
    const labelX = lineEndX + 8;
    const textW = Math.round(measureTextWidthPx(item.label, 6.7));
    curX = labelX + textW + 22;
    return `<g>
      <line x1="${startX + (item.catchDot ? 7 : 0)}" y1="${row1Y}" x2="${lineEndX}" y2="${row1Y}" stroke="${item.color}" stroke-width="2.25"${dashAttr} marker-end="${item.marker}" />
      ${slashSvg}${catchSvg}
      <text x="${labelX}" y="${row1Y + 4}" font-family="${SANS_FONT}" font-size="11" font-weight="600" fill="#1E293B">${escapeXml(item.label)}</text>
    </g>`;
  });

  let curNodeX = 24;
  const nodeSvgs = nodeItems.map((item) => {
    const sx = curNodeX;
    let glyph = '';
    if (item.kind === 'service') {
      glyph = `<rect x="${sx}" y="${row2Y - 7}" width="16" height="14" rx="3.5" fill="${PALETTE.serviceBg}" stroke="${PALETTE.serviceStroke}" stroke-width="1.8" />`;
    } else if (item.kind === 'compensate') {
      glyph = `<rect x="${sx}" y="${row2Y - 7}" width="16" height="14" rx="3.5" fill="${PALETTE.compTaskBg}" stroke="${PALETTE.compTaskStroke}" stroke-width="1.8" stroke-dasharray="3,2" />`;
    } else if (item.kind === 'script') {
      glyph = `<rect x="${sx}" y="${row2Y - 7}" width="16" height="14" rx="3.5" fill="${PALETTE.scriptBg}" stroke="${PALETTE.scriptStroke}" stroke-width="1.8" />`;
    } else if (item.kind === 'submachine') {
      glyph = `<rect x="${sx}" y="${row2Y - 7}" width="16" height="14" rx="3.5" fill="${PALETTE.subMachineBg}" stroke="${PALETTE.subMachineStroke}" stroke-width="1.9" /><rect x="${sx + 2.5}" y="${row2Y - 4.5}" width="11" height="9" rx="1.8" fill="none" stroke="${PALETTE.subMachineInnerStroke}" stroke-width="0.9" />`;
    } else if (item.kind === 'choice') {
      const mx = sx + 8;
      glyph = `<polygon points="${mx},${row2Y - 8} ${mx + 8},${row2Y} ${mx},${row2Y + 8} ${mx - 8},${row2Y}" fill="${PALETTE.choiceBg}" stroke="${PALETTE.choiceStroke}" stroke-width="1.8" />`;
    } else if (item.kind === 'start') {
      glyph = `<circle cx="${sx + 8}" cy="${row2Y}" r="7" fill="${PALETTE.startBg}" stroke="${PALETTE.startStroke}" stroke-width="2" />`;
    } else {
      glyph = `<circle cx="${sx + 8}" cy="${row2Y}" r="7" fill="${PALETTE.failBg}" stroke="${PALETTE.failStroke}" stroke-width="2.2" />`;
    }
    const labelX = sx + 22;
    const textW = Math.round(measureTextWidthPx(item.label, 6.7));
    curNodeX = labelX + textW + 18;
    return `<g>${glyph}<text x="${labelX}" y="${row2Y + 4}" font-family="${SANS_FONT}" font-size="11" font-weight="600" fill="#334155">${escapeXml(item.label)}</text></g>`;
  });

  return `<g data-export-legend="true">
    <line x1="16" y1="${legendTopY}" x2="${totalWidth - 16}" y2="${legendTopY}" stroke="${PALETTE.divider}" stroke-width="1.25" />
    ${edgeSvgs.join('\n    ')}
    ${nodeSvgs.join('\n    ')}
  </g>`;
}

export function exportGraphToSvg(
  graph: SagaGraph,
  options: SvgExportOptions = {}
): string {
  const includeHeader = options.includeHeader ?? true;
  const includeLegend = options.includeLegend ?? true;
  const locale = options.locale ?? 'en';
  const padding = options.padding ?? 44;

  if (graph.nodes.length === 0) {
    const emptyMsg =
      locale === 'zh-TW' ? '（空狀態機，尚未新增任何狀態節點）' : '(Empty state machine — no states defined)';
    const w = 720;
    const h = 300;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="background:${PALETTE.bgWhite}">
  <rect data-export-bg="white" x="0" y="0" width="${w}" height="${h}" fill="${PALETTE.bgWhite}" />
  <rect data-export-frame="true" x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="10" fill="none" stroke="${PALETTE.outerFrame}" stroke-width="1" />
  <text x="${w / 2}" y="${h / 2}" font-family="${SANS_FONT}" font-size="14" font-weight="600" fill="${PALETTE.subtitleText}" text-anchor="middle">${escapeXml(emptyMsg)}</text>
</svg>`;
  }

  const routedEdges = computeGraphEdgeRoutes(graph.nodes, graph.edges);

  // Clip-proof global bounding box covering nodes, external node labels, edge control/waypoints, edge labels & Catch markers
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includePoint = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const n of graph.nodes) {
    includePoint(n.x, n.y);
    includePoint(n.x + n.width, n.y + n.height);

    if (isCircularNode(n) || n.type === 'Choice') {
      const cx = n.x + n.width / 2;
      const labelW = measureTextWidthPx(n.name, 7.2) + 12;
      includePoint(cx - labelW / 2, n.y + n.height + 26);
      includePoint(cx + labelW / 2, n.y + n.height + 26);
      if (n.type === 'Fail' && n.errorCode) {
        const errW = Math.min(130, measureTextWidthPx(n.errorCode, 6.4) + 12);
        includePoint(cx - errW / 2, n.y + n.height + 38);
        includePoint(cx + errW / 2, n.y + n.height + 38);
      }
    }
  }

  for (const e of graph.edges) {
    const route = routedEdges.get(e.id);
    if (!route) continue;
    includePoint(route.start.x, route.start.y);
    includePoint(route.end.x, route.end.y);
    if (route.control) {
      includePoint(route.control.x, route.control.y);
    }
    if (route.waypoints) {
      for (const wp of route.waypoints) {
        includePoint(wp.x, wp.y);
      }
    }
    if (route.labelText) {
      const { width: lw, height: lh } = estimateExportLabelBox(route.labelText);
      includePoint(route.labelPos.x - lw / 2 - 4, route.labelPos.y - lh / 2 - 4);
      includePoint(route.labelPos.x + lw / 2 + 4, route.labelPos.y + lh / 2 + 4);
    }
    if (route.catchAnchor) {
      const { x, y } = route.catchAnchor.borderPoint;
      includePoint(x - 14, y - 14);
      includePoint(x + 14, y + 14);
    }
  }

  const diagramW = Math.max(120, Math.ceil(maxX - minX));
  const diagramH = Math.max(120, Math.ceil(maxY - minY));

  const hasComment = Boolean((graph.meta.comment || '').trim());
  const headerHeight = includeHeader ? (hasComment ? 72 : 56) : 0;
  const legendHeight = includeLegend ? 66 : 0;

  // Minimum canvas width ensures header & legend rows never clip or crowd
  const minCanvasW = includeLegend ? 860 : includeHeader ? 640 : 480;
  const totalWidth = Math.max(minCanvasW, diagramW + padding * 2);
  const diagramAreaH = Math.max(240, diagramH + padding * 2);
  const totalHeight = headerHeight + diagramAreaH + legendHeight;

  // Center diagram horizontally if canvas was expanded to fit header/legend
  const extraX = Math.max(0, totalWidth - (diagramW + padding * 2)) / 2;
  const extraY = Math.max(0, diagramAreaH - (diagramH + padding * 2)) / 2;
  const offsetX = Math.round(padding + extraX - minX);
  const offsetY = Math.round(headerHeight + padding + extraY - minY);

  const edgesSvg = graph.edges
    .map((e) => {
      const route = routedEdges.get(e.id);
      if (!route) return '';
      const stroke =
        e.type === 'Compensation'
          ? PALETTE.edgeComp
          : e.type === 'Catch'
            ? PALETTE.edgeCatch
            : e.type === 'Choice'
              ? PALETTE.edgeChoice
              : PALETTE.edgeTransition;
      const markerId =
        e.type === 'Compensation'
          ? 'arrow-compensation'
          : e.type === 'Catch'
            ? 'arrow-catch'
            : e.type === 'Choice'
              ? 'arrow-choice'
              : 'arrow-transition';
      const dash =
        e.type === 'Compensation'
          ? ' stroke-dasharray="7,4"'
          : e.type === 'Catch'
            ? ' stroke-dasharray="5,3"'
            : '';
      const slash =
        e.type === 'Default' ? `\n    ${computeDefaultSlashSvg(e, route, stroke)}` : '';
      return `<g data-edge-id="${escapeXml(e.id)}" data-edge-type="${escapeXml(e.type)}">
    <path d="${route.path}" fill="none" stroke="${stroke}" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"${dash} marker-end="url(#${markerId})" />${slash}
  </g>`;
    })
    .filter(Boolean)
    .join('\n    ');

  const nodesSvg = graph.nodes.map((n) => renderNodeSvg(n)).join('\n    ');

  const catchMarkersSvg = graph.edges
    .map((e) => {
      const route = routedEdges.get(e.id);
      if (!route || !route.catchAnchor) return '';
      const { x, y } = route.catchAnchor.borderPoint;
      return `<g data-catch-marker="${escapeXml(e.id)}" data-catch-side="${route.catchAnchor.side}">
    <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="10" fill="${PALETTE.catchBadgeBg}" stroke="${PALETTE.catchBadgeStroke}" stroke-width="2.25" />
    <text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" font-family="${SANS_FONT}" font-size="11.5" font-weight="800" fill="${PALETTE.catchBadgeText}" text-anchor="middle">!</text>
  </g>`;
    })
    .filter(Boolean)
    .join('\n    ');

  const edgeLabelsSvg = graph.edges
    .map((e) => {
      const route = routedEdges.get(e.id);
      if (!route || !route.labelText) return '';
      const { display, width: lw, height: lh } = estimateExportLabelBox(route.labelText);
      const bg =
        e.type === 'Compensation'
          ? PALETTE.labelCompBg
          : e.type === 'Catch'
            ? PALETTE.labelCatchBg
            : e.type === 'Choice'
              ? PALETTE.labelChoiceBg
              : PALETTE.labelDefaultBg;
      const border =
        e.type === 'Compensation'
          ? PALETTE.labelCompBorder
          : e.type === 'Catch'
            ? PALETTE.labelCatchBorder
            : e.type === 'Choice'
              ? PALETTE.labelChoiceBorder
              : PALETTE.labelDefaultBorder;
      const textFill =
        e.type === 'Compensation'
          ? PALETTE.labelCompText
          : e.type === 'Catch'
            ? PALETTE.labelCatchText
            : e.type === 'Choice'
              ? PALETTE.labelChoiceText
              : PALETTE.labelDefaultText;
      const rx = Math.round(route.labelPos.x - lw / 2);
      const ry = Math.round(route.labelPos.y - lh / 2);
      return `<g data-edge-label="${escapeXml(e.id)}">
    <rect x="${rx}" y="${ry}" width="${lw}" height="${lh}" rx="5" fill="${bg}" stroke="${border}" stroke-width="1.25" />
    <text x="${route.labelPos.x.toFixed(1)}" y="${(route.labelPos.y + 4).toFixed(1)}" font-family="${MONO_FONT}" font-size="10.5" font-weight="700" fill="${textFill}" text-anchor="middle">${escapeXml(display)}</text>
  </g>`;
    })
    .filter(Boolean)
    .join('\n    ');

  const headerSvg = includeHeader
    ? renderHeaderBand(graph, totalWidth, headerHeight, locale)
    : '';
  const legendSvg = includeLegend
    ? renderLegendBar(totalWidth, headerHeight + diagramAreaH, locale)
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" width="${totalWidth}" height="${totalHeight}" style="background:${PALETTE.bgWhite}">
  <defs>
    <filter id="svg-card-shadow" x="-8%" y="-8%" width="118%" height="126%">
      <feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#0F172A" flood-opacity="0.10" />
    </filter>
    <marker id="arrow-transition" viewBox="0 0 10 10" refX="8.8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0.5 1.2 L 9.5 5 L 0.5 8.8 z" fill="${PALETTE.edgeTransition}" />
    </marker>
    <marker id="arrow-choice" viewBox="0 0 10 10" refX="8.8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0.5 1.2 L 9.5 5 L 0.5 8.8 z" fill="${PALETTE.edgeChoice}" />
    </marker>
    <marker id="arrow-compensation" viewBox="0 0 10 10" refX="8.8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0.5 1.2 L 9.5 5 L 0.5 8.8 z" fill="${PALETTE.edgeComp}" />
    </marker>
    <marker id="arrow-catch" viewBox="0 0 10 10" refX="8.8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0.5 1.2 L 9.5 5 L 0.5 8.8 z" fill="${PALETTE.edgeCatch}" />
    </marker>
  </defs>
  <rect data-export-bg="white" x="0" y="0" width="${totalWidth}" height="${totalHeight}" fill="${PALETTE.bgWhite}" />
  <rect data-export-frame="true" x="0.5" y="0.5" width="${totalWidth - 1}" height="${totalHeight - 1}" rx="10" fill="none" stroke="${PALETTE.outerFrame}" stroke-width="1" />
  ${headerSvg}
  <g data-diagram-layer="true" transform="translate(${offsetX}, ${offsetY})">
    ${edgesSvg}
    ${nodesSvg}
    ${catchMarkersSvg}
    ${edgeLabelsSvg}
  </g>
  ${legendSvg}
</svg>`;
}
