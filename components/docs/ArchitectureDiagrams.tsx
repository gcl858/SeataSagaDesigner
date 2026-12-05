'use client';

import React from 'react';
import { ArchitectureDiagramId } from '@/lib/docs/docsCatalog';
import { Locale } from '@/lib/saga/i18n';

interface ArchitectureDiagramProps {
  id: ArchitectureDiagramId;
  locale: Locale;
}

export default function ArchitectureDiagram({
  id,
  locale,
}: ArchitectureDiagramProps) {
  const isZh = locale === 'zh-TW';

  if (id === 'project-simulator-architecture') {
    return renderProjectSimulatorDiagram(isZh);
  }

  if (id === 'codegen-ir-pipeline') {
    return renderCodegenIrDiagram(isZh);
  }

  if (id === 'relation-spotlight-flow') {
    return (
      <svg
        viewBox="0 0 840 250"
        className="w-full h-auto block text-slate-800 dark:text-slate-100"
        role="img"
        aria-label={
          isZh
            ? '畫布關聯聚焦追蹤與模擬器優先權協作架構圖'
            : 'Canvas Relation Spotlight and simulator priority flow diagram'
        }
      >
        <defs>
          <marker
            id="spot-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" className="fill-blue-600 dark:fill-blue-400" />
          </marker>
          <marker
            id="spot-cyan"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" className="fill-cyan-600 dark:fill-cyan-400" />
          </marker>
          <marker
            id="spot-emerald"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" className="fill-emerald-600 dark:fill-emerald-400" />
          </marker>
        </defs>

        {/* Stage 1: Trigger Anchor */}
        <rect
          x="14"
          y="22"
          width="174"
          height="156"
          rx="10"
          className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700"
          strokeWidth="1.5"
        />
        <text x="101" y="48" textAnchor="middle" className="fill-blue-700 dark:fill-blue-400 text-[11px] font-mono font-semibold">
          TRIGGER ANCHOR
        </text>
        <text x="101" y="70" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-semibold">
          {isZh ? '聚焦焦點來源' : 'Focus Triggers'}
        </text>
        <text x="28" y="98" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 懸停 / 點選節點或連線' : '• Hover / Select Node/Edge'}
        </text>
        <text x="28" y="120" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 快捷鍵 H 開關聚焦' : '• H Key: Toggle Spotlight'}
        </text>
        <text x="28" y="142" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 快捷鍵 P 釘選鎖定' : '• P Key: Pin Active Focus'}
        </text>
        <text x="28" y="164" className="fill-slate-500 dark:text-slate-400 text-[10px] font-mono">
          Esc · Clear Focus/Pin
        </text>

        <line x1="188" y1="100" x2="216" y2="100" className="stroke-blue-600 dark:stroke-blue-400" strokeWidth="1.75" markerEnd="url(#spot-arrow)" />

        {/* Stage 2: BFS Traversal Engine */}
        <rect
          x="224"
          y="22"
          width="196"
          height="156"
          rx="10"
          className="fill-blue-50/60 dark:fill-blue-950/35 stroke-blue-500 dark:stroke-blue-400"
          strokeWidth="1.75"
        />
        <text x="322" y="48" textAnchor="middle" className="fill-blue-700 dark:fill-blue-300 text-[11px] font-mono font-semibold">
          GRAPH BFS ENGINE
        </text>
        <text x="322" y="70" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-semibold">
          {isZh ? '雙向血緣分析器 (L)' : 'Bi-Directional BFS (L)'}
        </text>
        <rect x="240" y="84" width="164" height="32" rx="6" className="fill-white dark:fill-slate-900 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
        <text x="322" y="104" textAnchor="middle" className="fill-slate-800 dark:fill-slate-200 text-[11px] font-medium">
          {isZh ? '1 層直連 (Direct 1-Hop)' : 'Direct (1-Hop Neighbors)'}
        </text>
        <rect x="240" y="126" width="164" height="32" rx="6" className="fill-white dark:fill-slate-900 stroke-blue-300 dark:stroke-blue-700" strokeWidth="1" />
        <text x="322" y="146" textAnchor="middle" className="fill-blue-700 dark:fill-blue-300 text-[11px] font-semibold">
          {isZh ? '全路徑血緣 (Full Lineage)' : 'Full Lineage (+Hop Dist)'}
        </text>

        {/* Split to Canvas Render & Top Relation Bar */}
        <path d="M 420 76 C 446 76 446 58 474 58" fill="none" className="stroke-cyan-600 dark:stroke-cyan-400" strokeWidth="1.75" markerEnd="url(#spot-cyan)" />
        <path d="M 420 126 C 446 126 446 142 474 142" fill="none" className="stroke-emerald-600 dark:stroke-emerald-400" strokeWidth="1.75" markerEnd="url(#spot-emerald)" />

        {/* Stage 3A: Canvas Visual Layer */}
        <rect
          x="482"
          y="16"
          width="342"
          height="78"
          rx="10"
          className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700"
          strokeWidth="1.5"
        />
        <text x="498" y="40" className="fill-slate-900 dark:fill-slate-100 text-[12px] font-semibold">
          {isZh ? '畫布語意高亮與流動動畫（自動壓暗背景）' : 'Canvas Semantic Highlight & Flow Overlay'}
        </text>
        <text x="498" y="62" className="fill-cyan-700 dark:fill-cyan-300 text-[11px] font-mono">
          {isZh ? '■ 青藍 上游' : '■ Cyan Upstream'}
        </text>
        <text x="594" y="62" className="fill-emerald-700 dark:fill-emerald-300 text-[11px] font-mono">
          {isZh ? '■ 翠綠 下游' : '■ Emerald Downstream'}
        </text>
        <text x="716" y="62" className="fill-amber-700 dark:fill-amber-300 text-[11px] font-mono">
          {isZh ? '⋯ Catch / 補償' : '⋯ Catch / Comp'}
        </text>
        <text x="498" y="82" className="fill-slate-500 dark:fill-slate-400 text-[10px]">
          {isZh ? '尊重 prefers-reduced-motion，可獨立切換流動脈衝動畫' : 'Respects prefers-reduced-motion with independent Flow toggle'}
        </text>

        {/* Stage 3B: Top Relation Bar */}
        <rect
          x="482"
          y="106"
          width="342"
          height="74"
          rx="10"
          className="fill-white dark:fill-slate-900 stroke-emerald-500 dark:stroke-emerald-500/80"
          strokeWidth="1.5"
        />
        <text x="498" y="130" className="fill-slate-900 dark:fill-slate-100 text-[12px] font-semibold">
          {isZh ? '頂部懸浮關聯導覽列 (CanvasRelationBar)' : 'Top Floating Relation Bar (CanvasRelationBar)'}
        </text>
        <text x="498" y="152" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 上游 / 下游節點一鍵跳轉置中（>3 自動收折至 +N 選單）' : '• One-click Upstream / Downstream jumps (+N overflow menu)'}
        </text>
        <text x="498" y="170" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 連線焦點模式：來源節點 → 標籤 → 目標節點雙端快速跳轉' : '• Edge Focus mode: Source -> Label -> Target endpoint jumps'}
        </text>

        {/* Bottom Priority Guard */}
        <rect
          x="14"
          y="196"
          width="810"
          height="40"
          rx="8"
          className="fill-amber-50/70 dark:fill-amber-950/35 stroke-amber-300 dark:stroke-amber-800/80"
          strokeWidth="1"
        />
        <text x="419" y="220" textAnchor="middle" className="fill-amber-900 dark:fill-amber-200 text-[11.5px] font-medium">
          {isZh
            ? '優先權協作保護：當「執行模擬」產生活躍軌跡時，關聯聚焦自動禮讓給 SU / FA / COMPENSATED 模擬著色，避免視覺衝突'
            : 'Priority Guard: Yields automatically whenever an active Simulation trace is displayed so SU / FA / COMPENSATED states remain clear'}
        </text>
      </svg>
    );
  }

  if (id === 'layout-routing-pipeline') {
    return (
      <svg
        viewBox="0 0 840 245"
        className="w-full h-auto block text-slate-800 dark:text-slate-100"
        role="img"
        aria-label={
          isZh
            ? '四階段自動排版、360° 繞道與 AI 偏好精修管線架構圖'
            : 'Four-stage auto-layout, 360-degree corridor routing, and AI preset refinement pipeline'
        }
      >
        <defs>
          <marker
            id="lay-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" className="fill-blue-600 dark:fill-blue-400" />
          </marker>
        </defs>

        {/* Stage 1 */}
        <rect x="14" y="28" width="182" height="176" rx="10" className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
        <text x="105" y="54" textAnchor="middle" className="fill-blue-700 dark:fill-blue-400 text-[11px] font-mono font-semibold">
          STAGE 1 · SWIMLANES
        </text>
        <text x="105" y="76" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-semibold">
          {isZh ? '五層語意泳道分類' : '5-Band Swimlanes'}
        </text>
        <text x="28" y="106" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 上層 -1：逾時 / 對帳 / 診斷' : '• Band -1: Timeout / Query'}
        </text>
        <text x="28" y="128" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 主幹  0：正向主流程置中' : '• Band  0: 0px Happy Spine'}
        </text>
        <text x="28" y="150" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 下層 +1：配對補償與拒單' : '• Band +1: Compensate / Reject'}
        </text>
        <text x="28" y="172" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 底層 +2/+3：回滾鏈與告警' : '• Band +2/+3: Rollback & Alert'}
        </text>

        <line x1="196" y1="116" x2="220" y2="116" className="stroke-blue-600 dark:stroke-blue-400" strokeWidth="1.75" markerEnd="url(#lay-arrow)" />

        {/* Stage 2 */}
        <rect x="226" y="28" width="182" height="176" rx="10" className="fill-white dark:fill-slate-900 stroke-blue-500 dark:stroke-blue-400" strokeWidth="1.5" />
        <text x="317" y="54" textAnchor="middle" className="fill-blue-700 dark:fill-blue-400 text-[11px] font-mono font-semibold">
          STAGE 2 · DAG + AI
        </text>
        <text x="317" y="76" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-semibold">
          {isZh ? '最長路徑分欄 / AI 偏好' : 'DAG Columns / AI Presets'}
        </text>
        <text x="240" y="106" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 橫向 / 精簡 / 縱向三模式' : '• Horiz / Compact / Vertical'}
        </text>
        <text x="240" y="128" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• Succeed 恆定置於最末端' : '• Succeed Strictly Rightmost'}
        </text>
        <text x="240" y="150" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• MiniMax M3.1-Flash / M3' : '• MiniMax M3.1-Flash / M3'}
        </text>
        <text x="240" y="172" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 個人偏好預設集與連線診斷' : '• Saved Presets & Diagnostics'}
        </text>

        <line x1="408" y1="116" x2="432" y2="116" className="stroke-blue-600 dark:stroke-blue-400" strokeWidth="1.75" markerEnd="url(#lay-arrow)" />

        {/* Stage 3 */}
        <rect x="438" y="28" width="182" height="176" rx="10" className="fill-white dark:fill-slate-900 stroke-amber-500 dark:stroke-amber-400" strokeWidth="1.5" />
        <text x="529" y="54" textAnchor="middle" className="fill-amber-700 dark:fill-amber-400 text-[11px] font-mono font-semibold">
          STAGE 3 · ROUTE
        </text>
        <text x="529" y="76" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-semibold">
          {isZh ? '360° 錨點與通道繞道' : '360° Catch & Corridors'}
        </text>
        <text x="452" y="106" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• Catch 四邊動態追蹤目標' : '• 4-Border Auto Catch Tracking'}
        </text>
        <text x="452" y="128" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 可拖曳釘選 sourceAnchor' : '• Draggable Pinned Anchor'}
        </text>
        <text x="452" y="150" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 同起終點平行弧線分離' : '• Parallel Transition/Catch'}
        </text>
        <text x="452" y="172" className="fill-slate-600 dark:text-slate-300 text-[11px]">
          {isZh ? '• 10px 平行圓角通道匯流排' : '• 10px Rounded Corridor Bus'}
        </text>

        <line x1="620" y1="116" x2="644" y2="116" className="stroke-blue-600 dark:stroke-blue-400" strokeWidth="1.75" markerEnd="url(#lay-arrow)" />

        {/* Stage 4 */}
        <rect x="650" y="28" width="176" height="176" rx="10" className="fill-emerald-50/70 dark:fill-emerald-950/30 stroke-emerald-600 dark:stroke-emerald-500" strokeWidth="1.75" />
        <text x="738" y="54" textAnchor="middle" className="fill-emerald-700 dark:fill-emerald-400 text-[11px] font-mono font-semibold">
          STAGE 4 · VERIFY
        </text>
        <text x="738" y="76" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-semibold">
          {isZh ? '零重疊精修輸出' : 'Zero-Collision Output'}
        </text>
        <text x="664" y="106" className="fill-slate-700 dark:text-slate-200 text-[11px]">
          {isZh ? '✓ 0 節點重疊' : '✓ 0 Node Overlaps'}
        </text>
        <text x="664" y="128" className="fill-slate-700 dark:text-slate-200 text-[11px]">
          {isZh ? '✓ 0 連線穿過無關節點' : '✓ 0 Routed Node Hits'}
        </text>
        <text x="664" y="150" className="fill-slate-700 dark:text-slate-200 text-[11px]">
          {isZh ? '✓ 寫入 .layout.* 側車檔' : '✓ Syncs .layout.* Sidecar'}
        </text>
        <text x="664" y="172" className="fill-slate-700 dark:text-slate-200 text-[11px]">
          {isZh ? '✓ 支援 SVG / PNG 2x・3x' : '✓ Ready for SVG / PNG 2x-3x'}
        </text>
      </svg>
    );
  }

  if (id === 'yaml-ast-pipeline') {
    return (
      <svg
        viewBox="0 0 840 240"
        className="w-full h-auto block text-slate-800 dark:text-slate-100"
        role="img"
        aria-label={
          isZh
            ? 'YAML AST 註解保留管線架構圖'
            : 'YAML AST comment-preserving pipeline diagram'
        }
      >
        <defs>
          <marker
            id="doc-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" className="fill-slate-400 dark:fill-slate-500" />
          </marker>
          <marker
            id="doc-arrow-blue"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" className="fill-blue-600 dark:fill-blue-400" />
          </marker>
        </defs>

        <rect x="16" y="70" width="156" height="96" rx="10" className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
        <text x="94" y="102" textAnchor="middle" className="fill-blue-700 dark:fill-blue-400 text-[11px] font-mono font-semibold">
          .saga.yaml
        </text>
        <text x="94" y="124" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-semibold">
          {isZh ? '原始 YAML 檔案' : 'Source YAML'}
        </text>
        <text x="94" y="146" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[11px] font-mono">
          # Header / Inline / Block
        </text>

        <path d="M 172 102 C 204 102 204 54 236 54" fill="none" className="stroke-blue-600 dark:stroke-blue-400" strokeWidth="1.75" markerEnd="url(#doc-arrow-blue)" />
        <path d="M 172 134 C 204 134 204 182 236 182" fill="none" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.75" strokeDasharray="5 4" markerEnd="url(#doc-arrow)" />

        <rect x="244" y="18" width="176" height="76" rx="10" className="fill-blue-50/70 dark:fill-blue-950/40 stroke-blue-500 dark:stroke-blue-500/70" strokeWidth="1.5" />
        <text x="332" y="46" textAnchor="middle" className="fill-blue-700 dark:fill-blue-300 text-[12px] font-semibold">
          {isZh ? '視覺化畫布模型 (SagaGraph)' : 'Visual Graph (SagaGraph)'}
        </text>
        <text x="332" y="68" textAnchor="middle" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
          {isZh ? '拖曳座標 · 修改屬性 · 重命名' : 'Drag · Edit Props · Rename'}
        </text>

        <rect x="244" y="144" width="176" height="76" rx="10" className="fill-slate-50 dark:fill-slate-800/80 stroke-slate-300 dark:stroke-slate-600" strokeWidth="1.5" />
        <text x="332" y="172" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[12px] font-semibold">
          {isZh ? '雙檔 YAML v2 AST' : 'Dual YAML v2 AST'}
        </text>
        <text x="332" y="194" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[10.5px] font-mono">
          yamlTemplate + layoutTemplate
        </text>

        <path d="M 420 56 C 452 56 452 104 484 104" fill="none" className="stroke-blue-600 dark:stroke-blue-400" strokeWidth="1.75" markerEnd="url(#doc-arrow-blue)" />
        <path d="M 420 182 C 452 182 452 132 484 132" fill="none" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.75" strokeDasharray="5 4" markerEnd="url(#doc-arrow)" />

        <rect x="492" y="70" width="156" height="96" rx="10" className="fill-white dark:fill-slate-900 stroke-emerald-600 dark:stroke-emerald-500" strokeWidth="1.75" />
        <text x="570" y="102" textAnchor="middle" className="fill-emerald-700 dark:fill-emerald-400 text-[11px] font-mono font-semibold">
          AST Reconciler
        </text>
        <text x="570" y="124" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-semibold">
          {isZh ? '就地鍵值與鍵名調和' : 'In-Place AST Merge'}
        </text>
        <text x="570" y="146" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[11px]">
          {isZh ? '僅更新異動節點與屬性' : 'Preserves keys & order'}
        </text>

        <line x1="648" y1="118" x2="682" y2="118" className="stroke-blue-600 dark:stroke-blue-400" strokeWidth="1.75" markerEnd="url(#doc-arrow-blue)" />

        <rect x="690" y="70" width="134" height="96" rx="10" className="fill-emerald-50/70 dark:fill-emerald-950/40 stroke-emerald-600 dark:stroke-emerald-500/80" strokeWidth="1.5" />
        <text x="757" y="102" textAnchor="middle" className="fill-emerald-700 dark:fill-emerald-300 text-[12px] font-semibold">
          {isZh ? '雙檔無損輸出' : 'Lossless Split Pair'}
        </text>
        <text x="757" y="124" textAnchor="middle" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
          {isZh ? '100% 保留 # 註解' : '100% # Comments'}
        </text>
        <text x="757" y="146" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono">
          .yaml + .layout.yaml
        </text>
      </svg>
    );
  }

  if (id === 'submachine-stack') {
    return (
      <svg
        viewBox="0 0 840 250"
        className="w-full h-auto block text-slate-800 dark:text-slate-100"
        role="img"
        aria-label={
          isZh
            ? '三層 SubStateMachine 呼叫堆疊架構圖'
            : '3-level SubStateMachine call stack diagram'
        }
      >
        <defs>
          <marker
            id="sub-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" className="fill-sky-600 dark:fill-sky-400" />
          </marker>
        </defs>

        <rect x="20" y="30" width="224" height="136" rx="10" className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
        <text x="36" y="54" className="fill-slate-500 dark:fill-slate-400 text-[11px] font-mono">
          LEVEL 1 · ROOT
        </text>
        <text x="36" y="76" className="fill-slate-900 dark:fill-slate-100 text-[14px] font-semibold font-mono">
          orderFulfillmentSaga
        </text>
        <rect x="36" y="92" width="192" height="34" rx="6" className="fill-sky-50 dark:fill-sky-950/60 stroke-sky-600 dark:stroke-sky-400" strokeWidth="1.25" />
        <text x="132" y="113" textAnchor="middle" className="fill-sky-800 dark:fill-sky-200 text-[11px] font-mono font-semibold">
          PaymentSubMachine
        </text>
        <text x="36" y="148" className="fill-slate-500 dark:fill-slate-400 text-[11px]">
          {isZh ? '獨立歷史堆疊 #1 · 雙擊進入' : 'Isolated History #1 · Double-click'}
        </text>

        <line x1="244" y1="108" x2="296" y2="108" className="stroke-sky-600 dark:stroke-sky-400" strokeWidth="2" markerEnd="url(#sub-arrow)" />
        <text x="270" y="96" textAnchor="middle" className="fill-sky-700 dark:fill-sky-300 text-[10px] font-mono">
          dblclick
        </text>

        <rect x="306" y="30" width="234" height="136" rx="10" className="fill-white dark:fill-slate-900 stroke-sky-500 dark:stroke-sky-500/80" strokeWidth="1.75" />
        <text x="322" y="54" className="fill-sky-700 dark:fill-sky-400 text-[11px] font-mono">
          LEVEL 2 · SUB-MACHINE
        </text>
        <text x="322" y="76" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-semibold font-mono">
          paymentSettlementSubSaga
        </text>
        <rect x="322" y="92" width="202" height="34" rx="6" className="fill-sky-50 dark:fill-sky-950/60 stroke-sky-600 dark:stroke-sky-400" strokeWidth="1.25" />
        <text x="423" y="113" textAnchor="middle" className="fill-sky-800 dark:fill-sky-200 text-[11px] font-mono font-semibold">
          FraudSubCheck
        </text>
        <text x="322" y="148" className="fill-slate-500 dark:fill-slate-400 text-[11px]">
          {isZh ? '獨立歷史堆疊 #2 · Alt+← 返回' : 'Isolated History #2 · Alt+Left'}
        </text>

        <line x1="540" y1="108" x2="592" y2="108" className="stroke-sky-600 dark:stroke-sky-400" strokeWidth="2" markerEnd="url(#sub-arrow)" />
        <text x="566" y="96" textAnchor="middle" className="fill-sky-700 dark:fill-sky-300 text-[10px] font-mono">
          dblclick
        </text>

        <rect x="602" y="30" width="218" height="136" rx="10" className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
        <text x="618" y="54" className="fill-slate-500 dark:fill-slate-400 text-[11px] font-mono">
          LEVEL 3 · LEAF MACHINE
        </text>
        <text x="618" y="76" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-semibold font-mono">
          fraudVerificationSubSaga
        </text>
        <text x="618" y="106" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
          {isZh ? '裝置指紋 + 名單查核 + 風控評分' : 'Device + Blacklist + Risk Score'}
        </text>
        <text x="618" y="148" className="fill-slate-500 dark:fill-slate-400 text-[11px]">
          {isZh ? '獨立歷史堆疊 #3 · 遞迴模擬' : 'Isolated History #3 · Recursive Sim'}
        </text>

        <rect x="20" y="188" width="800" height="42" rx="8" className="fill-slate-50 dark:fill-slate-800/70 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
        <text x="420" y="213" textAnchor="middle" className="fill-slate-700 dark:fill-slate-200 text-[12px] font-medium">
          {isZh
            ? '安全防護：循環參考阻斷（A → B → A） · 自動鷹架建立 · 麵包屑還原父節點選取 · 父子專案自動拆分打包 (.zip)'
            : 'Safety Guards: Circular reference blocker (A -> B -> A) · Auto-scaffolding · Parent selection restore · Auto-split project bundle (.zip)'}
        </text>
      </svg>
    );
  }

  if (id === 'saga-lifecycle') {
    return (
      <svg
        viewBox="0 0 840 260"
        className="w-full h-auto block text-slate-800 dark:text-slate-100"
        role="img"
        aria-label={
          isZh
            ? 'Seata Saga 正向執行與 LIFO 補償流程圖'
            : 'Seata Saga forward execution and LIFO compensation diagram'
        }
      >
        <defs>
          <marker id="life-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" className="fill-emerald-600 dark:fill-emerald-400" />
          </marker>
          <marker id="life-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" className="fill-amber-600 dark:fill-amber-400" />
          </marker>
          <marker id="life-indigo" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" className="fill-indigo-600 dark:fill-indigo-400" />
          </marker>
        </defs>

        <circle cx="48" cy="64" r="20" className="fill-emerald-50 dark:fill-emerald-950/60 stroke-emerald-600 dark:stroke-emerald-400" strokeWidth="2" />
        <text x="48" y="68" textAnchor="middle" className="fill-emerald-700 dark:fill-emerald-300 text-[11px] font-semibold">Start</text>

        <line x1="68" y1="64" x2="112" y2="64" className="stroke-emerald-600 dark:stroke-emerald-400" strokeWidth="1.75" markerEnd="url(#life-green)" />

        <rect x="120" y="34" width="166" height="60" rx="8" className="fill-white dark:fill-slate-900 stroke-emerald-600 dark:stroke-emerald-500" strokeWidth="1.75" />
        <text x="203" y="58" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[12px] font-semibold font-mono">1. ReduceInventory</text>
        <text x="203" y="78" textAnchor="middle" className="fill-emerald-700 dark:fill-emerald-400 text-[11px]">{isZh ? 'SU 成功 · 推入補償堆疊' : 'SU · Push Compensation'}</text>

        <line x1="286" y1="64" x2="338" y2="64" className="stroke-emerald-600 dark:stroke-emerald-400" strokeWidth="1.75" markerEnd="url(#life-green)" />

        <rect x="346" y="34" width="166" height="60" rx="8" className="fill-amber-50/70 dark:fill-amber-950/40 stroke-amber-600 dark:stroke-amber-400" strokeWidth="1.75" />
        <text x="429" y="58" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[12px] font-semibold font-mono">2. ReduceBalance</text>
        <text x="429" y="78" textAnchor="middle" className="fill-amber-700 dark:fill-amber-300 text-[11px]">{isZh ? '拋出 RuntimeException' : 'Throws Exception (UN)'}</text>

        <line x1="512" y1="64" x2="578" y2="64" className="stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" strokeDasharray="4 4" />
        <circle cx="614" cy="64" r="20" className="fill-slate-50 dark:fill-slate-800 stroke-slate-300 dark:stroke-slate-600" strokeWidth="1.5" />
        <text x="614" y="68" textAnchor="middle" className="fill-slate-400 text-[10px] font-mono">Succeed</text>

        <path d="M 429 94 L 429 144" fill="none" className="stroke-amber-600 dark:stroke-amber-400" strokeWidth="2" strokeDasharray="4 3" markerEnd="url(#life-amber)" />
        <text x="442" y="124" className="fill-amber-700 dark:fill-amber-300 text-[11px] font-mono">Catch: Throwable</text>

        <rect x="346" y="152" width="166" height="58" rx="8" className="fill-indigo-50/70 dark:fill-indigo-950/50 stroke-indigo-600 dark:stroke-indigo-400" strokeWidth="1.75" />
        <text x="429" y="176" textAnchor="middle" className="fill-indigo-800 dark:fill-indigo-200 text-[12px] font-semibold font-mono">CompensationTrigger</text>
        <text x="429" y="196" textAnchor="middle" className="fill-indigo-700 dark:fill-indigo-300 text-[11px]">{isZh ? '啟動 LIFO 反向回滾' : 'Trigger LIFO Rollback'}</text>

        <line x1="346" y1="181" x2="294" y2="181" className="stroke-indigo-600 dark:stroke-indigo-400" strokeWidth="2" strokeDasharray="6 4" markerEnd="url(#life-indigo)" />

        <rect x="120" y="152" width="166" height="58" rx="8" className="fill-white dark:fill-slate-900 stroke-indigo-500 dark:stroke-indigo-400" strokeWidth="1.5" strokeDasharray="5 3" />
        <text x="203" y="176" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[11px] font-semibold font-mono">CompensateInventory</text>
        <text x="203" y="196" textAnchor="middle" className="fill-indigo-700 dark:fill-indigo-300 text-[11px]">{isZh ? '已成功回補庫存' : 'Inventory Restored'}</text>

        <line x1="203" y1="94" x2="203" y2="144" className="stroke-indigo-400 dark:stroke-indigo-500" strokeWidth="1.5" strokeDasharray="4 4" markerEnd="url(#life-indigo)" />

        <line x1="512" y1="181" x2="584" y2="181" className="stroke-red-500 dark:stroke-red-400" strokeWidth="1.75" />
        <circle cx="614" cy="181" r="22" className="fill-red-50 dark:fill-red-950/50 stroke-red-600 dark:stroke-red-400" strokeWidth="2" />
        <text x="614" y="185" textAnchor="middle" className="fill-red-700 dark:fill-red-300 text-[11px] font-semibold">Fail</text>

        <rect x="668" y="34" width="154" height="176" rx="10" className="fill-slate-50 dark:fill-slate-800/70 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
        <text x="684" y="60" className="fill-slate-900 dark:fill-slate-100 text-[12px] font-semibold">{isZh ? '執行結果狀態' : 'Outcome States'}</text>
        <text x="684" y="88" className="fill-emerald-700 dark:fill-emerald-400 text-[11px] font-mono">SU · {isZh ? '成功提交' : 'Success'}</text>
        <text x="684" y="114" className="fill-amber-700 dark:fill-amber-300 text-[11px] font-mono">UN · {isZh ? '異常捕獲' : 'Unknown/Exc'}</text>
        <text x="684" y="140" className="fill-indigo-700 dark:fill-indigo-300 text-[11px] font-mono">COMP · {isZh ? 'LIFO 補償' : 'Compensated'}</text>
        <text x="684" y="166" className="fill-red-700 dark:fill-red-400 text-[11px] font-mono">FA · {isZh ? '終止回滾' : 'Aborted Fail'}</text>
      </svg>
    );
  }

  // vscode-bridge: Redesigned to match the actual offline .vsix Local HTTP Server + Status Bar + Custom Editor architecture
  return (
    <svg
      viewBox="0 0 840 264"
      className="w-full h-auto block text-slate-800 dark:text-slate-100"
      role="img"
      aria-label={
        isZh
          ? 'VS Code 離線本地 HTTP 伺服器與 Custom Editor 雙向同步架構圖'
          : 'VS Code offline local HTTP server and Custom Editor bidirectional sync diagram'
      }
    >
      <defs>
        <marker id="vsc-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" className="fill-blue-600 dark:fill-blue-400" />
        </marker>
        <marker id="vsc-emerald" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" className="fill-emerald-600 dark:fill-emerald-400" />
        </marker>
      </defs>

      {/* Left: VS Code Extension Host */}
      <rect x="14" y="20" width="234" height="176" rx="10" className="fill-white dark:fill-slate-900 stroke-blue-500 dark:stroke-blue-500/80" strokeWidth="1.75" />
      <text x="30" y="46" className="fill-blue-700 dark:fill-blue-400 text-[10.5px] font-mono font-semibold">
        VS CODE EXTENSION HOST (.VSIX)
      </text>
      <text x="30" y="68" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-semibold">
        {isZh ? '內建本地 HTTP 伺服器' : 'Embedded HTTP Server'}
      </text>
      <text x="30" y="92" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
        • 127.0.0.1:18090 ({isZh ? '自動避開佔用' : 'Auto Port'})
      </text>
      <text x="30" y="114" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
        • {isZh ? '底部狀態列一鍵啟停 + Tooltip' : 'Status Bar Toggle & Tooltip'}
      </text>
      <text x="30" y="136" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
        • {isZh ? 'Keep-Alive 連線清理即時釋放' : 'Clean Keep-Alive Shutdown'}
      </text>
      <text x="30" y="158" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
        • {isZh ? '原生代理 /api/saga/ai-layout' : 'Native /api/saga/ai-layout'}
      </text>
      <text x="30" y="182" className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono">
        npm run build:vsix · 100% Offline
      </text>

      {/* Arrow Host -> Bundled Site */}
      <line x1="248" y1="108" x2="294" y2="108" className="stroke-blue-600 dark:stroke-blue-400" strokeWidth="1.75" markerEnd="url(#vsc-blue)" />

      {/* Center: Bundled Static Site */}
      <rect x="302" y="20" width="224" height="176" rx="10" className="fill-slate-50 dark:fill-slate-800/80 stroke-slate-300 dark:stroke-slate-600" strokeWidth="1.5" />
      <text x="414" y="46" textAnchor="middle" className="fill-slate-600 dark:fill-slate-300 text-[10.5px] font-mono font-semibold">
        BUNDLED WEB APP (out/)
      </text>
      <text x="414" y="68" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-semibold">
        {isZh ? '完整離線設計器網站' : 'Full Offline Designer Site'}
      </text>
      <text x="318" y="96" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
        • / ({isZh ? '畫布、關聯聚焦與模擬器' : 'Canvas, Spotlight & Sim'})
      </text>
      <text x="318" y="118" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
        • /docs ({isZh ? '12 章離線檢索文件' : '12-Chapter Offline Docs'})
      </text>
      <text x="318" y="140" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
        • ?embed=vscode (Webview)
      </text>
      <text x="318" y="162" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
        • vscode.env.asExternalUri
      </text>
      <text x="318" y="182" className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono">
        WSL · Remote-SSH · Containers
      </text>

      {/* Split arrows to Right top & bottom */}
      <path d="M 526 78 C 552 78 552 60 578 60" fill="none" className="stroke-blue-600 dark:stroke-blue-400" strokeWidth="1.75" markerEnd="url(#vsc-blue)" />
      <path d="M 526 138 C 552 138 552 152 578 152" fill="none" className="stroke-emerald-600 dark:stroke-emerald-400" strokeWidth="1.75" markerEnd="url(#vsc-emerald)" />

      {/* Right Top: Standalone Browser / VS Code Tab */}
      <rect x="586" y="20" width="238" height="80" rx="10" className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
      <text x="602" y="44" className="fill-blue-700 dark:fill-blue-400 text-[11px] font-semibold">
        {isZh ? '外部瀏覽器 / VS Code 分頁模式' : 'External Browser / VS Code Tab'}
      </text>
      <text x="602" y="66" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
        {isZh ? '• 狀態列地球圖示一鍵開啟完整網站' : '• One-click Globe icon from Status Bar'}
      </text>
      <text x="602" y="86" className="fill-slate-600 dark:fill-slate-300 text-[11px]">
        {isZh ? '• 完整檔案拖曳匯入與 PNG/SVG 匯出' : '• Full drag-drop I/O & PNG/SVG export'}
      </text>

      {/* Right Bottom: Custom Editor Bidirectional Sync */}
      <rect x="586" y="112" width="238" height="84" rx="10" className="fill-emerald-50/60 dark:fill-emerald-950/35 stroke-emerald-600 dark:stroke-emerald-500" strokeWidth="1.75" />
      <text x="602" y="136" className="fill-emerald-800 dark:fill-emerald-300 text-[11px] font-semibold">
        CustomTextEditorProvider (*.saga.*)
      </text>
      <text x="602" y="158" className="fill-slate-700 dark:fill-slate-200 text-[11px]">
        {isZh ? '• 雙向游標同步 + 同目錄 *.layout.* 監聽' : '• Cursor sync + sibling *.layout.* watch'}
      </text>
      <text x="602" y="178" className="fill-slate-700 dark:fill-slate-200 text-[11px]">
        {isZh ? '• Problems 診斷、CodeLens 與 Schema' : '• Problems diagnostics, CodeLens & Schema'}
      </text>

      {/* Bottom Protocol Summary */}
      <rect x="14" y="212" width="810" height="38" rx="8" className="fill-slate-50 dark:fill-slate-800/70 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
      <text x="419" y="235" textAnchor="middle" className="fill-slate-700 dark:fill-slate-200 text-[11px] font-mono">
        host:loadDocument · host:cursorChanged ↔ designer:updateDocument · designer:revealSource · designer:diagnostics
      </text>
    </svg>
  );
}

export function renderProjectSimulatorDiagram(isZh: boolean) {
  return (
    <svg
      viewBox="0 0 840 276"
      className="w-full h-auto block text-slate-800 dark:text-slate-100"
      role="img"
      aria-label={
        isZh
          ? '專案模擬工作台五大分頁與執行引擎協作架構圖'
          : 'Project Simulator workbench and runtime engine architecture diagram'
      }
    >
      <defs>
        <marker id="psim-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" className="fill-blue-600 dark:fill-blue-400" />
        </marker>
        <marker id="psim-emerald" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" className="fill-emerald-600 dark:fill-emerald-400" />
        </marker>
        <marker id="psim-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" className="fill-amber-600 dark:fill-amber-400" />
        </marker>
      </defs>

      {/* Column 1: Feature Bundle Input */}
      <rect x="14" y="18" width="178" height="176" rx="10" className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
      <text x="103" y="42" textAnchor="middle" className="fill-blue-700 dark:fill-blue-400 text-[10.5px] font-mono font-semibold">
        FEATURE BUNDLE
      </text>
      <text x="103" y="64" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[12.5px] font-semibold">
        {isZh ? '專案資料夾自動載入' : 'Auto-Discovered Bundle'}
      </text>
      <text x="26" y="88" className="fill-slate-600 dark:fill-slate-300 text-[9.5px] font-mono">• feature.yaml</text>
      <text x="26" y="108" className="fill-slate-600 dark:fill-slate-300 text-[9.5px] font-mono">• specs/internal &amp; ext.</text>
      <text x="26" y="128" className="fill-slate-600 dark:fill-slate-300 text-[9.5px] font-mono">• statelang/*.saga.yaml</text>
      <text x="26" y="148" className="fill-slate-600 dark:fill-slate-300 text-[9.5px] font-mono">• services/*.java|.mock.js</text>
      <text x="26" y="168" className="fill-slate-600 dark:fill-slate-300 text-[9.5px] font-mono">• tests/scenarios.yaml</text>

      <line x1="192" y1="106" x2="220" y2="106" className="stroke-blue-600 dark:stroke-blue-400" strokeWidth="1.75" markerEnd="url(#psim-blue)" />

      {/* Column 2: Entry Gateway + Saga Runtime */}
      <rect x="228" y="18" width="234" height="176" rx="10" className="fill-blue-50/60 dark:fill-blue-950/35 stroke-blue-500 dark:stroke-blue-400" strokeWidth="1.75" />
      <text x="345" y="42" textAnchor="middle" className="fill-blue-700 dark:fill-blue-300 text-[10.5px] font-mono font-semibold">
        IN-BROWSER RUNTIME ENGINE
      </text>
      <text x="345" y="64" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[12.5px] font-semibold">
        {isZh ? 'Entry Gateway 與 Saga 執行器' : 'Entry Gateway & Saga Runtime'}
      </text>
      <rect x="242" y="78" width="206" height="32" rx="6" className="fill-white dark:fill-slate-900 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
      <text x="345" y="98" textAnchor="middle" className="fill-slate-800 dark:fill-slate-200 text-[10.5px] font-medium">
        {isZh ? 'OpenAPI 驗證 · 冪等防重 · 故障注入' : 'OpenAPI Validation · Idempotency · Crash'}
      </text>
      <rect x="242" y="116" width="206" height="32" rx="6" className="fill-white dark:fill-slate-900 stroke-blue-300 dark:stroke-blue-700" strokeWidth="1" />
      <text x="345" y="136" textAnchor="middle" className="fill-blue-700 dark:fill-blue-300 text-[10.5px] font-semibold">
        {isZh ? 'SpEL AST · 8 大平台 Bean · LIFO 補償' : 'SpEL AST · 8 Platform Beans · LIFO'}
      </text>
      <text x="345" y="174" textAnchor="middle" className="fill-slate-600 dark:fill-slate-300 text-[10.5px]">
        {isZh ? '即時畫布回放 · 除錯時間軸 · 21 劇本矩陣' : 'Live Canvas Replay · Timeline · 21 E2E Scenarios'}
      </text>

      {/* Split arrows to Mock Server & State Store */}
      <path d="M 462 76 C 488 76 488 58 514 58" fill="none" className="stroke-amber-600 dark:stroke-amber-400" strokeWidth="1.75" markerEnd="url(#psim-amber)" />
      <path d="M 462 138 C 488 138 488 152 514 152" fill="none" className="stroke-emerald-600 dark:stroke-emerald-400" strokeWidth="1.75" markerEnd="url(#psim-emerald)" />

      {/* Column 3 Top: External Mock Server */}
      <rect x="522" y="18" width="302" height="82" rx="10" className="fill-amber-50/60 dark:fill-amber-950/30 stroke-amber-500 dark:stroke-amber-500/80" strokeWidth="1.5" />
      <text x="538" y="42" className="fill-amber-800 dark:fill-amber-300 text-[11px] font-semibold">
        {isZh ? '外部主機 Mock Server（SpringEL + Chaos）' : 'External Mock Server (SpringEL + Chaos)'}
      </text>
      <text x="538" y="64" className="fill-slate-700 dark:fill-slate-300 text-[10.5px]">
        {isZh ? '• _mocks/*.rules.yaml 條件匹配與 Dry-Run AST 樹' : '• _mocks/*.rules.yaml rules + Dry-Run AST tree'}
      </text>
      <text x="538" y="84" className="fill-slate-700 dark:fill-slate-300 text-[10.5px]">
        {isZh ? '• 延遲 / HTTP 500 / 逾時 Chaos 注入與流量日誌' : '• Latency / HTTP 500 / Timeout chaos & traffic log'}
      </text>

      {/* Column 3 Bottom: State & Audit + Diagnostics */}
      <rect x="522" y="112" width="302" height="82" rx="10" className="fill-emerald-50/60 dark:fill-emerald-950/30 stroke-emerald-600 dark:stroke-emerald-500" strokeWidth="1.5" />
      <text x="538" y="136" className="fill-emerald-800 dark:fill-emerald-300 text-[11px] font-semibold">
        {isZh ? '狀態稽核帳本、對帳 CSV 與契約血緣' : 'State/Audit Ledger, Recon CSV & Lineage'}
      </text>
      <text x="538" y="158" className="fill-slate-700 dark:fill-slate-300 text-[10.5px]">
        {isZh ? '• L1 實例 · L2 拒絕 · L3 Step · 鎖 · 四眼異常工單' : '• L1/L2/L3 ledger · Locks · Four-Eyes ops cases'}
      </text>
      <text x="538" y="178" className="fill-slate-700 dark:fill-slate-300 text-[10.5px]">
        {isZh ? '• 跨檔契約檢查 · 檔案血緣追蹤 · 雙向設計器同步' : '• Cross-file diagnostics · Lineage · Designer sync'}
      </text>

      {/* Bottom Bar: Live HTTP Ports & Export Studio */}
      <rect x="14" y="212" width="398" height="46" rx="8" className="fill-slate-50 dark:fill-slate-800/70 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
      <text x="213" y="232" textAnchor="middle" className="fill-slate-800 dark:fill-slate-100 text-[11px] font-semibold">
        {isZh ? '本機真實 HTTP Port 監聽（選配）' : 'Local Live HTTP Ports (Optional)'}
      </text>
      <text x="213" y="248" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono">
        :8080 Entry Gateway · :8091 Mock Server · curl / Postman
      </text>

      <rect x="426" y="212" width="398" height="46" rx="8" className="fill-blue-50/70 dark:fill-blue-950/40 stroke-blue-300 dark:stroke-blue-700" strokeWidth="1.25" />
      <text x="625" y="232" textAnchor="middle" className="fill-blue-800 dark:fill-blue-300 text-[11px] font-semibold">
        {isZh ? '一鍵交付：專案程式碼匯出工作台' : 'One-Click Delivery: Project Export Studio'}
      </text>
      <text x="625" y="248" textAnchor="middle" className="fill-slate-600 dark:fill-slate-300 text-[10px] font-mono">
        Pure Java Spring Boot 3.4 · Base + Feature Split · ZIP / Merge
      </text>
    </svg>
  );
}

export function renderCodegenIrDiagram(isZh: boolean) {
  return (
    <svg
      viewBox="0 0 840 286"
      className="w-full h-auto block text-slate-800 dark:text-slate-100"
      role="img"
      aria-label={
        isZh
          ? '多目標程式碼編譯器 IR 與基底/Feature 分離交付架構圖'
          : 'Multi-target IR compiler and Base vs Feature split delivery diagram'
      }
    >
      <defs>
        <marker id="cg-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" className="fill-blue-600 dark:fill-blue-400" />
        </marker>
        <marker id="cg-emerald" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" className="fill-emerald-600 dark:fill-emerald-400" />
        </marker>
        <marker id="cg-slate" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" className="fill-slate-400 dark:fill-slate-500" />
        </marker>
      </defs>

      {/* Stage 1: Front-End & Middle-End IR */}
      <rect x="14" y="18" width="214" height="176" rx="10" className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
      <text x="121" y="42" textAnchor="middle" className="fill-blue-700 dark:fill-blue-400 text-[10.5px] font-mono font-semibold">
        LANGUAGE-AGNOSTIC IR
      </text>
      <text x="121" y="64" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[12.5px] font-semibold">
        {isZh ? 'FeatureBlueprintIR 編譯核心' : 'FeatureBlueprintIR Core'}
      </text>
      <text x="28" y="90" className="fill-slate-600 dark:fill-slate-300 text-[10.5px]">
        {isZh ? '• OpenAPI DTO / 驗證規則推導' : '• OpenAPI DTO & constraint analysis'}
      </text>
      <text x="28" y="112" className="fill-slate-600 dark:fill-slate-300 text-[10.5px]">
        {isZh ? '• SpEL AST + Groovy 子集精確降階' : '• SpEL AST + Groovy subset lowering'}
      </text>
      <text x="28" y="134" className="fill-slate-600 dark:fill-slate-300 text-[10.5px]">
        {isZh ? '• CFG 轉純結構化控制流 + LIFO' : '• CFG to structured flow + LIFO'}
      </text>
      <text x="28" y="156" className="fill-slate-600 dark:fill-slate-300 text-[10.5px]">
        {isZh ? '• 匯出前就緒度診斷（0 阻斷）' : '• Pre-export readiness diagnostics'}
      </text>
      <text x="28" y="180" className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono">
        Zero State Machine Engine
      </text>

      {/* Arrows IR -> Java & .NET */}
      <path d="M 228 84 C 254 84 254 68 278 68" fill="none" className="stroke-blue-600 dark:stroke-blue-400" strokeWidth="1.75" markerEnd="url(#cg-blue)" />
      <path d="M 228 144 C 254 144 254 162 278 162" fill="none" strokeDasharray="4 3" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.5" markerEnd="url(#cg-slate)" />

      {/* Stage 2 Top: Java Spring Boot Target */}
      <rect x="286" y="18" width="230" height="106" rx="10" className="fill-blue-50/70 dark:fill-blue-950/35 stroke-blue-600 dark:stroke-blue-400" strokeWidth="1.75" />
      <text x="401" y="42" textAnchor="middle" className="fill-blue-700 dark:fill-blue-300 text-[10.5px] font-mono font-semibold">
        TARGET PLUGIN · ACTIVE
      </text>
      <text x="401" y="64" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[12.5px] font-semibold">
        Java Spring Boot 3.4
      </text>
      <text x="302" y="88" className="fill-slate-700 dark:fill-slate-300 text-[10.5px]">
        {isZh ? '• Java 21/17 · Maven 多模組 · JPA' : '• Java 21/17 · Maven Multi-Module · JPA'}
      </text>
      <text x="302" y="108" className="fill-slate-700 dark:fill-slate-300 text-[10.5px]">
        {isZh ? '• 純 @Service 編排 · JUnit 5 · ArchUnit' : '• Pure @Service · JUnit 5 · ArchUnit'}
      </text>

      {/* Stage 2 Bottom: .NET Planned Target */}
      <rect x="286" y="136" width="230" height="58" rx="10" strokeDasharray="5 3" className="fill-slate-50 dark:fill-slate-900/60 stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
      <text x="401" y="158" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono font-semibold">
        FUTURE PLUGIN · PLANNED
      </text>
      <text x="401" y="178" textAnchor="middle" className="fill-slate-700 dark:fill-slate-300 text-[11.5px] font-semibold">
        .NET 9 ASP.NET Core (C# 13 · xUnit)
      </text>

      {/* Arrow Java Target -> Modular Output */}
      <line x1="516" y1="71" x2="546" y2="71" className="stroke-emerald-600 dark:stroke-emerald-400" strokeWidth="1.75" markerEnd="url(#cg-emerald)" />

      {/* Stage 3: Strict Base + Pluggable Feature Separation */}
      <rect x="554" y="18" width="270" height="176" rx="10" className="fill-emerald-50/55 dark:fill-emerald-950/30 stroke-emerald-600 dark:stroke-emerald-500" strokeWidth="1.75" />
      <text x="689" y="42" textAnchor="middle" className="fill-emerald-800 dark:fill-emerald-300 text-[10.5px] font-mono font-semibold">
        BASE + FEATURE ISOLATION
      </text>
      <rect x="568" y="54" width="242" height="54" rx="7" className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700" strokeWidth="1" />
      <text x="578" y="74" className="fill-slate-900 dark:fill-slate-100 text-[11px] font-semibold">
        {isZh ? '企業共用基底（Platform Base）' : 'Shared Platform Base'}
      </text>
      <text x="578" y="94" className="fill-slate-600 dark:fill-slate-300 text-[9.2px] font-mono">
        platform-spi · platform-core · app-runtime
      </text>

      <rect x="568" y="118" width="242" height="62" rx="7" className="fill-white dark:fill-slate-900 stroke-emerald-400 dark:stroke-emerald-700" strokeWidth="1.25" />
      <text x="578" y="138" className="fill-emerald-800 dark:fill-emerald-300 text-[11px] font-semibold">
        {isZh ? '獨立可插拔 Feature 模組（1..N）' : 'Pluggable Feature Modules (1..N)'}
      </text>
      <text x="578" y="156" className="fill-slate-600 dark:fill-slate-300 text-[9.2px] font-mono">
        features/feature-omni-cash-transaction/
      </text>
      <text x="578" y="172" className="fill-slate-500 dark:fill-slate-400 text-[9.2px] font-mono">
        + AutoConfiguration.imports + FlowHooks
      </text>

      {/* Bottom Governance Strip */}
      <rect x="14" y="212" width="810" height="54" rx="8" className="fill-slate-50 dark:fill-slate-800/70 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
      <text x="419" y="234" textAnchor="middle" className="fill-slate-800 dark:fill-slate-100 text-[11.5px] font-semibold">
        {isZh
          ? '安全二次匯出與交付防護：.codegen-manifest.json (SHA-256) · @codegen POM 增量修補 · Generation Gap 保留人工 Hook'
          : 'Safe Round-Trip Delivery: .codegen-manifest.json (SHA-256) · @codegen POM Patch · Generation Gap Hooks'}
      </text>
      <text x="419" y="254" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[10.5px] font-mono">
        ZIP Download · File System Access Direct Merge · Sandboxed Local mvn test · ArchUnit Boundary Guard
      </text>
    </svg>
  );
}

