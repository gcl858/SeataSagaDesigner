# 12. 純 Java Spring Boot 專案匯出工作台（基底與 Feature 分離）

> 將驗證完成的 Feature 專案資料夾一鍵轉譯為獨立可編譯、生產就緒的純 Java Spring Boot 3.4 多模組專案（零 Seata 狀態機引擎依賴），採嚴格「共用企業基底＋可插拔 Feature 模組」分離設計、多目標 IR 編譯架構（預留 .NET 9），內建團隊組態範本、節點程式碼追蹤、安全增量合併與補丁 ZIP 匯出，以及即時離線靜態稽核與 JUnit 5 + ArchUnit 自動化測試。

**分類**：純 Java 專案匯出 · **閱讀時間**：11 分鐘閱讀

## 多目標 IR 編譯管線與「基底＋Feature 嚴格分離」設計

在「專案模擬」完成端對端驗證後，許多團隊希望將規格直接落地為標準企業微服務，而無須在生產環境額外維運 Seata Server（TC）與狀態機引擎。點擊專案模擬工作列的「匯出專案」（或契約診斷頁的「匯出 Spring Boot」）即可開啟「專案程式碼匯出工作台」。

編譯器採用語言無關的三段式架構：Front-End 解析 OpenAPI Schema、SpEL AST、Groovy 腳本子集與 Saga 控制流圖（CFG）；Middle-End 產出標準化 FeatureBlueprintIR，將狀態機圖降階為純結構化陳述句（`if` / `else`、`try` / `catch`、LIFO `CompensationScope`、Fan-In 私有輔助方法與有界迴圈保護，完全不產生 `while`/`switch` 偽狀態機），並記錄每個 Saga 節點精確的原始碼行號區間；Back-End 透過可插拔 Target Plugin 輸出目標技術棧——目前已完整實作 Java Spring Boot 3.4（Java 21 / 17），並於左側設定欄保留 .NET 9 ASP.NET Core（C# 13 / EF Core / xUnit / NetArchTest）架構藍圖對照。

### 語言無關 IR 編譯管線與共用基底／可插拔 Feature 模組分離架構

*架構圖 12-1：從 FeatureBlueprintIR 降階為純結構化程式碼，物理切分 platform-spi / platform-core / app-runtime 共用基底與 features/feature-<id> 獨立模組，並透過 SHA-256 清單增量合併與 POM 標記保障二次匯出安全。*

| 封裝與分離模式 | 產出內容 | 典型使用情境 |
| --- | --- | --- |
| 完整專案（基底 + Feature） | 同時輸出 platform-spi、platform-core、features/feature-<id>、app-runtime、選配 mock-server-app、Maven Wrapper、GitHub Actions CI 與 Dockerfile / docker-compose。 | 首次建立微服務儲存庫，下載解壓後直接以 `./mvnw test` 與 `spring-boot:run` 驗證啟動。 |
| 僅匯出 Feature 模組 | 僅輸出 features/feature-<id>/ 獨立模組、INTEGRATION.md、掛載腳本與根／app-runtime pom.xml 增量修補區段。 | 既有企業基底專案要新增第 2、第 3…N 個新 Feature，或規格更新後僅重出單一模組。 |
| 僅匯出共用基底骨架 | 輸出不含任何特定業務 Feature 的純淨企業平台骨架（platform-spi + platform-core + app-runtime + Flyway V1）。 | 由平台架構團隊先行建立標準微服務基底庫，供各業務團隊後續各自掛載 Feature。 |
| 多 Feature 合併工作區 | 共用一套平台基底，同時選擇並打包多個獨立 Feature 模組於同一個 Maven Multi-Module 專案內。 | 需要將多個已驗證 Feature 一次組裝成單一領域微服務並驗證跨模組共存。 |

## 工作台版面與企業級產碼組態

開啟工作台後，頂部工具列支援 **全螢幕切換** 與 **左側設定欄摺疊**，讓程式碼審查與並排 Diff 檢視擁有最大化視野。左側設定欄包含：

- **團隊組態範本（Team Presets）**：內建 4 套企業情境範本（「標準企業微服務」、「本機快速驗證」、「純 Feature 增量交付包」、「Java 17 傳統 POJO + Builder 規範」），並支援將目前組態儲存為自訂團隊範本（持久化於 `localStorage`）以及透過 JSON 匯入／匯出在團隊間共享。
- **目標技術棧與即時座標驗證**：可選擇 Java Spring Boot 3.4（或檢視 .NET 9 ASP.NET Core 規劃對照），並即時驗證 Group ID、Base Package（拒絕連字號與 Java 保留字）、Artifact ID 與專案版本；若座標無效將明確提示並阻擋異常匯出。
- **DTO 風格切換**：支援現代不可變 **Java Record** 與經典 **POJO + Fluent Builder** 兩種模式，均完整生成 OpenAPI `@Schema`、級聯 `@Valid` 與數值驗證註解（`@Min` / `@Max` / `@DecimalMin` / `@DecimalMax`）。
- **企業生產就緒與開發體驗開關**：
  - **可觀測性與 OpenAPI 分組**：產出 `OpenApiConfig.java`（依 Feature 與 `platform-admin` 分組 Swagger）、`PlatformMetricsRecorder.java`（Micrometer 指標紀錄器）、Actuator K8s `liveness`/`readiness` 探針、Prometheus 與 OpenTelemetry OTLP 追蹤組態，以及具逾時控制與 `X-Correlation-Id` 傳遞的 `RestClient.Builder`。
  - **結構化日誌與 MDC**：產出 `logback-spring.xml`、Spring Boot 3.4 原生 `logging.structured.format.console: ecs`（於 `application-prod.yml`），並在流程入口自動注入 `workflowId`、`businessKey` 與 `executionId` 至 MDC。
  - **Maven Wrapper（`./mvnw` / `mvnw.cmd`）**：開箱即用免手動安裝特定 Maven 版本，搭配 `.mvn/wrapper/maven-wrapper.properties`。
  - **GitHub Actions CI（`.github/workflows/ci.yml`）** 與 **非 root 加固 Dockerfile**：自動設定 Maven 快取、JUnit 5 / ArchUnit 測試與容器 `HEALTHCHECK`。

## 分頁 1：轉換就緒度檢查與企業就緒總覽

右側「轉換就緒與架構」分頁會於匯出前即時執行阻斷與品質診斷：以標竿專案 `omni-cash-transaction` 為例，顯示 0 阻斷 · 0 警告 · 3 資訊（Groovy ScriptTask 100% 精確轉譯為原生純 Java、自動偵測並適配既有 `services/OmniCashBusinessRuleValidator.java` 納入編譯、就緒 21 個 JUnit 5 + MockMvc 測試情境），上方同時顯示企業生產就緒項目清單，每一筆診斷與架構產物均可一鍵跳轉至「程式碼預覽」對應檔案。

![專案程式碼匯出工作台轉換就緒與架構分頁顯示 0 阻斷 0 警告與 6 層架構映射藍圖截圖](../public/docs/images/12-codegen-readiness.png)

*圖 12-1：轉換就緒與架構分頁確認 omni-cash-transaction 為 0 阻斷、0 警告、零狀態機引擎依賴，並詳列 REST 入口、純 Java 流程、外部主機 API、DTO、既有 Bean 與 JUnit 情境統計。*

## 分頁 2：階層檔案樹、語法高亮與 Saga 節點程式碼追蹤

切換至「程式碼預覽」分頁，可免下載直接在瀏覽器檢視所有生成檔案，並提供：

- **可摺疊階層目錄樹／類別分組雙視圖**：自動壓縮單一子目錄路徑（如 `src/main/java/com/example/...`），支援全部展開／收合與單檔獨立下載。
- **路徑與全文內容檢索**：可即時切換依檔名篩選或全文程式碼搜尋並顯示每檔命中次數。
- **無依賴安全語法高亮**：針對 Java、XML、YAML、SQL、JSON、Dockerfile、Shell 與 Markdown 提供深淺主題高對比語法著色。
- **Saga 節點 → Java 程式碼追蹤（Node Traceability）**：切換左側至「節點追蹤」清單，點選任一 Saga 狀態節點（ServiceTask、ScriptTask、Choice、SubStateMachine、Fail 等），右側將自動開啟對應的 Orchestrator 或子流程類別，平滑捲動至該節點轉譯區段並反白標註精確行號範圍。

![專案程式碼匯出工作台程式碼預覽分頁顯示純 Java OmniCashTransactionOrchestrator.java 原始碼截圖](../public/docs/images/12-codegen-preview.png)

*圖 12-2：程式碼預覽預設開啟純 Java 編排核心（OmniCashTransactionOrchestrator.java），清楚呈現標準 Spring @Service 結構化流程與 LIFO CompensationScope，完全不含狀態機引擎。*

| 產出模組目錄 | 職責與關鍵產物 | 所有權與更新策略 |
| --- | --- | --- |
| `platform-spi/` | 平台介面契約（`FeatureOrchestrator`、`CompensationScope`、`AuditLogService`、`WorkflowBusinessLockService`、`OpsAlertService`、`ExternalApiClient`）。 | 基底共用，所有 Feature 僅單向依賴此 SPI。 |
| `platform-core/` | 基底實作（`ExprOps`、`RetryExecutor`、`DefaultCompensationScope`、`PlatformMetricsRecorder`、`OpenApiConfig`、JPA Entities/Repositories、`AdminAuditController` 四眼覆核與對帳 CSV、Flyway V1、`RestClient` 逾時與 Correlation 攔截器）。 | 基底共用，升級一次即惠及全部 Feature。 |
| `features/feature-<id>/` | 獨立業務模組：REST Controller、強型別 DTO（Record 或 POJO Builder）、外部主機 RestClient、純 Java Orchestrator/Flow（含 MDC 追蹤）、已適配業務 Bean、`AutoConfiguration.imports`、JUnit 5 + ArchUnit 測試。 | 依檔案標記分流：生成核心可安全更新；`*FlowHooks.java` 與手寫實作永久保留。 |
| `app-runtime/` | 組裝啟動殼層（`PlatformApplication.java`、`application.yml` / `application-local.yml` / `application-prod.yml`、`logback-spring.xml`、透過 `@codegen` 區段宣告已掛載 Feature 依賴）。 | 自動增量修補 POM 區段，不影響既有組態。 |
| `mock-server-app/`（選配） | 獨立 Spring Boot Mock Server，直接載入 `_mocks/*.rules.yaml` 並支援 SpringEL 規則匹配與 `/__mock/chaos` 故障注入。 | 本機開發與整合測試免連真實外部主機。 |

## 分頁 3：基底增量合併 Diff、Manifest 跨模組保留與補丁 ZIP

為了讓團隊能在同一個企業基底專案中持續加入第 2、第 3 個 Feature，或在規格調整後安全重新匯出單一 Feature，系統為每支檔案維護 `.codegen-manifest.json`（SHA-256 內容雜湊與 `ownership` 分類），並在根 `pom.xml` 與 `app-runtime/pom.xml` 中嵌入決定性的 `<!-- @codegen:feature-modules:start/end -->` 與 `<!-- @codegen:feature-dependencies:start/end -->` 標記區段。

在「基底合併 Diff」分頁中，支援以下進階合併與衝突解決能力：

- **跨模組 Manifest 增量合併（`MANIFEST_MERGE`）**：掛載新 Feature 時，自動合併 `.codegen-manifest.json` 並保留既有已安裝的其他 Feature 紀錄與 SHA-256 雜湊基準，避免二次匯出後失去衝突偵測能力。
- **逐檔衝突裁決（Per-File Conflict Resolution）**：遇到 `USER_MODIFIED_CONFLICT` 檔案時，可逐檔選擇「保留本機版本（Keep Local）」或「套用新生成版本（Use Generated）」，亦支援一鍵全部保留或全部套用。
- **Unified／Side-by-Side（並排）Diff 檢視與動作篩選**：可依動作類型（新增、POM 修補、清單合併、安全更新、衝突、保留骨架）快速過濾並切換並排對照檢視。
- **離線補丁包匯出（Download Patch ZIP）**：即使在無 File System Access API 的瀏覽器（如 Firefox / Safari）或雲端環境，也可一鍵下載僅包含實際變更檔、POM 修補結果、合併後 Manifest 與已核准覆蓋衝突檔的增量 Patch ZIP。

![專案程式碼匯出工作台基底合併 Diff 分頁顯示 app-runtime/pom.xml 的 LCS 增量修補差異截圖](../public/docs/images/12-codegen-merge-diff.png)

*圖 12-3：基底合併 Diff 分頁顯示模擬掛載至既有基底的完整計畫，支援 Unified / Split 並排差異、跨模組 Manifest 合併、逐檔衝突裁決與 Patch ZIP 匯出。*

> **透過 CLI 腳本掛載至既有基底**
> 若您偏好透過 ZIP 下載再手動合入 Git 儲存庫，每次「僅匯出 Feature 模組」亦會隨附 `scripts/register-feature.sh`（macOS/Linux）與 `scripts/register-feature.ps1`（Windows PowerShell）自動修補腳本，執行一次即可安全註冊模組與依賴。

## 分頁 4：即時離線靜態稽核、本機 Maven 編譯驗證與結構化報告

「驗證與診斷」分頁結合兩層驗證機制，確保無論本機是否安裝 JDK 皆能獲得即時品質回饋：

1. **即時離線靜態稽核（Instant Offline Static Audit，免 JDK）**：自動執行 6 項決定性檢查——Java 詞法與括號閉合、Java `package` 與目錄一致性、零 Seata 狀態機引擎依賴、Maven POM 與 `@codegen` 標記完整性、路徑唯一性與 `AutoConfiguration.imports` 對應、以及企業生產就緒產物檢核。任一項目皆可一鍵跳轉至對應原始碼位置。
2. **本機沙箱 Maven 驗證與結構化報告**：透過 `/api/project-sim/codegen/verify` 自動探測本機 JDK 與 Maven，執行 `mvn test-compile` 或 `mvn test` 後自動解析出 Reactor 各模組狀態、Surefire 測試統計卡片，以及可點擊直接跳轉至對應檔案行號的 `javac` 編譯錯誤清單；若環境無 JDK，亦提供一鍵複製的 `./mvnw` 編譯與啟動指令。

![專案程式碼匯出工作台本機編譯驗證分頁顯示工具鏈狀態與本機解壓編譯啟動指令截圖](../public/docs/images/12-codegen-local-verify.png)

*圖 12-4：本機編譯驗證分頁同時提供免 JDK 的 6 項即時離線靜態稽核、工具鏈狀態探測、結構化 Maven 測試報告與一鍵複製的本機執行指令。*

**下載完整專案 ZIP 後於本機驗證編譯、測試與啟動**

```bash
# 1. 解壓下載的純 Java Spring Boot 多模組專案
unzip omni-cash-transaction-springboot.zip
cd omni-cash-transaction-springboot

# 2. 使用內建 Maven Wrapper 執行全模組編譯、21 組 JUnit 5 E2E 情境測試與 ArchUnit 隔離驗證
chmod +x mvnw
./mvnw test

# 3. 使用內建 H2 資料庫與本地組態啟動微服務（預設 Port 8080，Swagger UI 於 /swagger-ui.html）
./mvnw -pl app-runtime spring-boot:run -Dspring-boot.run.profiles=local

# 4.（選配）若勾選獨立 Mock Server，於另一終端機啟動外部主機模擬（Port 8091）
./mvnw -pl mock-server-app spring-boot:run
```
