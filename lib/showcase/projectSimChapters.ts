import { ShowcaseChapter } from './chapters';

interface RawProjectSimChapter {
  id: string;
  title: string;
  shortTitle: string;
  subtitle: string;
  summary: string;
  highlights: string[];
  metrics: Array<{ value: string; label: string }>;
  durationMs: number;
  interactiveHint: string;
  docSectionLabel: string;
}

const RAW_PROJECT_SIM_CHAPTERS: RawProjectSimChapter[] = [
  {
    id: 'ps-discovery',
    title: 'Feature 專案自動探索與五大分頁架構',
    shortTitle: '專案載入與架構',
    subtitle: '一鍵載入完整 Feature 資料夾，於瀏覽器建構免後端全鏈路工作台',
    summary:
      '專案模擬將單一狀態機升級為完整微服務 Feature 驗證平台。自動探索 feature.yaml、內外部 OpenAPI、Mock 規則、父子 Saga、Java 驗證器、對帳與 E2E 劇本，無須外部資料庫或 Seata Server 即可在瀏覽器啟動全鏈路模擬。',
    highlights: [
      '內建標竿專案 omni-cash-transaction（1 父 2 子狀態機、23+ 完整專案檔）',
      '支援「選擇本機資料夾」與「匯入 .zip」載入任意自訂 Feature 專案',
      '自動裝配五大工作分頁：API 模擬、Mock Server、劇本 E2E、狀態稽核、契約診斷',
    ],
    metrics: [
      { value: '23+', label: '自動探索專案檔案' },
      { value: '5', label: '大整合模擬工作分頁' },
      { value: '0', label: '外部 DB / TC 依賴' },
    ],
    durationMs: 15000,
    interactiveHint: '將游標移至左側檔案群組或右側五大分頁，即時檢視專案資料流向',
    docSectionLabel: '第 11 章 · 整體架構',
  },
  {
    id: 'ps-entry-gateway',
    title: '分頁 1：Entry API 閘道與 Crash 故障注入',
    shortTitle: 'API 閘道與故障注入',
    subtitle: 'OpenAPI 動態表單、保留鍵防偽淨化與中段崩潰演練',
    summary:
      '依據 specs/internal/*.yaml 自動生成表單／JSON 入口並支援 A1–B2 載荷秒填與業務鍵自動遞增；請求經 OpenAPI Schema 檢核、保留鍵防偽清除與 BusinessKey 鎖定後進入畫布執行，並可隨時注入 Crash 故障演練中段斷線。',
    highlights: [
      '動態產生 Entry API 表單、必填與正則約束提示，並可一鍵複製等效 cURL',
      '四道入口防護：Schema 檢核（Strict/Lenient）、防偽淨化、業務鍵與 In-Flight 鎖',
      '支援對任意父子狀態機節點注入 Crash / 例外，即時於畫布以翠綠／玫瑰紅高亮回放',
    ],
    metrics: [
      { value: '4', label: '種 BusinessKey 策略' },
      { value: '#1–#17', label: '跨父子畫布路徑回放' },
      { value: '2', label: '模式 Strict / Lenient' },
    ],
    durationMs: 16000,
    interactiveHint: '點擊舞台下方按鈕，即時切換「A1 正向繳款」與「Crash 中段故障注入」',
    docSectionLabel: '第 11 章 · 分頁 1',
  },
  {
    id: 'ps-debug-dock',
    title: '四維除錯時間軸與父子狀態機追蹤',
    shortTitle: '四維除錯時間軸',
    subtitle: '跨父子狀態機逐格回放，透視 Context、SpEL 與外部 HTTP 往返',
    summary:
      '執行完成後，上方可於父狀態機與各子狀態機間自由切換、調整 0.5x–2x 播放速度與降噪跟隨；底部四維除錯時間軸同步記錄每一步的 Context 差異、SpEL 決策求值、LIFO 補償堆疊與對外 HTTP 請求明細。',
    highlights: [
      '步驟色塊時間軸：點擊任一步驟即時定位對應畫布節點與 YAML 原始碼行號',
      'Context 差異（Diff）清楚呈現每步前後變數增刪改，快速揪出參數映射錯誤',
      '同步檢視 SpEL 條件求值結果、LIFO 補償壓棧／彈出與外部主機完整 Payload',
    ],
    metrics: [
      { value: '4', label: '大維度除錯檢視頁' },
      { value: '0.5–2x', label: '畫布回放速度控制' },
      { value: '1+2', label: '父子狀態機跨圖追蹤' },
    ],
    durationMs: 15000,
    interactiveHint: '直接點擊畫布底部任一步驟編號（#1–#8），即時切換除錯快照內容',
    docSectionLabel: '第 11 章 · 除錯時間軸',
  },
  {
    id: 'ps-mock-chaos',
    title: '分頁 2：外部 Mock Server、SpringEL AST 與 Chaos',
    shortTitle: 'Mock 與 Chaos 注入',
    subtitle: '虛擬化 6 支外部主機端點，即時演練 SpringEL 求值樹與故障注入',
    summary:
      '完整虛擬化 specs/external/*.yaml 定義的所有下游主機端點（核心入帳／沖銷、信用卡繳款／取消／查詢），支援線上編修 _mocks/*.rules.yaml、Dry-Run 檢視 SpringEL AST 求值樹，並可單點開啟延遲、HTTP 500 或 Timeout Chaos 注入。',
    highlights: [
      '自動掛載 6 支外部主機 API 與條件回應規則，免連真實後端主機即可完整測試',
      '內建 SpringEL Lexer / AST 解析器，Dry-Run 逐節點高亮命中條件與回傳樣板',
      'Chaos 面板支援延遲毫秒、強制 500 與逾時模擬，搭配流量日誌檢視完整標頭與 Body',
    ],
    metrics: [
      { value: '6', label: '支虛擬化外部主機 API' },
      { value: 'AST', label: 'SpringEL Dry-Run 求值樹' },
      { value: '3', label: '類 Chaos 故障注入模式' },
    ],
    durationMs: 16000,
    interactiveHint: '點擊下方切換按鈕，即時觀察「穩定回應 / 延遲 +800ms / 500 逾時」波形變化',
    docSectionLabel: '第 11 章 · 分頁 2',
  },
  {
    id: 'ps-scenarios-e2e',
    title: '分頁 3：21 組劇本 E2E 斷言矩陣與覆蓋率分析',
    shortTitle: '21 劇本與覆蓋率',
    subtitle: '數百毫秒批次驗證全部業務劇本，精準統計節點與分支覆蓋率',
    summary:
      '自動載入 tests/scenarios.yaml 的 21 組完整業務情境（涵蓋 A 類繳款補償、U 類逾時反查、B 類取消鎖與 C/D/E 驗證與冪等），一鍵全數執行並即時統計節點覆蓋率（51/55 · 93%），支援單筆畫布回放與 Markdown／JSON 報告匯出。',
    highlights: [
      '四大情境群組：A1–A5 繳款補償、U1–U3 逾時反查、B1–B6 取消檢核、C–E 驗證冪等',
      '每筆劇本自動驗證 HTTP 狀態碼、回應欄位、L1/L2/L3 帳本狀態與異常開案斷言',
      '即時計算狀態節點（93%）與分支覆蓋率，一鍵匯出標準化測試報告供 CI／審查留存',
    ],
    metrics: [
      { value: '21/21', label: 'E2E 劇本全數通過' },
      { value: '93%', label: '狀態節點覆蓋率 (51/55)' },
      { value: '86', label: '項瀏覽器深度斷言' },
    ],
    durationMs: 16000,
    interactiveHint: '點擊舞台群組按鈕（全部 / A / U / B / C–E），即時篩選對應劇本矩陣',
    docSectionLabel: '第 11 章 · 分頁 3',
  },
  {
    id: 'ps-audit-four-eyes',
    title: '分頁 4：L1–L3 稽核帳本、四眼覆核與對帳 CSV',
    shortTitle: '帳本與四眼覆核',
    subtitle: '金融級三層交易帳本、強制經辦／覆核分離與跨主機對帳匯出',
    summary:
      '透明呈現 L1 流程實例、L2 前置拒絕稽核、L3 Step Journal、業務鎖與維運告警；遇回沖失敗或逾時未決時自動開立異常工單，強制執行四眼覆核（阻斷同人自審），並依對帳組態比對核心與信用卡主機輸出 CSV。',
    highlights: [
      '完整三層帳本：L1 實例終態、L2 拒絕稽核、L3 逐步外部呼叫歷程與業務鎖狀態',
      '四眼覆核（Maker-Checker）：經辦提交決議後強制阻擋自審，須由覆核員放行結案',
      '依據 reconciliation/profiles/*.yaml 自動產出跨主機差異對帳視圖並下載 CSV',
    ],
    metrics: [
      { value: 'L1–L3', label: '金融級三層稽核帳本' },
      { value: '2 人', label: '強制四眼覆核防自審' },
      { value: 'CSV', label: '標準對帳報表一鍵匯出' },
    ],
    durationMs: 16000,
    interactiveHint: '點擊舞台按鈕重播「經辦自審遭紅盾攔截 → 切換覆核員核准結案」演練',
    docSectionLabel: '第 11 章 · 分頁 4',
  },
  {
    id: 'ps-diagnostics-live',
    title: '分頁 5：契約診斷、23 檔血緣與本機實機監聽',
    shortTitle: '契約血緣與實機 Port',
    subtitle: '跨檔案靜態一致性檢查、Bean Stub 注入與真實本機 HTTP Port 聯調',
    summary:
      '跨檔案檢核 OpenAPI、Mock、Saga 與 Java Bean 一致性（確認 0 ERR / 0 WARN），完整盤點 23 支專案檔案的執行期血緣與用途；更可一鍵啟動本機 :8080 / :8091 實機 HTTP 監聽供 curl／Postman 實測，並支援「畫布編輯」熱套用回寫。',
    highlights: [
      '跨檔案契約診斷與三種視圖，清楚標示每支檔案為執行期啟用、靜態分析或輔助資產',
      '內建自訂 Service Bean JSON Stub 注入器，免寫 .mock.js 也能即時驗證新服務介面',
      '本機 Port（:8080 入口 / :8091 Mock）實機監聽 + 「熱套用畫布」雙向同步修改',
    ],
    metrics: [
      { value: '0 ERR', label: '跨檔案契約診斷結果' },
      { value: ':8080', label: '本機 Entry 實機監聽' },
      { value: ':8091', label: '本機 Mock 實機監聽' },
    ],
    durationMs: 15000,
    interactiveHint: '點擊舞台按鈕切換「本機 HTTP 實機監聽」與「純瀏覽器離線模式」',
    docSectionLabel: '第 11 章 · 分頁 5',
  },
  {
    id: 'ps-codegen-export',
    title: '延伸交付：純 Java Spring Boot 3.4 專案匯出工作台',
    shortTitle: '純 Java 專案匯出',
    subtitle: '基底與 Feature 嚴格物理分離、節點碼追蹤、安全增量合併與靜態稽核',
    summary:
      '驗證完成後一鍵開啟專案程式碼匯出工作台，透過語言無關 FeatureBlueprintIR 降階為零 Seata 引擎依賴的 Spring Boot 3.4 多模組專案，支援 4 種封裝模式、Saga 節點原始碼追蹤、.codegen-manifest.json 安全增量合併與 6 項免 JDK 靜態稽核。',
    highlights: [
      '四種封裝：完整專案、僅 Feature 模組、僅共用基底骨架、多 Feature 合併工作區',
      'Saga 節點 → Java 行號追蹤（Node Traceability）與 Java Record／POJO 風格切換',
      'SHA-256 清單增量合併 Diff、Patch ZIP 補丁下載、6 項離線靜態稽核與 ./mvnw test 驗證',
    ],
    metrics: [
      { value: '4', label: '種模組封裝與分離模式' },
      { value: '6/6', label: '項免 JDK 離線靜態稽核' },
      { value: '21/21', label: 'JUnit 5 + ArchUnit 等價' },
    ],
    durationMs: 16000,
    interactiveHint: '點擊舞台按鈕切換「完整專案（基底＋Feature）」與「僅 Feature 增量合併 Diff」',
    docSectionLabel: '第 12 章 · 純碼匯出',
  },
];

let psCursor = 0;
export const PROJECT_SIM_CHAPTERS: ShowcaseChapter[] = RAW_PROJECT_SIM_CHAPTERS.map(
  (ch, idx) => {
    const startMs = psCursor;
    const endMs = psCursor + ch.durationMs;
    psCursor = endMs;
    return {
      ...ch,
      index: idx,
      numberLabel: String(idx + 1).padStart(2, '0'),
      startMs,
      endMs,
    };
  }
);

export const PROJECT_SIM_TOTAL_DURATION_MS = psCursor;

export function getChapterInTrack(
  chapters: ShowcaseChapter[],
  totalDurationMs: number,
  timeMs: number
): {
  chapter: ShowcaseChapter;
  chapterIndex: number;
  chapterElapsedMs: number;
  chapterProgress: number;
} {
  const clamped = Math.max(0, Math.min(timeMs, totalDurationMs));
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    if (clamped < ch.endMs || i === chapters.length - 1) {
      const elapsed = Math.max(0, clamped - ch.startMs);
      return {
        chapter: ch,
        chapterIndex: i,
        chapterElapsedMs: elapsed,
        chapterProgress: Math.min(1, elapsed / ch.durationMs),
      };
    }
  }
  const last = chapters[chapters.length - 1];
  return {
    chapter: last,
    chapterIndex: chapters.length - 1,
    chapterElapsedMs: last.durationMs,
    chapterProgress: 1,
  };
}
