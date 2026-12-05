# 12. 純 Java Spring Boot 專案匯出工作台（基底與 Feature 分離）

> 將驗證完成的 Feature 專案資料夾一鍵轉譯為獨立可編譯、執行的純 Java Spring Boot 3.4 多模組專案（零 Seata 狀態機引擎依賴），採嚴格「共用企業基底＋可插拔 Feature 模組」分離設計、多目標 IR 編譯架構（預留 .NET 9），並內建安全增量合併 Diff 與 JUnit 5 + ArchUnit 自動化測試。

**分類**：純 Java 專案匯出 · **閱讀時間**：9 分鐘閱讀

## 多目標 IR 編譯管線與「基底＋Feature 嚴格分離」設計

在「專案模擬」完成端對端驗證後，許多團隊希望將規格直接落地為標準企業微服務，而無須在生產環境額外維運 Seata Server（TC）與狀態機引擎。點擊專案模擬工作列的「匯出專案」（或契約診斷頁的「匯出 Spring Boot」）即可開啟「專案程式碼匯出工作台」。

編譯器採用語言無關的三段式架構：Front-End 解析 OpenAPI Schema、SpEL AST、Groovy 腳本子集與 Saga 控制流圖（CFG）；Middle-End 產出標準化 FeatureBlueprintIR，將狀態機圖降階為純結構化陳述句（if / else、try / catch、LIFO CompensationScope、Fan-In 私有輔助方法與有界迴圈保護，完全不產生 while/switch 偽狀態機）；Back-End 透過可插拔 Target Plugin 輸出目標技術棧——目前已完整實作 Java Spring Boot 3.4（Java 21 / 17），並已預留 .NET 9 ASP.NET Core（C# 13 / EF Core / xUnit / NetArchTest）架構藍圖。

### 語言無關 IR 編譯管線與共用基底／可插拔 Feature 模組分離架構

*架構圖 12-1：從 FeatureBlueprintIR 降階為純結構化程式碼，物理切分 platform-spi / platform-core / app-runtime 共用基底與 features/feature-<id> 獨立模組，並透過 SHA-256 清單與 POM 標記保障二次匯出安全。*

| 封裝與分離模式 | 產出內容 | 典型使用情境 |
| --- | --- | --- |
| 完整專案（基底 + Feature） | 同時輸出 platform-spi、platform-core、features/feature-<id>、app-runtime、選配 mock-server-app 與根 pom.xml / Docker / CI 檔案。 | 首次建立微服務儲存庫，下載解壓即可直接執行 mvn test 與 spring-boot:run。 |
| 僅匯出 Feature 模組 | 僅輸出 features/feature-<id>/ 獨立模組、INTEGRATION.md、掛載腳本與根／app-runtime pom.xml 增量修補區段。 | 既有企業基底專案要新增第 2、第 3…N 個新 Feature，或規格更新後僅重出單一模組。 |
| 僅匯出共用基底骨架 | 輸出不含任何特定業務 Feature 的純淨企業平台骨架（platform-spi + platform-core + app-runtime + Flyway V1）。 | 由平台架構團隊先行建立標準微服務基底庫，供各業務團隊後續各自掛載 Feature。 |
| 多 Feature 合併工作區 | 共用一套平台基底，同時選擇並打包多個獨立 Feature 模組於同一個 Maven Multi-Module 專案內。 | 需要將多個已驗證 Feature 一次組裝成單一領域微服務並驗證跨模組共存。 |

## 分頁 1：轉換就緒度檢查與技術棧組態

開啟工作台後，左側設定欄可切換目標技術棧（Java Spring Boot 3.4 或檢視 .NET 9 ASP.NET Core 規劃對照）、四種封裝分離模式、Maven 座標（Group ID、Base Package、Artifact ID）、Java 版本（Java 21 LTS / Java 17 LTS）、資料庫方言（PostgreSQL / SQL Server / H2 Local），以及選配開關（包含獨立 Mock Server、包含 JUnit 5 + ArchUnit 測試、包含 Dockerfile / docker-compose）。

右側「轉換就緒與架構」分頁會於匯出前即時執行阻斷與品質診斷：以標竿專案 omni-cash-transaction 為例，顯示 0 阻斷 · 0 警告 · 3 資訊（Groovy ScriptTask 100% 精確轉譯為原生純 Java、自動偵測並適配既有 services/OmniCashBusinessRuleValidator.java 納入編譯、就緒 21 個 JUnit 5 + MockMvc 測試情境），並清楚呈現 6 層架構映射藍圖。

![專案程式碼匯出工作台轉換就緒與架構分頁顯示 0 阻斷 0 警告與 6 層架構映射藍圖截圖](../public/docs/images/12-codegen-readiness.png)

*圖 12-1：轉換就緒與架構分頁確認 omni-cash-transaction 為 0 阻斷、0 警告、零狀態機引擎依賴，並詳列 REST 入口、純 Java 流程、外部主機 API、DTO、既有 Bean 與 JUnit 情境統計。*

## 分頁 2：虛擬檔案樹與純 Java 程式碼即時預覽

切換至「程式碼預覽」分頁，可免下載直接在瀏覽器檢視所有生成檔案（完整模式共 97 支檔案、63 支 Java 原始碼），並支援關鍵字篩選與類別頁籤（Feature 模組、platform-spi、platform-core、app-runtime、測試套件、mock-server、根建置、DevOps、文件）。

預覽預設聚焦於主編排服務（例如 OmniCashTransactionOrchestrator.java）：可清楚看到標準 Spring @Service 類別、建構子注入的強型別子流程與外部主機 Client（如 CoreAccountCashDepositClient、CreditCardRepaymentClient）、使用 DefaultCompensationScope 註冊與執行 LIFO 補償，以及已適配的 OmniCashBusinessRuleValidator 與專屬 *FlowHooks.java 擴充點——全程零 Seata 相依、可直接於 IntelliJ IDEA / VS Code 設中斷點除錯。

![專案程式碼匯出工作台程式碼預覽分頁顯示純 Java OmniCashTransactionOrchestrator.java 原始碼截圖](../public/docs/images/12-codegen-preview.png)

*圖 12-2：程式碼預覽預設開啟純 Java 編排核心（OmniCashTransactionOrchestrator.java），清楚呈現標準 Spring @Service 結構化流程與 LIFO CompensationScope，完全不含狀態機引擎。*

| 產出模組目錄 | 職責與關鍵產物 | 所有權與更新策略 |
| --- | --- | --- |
| platform-spi/ | 平台介面契約（FeatureOrchestrator、CompensationScope、AuditLogService、WorkflowBusinessLockService、OpsAlertService、ExternalApiClient）。 | 基底共用，所有 Feature 僅單向依賴此 SPI。 |
| platform-core/ | 基底實作（ExprOps、RetryExecutor、DefaultCompensationScope、JPA Entities/Repositories、AdminAuditController 四眼覆核與對帳 CSV、Flyway V1）。 | 基底共用，升級一次即惠及全部 Feature。 |
| features/feature-<id>/ | 獨立業務模組：REST Controller、強型別 DTO、外部主機 RestClient、純 Java Orchestrator/Flow、已適配業務 Bean、AutoConfiguration.imports、JUnit 5 + ArchUnit 測試。 | 依檔案標記分流：生成核心可安全更新；*FlowHooks.java 與手寫實作永久保留。 |
| app-runtime/ | 組裝啟動殼層（PlatformApplication.java、application.yml / application-local.yml、透過 @codegen 區段宣告已掛載 Feature 依賴）。 | 自動增量修補 POM 區段，不影響既有組態。 |
| mock-server-app/（選配） | 獨立 Spring Boot Mock Server，直接載入 _mocks/*.rules.yaml 並支援 SpringEL 規則匹配與 /__mock/chaos 故障注入。 | 本機開發與整合測試免連真實外部主機。 |

## 分頁 3：基底增量合併 Diff、Generation Gap 與防覆寫保護

為了讓團隊能在同一個企業基底專案中持續加入第 2、第 3 個 Feature，或在規格調整後安全重新匯出單一 Feature，系統為每支檔案維護 .codegen-manifest.json（SHA-256 內容雜湊與 ownership 分類：generated-managed / user-scaffold / pom-marked），並在根 pom.xml 與 app-runtime/pom.xml 中嵌入決定性的 <!-- @codegen:feature-modules:start/end --> 與 <!-- @codegen:feature-dependencies:start/end --> 標記區段。

在「基底合併 Diff」分頁中，您可以點擊「模擬掛載至既有基底」即時演練將此 Feature 掛入乾淨基底時的 LCS 精簡差異（如圖 12-3，僅於標記區段內新增單一 <dependency>）；於支援 File System Access API 的本機桌面瀏覽器（Chrome / Edge）中，更可直接點擊「選擇本機目標資料夾」進行實機比對與一鍵安全寫入：系統會自動分類每支檔案為新增（CREATE）、POM 增量掛載（POM_PATCH）、安全更新（SAFE_UPDATE）、保留人工骨架（PRESERVE_SCAFFOLD，例如 *FlowHooks.java 永不覆寫）或人工修改衝突（USER_MODIFIED_CONFLICT，需明確確認才寫入），徹底保護團隊人工客製程式碼與其他既有 Feature。

![專案程式碼匯出工作台基底合併 Diff 分頁顯示 app-runtime/pom.xml 的 LCS 增量修補差異截圖](../public/docs/images/12-codegen-merge-diff.png)

*圖 12-3：基底合併 Diff 分頁顯示模擬掛載至既有基底的完整計畫（+40 新增 · ~2 POM 修補 · 1 保留骨架），右側以 LCS 精簡差異標示 @codegen 標記區段內的無侵入增量掛載。*

> **透過 CLI 腳本掛載至既有基底**
> 若您偏好透過 ZIP 下載再手動合入 Git 儲存庫，每次「僅匯出 Feature 模組」亦會隨附 scripts/register-feature.sh（macOS/Linux）與 scripts/register-feature.ps1（Windows PowerShell）自動修補腳本，執行一次即可安全註冊模組與依賴。

## 分頁 4：本機 Maven 編譯驗證、ArchUnit 防護與啟動指令

「本機編譯驗證」分頁會透過後端 /api/project-sim/codegen/verify 自動探測伺服器環境是否安裝 JDK 與 Maven：若您於已安裝 Java 17/21 與 Maven 的本機環境（例如 npm run dev 或自架開發機）開啟，即可直接在視窗內點擊「mvn test-compile」或「mvn test」，系統會於隔離暫存沙箱內即時編譯並執行全部 21 組 JUnit 5 端對端情境測試與 ArchUnit 架構邊界測試（強制驗證「零 Seata Saga 套件參照」與「各 Feature 模組互不跨模組引用」）。

若您位於純靜態網站（GitHub Pages）或未預裝 JDK / Maven 的雲端預覽容器中，此分頁會清楚顯示環境探測結果與即貼即用的本機指令，點擊右上角「下載可執行專案 ZIP」解壓後即可於本機一鍵編譯、跑滿全數測試並以 local Profile（內建 H2 資料庫）啟動服務。

![專案程式碼匯出工作台本機編譯驗證分頁顯示工具鏈狀態與本機解壓編譯啟動指令截圖](../public/docs/images/12-codegen-local-verify.png)

*圖 12-4：本機編譯驗證分頁會自動偵測 JDK / Maven 可用狀態；於無 JDK 容器環境中提供一鍵可複製的本機解壓、mvn test 與 spring-boot:run 啟動指令。*

**下載完整專案 ZIP 後於本機驗證編譯、測試與啟動**

```bash
# 1. 解壓下載的純 Java Spring Boot 多模組專案
unzip omni-cash-transaction-springboot.zip
cd omni-cash-transaction-springboot

# 2. 執行全模組編譯、21 組 JUnit 5 E2E 情境測試與 ArchUnit 隔離驗證
mvn test

# 3. 使用內建 H2 資料庫與本地組態啟動微服務（預設 Port 8080）
mvn -pl app-runtime spring-boot:run -Dspring-boot.run.profiles=local

# 4.（選配）若勾選獨立 Mock Server，於另一終端機啟動外部主機模擬（Port 8091）
mvn -pl mock-server-app spring-boot:run
```
