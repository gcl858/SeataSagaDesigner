import type { DocChapter } from './docsCatalog';

export const PROJECT_SIM_CHAPTERS_ZH: DocChapter[] = [
  {
    index: '11',
    slug: '11-project-simulator',
    category: '專案模擬',
    title: '專案模擬工作台（Project Simulator）完整操作指南',
    summary:
      '從零載入完整 Feature 專案資料夾，掌握五大核心分頁（API 與流程模擬、Mock Server 與 Chaos 注入、21 組劇本 E2E 斷言矩陣、狀態稽核與四眼覆核、契約診斷與檔案血緣），以及本機 HTTP Port 實機監聽與視覺畫布雙向連動。',
    readTime: '10 分鐘閱讀',
    keywords: [
      '專案模擬',
      'Project Simulator',
      'Entry API',
      'Mock Server',
      'SpringEL',
      'Chaos',
      '劇本 E2E',
      'scenarios.yaml',
      '狀態與稽核',
      '四眼覆核',
      '對帳 CSV',
      '契約診斷',
      '檔案血緣',
      '本機 Port',
      'Crash 故障注入',
    ],
    sections: [
      {
        id: 'project-sim-architecture-overview',
        heading: 'Feature 專案自動載入與五大分頁整體架構',
        paragraphs: [
          '「專案模擬（Project Simulator）」將單一狀態機設計升級為「完整微服務 Feature 專案」的端對端驗證工作台。透過頂部導覽列切換至「專案模擬」後，您可以直接一鍵載入內建標竿專案 omni-cash-transaction（臨櫃信用卡現金繳款，含 1 支父狀態機、2 支子狀態機、2 支內部入口 API、6 支外部主機 API、6 份 Mock 規則、1 份業務規則驗證器與 21 組 E2E 劇本），亦可點選「選擇資料夾」或「匯入 .zip」載入任意自訂 Feature 專案。',
          '載入器會自動探索專案內的 feature.yaml、specs/internal/*.yaml、specs/external/*.yaml、_mocks/*.rules.yaml、statelang/*.saga.yaml、services/*.java / *.mock.js、reconciliation/profiles/*.yaml、db/*.sql 與 tests/scenarios.yaml，並於瀏覽器內建構完整的 Entry API 閘道、Saga 執行器、外部主機 Mock Server 與 L1/L2/L3 狀態帳本，完全免外部資料庫或 Seata Server 即可執行全鏈路驗證。',
        ],
        diagram: {
          id: 'project-simulator-architecture',
          title: '專案模擬工作台五大分頁與內建執行引擎協作架構',
          caption:
            '架構圖 11-1：Feature 專案資料夾經自動探索進入瀏覽器端 Entry Gateway 與 Saga 執行器，串聯 SpringEL Mock Server、L1/L2/L3 稽核帳本、選配本機 HTTP Port 監聽，並可直接銜接純 Java Spring Boot 匯出工作台。',
        },
        table: {
          headers: ['頂部工具列 / 分頁', '核心用途', '關鍵資料來源'],
          rows: [
            ['API 與流程模擬', '送出內部入口 API（表單／JSON）、Crash 故障注入、即時畫布高亮回放與底部除錯時間軸。', 'specs/internal/*.yaml · statelang/*.saga.yaml'],
            ['Mock Server', '檢視外部主機端點、SpringEL 規則編輯與 Dry-Run AST 求值樹、Chaos 故障注入與流量日誌。', 'specs/external/*.yaml · _mocks/*.rules.yaml'],
            ['劇本 E2E', '一鍵批次驗證所有自動化測試劇本、檢視節點／分支覆蓋率，並支援單筆畫布回放與報告匯出。', 'tests/scenarios.yaml'],
            ['狀態與稽核', '檢視 L1 實例、L2 拒絕稽核、L3 Step Journal、業務鎖、告警、四眼覆核異常工單與對帳 CSV 匯出。', '執行期狀態帳本 · reconciliation/profiles/*.yaml'],
            ['契約診斷', '跨檔案檢查 OpenAPI、Mock、Saga 與 Bean 契約一致性、檢視檔案血緣與注入模擬 Bean Stub。', '全部 23+ 專案檔案與靜態參照圖'],
            ['本機 Port / 匯出專案 / 畫布編輯', '啟停本機 :8080 / :8091 實機 HTTP 監聽、開啟純 Java Spring Boot 匯出工作台、將流程帶回設計器即時修改。', '即時執行期工作階段（ProjectSession）'],
          ],
        },
        tryInDesigner: {
          label: '直接開啟專案模擬工作台',
          description: '切換至「專案模擬」並載入內建標竿專案 omni-cash-transaction 體驗全鏈路驗證',
          view: 'project-simulate',
        },
      },
      {
        id: 'entry-api-and-live-flow',
        heading: '分頁 1：API 與流程模擬（Entry API、故障注入與除錯時間軸）',
        paragraphs: [
          '在「API 與流程模擬」分頁中，左側為依據 specs/internal/*.yaml 自動產生的 Entry API 入口請求工作台：可切換不同入口端點（例如 POST /Omni/{creditcardid}/Repayment/Execute 或 GET 查詢端點）、使用上方「快速帶入情境載荷（A1–B2）」按鈕秒填測試資料、點選「換新業務鍵」自動遞增 sequenceNumber 避免冪等衝突，或於「表單／JSON」模式間自由切換並直接複製等效 cURL 指令。',
          '展開底部的「進階標頭與 Crash 故障注入」後，可對專案中任一子狀態機內的 ServiceTask / ScriptTask / SubStateMachine 注入崩潰或例外故障，模擬交易中段斷線。點擊「送出 Entry API 請求」後，右側畫布會即刻高亮所有經過的節點與連線（含跨父子狀態機跳轉），上方提供播放速度（0.5x–2x）、單步前後與跟隨／降噪控制，底部「除錯時間軸與診斷」則同步列出每一步的 Context 差異、SpEL 決策與求值明細、LIFO 補償堆疊以及所有對外 HTTP 呼叫紀錄。',
        ],
        figures: [
          {
            src: '/docs/images/11-project-sim-entry-flow.png',
            alt: '專案模擬 API 與流程模擬分頁執行 A1 正向繳款後的畫布高亮與除錯時間軸截圖',
            caption:
              '圖 11-1：送出 Entry API 請求後，右側畫布即時以翠綠路徑標示執行順序（#1–#17）與終態 SU，底部除錯時間軸可逐格檢視 Context 差異、決策求值、補償堆疊與外部 HTTP 往返。',
            annotations: [
              {
                label: 'Entry API 表單與快速載荷',
                detail:
                  '依據 OpenAPI Schema 自動標示必填欄位、正則約束（Pattern）與列舉下拉，支援一鍵帶入 scenarios.yaml 測試載荷並自動更新業務鍵。',
              },
              {
                label: '父子流程切換與即時回放列',
                detail:
                  '上方可直接切換 omni_cash_transaction 與各子狀態機，支援全路徑回放、單步檢視、鏡頭跟隨與降噪聚焦。',
              },
              {
                label: '底部四頁除錯時間軸',
                detail:
                  '以步驟編號色塊呈現完整執行軌跡，並提供 Context 差異、決策與求值、補償與堆疊及外部 HTTP 四種檢視維度，點擊「定位原始碼」可直跳 YAML 對應行號。',
              },
              {
                label: '頂部快速操作列',
                detail:
                  '同列整合「本機 Port」、「匯出專案（純 Java Spring Boot）」、「畫布編輯（雙向同步修改）」與「重設狀態 / 驗證模式設定」。',
              },
            ],
          },
        ],
      },
      {
        id: 'external-mock-server-and-chaos',
        heading: '分頁 2：外部主機 Mock Server、SpringEL 規則與 Chaos 注入',
        paragraphs: [
          '「Mock Server」分頁完整虛擬化專案 specs/external/*.yaml 所宣告的所有下游主機端點（例如核心主機入帳／沖銷、信用卡主機繳款／取消／查詢），並自動載入對應的 _mocks/*.rules.yaml 條件回應規則。',
          '點選任一外部端點後，您可即時檢視或編修各條規則的 SpringEL 條件（when）、HTTP 狀態碼與回傳 JSON 樣板，點擊「Dry-Run」即可看到完整的 SpringEL AST 求值樹與命中規則理由；亦可針對單一端點開啟 Chaos 故障注入（固定延遲毫秒、強制回傳 HTTP 500、模擬連線逾時 Timeout），立即測試主流程的 Retry 重試、逾時反查與 LIFO 補償是否如期運作。切換至「流量日誌」分頁則可逐筆檢視每次外部 API 請求與回應的完整標頭與 Body。',
        ],
        figures: [
          {
            src: '/docs/images/11-project-sim-mock-server.png',
            alt: '專案模擬 Mock Server 分頁顯示 6 個外部主機端點、SpringEL 規則清單與 Dry-Run 測試面板截圖',
            caption:
              '圖 11-2：外部主機 Mock Server 分頁，左側列出全部 OpenAPI 外部端點與 Chaos 狀態，右側支援 SpringEL 規則檢視、Dry-Run AST 求值測試與即時流量檢查。',
          },
        ],
      },
      {
        id: 'e2e-scenarios-matrix',
        heading: '分頁 3：劇本 E2E 自動化斷言矩陣與覆蓋率分析',
        paragraphs: [
          '「劇本 E2E」分頁自動讀取專案的 tests/scenarios.yaml（以 omni-cash-transaction 為例共 21 組完整業務情境，涵蓋 A1–A5 繳款主路徑與補償、U1–U3 逾時反查與待查證、B1–B6 取消檢核與鎖控制、C/D/E 驗證拒絕、冪等重放與四眼覆核）。',
          '點擊右上角「全部執行 (21)」即可於數百毫秒內完成全劇本迴歸驗證（支援自動執行前置 setup 步驟），畫面上方即時統計通過／失敗總數、狀態節點覆蓋率（如 51/55 · 93%）與分支覆蓋率；展開任一劇本可逐條核對 HTTP 狀態碼、回應欄位、L1/L2/L3 帳本與開案斷言，點擊「畫布回放」即可直接切回視覺化畫布重播該情境的完整軌跡，並可一鍵匯出 Markdown 或 JSON 測試報告。',
        ],
        figures: [
          {
            src: '/docs/images/11-project-sim-scenarios-e2e.png',
            alt: '專案模擬劇本 E2E 分頁顯示 21 PASS / 0 FAIL 與 93% 節點覆蓋率的自動化斷言矩陣截圖',
            caption:
              '圖 11-3：21 組自動化 E2E 劇本全數通過（21 PASS / 0 FAIL，節點覆蓋率 93%），支援標籤篩選、單筆重跑、畫布回放與 Markdown / JSON 報告匯出。',
          },
        ],
      },
      {
        id: 'state-audit-four-eyes-reconciliation',
        heading: '分頁 4：狀態與稽核帳本、四眼覆核異常工單與對帳 CSV',
        paragraphs: [
          '「狀態與稽核」分頁將交易執行後寫入的所有企業級帳本資料透明化呈現，包含：L1 流程實例清單（含 engineStatus、compensationStatus、correlationId 與耗時）、L2 前置檢核拒絕稽核紀錄、L3 每一步外部呼叫的 Step Journal、進行中業務鎖（Business Lock，例如取消鎖防重入）、維運告警（Ops Alert）與異常工單（Ops Case）。',
          '當流程遭遇回沖失敗或逾時反查未果而自動開立異常工單時，您可直接在介面演練「四眼覆核（Maker-Checker）」流程——由經辦提交處置決議，系統會強制阻斷同一操作員自行核准，必須切換不同覆核員身分方可放行結案。切換至「對帳視圖」則可依據 reconciliation/profiles/*.yaml 比對核心主機與信用卡主機狀態，並一鍵下載標準對帳 CSV 報表。',
        ],
        figures: [
          {
            src: '/docs/images/11-project-sim-audit.png',
            alt: '專案模擬狀態與稽核分頁顯示 L1 實例帳本、L2 拒絕稽核、L3 Step Journal 與異常工單管理截圖',
            caption:
              '圖 11-4：執行劇本後的狀態與稽核帳本總覽，集中檢視所有交易實例、拒絕紀錄、業務鎖、維運告警、四眼覆核異常工單與對帳匯出。',
          },
        ],
      },
      {
        id: 'contract-diagnostics-and-lineage',
        heading: '分頁 5：契約診斷、檔案血緣追蹤與本機 HTTP 實機監聽',
        paragraphs: [
          '「契約診斷」分頁會對整個 Feature 專案進行跨檔案靜態與動態一致性檢查（OpenAPI OperationId 對應、Mock 規則覆蓋、Saga 參考的 ServiceBean 是否已註冊、子狀態機是否完整存在），並提供「雙欄整合 / 全寬檔案與來源 / 資料來源總覽矩陣」三種視圖，精準盤點專案 23 支檔案哪些已於執行期啟用、哪些僅作靜態分析或為輔助檔案。',
          '針對僅有介面定義、尚未撰寫 .mock.js 的自訂 Service Bean，您可在診斷面板直接撰寫 JSON Stub 回傳值立即參與模擬。點擊工具列「本機 Port」則可在 Node.js 伺服器模式中開啟真實本機 HTTP 監聽（預設 Entry Gateway `:8080` 與 External Mock Server `:8091`），讓外部 Postman、curl 或整合測試腳本直接打進瀏覽器同源的專案模擬引擎；點擊「畫布編輯」則可將任一狀態機送回主設計器修改並即時回寫模擬器，無須重新匯入資料夾。',
        ],
        figures: [
          {
            src: '/docs/images/11-project-sim-diagnostics.png',
            alt: '專案模擬契約診斷分頁顯示 0 ERR 0 WARN、已註冊 Bean、檔案樹使用狀態與原始檔預覽截圖',
            caption:
              '圖 11-5：跨檔案契約診斷確認 0 ERR / 0 WARN / 0 INFO，右側可檢視每一支專案檔案的用途血緣與原始內容，並提供「匯出 Spring Boot」快捷入口。',
          },
        ],
        callout: {
          kind: 'tip',
          title: '嚴格模式（Strict）與寬鬆模式（Lenient）設定',
          body: '點擊工作列最右側齒輪圖示可切換 OpenAPI Schema 驗證模式（Strict 嚴格阻擋不合規欄位；Lenient 僅記錄警告便於探索測試），並可隨時點擊「重設狀態」清空 L1/L2/L3 帳本與業務鎖重新演練。',
        },
      },
    ],
  },
  {
    index: '12',
    slug: '12-project-codegen-export',
    category: '純 Java 專案匯出',
    title: '純 Java Spring Boot 專案匯出工作台（基底與 Feature 分離）',
    summary:
      '將驗證完成的 Feature 專案資料夾一鍵轉譯為獨立可編譯、執行的純 Java Spring Boot 3.4 多模組專案（零 Seata 狀態機引擎依賴），採嚴格「共用企業基底＋可插拔 Feature 模組」分離設計、多目標 IR 編譯架構（預留 .NET 9），並內建安全增量合併 Diff 與 JUnit 5 + ArchUnit 自動化測試。',
    readTime: '9 分鐘閱讀',
    keywords: [
      '匯出專案',
      'Spring Boot',
      '純 Java',
      '無狀態機',
      '基底分離',
      'platform-spi',
      'platform-core',
      'app-runtime',
      'Feature 模組',
      'FeatureBlueprintIR',
      '.NET',
      'ASP.NET Core',
      'codegen-manifest',
      'FlowHooks',
      'ArchUnit',
      'JUnit 5',
      'POM 修補',
    ],
    sections: [
      {
        id: 'codegen-architecture-and-isolation',
        heading: '多目標 IR 編譯管線與「基底＋Feature 嚴格分離」設計',
        paragraphs: [
          '在「專案模擬」完成端對端驗證後，許多團隊希望將規格直接落地為標準企業微服務，而無須在生產環境額外維運 Seata Server（TC）與狀態機引擎。點擊專案模擬工作列的「匯出專案」（或契約診斷頁的「匯出 Spring Boot」）即可開啟「專案程式碼匯出工作台」。',
          '編譯器採用語言無關的三段式架構：Front-End 解析 OpenAPI Schema、SpEL AST、Groovy 腳本子集與 Saga 控制流圖（CFG）；Middle-End 產出標準化 FeatureBlueprintIR，將狀態機圖降階為純結構化陳述句（if / else、try / catch、LIFO CompensationScope、Fan-In 私有輔助方法與有界迴圈保護，完全不產生 while/switch 偽狀態機）；Back-End 透過可插拔 Target Plugin 輸出目標技術棧——目前已完整實作 Java Spring Boot 3.4（Java 21 / 17），並已預留 .NET 9 ASP.NET Core（C# 13 / EF Core / xUnit / NetArchTest）架構藍圖。',
        ],
        diagram: {
          id: 'codegen-ir-pipeline',
          title: '語言無關 IR 編譯管線與共用基底／可插拔 Feature 模組分離架構',
          caption:
            '架構圖 12-1：從 FeatureBlueprintIR 降階為純結構化程式碼，物理切分 platform-spi / platform-core / app-runtime 共用基底與 features/feature-<id> 獨立模組，並透過 SHA-256 清單與 POM 標記保障二次匯出安全。',
        },
        table: {
          headers: ['封裝與分離模式', '產出內容', '典型使用情境'],
          rows: [
            ['完整專案（基底 + Feature）', '同時輸出 platform-spi、platform-core、features/feature-<id>、app-runtime、選配 mock-server-app 與根 pom.xml / Docker / CI 檔案。', '首次建立微服務儲存庫，下載解壓即可直接執行 mvn test 與 spring-boot:run。'],
            ['僅匯出 Feature 模組', '僅輸出 features/feature-<id>/ 獨立模組、INTEGRATION.md、掛載腳本與根／app-runtime pom.xml 增量修補區段。', '既有企業基底專案要新增第 2、第 3…N 個新 Feature，或規格更新後僅重出單一模組。'],
            ['僅匯出共用基底骨架', '輸出不含任何特定業務 Feature 的純淨企業平台骨架（platform-spi + platform-core + app-runtime + Flyway V1）。', '由平台架構團隊先行建立標準微服務基底庫，供各業務團隊後續各自掛載 Feature。'],
            ['多 Feature 合併工作區', '共用一套平台基底，同時選擇並打包多個獨立 Feature 模組於同一個 Maven Multi-Module 專案內。', '需要將多個已驗證 Feature 一次組裝成單一領域微服務並驗證跨模組共存。'],
          ],
        },
      },
      {
        id: 'export-studio-readiness',
        heading: '分頁 1：轉換就緒度檢查與技術棧組態',
        paragraphs: [
          '開啟工作台後，左側設定欄可切換目標技術棧（Java Spring Boot 3.4 或檢視 .NET 9 ASP.NET Core 規劃對照）、四種封裝分離模式、Maven 座標（Group ID、Base Package、Artifact ID）、Java 版本（Java 21 LTS / Java 17 LTS）、資料庫方言（PostgreSQL / SQL Server / H2 Local），以及選配開關（包含獨立 Mock Server、包含 JUnit 5 + ArchUnit 測試、包含 Dockerfile / docker-compose）。',
          '右側「轉換就緒與架構」分頁會於匯出前即時執行阻斷與品質診斷：以標竿專案 omni-cash-transaction 為例，顯示 0 阻斷 · 0 警告 · 3 資訊（Groovy ScriptTask 100% 精確轉譯為原生純 Java、自動偵測並適配既有 services/OmniCashBusinessRuleValidator.java 納入編譯、就緒 21 個 JUnit 5 + MockMvc 測試情境），並清楚呈現 6 層架構映射藍圖。',
        ],
        figures: [
          {
            src: '/docs/images/12-codegen-readiness.png',
            alt: '專案程式碼匯出工作台轉換就緒與架構分頁顯示 0 阻斷 0 警告與 6 層架構映射藍圖截圖',
            caption:
              '圖 12-1：轉換就緒與架構分頁確認 omni-cash-transaction 為 0 阻斷、0 警告、零狀態機引擎依賴，並詳列 REST 入口、純 Java 流程、外部主機 API、DTO、既有 Bean 與 JUnit 情境統計。',
          },
        ],
      },
      {
        id: 'export-studio-code-preview',
        heading: '分頁 2：虛擬檔案樹與純 Java 程式碼即時預覽',
        paragraphs: [
          '切換至「程式碼預覽」分頁，可免下載直接在瀏覽器檢視所有生成檔案（完整模式共 97 支檔案、63 支 Java 原始碼），並支援關鍵字篩選與類別頁籤（Feature 模組、platform-spi、platform-core、app-runtime、測試套件、mock-server、根建置、DevOps、文件）。',
          '預覽預設聚焦於主編排服務（例如 OmniCashTransactionOrchestrator.java）：可清楚看到標準 Spring @Service 類別、建構子注入的強型別子流程與外部主機 Client（如 CoreAccountCashDepositClient、CreditCardRepaymentClient）、使用 DefaultCompensationScope 註冊與執行 LIFO 補償，以及已適配的 OmniCashBusinessRuleValidator 與專屬 *FlowHooks.java 擴充點——全程零 Seata 相依、可直接於 IntelliJ IDEA / VS Code 設中斷點除錯。',
        ],
        figures: [
          {
            src: '/docs/images/12-codegen-preview.png',
            alt: '專案程式碼匯出工作台程式碼預覽分頁顯示純 Java OmniCashTransactionOrchestrator.java 原始碼截圖',
            caption:
              '圖 12-2：程式碼預覽預設開啟純 Java 編排核心（OmniCashTransactionOrchestrator.java），清楚呈現標準 Spring @Service 結構化流程與 LIFO CompensationScope，完全不含狀態機引擎。',
          },
        ],
        table: {
          headers: ['產出模組目錄', '職責與關鍵產物', '所有權與更新策略'],
          rows: [
            ['platform-spi/', '平台介面契約（FeatureOrchestrator、CompensationScope、AuditLogService、WorkflowBusinessLockService、OpsAlertService、ExternalApiClient）。', '基底共用，所有 Feature 僅單向依賴此 SPI。'],
            ['platform-core/', '基底實作（ExprOps、RetryExecutor、DefaultCompensationScope、JPA Entities/Repositories、AdminAuditController 四眼覆核與對帳 CSV、Flyway V1）。', '基底共用，升級一次即惠及全部 Feature。'],
            ['features/feature-<id>/', '獨立業務模組：REST Controller、強型別 DTO、外部主機 RestClient、純 Java Orchestrator/Flow、已適配業務 Bean、AutoConfiguration.imports、JUnit 5 + ArchUnit 測試。', '依檔案標記分流：生成核心可安全更新；*FlowHooks.java 與手寫實作永久保留。'],
            ['app-runtime/', '組裝啟動殼層（PlatformApplication.java、application.yml / application-local.yml、透過 @codegen 區段宣告已掛載 Feature 依賴）。', '自動增量修補 POM 區段，不影響既有組態。'],
            ['mock-server-app/（選配）', '獨立 Spring Boot Mock Server，直接載入 _mocks/*.rules.yaml 並支援 SpringEL 規則匹配與 /__mock/chaos 故障注入。', '本機開發與整合測試免連真實外部主機。'],
          ],
        },
      },
      {
        id: 'export-studio-incremental-merge',
        heading: '分頁 3：基底增量合併 Diff、Generation Gap 與防覆寫保護',
        paragraphs: [
          '為了讓團隊能在同一個企業基底專案中持續加入第 2、第 3 個 Feature，或在規格調整後安全重新匯出單一 Feature，系統為每支檔案維護 .codegen-manifest.json（SHA-256 內容雜湊與 ownership 分類：generated-managed / user-scaffold / pom-marked），並在根 pom.xml 與 app-runtime/pom.xml 中嵌入決定性的 <!-- @codegen:feature-modules:start/end --> 與 <!-- @codegen:feature-dependencies:start/end --> 標記區段。',
          '在「基底合併 Diff」分頁中，您可以點擊「模擬掛載至既有基底」即時演練將此 Feature 掛入乾淨基底時的 LCS 精簡差異（如圖 12-3，僅於標記區段內新增單一 <dependency>）；於支援 File System Access API 的本機桌面瀏覽器（Chrome / Edge）中，更可直接點擊「選擇本機目標資料夾」進行實機比對與一鍵安全寫入：系統會自動分類每支檔案為新增（CREATE）、POM 增量掛載（POM_PATCH）、安全更新（SAFE_UPDATE）、保留人工骨架（PRESERVE_SCAFFOLD，例如 *FlowHooks.java 永不覆寫）或人工修改衝突（USER_MODIFIED_CONFLICT，需明確確認才寫入），徹底保護團隊人工客製程式碼與其他既有 Feature。',
        ],
        figures: [
          {
            src: '/docs/images/12-codegen-merge-diff.png',
            alt: '專案程式碼匯出工作台基底合併 Diff 分頁顯示 app-runtime/pom.xml 的 LCS 增量修補差異截圖',
            caption:
              '圖 12-3：基底合併 Diff 分頁顯示模擬掛載至既有基底的完整計畫（+40 新增 · ~2 POM 修補 · 1 保留骨架），右側以 LCS 精簡差異標示 @codegen 標記區段內的無侵入增量掛載。',
          },
        ],
        callout: {
          kind: 'info',
          title: '透過 CLI 腳本掛載至既有基底',
          body: '若您偏好透過 ZIP 下載再手動合入 Git 儲存庫，每次「僅匯出 Feature 模組」亦會隨附 scripts/register-feature.sh（macOS/Linux）與 scripts/register-feature.ps1（Windows PowerShell）自動修補腳本，執行一次即可安全註冊模組與依賴。',
        },
      },
      {
        id: 'export-studio-local-verify',
        heading: '分頁 4：本機 Maven 編譯驗證、ArchUnit 防護與啟動指令',
        paragraphs: [
          '「本機編譯驗證」分頁會透過後端 /api/project-sim/codegen/verify 自動探測伺服器環境是否安裝 JDK 與 Maven：若您於已安裝 Java 17/21 與 Maven 的本機環境（例如 npm run dev 或自架開發機）開啟，即可直接在視窗內點擊「mvn test-compile」或「mvn test」，系統會於隔離暫存沙箱內即時編譯並執行全部 21 組 JUnit 5 端對端情境測試與 ArchUnit 架構邊界測試（強制驗證「零 Seata Saga 套件參照」與「各 Feature 模組互不跨模組引用」）。',
          '若您位於純靜態網站（GitHub Pages）或未預裝 JDK / Maven 的雲端預覽容器中，此分頁會清楚顯示環境探測結果與即貼即用的本機指令，點擊右上角「下載可執行專案 ZIP」解壓後即可於本機一鍵編譯、跑滿全數測試並以 local Profile（內建 H2 資料庫）啟動服務。',
        ],
        figures: [
          {
            src: '/docs/images/12-codegen-local-verify.png',
            alt: '專案程式碼匯出工作台本機編譯驗證分頁顯示工具鏈狀態與本機解壓編譯啟動指令截圖',
            caption:
              '圖 12-4：本機編譯驗證分頁會自動偵測 JDK / Maven 可用狀態；於無 JDK 容器環境中提供一鍵可複製的本機解壓、mvn test 與 spring-boot:run 啟動指令。',
          },
        ],
        codeBlock: {
          language: 'bash',
          title: '下載完整專案 ZIP 後於本機驗證編譯、測試與啟動',
          code: `# 1. 解壓下載的純 Java Spring Boot 多模組專案
unzip omni-cash-transaction-springboot.zip
cd omni-cash-transaction-springboot

# 2. 執行全模組編譯、21 組 JUnit 5 E2E 情境測試與 ArchUnit 隔離驗證
mvn test

# 3. 使用內建 H2 資料庫與本地組態啟動微服務（預設 Port 8080）
mvn -pl app-runtime spring-boot:run -Dspring-boot.run.profiles=local

# 4.（選配）若勾選獨立 Mock Server，於另一終端機啟動外部主機模擬（Port 8091）
mvn -pl mock-server-app spring-boot:run`,
        },
      },
    ],
  },
];

export const PROJECT_SIM_CHAPTERS_EN: DocChapter[] = [
  {
    index: '11',
    slug: '11-project-simulator',
    category: 'Project Simulator',
    title: 'Project Simulator Workbench — Complete Operations Guide',
    summary:
      'Load full Feature project folders in one click and master all 5 workbench tabs (Entry API & Live Flow, External Mock Server & Chaos, 21-Scenario E2E Matrix, State/Audit & Four-Eyes Cases, Contract Diagnostics & File Lineage) plus local live HTTP ports and bidirectional Designer editing.',
    readTime: '9 min read',
    keywords: [
      'Project Simulator',
      'Entry API',
      'Mock Server',
      'SpringEL',
      'Chaos',
      'E2E scenarios',
      'scenarios.yaml',
      'Audit',
      'Four-Eyes',
      'Reconciliation CSV',
      'Contract Diagnostics',
      'File Lineage',
      'Live HTTP Ports',
      'Crash Injection',
    ],
    sections: [
      {
        id: 'project-sim-architecture-overview',
        heading: 'Feature Bundle Discovery & 5-Tab Workbench Architecture',
        paragraphs: [
          'Project Simulator elevates single-machine modeling into end-to-end verification of a complete microservice Feature folder. Open Project Simulator from the top navigation bar to launch the built-in omni-cash-transaction benchmark (1 parent + 2 child Sagas, 2 internal Entry APIs, 6 external host APIs, 6 Mock rule sets, 1 Java validator bean, and 21 E2E scenarios) or load any local Feature directory or .zip bundle.',
          'The loader automatically discovers feature.yaml, specs/internal & external OpenAPI specs, _mocks/*.rules.yaml, statelang/*.saga.yaml, services/*.java|.mock.js, reconciliation profiles, SQL views, and tests/scenarios.yaml—running the complete Entry Gateway, Saga runtime, SpringEL Mock Server, and L1/L2/L3 audit store directly in the browser.',
        ],
        diagram: {
          id: 'project-simulator-architecture',
          title: 'Project Simulator 5-Tab Workbench & Runtime Architecture',
          caption:
            'Diagram 11-1: Auto-discovered Feature bundles execute inside the browser Entry Gateway and Saga runtime alongside the SpringEL Mock Server, L1/L2/L3 ledger, optional local HTTP ports, and one-click Spring Boot export.',
        },
        table: {
          headers: ['Tab / Action', 'Purpose', 'Primary Source Files'],
          rows: [
            ['API & Flow', 'Send Entry API requests (Form/JSON), inject crashes, replay live canvas paths, and inspect the 4-tab debug timeline.', 'specs/internal/*.yaml · statelang/*.saga.yaml'],
            ['Mock Server', 'Inspect external host endpoints, edit SpringEL rules with Dry-Run AST trees, inject Chaos faults, and browse traffic logs.', 'specs/external/*.yaml · _mocks/*.rules.yaml'],
            ['Scenarios E2E', 'Run all scenarios.yaml assertions in one click with node/branch coverage, canvas replay, and Markdown/JSON report export.', 'tests/scenarios.yaml'],
            ['State & Audit', 'Inspect L1 instances, L2 rejection audits, L3 step journals, business locks, ops alerts, Four-Eyes ops cases, and reconciliation CSV.', 'Runtime StateStore · reconciliation/profiles/*.yaml'],
            ['Diagnostics', 'Cross-file OpenAPI/Mock/Saga/Bean contract checks, file usage lineage, and custom JSON Stub overrides for missing beans.', 'All project files & static reference graph'],
            ['Local Ports / Export / Edit Canvas', 'Toggle real :8080 / :8091 HTTP listeners, open Pure Java Spring Boot Export Studio, or edit flows live in the Designer.', 'Active ProjectSession'],
          ],
        },
        tryInDesigner: {
          label: 'Launch Project Simulator Workbench',
          description: 'Switch directly to Project Simulator and load the omni-cash-transaction benchmark',
          view: 'project-simulate',
        },
      },
      {
        id: 'entry-api-and-live-flow',
        heading: 'Tab 1: Entry API, Crash Injection & Live Flow Debug Timeline',
        paragraphs: [
          'The left panel renders schema-driven forms and JSON editors from specs/internal/*.yaml, with quick-fill buttons from scenarios.yaml, automatic business-key rotation, cURL generation, and expandable Header & Crash Injection controls targeting any task across parent and child state machines.',
          'Executing a request highlights the live path directly on the canvas with step badges, playback speed controls, and a 4-tab bottom debug dock (Context Diff, Decisions & SpEL Evaluation, Compensation Stack, External HTTP calls) with instant YAML source jumps.',
        ],
        figures: [
          {
            src: '/docs/images/11-project-sim-entry-flow.png',
            alt: 'Project Simulator Entry API and Flow tab showing live execution trace and debug timeline',
            caption:
              'Figure 11-1: Executing an Entry API request highlights every traversed state (#1–#17) live on canvas while the bottom dock tracks Context diffs, SpEL evaluations, compensation stack, and outbound HTTP calls.',
          },
        ],
      },
      {
        id: 'external-mock-server-and-chaos',
        heading: 'Tab 2: External Mock Server, SpringEL Rules & Chaos Injection',
        paragraphs: [
          'External Mock Server virtualizes every downstream host declared under specs/external/*.yaml with its matching _mocks/*.rules.yaml rule table. Inspect and test SpringEL conditions via Dry-Run AST evaluation trees, inject latency, HTTP 500, or timeout chaos per endpoint, and review complete request/response traffic logs.',
        ],
        figures: [
          {
            src: '/docs/images/11-project-sim-mock-server.png',
            alt: 'Project Simulator Mock Server tab with 6 external host endpoints and SpringEL rule tester',
            caption:
              'Figure 11-2: External Mock Server panel listing all 6 downstream host endpoints, ordered SpringEL rules, Dry-Run tester, and per-endpoint Chaos controls.',
          },
        ],
      },
      {
        id: 'e2e-scenarios-matrix',
        heading: 'Tab 3: Automated E2E Scenarios Matrix & Coverage',
        paragraphs: [
          'Run all 21 benchmark scenarios in tests/scenarios.yaml in one batch—including automatic prerequisite setup steps—to verify happy paths, business rejections, timeout inquiry flows, LIFO rollbacks, cancellation locks, idempotency, and ops-case creation with instant node and branch coverage metrics.',
        ],
        figures: [
          {
            src: '/docs/images/11-project-sim-scenarios-e2e.png',
            alt: 'Project Simulator Scenarios E2E tab showing 21 PASS / 0 FAIL and 93% node coverage',
            caption:
              'Figure 11-3: Full 21/21 passing E2E assertion matrix with 93% node coverage, per-scenario canvas replay, and Markdown/JSON report downloads.',
          },
        ],
      },
      {
        id: 'state-audit-four-eyes-reconciliation',
        heading: 'Tab 4: State & Audit Ledger, Four-Eyes Ops Cases & Recon CSV',
        paragraphs: [
          'Inspect L1 workflow instances, L2 pre-flight rejection audits, L3 step journals, active business locks, ops alerts, and Four-Eyes (Maker-Checker) ops cases where self-approval is strictly blocked. Switch to the Reconciliation view to compare host states and export standard CSV reports.',
        ],
        figures: [
          {
            src: '/docs/images/11-project-sim-audit.png',
            alt: 'Project Simulator State and Audit ledger view',
            caption:
              'Figure 11-4: Unified State & Audit ledger tracking workflow instances, rejections, locks, ops alerts, Four-Eyes exception cases, and reconciliation exports.',
          },
        ],
      },
      {
        id: 'contract-diagnostics-and-lineage',
        heading: 'Tab 5: Contract Diagnostics, File Lineage & Live HTTP Ports',
        paragraphs: [
          'Contract Diagnostics verifies cross-file alignment across OpenAPI specs, Mock rules, Saga references, and service beans, while tracking active vs. auxiliary file lineage across the entire folder. Optional Local HTTP Ports (:8080 Entry Gateway and :8091 Mock Server) expose live endpoints for curl or Postman, and Edit in Canvas syncs visual edits back into the active simulator session.',
        ],
        figures: [
          {
            src: '/docs/images/11-project-sim-diagnostics.png',
            alt: 'Project Simulator Contract Diagnostics showing 0 errors and file lineage tree',
            caption:
              'Figure 11-5: Cross-file Contract Diagnostics confirming 0 errors / 0 warnings, complete file lineage tree, and a direct Export Spring Boot shortcut.',
          },
        ],
      },
    ],
  },
  {
    index: '12',
    slug: '12-project-codegen-export',
    category: 'Pure Java Export',
    title: 'Pure Java Spring Boot Export Studio (Base + Feature Split)',
    summary:
      'Compile any validated Feature folder into a standalone, runnable Pure Java Spring Boot 3.4 multi-module project with zero Seata state-machine dependencies, strict Platform Base vs. Feature Module isolation, a language-agnostic IR ready for .NET 9, safe incremental merge diffs, and JUnit 5 + ArchUnit suites.',
    readTime: '8 min read',
    keywords: [
      'Export Studio',
      'Spring Boot',
      'Pure Java',
      'Zero State Machine',
      'Platform Base',
      'platform-spi',
      'platform-core',
      'app-runtime',
      'FeatureBlueprintIR',
      '.NET 9',
      'ASP.NET Core',
      'codegen-manifest',
      'FlowHooks',
      'ArchUnit',
      'JUnit 5',
    ],
    sections: [
      {
        id: 'codegen-architecture-and-isolation',
        heading: 'Multi-Target IR Pipeline & Strict Base vs. Feature Isolation',
        paragraphs: [
          'Click Export Project in the Project Simulator ribbon (or Export Spring Boot in Diagnostics) to open Project Export Studio. A language-agnostic compiler front-end analyzes OpenAPI schemas, SpEL ASTs, Groovy script subsets, and Saga CFGs into FeatureBlueprintIR, lowering workflows into clean, structured Java control flow and LIFO CompensationScope stacks with zero Seata Saga runtime or while/switch pseudo-state-machines.',
          'Target plugins emit idiomatic multi-module code—shipping Java Spring Boot 3.4 (Java 21/17) today alongside a .NET 9 ASP.NET Core parity blueprint—while physically isolating shared platform modules (platform-spi, platform-core, app-runtime) from pluggable Feature modules (features/feature-<id>) wired via Spring Boot AutoConfiguration.imports.',
        ],
        diagram: {
          id: 'codegen-ir-pipeline',
          title: 'Multi-Target IR Compiler & Base vs. Feature Split Architecture',
          caption:
            'Diagram 12-1: Language-agnostic FeatureBlueprintIR lowers into pure Java Spring Boot modules with strict Base/Feature boundaries, SHA-256 manifest tracking, and deterministic POM merge markers.',
        },
        table: {
          headers: ['Packaging Mode', 'Output Contents', 'Best For'],
          rows: [
            ['Full Project (Base + Feature)', 'Emits platform-spi, platform-core, features/feature-<id>, app-runtime, optional mock-server-app, Docker, and root pom.xml.', 'Bootstrapping a new standalone repository ready for mvn test and spring-boot:run.'],
            ['Feature Module Only', 'Emits features/feature-<id>/, INTEGRATION.md, registration scripts, and marked POM patches for an existing base.', 'Adding a 2nd, 3rd, or Nth Feature to an existing shared platform repository.'],
            ['Platform Base Only', 'Emits clean platform-spi + platform-core + app-runtime + Flyway V1 with zero feature-specific code.', 'Platform engineering teams initializing a reusable corporate microservice foundation.'],
            ['Multi-Feature Workspace', 'Bundles one shared platform base with multiple independent Feature modules in a single Maven build.', 'Composing several validated Features into one cohesive domain service.'],
          ],
        },
      },
      {
        id: 'export-studio-readiness',
        heading: 'Tab 1: Pre-Export Readiness & Architecture Blueprint',
        paragraphs: [
          'Configure target stack, packaging mode, Maven coordinates (Group ID, Base Package, Artifact ID), Java LTS version, database dialect (PostgreSQL / SQL Server / H2), and optional Mock Server / JUnit / Docker toggles in the left sidebar. The Readiness tab validates blockers, Groovy transpilation fidelity, existing Java Bean adaptation, and E2E test readiness—reporting 0 blockers and 0 warnings on omni-cash-transaction.',
        ],
        figures: [
          {
            src: '/docs/images/12-codegen-readiness.png',
            alt: 'Project Export Studio Readiness tab reporting 0 blockers and 0 warnings',
            caption:
              'Figure 12-1: Pre-Export Readiness report confirming 0 blockers, 0 warnings, exact Groovy-to-Java transpilation, existing Java validator reuse, and 21 JUnit 5 scenarios.',
          },
        ],
      },
      {
        id: 'export-studio-code-preview',
        heading: 'Tab 2: Virtual File Tree & Pure Java Source Preview',
        paragraphs: [
          'Inspect every generated file in-browser before downloading—filtered by module category (Feature Module, platform-spi, platform-core, app-runtime, Tests, Mock Server, Build, DevOps). The preview opens directly to the primary pure Java orchestrator (e.g., OmniCashTransactionOrchestrator.java) demonstrating typed host clients, LIFO DefaultCompensationScope, adapted business beans, and Generation Gap *FlowHooks.java.',
        ],
        figures: [
          {
            src: '/docs/images/12-codegen-preview.png',
            alt: 'Project Export Studio Code Preview displaying OmniCashTransactionOrchestrator.java',
            caption:
              'Figure 12-2: In-browser Code Preview showcasing idiomatic Spring @Service orchestration with zero Seata imports.',
          },
        ],
      },
      {
        id: 'export-studio-incremental-merge',
        heading: 'Tab 3: Incremental Base Merge Diff & Overwrite Protection',
        paragraphs: [
          'Every export maintains .codegen-manifest.json with SHA-256 digests and ownership tiers (generated-managed, user-scaffold, pom-marked) alongside deterministic @codegen XML markers in root and app-runtime POMs. Preview a simulated base mount in any browser or select a local project directory via the File System Access API to safely apply CREATE, POM_PATCH, SAFE_UPDATE, and PRESERVE_SCAFFOLD actions without overwriting hand-edited hooks or sibling Features.',
        ],
        figures: [
          {
            src: '/docs/images/12-codegen-merge-diff.png',
            alt: 'Project Export Studio Base Merge Diff tab showing compact LCS diff for app-runtime/pom.xml',
            caption:
              'Figure 12-3: Incremental Base Merge Diff illustrating a clean LCS patch inserting only the new Feature dependency inside @codegen markers while preserving scaffold hooks.',
          },
        ],
      },
      {
        id: 'export-studio-local-verify',
        heading: 'Tab 4: Local Maven Verification, ArchUnit & Run Commands',
        paragraphs: [
          'When running on a local machine with JDK 17/21 and Maven installed, the Local Verify tab runs sandboxed mvn test-compile and mvn test directly—executing all generated JUnit 5 + MockMvc E2E scenarios plus ArchUnit isolation checks (verifying zero Seata references and zero cross-Feature imports). In static or JDK-free preview containers, it provides ready-to-run local unzip, test, and startup commands.',
        ],
        figures: [
          {
            src: '/docs/images/12-codegen-local-verify.png',
            alt: 'Project Export Studio Local Verify tab displaying toolchain detection and local Maven commands',
            caption:
              'Figure 12-4: Local Maven Verify tab showing automatic JDK/Maven detection and copy-ready local build, test, and startup commands.',
          },
        ],
        codeBlock: {
          language: 'bash',
          title: 'Local Build, Test & Run Commands After Downloading ZIP',
          code: `unzip omni-cash-transaction-springboot.zip
cd omni-cash-transaction-springboot
mvn test
mvn -pl app-runtime spring-boot:run -Dspring-boot.run.profiles=local`,
        },
      },
    ],
  },
];
