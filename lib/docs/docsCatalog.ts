import { Locale } from '../saga/i18n';
import { buildZipArchive, ZipEntryInput } from '../saga/zipBuilder';
import {
  PROJECT_SIM_CHAPTERS_EN,
  PROJECT_SIM_CHAPTERS_ZH,
} from './projectSimChapters';

export type ArchitectureDiagramId =
  | 'saga-lifecycle'
  | 'yaml-ast-pipeline'
  | 'submachine-stack'
  | 'vscode-bridge'
  | 'layout-routing-pipeline'
  | 'relation-spotlight-flow'
  | 'project-simulator-architecture'
  | 'codegen-ir-pipeline';

export interface DocFigure {
  src: string;
  alt: string;
  caption: string;
  annotations?: Array<{ label: string; detail: string }>;
}

export interface DocTable {
  headers: string[];
  rows: string[][];
}

export interface DocCodeBlock {
  language: string;
  title?: string;
  code: string;
}

export interface DocCallout {
  kind: 'info' | 'tip' | 'warning';
  title: string;
  body: string;
}

export interface DocTryAction {
  label: string;
  description: string;
  templateId?: string;
  view?: 'canvas' | 'split' | 'json' | 'simulate' | 'project-simulate';
}

export interface DocSection {
  id: string;
  heading: string;
  paragraphs: string[];
  steps?: string[];
  figures?: DocFigure[];
  diagram?: {
    id: ArchitectureDiagramId;
    title: string;
    caption: string;
  };
  table?: DocTable;
  codeBlock?: DocCodeBlock;
  callout?: DocCallout;
  tryInDesigner?: DocTryAction;
}

export interface DocChapter {
  index: string;
  slug: string;
  category: string;
  title: string;
  summary: string;
  readTime: string;
  keywords: string[];
  sections: DocSection[];
}

export interface DocSearchResult {
  chapterSlug: string;
  chapterIndex: string;
  chapterTitle: string;
  chapterCategory: string;
  sectionId?: string;
  sectionHeading?: string;
  matchField: 'chapter' | 'section' | 'content' | 'table' | 'keyword';
  snippet: string;
  score: number;
}

const LEGACY_SLUG_MAP: Record<string, string> = {
  '06-validation-and-simulation': '07-validation-and-simulation',
  '07-vscode-extension': '08-vscode-extension',
  '08-schema-and-faq': '09-schema-and-deployment',
  '09-auto-layout-and-ai': '06-auto-layout-and-ai',
};

const CHAPTERS_ZH: DocChapter[] = [
  {
    index: '01',
    slug: '01-getting-started',
    category: '快速入門',
    title: '總覽、工作區架構與快捷鍵地圖',
    summary:
      '快速掌握 Apache Seata Saga State Machine Designer 的四區域工程工作區、內建實務範本、3 步驟建模流程，以及涵蓋關聯聚焦與巢狀鑽取的完整快捷鍵地圖。',
    readTime: '4 分鐘閱讀',
    keywords: [
      '快速入門',
      '介面導覽',
      '快捷鍵',
      'Seata Saga',
      '範本',
      '深色模式',
      '工作列',
    ],
    sections: [
      {
        id: 'workspace-anatomy',
        heading: '四區域桌面工程工作區導覽',
        paragraphs: [
          'Seata Saga State Machine Designer 採用精密桌面工程版面，將視覺化流程設計、屬性檢查、JSON/YAML 雙向同步、關聯聚焦追蹤、高解析圖表匯出、五層自動／AI 排版、LIFO 補償模擬、完整 Feature 專案模擬（Project Simulator），以及純 Java Spring Boot 多模組程式碼匯出工作台整合於單一工作區。',
          '首次開啟應用程式時，系統會自動載入 Apache Seata 官方經典範例 reduceInventoryAndBalance（庫存與餘額扣減），讓您直接檢視正向任務、Choice 條件閘道、Catch 例外捕獲與補償綁定拓樸。語系（繁體中文／English）與深淺色主題皆會自動記憶並與說明文件頁即時同步。',
        ],
        figures: [
          {
            src: '/docs/images/01-overview-canvas.png',
            alt: 'Seata Saga State Machine Designer 完整工作區總覽截圖',
            caption:
              '圖 1-1：主工作區介面總覽，包含頂部檢視切換列、工作列、左側狀態節點庫、中央互動畫布（含關聯聚焦控制條）與右側屬性檢查器。',
            annotations: [
              {
                label: '頂部導覽列',
                detail:
                  '切換「畫布設計」、「雙欄同步」、「JSON / YAML」、「執行模擬」、「專案模擬（含純 Java Spring Boot 匯出）」、「說明文件」與「維運工作台」，右側提供主要「匯出拆分包 (JSON/YAML)」快捷按鈕（切換為相容單檔模式時自動改為單檔匯出）。',
              },
              {
                label: '工作列',
                detail:
                  '切換內建範本、檢視狀態機名稱／版本／節點與連線數，執行復原／重做、自動排版與 3 種風格選單、MiniMax AI 排版、多檔／側車座標檔／.zip 拖曳匯入、統一「匯出 ▾」選單（拆分包、單檔、SVG、PNG 2x/3x 與剪貼簿複製）、即時結構驗證，以及語系與深淺色切換。',
              },
              {
                label: '左側節點庫與邊緣鉗鈕',
                detail:
                  '提供 4 種畫布操作模式與 8 種官方 Seata 狀態節點，支援點擊加入或拖曳至畫布任意座標，並可透過邊緣鉗鈕一鍵收合。',
              },
              {
                label: '中央畫布與右側屬性檢查器',
                detail:
                  '畫布底部整合關聯聚焦追蹤控制條（1層直連／全路徑血緣／流動動畫）與縮放控制；未選取元素時右側顯示狀態機全域設定，點選節點或連線時即時切換對應表單。',
              },
            ],
          },
        ],
        tryInDesigner: {
          label: '在設計器中開啟官方範例',
          description: '載入庫存與餘額扣減（reduceInventoryAndBalance）並直接體驗畫布互動',
          templateId: 'reduceInventoryAndBalance',
          view: 'canvas',
        },
      },
      {
        id: 'three-step-quickstart',
        heading: '三步驟完成第一個 Saga 狀態機',
        paragraphs: [
          '無論是從零設計分散式交易，或是匯入既有的微服務 YAML／JSON 設定檔，都可依照以下三個步驟快速完成編排、驗證與交付：',
        ],
        steps: [
          '選擇起始範本或匯入專案：在工作列「範本」選單挑選「庫存與餘額扣減」、「訂單履約與子狀態機（多層範例）」或「空白起始範本」，亦可直接將現有 .yaml/.json、.layout.* 或 .zip 檔案拖入視窗。',
          '視覺化編排與聚焦檢視：從左側節點庫拖曳 ServiceTask、Choice、ScriptTask 或 SubStateMachine 至畫布，連接 Next / Choice / Catch / CompensateState 邊線，利用「關聯聚焦」檢視上下游相依並套用「自動排版」或「AI 排版」。',
          '驗證、補償模擬與多格式交付：點擊「驗證」確認 0 錯誤，切換至「執行模擬」演練異常與 LIFO 回滾，最後透過「匯出 ▾」輸出保留 # 註解的拆分雙檔包（.zip）或高解析度 PNG 2x/3x、SVG 簡報架構圖。',
        ],
      },
      {
        id: 'shortcuts-and-preferences',
        heading: '全工作區鍵盤快捷鍵地圖',
        paragraphs: [
          '在非文字輸入焦點狀態下，設計器支援完整桌面級快捷鍵，讓大型流程圖的編輯與血緣追蹤無須頻繁切換滑鼠位置：',
        ],
        table: {
          headers: ['快捷鍵 / 控制項', '功能說明', '適用範圍'],
          rows: [
            ['Ctrl + Z / Cmd + Z', '復原上一步變更（每層 SubStateMachine 皆獨立維護歷史堆疊）', '畫布與雙欄模式'],
            ['Ctrl + Y / Shift + Ctrl + Z', '重做已復原的變更', '畫布與雙欄模式'],
            ['H', '開關「畫布關聯聚焦追蹤（Relation Spotlight）」模式', '畫布與雙欄模式'],
            ['L', '在「1 層直連（Direct）」與「全路徑血緣（Full Lineage）」之間切換聚焦範圍', '關聯聚焦開啟時'],
            ['P', '釘選（Pin）或取消釘選目前選取／懸停的焦點節點或連線，方便自由移動滑鼠檢視', '關聯聚焦開啟時'],
            ['Alt + ←', '從 SubStateMachine 子狀態機快速返回上一層父狀態機並還原選取', '巢狀子狀態機檢視'],
            ['Ctrl + S / Cmd + S', '在 AI 排版偏好輸入區內快速更新目前偏好或開啟「保存偏好」抽屜', 'AI 排版視窗'],
            ['Escape', '取消連線模式、解除關聯釘選／聚焦，或關閉彈窗與選單', '全域'],
            ['滾輪 / 空白拖曳畫布', '15%–200% 平滑縮放與平移視野，右下角提供「適應畫面」完整容納 27+ 節點流程', '畫布區域'],
          ],
        },
      },
    ],
  },
  {
    index: '02',
    slug: '02-canvas-and-states',
    category: '視覺化設計',
    title: '視覺化畫布、8 類狀態節點與關聯聚焦追蹤',
    summary:
      '深入掌握 8 種官方 Apache Seata 狀態節點、4 種轉移與補償連線語意、懸浮快速操作列，以及專為大型複雜拓樸打造的「畫布關聯聚焦追蹤（Spotlight）」與頂部關聯導覽列。',
    readTime: '7 分鐘閱讀',
    keywords: [
      'ServiceTask',
      'ScriptTask',
      'Choice',
      'SubStateMachine',
      'CompensationTrigger',
      '關聯聚焦',
      'Spotlight',
      'CanvasRelationBar',
      '全路徑血緣',
      '釘選',
    ],
    sections: [
      {
        id: 'interactive-canvas',
        heading: '互動畫布、快速延伸工具列與可收合側欄',
        paragraphs: [
          '點選畫布上任意狀態節點後，節點右側即浮現懸浮式快速操作列，無須反覆切換游標模式即可一鍵延伸下一個 ServiceTask、Choice 條件閘道、建立並綁定補償任務（CompensateState）、接續 Succeed 終點，或直接刪除節點。',
          '面對多欄寬幅流程圖或筆電螢幕作業時，可點擊左側節點庫右緣與右側面板左緣的「邊緣鉗鈕」平滑收合側欄，將最大可視寬度釋放給中央畫布。',
        ],
        figures: [
          {
            src: '/docs/images/02-canvas-node-selected.png',
            alt: '畫布節點選取狀態、快速延伸工具列與右側屬性編輯面板截圖',
            caption:
              '圖 2-1：點選 ReduceInventory 節點後，顯示懸浮快速操作列、右側 ServiceTask 完整屬性（SpringBean、參數型別、補償任務與 Status Mapping）以及左右面板邊緣鉗鈕。',
          },
        ],
      },
      {
        id: 'eight-state-types',
        heading: '8 種官方 Seata Saga 狀態節點完整對照',
        paragraphs: [
          '設計器完整遵循 Apache Seata STATE_LANG 規範，針對全部 8 類節點提供專屬視覺造型與對應屬性表單：',
        ],
        table: {
          headers: ['節點類型', '中文名稱', '核心用途與關鍵屬性'],
          rows: [
            ['StartState', '起始事件', '標示整個狀態機的進入點，對應頂層 StartState 屬性；每個狀態機僅允許一個起始節點。'],
            ['ServiceTask', '微服務任務', '呼叫遠端或本地微服務（SpringBean / Dubbo / SofaRPC），支援 CompensateState、Input/Output、Status Mapping、Retry 與 Catch。'],
            ['ScriptTask', '內嵌腳本', '執行 Groovy 等內嵌運算腳本（ScriptType、ScriptContent），常用於風控評分、規則計算或資料轉換。'],
            ['Choice', '條件閘道', '依 SpEL 條件運算式（Choices[]）將流程導向不同分支，並支援 Default 預設路徑。'],
            ['SubStateMachine', '子狀態機', '以 StateMachineName 委派呼叫另一組獨立 Saga 狀態機；支援畫布雙擊直接鑽取編輯與跨層補償。'],
            ['CompensationTrigger', '觸發補償', '接收失敗或例外路徑後，通知 Seata 引擎以 LIFO（後進先出）順序反向補償所有已成功的任務。'],
            ['Succeed', '成功終止', '標記分散式事務順利完成並提交結束狀態。'],
            ['Fail', '失敗終止', '標記流程異常終止，可設定 ErrorCode 與 Message 供上游系統識別。'],
          ],
        },
      },
      {
        id: 'four-edge-types',
        heading: '4 種連線語意與 360° 動態 Catch 錨點',
        paragraphs: [
          '畫布清楚以線型與色彩區分 4 種連線語意：實線灰藍箭頭代表一般順序轉移（Next）或條件分支（Choice / Default）；紫色虛線代表補償綁定（CompensateState）；橘色點線代表例外捕獲（Catch）。',
          '所有 Catch 例外連線皆內建 360° 動態邊界追蹤與手動拖曳釘選能力（詳見第 06 章），能主動避開同側既有的 Transition 與 Compensation 線段，大幅減少人工理線成本。',
        ],
        callout: {
          kind: 'tip',
          title: '一鍵建立補償任務小技巧',
          body: '選取任何 ServiceTask 後，點擊節點右側懸浮工具列的「紫色回轉箭頭」圖示，系統會自動在正下方建立已勾選 IsForCompensation 的補償 ServiceTask 並完成 CompensateState 連線綁定。',
        },
      },
      {
        id: 'canvas-relation-spotlight',
        heading: '畫布關聯聚焦追蹤（Relation Spotlight）與頂部關聯導覽列',
        paragraphs: [
          '當流程擴展至 20–30+ 節點與數十條條件／例外分支時，單靠肉眼難以瞬間辨識某個服務任務的完整上下游影響範圍。設計器內建「畫布關聯聚焦追蹤（Spotlight）」系統，只需將滑鼠懸停或點擊任一節點／連線，即可自動壓暗無關背景元素，並依方向語意高亮所有關聯路徑：青藍色（Cyan）代表上游來源、翠綠色（Emerald）代表下游去向、橘色點線標示 Catch 例外、靛紫色虛線標示 CompensateState 補償。',
          '當聚焦處於啟用狀態時，畫布上方中央會自動浮現精簡的「關聯導覽列（CanvasRelationBar）」：選取節點時會分組顯示「上游（數量）」與「下游（數量）」可點擊跳轉節點（超過 3 個自動收折至 +N 展開選單，並在全路徑模式標示跳數距離 ·2 / ·3）；選取連線時則切換為「來源 → 條件標籤 → 目標」雙端點跳轉模式，點擊任一節點即可直接選取並平滑聚焦至畫布中央。',
          '右下角「關聯聚焦」控制條提供一鍵總開關（快捷鍵 H）、行內範圍切換「1 層直連 / 全路徑血緣」（快捷鍵 L），以及進階設定彈窗可切換「流動脈衝動畫（Flow Animation，自動尊重系統 prefers-reduced-motion）」與查看色彩圖例。需要固定檢視某條長血緣鏈時，按下 P 或點擊導覽列圖釘即可釘選焦點，自由拖動畫布或開啟右側面板而不中斷追蹤。',
        ],
        diagram: {
          id: 'relation-spotlight-flow',
          title: '畫布關聯聚焦追蹤與模擬器優先權協作架構',
          caption:
            '架構圖 2-1：從 Hover／選取／釘選焦點觸發，經 BFS 計算 1 層直連或全路徑上下游血緣，同步驅動畫布色彩高亮、流動動畫與頂部關聯導覽列跳轉，並在執行模擬時自動讓位給模擬軌跡。',
        },
        table: {
          headers: ['聚焦能力 / 控制項', '操作方式與快捷鍵', '視覺與互動行為'],
          rows: [
            ['總開關與設定持久化', '點擊右下角「關聯聚焦」或按 H', '開關狀態、範圍與流動動畫偏好自動存於瀏覽器本機，重開工作區保持一致。'],
            ['1 層直連（Direct）', '預設模式，點擊切換或按 L', '僅高亮直接相連的前驅與後繼節點及連線，快速檢核單步依賴。'],
            ['全路徑血緣（Lineage）', '點擊「全路徑」或按 L', '透過雙向 BFS 展開從起點到此節點與此節點之後的完整上下游鏈路，並標註跳距。'],
            ['釘選鎖定（Pin）', '點擊導覽列圖釘或按 P', '鎖定目前焦點不受滑鼠移開影響；按 Esc 或再次按 P 立即解除。'],
            ['模擬器優先權禮讓', '切換至「執行模擬」並執行軌跡時自動生效', '有活躍模擬結果時自動暫停關聯壓暗，避免與 SU/FA/COMPENSATED 模擬著色衝突，並在設定彈窗顯示提示。'],
          ],
        },
      },
    ],
  },
  {
    index: '03',
    slug: '03-split-view-sync',
    category: '雙欄同步',
    title: '雙欄雙向同步、拆分座標檔與程式碼游標連動',
    summary:
      '同時操作視覺畫布與 JSON／YAML 程式碼編輯器，掌握預設「拆分雙檔（*.layout.*）」架構、點選畫布即時行號閃爍定位，以及移動程式碼游標反向聯動畫布焦點的完整雙向閉環。',
    readTime: '5 分鐘閱讀',
    keywords: [
      '雙欄同步',
      'Split View',
      '行號定位',
      '閃爍高亮',
      '拆分雙檔',
      'layout',
      '游標同步',
      'JSON',
      'YAML',
    ],
    sections: [
      {
        id: 'click-to-flash',
        heading: '點選畫布即時定位與區塊閃爍特效',
        paragraphs: [
          '切換至頂部導覽列的「雙欄同步」後，右側面板會展開具備同步行號列（Line Gutter）的程式碼編輯器，支援在 JSON 與 YAML 格式間隨時切換，並可拖曳中央分隔線自由調整右側編輯區寬度（340px–780px，自動記憶偏好）。',
          '當您在左側畫布點擊任何狀態節點（例如 ReduceBalance）或任一條轉移／補償／例外連線時，底層 Source Locator 會精確計算該元素在原始碼中的起訖行號，在 240 毫秒內平滑捲動至視窗中央並以藍色光暈區塊閃爍提示，頂部列同步顯示精確範圍標籤（例如 ReduceBalance · L59-88）。',
        ],
        figures: [
          {
            src: '/docs/images/03-split-view-flash.png',
            alt: '雙欄同步模式點擊 ReduceBalance 節點並自動捲動至 YAML L59-88 行閃爍高亮截圖',
            caption:
              '圖 3-1：雙欄同步模式下點擊畫布中的 ReduceBalance 節點，右側 YAML 面板自動跳轉至 L59-88 行並觸發藍色區塊閃爍高亮。',
          },
        ],
        tryInDesigner: {
          label: '在雙欄同步檢視中體驗',
          description: '以雙欄模式開啟官方範例，點擊畫布節點或編輯器程式碼測試雙向定位',
          templateId: 'reduceInventoryAndBalance',
          view: 'split',
        },
      },
      {
        id: 'bidirectional-editing',
        heading: '拆分雙檔架構（*.layout.*）與全螢幕雙窗並排',
        paragraphs: [
          '為避免畫布座標（style.bounds）與手動 Catch 錨點（style.sourceAnchor）污染正式環境的 Apache Seata STATE_LANG 定義檔，設計器預設採用「拆分雙檔（Split Files）」架構，自動分離純業務邏輯檔（如 reduceInventoryAndBalance.yaml / .json）與視覺座標側車檔（reduceInventoryAndBalance.layout.yaml / .layout.json）。',
          '在「雙欄同步」檢視下可透過「狀態機定義」與「畫布座標」分頁即時切換，且點選畫布節點或 Catch 連線時兩支檔案皆同步高亮對應區段；切換至「JSON / YAML」檢視時則左右並排同時呈現兩支檔案，並提供一鍵「打包雙檔 (.zip)」。若團隊仍維護舊版單檔，亦可隨時於工具列切換回「相容單檔」模式。',
        ],
        figures: [
          {
            src: '/docs/images/03-split-layout-sidecar-flash.png',
            alt: '雙欄同步模式在拆分雙檔下切換至畫布座標分頁並同步高亮 ReduceBalance 座標區塊的截圖',
            caption:
              '圖 3-2：拆分雙檔模式於「畫布座標」分頁中即時顯示 .layout.json / .layout.yaml 側車檔，點擊畫布上的 ReduceBalance 同步定位並高亮 L22–29 座標區段。',
          },
          {
            src: '/docs/images/03-split-side-by-side.png',
            alt: 'JSON / YAML 全螢幕檢視左右並排顯示純狀態機定義與 .layout.yaml 畫布座標側車檔的截圖',
            caption:
              '圖 3-3：於「JSON / YAML」檢視中，系統以雙窗並排呈現純淨的 Seata 狀態機定義檔（左）與獨立畫布座標側車檔（右），修改後可立即套用至畫布。',
          },
        ],
        callout: {
          kind: 'info',
          title: '細粒度連線與側車錨點定位',
          body: '點擊 Choice 條件標籤、CompensateState 紫色虛線或 Catch 橘色例外線時，「狀態機定義」分頁會精確跳轉至 Choices、CompensateState 或 Catch 行號，「畫布座標」分頁則同步定位至對應節點座標或 edges.<Target>.sourceAnchor 區段。',
        },
      },
      {
        id: 'code-to-canvas-sync',
        heading: '程式碼游標反向聯動畫布（零回饋迴圈設計）',
        paragraphs: [
          '在「雙欄同步」檢視中，當您直接於右側 JSON／YAML 編輯器點擊文字、以方向鍵瀏覽（內建 120ms 防抖動），或在「畫布座標」分頁檢視 .layout.* 時，反向解析器會即時判讀游標所處的語意區段，並自動選取左側畫布的對應節點或細粒度連線（Next、CompensateState、Default、Choices、Catch 與側車 edges 錨點），同時疊加單次柔和藍色脈衝光環提示。',
          '畫布鏡頭採用智慧可視區策略：僅在目標落於可視範圍外時以 280ms 平滑平移帶入畫面，已在畫面中則保持鏡頭穩定不晃動；點擊編輯器左側行號列或麵包屑列準星按鈕則可隨時強制置中。由程式碼觸發同步時，編輯器只加上柔和常駐底色而不搶奪捲動位置，徹底消除雙向回饋迴圈。',
          '編輯器頂部麵包屑列亦會即時顯示當前焦點型別或可點擊跳轉的連線起訖節點；若游標停留在草稿中新撰寫、尚未套用的狀態區塊，系統會顯示琥珀色提示並提供「立即套用」按鈕，旁邊並備有「游標同步」鎖定開關供專心大量打字時暫時關閉。',
        ],
      },
    ],
  },
  {
    index: '04',
    slug: '04-yaml-comments',
    category: '工程化匯入匯出',
    title: 'YAML 註解無損保留、批次匯入與高解析圖表匯出',
    summary:
      '深入了解雙檔 YAML v2 AST 註解保留技術、多檔／.zip 自動配對匯入，以及專為架構文件與簡報打造的高解析度 SVG、PNG 2x/3x 與剪貼簿一鍵圖表匯出工作流。',
    readTime: '6 分鐘閱讀',
    keywords: [
      'YAML',
      '註解保留',
      'AST',
      '匯入',
      '匯出',
      'SVG',
      'PNG 2x',
      'PNG 3x',
      '複製 PNG',
      '複製 SVG',
      '圖例',
    ],
    sections: [
      {
        id: 'comment-preservation-demo',
        heading: 'YAML # 註解無損保留機制',
        paragraphs: [
          '實務微服務團隊常在 Seata Saga YAML 中撰寫業務規則理由、風控閾值與維運聯絡人等 # 註解。傳統「解析成物件再重新序列化」會清空所有註解，導致視覺化工具難以融入 Git Code Review 流程。',
          '本設計器採用基於 YAML v2 Document AST 的就地調和演算法：舉凡表頭註解、區塊前註解（commentBefore）、行尾註解（inline # comment）、陣列項目註解與檔尾註解，在畫布拖曳座標、調整 Catch 邊界錨點、修改屬性或重新命名節點後重新匯出 YAML 時，全數都會精準保留在原位。亦支援以 --- 分隔的多文件 YAML 批次匯入並各自保存註解範本。',
        ],
        figures: [
          {
            src: '/docs/images/04-yaml-comments-editor.png',
            alt: 'YAML 編輯器中完整保留表頭註解、行尾註解與節點區塊註解的截圖',
            caption:
              '圖 4-1：於 JSON/YAML 檢視中匯入含表頭註解、StartState 行尾註解與 ReduceInventory 區塊註解的 YAML，套用至畫布並編輯後所有 # 註解依然完整保留。',
          },
        ],
      },
      {
        id: 'ast-pipeline-diagram',
        heading: '雙檔 YAML AST 調和管線與自動配對匯入',
        paragraphs: [
          '每次匯入或套用 YAML 時，系統除建立視覺化圖形（SagaGraph）外，還會分別將純狀態機保存為 yamlTemplate、將座標側車保存為 layoutYamlTemplate。當節點更名或座標變動時，兩支 AST 範本皆會同步就地更新與鍵名遷移，確保極簡 Git Diff。',
          '點擊工作列「匯入」或直接將檔案拖曳進視窗（單次最多 40 檔，支援 .yaml、.yml、.json 與 .zip 拆分包），匯入器會自動依據 StateMachineName 與檔名規則將主定義檔與 *.layout.* 側車檔配對組合（甚至支援 .yaml 搭配 .layout.json 跨格式組合）；亦支援單獨匯入一支 .layout.* 檔案，直接將其座標即時套用至目前開啟的畫布。',
        ],
        figures: [
          {
            src: '/docs/images/04-split-export-menu.png',
            alt: '工作列匯出下拉選單顯示自動拆分雙檔包、單檔匯出與圖表匯出選項的截圖',
            caption:
              '圖 4-2：工作列統一「匯出 ▾」選單整合拆分雙檔包 (.zip)、分別下載雙檔、父子完整專案包、單檔與高解析架構圖匯出。',
          },
        ],
        diagram: {
          id: 'yaml-ast-pipeline',
          title: 'YAML v2 AST 雙檔註解無損調和管線',
          caption:
            '架構圖 4-1：原始 YAML 同時驅動視覺圖形與 AST 註解範本，經畫布編輯與鍵名遷移後輸出無損註解的 .saga.yaml 與 .layout.yaml。',
        },
      },
      {
        id: 'diagram-export-svg-png',
        heading: '簡報級架構圖匯出：SVG、PNG 2x / 3x 與剪貼簿一鍵複製',
        paragraphs: [
          '為滿足技術設計書（RFC）、Confluence Wiki、簡報投影片與即時通訊討論需求，工作列「匯出 ▾」選單底部內建「架構圖表匯出」專區，直接採用獨立高對比列印色盤與無遮擋通道繞道引擎產出清晰成品，不受目前網頁是否處於深色模式影響。',
          '所有點陣 PNG 匯出皆於瀏覽器端以高畫質抗鋸齒光柵化並鋪設 100% 純白不透明背景，同時內建超大型流程圖安全防護機制：當畫布尺寸乘以縮放倍率超過 12,000px 單邊上限或 4,800 萬像素記憶體上限時，系統會自動計算最安全縮放倍率（effectiveScale）避免瀏覽器 Canvas 輸出空白圖。',
        ],
        table: {
          headers: ['匯出動作', '輸出規格與技術細節', '建議使用情境'],
          rows: [
            ['匯出 SVG 向量圖', '含精準邊界裁切、高對比節點與繞道標籤的獨立 .svg 檔案。', 'Git 文件庫、可無損縮放的網頁與架構系統書。'],
            ['PNG 2x / PNG 3x', '2 倍或 3 倍 Retina 超清點陣 .png（純白底色，內建 12,000px / 48MP 安全防呆降尺度）。', '簡報投影片、印刷文件與高解析度評審截圖。'],
            ['複製 SVG', '將完整 SVG 原始碼直接寫入系統剪貼簿（含受限 iframe 回退複製機制）。', '快速貼入 Figma、Excalidraw 或 Markdown 原始碼。'],
            ['複製 PNG', '透過 ClipboardItem 直接將 2x 高清 PNG 影像寫入剪貼簿（不支援環境自動提示）。', '直接 Ctrl+V 貼入 Slack、Teams、Notion 或 Google Docs。'],
            ['含標題與圖例開關', '於選單底部的核取開關控制是否在圖表上下方附加狀態機名稱／版本／節點統計頁首與 4 種連線語意圖例（偏好自動記憶）。', '正式文件建議開啟；嵌入簡報排版需要純圖形時可一鍵關閉。'],
          ],
        },
      },
      {
        id: 'yaml-example',
        heading: '支援註解保留的 Seata Saga YAML 範例',
        paragraphs: [
          '您可以直接複製以下含完整註解的 YAML 貼入「JSON / YAML」檢視，或另存為 .saga.yaml 拖入工作區測試：',
        ],
        codeBlock: {
          language: 'yaml',
          title: 'orderInventory.saga.yaml',
          code: `# Apache Seata Saga 庫存與餘額扣減流程
# 團隊規範：所有正向 ServiceTask 均需綁定 CompensateState
Name: reduceInventoryAndBalance
Comment: Reduce inventory then reduce balance
StartState: ReduceInventory # 流程起始節點
Version: 1.0.0
Type: STATE_LANG
Persist: true
States:
  # 步驟 1：扣減商品庫存（失敗時由 CompensateReduceInventory 回補）
  ReduceInventory:
    Type: ServiceTask
    ServiceName: inventoryAction
    ServiceMethod: reduce
    ServiceType: SpringBean
    CompensateState: CompensateReduceInventory # 綁定補償節點
    Input:
      - $. [businessKey] # 訂單唯一業務鍵
      - $. [count]       # 購買數量
    Next: Succeed`,
        },
      },
    ],
  },
  {
    index: '05',
    slug: '05-sub-state-machine',
    category: '進階巢狀流程',
    title: '多層 SubStateMachine 鑽取與專案父子協作',
    summary:
      '透過內建三層巢狀範例（訂單履約 → 支付結算 → 反詐欺驗證）與真實臨櫃現金專案範例，完整掌握雙擊鑽取、麵包屑返回、循環防護、獨立復原歷史與多檔父子專案匯入匯出。',
    readTime: '6 分鐘閱讀',
    keywords: [
      'SubStateMachine',
      '子狀態機',
      '雙擊鑽取',
      '返回父狀態機',
      '麵包屑',
      '循環防護',
      '多檔匯入',
      '父子專案包',
    ],
    sections: [
      {
        id: 'parent-drilldown',
        heading: '雙擊 SubStateMachine 節點直接進入子狀態機',
        paragraphs: [
          '大型分散式事務常需依領域邊界模組化拆分。切換範本至「訂單履約與子狀態機（多層範例）」後，您會在主流程 orderFulfillmentSaga 中看到天藍色雙層卡片樣式的 PaymentSubMachine（SubStateMachine）節點。',
          '只需在畫布上「雙擊」PaymentSubMachine，或點選該節點後點擊右側屬性面板的「進入子狀態機」按鈕（亦可使用懸浮工具列頂端的資料夾圖示），畫布就會立即載入對應的 paymentSettlementSubSaga 子狀態機。',
        ],
        figures: [
          {
            src: '/docs/images/05-submachine-parent.png',
            alt: 'orderFulfillmentSaga 父狀態機中選取 PaymentSubMachine 子狀態機節點的截圖',
            caption:
              '圖 5-1：在頂層 orderFulfillmentSaga 選取 PaymentSubMachine 節點，右側面板即時顯示已連結工作區子狀態機（9 節點）與「進入子狀態機」入口。',
          },
        ],
        tryInDesigner: {
          label: '在設計器中開啟三層子狀態機範例',
          description: '載入 orderFulfillmentSaga，直接雙擊 PaymentSubMachine 體驗跨層鑽取',
          templateId: 'orderFulfillmentSaga',
          view: 'canvas',
        },
      },
      {
        id: 'breadcrumb-return',
        heading: '層級導覽麵包屑與零遺失返回父層',
        paragraphs: [
          '進入子狀態機後，工作列下方會自動顯示層級導覽列（Breadcrumb），標示完整呼叫路徑（orderFulfillmentSaga > paymentSettlementSubSaga (PaymentSubMachine)）與目前層級深度。',
          '在層級 2 的 paymentSettlementSubSaga 中還包含第三層子狀態機節點 FraudSubCheck（指向 fraudVerificationSubSaga），可繼續雙擊深入至層級 3。隨時點擊「返回父狀態機」、點擊麵包屑任一父層，或按下快捷鍵 Alt + ←，都能瞬間返回父層並自動重新選取原進入節點。',
        ],
        figures: [
          {
            src: '/docs/images/05-submachine-level2.png',
            alt: '雙擊進入 paymentSettlementSubSaga 子狀態機後顯示返回父狀態機麵包屑與第三層 FraudSubCheck 的截圖',
            caption:
              '圖 5-2：已進入層級 2 的 paymentSettlementSubSaga，頂部提供「返回父狀態機」按鈕與層級麵包屑，畫布內可繼續雙擊 FraudSubCheck 進入層級 3。',
          },
        ],
      },
      {
        id: 'submachine-architecture',
        heading: '三層狀態機呼叫堆疊與四大安全防護',
        paragraphs: [
          '工作區子狀態機引擎（subMachines）在任意巢狀深度下皆強制落實四項企業級安全保障：',
        ],
        diagram: {
          id: 'submachine-stack',
          title: '三層 SubStateMachine 呼叫堆疊與防護機制',
          caption:
            '架構圖 5-1：orderFulfillmentSaga → paymentSettlementSubSaga → fraudVerificationSubSaga 三層呼叫鏈、獨立復原歷史與循環參考防護。',
        },
        steps: [
          '自動鷹架建立（Auto-Scaffolding）：雙擊指向新名稱的 SubStateMachine 時，系統自動建立含 Start、ServiceTask、補償任務與 Succeed 的標準子狀態機，無須手動從空白建檔。',
          '循環參考偵測與阻斷：無論是自我呼叫（A → A）或跨層環狀參考（A → B → A），皆會在鑽取與結構驗證階段即時阻斷並報錯。',
          '每層獨立 Undo / Redo 歷史：在子狀態機按 Ctrl+Z 只復原該子狀態機本身的變更，絕不誤刪父狀態機節點。',
          '子狀態機更名與父子專案包聯動：修改子狀態機全域 Name 會自動同步父節點的 StateMachineName；且當工作區包含可達子狀態機時，「匯出 ▾」選單會自動出現「匯出完整父子專案包 (.zip)」，一次將所有父子狀態機拆分為成對定義檔與座標側車檔打包輸出。',
        ],
      },
      {
        id: 'batch-import-parent-child',
        heading: '多檔父子批次匯入與實務臨櫃現金專案範例',
        paragraphs: [
          '透過工作列「匯入」或拖放檔案，可一次選取多達 40 支檔案（含 .yaml/.yml/.json、多文件 YAML ---、JSON 陣列與 .zip）。系統會自動分析 SubStateMachine 的 StateMachineName 依賴圖，忽略選檔順序自動推斷頂層父流程、連結所有子流程並顯示天藍色快速切換列（標示「父」、「子」、「獨立」），同時回報遺失參照、重複命名或部分語法錯誤。',
          '專案內建 examples/omni-cash-transaction/ 真實實務範例組（主流程 omni_cash_transaction.saga.yaml 與兩個子流程 repayment_cash_deposit.saga.yaml、repayment_cash_cancellation.saga.yaml），一次全選匯入即可實際體驗自動父子串聯與 27 節點大型圖語意排版。',
        ],
        figures: [
          {
            src: '/docs/images/09-auto-layout-omni-menu.png',
            alt: '一次匯入三支 omni-cash-transaction 父子 YAML 檔案後顯示多檔父子切換列與自動排版模式選單的截圖',
            caption:
              '圖 5-3：一次匯入三支臨櫃現金繳款 YAML 檔案後，頂部自動建立「父 omni_cash_transaction」與兩個子狀態機快速切換按鈕，無須額外設定即可雙擊鑽取。',
          },
        ],
      },
    ],
  },
  {
    index: '06',
    slug: '06-auto-layout-and-ai',
    category: '排版與 AI 偏好',
    title: '五層語意自動排版、360° Catch 錨點與 AI 偏好預設集',
    summary:
      '深入掌握針對大型實務流程設計的五層語意泳道自動排版、360° 可拖曳 Catch 錨點與無遮擋通道繞道，以及整合 MiniMax 模型的 AI 智慧排版、個人化偏好預設集管理與連線診斷工具。',
    readTime: '8 分鐘閱讀',
    keywords: [
      '自動排版',
      '語意泳道',
      'Catch 錨點',
      'sourceAnchor',
      '通道繞道',
      'AI 排版',
      'MiniMax',
      '偏好預設集',
      'AiLayoutPreferenceManager',
      '連線診斷',
      '300秒逾時',
    ],
    sections: [
      {
        id: 'semantic-swimlane-layout',
        heading: '五層語意泳道自動排版與三種內建風格',
        paragraphs: [
          '針對真實企業級分散式交易（例如 27 個節點、44 條連線的臨櫃現金取消流程 repayment_cash_cancellation.saga.yaml），傳統最短路徑排版容易讓共用 Succeed 終點卡在中央，造成大量回頭箭頭與跨節點穿越。',
          '本設計器的自動排版引擎改採無環 DAG 最長路徑分欄與五層語意泳道架構：將正向主流程置中於 0px 水平中軸（Band 0），逾時／對帳查詢／診斷分流上移至上層泳道（Band -1），配對的 CompensateState 補償任務精準垂直對齊於原任務正下方並搭配直接拒單處理（Band +1），CompensationTrigger 回滾鏈（Band +2）與補償失敗告警／Fail 終點（Band +3）則依序分層；Succeed 終點恆定置於最末端，確保零節點重疊、零逆向回頭線與零標籤遮擋。',
          '點擊工作列「自動排版」按鈕即以目前風格重排並自動適應畫面；展開右側下拉箭頭可切換三種模式：「橫向主幹泳道（預設）」、「精簡簡報排版」（緊湊欄距，適合寬圖全覽與文件截圖）與「縱向泳道流程」（由上而下主軸展開，動態計算標籤高度避免擁擠）。',
        ],
        figures: [
          {
            src: '/docs/images/09-auto-layout-large-cancellation.png',
            alt: '27 節點 44 連線的 repayment_cash_cancellation 實務流程套用多層語意泳道自動排版後的完整畫布截圖',
            caption:
              '圖 6-1：27 個節點、44 條連線的 repayment_cash_cancellation 實務取消流程，經五層語意泳道排版與圓角通道匯流排繞道後，於 21% 縮放完整呈現在畫布內（0 節點重疊、0 連線穿越、0 逆向連線）。',
          },
        ],
        diagram: {
          id: 'layout-routing-pipeline',
          title: '四階段自動排版、360° 繞道與 AI 偏好精修管線',
          caption:
            '架構圖 6-1：從語意泳道分類、DAG 最長路徑分欄、360° Catch 動態錨點與通道匯流排，到零碰撞品質驗證與 MiniMax AI 偏好預設集／診斷整合。',
        },
      },
      {
        id: 'catch-anchor-and-corridors',
        heading: '360° 動態 Catch 邊界錨點與圓角通道匯流排',
        paragraphs: [
          '所有 Catch 例外連線均會即時依據目標方位在來源節點的上、右、下、左四個邊界自動定位橘色圓形錨點（⚡），並主動錯開同側既有的 Transition 或 Compensation 連線；若同一對節點同時存在正常轉移與 Catch，系統會維持正常線為直線並將 Catch 朝外側平滑拱起分離。',
          '您可直接按住節點邊框上的橘色錨點沿四邊自由拖曳釘選，或在右側屬性面板選擇方位與 10%–90% 比例；手動位置會寫入 style.sourceAnchor（預設存入 .layout.yaml / .layout.json 側車檔，支援 YAML AST 註解保留與 SVG／PNG 匯出），雙擊橘色錨點或點擊「自動排版」即可一鍵恢復自動追蹤。長距離跨欄連線會自動升級為泳道間隙內的 10px 平行圓角正交匯流排，絕不切穿無關節點。',
        ],
        table: {
          headers: ['操作方式', '行為說明', '序列化結果'],
          rows: [
            ['預設自動追蹤', '拖曳目標節點時，橘色 Catch 錨點自動沿四邊轉向並避讓同側其他連線。', '不寫入 sourceAnchor，保持純淨定義。'],
            ['拖曳橘色錨點', '沿來源節點上／右／下／左邊緣自由移動釘選位置，即時預覽繞線與標籤。', '於側車檔（或相容模式 Catch[].style）寫入 sourceAnchor: { side, ratio }。'],
            ['屬性面板微調', '選取 Catch 連線後，在右側面板選擇自動或四邊方位與 10%–90% 滑桿。', '同步更新畫布、JSON/YAML 與 SVG/PNG 匯出。'],
            ['雙擊橘色錨點', '一鍵解除手動釘選，恢復 360° 智慧自動追蹤模式。', '移除 sourceAnchor 欄位。'],
          ],
        },
        codeBlock: {
          language: 'yaml',
          title: 'Catch 錨點手動釘選格式（拆分雙檔預設寫入 .layout.yaml）',
          code: `# *.layout.yaml（預設拆分雙檔模式）
States:
  ReduceBalance:
    bounds: { x: 604, y: 107, width: 196, height: 74 }
    edges:
      NotifyOpsIfNeeded:
        sourceAnchor:
          side: right
          ratio: 0.72`,
        },
      },
      {
        id: 'minimax-ai-layout',
        heading: 'MiniMax AI 智慧語意排版（300 秒上限・可取消・量化對比）',
        paragraphs: [
          '點擊工作列「AI 排版」開啟 MiniMax 語意排版視窗。視窗提供 4 種語意策略（橫向主幹泳道、縱向泳道流程、補償配對優先、精簡簡報排版）、最高 400 字自訂自然語言偏好，以及 3 款 MiniMax 模型切換：MiniMax-M3.1-Flash（快速推理推薦）、MiniMax-M3（旗艦深度推理）與 MiniMax-M2.5（穩定相容）。',
          '所有請求均由伺服器端代理轉發（/api/saga/ai-layout），前端完全不接觸 API 金鑰。系統提供最高 300 秒逾時上限、即時 mm:ss 經過時間計時器與 AbortController 一鍵取消；完成後會呈現總耗時、前後對比 SVG 縮圖與量化品質指標（重疊數、交叉數、包圍尺寸與長寬比），並經本機碰撞消解與泳道精修後一鍵套用（可隨時 Ctrl+Z 復原）。',
        ],
        figures: [
          {
            src: '/docs/images/09-ai-layout-modal.png',
            alt: 'AI 智慧語意排版彈窗顯示四種排版策略、自訂偏好管理、MiniMax 模型選單與即時畫布基準指標的截圖',
            caption:
              '圖 6-2：MiniMax AI 智慧語意排版視窗，整合 4 種語意策略、個人偏好預設集管理、模型選擇與即時畫布縮圖及品質基準。',
          },
        ],
      },
      {
        id: 'ai-layout-presets-and-diagnostics',
        heading: 'AI 排版偏好預設集管理與端點連線診斷工具',
        paragraphs: [
          '團隊針對不同簡報或審計場景（例如「補償對齊審計版」、「16:9 簡報寬螢幕規範」）常需重複套用特定自然語言指令。AI 排版視窗內建完整的「排版偏好預設集管理器（My Presets）」：在輸入自訂偏好文字後，點擊「保存偏好」或按下 Ctrl/Cmd + S 即可建立常用預設集，並可選填「一併綁定排版策略」、「一併綁定 MiniMax 模型」與「設為預設偏好（下次開啟視窗自動載入）」。',
          '當您選用某筆已保存偏好並微調文字、策略或模型時，系統會自動浮現琥珀色「已修改操作列」，讓您一鍵選擇「更新原偏好」、「另存新偏好」或「還原」；刪除偏好後亦提供 6 秒內一鍵「復原（Undo）」保護條，並支援關鍵字篩選、內建範例快速附加（Append）與 JSON 檔案匯出備份／匯入合併去重，方便團隊共享標準排版規範。',
          '若於雲端預覽、反向代理或靜態主機呼叫 /api/saga/ai-layout 發生異常（例如收到 HTTP 200 HTML 而非 JSON），內建連線診斷模組（aiLayoutDiagnostics）會自動辨識 9 種根本原因——包含雲端容器冷啟動（Starting Server...）、SSO／登入驗證重導、靜態 SPA 回退頁、空回應與逾時——自動遮蔽網址查詢參數與敏感權杖後顯示精準排錯指引，並提供「測試端點連線」、「複製診斷報告」與「改用本機自動排版」無縫備援按鈕。',
        ],
        callout: {
          kind: 'tip',
          title: '離線或未設定 MINIMAX_API_KEY 時的最佳工作流',
          body: '未設定金鑰或部署於純靜態 GitHub Pages 時，工作列的本機「自動排版」完全免金鑰且零延遲執行，並與 AI 排版共用同一套五層泳道對齊與無遮擋通道繞道核心。',
        },
      },
    ],
  },
  {
    index: '07',
    slug: '07-validation-and-simulation',
    category: '驗證與模擬',
    title: '即時拓樸驗證與 LIFO 分散式補償模擬',
    summary:
      '運用即時 Seata STATE_LANG 診斷抽屜與互動式執行模擬器，在部署至微服務叢集前完整演練正向提交、異常捕獲（Catch）、LIFO 反向補償與巢狀子流程遞迴模擬。',
    readTime: '5 分鐘閱讀',
    keywords: [
      '驗證',
      'Validation',
      '模擬器',
      'LIFO 補償',
      'CompensationTrigger',
      'Catch',
      '單步前進',
      '診斷代碼',
    ],
    sections: [
      {
        id: 'lifo-simulation',
        heading: '互動式執行模擬、錯誤注入與 LIFO 回滾演練',
        paragraphs: [
          '切換至頂部「執行模擬」檢視後，可自由編輯初始 JSON 上下文（例如 businessKey、count、amount），並為每個 ServiceTask、ScriptTask 與 SubStateMachine 指定模擬結果：SU（成功）、FA（業務失敗）或 Throw Exception（拋出例外）。',
          '以官方範例為例：將 ReduceBalance 設為 Throw Exception 並點擊「執行完整模擬」，模擬器會完整走訪 Start → ReduceInventory（註冊補償）→ ChoiceState → ReduceBalance（拋出例外）→ Catch → CompensationTrigger → CompensateReduceInventory（LIFO 反向補償）→ Fail，並以綠、琥珀、紫、紅高亮即時標示畫布節點與連線。執行模擬期間，畫布關聯聚焦會自動禮讓模擬軌跡著色，確保回滾路徑一目了然。',
        ],
        figures: [
          {
            src: '/docs/images/06-simulation-compensation.png',
            alt: 'Saga 執行模擬器模擬 ReduceBalance 拋出例外並觸發補償軌跡的截圖',
            caption:
              '圖 7-1：將 ReduceBalance 設為 Throw Exception 執行完整模擬後，畫布即時著色顯示執行與捕獲路徑，右側完整列出逐步執行與補償軌跡（COMPENSATED）。',
          },
        ],
        tryInDesigner: {
          label: '在執行模擬器中演練補償回滾',
          description: '開啟 reduceInventoryAndBalance 的執行模擬面板，測試 Throw Exception 與單步前進',
          templateId: 'reduceInventoryAndBalance',
          view: 'simulate',
        },
      },
      {
        id: 'saga-lifecycle-diagram',
        heading: 'Seata Saga 正向執行與 LIFO 反向補償生命週期',
        paragraphs: [
          '模擬器同時支援「單步前進」逐一檢視每個狀態執行前後的 Context 變數變化，並對多層 SubStateMachine 提供遞迴子流程模擬，於執行軌跡清單中完整保留跨層級呼叫與回滾步驟。',
        ],
        diagram: {
          id: 'saga-lifecycle',
          title: 'Seata Saga 正向推進與 LIFO 補償執行流程',
          caption:
            '架構圖 7-1：正向任務每成功一步即推入補償堆疊；後續任務拋出例外經 Catch 導向 CompensationTrigger 時，引擎依後進先出順序依序執行已註冊的補償任務。',
        },
      },
      {
        id: 'validation-drawer',
        heading: '即時語法與結構診斷抽屜',
        paragraphs: [
          '點擊工作列上的「驗證 (錯誤數/警告數)」按鈕即可在畫布底部展開診斷清單。點擊任一錯誤或警告項目，系統會自動選取並聚焦於問題節點或連線，協助部署前徹底排除拓樸隱患。',
        ],
        figures: [
          {
            src: '/docs/images/06-validation-drawer.png',
            alt: '畫布底部展開狀態機語法與結構驗證抽屜顯示零錯誤通過狀態的截圖',
            caption:
              '圖 7-2：驗證抽屜即時檢核狀態機拓樸完整性，零錯誤與警告時顯示綠色通過提示。',
          },
        ],
        table: {
          headers: ['診斷代碼', '嚴重程度', '檢核條件說明'],
          rows: [
            ['NO_START_STATE', 'Error', '狀態機缺少 StartState 起始節點，或 StartState 尚未連接至第一個任務。'],
            ['MISSING_SERVICE_META', 'Error', 'ServiceTask 缺少必填的 ServiceName 或 ServiceMethod 欄位。'],
            ['EMPTY_SCRIPT', 'Error', 'ScriptTask 缺少可執行的 ScriptContent 腳本內容。'],
            ['SUBMACHINE_SELF_CYCLE', 'Error', 'SubStateMachine 的 StateMachineName 指向目前狀態機本身形成無限遞迴。'],
            ['UNRESOLVED_SUBMACHINE', 'Warning', 'SubStateMachine 參考的目標子狀態機尚未在工作區建立定義檔。'],
            ['UNREACHABLE_STATE', 'Warning', '畫布上存在無法由 StartState 到達且非補償用途的孤立節點。'],
          ],
        },
      },
    ],
  },
  {
    index: '08',
    slug: '08-vscode-extension',
    category: 'IDE 擴充整合',
    title: 'VS Code 離線擴充套件（.vsix）與本地伺服器掛載',
    summary:
      '透過 npm run build:vsix 手動編譯完全離線自包含的 .vsix 擴充套件，於 VS Code Extension Host 掛載完整設計器網站至本地 Port，並支援底部狀態列一鍵啟停與 Custom Editor 雙向同步。',
    readTime: '5 分鐘閱讀',
    keywords: [
      'VS Code',
      'VSIX',
      'Local Server',
      '18090',
      'Status Bar',
      'CustomTextEditorProvider',
      'Split Layout',
      'Webview Bridge',
    ],
    sections: [
      {
        id: 'download-and-install',
        heading: '手動編譯並產出離線 .vsix 安裝包',
        paragraphs: [
          '在專案根目錄執行 npm run build:vsix，建置腳本會自動完成 Next.js 靜態網站輸出（BUILD_TARGET=vscode-extension）、編譯 vscode-extension/ TypeScript 原始碼，並直接封裝為符合 OPC 規範的壓縮 .vsix 安裝包（dist-vsix/seata-saga-designer-1.0.0.vsix），全程不需額外安裝 vsce。',
          '安裝完成後即可 100% 離線運作：擴充套件在 VS Code Extension Host 內建零依賴 Node.js HTTP 伺服器，毫秒級啟動並提供完整設計器畫布、關聯聚焦、雙欄編輯、高解析匯出、補償模擬、/docs 說明文件與原生 /api/saga/ai-layout 端點。',
        ],
        codeBlock: {
          language: 'bash',
          title: '手動編譯與安裝指令',
          code: `# 1. 編譯完整靜態網站與 VS Code 擴充套件，產出 dist-vsix/seata-saga-designer-1.0.0.vsix
npm run build:vsix

# 2. 僅修改擴充 TypeScript 時快速重打包（沿用既有 out/ 靜態網站）
npm run build:vsix:skip-web

# 3. 安裝至本機 VS Code
code --install-extension dist-vsix/seata-saga-designer-1.0.0.vsix`,
        },
      },
      {
        id: 'live-webview-bridge',
        heading: '底部狀態列手動啟停與本地 Port 自動探測',
        paragraphs: [
          '擴充啟用後會在 VS Code 底部右側狀態列顯示伺服器狀態（預設為已停用：Seata Saga: 已停用）。點擊狀態列即可手動啟動或停用本地伺服器（預設綁定 127.0.0.1:18090）；若指定 Port 已被佔用，伺服器會自動遞增探測下一個空閒 Port 並即時顯示於狀態列（例如 Seata Saga :18091）。',
          '伺服器運行時，狀態列旁會浮現地球圖示供一鍵於外部瀏覽器開啟完整網站；將滑鼠移至狀態列上亦可透過 Hover Tooltip 快捷連結執行「瀏覽器開啟」、「VS Code 分頁開啟」、「複製網址」、「更換 Port」、「檢視日誌」或「停用伺服器」。停用時會主動追蹤並關閉 Keep-Alive 連線，確保 Port 即時釋放。',
        ],
      },
      {
        id: 'vscode-bridge-diagram',
        heading: '本地 HTTP 伺服器架構、Custom Editor 同步與設定項目',
        paragraphs: [
          '除了獨立瀏覽器與 VS Code 內嵌分頁檢視外，擴充完整支援 CustomTextEditorProvider（*.saga.yaml / *.saga.json）、雙向游標同步、同目錄側車座標檔（*.layout.*）自動監聽、Problems 面板即時診斷、CodeLens、JSON Schema 驗證與 Snippets——開啟工作區 Saga 檔案時若伺服器尚未啟動將自動按需啟動，並透過 vscode.env.asExternalUri 完整相容 WSL、Remote-SSH 與 Dev Containers。',
        ],
        diagram: {
          id: 'vscode-bridge',
          title: 'VS Code 離線本地 HTTP 伺服器與 Custom Editor 雙向同步架構',
          caption:
            '架構圖 8-1：VS Code Extension Host 內建本地 HTTP 伺服器（127.0.0.1:18090）掛載完整靜態網站與 AI 排版 API，同時驅動外部瀏覽器、內嵌分頁與 Custom Editor 雙向檔案／側車座標同步。',
        },
        table: {
          headers: ['VS Code 設定項', '預設值', '功能說明'],
          rows: [
            ['seataSaga.serverPort', '18090', '本地掛載完整網站的 HTTP Port（設為 0 由作業系統自動指派空閒 Port）。'],
            ['seataSaga.serverHost', '127.0.0.1', '本地伺服器綁定位址（預設僅限本機迴路存取，確保安全）。'],
            ['seataSaga.autoStart', 'false', '開啟 VS Code 時是否自動啟動本地伺服器（預設由狀態列手動切換）。'],
            ['seataSaga.statusBarClickAction', 'toggle', '點擊狀態列行為：toggle 直接切換啟停；menu 開啟快捷操作選單。'],
            ['seataSaga.splitLayoutFile', 'true', '預設啟用拆分雙檔模式：將畫布座標與 Catch 錨點儲存於同目錄 *.layout.yaml / *.layout.json。'],
            ['seataSaga.syncDiagnostics', 'true', '是否將即時拓樸驗證錯誤與警告同步至 VS Code「問題（Problems）」面板。'],
            ['seataSaga.aiLayout.apiKey', '""', '選填：MiniMax AI 排版 API Key（未填時自動回退讀取環境變數 MINIMAX_API_KEY）。'],
          ],
        },
      },
    ],
  },
  {
    index: '09',
    slug: '09-schema-and-deployment',
    category: '規格與部署',
    title: 'Seata STATE_LANG 規格、側車座標 Schema 與部署設定',
    summary:
      'Apache Seata Saga STATE_LANG JSON／YAML 核心欄位總表、SEATA_SAGA_LAYOUT 側車座標檔規格、Input/Output 與 SpEL 表達式速查，以及伺服器環境變數與 GitHub Pages 部署指南。',
    readTime: '5 分鐘閱讀',
    keywords: [
      'STATE_LANG',
      'Schema',
      'SEATA_SAGA_LAYOUT',
      'JSONPath',
      'SpEL',
      'Retry',
      'Status',
      '環境變數',
      'GitHub Pages',
    ],
    sections: [
      {
        id: 'top-level-schema',
        heading: 'Seata STATE_LANG 頂層與任務欄位規格總表',
        paragraphs: [
          '以下彙整本設計器完整支援並可於 JSON 與 YAML 之間雙向無損序列化的 Apache Seata Saga 核心欄位：',
        ],
        table: {
          headers: ['欄位名稱', '層級', '型別', '說明'],
          rows: [
            ['Name', '頂層', 'string', '狀態機全域唯一識別名稱，亦作為 SubStateMachine 呼叫時的參照鍵。'],
            ['StartState', '頂層', 'string', '流程啟動後第一個執行的 State 名稱。'],
            ['Version', '頂層', 'string', '狀態機語意版本號（例如 0.0.1 或 1.2.0）。'],
            ['Type', '頂層', 'string', '固定為 STATE_LANG，代表 Apache Seata 狀態語言規範。'],
            ['Persist', '頂層', 'boolean', '是否將狀態機執行與補償日誌持久化至 Seata Server 資料庫。'],
            ['ServiceName / ServiceMethod', 'ServiceTask', 'string', '目標 SpringBean、Dubbo 或 SofaRPC 服務名稱與方法簽章。'],
            ['CompensateState', 'Task / SubMachine', 'string', '對應補償狀態名稱，該目標節點須設定 IsForCompensation: true。'],
            ['Input / Output', 'Task / SubMachine', 'array / object', '從上下文提取參數（$.[key]）與寫回執行結果（$.#root）的映射規則。'],
            ['Status', 'ServiceTask', 'object', '依據回傳值或例外動態判定 SU（成功）、FA（失敗）或 UN（未知）。'],
            ['Catch / Retry', 'Task / SubMachine', 'array', '定義例外類別捕獲轉移目標（Next）與指數退避重試策略（IntervalSeconds、MaxAttempts、BackoffRate）。'],
            ['style.bounds / style.sourceAnchor', '側車座標 / 相容模式', 'object', '預設獨立儲存至 *.layout.yaml / *.layout.json（不污染純 Seata 定義檔）；僅於「相容單檔」模式內嵌於各 State 與 Catch 項目中。'],
          ],
        },
      },
      {
        id: 'layout-sidecar-schema',
        heading: '畫布座標側車檔規格（SEATA_SAGA_LAYOUT）',
        paragraphs: [
          '拆分雙檔模式產出的 *.layout.yaml / *.layout.json 採用獨立明確的結構化 Schema。重新匯入時會自動與同名狀態機配對組合；若有新增節點則僅對缺座標節點補算安全位置，已刪除的過期節點座標則會自動忽略。',
        ],
        table: {
          headers: ['側車欄位', '型別', '說明'],
          rows: [
            ['SchemaVersion', 'string', '固定為 "1.0"，標示側車座標檔格式版本。'],
            ['Type', 'string', '固定為 SEATA_SAGA_LAYOUT，供批次匯入器自動辨識並配對側車檔。'],
            ['StateMachineName', 'string', '對應主狀態機的 Name，作為跨格式配對與多檔批次組合的主要依據。'],
            ['Start.bounds', 'object', 'StartState 起始圓形節點的畫布座標與尺寸（x、y、width、height）。'],
            ['States.<StateName>.bounds', 'object', '各狀態節點在畫布上的座標與尺寸。'],
            ['States.<StateName>.edges.<Target>.sourceAnchor', 'object', '手動釘選之 Catch 例外連線邊界錨點（side: top|right|bottom|left，ratio: 0.05–0.95）。'],
          ],
        },
      },
      {
        id: 'expression-cheatsheet',
        heading: 'Input / Output 與 Choice 表達式速查',
        paragraphs: [
          '在 Apache Seata Saga 執行引擎與本設計器的內建模擬器中，常用的上下文參數映射與 SpEL 條件運算語法如下：',
        ],
        codeBlock: {
          language: 'yaml',
          title: '常用參數映射與條件判斷語法',
          code: `# Input：從流程上下文（Context）擷取欄位傳入服務方法
Input:
  - "$.[businessKey]"
  - "$.[amount]"

# Output：將服務回傳值（#root）寫回流程上下文指定變數
Output:
  reduceInventoryResult: "$.#root"

# Choice Expression：於條件閘道評估上下文布林或數值比較
Choices:
  - Expression: "[reduceInventoryResult] == true"
    Next: ReduceBalance
  - Expression: "[riskScore] < 80"
    Next: PaymentSubMachine
Default: Fail`,
        },
      },
      {
        id: 'feature-project-structure',
        heading: 'Feature 專案資料夾標準結構（專案模擬與 Spring Boot 匯出）',
        paragraphs: [
          '欲將完整微服務 Feature 載入「專案模擬」並一鍵匯出為純 Java Spring Boot 多模組專案，建議遵循以下標準目錄約定（以內建標竿 examples/features/omni-cash-transaction/ 為範例）：',
        ],
        table: {
          headers: ['目錄 / 檔案路徑', '必要程度', '用途與在匯出專案中的角色'],
          rows: [
            ['feature.yaml', '建議提供', '宣告 Feature ID、版本、入口 API 映射、業務鍵策略與子流程元資料。'],
            ['specs/internal/*.yaml', '必要', '定義對外暴露的 OpenAPI 3 入口 API（供 Entry Gateway 表單與 Spring REST Controller / DTO 生成）。'],
            ['specs/external/*.yaml', '選填', '定義下游外部主機 OpenAPI 3 規格（供外部 Mock Server 與強型別 RestClient 生成）。'],
            ['specs/external/_mocks/*.rules.yaml', '選填', '宣告各外部主機的 SpringEL 條件回應規則（同時驅動瀏覽器 Mock 與選配 mock-server-app）。'],
            ['statelang/*.saga.yaml', '必要', '設計期與模擬期的 Seata Saga 父／子流程定義（轉譯器降階為純 Java @Service 編排，不依賴狀態機引擎）。'],
            ['services/*.java / *.mock.js', '選填', '自訂業務規則驗證器：.mock.js 供瀏覽器沙箱模擬；.java 於匯出時自動適配 package 與 SPI 納入編譯。'],
            ['reconciliation/profiles/*.yaml & db/*.sql', '選填', '對帳設定檔與資料庫 View 腳本（保留原相對目錄匯出至 Feature 資源目錄）。'],
            ['tests/scenarios.yaml', '建議提供', '自動化 E2E 劇本與斷言（於模擬器批次跑測，並自動轉譯為 JUnit 5 + MockMvc 整合測試）。'],
          ],
        },
      },
      {
        id: 'env-and-deployment',
        heading: '伺服器環境變數與 GitHub Pages 部署設定',
        paragraphs: [
          '自架 Next.js 伺服器啟用 MiniMax AI 語意排版，或透過 GitHub Actions 建置 GitHub Pages 靜態網站時，請依下表設定伺服器端環境變數（所有金鑰僅存於伺服器端，絕不暴露至瀏覽器）：',
        ],
        table: {
          headers: ['環境變數', '用途', '預設值 / 說明'],
          rows: [
            ['MINIMAX_API_KEY', 'MiniMax AI 排版驗證金鑰', '選填；設定後啟用 /api/saga/ai-layout（未設定時仍可使用完整本機自動排版）。'],
            ['MINIMAX_BASE_URL', 'MiniMax API 端點位址', '預設 https://api.minimax.io/v1（僅允許白名單 HTTPS 主機，防止 SSRF）。'],
            ['MINIMAX_MODEL', 'AI 排版預設模型', '預設 MiniMax-M3.1-Flash，亦支援 MiniMax-M3 與 MiniMax-M2.5。'],
            ['BUILD_TARGET', 'Next.js 靜態輸出目標', '設為 github-pages 或 vscode-extension 時啟用靜態匯出（output: export）。'],
            ['GITHUB_PAGES_BASE_PATH', '子路徑部署前綴', '例如 /seata-saga-designer，供靜態路由與圖片自動套用 basePath。'],
          ],
        },
      },
    ],
  },
  {
    index: '10',
    slug: '10-troubleshooting-and-faq',
    category: '疑難排解',
    title: '常見問題排除（FAQ）與團隊最佳實務清單',
    summary:
      '彙整實務開發中最常遇到的雙檔匯入、大型圖排版、關聯聚焦、高解析 PNG 匯出、AI 排版連線診斷、YAML 註解保留與 VS Code 離線部署排錯解法與團隊規範清單。',
    readTime: '5 分鐘閱讀',
    keywords: [
      'FAQ',
      '常見問題',
      '排錯',
      '最佳實務',
      'Starting Server',
      'PNG 匯出',
      '關聯聚焦',
      '註解保留',
      'VSIX',
    ],
    sections: [
      {
        id: 'modeling-and-io-faq',
        heading: '建模、雙檔匯入與圖表匯出常見問題',
        paragraphs: [
          '以下整理日常流程設計、拆分雙檔協作與架構圖輸出過程中最常見的操作問題：',
        ],
        table: {
          headers: ['常見問題', '建議解決方式'],
          rows: [
            [
              '拆分雙檔（*.yaml + *.layout.yaml）要如何一起匯入？若只有純定義檔怎麼辦？',
              '點擊「匯入」一次多選兩支檔案、直接拖入視窗，或匯入拆分包 .zip 即可自動配對組合（支援跨格式如 .yaml + .layout.json）。若僅有純狀態機檔，系統會自動套用五層語意泳道排版，事後亦可單獨拖入 .layout.* 座標檔即時覆蓋座標。',
            ],
            [
              '大型 27+ 節點流程在畫布看起來過小或連線太多看不清上下游怎麼辦？',
              '點擊「自動排版 ▾」切換至「精簡簡報排版」並點選右下角「適應畫面」（支援縮放至 15%）；接著開啟右下角「關聯聚焦（H）」並切換「全路徑血緣（L）」，點擊任一節點即可透過頂部關聯導覽列一鍵跳轉所有上下游節點。',
            ],
            [
              '為什麼在「執行模擬」模式下，畫布關聯聚焦沒有壓暗其他節點？',
              '這是刻意設計的優先權保護機制：當存在活躍模擬結果時，系統自動將視覺焦點讓位給正向執行（綠）、例外捕獲（琥珀）與 LIFO 補償（紫）軌跡，避免色彩干擾；重設模擬結果後關聯聚焦即自動恢復。',
            ],
            [
              '點擊「複製 PNG」提示不支援，或超大型圖表匯出 PNG 3x 時倍率略有縮減？',
              '部分非 HTTPS 或受限 iframe 環境禁止寫入影像剪貼簿，請改用「PNG 2x / 3x 下載」或「複製 SVG」。此外為防止超大流程圖突破瀏覽器 Canvas 記憶體上限，超過 12,000px 單邊或 4,800 萬像素時系統會自動安全降尺度確保圖片清晰完整。',
            ],
            [
              '如何驗證編輯後的 YAML 仍完整保留原始 # 註解？',
              '只要原始檔以 YAML 格式匯入或套用，設計器即會維護 AST 範本；切換至「雙欄同步」選擇 YAML 格式即可即時核對表頭、區塊與行尾 # 註解。',
            ],
          ],
        },
      },
      {
        id: 'ai-and-vscode-faq',
        heading: 'AI 排版診斷與 VS Code 離線擴充常見問題',
        paragraphs: [
          '針對 MiniMax AI 語意排版端點診斷與 VS Code 本地伺服器掛載，可依下表快速定位問題：',
        ],
        table: {
          headers: ['常見問題', '建議解決方式'],
          rows: [
            [
              'AI 排版提示「收到 HTML 頁面（Starting Server...）」或登入重導怎麼辦？',
              '雲端預覽容器冷啟動時會暫時回傳啟動頁 HTML，等待 3–5 秒後點擊「測試端點連線」重試即可；若透過受 SSO 保護的內嵌 iframe 開啟，請改以獨立瀏覽器分頁開啟或展開診斷詳情複製報告排查。',
            ],
            [
              '未設定 MINIMAX_API_KEY 或部署於 GitHub Pages 時能否使用自動排版？',
              '可以。工作列「自動排版」與 AI 視窗內的「改用本機自動排版」皆完全於瀏覽器本機執行，零金鑰即可享有五層語意泳道與無遮擋圓角通道繞道。',
            ],
            [
              '如何將常用的 AI 排版規範分享給其他團隊成員？',
              '在 AI 排版視窗「我的偏好」分頁點擊「匯出」下載 JSON 偏好檔，隊友點擊「匯入」即可自動合併並去除重複項目，亦可將規範勾選「設為預設偏好」讓每次開啟視窗自動套用。',
            ],
            [
              'VS Code 本地伺服器預設 18090 Port 被佔用怎麼辦？',
              '無須手動排除，擴充套件會自動遞增探測下一個可用 Port 並於底部狀態列顯示實際 Port（如 :18091）；您也可點擊 Hover 選單的「更換 Port」或在設定將 seataSaga.serverPort 設為 0 交由系統指派。',
            ],
            [
              '如何將既有內嵌 style.bounds 的舊版單檔轉為乾淨的拆分雙檔？',
              '匯入舊版單檔後，確認「雙欄同步」處於預設的「拆分雙檔」模式，接著從工作列「匯出 ▾」下載「YAML／JSON 拆分雙檔包 (.zip)」，系統會自動抽離座標與 Catch 錨點至 *.layout.* 並輸出純淨狀態機檔。',
            ],
          ],
        },
      },
      {
        id: 'project-sim-and-codegen-faq',
        heading: '專案模擬與純 Java Spring Boot 匯出常見問題',
        paragraphs: [
          '針對「專案模擬」端對端驗證與「純 Java Spring Boot 匯出工作台」基底分離演進，常見問題與建議做法如下：',
        ],
        table: {
          headers: ['常見問題', '建議解決方式'],
          rows: [
            [
              '匯出的 Spring Boot 專案還需要安裝 Seata Server 或狀態機引擎嗎？',
              '完全不需要。轉譯器已將 Saga 控制流圖直接降階為結構化純 Java @Service 編排與 LIFO CompensationScope，不含任何 seata-saga 套件相依，並附上 ArchUnit 測試自動守護零狀態機依賴。',
            ],
            [
              '既有企業基底專案要加入第 2、第 3 個新 Feature，會覆蓋原本的基底或既有 Feature 嗎？',
              '不會。於匯出工作台選擇「僅匯出 Feature 模組」，透過「基底合併 Diff」選擇本機資料夾（或執行隨附的 register-feature.sh / .ps1 腳本），系統只會於 @codegen 標記區段內增量掛載新模組，既有基底與其他 Feature 零異動。',
            ],
            [
              '規格修改後重新匯出同一個 Feature，會不會覆蓋我們手寫的客製邏輯？',
              '系統採用 Generation Gap Pattern 與 .codegen-manifest.json（SHA-256 雜湊）雙重防護：所有客製邏輯請撰寫於 *FlowHooks.java（預設永久保留不覆寫），其他檔案若偵測到人工修改也會標示為衝突並要求明確確認。',
            ],
            [
              '為什麼在雲端預覽或 GitHub Pages 的「本機編譯驗證」分頁看不到可點擊的 mvn test 按鈕？',
              '純靜態主機或未預裝 JDK／Maven 的容器無法直接在伺服器內執行 Maven，這是正常保護行為。請直接下載完整專案 ZIP，於本機依分頁提供的 unzip 與 mvn test 指令編譯驗證即可。',
            ],
            [
              'Feature 資料夾內同時有 .mock.js 與 .java 業務驗證器時會怎麼處理？',
              '「專案模擬」在瀏覽器端執行 .mock.js 沙箱模擬；「匯出專案」則會自動偵測並適配真實的 .java 檔案（修正 package 與 platform-spi import）直接納入 Feature 模組編譯。若專案只有 .mock.js，則會產出強型別 Java 骨架與遷移指引。',
            ],
          ],
        },
      },
      {
        id: 'team-best-practices',
        heading: '團隊導入 Apache Seata Saga 設計器最佳實務清單',
        paragraphs: [
          '建議開發團隊在日常分散式事務建模、專案模擬與純 Java 微服務交付流程中落實以下 6 項規範：',
        ],
        steps: [
          '一律採「拆分雙檔」納入 Git 版控：正式流程僅讀取純淨的 *.saga.yaml／*.saga.json，視覺座標與手動 Catch 錨點獨立存放於 *.layout.yaml，讓業務變更與畫面微調在 Pull Request 中壁壘分明。',
          '每個正向 ServiceTask 均明確配置 CompensateState、Status Mapping 與 Catch：善用懸浮工具列一鍵建立補償任務，並在提交前確認底部驗證抽屜為 0 錯誤、0 警告。',
          '超過 12 個狀態的複雜交易拆分為多層 SubStateMachine：按業務子領域切分並利用多檔父子專案包（.zip）同步交付，搭配關聯聚焦（L 切換全路徑）進行跨分支審查。',
          '以完整 Feature 資料夾維護 OpenAPI、Mock 規則與 scenarios.yaml：於「專案模擬」確認契約診斷 0 錯誤且全部 E2E 劇本 100% 通過（含逾時、補償與取消鎖情境），再進入程式碼匯出。',
          '採「基底平台＋獨立 Feature 模組」交付純 Java Spring Boot：由架構團隊維護 platform-spi / platform-core 共用基底，各業務團隊以「僅匯出 Feature 模組」增量掛載並透過 *FlowHooks.java 撰寫客製擴充。',
          '交付架構評審文件前執行「精簡簡報排版」＋「PNG 2x／SVG（含標題與圖例）」：確保每位審查者皆能一眼看懂版本號、狀態總數、正向主幹與補償回滾邊界。',
        ],
      },
    ],
  },
  ...PROJECT_SIM_CHAPTERS_ZH,
];

const CHAPTERS_EN: DocChapter[] = [
  {
    index: '01',
    slug: '01-getting-started',
    category: 'Getting Started',
    title: 'Overview, Workspace Anatomy & Shortcuts',
    summary:
      'Get oriented with the 4-zone Seata Saga Designer workspace, built-in templates, 3-step modeling workflow, and full keyboard shortcut map including Relation Spotlight and nested navigation.',
    readTime: '4 min read',
    keywords: [
      'getting started',
      'workspace',
      'shortcuts',
      'Seata Saga',
      'templates',
      'dark mode',
      'toolbar',
    ],
    sections: [
      {
        id: 'workspace-anatomy',
        heading: 'Workspace Anatomy',
        paragraphs: [
          'Seata Saga State Machine Designer unites visual state graph editing, Relation Spotlight tracing, bidirectional JSON/YAML sync, high-res diagram export, 5-band Auto/AI layout, LIFO compensation simulation, full Feature Project Simulation, and Pure Java Spring Boot multi-module code export in one focused engineering workspace.',
          'On startup, the official reduceInventoryAndBalance template loads automatically. Locale (ZH/EN) and Light/Dark theme preferences are persisted and shared seamlessly between the Designer and Docs portal.',
        ],
        figures: [
          {
            src: '/docs/images/01-overview-canvas.png',
            alt: 'Full workspace overview of Seata Saga State Machine Designer',
            caption:
              'Figure 1-1: Complete workspace overview with top view switcher, utility toolbar, collapsible state palette, interactive canvas, and right property inspector.',
            annotations: [
              {
                label: 'Top Navigation Bar',
                detail:
                  'Switch between Designer, Split View, JSON / YAML, Simulator, Project Simulator (with Pure Java Spring Boot Export), Docs, and Ops Workbench, with a primary Export Split Bundle action on the right.',
              },
              {
                label: 'Workspace Toolbar',
                detail:
                  'Select templates, inspect machine metrics, Undo/Redo, Auto Layout & style dropdown, MiniMax AI Layout, multi-file/.zip Import, unified Export menu (Split .zip, single files, SVG, PNG 2x/3x, Clipboard Copy), Diagnostics, Locale, and Theme.',
              },
              {
                label: 'Collapsible State Palette',
                detail:
                  'Houses 4 interaction modes and all 8 official Seata state types with click-or-drag creation and an edge collapse handle.',
              },
              {
                label: 'Canvas & Property Inspector',
                detail:
                  'Bottom canvas controls provide Relation Spotlight (Direct / Lineage / Flow) and zoom tools; the right inspector switches dynamically between global and element settings.',
              },
            ],
          },
        ],
        tryInDesigner: {
          label: 'Open Official Example in Designer',
          description: 'Launch reduceInventoryAndBalance directly in the visual canvas',
          templateId: 'reduceInventoryAndBalance',
          view: 'canvas',
        },
      },
      {
        id: 'three-step-quickstart',
        heading: 'Build Your First Saga in 3 Steps',
        paragraphs: [
          'Follow three concise steps to design, verify, and ship an Apache Seata Saga workflow:',
        ],
        steps: [
          'Choose a template or drag-and-drop existing .yaml, .json, .layout.*, or .zip files into the workspace.',
          'Arrange ServiceTask, ScriptTask, Choice, and SubStateMachine nodes, connect Next/Choice/Catch/CompensateState edges, trace dependencies with Relation Spotlight, and apply Auto or AI Layout.',
          'Confirm 0 validation errors, test failure rollbacks in Simulator, and export comment-preserving split bundles (.zip) or presentation-ready SVG / PNG 2x-3x diagrams.',
        ],
      },
      {
        id: 'shortcuts-and-preferences',
        heading: 'Keyboard Shortcut Map',
        paragraphs: [
          'Core canvas and tracing controls respond to desktop shortcuts whenever no input field is focused:',
        ],
        table: {
          headers: ['Shortcut / Control', 'Action', 'Scope'],
          rows: [
            ['Ctrl + Z / Cmd + Z', 'Undo last edit (tracked independently per sub-state machine)', 'Canvas & Split View'],
            ['Ctrl + Y / Shift + Ctrl + Z', 'Redo undone edit', 'Canvas & Split View'],
            ['H', 'Toggle Canvas Relation Spotlight on or off', 'Canvas & Split View'],
            ['L', 'Switch Spotlight scope between Direct (1-hop) and Full Lineage', 'When Spotlight active'],
            ['P', 'Pin or unpin the current spotlight focus node or edge', 'When Spotlight active'],
            ['Alt + Left Arrow', 'Return from a drilled-down SubStateMachine to its parent machine', 'SubStateMachine View'],
            ['Ctrl + S / Cmd + S', 'Quick-save or update the active AI Layout guidance preset', 'AI Layout Modal'],
            ['Escape', 'Cancel connection mode, clear spotlight pin, or close dialogs', 'Global'],
            ['Wheel / Drag Canvas', 'Zoom (15%–200%) and pan smoothly with Fit View for 27+ node flows', 'Canvas Viewport'],
          ],
        },
      },
    ],
  },
  {
    index: '02',
    slug: '02-canvas-and-states',
    category: 'Visual Design',
    title: 'Visual Canvas, 8 State Types & Relation Spotlight',
    summary:
      'Master all 8 Apache Seata state types, 4 transition semantics, quick-append controls, and the Canvas Relation Spotlight + top Relation Bar for instant upstream/downstream dependency tracing.',
    readTime: '6 min read',
    keywords: [
      'ServiceTask',
      'ScriptTask',
      'Choice',
      'SubStateMachine',
      'CompensationTrigger',
      'Relation Spotlight',
      'CanvasRelationBar',
      'lineage',
      'pin',
    ],
    sections: [
      {
        id: 'interactive-canvas',
        heading: 'Interactive Canvas, Quick Actions & Collapsible Panels',
        paragraphs: [
          'Selecting any node reveals a floating quick-action bar to append ServiceTask, Choice, CompensationTask, or Succeed states in one click. Use left and right edge handles to collapse sidebars and maximize horizontal canvas space.',
        ],
        figures: [
          {
            src: '/docs/images/02-canvas-node-selected.png',
            alt: 'Canvas with ReduceInventory selected showing quick-action bar and property inspector',
            caption:
              'Figure 2-1: Selecting ReduceInventory reveals the quick-append bar, ServiceTask inspector, and collapsible edge handles.',
          },
        ],
      },
      {
        id: 'eight-state-types',
        heading: 'All 8 Official Seata Saga State Types',
        paragraphs: [
          'Every Apache Seata STATE_LANG node type is modeled with dedicated visuals and contextual property editors:',
        ],
        table: {
          headers: ['State Type', 'Role', 'Key Properties'],
          rows: [
            ['StartState', 'Entry Point', 'Maps to root StartState reference; single start node per machine.'],
            ['ServiceTask', 'Microservice Call', 'ServiceType (SpringBean/Dubbo/SofaRPC), ServiceName, ServiceMethod, CompensateState, Input/Output, Status, Retry, Catch.'],
            ['ScriptTask', 'Inline Script', 'Executes Groovy or inline expressions (ScriptType, ScriptContent) for scoring or transformations.'],
            ['Choice', 'Conditional Gateway', 'Evaluates ordered SpEL Choices[] expressions with an optional Default branch.'],
            ['SubStateMachine', 'Nested Sub-Workflow', 'Delegates via StateMachineName; double-click on canvas to drill down and edit.'],
            ['CompensationTrigger', 'Rollback Trigger', 'Triggers LIFO reverse compensation for all previously completed compensable tasks.'],
            ['Succeed', 'Success End', 'Marks normal distributed transaction completion.'],
            ['Fail', 'Failure End', 'Terminates the workflow with explicit ErrorCode and Message metadata.'],
          ],
        },
      },
      {
        id: 'four-edge-types',
        heading: '4 Transition Semantics & 360° Catch Anchors',
        paragraphs: [
          'Solid arrows denote Next/Choice/Default transitions, dashed indigo arrows denote CompensateState bindings, and dotted amber arrows denote Catch exception boundaries with 360° automatic border tracking and draggable pinning (Chapter 06).',
        ],
        callout: {
          kind: 'tip',
          title: 'One-Click Compensation Scaffolding',
          body: 'Select any ServiceTask and click the indigo Undo arrow in the floating quick-action bar to automatically create and wire an IsForCompensation partner task beneath it.',
        },
      },
      {
        id: 'canvas-relation-spotlight',
        heading: 'Canvas Relation Spotlight & Top Relation Navigation Bar',
        paragraphs: [
          'In large graphs with dozens of branches, hovering or selecting any node or edge dims unrelated clutter and highlights semantic dependencies: cyan for upstream, emerald for downstream, dotted amber for Catch, and dashed indigo for CompensateState.',
          'The floating top Relation Bar lists clickable upstream and downstream neighbor jumps (with +N overflow menus and hop distances in Full Lineage mode) or source/target jumps when an edge is focused. Control Spotlight from the bottom-right widget using H (Toggle), L (Direct vs. Full Lineage), P (Pin focus), Flow Animation toggle, and Esc (Clear).',
        ],
        diagram: {
          id: 'relation-spotlight-flow',
          title: 'Canvas Relation Spotlight & Simulator Priority Flow',
          caption:
            'Diagram 2-1: Hover/select/pin triggers BFS traversal (Direct 1-Hop or Full Lineage), driving semantic edge colors, flow overlays, and top Relation Bar jumps while yielding automatically during simulation.',
        },
        table: {
          headers: ['Feature', 'Control / Shortcut', 'Behavior'],
          rows: [
            ['Master Toggle & Persistence', 'Bottom-right Spotlight button or H', 'Persists enabled state, scope, and flow animation preference in localStorage.'],
            ['Direct (1-Hop) vs Full Lineage', 'Segmented toggle or L', 'Switch between immediate neighbors and full transitive upstream/downstream paths.'],
            ['Pin Focus', 'Relation Bar pin button or P', 'Locks spotlight focus while panning or inspecting properties; Esc clears.'],
            ['Simulator Priority Yield', 'Automatic when simulation trace is active', 'Pauses spotlight dimming so SU/FA/COMPENSATED simulation states stay unobstructed.'],
          ],
        },
      },
    ],
  },
  {
    index: '03',
    slug: '03-split-view-sync',
    category: 'Split Synchronization',
    title: 'Split View Sync, Layout Sidecars & Cursor Linking',
    summary:
      'Work side-by-side across the visual canvas and JSON/YAML code editor with split *.layout.* sidecars, click-to-flash line navigation, and bidirectional cursor-to-canvas sync.',
    readTime: '4 min read',
    keywords: [
      'split view',
      'line highlight',
      'flash',
      'source locator',
      'layout sidecar',
      'cursor sync',
      'JSON',
      'YAML',
    ],
    sections: [
      {
        id: 'click-to-flash',
        heading: 'Click-to-Locate & Block Flash Effect',
        paragraphs: [
          'Open Split View to pair the canvas with a resizable line-numbered JSON/YAML editor (340px–780px persisted width). Clicking any node or edge scrolls the exact source lines into view within 240ms and flashes the matched range.',
        ],
        figures: [
          {
            src: '/docs/images/03-split-view-flash.png',
            alt: 'Split View mode highlighting ReduceBalance at lines 59-88 in YAML',
            caption:
              'Figure 3-1: Clicking ReduceBalance in Split View scrolls directly to L59-88 in YAML and flashes the highlighted block.',
          },
        ],
        tryInDesigner: {
          label: 'Try Split View Sync',
          description: 'Open reduceInventoryAndBalance in Split View for bidirectional code & canvas sync',
          templateId: 'reduceInventoryAndBalance',
          view: 'split',
        },
      },
      {
        id: 'bidirectional-editing',
        heading: 'Split Layout Sidecars (*.layout.*) & Side-by-Side Editing',
        paragraphs: [
          'Split Files mode is enabled by default to keep production Seata STATE_LANG files free of canvas coordinates, storing bounds and pinned Catch anchors in sibling *.layout.yaml / *.layout.json sidecars. Both files highlight synchronously in Split View and render side-by-side in full JSON/YAML view.',
        ],
        figures: [
          {
            src: '/docs/images/03-split-layout-sidecar-flash.png',
            alt: 'Split View Canvas Layout tab highlighting ReduceBalance bounds in .layout.json',
            caption:
              'Figure 3-2: Split Files mode highlighting ReduceBalance bounds in the Canvas Layout sidecar tab.',
          },
          {
            src: '/docs/images/03-split-side-by-side.png',
            alt: 'Full-screen JSON/YAML view showing pure state machine and .layout.yaml side-by-side',
            caption:
              'Figure 3-3: Full-screen JSON / YAML view displays pure state machine logic (left) alongside its Canvas Layout sidecar (right).',
          },
        ],
        callout: {
          kind: 'info',
          title: 'Edge & Sidecar Anchor Precision',
          body: 'Selecting Choice, CompensateState, or Catch edges jumps directly to the matching field in the State Machine pane and highlights node bounds or edges.<Target>.sourceAnchor in the Layout sidecar.',
        },
      },
      {
        id: 'code-to-canvas-sync',
        heading: 'Code Cursor to Canvas Sync (Zero Feedback Loop)',
        paragraphs: [
          'Moving the cursor in the JSON/YAML or Canvas Layout pane (120ms debounce) resolves the active node or fine-grained edge and highlights it on the canvas with a soft pulse. The smart camera pans only when the target is off-screen, while clicking any gutter line number or crosshair button force-centers immediately. A Cursor Sync toggle lets you pause linking during heavy edits.',
        ],
      },
    ],
  },
  {
    index: '04',
    slug: '04-yaml-comments',
    category: 'Engineering I/O',
    title: 'YAML # Comment Preservation, Batch Import & Diagram Export',
    summary:
      'Learn how YAML v2 AST reconciliation preserves # comments across dual-file edits, how auto-combining import works, and how to export presentation-grade SVG, PNG 2x/3x, and clipboard diagrams.',
    readTime: '5 min read',
    keywords: [
      'YAML',
      'comments',
      'AST',
      'import',
      'export',
      'SVG',
      'PNG 2x',
      'PNG 3x',
      'Copy PNG',
      'Copy SVG',
    ],
    sections: [
      {
        id: 'comment-preservation-demo',
        heading: 'Lossless YAML # Comment Preservation',
        paragraphs: [
          'Our YAML v2 Document AST reconciler preserves header, block, inline, array item, and trailing # comments across visual drags, Catch anchor edits, property updates, and state renames—keeping Git diffs clean.',
        ],
        figures: [
          {
            src: '/docs/images/04-yaml-comments-editor.png',
            alt: 'YAML editor preserving header, inline, and block # comments',
            caption:
              'Figure 4-1: Commented Seata YAML synced to the visual canvas with all # comments preserved intact.',
          },
        ],
      },
      {
        id: 'ast-pipeline-diagram',
        heading: 'Dual-File AST Pipeline & Auto-Combining Import',
        paragraphs: [
          'Separate AST templates are maintained for both the state machine (yamlTemplate) and layout sidecar (layoutYamlTemplate). Import supports up to 40 files at once via file picker or drag-and-drop (.yaml, .json, .zip), automatically pairing logic files with *.layout.* sidecars (even cross-format) or applying a standalone layout file onto the active canvas.',
        ],
        figures: [
          {
            src: '/docs/images/04-split-export-menu.png',
            alt: 'Toolbar Export dropdown menu showing Split Bundles, single files, and diagram exports',
            caption:
              'Figure 4-2: Unified Export dropdown for Split .zip bundles, separate pair files, project bundles, single files, and diagrams.',
          },
        ],
        diagram: {
          id: 'yaml-ast-pipeline',
          title: 'YAML v2 AST Comment-Preserving Pipeline',
          caption:
            'Diagram 4-1: Source YAML feeds both the visual graph and AST templates; edits reconcile in place to emit lossless .saga.yaml and .layout.yaml.',
        },
      },
      {
        id: 'diagram-export-svg-png',
        heading: 'Presentation-Grade Diagram Export: SVG, PNG 2x/3x & Clipboard',
        paragraphs: [
          'The Export dropdown includes a dedicated Diagram section using a crisp light-theme print palette regardless of active UI theme. PNG rasterization renders onto a solid white background with automatic safe downscaling (12,000px edge / 48M pixel caps) for massive workflows.',
        ],
        table: {
          headers: ['Export Action', 'Specification', 'Best For'],
          rows: [
            ['Export SVG', 'Clean standalone vector .svg with routed labels and semantic styling.', 'Docs repos, wikis, and infinite-zoom diagrams.'],
            ['PNG 2x / PNG 3x', 'High-DPI raster .png on pure white background with automatic canvas safety clamp.', 'Slides, RFCs, and high-res review handouts.'],
            ['Copy SVG', 'Copies complete SVG markup to clipboard (with iframe fallback).', 'Pasting into Figma or Markdown docs.'],
            ['Copy PNG', 'Writes 2x PNG image directly via ClipboardItem.', 'Instant Ctrl+V into Slack, Teams, or Notion.'],
            ['Header & Legend Toggle', 'Persisted toggle to include or omit the title metadata band and 4-edge legend bar.', 'Toggle on for specs; off for minimal embeds.'],
          ],
        },
      },
      {
        id: 'yaml-example',
        heading: 'Commented Seata Saga YAML Example',
        paragraphs: [
          'Paste this snippet into JSON / YAML view or import it as .saga.yaml to verify lossless preservation:',
        ],
        codeBlock: {
          language: 'yaml',
          title: 'orderInventory.saga.yaml',
          code: `# Apache Seata Saga inventory & balance workflow
Name: reduceInventoryAndBalance
Comment: Reduce inventory then reduce balance
StartState: ReduceInventory # Workflow entry point
Version: 1.0.0
Type: STATE_LANG
Persist: true
States:
  # Step 1: Deduct inventory (compensated on downstream failure)
  ReduceInventory:
    Type: ServiceTask
    ServiceName: inventoryAction
    ServiceMethod: reduce
    ServiceType: SpringBean
    CompensateState: CompensateReduceInventory # Linked rollback task
    Input:
      - $. [businessKey]
      - $. [count]
    Next: Succeed`,
        },
      },
    ],
  },
  {
    index: '05',
    slug: '05-sub-state-machine',
    category: 'Nested Workflows',
    title: 'Multi-Level SubStateMachine Drill-Down & Bundles',
    summary:
      'Navigate 3-level nested workflows via double-click drill-down, breadcrumb return, cycle protection, isolated undo stacks, and multi-file parent-child project bundles.',
    readTime: '5 min read',
    keywords: [
      'SubStateMachine',
      'nested',
      'drill-down',
      'breadcrumb',
      'cycle protection',
      'batch import',
    ],
    sections: [
      {
        id: 'parent-drilldown',
        heading: 'Double-Click to Enter Any SubStateMachine',
        paragraphs: [
          'Load Order Fulfillment + SubStateMachine and double-click the sky-blue PaymentSubMachine node (or click Open SubStateMachine in the inspector) to drill straight into paymentSettlementSubSaga.',
        ],
        figures: [
          {
            src: '/docs/images/05-submachine-parent.png',
            alt: 'Parent orderFulfillmentSaga with PaymentSubMachine selected',
            caption:
              'Figure 5-1: Selecting PaymentSubMachine displays linked workspace status and one-click drill-down.',
          },
        ],
        tryInDesigner: {
          label: 'Open 3-Level SubStateMachine Example',
          description: 'Load orderFulfillmentSaga and double-click PaymentSubMachine to drill down',
          templateId: 'orderFulfillmentSaga',
          view: 'canvas',
        },
      },
      {
        id: 'breadcrumb-return',
        heading: 'Hierarchical Breadcrumb & Parent Return',
        paragraphs: [
          'Inside any child machine, the breadcrumb bar tracks full nesting depth. Click Back to Parent, click any ancestor crumb, or press Alt + Left Arrow to return with the originating SubStateMachine node re-selected.',
        ],
        figures: [
          {
            src: '/docs/images/05-submachine-level2.png',
            alt: 'Drilled-down Level-2 paymentSettlementSubSaga with breadcrumb and Level-3 FraudSubCheck',
            caption:
              'Figure 5-2: Level-2 paymentSettlementSubSaga with Back to Parent breadcrumb and Level-3 FraudSubCheck.',
          },
        ],
      },
      {
        id: 'submachine-architecture',
        heading: 'Call Stack Architecture & Safety Guards',
        paragraphs: [
          'Four workspace safety guards govern arbitrary nesting depths:',
        ],
        diagram: {
          id: 'submachine-stack',
          title: '3-Level SubStateMachine Call Stack & Guards',
          caption:
            'Diagram 5-1: Root-to-Level-3 navigation stack with auto-scaffolding, cycle blocking, and isolated Undo/Redo history.',
        },
        steps: [
          'Auto-Scaffolding: Double-clicking a new SubStateMachine name creates a ready-to-edit starter sub-machine automatically.',
          'Cycle Protection: Self-calls and multi-hop circular references are detected and blocked cleanly.',
          'Isolated History: Ctrl+Z inside a child workflow never mutates parent machines.',
          'Rename Sync & Project Bundles: Renaming a child updates parent references automatically; Export includes a full Parent + Sub-Machines (.zip) bundle splitting every reachable machine into 2 files.',
        ],
      },
      {
        id: 'batch-import-parent-child',
        heading: 'Multi-File Parent-Child Batch Import',
        paragraphs: [
          'Select up to 40 files together to automatically resolve root/child hierarchies via StateMachineName references. Try importing all 3 files under examples/omni-cash-transaction/ to experience automatic parent-child linking and 27-node swimlane layout.',
        ],
        figures: [
          {
            src: '/docs/images/09-auto-layout-omni-menu.png',
            alt: 'Batch-imported 3-file omni-cash-transaction bundle with Root/Sub switcher bar',
            caption:
              'Figure 5-3: Batch-importing the 3 omni-cash-transaction YAML files links parent and child flows automatically.',
          },
        ],
      },
    ],
  },
  {
    index: '06',
    slug: '06-auto-layout-and-ai',
    category: 'Layout & AI Presets',
    title: '5-Band Auto-Layout, 360° Catch Anchors & AI Presets',
    summary:
      'Master the 5-band semantic swimlane auto-layout engine, 360° draggable Catch anchors, obstacle-free corridor routing, MiniMax AI Layout, reusable preference presets, and endpoint diagnostics.',
    readTime: '7 min read',
    keywords: [
      'auto layout',
      'swimlane',
      'Catch anchor',
      'sourceAnchor',
      'corridor routing',
      'AI layout',
      'MiniMax',
      'presets',
      'diagnostics',
    ],
    sections: [
      {
        id: 'semantic-swimlane-layout',
        heading: '5-Band Semantic Swimlane Auto-Layout & 3 Modes',
        paragraphs: [
          'Using DAG longest-path columns and 5 semantic swimlanes (Band -1 timeout/query, Band 0 centered happy spine, Band +1 plumb-aligned compensations & rejects, Band +2 rollback chain, Band +3 fail/alerts, with Succeed strictly rightmost), large 27-node flows achieve 0 overlaps and 0 node-through edges. Switch between Horizontal Swimlane, Compact Presentation, and Vertical Top-Down from the toolbar split dropdown.',
        ],
        figures: [
          {
            src: '/docs/images/09-auto-layout-large-cancellation.png',
            alt: '27-node repayment_cash_cancellation workflow arranged by 5-band swimlane layout',
            caption:
              'Figure 6-1: 27-node, 44-edge production workflow rendered cleanly at 21% Fit View with zero overlaps or edge crossings through nodes.',
          },
        ],
        diagram: {
          id: 'layout-routing-pipeline',
          title: '4-Stage Auto-Layout, Corridor Routing & AI Refinement Pipeline',
          caption:
            'Diagram 6-1: Semantic swimlanes, DAG columns, 360° Catch anchors & corridor buses, and zero-collision verification with AI Presets.',
        },
      },
      {
        id: 'catch-anchor-and-corridors',
        heading: '360° Dynamic Catch Anchors & Rounded Corridor Buses',
        paragraphs: [
          'Catch anchors automatically track the optimal border facing their target and avoid sibling Transition/Compensation ports. Drag any amber handle along all 4 borders (or adjust in the inspector) to pin style.sourceAnchor; double-click the handle or run Auto Layout to reset. Long cross-column edges upgrade into 10px parallel rounded corridor buses.',
        ],
        table: {
          headers: ['Action', 'Behavior', 'Serialization'],
          rows: [
            ['Auto Tracking', 'Amber Catch anchor follows target direction dynamically.', 'Omits sourceAnchor for pure definitions.'],
            ['Drag Amber Handle', 'Pins exit point along top/right/bottom/left borders.', 'Writes sourceAnchor: { side, ratio } into .layout.* sidecar.'],
            ['Inspector Controls', 'Fine-tune side and 10%–90% ratio slider.', 'Syncs canvas, JSON/YAML, and SVG/PNG exports.'],
            ['Double-Click Handle', 'Clears manual pin and restores 360° tracking.', 'Removes sourceAnchor field.'],
          ],
        },
        codeBlock: {
          language: 'yaml',
          title: 'Pinned Catch anchor format (stored in .layout.yaml by default)',
          code: `States:
  ReduceBalance:
    bounds: { x: 604, y: 107, width: 196, height: 74 }
    edges:
      NotifyOpsIfNeeded:
        sourceAnchor:
          side: right
          ratio: 0.72`,
        },
      },
      {
        id: 'minimax-ai-layout',
        heading: 'MiniMax AI Semantic Layout (300s Ceiling & Cancellation)',
        paragraphs: [
          'Open AI Layout from the toolbar to choose from 4 semantic strategies, up to 400-character custom guidance, and 3 MiniMax models (MiniMax-M3.1-Flash, MiniMax-M3, MiniMax-M2.5) proxied securely via /api/saga/ai-layout. Runs support a 300s timeout ceiling, live mm:ss timer, AbortController cancellation, before/after SVG previews, quality metrics, and deterministic collision refinement.',
        ],
        figures: [
          {
            src: '/docs/images/09-ai-layout-modal.png',
            alt: 'MiniMax AI Semantic Layout modal with strategy cards, presets, and live preview',
            caption:
              'Figure 6-2: MiniMax AI Semantic Layout modal with 4 strategies, reusable preset manager, model selector, and quality baseline.',
          },
        ],
      },
      {
        id: 'ai-layout-presets-and-diagnostics',
        heading: 'AI Layout Preference Presets & Endpoint Diagnostics',
        paragraphs: [
          'Save reusable custom prompts in My Presets (Ctrl/Cmd+S) with optional Strategy binding, Model binding, and Set as Default (auto-loads on open). Edits surface a smart Update / Save New / Revert bar; deletions offer a 6-second Undo bar; and teams can Import/Export preset packs as JSON with automatic deduplication.',
          'If /api/saga/ai-layout returns a non-JSON payload (e.g., cloud preview cold-start HTML, SSO auth redirect, or static SPA fallback), the built-in diagnostic analyzer identifies the root cause, redacts sensitive query tokens, and provides Test Endpoint, Copy Diagnostic Report, and one-click Local Auto Layout fallback.',
        ],
        callout: {
          kind: 'tip',
          title: 'Zero-Key Offline Fallback',
          body: 'Without MINIMAX_API_KEY or on static GitHub Pages, Local Auto Layout runs instantaneously in-browser with the same 5-band swimlane and corridor routing engine.',
        },
      },
    ],
  },
  {
    index: '07',
    slug: '07-validation-and-simulation',
    category: 'Validation & Simulation',
    title: 'Topology Validation & LIFO Compensation Simulator',
    summary:
      'Validate Seata STATE_LANG compliance in real time and dry-run forward execution, Catch routing, recursive sub-machines, and LIFO compensation rollbacks.',
    readTime: '5 min read',
    keywords: [
      'validator',
      'simulator',
      'LIFO',
      'compensation',
      'Catch',
      'step-by-step',
      'diagnostics',
    ],
    sections: [
      {
        id: 'lifo-simulation',
        heading: 'Interactive Dry-Run & LIFO Rollback Simulation',
        paragraphs: [
          'Open Simulator, customize the initial JSON context, and override task outcomes (SU, FA, Throw Exception). Running a failure on ReduceBalance traces Catch -> CompensationTrigger -> CompensateReduceInventory -> Fail live on canvas. During active simulation, Relation Spotlight yields automatically so execution colors remain crisp.',
        ],
        figures: [
          {
            src: '/docs/images/06-simulation-compensation.png',
            alt: 'Saga Simulator executing a ReduceBalance exception and LIFO compensation rollback',
            caption:
              'Figure 7-1: Forcing Throw Exception on ReduceBalance traces Catch routing and LIFO compensation live on canvas and in the step trace.',
          },
        ],
        tryInDesigner: {
          label: 'Run Rollback Simulation in Designer',
          description: 'Open reduceInventoryAndBalance directly in the Simulator view',
          templateId: 'reduceInventoryAndBalance',
          view: 'simulate',
        },
      },
      {
        id: 'saga-lifecycle-diagram',
        heading: 'Forward Execution vs. LIFO Compensation Flow',
        paragraphs: [
          'Use Step Next to inspect context mutations state-by-state; nested SubStateMachine nodes simulate recursively inside the unified trace.',
        ],
        diagram: {
          id: 'saga-lifecycle',
          title: 'Seata Saga Forward Execution & LIFO Rollback Lifecycle',
          caption:
            'Diagram 7-1: Completed compensable tasks push onto the rollback stack and execute in reverse LIFO order when CompensationTrigger fires.',
        },
      },
      {
        id: 'validation-drawer',
        heading: 'Real-Time Diagnostics Drawer',
        paragraphs: [
          'Click Validate in the toolbar to inspect structural diagnostics; clicking any item focuses the offending node or edge on the canvas.',
        ],
        figures: [
          {
            src: '/docs/images/06-validation-drawer.png',
            alt: 'Validation drawer showing zero errors and zero warnings',
            caption:
              'Figure 7-2: Real-time validation drawer confirming full Apache Seata STATE_LANG compliance.',
          },
        ],
        table: {
          headers: ['Diagnostic Code', 'Severity', 'Rule Description'],
          rows: [
            ['NO_START_STATE', 'Error', 'Missing StartState node or missing outgoing transition from StartState.'],
            ['MISSING_SERVICE_META', 'Error', 'ServiceTask is missing required ServiceName or ServiceMethod.'],
            ['EMPTY_SCRIPT', 'Error', 'ScriptTask is missing executable ScriptContent.'],
            ['SUBMACHINE_SELF_CYCLE', 'Error', 'SubStateMachine references its own enclosing state machine name.'],
            ['UNRESOLVED_SUBMACHINE', 'Warning', 'Referenced sub-state machine does not yet exist in the workspace registry.'],
            ['UNREACHABLE_STATE', 'Warning', 'Non-compensation state cannot be reached from StartState.'],
          ],
        },
      },
    ],
  },
  {
    index: '08',
    slug: '08-vscode-extension',
    category: 'IDE Integration',
    title: 'VS Code Offline Extension (.vsix) & Local Port Server',
    summary:
      'Compile a self-contained offline .vsix via npm run build:vsix that serves the full Seata Saga Designer on a local VS Code port with bottom status bar toggle and Custom Editor sync.',
    readTime: '5 min read',
    keywords: [
      'VS Code',
      'VSIX',
      'Local Server',
      '18090',
      'Status Bar',
      'CustomTextEditorProvider',
      'Split Layout',
      'Webview Bridge',
    ],
    sections: [
      {
        id: 'download-and-install',
        heading: 'Manual .vsix Compilation & Installation',
        paragraphs: [
          'Run npm run build:vsix to build the static Next.js app (BUILD_TARGET=vscode-extension), compile vscode-extension/, and package dist-vsix/seata-saga-designer-1.0.0.vsix with zero vsce dependency. Once installed, the embedded zero-dependency Node.js HTTP server runs 100% offline with full canvas, /docs, and /api/saga/ai-layout support.',
        ],
        codeBlock: {
          language: 'bash',
          title: 'Build & Install Commands',
          code: `# 1. Build bundled website and package dist-vsix/seata-saga-designer-1.0.0.vsix
npm run build:vsix

# 2. Fast repack when only extension TypeScript changed
npm run build:vsix:skip-web

# 3. Install into VS Code
code --install-extension dist-vsix/seata-saga-designer-1.0.0.vsix`,
        },
      },
      {
        id: 'live-webview-bridge',
        heading: 'Bottom Status Bar Toggle & Auto-Port Fallback',
        paragraphs: [
          'Click the bottom-right status bar item (Seata Saga: Off by default) to start or stop the local server (default 127.0.0.1:18090, auto-incrementing if busy). Hover the status bar for quick actions (Open in Browser, Open in VS Code Tab, Copy URL, Change Port, Show Logs, Stop Server); keep-alive sockets are cleaned up on stop for instant port release.',
        ],
      },
      {
        id: 'vscode-bridge-diagram',
        heading: 'Local Server Architecture, Custom Editor & Settings',
        paragraphs: [
          'Alongside browser and tab views, CustomTextEditorProvider (*.saga.yaml / *.saga.json) provides bidirectional cursor sync, sibling *.layout.* watching, Problems diagnostics, CodeLens, JSON Schema, and snippets—compatible with WSL, Remote-SSH, and Dev Containers via vscode.env.asExternalUri.',
        ],
        diagram: {
          id: 'vscode-bridge',
          title: 'VS Code Offline Local HTTP Server & Custom Editor Architecture',
          caption:
            'Diagram 8-1: Extension Host embedded HTTP server (127.0.0.1:18090) serves the bundled site and AI layout route while powering browser tabs and Custom Editor bidirectional sync.',
        },
        table: {
          headers: ['VS Code Setting', 'Default', 'Description'],
          rows: [
            ['seataSaga.serverPort', '18090', 'Local HTTP port for embedded server (0 = auto ephemeral port).'],
            ['seataSaga.serverHost', '127.0.0.1', 'Bind host (localhost-only by default).'],
            ['seataSaga.autoStart', 'false', 'Auto-start server on VS Code launch (false = manual status bar toggle).'],
            ['seataSaga.statusBarClickAction', 'toggle', 'Click action: toggle starts/stops immediately; menu opens QuickPick.'],
            ['seataSaga.splitLayoutFile', 'true', 'Store canvas geometry in sibling *.layout.yaml / *.layout.json sidecars.'],
            ['seataSaga.syncDiagnostics', 'true', 'Publish topology diagnostics to the VS Code Problems panel.'],
            ['seataSaga.aiLayout.apiKey', '""', 'Optional MiniMax API key (falls back to MINIMAX_API_KEY).'],
          ],
        },
      },
    ],
  },
  {
    index: '09',
    slug: '09-schema-and-deployment',
    category: 'Schema & Deployment',
    title: 'STATE_LANG Schema, Layout Sidecar & Deployment',
    summary:
      'Complete Apache Seata STATE_LANG field reference, SEATA_SAGA_LAYOUT sidecar specification, expression cheat sheet, and server environment / GitHub Pages deployment settings.',
    readTime: '5 min read',
    keywords: [
      'STATE_LANG',
      'schema',
      'SEATA_SAGA_LAYOUT',
      'JSONPath',
      'SpEL',
      'env',
      'GitHub Pages',
    ],
    sections: [
      {
        id: 'top-level-schema',
        heading: 'Core State Machine & Task Fields',
        paragraphs: [
          'Reference table of Apache Seata STATE_LANG fields supported bidirectionally across JSON and YAML:',
        ],
        table: {
          headers: ['Field', 'Scope', 'Type', 'Description'],
          rows: [
            ['Name', 'Root', 'string', 'Unique identifier and target key for SubStateMachine calls.'],
            ['StartState', 'Root', 'string', 'Initial state executed when the machine starts.'],
            ['Version', 'Root', 'string', 'Semantic version string (e.g. 0.0.1 or 1.2.0).'],
            ['Type', 'Root', 'string', 'Fixed value STATE_LANG per Apache Seata specification.'],
            ['Persist', 'Root', 'boolean', 'Persists state execution and compensation logs.'],
            ['ServiceName / ServiceMethod', 'ServiceTask', 'string', 'Target SpringBean, Dubbo, or SofaRPC bean and method.'],
            ['CompensateState', 'Task / SubMachine', 'string', 'Partner compensation state (must have IsForCompensation: true).'],
            ['Input / Output', 'Task / SubMachine', 'array / object', 'Context extraction ($.[key]) and return value mapping ($.#root).'],
            ['Status', 'ServiceTask', 'object', 'Expression mapping classifying outcome as SU, FA, or UN.'],
            ['Catch / Retry', 'Task / SubMachine', 'array', 'Exception catch routing (Next) and exponential backoff retry policies.'],
            ['style.bounds / style.sourceAnchor', 'Sidecar / Combined', 'object', 'Stored in sibling *.layout.* sidecars by default, or inline in Combined mode.'],
          ],
        },
      },
      {
        id: 'layout-sidecar-schema',
        heading: 'Canvas Layout Sidecar Schema (SEATA_SAGA_LAYOUT)',
        paragraphs: [
          'Visual bounds and pinned Catch anchors are stored in a companion *.layout.yaml / *.layout.json file and automatically paired on re-import:',
        ],
        table: {
          headers: ['Sidecar Field', 'Type', 'Description'],
          rows: [
            ['SchemaVersion', 'string', 'Fixed "1.0" sidecar format version.'],
            ['Type', 'string', 'Fixed SEATA_SAGA_LAYOUT discriminator for auto-pairing.'],
            ['StateMachineName', 'string', 'Matches companion state machine Name for cross-format pairing.'],
            ['Start.bounds', 'object', 'StartState coordinates and dimensions (x, y, width, height).'],
            ['States.<StateName>.bounds', 'object', 'Canvas geometry for each state node.'],
            ['States.<StateName>.edges.<Target>.sourceAnchor', 'object', 'Pinned Catch anchor (side: top|right|bottom|left, ratio: 0.05–0.95).'],
          ],
        },
      },
      {
        id: 'expression-cheatsheet',
        heading: 'Input / Output & Choice Expression Cheat Sheet',
        paragraphs: [
          'Common expression syntax supported by Apache Seata Saga and our simulator:',
        ],
        codeBlock: {
          language: 'yaml',
          title: 'Common Expressions',
          code: `Input:
  - "$.[businessKey]"
  - "$.[amount]"

Output:
  reduceInventoryResult: "$.#root"

Choices:
  - Expression: "[reduceInventoryResult] == true"
    Next: ReduceBalance
Default: Fail`,
        },
      },
      {
        id: 'feature-project-structure',
        heading: 'Feature Project Folder Convention (Simulator & Spring Boot Export)',
        paragraphs: [
          'Organize complete microservice Feature bundles using the standard layout demonstrated by examples/features/omni-cash-transaction/ to unlock full Project Simulation and Pure Java Spring Boot export:',
        ],
        table: {
          headers: ['Path', 'Requirement', 'Role in Simulation & Code Export'],
          rows: [
            ['feature.yaml', 'Recommended', 'Declares Feature ID, version, Entry API mapping, business-key mode, and workflow metadata.'],
            ['specs/internal/*.yaml', 'Required', 'OpenAPI 3 internal entry APIs driving Entry Gateway forms and generated Spring REST Controllers & DTOs.'],
            ['specs/external/*.yaml', 'Optional', 'Downstream host OpenAPI 3 specs driving External Mock Server endpoints and typed RestClient beans.'],
            ['specs/external/_mocks/*.rules.yaml', 'Optional', 'SpringEL conditional mock rules powering both browser simulation and optional mock-server-app.'],
            ['statelang/*.saga.yaml', 'Required', 'Design-time parent/child Saga workflows lowered into pure Java @Service orchestrators (zero state-machine runtime).'],
            ['services/*.java / *.mock.js', 'Optional', 'Custom business validators: .mock.js runs in browser sandbox; .java is adapted automatically into the exported Feature module.'],
            ['reconciliation/profiles/*.yaml & db/*.sql', 'Optional', 'Reconciliation profiles and SQL view definitions preserved with relative paths inside Feature resources.'],
            ['tests/scenarios.yaml', 'Recommended', 'Automated E2E scenarios executed in Project Simulator and transpiled into JUnit 5 + MockMvc tests.'],
          ],
        },
      },
      {
        id: 'env-and-deployment',
        heading: 'Server Environment Variables & Deployment',
        paragraphs: [
          'Configure server-only environment variables for MiniMax AI Layout or static builds (secrets never touch browser code):',
        ],
        table: {
          headers: ['Environment Variable', 'Purpose', 'Default / Notes'],
          rows: [
            ['MINIMAX_API_KEY', 'MiniMax AI Layout API key', 'Optional; enables /api/saga/ai-layout (local Auto Layout needs no key).'],
            ['MINIMAX_BASE_URL', 'MiniMax API endpoint', 'Defaults to https://api.minimax.io/v1 (allowlisted HTTPS hosts only).'],
            ['MINIMAX_MODEL', 'Default AI Layout model', 'Defaults to MiniMax-M3.1-Flash; also supports M3 and M2.5.'],
            ['BUILD_TARGET', 'Static export target', 'Set to github-pages or vscode-extension for static export.'],
            ['GITHUB_PAGES_BASE_PATH', 'Subpath base prefix', 'Optional prefix (e.g. /seata-saga-designer) for static assets.'],
          ],
        },
      },
    ],
  },
  {
    index: '10',
    slug: '10-troubleshooting-and-faq',
    category: 'Troubleshooting',
    title: 'Troubleshooting FAQ & Team Best Practices',
    summary:
      'Actionable solutions for split-file I/O, large-graph tracing, PNG/SVG export, AI endpoint diagnostics, YAML comments, VS Code .vsix deployment, and team workflow standards.',
    readTime: '4 min read',
    keywords: [
      'FAQ',
      'troubleshooting',
      'best practices',
      'Starting Server',
      'PNG export',
      'Spotlight',
      'VSIX',
    ],
    sections: [
      {
        id: 'modeling-and-io-faq',
        heading: 'Modeling, Split Files & Diagram Export FAQ',
        paragraphs: [
          'Quick fixes for the most frequent modeling, Spotlight, and export questions:',
        ],
        table: {
          headers: ['Question', 'Solution'],
          rows: [
            [
              'How do I import split files (*.yaml + *.layout.yaml) together?',
              'Multi-select both files, drag-and-drop them, or import a split .zip bundle. Logic-only files auto-layout cleanly, and standalone .layout.* files can be applied anytime.',
            ],
            [
              'How can I inspect dependencies in a 27+ node graph?',
              'Apply Compact Presentation layout + Fit View (down to 15%), then press H for Relation Spotlight and L for Full Lineage to jump across upstream/downstream neighbors via the top Relation Bar.',
            ],
            [
              'Why does Relation Spotlight pause during Simulation?',
              'Simulation trace colors take priority automatically so SU/FA/COMPENSATED rollback states remain clear; reset the simulation to resume Spotlight.',
            ],
            [
              'Copy PNG is unsupported or 3x PNG scaled slightly down.',
              'Restricted iframes may block ClipboardItem image writes—use Download PNG 2x/3x or Copy SVG instead. Very large graphs clamp safely at 12,000px / 48M pixels to prevent blank canvas exports.',
            ],
          ],
        },
      },
      {
        id: 'ai-and-vscode-faq',
        heading: 'AI Diagnostics & VS Code Extension FAQ',
        paragraphs: [
          'Resolving AI endpoint responses and local VS Code server issues:',
        ],
        table: {
          headers: ['Question', 'Solution'],
          rows: [
            [
              'AI Layout reports an HTML response ("Starting Server...") or auth redirect.',
              'Wait 3–5 seconds for cloud preview cold-start and click Test Endpoint, or open in a standalone tab if behind an SSO proxy. Use Copy Diagnostic Report to inspect safe details.',
            ],
            [
              'How do teammates share AI Layout custom guidance presets?',
              'Export My Presets as JSON and have teammates Import them (automatic merge & deduplication). Pin any standard preset as Default to auto-load on open.',
            ],
            [
              'Default VS Code local server port 18090 is already in use.',
              'The extension automatically falls back to the next free port and updates the status bar badge, or set seataSaga.serverPort to 0 for an OS-assigned port.',
            ],
          ],
        },
      },
      {
        id: 'project-sim-and-codegen-faq',
        heading: 'Project Simulator & Pure Java Spring Boot Export FAQ',
        paragraphs: [
          'Common questions about full-project simulation, Base vs. Feature module isolation, and round-trip safety:',
        ],
        table: {
          headers: ['Question', 'Solution'],
          rows: [
            [
              'Does the exported Spring Boot project require Seata Server or a state-machine engine?',
              'No. Workflows compile into pure structured Java @Service methods with LIFO CompensationScope, zero Seata dependencies, and an ArchUnit test enforcing zero state-machine imports.',
            ],
            [
              'How do we mount a 2nd or 3rd Feature into an existing Platform Base without breaking existing code?',
              'Choose Feature Module Only and use Base Merge Diff (or the bundled register-feature.sh/.ps1 scripts) to patch only the @codegen marker sections in root and app-runtime POMs.',
            ],
            [
              'Will re-exporting overwrite our custom business extensions?',
              'No. Put hand-written hooks inside *FlowHooks.java (permanently preserved via Generation Gap) and rely on .codegen-manifest.json SHA-256 conflict detection for any other edited file.',
            ],
            [
              'Why is in-browser mvn test unavailable in cloud preview or GitHub Pages?',
              'Static hosts and containers without JDK/Maven cannot invoke Maven locally; download the ZIP and run the copy-ready unzip + mvn test commands shown in the Local Verify tab.',
            ],
          ],
        },
      },
      {
        id: 'team-best-practices',
        heading: 'Team Best Practices Checklist',
        paragraphs: [
          'Adopt these six engineering practices for clean Git history, thorough simulation, and reliable pure-Java delivery:',
        ],
        steps: [
          'Commit Split Files (*.saga.yaml + *.layout.yaml) so workflow definitions stay pure while preserving team canvas geometry.',
          'Wire CompensateState, Status Mapping, and Catch on every forward ServiceTask and verify 0 validation errors before merging.',
          'Decompose complex workflows into SubStateMachine modules and share them as auto-split Parent + Sub-Machines (.zip) bundles.',
          'Maintain OpenAPI specs, Mock rules, and scenarios.yaml together in a Feature folder and pass 100% E2E scenarios in Project Simulator before exporting.',
          'Deliver microservices using the Platform Base + Pluggable Feature Module split, mounting additional Features incrementally and placing custom logic inside *FlowHooks.java.',
          'Export Compact Presentation diagrams as PNG 2x or SVG with Header & Legend enabled for architecture reviews.',
        ],
      },
    ],
  },
  ...PROJECT_SIM_CHAPTERS_EN,
];

export function getDocsChapters(locale: Locale): DocChapter[] {
  return locale === 'zh-TW' ? CHAPTERS_ZH : CHAPTERS_EN;
}

export function resolveDocsChapterSlug(
  rawSlug: string | null | undefined,
  locale: Locale
): string {
  const chapters = getDocsChapters(locale);
  if (!rawSlug) return chapters[0].slug;
  const trimmed = rawSlug.trim();
  const mapped = LEGACY_SLUG_MAP[trimmed] ?? trimmed;
  const found = chapters.find((ch) => ch.slug === mapped);
  return found ? found.slug : chapters[0].slug;
}

export function getDocsChapterBySlug(
  slug: string,
  locale: Locale
): DocChapter | undefined {
  const resolved = LEGACY_SLUG_MAP[slug] ?? slug;
  return getDocsChapters(locale).find((ch) => ch.slug === resolved);
}

function tokenizeQuery(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

function matchesAllTokens(text: string, tokens: string[]): boolean {
  const lower = text.toLowerCase();
  return tokens.every((t) => lower.includes(t));
}

function buildSnippet(text: string, tokens: string[], maxLen = 140): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const lower = clean.toLowerCase();
  let firstIdx = -1;
  for (const tok of tokens) {
    const idx = lower.indexOf(tok);
    if (idx !== -1 && (firstIdx === -1 || idx < firstIdx)) {
      firstIdx = idx;
    }
  }
  if (firstIdx <= 28) {
    return `${clean.slice(0, maxLen - 1)}…`;
  }
  const start = Math.max(0, firstIdx - 32);
  const end = Math.min(clean.length, start + maxLen - 2);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end)}${suffix}`;
}

/**
 * Full-text section-level search engine used by the Cmd/Ctrl+K command palette.
 * Ranks chapter title > section heading > keyword > body/steps/callout > table hits.
 */
export function searchDocsEntries(
  query: string,
  locale: Locale,
  limit = 24
): DocSearchResult[] {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return [];

  const chapters = getDocsChapters(locale);
  const results: DocSearchResult[] = [];
  const seenKeys = new Set<string>();

  const pushResult = (entry: DocSearchResult) => {
    const key = `${entry.chapterSlug}::${entry.sectionId ?? ''}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push(entry);
  };

  for (const ch of chapters) {
    const chapterMeta = `${ch.index} ${ch.category} ${ch.title} ${ch.summary}`;
    const keywordsJoined = ch.keywords.join(' ');

    if (matchesAllTokens(ch.title, tokens)) {
      pushResult({
        chapterSlug: ch.slug,
        chapterIndex: ch.index,
        chapterTitle: ch.title,
        chapterCategory: ch.category,
        matchField: 'chapter',
        snippet: buildSnippet(ch.summary, tokens),
        score: 100,
      });
    } else if (matchesAllTokens(chapterMeta, tokens)) {
      pushResult({
        chapterSlug: ch.slug,
        chapterIndex: ch.index,
        chapterTitle: ch.title,
        chapterCategory: ch.category,
        matchField: 'chapter',
        snippet: buildSnippet(ch.summary, tokens),
        score: 85,
      });
    } else if (matchesAllTokens(keywordsJoined, tokens)) {
      pushResult({
        chapterSlug: ch.slug,
        chapterIndex: ch.index,
        chapterTitle: ch.title,
        chapterCategory: ch.category,
        matchField: 'keyword',
        snippet: buildSnippet(ch.summary, tokens),
        score: 75,
      });
    }

    for (const sec of ch.sections) {
      if (matchesAllTokens(sec.heading, tokens)) {
        pushResult({
          chapterSlug: ch.slug,
          chapterIndex: ch.index,
          chapterTitle: ch.title,
          chapterCategory: ch.category,
          sectionId: sec.id,
          sectionHeading: sec.heading,
          matchField: 'section',
          snippet: buildSnippet(sec.paragraphs[0] ?? ch.summary, tokens),
          score: 92,
        });
        continue;
      }

      const contentCandidates: string[] = [
        ...sec.paragraphs,
        ...(sec.steps ?? []),
        sec.callout ? `${sec.callout.title}：${sec.callout.body}` : '',
        sec.diagram ? `${sec.diagram.title} ${sec.diagram.caption}` : '',
        sec.codeBlock?.title ?? '',
      ].filter(Boolean);

      const matchedContent = contentCandidates.find((c) =>
        matchesAllTokens(c, tokens)
      );
      if (matchedContent) {
        pushResult({
          chapterSlug: ch.slug,
          chapterIndex: ch.index,
          chapterTitle: ch.title,
          chapterCategory: ch.category,
          sectionId: sec.id,
          sectionHeading: sec.heading,
          matchField: 'content',
          snippet: buildSnippet(matchedContent, tokens),
          score: 68,
        });
        continue;
      }

      if (sec.table) {
        const matchedRow = sec.table.rows.find((row) =>
          matchesAllTokens(row.join(' '), tokens)
        );
        if (matchedRow) {
          pushResult({
            chapterSlug: ch.slug,
            chapterIndex: ch.index,
            chapterTitle: ch.title,
            chapterCategory: ch.category,
            sectionId: sec.id,
            sectionHeading: sec.heading,
            matchField: 'table',
            snippet: buildSnippet(matchedRow.join(' · '), tokens),
            score: 60,
          });
          continue;
        }
      }

      // Cross-field match within the same section (e.g. "Catch 錨點" spanning heading + paragraph)
      const combinedSection = [
        ch.title,
        keywordsJoined,
        sec.heading,
        ...contentCandidates,
        ...(sec.table?.rows.flat() ?? []),
      ].join(' ');
      if (matchesAllTokens(combinedSection, tokens)) {
        pushResult({
          chapterSlug: ch.slug,
          chapterIndex: ch.index,
          chapterTitle: ch.title,
          chapterCategory: ch.category,
          sectionId: sec.id,
          sectionHeading: sec.heading,
          matchField: 'content',
          snippet: buildSnippet(sec.paragraphs[0] ?? ch.summary, tokens),
          score: 48,
        });
      }
    }
  }

  return results
    .sort((a, b) => b.score - a.score || a.chapterIndex.localeCompare(b.chapterIndex))
    .slice(0, limit);
}

export function searchDocsChapters(
  query: string,
  locale: Locale
): DocChapter[] {
  const chapters = getDocsChapters(locale);
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return chapters;

  return chapters.filter((ch) => {
    const haystack = [
      ch.index,
      ch.category,
      ch.title,
      ch.summary,
      ...ch.keywords,
      ...ch.sections.flatMap((sec) => [
        sec.heading,
        ...sec.paragraphs,
        ...(sec.steps ?? []),
        sec.callout?.title ?? '',
        sec.callout?.body ?? '',
        sec.diagram?.title ?? '',
        sec.diagram?.caption ?? '',
        ...(sec.table?.rows.flat() ?? []),
      ]),
    ].join(' ');
    return matchesAllTokens(haystack, tokens);
  });
}

export function renderChapterToMarkdown(
  chapter: DocChapter,
  options?: { imageBasePath?: string }
): string {
  const imageBase = options?.imageBasePath ?? '../public/docs/images';
  const lines: string[] = [];

  lines.push(`# ${chapter.index}. ${chapter.title}`);
  lines.push('');
  lines.push(`> ${chapter.summary}`);
  lines.push('');
  lines.push(`**分類**：${chapter.category} · **閱讀時間**：${chapter.readTime}`);
  lines.push('');

  for (const sec of chapter.sections) {
    lines.push(`## ${sec.heading}`);
    lines.push('');

    for (const p of sec.paragraphs) {
      lines.push(p);
      lines.push('');
    }

    if (sec.steps && sec.steps.length > 0) {
      sec.steps.forEach((step, idx) => {
        lines.push(`${idx + 1}. ${step}`);
      });
      lines.push('');
    }

    if (sec.figures && sec.figures.length > 0) {
      for (const fig of sec.figures) {
        const fileName = fig.src.split('/').pop() ?? fig.src;
        lines.push(`![${fig.alt}](${imageBase}/${fileName})`);
        lines.push('');
        lines.push(`*${fig.caption}*`);
        lines.push('');
        if (fig.annotations && fig.annotations.length > 0) {
          for (const ann of fig.annotations) {
            lines.push(`- **${ann.label}**：${ann.detail}`);
          }
          lines.push('');
        }
      }
    }

    if (sec.diagram) {
      lines.push(`### ${sec.diagram.title}`);
      lines.push('');
      lines.push(`*${sec.diagram.caption}*`);
      lines.push('');
    }

    if (sec.table) {
      lines.push(`| ${sec.table.headers.join(' | ')} |`);
      lines.push(`| ${sec.table.headers.map(() => '---').join(' | ')} |`);
      for (const row of sec.table.rows) {
        lines.push(
          `| ${row.map((cell) => cell.replace(/\|/g, '\\|')).join(' | ')} |`
        );
      }
      lines.push('');
    }

    if (sec.codeBlock) {
      if (sec.codeBlock.title) {
        lines.push(`**${sec.codeBlock.title}**`);
        lines.push('');
      }
      lines.push(`\`\`\`${sec.codeBlock.language}`);
      lines.push(sec.codeBlock.code);
      lines.push('```');
      lines.push('');
    }

    if (sec.callout) {
      lines.push(`> **${sec.callout.title}**`);
      lines.push(`> ${sec.callout.body}`);
      lines.push('');
    }
  }

  return lines.join('\n');
}

export function buildDocsMarkdownFiles(
  locale: Locale,
  options?: { imageBasePath?: string }
): ZipEntryInput[] {
  const chapters = getDocsChapters(locale);
  const imageBase = options?.imageBasePath ?? '../public/docs/images';

  const readmeLines: string[] = [
    locale === 'zh-TW'
      ? '# Apache Seata Saga State Machine Designer 完整使用與架構說明文件'
      : '# Apache Seata Saga State Machine Designer — Complete Illustrated Documentation',
    '',
    locale === 'zh-TW'
      ? '本系列共 12 章工程文件，完整涵蓋視覺化設計器、畫布關聯聚焦追蹤（Spotlight）、雙欄游標雙向同步、YAML `#` 註解無損保留、高解析 SVG／PNG 2x・3x 與剪貼簿圖表匯出、多層 `SubStateMachine` 鑽取、五層語意自動排版、360° Catch 錨點、MiniMax AI 偏好預設集與連線診斷、LIFO 補償模擬、VS Code 離線 `.vsix` 本地伺服器掛載、**專案模擬工作台（Project Simulator）**，以及**純 Java Spring Boot 多模組專案匯出（基底與 Feature 嚴格分離・多目標 IR 架構）**。'
      : 'Complete 12-chapter illustrated documentation covering visual workflow modeling, Canvas Relation Spotlight, bidirectional Split View cursor sync, lossless YAML # comments, high-res SVG/PNG 2x-3x & clipboard diagram export, multi-level SubStateMachine drill-down, 5-band Auto-Layout, 360° Catch anchors, MiniMax AI Layout presets & diagnostics, LIFO compensation simulation, offline VS Code .vsix local server, the full Project Simulator workbench, and Pure Java Spring Boot multi-module code export (strict Platform Base + Feature Module split).',
    '',
    locale === 'zh-TW' ? '## GitHub Pages 部署' : '## GitHub Pages Deployment',
    '',
    locale === 'zh-TW'
      ? '部署前，請由儲存庫管理員在 **Settings → Pages → Build and deployment → Source** 選擇 **GitHub Actions**。之後推送至 `main` 或手動執行 **Deploy to GitHub Pages** workflow；若先前執行失敗，請重新執行。靜態建置可在未啟用 Pages 時完成，但部署仍需要此設定。'
      : 'Before deploying, a repository administrator must select **GitHub Actions** under **Settings → Pages → Build and deployment → Source**, then push to `main` or manually trigger the **Deploy to GitHub Pages** workflow.',
    '',
    locale === 'zh-TW' ? '## 文件目錄（共 12 章）' : '## Table of Contents (12 Chapters)',
    '',
    ...chapters.map(
      (ch) =>
        `- [${ch.index}. ${ch.title}](./${ch.slug}.md) — ${ch.summary}`
    ),
    '',
    locale === 'zh-TW' ? '## 架構規劃與測試報告' : '## Architecture Plans & Testing Reports',
    '',
    locale === 'zh-TW'
      ? '- [Feature 專案轉譯純 Java Spring Boot（擴充 .NET）建置規劃書](./plans/feature-to-springboot-codegen-plan.md) — 完整記錄語言無關編譯器 IR、基底與 Feature 分離架構、CFG 純 Java 降階演算法、增量合併防護與驗證標準（已完成實作）。'
      : '- [Feature-to-Spring Boot Pure Java (.NET Extensible) Architecture Plan](./plans/feature-to-springboot-codegen-plan.md) — Full design specification for the language-agnostic IR compiler, Base/Feature module separation, structured Java lowering, and round-trip merge safety (implemented).',
    locale === 'zh-TW'
      ? '- [專案模擬功能深度測試說明](./testing/12-project-simulator-deep-test-report.md) — 以 Chromium 瀏覽器深度驗證「專案模擬」工作台：涵蓋 Crash 故障注入、SpringEL Dry-Run AST、Chaos 注入、21 個劇本 E2E 斷言矩陣、四眼覆核異常工單、對帳 CSV 匯出、契約診斷與本機 HTTP 實機監聽（:8080 / :8091），共 86 項斷言全數通過。'
      : '- [Project Simulator — Deep Verification Report](./testing/12-project-simulator-deep-test-report.md) — Deep Chromium verification covering crash injection, SpringEL Dry-Run AST, Chaos faults, 21-scenario E2E matrix, Four-Eyes ops cases, reconciliation CSV, contract diagnostics, and live local HTTP ports (:8080 / :8091) — 86/86 assertions passing.',
    locale === 'zh-TW'
      ? '- [專案模擬功能詳細測試說明](./testing/11-project-simulator-test-report.md) — 以內建瀏覽器自動化驗證「專案模擬」工作台核心操作流，共 50 項斷言全數通過（附 18 張截圖與可重現的 Playwright 腳本）。'
      : '- [Project Simulator — Detailed Test Report](./testing/11-project-simulator-test-report.md) — Browser-automated verification of core Project Simulator workflows — 50/50 assertions passing (18 screenshots and reproducible Playwright script).',
    '',
  ];

  const entries: ZipEntryInput[] = [
    {
      path: 'README.md',
      content: readmeLines.join('\n'),
    },
  ];

  for (const ch of chapters) {
    entries.push({
      path: `${ch.slug}.md`,
      content: renderChapterToMarkdown(ch, { imageBasePath: imageBase }),
    });
  }

  return entries;
}

export function buildDocsZipArchive(locale: Locale): Uint8Array {
  const mdFiles = buildDocsMarkdownFiles(locale, {
    imageBasePath: './images',
  });
  const prefixed: ZipEntryInput[] = mdFiles.map((entry) => ({
    path: `seata-saga-designer-docs/${entry.path}`,
    content: entry.content,
  }));
  return buildZipArchive(prefixed);
}
