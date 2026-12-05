# 09. Seata STATE_LANG 規格、側車座標 Schema 與部署設定

> Apache Seata Saga STATE_LANG JSON／YAML 核心欄位總表、SEATA_SAGA_LAYOUT 側車座標檔規格、Input/Output 與 SpEL 表達式速查，以及伺服器環境變數與 GitHub Pages 部署指南。

**分類**：規格與部署 · **閱讀時間**：5 分鐘閱讀

## Seata STATE_LANG 頂層與任務欄位規格總表

以下彙整本設計器完整支援並可於 JSON 與 YAML 之間雙向無損序列化的 Apache Seata Saga 核心欄位：

| 欄位名稱 | 層級 | 型別 | 說明 |
| --- | --- | --- | --- |
| Name | 頂層 | string | 狀態機全域唯一識別名稱，亦作為 SubStateMachine 呼叫時的參照鍵。 |
| StartState | 頂層 | string | 流程啟動後第一個執行的 State 名稱。 |
| Version | 頂層 | string | 狀態機語意版本號（例如 0.0.1 或 1.2.0）。 |
| Type | 頂層 | string | 固定為 STATE_LANG，代表 Apache Seata 狀態語言規範。 |
| Persist | 頂層 | boolean | 是否將狀態機執行與補償日誌持久化至 Seata Server 資料庫。 |
| ServiceName / ServiceMethod | ServiceTask | string | 目標 SpringBean、Dubbo 或 SofaRPC 服務名稱與方法簽章。 |
| CompensateState | Task / SubMachine | string | 對應補償狀態名稱，該目標節點須設定 IsForCompensation: true。 |
| Input / Output | Task / SubMachine | array / object | 從上下文提取參數（$.[key]）與寫回執行結果（$.#root）的映射規則。 |
| Status | ServiceTask | object | 依據回傳值或例外動態判定 SU（成功）、FA（失敗）或 UN（未知）。 |
| Catch / Retry | Task / SubMachine | array | 定義例外類別捕獲轉移目標（Next）與指數退避重試策略（IntervalSeconds、MaxAttempts、BackoffRate）。 |
| style.bounds / style.sourceAnchor | 側車座標 / 相容模式 | object | 預設獨立儲存至 *.layout.yaml / *.layout.json（不污染純 Seata 定義檔）；僅於「相容單檔」模式內嵌於各 State 與 Catch 項目中。 |

## 畫布座標側車檔規格（SEATA_SAGA_LAYOUT）

拆分雙檔模式產出的 *.layout.yaml / *.layout.json 採用獨立明確的結構化 Schema。重新匯入時會自動與同名狀態機配對組合；若有新增節點則僅對缺座標節點補算安全位置，已刪除的過期節點座標則會自動忽略。

| 側車欄位 | 型別 | 說明 |
| --- | --- | --- |
| SchemaVersion | string | 固定為 "1.0"，標示側車座標檔格式版本。 |
| Type | string | 固定為 SEATA_SAGA_LAYOUT，供批次匯入器自動辨識並配對側車檔。 |
| StateMachineName | string | 對應主狀態機的 Name，作為跨格式配對與多檔批次組合的主要依據。 |
| Start.bounds | object | StartState 起始圓形節點的畫布座標與尺寸（x、y、width、height）。 |
| States.<StateName>.bounds | object | 各狀態節點在畫布上的座標與尺寸。 |
| States.<StateName>.edges.<Target>.sourceAnchor | object | 手動釘選之 Catch 例外連線邊界錨點（side: top\|right\|bottom\|left，ratio: 0.05–0.95）。 |

## Input / Output 與 Choice 表達式速查

在 Apache Seata Saga 執行引擎與本設計器的內建模擬器中，常用的上下文參數映射與 SpEL 條件運算語法如下：

**常用參數映射與條件判斷語法**

```yaml
# Input：從流程上下文（Context）擷取欄位傳入服務方法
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
Default: Fail
```

## Feature 專案資料夾標準結構（專案模擬與 Spring Boot 匯出）

欲將完整微服務 Feature 載入「專案模擬」並一鍵匯出為純 Java Spring Boot 多模組專案，建議遵循以下標準目錄約定（以內建標竿 examples/features/omni-cash-transaction/ 為範例）：

| 目錄 / 檔案路徑 | 必要程度 | 用途與在匯出專案中的角色 |
| --- | --- | --- |
| feature.yaml | 建議提供 | 宣告 Feature ID、版本、入口 API 映射、業務鍵策略與子流程元資料。 |
| specs/internal/*.yaml | 必要 | 定義對外暴露的 OpenAPI 3 入口 API（供 Entry Gateway 表單與 Spring REST Controller / DTO 生成）。 |
| specs/external/*.yaml | 選填 | 定義下游外部主機 OpenAPI 3 規格（供外部 Mock Server 與強型別 RestClient 生成）。 |
| specs/external/_mocks/*.rules.yaml | 選填 | 宣告各外部主機的 SpringEL 條件回應規則（同時驅動瀏覽器 Mock 與選配 mock-server-app）。 |
| statelang/*.saga.yaml | 必要 | 設計期與模擬期的 Seata Saga 父／子流程定義（轉譯器降階為純 Java @Service 編排，不依賴狀態機引擎）。 |
| services/*.java / *.mock.js | 選填 | 自訂業務規則驗證器：.mock.js 供瀏覽器沙箱模擬；.java 於匯出時自動適配 package 與 SPI 納入編譯。 |
| reconciliation/profiles/*.yaml & db/*.sql | 選填 | 對帳設定檔與資料庫 View 腳本（保留原相對目錄匯出至 Feature 資源目錄）。 |
| tests/scenarios.yaml | 建議提供 | 自動化 E2E 劇本與斷言（於模擬器批次跑測，並自動轉譯為 JUnit 5 + MockMvc 整合測試）。 |

## 伺服器環境變數與 GitHub Pages 部署設定

自架 Next.js 伺服器啟用 MiniMax AI 語意排版，或透過 GitHub Actions 建置 GitHub Pages 靜態網站時，請依下表設定伺服器端環境變數（所有金鑰僅存於伺服器端，絕不暴露至瀏覽器）：

| 環境變數 | 用途 | 預設值 / 說明 |
| --- | --- | --- |
| MINIMAX_API_KEY | MiniMax AI 排版驗證金鑰 | 選填；設定後啟用 /api/saga/ai-layout（未設定時仍可使用完整本機自動排版）。 |
| MINIMAX_BASE_URL | MiniMax API 端點位址 | 預設 https://api.minimax.io/v1（僅允許白名單 HTTPS 主機，防止 SSRF）。 |
| MINIMAX_MODEL | AI 排版預設模型 | 預設 MiniMax-M3.1-Flash，亦支援 MiniMax-M3 與 MiniMax-M2.5。 |
| BUILD_TARGET | Next.js 靜態輸出目標 | 設為 github-pages 或 vscode-extension 時啟用靜態匯出（output: export）。 |
| GITHUB_PAGES_BASE_PATH | 子路徑部署前綴 | 例如 /seata-saga-designer，供靜態路由與圖片自動套用 basePath。 |
