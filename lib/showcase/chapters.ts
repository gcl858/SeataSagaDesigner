export interface ShowcaseMetric {
  value: string;
  label: string;
}

export interface ShowcaseChapter {
  id: string;
  index: number;
  numberLabel: string;
  title: string;
  shortTitle: string;
  subtitle: string;
  summary: string;
  highlights: string[];
  metrics: ShowcaseMetric[];
  durationMs: number;
  startMs: number;
  endMs: number;
  interactiveHint: string;
  docSectionLabel: string;
}

interface RawShowcaseChapter {
  id: string;
  title: string;
  shortTitle: string;
  subtitle: string;
  summary: string;
  highlights: string[];
  metrics: ShowcaseMetric[];
  durationMs: number;
  interactiveHint: string;
  docSectionLabel: string;
}

const RAW_CHAPTERS: RawShowcaseChapter[] = [
  {
    id: 'overview',
    title: '專案全景與四區域工程工作區',
    shortTitle: '專案全景架構',
    subtitle: '從宣告式藍圖到獨立微服務交付的一體化工程平台',
    summary:
      'Apache Seata Saga State Machine Designer 整合視覺畫布、雙欄程式碼同步、完整專案模擬與多目標純程式碼編譯器，協助團隊在瀏覽器端完成分散式交易的建模、驗證與落地。',
    highlights: [
      '四區域工程工作區：節點庫、互動畫布、程式碼雙欄與屬性模擬面板',
      '貫穿設計期至交付期：視覺建模 → 雙向同步 → 專案模擬 → 純碼匯出',
      '純前端離線優先架構，原生支援 Web、GitHub Pages 與 VS Code 擴充',
    ],
    metrics: [
      { value: '12', label: '章完整工程文件' },
      { value: '4', label: '核心工作階段閉環' },
      { value: '3', label: '種離線運行載體' },
    ],
    durationMs: 14000,
    interactiveHint: '將游標移至畫布四大核心支柱上，檢視各模組資料流向',
    docSectionLabel: '對應文件 · 第 01 章',
  },
  {
    id: 'canvas-states',
    title: '視覺化畫布、8 類狀態節點與關聯聚焦',
    shortTitle: '8 類節點與聚焦',
    subtitle: '完整實作 Apache Seata 官方狀態語言與大型拓樸血緣追蹤',
    summary:
      '支援 8 種標準 Seata Saga 狀態節點與 4 種語意連線，面對數十個節點的實務金融流程，透過 Spotlight 關聯聚焦即時淡化無關路徑，脈衝突顯上下游完整依賴。',
    highlights: [
      '完整覆蓋 ServiceTask、SubStateMachine、Choice、ScriptTask 等 8 類節點',
      '區分 Next 主線、Choice 分支、Catch 例外捕獲與 Compensate 補償連線',
      'Spotlight 支援 1 層鄰居與完整血緣路徑追蹤，並支援釘選焦點',
    ],
    metrics: [
      { value: '8', label: '類官方狀態節點' },
      { value: '4', label: '種語意轉移連線' },
      { value: '2', label: '段 Spotlight 追蹤範圍' },
    ],
    durationMs: 16000,
    interactiveHint: '直接點擊畫布中任意狀態節點，即時切換 Spotlight 血緣聚焦對象',
    docSectionLabel: '對應文件 · 第 02 章',
  },
  {
    id: 'split-sync',
    title: '雙欄游標同步、拆分座標與 YAML 註解保留',
    shortTitle: '雙欄同步與 YAML',
    subtitle: '程式碼與視覺畫布雙向即時聯動，座標與規格乾淨解耦',
    summary:
      '在雙欄模式中，移動 YAML／JSON 程式碼游標即自動定位並聚焦畫布節點，點選畫布亦反向閃爍對應行號；搭配側車座標檔與 YAML v2 AST 引擎，完整無損保留團隊 `#` 註解。',
    highlights: [
      '雙向游標閉環：程式碼行號 ↔ 畫布節點即時定位與雷達脈衝回饋',
      '預設拆分雙檔（*.saga.yaml 與 *.layout.json），讓 Git Diff 保持純淨',
      'YAML v2 AST 註解無損保留，並支援白底高對比 SVG 與 PNG 2x・3x 匯出',
    ],
    metrics: [
      { value: '100%', label: 'YAML # 註解無損保留' },
      { value: '2', label: '檔分離規格與座標' },
      { value: '3x', label: '高解析度圖表匯出' },
    ],
    durationMs: 15000,
    interactiveHint: '點擊左側程式碼任一區塊，立即觸發跨欄雷達定位光弧',
    docSectionLabel: '對應文件 · 第 03–04 章',
  },
  {
    id: 'submachine-layout',
    title: '多層 SubStateMachine 鑽取與五層語意排版',
    shortTitle: '子流程與智慧排版',
    subtitle: '巢狀父子專案協作、五層語意泳道與 360° 無遮擋繞道',
    summary:
      '雙擊 SubStateMachine 節點即可逐層鑽取至子狀態機（附麵包屑與循環防護）；搭配五層語意自動排版、360° 可拖曳 Catch 錨點與 MiniMax AI 偏好預設集，一鍵理清複雜大型拓樸。',
    highlights: [
      '多層巢狀鑽取（訂單履約 → 支付結算 → 反詐欺驗證）與獨立復原歷史',
      '五層語意泳道：主流程、異常捕獲、補償任務、子流程與終止層自動分層',
      '360° Catch 錨點搭配無遮擋正交繞道，整合 MiniMax AI 個人化偏好排版',
    ],
    metrics: [
      { value: '3', label: '層巢狀鑽取範例' },
      { value: '5', label: '層語意泳道排版' },
      { value: '360°', label: 'Catch 錨點精準繞道' },
    ],
    durationMs: 15000,
    interactiveHint: '點擊舞台下方按鈕，可隨時重新觸發打散與五層語意彈簧重排',
    docSectionLabel: '對應文件 · 第 05–06 章',
  },
  {
    id: 'lifo-simulation',
    title: '即時拓樸驗證與 LIFO 分散式補償模擬',
    shortTitle: '驗證與 LIFO 補償',
    subtitle: '上線前完整演練異常捕獲與嚴格後進先出反向回沖',
    summary:
      '內建 Seata STATE_LANG 即時結構驗證與互動式執行引擎。正向執行每一步皆自動壓入補償堆疊，當下游發生異常觸發 Catch 時，嚴格依 LIFO 順序逆向回沖並追蹤每一幀上下文變化。',
    highlights: [
      '即時診斷孤立節點、無效路由、缺失補償目標與 SpEL 語法異常',
      '嚴格 LIFO 補償堆疊：鎖定額度 → 扣減庫存 → 入帳失敗後逆序回沖',
      '支援單步推進、節點結果覆寫（成功／異常／逾時）與子狀態機遞迴模擬',
    ],
    metrics: [
      { value: 'LIFO', label: '嚴格逆序補償演算法' },
      { value: '4', label: '類節點模擬結果覆寫' },
      { value: '0ms', label: '瀏覽器本地即時推演' },
    ],
    durationMs: 16000,
    interactiveHint: '點擊下方模式按鈕，即時切換「故障觸發 LIFO 補償」與「正向成功提交」',
    docSectionLabel: '對應文件 · 第 07 章',
  },
  {
    id: 'project-simulator',
    title: '專案模擬工作台與 21 組 E2E 斷言矩陣',
    shortTitle: '專案模擬工作台',
    subtitle: '載入完整 Feature 資料夾，全真演練 API、Chaos 與四眼覆核',
    summary:
      '以臨櫃現金專案為標竿，一次載入 OpenAPI、Mock 規則、Saga 流程、真實 Java 驗證器與 E2E 劇本，內建本機 HTTP 實機監聽、Chaos 故障注入、21 組自動化斷言矩陣與四眼異常工單稽核。',
    highlights: [
      '五大分頁閉環：API 模擬、Mock & Chaos 注入、21 劇本矩陣、稽核帳本、契約血緣',
      '支援本機實機監聽（:8080 入口閘道 / :8091 外部 Mock Server）與真實 HTTP 呼叫',
      '完整 L1 實例、L2 拒絕稽核、L3 Step Journal、四眼覆核與對帳 CSV 匯出',
    ],
    metrics: [
      { value: '21/21', label: 'E2E 劇本全數驗證' },
      { value: '86', label: '項深度自動化斷言' },
      { value: '5', label: '大整合模擬工作分頁' },
    ],
    durationMs: 16000,
    interactiveHint: '點擊舞台控制鈕即時開關 Chaos 故障注入，觀察 Mock 波形與重試流程',
    docSectionLabel: '對應文件 · 第 11 章',
  },
  {
    id: 'codegen-ir',
    title: '多目標 IR 編譯器與純 Java Spring Boot 匯出',
    shortTitle: '多目標純碼編譯',
    subtitle: '基底與 Feature 嚴格物理分離，零狀態機引擎依賴交付',
    summary:
      '將驗證通過的 Feature 資料夾透過語言無關 FeatureBlueprintIR 與 CFG 結構化降階，一鍵轉譯為純淨、強型別的 Spring Boot 3.4 多模組專案，並預留 .NET 9 發射器介面與安全增量合併保護。',
    highlights: [
      '三段式編譯管線：Front-End 解析 → 語言無關 IR 與 CFG 降階 → 可插拔目標發射器',
      '嚴格隔離 platform-spi／platform-core 企業基底與 features/feature-* 業務模組',
      '內建 JUnit 5 + ArchUnit 架構測試與 .codegen-manifest.json 增量 Diff 防覆蓋',
    ],
    metrics: [
      { value: '0', label: '狀態機外部引擎依賴' },
      { value: '3.4', label: 'Spring Boot 純碼交付' },
      { value: '21/21', label: '生成專案測試行為等價' },
    ],
    durationMs: 16000,
    interactiveHint: '游標懸停各編譯模組，檢視基底與 Feature 隔離邊界及 .NET 擴充介面',
    docSectionLabel: '對應文件 · 第 12 章',
  },
  {
    id: 'deployment',
    title: '三端離線交付與即刻開始建置',
    shortTitle: '三端運行與啟程',
    subtitle: 'Web 工作台、GitHub Pages 靜態版與 VS Code 離線擴充一體同源',
    summary:
      '同一套核心引擎無縫運行於完整 Next.js 應用、零後端 GitHub Pages 靜態站台，以及完全離線自包含的 VS Code .vsix 本地伺服器擴充，隨時隨地守護團隊的分散式交易設計品質。',
    highlights: [
      'Web 完整工作台：支援即時模擬、AI 智慧排版與本機資料夾直寫驗證',
      'GitHub Pages 靜態匯出：零伺服器維護成本，團隊透過網址即開即用',
      'VS Code 離線 .vsix 擴充：內嵌本地伺服器掛載與 Custom Editor 雙向同步',
    ],
    metrics: [
      { value: '3', label: '種發行與部署形態' },
      { value: '100%', label: '離線核心打包相容' },
      { value: '1', label: '套同源 TypeScript 核心' },
    ],
    durationMs: 12000,
    interactiveHint: '點擊右側按鈕或上方主行動鈕，立即進入視覺化設計器實際體驗',
    docSectionLabel: '對應文件 · 第 08–09 章',
  },
];

let cursor = 0;
export const SHOWCASE_CHAPTERS: ShowcaseChapter[] = RAW_CHAPTERS.map((ch, idx) => {
  const startMs = cursor;
  const endMs = cursor + ch.durationMs;
  cursor = endMs;
  return {
    ...ch,
    index: idx,
    numberLabel: String(idx + 1).padStart(2, '0'),
    startMs,
    endMs,
  };
});

export const TOTAL_DURATION_MS = cursor;

export function getChapterAtTime(timeMs: number): {
  chapter: ShowcaseChapter;
  chapterIndex: number;
  chapterElapsedMs: number;
  chapterProgress: number;
} {
  const clamped = Math.max(0, Math.min(timeMs, TOTAL_DURATION_MS));
  for (let i = 0; i < SHOWCASE_CHAPTERS.length; i++) {
    const ch = SHOWCASE_CHAPTERS[i];
    if (clamped < ch.endMs || i === SHOWCASE_CHAPTERS.length - 1) {
      const elapsed = Math.max(0, clamped - ch.startMs);
      return {
        chapter: ch,
        chapterIndex: i,
        chapterElapsedMs: elapsed,
        chapterProgress: Math.min(1, elapsed / ch.durationMs),
      };
    }
  }
  const last = SHOWCASE_CHAPTERS[SHOWCASE_CHAPTERS.length - 1];
  return {
    chapter: last,
    chapterIndex: SHOWCASE_CHAPTERS.length - 1,
    chapterElapsedMs: last.durationMs,
    chapterProgress: 1,
  };
}

export function formatTimecode(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
