# 「專案模擬」Feature 專案轉譯獨立程式碼專案（Java Spring Boot／擴充 .NET）建置規劃書

> **文件版本**：v1.1（已完成實作與自動化驗證 — 操作說明請見 [12. 純 Java Spring Boot 專案匯出工作台](../12-project-codegen-export.md)）  
> **適用系統**：Apache Seata Saga State Machine Designer —「專案模擬（Project Simulator）」工作台  
> **核心目標**：將任意符合規範的 Feature 專案資料夾（以 `examples/features/omni-cash-transaction` 為標竿）一鍵轉譯為**獨立可編譯、可執行、可通過 E2E 測試的純 Java Spring Boot 專案（無狀態機引擎依賴）**，並以**「基底平台（Platform Base）＋可插拔 Feature 模組（Feature Module）」分離架構**與**多目標 IR 編譯器設計**，原生支援未來持續掛載新 Feature 與擴充 **.NET（ASP.NET Core）** 目標語言。

---

## 目錄

1. [專案願景、核心目標與現況盤點](#1-專案願景核心目標與現況盤點)
2. [多目標程式碼生成編譯器架構（IR 與未來 .NET 擴充設計）](#2-多目標程式碼生成編譯器架構ir-與未來-net-擴充設計)
3. [Java Spring Boot 目標專案架構（基底與 Feature 嚴格分離設計）](#3-java-spring-boot-目標專案架構基底與-feature-嚴格分離設計)
4. [Seata Saga 流程轉譯為「純 Java 程式碼」核心演算法](#4-seata-saga-流程轉譯為純-java-程式碼核心演算法)
5. [自動化測試、獨立 Mock Server 與行為等價性驗證](#5-自動化測試獨立-mock-server-與行為等價性驗證)
6. [二次迭代、客製化保護與相關衍生功能規劃](#6-二次迭代客製化保護與相關衍生功能規劃)
7. [「專案模擬」前端 UI/UX 與系統整合設計](#7-專案模擬前端-uiux-與系統整合設計)
8. [技術風險、邊界條件與緩解策略](#8-技術風險邊界條件與緩解策略)
9. [分階段建置路線圖與驗收標準（DoD）](#9-分階段建置路線圖與驗收標準dod)

---

## 1. 專案願景、核心目標與現況盤點

### 1.1 為什麼需要「設計期用 Saga 模擬、交付期轉譯為純 Java Spring Boot」？

目前「專案模擬（Project Simulator）」已經能將一個完整 Feature 資料夾（OpenAPI、Mock 規則、Seata Saga 狀態機、自訂驗證器、對帳設定、E2E 劇本）在瀏覽器端 100% 互動模擬驗證。然而在進入真實企業微服務落地時，許多團隊面臨以下實務痛點：

1. **狀態機維運門檻高**：導入 Apache Seata Server（TC）、狀態機執行引擎與專屬資料表對中小型服務或受嚴格合規審查的金融環境而言，架構與維運成本過高。
2. **開發與除錯體驗落差**：YAML 狀態機搭配動態 SpEL / Groovy 難以享受 IDE 靜態型別檢查、原生斷點單步除錯、重構工具與企業 SAST（SonarQube / Checkmarx / Fortify）完整掃描。
3. **跨技術棧交付需求**：企業內部常同時存在 Java（Spring Boot）與 .NET（ASP.NET Core）團隊，希望使用同一套契約與流程規格（Feature 資料夾）完成設計驗證後，依團隊技術棧產出對應的原生可維運專案。
4. **多 Feature 共用基底演進**：一個領域微服務通常不會只承載單一 Feature（例如交易服務除了 `omni-cash-transaction` 外，未來還會加入 `atm-cash-withdrawal`、`bill-payment` 等新 Feature），若每次匯出都混在一起，將造成基底重複、升級困難與合併衝突。

因此，本規劃將 Seata Saga YAML 定位為**「設計期與模擬期的宣告式藍圖（Design-Time Blueprint）」**，透過 **AOT（Ahead-Of-Time）編譯轉譯器**將其直接編譯成**乾淨、強型別、可讀性高、零狀態機引擎依賴的純 Java Spring Boot 專案**，並從第一天起就為「基底＋多 Feature 隔離」與「未來擴充 .NET」奠定編譯器級架構。

### 1.2 現有「專案模擬」可複用資產盤點

盤點本專案既有程式碼，絕大多數解析、驗證與打包基礎設施已就緒，可直接作為程式碼生成器的上游輸入：

| 現有模組 | 檔案路徑 | 現有能力 | 在程式碼生成中的角色 |
| --- | --- | --- | --- |
| 專案載入器 | `lib/projectSim/projectLoader.ts` | 自動探索 `feature.yaml`、`specs/internal`、`specs/external`、`_mocks/*.rules.yaml`、`statelang/*.saga.yaml`、`services/*.java`、`services/*.mock.js`、`reconciliation/`、`tests/scenarios.yaml` | 直接產出標準化 `LoadedProjectBundle`，作為編譯器 Front-End 輸入 |
| 核心型別定義 | `lib/projectSim/types.ts` | 完整定義 `LoadedOpenApiOperation`、`LoadedStateLangEntry`、`DiscoveredJavaBean`、`ReconciliationProfile`、`ScenarioDefinition` 等 | IR 建構器（IR Builder）之強型別資料來源 |
| SpringEL 解析引擎 | `lib/projectSim/spelEngine.ts` | 已內建完整的 SpEL Lexer / Recursive-Descent AST Parser、`normalizeSeataSpel` 與語意解釋器 | 擴充匯出 AST 節點，作為 **SpEL → Java / C# 運算式轉譯器**的核心前端（無需重新寫 Parser） |
| 平台內建 Bean 規格 | `lib/projectSim/platformBeans.ts` | 定義 8 大平台標準服務（`myOpenApiService`、`openApiSchemaValidator`、`sagaInject`、`auditLogService`、`workflowBusinessLockService`、`opsAlertService`、`parallelOpenApiAggregator`、`workflowTerminalAssembler`） | 直接對應至目標專案 **基底層（`platform-spi` + `platform-core`）** 的標準服務契約 |
| 入口閘道邏輯 | `lib/projectSim/entryGateway.ts` | 完整實作 Pre-Flight 驗證、防偽保留鍵清除、BusinessKey 4 種模式、In-Flight 防護、Query 端點、`_finalHttpCode` 提取 | 直接對應至目標專案基底層 `EntryApiGateway` 行為規範 |
| 狀態與稽核帳本 | `lib/projectSim/stateStore.ts` | L1 實例、L2 拒絕稽核、L3 Step Journal、Business Lock、Ops Alert、Four-Eyes 異常工單、Reconciliation CSV | 直接對應至目標專案基底層 Persistence Entity、Service 與 Admin API |
| 契約診斷器 | `lib/projectSim/contractValidator.ts` | 跨檔案檢查 OpenAPI、Mock 規則、Saga 與 Bean 一致性 | 延伸為 **匯出前就緒度診斷器（Pre-Export Readiness Analyzer）** |
| 零依賴 ZIP 打包器 | `lib/saga/zipBuilder.ts` | 純前端／Node.js 同構 PKZIP 生成器（`buildZipArchive`） | 讓匯出功能在純靜態 GitHub Pages 與 VS Code VSIX 皆可 100% 離線產生可下載 `.zip` |
| 標竿範例專案 | `examples/features/omni-cash-transaction/` | 含 1 Parent + 2 Child Saga、2 Internal API、6 External API、6 份 Mock 規則、1 份真實 `.java` 驗證器（`OmniCashBusinessRuleValidator.java`）、對帳設定、SQLite/MSSQL View、21 個 E2E 劇本 | 作為 Golden Parity 驗收基準（匯出後 `mvn test` 21/21 全數通過） |

### 1.3 七大核心設計原則

1. **純原生程式、零狀態機引擎（Pure Idiomatic Code, Zero State Machine Runtime）**：產出專案不依賴 `seata-saga-engine`、不依賴外部 TC Server、不使用 `while (true) { switch (stateName) }` 偽狀態機，而是結構化、具名方法、強型別、符合 Spring Boot 慣用法的純 Java 程式碼。
2. **基底與 Feature 嚴格分離（Strict Platform vs. Feature Isolation）**：基底平台（`platform-spi` + `platform-core`）與業務 Feature（`features/feature-<id>`）以獨立 Maven 模組物理隔離，透過 Spring Boot Auto-Configuration SPI 自動裝配；加入第 2、3…N 個新 Feature 零侵入基底核心。
3. **編譯器三段式分層（IR-First Multi-Target Architecture）**：所有 Feature 解析、CFG 結構化降階、型別推導與 SpEL AST 分析皆在語言無關的 `FeatureBlueprintIR` 層完成；Java Spring Boot 與未來的 .NET ASP.NET Core 僅實作對應的 Target Emitter 插件。
4. **行為等價性保證（Behavioral Parity by Construction）**：模擬器上通過的 21 個 E2E 劇本（含正向、拒絕、逾時反查、LIFO 補償、回沖失敗開案、取消鎖、冪等重放、四眼覆核、對帳視圖），轉譯為 JUnit 5 測試後於生成的 Spring Boot 專案中須 100% 通過。
5. **既有程式碼無損融合（Seamless Reuse of Feature Services）**：Feature 資料夾內若已提供真實 Java 實作（如 `services/OmniCashBusinessRuleValidator.java`），自動適配整合進 Feature 模組而非丟棄重寫；若僅有 `.mock.js` 則產生強型別骨架與遷移指引。
6. **離線優先、雙模增強（Browser-First + Local Build Verification）**：核心程式碼生成與 ZIP 打包 100% 於瀏覽器端純 TypeScript 執行（相容 GitHub Pages 靜態版與 VS Code 擴充套件）；於本機 Node.js／VS Code 環境中額外開啟「直寫資料夾」與「實機 `mvn compile / test` 驗證」能力。
7. **支援二次匯出與安全演進（Round-Trip & Customization Safety）**：透過 Generation Gap Pattern 與 `.codegen-manifest.json` 檔案雜湊追蹤，區分「自動生成檔」與「人工客製檔」，避免規格更新重新匯出時覆蓋團隊心血。

---

## 2. 多目標程式碼生成編譯器架構（IR 與未來 .NET 擴充設計）

為了讓系統能先完美交付 **Java Spring Boot**，同時在未來加入 **.NET（ASP.NET Core）**（甚至 Go / NestJS）時**不需重寫解析器、流程降階器與 UI 精靈**，採用標準的**編譯器三段式管線架構**。

### 2.1 三段式編譯管線架構圖

```mermaid
flowchart TB
  subgraph Input["輸入來源（Project Simulator Session）"]
    Bundle["LoadedProjectBundle<br/>feature.yaml · specs/ · statelang/ · services/ · reconciliation/ · db/ · tests/"]
    Opts["ExportOptions<br/>target · exportMode · coordinates · dbDialect · toggles"]
  end

  subgraph Frontend["Front-End：特徵解析與正規化（Language-Agnostic）"]
    SchemaAnalyzer["OpenAPI Schema Analyzer<br/>推導強型別 DTO / Enum / Validation Constraints"]
    SpelAst["SpEL & Groovy Parser<br/>複用 spelEngine.ts AST + Groovy Subset Parser"]
    CfgBuilder["Saga CFG Builder<br/>建立節點圖、邊界、Catch、Status 矩陣與補償關係"]
    ServiceScanner["Service & Asset Scanner<br/>盤點 .java / .mock.js / DB View / Recon / Scenarios"]
  end

  subgraph MiddleEnd["Middle-End：IR 與結構化降階（Language-Agnostic）"]
    IR["FeatureBlueprintIR<br/>語言無關標準中間表示"]
    Lowering["Structured Control-Flow Lowering<br/>將 State Machine 圖降階為結構化陳述句 AST<br/>(Sequence / Branch / TryCatch / Compensable / Loop)"]
    Readiness["Pre-Export Readiness Analyzer<br/>阻斷檢查 · 轉譯覆蓋率 · 風險與警告報告"]
  end

  subgraph Backend["Back-End：可插拔目標語言發射器（Target Plugin Registry）"]
    JavaEmitter["JavaSpringBootTargetPlugin<br/>(Phase 1–3 主實作)<br/>Java 21 · Spring Boot 3.4 · Maven · JUnit 5"]
    DotNetEmitter["DotNetAspNetCoreTargetPlugin<br/>(未來擴充介面預留)<br/>.NET 8/9 · ASP.NET Core · .sln/.csproj · xUnit"]
  end

  subgraph Output["交付與驗證層"]
    Vfs["GeneratedProjectTree<br/>虛擬檔案樹 + Manifest Checksums + Diff"]
    Zip["ZIP 下載 (buildZipArchive)"]
    FsWrite["本機資料夾直寫 / 增量合併至既有基底"]
    LocalVerify["本機實機驗證 API（選配）<br/>mvn compile / mvn test 串流回報"]
  end

  Bundle --> Frontend
  Opts --> MiddleEnd
  SchemaAnalyzer --> IR
  SpelAst --> IR
  CfgBuilder --> Lowering --> IR
  ServiceScanner --> IR
  IR --> Readiness
  IR --> JavaEmitter
  IR -.-> DotNetEmitter
  JavaEmitter --> Vfs
  DotNetEmitter -.-> Vfs
  Vfs --> Zip
  Vfs --> FsWrite
  Vfs --> LocalVerify
```

### 2.2 語言無關中間表示層（`FeatureBlueprintIR`）核心資料模型

所有目標語言共用同一份不可變的中間表示（定義於 `lib/projectSim/codegen/ir/types.ts`）：

```ts
export type TargetRuntimeId = 'java-spring-boot' | 'dotnet-aspnet-core';

export type ExportPackageMode =
  | 'full-project'          // 基底平台 + Feature 模組 + App Runtime (+ 選配 Mock Server)
  | 'feature-module-only'   // 僅輸出單一可插拔 Feature 模組 + 併入既有基底之自動化腳本/補丁
  | 'platform-base-only'    // 僅輸出/升級基底平台模組（platform-spi + platform-core + parent BOM）
  | 'multi-feature-workspace'; // 一次打包多個 Feature 模組與共用基底（進階模式）

export interface FeatureBlueprintIR {
  irVersion: '1.0';
  feature: {
    id: string;                 // e.g. 'omni-cash-transaction'
    moduleSlug: string;         // e.g. 'omni-cash-transaction'
    packageSegment: string;     // e.g. 'omnicash' (Java) / 'OmniCash' (C#)
    displayName: string;
    version: string;
    owner?: string;
    domain?: string;
    businessKeyField?: string;
    businessKeyMode: 'unique' | 'idempotent-replay' | 'append-uuid' | 'allow' | 'none';
    alertStatuses: string[];
  };

  /** 由 OpenAPI components.schemas 解析出的強型別模型 */
  dataModels: Record<string, DataModelIR>;

  /** 對外 Entry API 契約（Execute 與 Query 端點） */
  entryEndpoints: EntryEndpointIR[];

  /** 外部主機 HTTP Client 契約（依外部 OpenAPI spec 分組） */
  externalClients: ExternalClientIR[];

  /** 已完成結構化降階的流程編排模型（Parent 與各 Child 流程） */
  flows: OrchestrationFlowIR[];
  rootFlowId: string | null;

  /** 自訂業務服務與驗證器（.java / .mock.js / 缺失 Bean Stub） */
  customServices: CustomServiceIR[];

  /** 對帳設定與資料庫 View / DDL 資產 */
  reconciliationProfiles: ReconciliationProfileIR[];
  databaseAssets: DatabaseAssetIR[];

  /** 外部 Mock 規則與 E2E 測試劇本（用於產生 Mock Server 與整合測試） */
  mockRuleSets: MockRuleSetIR[];
  scenarios: ScenarioTestIR[];
}
```

#### 關鍵子結構：`StructuredStmtIR`（無狀態機控制流 AST）與 `ExprIR`（運算式 AST）

```ts
/** 結構化流程陳述句（取代 State Machine Node/Edge） */
export type StructuredStmtIR =
  | { kind: 'sequence'; statements: StructuredStmtIR[] }
  | { kind: 'invoke-platform'; bean: PlatformBeanKind; method: string; args: ExprIR[];
      outputMapping: OutputBindingIR[]; statusRules?: StatusRuleIR[];
      compensateAction?: CompensableActionIR; catchHandlers?: CatchHandlerIR[];
      retryPolicy?: RetryPolicyIR; stepName: string }
  | { kind: 'invoke-custom'; serviceName: string; method: string; args: ExprIR[];
      outputMapping: OutputBindingIR[]; catchHandlers?: CatchHandlerIR[]; stepName: string }
  | { kind: 'invoke-subflow'; targetFlowId: string; inputExpr: ExprIR;
      outputMapping: OutputBindingIR[]; catchHandlers?: CatchHandlerIR[]; stepName: string }
  | { kind: 'branch'; branches: Array<{ condition: ExprIR; body: StructuredStmtIR }>;
      otherwise?: StructuredStmtIR; sourceNodeName: string }
  | { kind: 'trigger-compensation'; nextOnComplete?: StructuredStmtIR; stepName: string }
  | { kind: 'script-block'; sourceLang: 'groovy' | 'js'; originalCode: string;
      transpiledStmts?: ScriptStmtIR[]; confidence: 'exact' | 'partial' | 'manual-review';
      outputMapping: OutputBindingIR[]; stepName: string }
  | { kind: 'call-helper'; helperName: string; stepName: string } // 處理 Fan-In 共享匯合節點，避免程式碼重複
  | { kind: 'bounded-loop'; label: string; maxIterations: number; body: StructuredStmtIR } // 僅供含真正回邊的循環圖使用
  | { kind: 'return-success'; stepName: string }
  | { kind: 'throw-fail'; errorCode: string; message: string; stepName: string };

/** 語言無關運算式 AST（由 spelEngine.ts 解析產出） */
export type ExprIR =
  | { kind: 'literal'; value: string | number | boolean | null }
  | { kind: 'context-root' }
  | { kind: 'context-get'; key: string; inferredType?: ValueTypeIR }
  | { kind: 'result-root' }
  | { kind: 'property-access'; target: ExprIR; property: string; nullSafe: boolean }
  | { kind: 'map-literal'; entries: Array<{ key: string; value: ExprIR }> }
  | { kind: 'binary'; op: '==' | '!=' | '<' | '<=' | '>' | '>=' | '&&' | '||' | '+' | '-' | '*' | '/' | 'matches';
      left: ExprIR; right: ExprIR }
  | { kind: 'unary'; op: '!' | '-'; operand: ExprIR }
  | { kind: 'elvis'; primary: ExprIR; fallback: ExprIR }
  | { kind: 'ternary'; condition: ExprIR; consequent: ExprIR; alternate: ExprIR }
  | { kind: 'method-call'; target: ExprIR; method: string; args: ExprIR[]; nullSafe: boolean }
  | { kind: 'raw-fallback'; originalSpel: string; warning: string };
```

### 2.3 跨語言目標插件介面與 Java ↔ .NET 架構對照矩陣

透過 `CodegenTargetPlugin` 介面隔離語言實作：

```ts
export interface CodegenTargetPlugin<TOptions extends BaseTargetOptions = BaseTargetOptions> {
  readonly id: TargetRuntimeId;
  readonly displayName: string;
  readonly status: 'ready' | 'planned';
  readonly supportedModes: ExportPackageMode[];
  getDefaultOptions(ir: FeatureBlueprintIR): TOptions;
  analyzeCompatibility(ir: FeatureBlueprintIR, options: TOptions): ReadinessFinding[];
  emit(ir: FeatureBlueprintIR, options: TOptions): GeneratedProjectTree;
}
```

為確保未來擴充 **.NET（ASP.NET Core）** 時具備 100% 概念對齊，以下為兩大技術棧的對等映射藍圖：

| 架構層面 | Java Spring Boot 目標（本期規劃主軸） | .NET ASP.NET Core 目標（未來擴充預留） |
| --- | --- | --- |
| 語言與執行期 | Java 21 LTS（選配 Java 17） | .NET 8 LTS / .NET 9（C# 12/13） |
| 專案組織（基底＋Feature 分離） | Maven Multi-Module Reactor (`pom.xml` + `platform-spi` + `platform-core` + `features/feature-*` + `app-runtime`) | .NET Solution (`.sln` + `Directory.Build.props` + `Platform.Spi.csproj` + `Platform.Core.csproj` + `Features/Feature.<Name>/*.csproj` + `Host.App.csproj`) |
| Feature 自動探索裝配 | `AutoConfiguration.imports` + `@AutoConfiguration` + `FeatureModuleDescriptor` Bean | `IFeatureModule` 介面 + `AddFeature<TModule>()` 擴充方法 / Assembly Scanning (`ApplicationPartManager`) |
| Entry API 層 | Spring MVC `@RestController` + `@Valid` (Jakarta Validation) + `ResponseEntity` | ASP.NET Core Controllers / Minimal API Endpoint Groups + FluentValidation / DataAnnotations + `IResult` |
| 資料模型（DTO） | Java `record` / Jackson `@JsonProperty` + `@Pattern` / `@Size` | C# `sealed record` + `System.Text.Json` `[JsonPropertyName]` + DataAnnotations |
| 流程編排器（無狀態機） | `@Service` 純 Java 類別 + `CompensationScope` (`Deque<CompensationStep>`) | Scoped Service 純 C# `async/await` 類別 + `CompensationScope` (`Stack<Func<CancellationToken, Task>>`) |
| 外部主機 HTTP Client | Spring Boot 3 `RestClient` + Retry/Timeout 封裝 + `ExternalResponseNormalizer` | `IHttpClientFactory` + Typed Client + `Microsoft.Extensions.Http.Resilience` (Polly) + `ExternalResponseNormalizer` |
| 運算式轉譯（Null-safe） | `ExprOps.eq(ExprOps.get(ctx, "coreResult", "status"), 0)` 或強型別 Getter | 原生 `coreResult?.Status == 0` 與 `??` Null-coalescing 運算子 |
| 持久化與遷移 | Spring Data JPA / JDBC + Flyway（H2/SQLite 預設，切 PostgreSQL/MSSQL） | EF Core / Dapper + EF Migrations / DbUp（SQLite 預設，切 PostgreSQL/SQL Server） |
| 測試與獨立 Mock Server | JUnit 5 + `@SpringBootTest` + MockMvc + WireMock / SpringEL Mock Engine | xUnit + `WebApplicationFactory<Program>` + WireMock.Net / Custom Mock Middleware |
| 架構邊界守衛 | ArchUnit（禁止 Feature 互訪或繞過 `platform-spi`） | NetArchTest.Rules（同等級模組邊界測試） |

---

## 3. Java Spring Boot 目標專案架構（基底與 Feature 嚴格分離設計）

### 3.1 架構模式權衡分析

針對「基底與 Feature 程式碼分開，且未來持續加入新 Feature 到基底中」的要求，評估四種常見 Java 架構：

| 方案 | 優點 | 缺點 | 結論 |
| --- | --- | --- | --- |
| A. 單一 Maven 專案僅用 package 分資料夾 | 結構最簡單 | 無法在編譯期強制隔離基底與 Feature；跨 Feature 容易誤相依；增量匯出新 Feature 難管理獨立依賴與資源 | ❌ 不建議 |
| **B. Maven Multi-Module 模組化單體 + Spring Boot Auto-Configuration SPI** | **編譯期嚴格依賴邊界（Feature 僅依賴 `platform-spi`）、支援獨立發佈基底 BOM、新增 Feature 僅需放入 `features/` 並於組裝層宣告、單一 JAR 易於部署與除錯、未來若需拆分微服務可直接將單一 Feature 模組獨立打包** | 需維護父 `pom.xml` 與模組宣告（可由本工具自動生成並提供合併腳本解決） | ✅ **最佳推薦方案** |
| C. 每個 Feature 直接拆成獨立微服務 Repo | 實體完全獨立 | 基底更新需同步 N 個 Repo；跨流程查核／統一對帳／單體測試成本劇增；過度設計 | ❌ 初期過重（方案 B 可平滑演進至 C） |
| D. OSGi / PF4J 執行期動態熱插拔 JAR | 可不重啟載入新 Feature | 違反 Spring Boot 原生生態、ClassLoader 隔離除錯痛苦、不符合多數金融／企業容器化部署規範 | ❌ 複雜度過高 |

### 3.2 完整目標專案目錄拓樸

```text
<project-root>/                                     # 例如：repayment-platform/
├── pom.xml                                         # Parent Reactor & BOM（統一 Spring Boot 3.4 / Java 21 / 依賴版本）
├── README.md                                       # 自動生成：架構總覽、快速啟動、各 Feature API & cURL 手冊
├── Dockerfile                                      # Multi-stage Build（Maven Build → Distroless/Temurin 21 JRE）
├── docker-compose.yml                              # 一鍵啟動 app-runtime + mock-server-app (+ 選配 PostgreSQL)
├── .codegen-manifest.json                          # 生成清單與檔案 SHA-256（供二次匯出與增量併入使用）
├── scripts/
│   ├── register-feature.sh                         # 新增 Feature 模組到既有基底的自動化合併腳本 (Linux/macOS)
│   └── register-feature.ps1                        # Windows PowerShell 版合併腳本
│
├── platform-spi/                                   # ═══【基底層 1：純契約 SPI（零實作耦合）】═══
│   ├── pom.xml
│   └── src/main/java/{basePkg}/platform/spi/
│       ├── feature/
│       │   ├── FeatureModuleDescriptor.java        # 宣告 Feature ID、Version、Workflows、AlertStatuses、BasePath
│       │   └── WorkflowOrchestrator.java           # 統一流程編排入口契約（Execute / Query）
│       ├── gateway/
│       │   ├── EntryExecutionRequest.java          # 標準入口請求上下文（Headers、Path/Query、Body、BusinessKeyPolicy）
│       │   ├── EntryExecutionResult.java           # 標準出口回應（HttpStatus、Headers、Body、CorrelationId）
│       │   └── BusinessKeyPolicy.java              # UNIQUE / IDEMPOTENT_REPLAY / APPEND_UUID / ALLOW / NONE
│       ├── saga/
│       │   ├── CompensationScope.java              # 純 Java LIFO 補償堆疊介面（register / compensateAll）
│       │   ├── StepExecutionRecorder.java          # L3 Step Journal 記錄介面（forward / compensation / terminal）
│       │   └── ExecutionStatus.java                # SU / FA / UN / RU / SK
│       ├── http/
│       │   ├── ExternalApiClient.java              # 外部主機統一呼叫介面（支援 Timeout / Retry / Normalization）
│       │   └── NormalizedHostResponse.java         # 標準化主機回應（status, code, errorType, httpStatus, body, errors）
│       ├── validation/
│       │   ├── BusinessRuleValidator.java          # ★ 與既有 OmniCashBusinessRuleValidator 100% 相容之介面！
│       │   ├── ValidationError.java                # (field, errorCode, message)
│       │   └── OpenApiSchemaValidator.java         # OpenAPI Pre-Flight 驗證器介面
│       ├── lock/
│       │   └── WorkflowBusinessLockService.java    # acquire / commit / release / isLocked / forceRelease
│       ├── audit/
│       │   ├── AuditLogService.java                # findLatestExecution / extractFailureDiagnostics / saveLog
│       │   └── OpsAlertService.java                # raise (自動開立 P0/P1/P2 告警與 Four-Eyes 異常工單)
│       ├── reconciliation/
│       │   └── ReconciliationProfileProvider.java  # Feature 提供對帳 YAML 設定給基底引擎
│       └── security/
│           └── SensitiveDataMasker.java            # PII 脫敏工具（與既有 Java 驗證器無縫相容）
│
├── platform-core/                                  # ═══【基底層 2：企業級通用引擎實作】═══
│   ├── pom.xml                                     # 依賴 platform-spi、Spring Boot Web/JPA/Validation/Actuator、Flyway
│   └── src/main/java/{basePkg}/platform/core/
│       ├── autoconfig/
│       │   └── PlatformCoreAutoConfiguration.java  # 自動裝配所有基底 Bean（均具 @ConditionalOnMissingBean 可覆寫）
│       ├── gateway/
│       │   ├── DefaultEntryApiGateway.java         # Pre-Flight 驗證、防偽保留鍵剝離、冪等快取、In-Flight 鎖、_finalHttpCode 處理
│       │   ├── IdempotencyStore.java               # Canonical Payload Hash + TTL 冪等重放與衝突偵測 (409)
│       │   └── CorrelationIdFilter.java            # Servlet Filter：透傳/產生 X-Correlation-Id 與 MDC 日誌上下文
│       ├── saga/
│       │   ├── DefaultCompensationScope.java       # ★ 純 Java LIFO Deque 補償執行器（無 Seata 狀態機！）
│       │   ├── RetryExecutor.java                  # 支援 Exceptions / IntervalSeconds / MaxAttempts / BackoffRate
│       │   └── ExprOps.java                        # SpEL 轉譯用 Null-Safe 比較、型別轉換、Regex 匹配輔助類
│       ├── http/
│       │   ├── RestClientExternalApiClient.java    # 基於 Spring RestClient + ExternalResponseNormalizer
│       │   └── ExternalHostProperties.java         # 綁定 platform.external-hosts.<clientId>.base-url / timeout
│       ├── validation/
│       │   ├── DefaultOpenApiSchemaValidator.java  # 載入各 Feature OpenAPI YAML + 串聯 BusinessRuleValidator Registry
│       │   └── ValidationErrorMapper.java
│       ├── lock/
│       │   └── JpaWorkflowBusinessLockService.java # DB Unique Constraint 保證併發互斥鎖（支援 COMMITTED/LOCKED）
│       ├── audit/
│       │   ├── JpaAuditLogService.java             # L1/L2/L3 持久化 + 跨流程反查 + 失敗診斷彙整
│       │   ├── JpaOpsAlertAndCaseService.java      # 告警觸發 + Four-Eyes Maker-Checker 狀態機（OPEN→PENDING→RESOLVED）
│       │   └── AdminAuditController.java           # 基底通用管理端點：/api/platform/audit/*、/locks/*、/cases/*、/reconciliation/export
│       ├── reconciliation/
│       │   └── DefaultReconciliationService.java   # 讀取所有 Feature 之 ReconciliationProfile 並輸出 UTF-8 BOM CSV
│       └── persistence/
│           ├── entity/                             # WorkflowExecutionLogEntity, StepJournalEntity, BusinessLockEntity, ExceptionCaseEntity...
│           └── repository/                         # Spring Data JPA Repositories
│   └── src/main/resources/
│       ├── META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports
│       └── db/migration/platform/
│           └── V1__init_platform_tables.sql        # 基底 6 張標準資料表（跨 H2/SQLite/PostgreSQL/MSSQL 語法相容）
│
├── features/                                       # ═══【業務 Feature 隔離層（可無限擴充）】═══
│   ├── feature-omni-cash-transaction/              # ★ 第一個轉譯出的獨立 Feature 模組
│   │   ├── pom.xml                                 # 僅依賴 platform-spi（compile）＋ platform-core（test）
│   │   ├── src/main/java/{basePkg}/features/omnicash/
│   │   │   ├── OmniCashFeatureAutoConfiguration.java # 註冊本 Feature 之 Descriptor、Controller、Orchestrator、Clients、Validators
│   │   │   ├── api/
│   │   │   │   ├── OmniRepaymentController.java    # 由 specs/internal/omni_repayment_api.yaml 生成
│   │   │   │   └── dto/                            # OmniRepaymentRequest, OmniRepaymentResponse, OmniRepaymentResult, ErrorDetail
│   │   │   ├── orchestration/
│   │   │   │   ├── OmniCashTransactionOrchestrator.java      # Parent 流程（純 Java 編排！）
│   │   │   │   ├── RepaymentCashDepositFlow.java             # Child 1 正向繳款（含 CompensationScope LIFO 補償）
│   │   │   │   ├── RepaymentCashCancellationFlow.java        # Child 2 主動取消（含取消鎖 + 還原補償）
│   │   │   │   └── OmniCashFlowHooks.java                    # Generation Gap 擴充點（人工客製不被覆蓋）
│   │   │   ├── client/
│   │   │   │   ├── CoreAccountCashDepositClient.java         # 強型別外部核心主機 Client（Execute / Rollback / Restore）
│   │   │   │   ├── CreditCardRepaymentClient.java            # 強型別外部信用卡主機 Client（Execute / Query / Rollback）
│   │   │   │   └── dto/                                      # 各外部主機 Request/Response DTO
│   │   │   ├── validator/
│   │   │   │   └── OmniCashBusinessRuleValidator.java        # ★ 無縫保留原始 services/*.java 業務邏輯！
│   │   │   └── model/
│   │   │       ├── OmniCashExecutionContext.java             # 強型別 + 動態擴充欄位之流程上下文
│   │   │       └── OmniCashFinalStatus.java                  # Enum: SUCCESS, FAILED, ROLLED_BACK, PENDING_RECONCILIATION...
│   │   ├── src/main/resources/
│   │   │   ├── META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports
│   │   │   └── features/omni-cash-transaction/
│   │   │       ├── feature.yaml
│   │   │       ├── specs/internal/omni_repayment_api.yaml
│   │   │       ├── specs/external/*.yaml
│   │   │       ├── reconciliation/core_and_card_hosts.yaml
│   │   │       └── db/migration/V100__omni_cash_transaction_view.sql
│   │   └── src/test/java/{basePkg}/features/omnicash/
│   │       ├── OmniCashScenarioE2eTest.java        # ★ 由 tests/scenarios.yaml 自動生成之 21 個 JUnit 5 整合測試！
│   │       └── OmniCashArchitectureTest.java       # ArchUnit 檢查：禁止依賴其他 Feature 或 platform-core 內部實作
│   │
│   └── feature-<next-feature>/                     # ★ 未來透過「增量匯出」加入的新 Feature 模組（完全獨立！）
│
├── app-runtime/                                    # ═══【組裝啟動層（薄殼 Assembly）】═══
│   ├── pom.xml                                     # 組合 platform-core + 所有欲啟用之 feature-* 模組
│   ├── src/main/java/{basePkg}/app/
│   │   └── PlatformApplication.java                # @SpringBootApplication（零業務邏輯）
│   └── src/main/resources/
│       ├── application.yml                         # 通用設定（預設 H2/SQLite 即開即跑、Springdoc Swagger、Actuator）
│       ├── application-local.yml                   # 外部主機指向 localhost:8091（mock-server-app）
│       └── application-prod.yml                    # 外部主機 URL 透過環境變數注入、PostgreSQL/MSSQL 連線池
│
└── mock-server-app/                                # ═══【選配模組：獨立外部主機 Mock Server】═══
    ├── pom.xml                                     # 輕量 Spring Boot Web + SpringEL 規則引擎
    └── src/main/java/{basePkg}/mockserver/         # 直接讀取各 Feature 之 specs/external/_mocks/*.rules.yaml 掛載 :8091
```

### 3.3 基底與 Feature 隔離的五大工程治理機制

為了確保專案在加入第 5 個、第 10 個 Feature 後依然保持乾淨、零腐化，架構上強制落實以下五大機制：

1. **單向依賴規則（Acyclic Dependency Rule）**：
   - `feature-*` **只能**在 `compile` scope 依賴 `platform-spi`。
   - `feature-*` **嚴禁**依賴其他 `feature-*`，也**嚴禁**在 `compile` scope 依賴 `platform-core`（避免耦合基底內部實作類別）。
   - 每個 Feature 自動附帶一支 `ArchUnit` 測試，於 `mvn test` 階段自動把關模組邊界。
2. **Feature 自動註冊與防衝突啟動檢查（Startup Collision Guard）**：
   - 每個 Feature 皆透過 `AutoConfiguration.imports` 註冊一個 `FeatureModuleDescriptor` Bean。
   - `platform-core` 啟動時自動掃描所有已註冊的 `FeatureModuleDescriptor`，驗證：
     - `featureId` 與 `workflowId` 不重複；
     - Entry API URL Route 不衝突；
     - Flyway Migration Version 前綴不重疊（每個 Feature 分配獨立 namespace 或獨立 Flyway table / callback）；
     - 若偵測衝突，於啟動階段 Fail-Fast 並印出明確衝突模組名稱。
3. **Configuration Namespace 隔離**：
   - 基底設定一律置於 `platform.*`（如 `platform.validation.mode`、`platform.idempotency.ttl-seconds`）。
   - Feature 設定一律置於 `features.<feature-id>.*`（如 `features.omni-cash-transaction.clients.core-account.base-url`），每個 Feature 擁有各自的 `@ConfigurationProperties` 與獨立 `application-<featureId>.yml` defaults（Spring Boot `EnvironmentPostProcessor` 自動載入）。
4. **資料庫隔離策略**：
   - 基底核心表（`workflow_execution_log`、`workflow_step_journal`、`workflow_business_lock`、`workflow_ops_alert`、`workflow_exception_case`、`workflow_rejected_log`）皆以 `workflow_id` 欄位作為邏輯分區鍵，天然支援多 Feature 共存且共享統一的稽核、四眼覆核與對帳查詢能力。
   - Feature 專屬的 SQL View 或擴充資料表（如 `vw_omni_cash_transaction_reconciliation`）放於各自模組的 `resources/features/<id>/db/migration/`，並於基底啟動時透過 `FeatureSqlMigrationRunner`（支援 SQLite / H2 / PostgreSQL / MSSQL 方言目錄分流）依 Feature 獨立執行，絕不互相覆蓋 Flyway 版本號！
5. **將新 Feature 併入既有基底的三種標準化途徑**：
   - **途徑 1 — 增量匯出 ZIP + 一鍵註冊腳本**：使用者在「專案模擬」選擇「僅匯出 Feature 模組（`feature-module-only`）」，解壓縮至既有專案根目錄的 `features/feature-<new-id>/`，執行基底內建的 `./scripts/register-feature.sh feature-<new-id>`，腳本自動將模組加入根 `pom.xml` `<modules>` 與 `app-runtime/pom.xml` `<dependencies>`，並立即驗證 `mvn test-compile`。
   - **途徑 2 — 瀏覽器 File System Access API 智慧併入（Smart Merge into Existing Base）**：使用者在「專案模擬」點選「併入既有 Spring Boot 基底資料夾」，工具自動偵測該資料夾中的 `.codegen-manifest.json` 與根 `pom.xml`，檢查 `platformSpiVersion` 相容性後，直接將新 Feature 寫入 `features/feature-<new-id>/` 並安全更新 `pom.xml`（附 Diff 預覽與確認）。
   - **途徑 3 — 企業 Artifact Repository 模式**：將 `platform-spi` 與 `platform-core` 發佈至內部 Maven Nexus / Artifactory，各 Feature 團隊各自維護獨立 Git Repo 並引用 `platform-bom:<version>`，由 `app-runtime` 依版本號組裝發佈。

---

## 4. Seata Saga 流程轉譯為「純 Java 程式碼」核心演算法

### 4.1 核心哲學：拒絕「偽狀態機」，落實結構化控制流降階

許多劣質程式碼生成器只是把 YAML 狀態機硬翻成一個超長的 `while (true) { switch (state) { case "StateA": ... } }`——那只是「用 Java 寫的狀態機」，依然難以閱讀、難以維護。

本規劃採用 **Structured Control-Flow Lowering（結構化控制流降階）**，將 Saga 狀態圖轉譯為工程師手寫等級的清晰 Java 程式碼：

1. **入口與線性鏈（Linear Chain）**：連續單一 `Next` 的節點直接展開為順序執行陳述句。
2. **條件分支與匯合（Choice & Post-Dominator Merge）**：透過計算控制流圖（CFG）的 **Post-Dominator（後支配節點）**，精準找出 `Choice` 節點各分支的匯合點：
   - 若某分支走向終端收斂節點（如 `InjectFailedStatus → Succeed`），直接產生早返回（Early Return） `if (...) { return ...; }`，避免多層巢狀縮排！
   - 若多條分支匯合至同一後續步驟（如 `CheckCoreResult` 失敗與 `CheckCreditCardQueryResult` 皆須走補償或收斂），自動抽離為具名 `private` Helper 方法（例如 `executeDepositCompensation(ctx, scope)` 或 `finalizeAndAssemble(ctx)`），杜絕程式碼複製！
3. **純 Java LIFO 補償機制（`CompensationScope`）**：
   - 取代 Seata Saga 的 `CompensateState` + `CompensationTrigger`，基底提供一個僅約 80 行、零外部框架依賴的 `CompensationScope`（底層為 `ArrayDeque<CompensationStep>`）：
     - 凡原 `ServiceTask` 標註了 `CompensateState` 且正向步驟 `Status` 判定為 `SU`（成功），即呼叫 `scope.register("CallCoreForward", "RollbackCore", () -> rollbackCore(ctx))`。
     - 當流程執行到原 `CompensationTrigger` 節點時，直接呼叫 `CompensationOutcome outcome = scope.compensateAll()`，按嚴格 **LIFO（後進先出）** 順序依序執行已註冊的補償 Lambda，並自動寫入 L3 Step Journal（`phase = COMPENSATION`、`forwardStepName = "CallCoreForward"`）！
     - 若為 `SubStateMachine` 巢狀呼叫，將父層或獨立子層 `CompensationScope` 依語意串接，完整保留巢狀補償語意。
4. **真正的迴圈圖處理（Back-Edge Detection）**：
   - 若使用者在畫布設計了含回邊（Cycle，例如自訂重試迴圈）的圖，透過 Tarjan / DFS 回邊偵測僅針對該 SCC（強連通分量）產生有界 `for (int iter = 0; iter < MAX_LOOP_ITERATIONS; iter++)` 區域控制結構，其餘 95% 區域仍維持純結構化 Java。

### 4.2 Seata 8 類狀態節點與關鍵屬性 → 純 Java 完整映射表

| Seata Saga 構件 | 純 Java 轉譯目標 | 關鍵細節與語意保留 |
| --- | --- | --- |
| `StartState` | 流程主方法入口 `execute(Context ctx, CompensationScope scope)` | 同時寫入 L1 Instance Started（`status = RU`）與結束時寫入終態 |
| `ServiceTask`（呼叫 `myOpenApiService.callOpenApi`） | 呼叫 Feature 專屬**強型別 Host Client**（如 `coreAccountClient.executeCoreCashDeposit(req)`） | 依 `specs/external/*.yaml` 自動組裝強型別 Request DTO；回傳 `NormalizedHostResponse`；若含 `Status` 矩陣則判定 `SU/FA/UN` 並記錄 L3 Step Journal |
| `ServiceTask`（呼叫 `sagaInject.apply`） | 直接對 `ctx` 進行強型別欄位賦值（`ctx.setFinalStatus(FinalStatus.SUCCESS);`） | 完全消除虛擬的 `sagaInject` 呼叫，產出極度乾淨的純 Java！ |
| `ServiceTask`（呼叫其他平台 Bean） | 透過建構子注入（Constructor Injection）對應基底 SPI（`workflowBusinessLockService.acquire(...)`、`auditLogService.findLatestExecution(...)`、`opsAlertService.raise(...)`） | 零反射、全編譯期型別檢查 |
| `ServiceTask`（呼叫自訂 Feature Bean） | 透過建構子注入 Feature 內部 `@Component`（如 `omniCashBusinessRuleValidator.validateCancellationMatch(...)`） | 直接調用真實 Java 方法，支援原生 IDE 跳轉與斷點 |
| `ServiceTask`（含 `CompensateState`） | 正向判定 `SU` 後註冊 `scope.register("StepName", "CompName", () -> compMethod(ctx))` | 補償方法獨立生成為 `private` 方法，僅於補償觸發時執行 |
| `ServiceTask`（含 `Retry`） | 包裝於 `retryExecutor.execute(RetryPolicy.of(...), () -> ...)` | 完整保留 `Exceptions`、`MaxAttempts`、`IntervalSeconds`、`BackoffRate` |
| `ServiceTask`（含 `Loop`） | 串行轉為 `for` 迴圈；`Parallel > 1` 轉為 Java 21 Virtual Threads / `StructuredTaskScope` 或 `CompletableFuture` 限流併發 | 支援 `Collection`、`ElementVariableName`、`ElementIndexName`、`CompletionCondition` |
| `ServiceTask` / `SubStateMachine`（含 `Catch`） | 標準 Java `try { ... } catch (SpecificException ex) { ... }` | 按 `Catch` 宣告順序排列 `catch` 區塊，完整對應 Java 例外繼承體系 |
| `Choice` | 標準 Java `if (...) { ... } else if (...) { ... } else { ... }` | 所有條件由 SpEL AST 轉譯為 Null-Safe Java 布林運算式 |
| `SubStateMachine` | 建構子注入子流程 `@Service` Bean（如 `depositFlow.execute(ctx)`） | 支援巢狀子實例記錄（`parentId`）與 Output 映射（含 Elvis 預設值） |
| `CompensationTrigger` | `scope.compensateAll()` | 嚴格 LIFO 執行所有已登記的補償動作並記錄 L3 補償日誌 |
| `ScriptTask`（Groovy） | 轉譯為具名 `private` 純 Java 方法（如 `assembleOutputAndEnd(ctx)`） | 詳見第 4.6 節分層轉譯策略 |
| `Succeed` | `return ctx.toFlowResult();` | 標記實例終態 `SU` 並落盤 L1/L3 |
| `Fail` | 寫入 `errorCode` / `message` 並回傳失敗終態（或拋出 `WorkflowFailedException`） | 與 `entryGateway.ts` 之 `FA → HTTP 500` 語意完全一致 |

### 4.3 實戰對照範例：`omni-cash-transaction` 轉譯後的純 Java 程式碼藍圖

以下展示實際以 `examples/features/omni-cash-transaction/statelang/repayment_cash_deposit.saga.yaml` 轉譯出的純 Java 程式碼風格（對比原 261 行 YAML 狀態機）：

```java
package com.example.platform.features.omnicash.orchestration;

import com.example.platform.features.omnicash.client.CoreAccountCashDepositClient;
import com.example.platform.features.omnicash.client.CreditCardRepaymentClient;
import com.example.platform.features.omnicash.model.OmniCashExecutionContext;
import com.example.platform.features.omnicash.model.OmniCashFinalStatus;
import com.example.platform.spi.audit.OpsAlertService;
import com.example.platform.spi.http.NormalizedHostResponse;
import com.example.platform.spi.saga.CompensationScope;
import com.example.platform.spi.saga.ExecutionStatus;
import com.example.platform.spi.saga.StepExecutionRecorder;
import org.springframework.stereotype.Service;

import java.util.Map;

/**
 * 正向繳款子流程（純 Java 編排，由 repayment_cash_deposit.saga.yaml v1.1.0 轉譯生成）。
 * 不依賴 Seata 狀態機引擎；以 CompensationScope 實作嚴格 LIFO 補償與 L3 步驟日誌。
 */
@Service
public class RepaymentCashDepositFlow {

    public static final String FLOW_ID = "repayment_cash_deposit";

    private final CoreAccountCashDepositClient coreClient;
    private final CreditCardRepaymentClient creditCardClient;
    private final OpsAlertService opsAlertService;
    private final StepExecutionRecorder stepRecorder;

    public RepaymentCashDepositFlow(
            CoreAccountCashDepositClient coreClient,
            CreditCardRepaymentClient creditCardClient,
            OpsAlertService opsAlertService,
            StepExecutionRecorder stepRecorder) {
        this.coreClient = coreClient;
        this.creditCardClient = creditCardClient;
        this.opsAlertService = opsAlertService;
        this.stepRecorder = stepRecorder;
    }

    public void execute(OmniCashExecutionContext ctx, CompensationScope scope) {
        // Step 1: CallCoreForward（含 Status 矩陣 + 註冊補償 RollbackCore）
        NormalizedHostResponse coreRes;
        try {
            coreRes = stepRecorder.recordForward(FLOW_ID, "CallCoreForward", ctx, () ->
                    coreClient.executeCoreCashDeposit(ctx.toCoreDepositRequest("A")));
            ctx.setCoreResult(coreRes);
        } catch (Throwable ex) {
            stepRecorder.recordFailure(FLOW_ID, "CallCoreForward", ctx, ExecutionStatus.UN, ex);
            markPendingReconciliation(ctx, "核心入帳通訊逾時或回應異常，為避免單邊帳已轉入待查證平帳佇列");
            return;
        }

        // CheckCoreResult
        if (coreRes.isBusinessSuccess()) {
            // 僅正向成功時登記 LIFO 補償動作
            scope.register("CallCoreForward", "RollbackCore", () -> rollbackCore(ctx));
        } else if (coreRes.isUncertainError()) {
            markPendingReconciliation(ctx, "核心入帳通訊逾時或回應異常，為避免單邊帳已轉入待查證平帳佇列");
            return;
        } else {
            ctx.markTerminal(OmniCashFinalStatus.FAILED, 1, "核心入帳失敗");
            return;
        }

        // Step 2: CallCreditCardForward（失敗觸發補償；逾時先反查再決定成功/補償/待查證）
        NormalizedHostResponse cardRes;
        try {
            cardRes = stepRecorder.recordForward(FLOW_ID, "CallCreditCardForward", ctx, () ->
                    creditCardClient.executeCreditCardRepayment(ctx.toCreditCardRepaymentRequest("A")));
            ctx.setCreditCardResult(cardRes);
        } catch (Throwable ex) {
            stepRecorder.recordFailure(FLOW_ID, "CallCreditCardForward", ctx, ExecutionStatus.UN, ex);
            queryCreditCardAndDecide(ctx, scope);
            return;
        }

        // CheckCreditCardResult
        if (cardRes.isBusinessSuccess()) {
            ctx.markTerminal(OmniCashFinalStatus.SUCCESS, 0, "");
        } else if (cardRes.isUncertainError()) {
            queryCreditCardAndDecide(ctx, scope);
        } else {
            triggerCompensationAndDecide(ctx, scope);
        }
    }

    private void queryCreditCardAndDecide(OmniCashExecutionContext ctx, CompensationScope scope) {
        NormalizedHostResponse queryRes;
        try {
            queryRes = stepRecorder.recordForward(FLOW_ID, "QueryCreditCardStatus", ctx, () ->
                    creditCardClient.queryCreditCardRepaymentStatus(ctx.toCreditCardQueryRequest()));
            ctx.setCreditCardQueryResult(queryRes);
        } catch (Throwable ex) {
            markPendingReconciliation(ctx, "信用卡主機通訊逾時且狀態反查未果，為避免單邊帳已轉入待查證平帳佇列");
            return;
        }

        String hostTxStatus = queryRes.resultString("hostTxStatus");
        if (queryRes.isBusinessSuccess() && "SUCCESS".equals(hostTxStatus)) {
            ctx.markTerminal(OmniCashFinalStatus.SUCCESS, 0, "");
        } else if (queryRes.isBusinessSuccess()
                && ("NOT_FOUND".equals(hostTxStatus) || "FAILED".equals(hostTxStatus))) {
            triggerCompensationAndDecide(ctx, scope);
        } else {
            markPendingReconciliation(ctx, "信用卡主機通訊逾時且狀態反查未果，為避免單邊帳已轉入待查證平帳佇列");
        }
    }

    private void triggerCompensationAndDecide(OmniCashExecutionContext ctx, CompensationScope scope) {
        scope.compensateAll(); // LIFO 執行 RollbackCore 並記錄 L3 補償日誌
        NormalizedHostResponse rollbackRes = ctx.getRollbackResult();
        if (rollbackRes != null && rollbackRes.isBusinessSuccess()) {
            ctx.markTerminal(OmniCashFinalStatus.ROLLED_BACK, 1, "信用卡入帳失敗，已自動沖正核心入帳");
        } else {
            ctx.markTerminal(OmniCashFinalStatus.ROLLBACK_FAILED, 1, "Core rollback failed (LIFO compensation)");
            safeRaiseOpsAlert(ctx);
        }
    }

    private ExecutionStatus rollbackCore(OmniCashExecutionContext ctx) {
        NormalizedHostResponse res = stepRecorder.recordCompensation(
                FLOW_ID, "RollbackCore", "CallCoreForward", ctx, () ->
                        coreClient.executeCoreCashDepositRollback(ctx.toCoreRollbackRequest("B")));
        ctx.setRollbackResult(res);
        return res.isBusinessSuccess() ? ExecutionStatus.SU : ExecutionStatus.FA;
    }

    private void markPendingReconciliation(OmniCashExecutionContext ctx, String message) {
        ctx.markTerminal(OmniCashFinalStatus.PENDING_RECONCILIATION, 1, message);
    }

    private void safeRaiseOpsAlert(OmniCashExecutionContext ctx) {
        try {
            opsAlertService.raise(FLOW_ID, ctx.getBusinessKey(), ctx.getSequenceNumber(),
                    ctx.getFinalStatus().name(), ctx.getFinalMessage(), ctx.toMap());
        } catch (Throwable ignored) {
            // 原 Catch: java.lang.Throwable -> Succeed
        }
    }
}
```

> **觀察亮點**：對比原本 261 行 YAML 狀態機，轉譯出的純 Java 程式碼不到 130 行、零魔術字串狀態機切換、每一步都有強型別 DTO 與原生 IDE 除錯體驗，卻 100% 完整保留了「Status 矩陣 → UN 先查證後補償 → LIFO 補償 → L3 Step Journal → 補償失敗開立異常工單」全部金融級語意！

### 4.4 SpEL 運算式 AST 轉譯規則表

直接複用並匯出 `lib/projectSim/spelEngine.ts` 的遞迴下降 AST Parser，將 SpEL 精準轉為 Null-Safe Java（及未來 C#）：

| 原始 Seata SpEL 語法 | 解析後 `ExprIR` | Java 目標發射碼 | 未來 C# 目標發射碼 |
| --- | --- | --- | --- |
| `$.[amount]` / `[amount]` | `context-get('amount')` | `ctx.getAmount()`（已知欄位）或 `ctx.get("amount")` | `ctx.Amount` / `ctx.Get("amount")` |
| `$.#root` | `context-root` | `ctx.toMap()` | `ctx.ToDictionary()` |
| `[coreResult]?.get('status') == 0` | `binary('==', property-access(context-get('coreResult'), 'status', nullSafe=true), literal(0))` | `ExprOps.eq(ExprOps.prop(ctx.getCoreResult(), "status"), 0)` | `ctx.CoreResult?.Status == 0` |
| `$.[finalStatus] ?: 'ROLLBACK_FAILED'` | `elvis(context-get('finalStatus'), literal('ROLLBACK_FAILED'))` | `ExprOps.elvis(ctx.getFinalStatus(), "ROLLBACK_FAILED")` | `ctx.FinalStatus ?? "ROLLBACK_FAILED"` |
| `a == 'X' \|\| a == 'Y'` | `binary('\|\|', ...)` | `ExprOps.eq(a, "X") \|\| ExprOps.eq(a, "Y")` | `a == "X" \|\| a == "Y"` |
| `[field] matches '^[0-9]+$'` | `binary('matches', ...)` | `ExprOps.matches(ctx.getField(), "^[0-9]+$")` | `Regex.IsMatch(ctx.Field ?? "", "^[0-9]+$")` |
| `[list]?.size() > 0` | `binary('>', method-call(...), 0)` | `ExprOps.size(ctx.get("list")) > 0` | `(ctx.GetList("list")?.Count ?? 0) > 0` |
| 不支援的動態 SpEL（如 `T(java.lang.Math)`） | `raw-fallback` | 產出明確編譯提示註解 + `// TODO [CODEGEN-SPEL]` 並在匯出前診斷標紅警告 | 同左 |

### 4.5 Groovy `ScriptTask` 分層轉譯策略

實務專案（例如 `omni_cash_transaction.saga.yaml` 的 `AssembleOutputAndEnd`）常使用 Groovy `ScriptTask` 組裝最終回應與 HTTP Status。為了徹底做到「純 Java、零 Groovy 執行期依賴」，設計**三層分級處理策略**：

1. **Tier 1 — 確定性 Groovy 子集轉譯器（覆蓋 90%+ 實務腳本）**：
   - 支援語法：`def` / `int` / `String` / `boolean` 變數宣告、`if / else if / else`、Elvis `?:`、三元 `? :`、安全導覽 `?.`、Map 字面量 `[k: v]`、List 字面量 `[a, b]`、`map.remove('k')`、`map.put('k', v)`、`instanceof List`、`!isEmpty()`、`return expr`。
   - 以 `AssembleOutputAndEnd` 為例，直接自動轉譯為純 Java `assembleOutputAndEnd(OmniCashExecutionContext ctx)` 方法（零 Groovy 依賴、型別安全、無需手動修改即可編譯通過 21 個測試！）。
2. **Tier 2 — 混合模式（Partial Transpilation + Generation Gap Hook）**：
   - 若腳本包含複雜閉包（`.collect { ... }`、`.findAll { ... }`）或外部類別調用，轉譯器將可辨識部分轉為 Java，並將無法確定的片段抽至 `OmniCashFlowHooks.java`（人工擴充介面），註解保留 Groovy 原文，且在匯出前就緒度報告標示 `WARNING` 與確切行號。
3. **Tier 3 — 嚴格模式開關（Strict No-Manual-TODO Mode）**：
   - 使用者於匯出設定可勾選「若含無法 100% 轉譯的 ScriptTask 時阻斷匯出並顯示引導」，或選擇「選配引入 Groovy 退避依賴（Fallback Sandbox）」，讓不同治理等級團隊自由選擇。

### 4.6 既有 Feature `services/*.java` 與 `services/*.mock.js` 智慧融合策略

以 `examples/features/omni-cash-transaction/services/OmniCashBusinessRuleValidator.java` 為真實案例：

- **現況分析**：該檔已經包含 199 行完整金融規則（條件必填、金額 > 0、嚴格公曆日期、`postingDate >= transactionDate`、取消比對金額／遮罩身分證／卡號／營業日），原本 `import` 了 `com.example.platform.common.SensitiveDataMasker`、`com.example.transfer.workflow.BusinessRuleValidator` 與 `OpenApiSchemaValidator.ValidationError`。
- **智慧融合機制**：
  1. **AST / Import 重寫器（Java Source Adapter）**：偵測到 `services/*.java` 時，自動分析其 `package`、類別宣告、`implements` 介面與 `import`：
     - 將 `package` 改寫為 `{basePkg}.features.{featurePkg}.validator`（或 `service`）；
     - 將已知舊平台契約 `import`（如 `BusinessRuleValidator`、`ValidationError`、`SensitiveDataMasker`）自動映射重寫為 `{basePkg}.platform.spi.*` 對應類別；
     - 完整保留所有業務方法本體與註解！
  2. **外部未知依賴偵測**：若原始 `.java` 引用了非 JDK、非 Spring、非平台 SPI 的未知內部套件，於「匯出前就緒度診斷」明確列出未解析的 `import` 清單，供使用者選擇「保留原碼並手動補依賴」或「僅產生介面 Stub」。
  3. **僅有 `services/*.mock.js` 時**：解析匯出的 Bean 名稱與方法簽章（由 `projectLoader.ts` 已取得），自動產生對應的 Java `@Component` Skeleton 類別，並附上原始 JS 邏輯註解與對應單元測試骨架。
  4. **純缺失 Bean（無 `.java` 也無 `.mock.js`）**：根據 Saga `ServiceTask` 的 `Input` 參數個數／型別推導與模擬器設定中的 `customBeanStubs`，自動產生 `@Component` Stub Bean（含 `// TODO: Implement business logic`），確保產出的專案**永遠保證可編譯通過**！

---

## 5. 自動化測試、獨立 Mock Server 與行為等價性驗證

### 5.1 `tests/scenarios.yaml` → JUnit 5 整合測試自動轉譯

「專案模擬」中極具價值的 `tests/scenarios.yaml`（例如 21 個情境劇本）不該只停留在模擬器中！生成器將其完整轉譯為可執行的 JUnit 5 `@SpringBootTest` 測試套件：

| `scenarios.yaml` 結構 | 生成的 JUnit 5 測試碼 |
| --- | --- |
| `defaults.basePayload` + `vars: { seq: "{{nextSeq('SEQA1')}}" }` | `ScenarioTestHelper.basePayload()` + 唯一序號生成器 |
| `type: http` | `mockMvc.perform(post(...).header(...).content(...))` |
| `type: query` | `mockMvc.perform(get(...))` |
| `type: chaos` | 透過嵌入式 Mock Control API 動態套用 Chaos Override（如 Force 500 / Delay / Business Fail），測試結束於 `@AfterEach` 自動清除 |
| `type: admin_four_eyes` | 呼叫基底 `AdminAuditController` 之 Maker Propose + Checker Approve 端點（驗證同人覆核被拒、異人覆核成功轉 `RESOLVED`） |
| `expect.httpStatus` / `httpStatusIn` / `headers` | `MockMvcResultMatchers.status()` / `header().string(...)` |
| `expect.body`（含 `exists: false`、`notEquals`、`matches`、巢狀 `errors.0.error_code`） | `JsonPath` 斷言（`jsonPath("$._finalHttpCode").doesNotExist()`、`jsonPath("$.errors[0].error_code").value("E0024")`） |
| `expect.sqlite`（`l3CountGte`、`l3AllCommitted`、`l3HasCompensation`、`exceptionCaseExists`、`lockStatus`、`isBusinessLocked`、`reconViewContains`） | 直接透過 Spring 注入之 `StepJournalRepository`、`ExceptionCaseRepository`、`WorkflowBusinessLockService` 與 `JdbcTemplate` 查驗真實 DB 資料與 SQL View！ |

### 5.2 `specs/external/_mocks/*.rules.yaml` → 獨立 `mock-server-app`

為了讓生成的 Spring Boot 專案在**沒有真實外部核心主機／信用卡主機**的環境下也能直接啟動並接受 `curl` / Postman 實測，提供選配的 `mock-server-app` 模組（及測試期嵌入式 `EmbeddedRuleMockServer`）：

- 直接將各 Feature 的 `specs/external/*.yaml` 與 `_mocks/*.rules.yaml` 打包入資源目錄；
- 內建約 200 行輕量 Spring Boot Controller + **Spring 原生 `SpelExpressionParser`**（Java 原生就內建 SpringEL，與模擬器規則 100% 語法互通！），完整支援：
  - 依序評估 `when` SpEL 條件；
  - `${...}` 樣板渲染（`#root`, `#path`, `#query`, `#headers`, `#attempt`, `#uuid`, `#now`）；
  - `delayMs` 模擬主機延遲；
  - `/__mock/chaos` 動態 Chaos 注入控制端點（與 `tests/scenarios.yaml` 之 `chaos` 步驟直接連動）。
- 同時支援 `docker-compose up` 一鍵啟動 `app-runtime (:8080)` + `mock-server-app (:8091)`，開發者 30 秒內即可在真實 JVM 環境重現整個金融交易系統！

### 5.3 Golden Parity Verification（黃金行為等價驗證）

規劃於 CI 與本機驗證中建立「雙軌對照測試」：
1. 在「專案模擬」TypeScript 引擎跑完 `omni-cash-transaction` 全部 21 個劇本 → **21/21 PASS**。
2. 將同一個資料夾匯出為 Java Spring Boot 專案，執行 `mvn clean test` → **21/21 JUnit E2E PASS + ArchUnit 模組邊界測試 PASS**。
3. 另對第二個合成通用 Feature（例如 `order-fulfillment`）執行「增量匯出併入同一基底」，再次執行 `mvn clean test` → **兩個 Feature 同時共存且所有測試全數通過**，驗證多 Feature 基底架構的真實可行性！

---

## 6. 二次迭代、客製化保護與相關衍生功能規劃

### 6.1 Generation Gap Pattern 與 `.codegen-manifest.json`（安全二次匯出）

真實專案一定會歷經「匯出 v1 → 工程師修改部分程式碼 → 規格變更 → 重新匯出 v2」。為避免覆蓋人工客製程式碼，定義三級檔案所有權標記：

| 檔案分類 | 命名／標記慣例 | 重新匯出時的處理策略 |
| --- | --- | --- |
| **完全生成檔（Managed）** | 檔頭含 `@Generated("seata-saga-codegen")` + 登錄於 `.codegen-manifest.json` | 若磁碟 SHA-256 與 manifest 一致 → 安全靜默更新；若已被人工修改 → 標記為 `MODIFIED_BY_USER`，於 UI 顯示 Diff 讓使用者逐檔決定「覆蓋 / 略過 / 另存 `.generated`」 |
| **擴充掛鉤檔（Scaffold-Once）** | `*FlowHooks.java`、`application-prod.yml`、`Dockerfile` | 僅於檔案不存在時建立，後續重新匯出**永不覆蓋** |
| **人工擁有檔（User-Owned）** | 來自 Feature 原始 `services/*.java` 或開發者新增的自訂類別 | 永不刪除；若來源 Feature 的 `.java` 有更新，顯示雙向 Diff 供確認 |

### 6.2 匯出前就緒度診斷器（Pre-Export Readiness Analyzer）

在實際產生檔案前，對 `FeatureBlueprintIR` 執行靜態相容性掃描，產出結構化報告：

- **阻斷級（Blocking Error）**：
  - 缺少有效流程或無法解析的 OpenAPI 規格錯誤；
  - `groupId` / `artifactId` / `basePackage` 不符合 Java Identifier 規範；
  - 增量併入既有基底時偵測到 `featureId`、`workflowId` 或 REST Route 與既有 Feature 衝突。
- **警示級（Warning — 可匯出但需留意）**：
  - `ScriptTask` 含無法完全自動轉譯的動態 Groovy 語法（指出精確節點與行號，自動產生 Hook + TODO）；
  - `ServiceTask` 引用了缺失的自訂 Java Bean（提示將自動產生 Stub Bean）；
  - 原始 `services/*.java` 含未知第三方 `import`；
  - 流程圖存在真正回邊（Cycle），將以有界迴圈轉譯。
- **量化指標摘要**：
  - SpEL 自動轉譯率（如 `100% (24/24)`）、ScriptTask 轉譯率、OpenAPI 強型別覆蓋率、預估產出檔案數與模組結構預覽。

### 6.3 雙運行模式能力矩陣

延續「專案模擬」既有對靜態部署（GitHub Pages）與本機伺服器（Next.js Dev / VS Code `.vsix`）的雙模設計：

| 能力項目 | 純瀏覽器／GitHub Pages 靜態模式 | 本機 Node.js / VS Code 擴充套件模式 |
| --- | --- | --- |
| IR 分析、就緒度診斷、純 Java 程式碼生成 | ✅ 100% 瀏覽器端即時執行 | ✅ 100% 執行 |
| 線上虛擬檔案樹預覽、語法高亮、差異比對 | ✅ 支援 | ✅ 支援 |
| 一鍵打包下載 `.zip`（複用 `buildZipArchive`） | ✅ 支援 | ✅ 支援 |
| 透過 File System Access API 直寫本機資料夾／增量併入既有基底 | ✅ 支援（Chromium / Edge） | ✅ 支援 |
| **實機編譯與測試驗證（`mvn compile` / `mvn test`）** | 顯示本機執行指令提示（安全降級） | ✅ 透過 `/api/project-sim/codegen/verify` 寫入暫存工作區並串流回報 Maven 編譯與 JUnit 結果（需偵測本機 `java` + `mvn`） |

### 6.4 延伸高價值相關功能（一併納入規劃版圖）

1. **多 Feature 批次打包工作區（Multi-Feature Workspace Export）**：允許在匯出精靈中額外加入多個本地 Feature 資料夾（或內建範例），一次匯出「單一基底＋多個 Feature 模組」的完整專案，並自動檢查跨 Feature 路由與名稱衝突。
2. **多資料庫方言一鍵切換（Database Dialect Selector）**：
   - `H2`（零原生依賴、JVM 內嵌、Windows/macOS/Linux 最穩開箱即跑 — 預設推薦）；
   - `SQLite`（與既有模擬器與 `db/manual/*.sql` 高度一致）；
   - `PostgreSQL` / `MSSQL`（自動切換對應 `db/manual-mssql/` View 腳本、JDBC Driver 與連線池設定）。
3. **建置工具與 Java 版本選項**：
   - 預設 **Java 21 + Maven**（最符合企業現況），預留 **Java 17** 相容模式（自動降級 `record` / `switch` / Virtual Threads 寫法）與 **Gradle (Kotlin DSL)** 模板擴充點。
4. **企業可觀測性與開箱文件**：
   - 內建 Springdoc OpenAPI UI（`/swagger-ui.html` 自動彙整所有已載入 Feature 的 OpenAPI 規格）；
   - 內建 Spring Boot Actuator（`/actuator/health`、`/actuator/info` 列出已掛載的 Feature 清單與版本號、`/actuator/metrics`）；
   - 自動為每個 Feature 生成 `README.md` 與對應情境的 `curl` 測試指令集。

---

## 7. 「專案模擬」前端 UI/UX 與系統整合設計

### 7.1 入口整合位置

在 `components/projectSim/ProjectSimulatorView.tsx` 的 **Project Context Ribbon** 右側操作列（位於「本機 Port」與「熱套用畫布」附近）新增醒目但不干擾日常模擬的動作按鈕：

- 按鈕名稱：**「匯出專案（Code Export）」**（圖示：`PackagePlus` / `FileCode2`），點擊開啟全螢幕級互動對話框或專屬檢視面板（**Export Studio**）。
- 同時於「契約診斷（Validator）」分頁底部提供快捷導引：「契約全數通過 ✓ → 立即轉譯為獨立 Java Spring Boot 專案」。

### 7.2 Export Studio 四階段互動工作流

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│  專案程式碼轉譯與匯出工作台（Project Codegen Studio）        [omni-cash-transaction] │
├──────────────────────────┬───────────────────────────────────────────────────┤
│ 左側配置與步驟欄 (360px)   │ 右側即時預覽與診斷區 (Flex-1)                      │
│                          │                                                   │
│ ① 目標技術棧與匯出模式     │ [分頁 A: 就緒度診斷] [分頁 B: 檔案樹與程式碼預覽]    │
│   ● Java Spring Boot 3.4 │ [分頁 C: 併入 Diff 預覽] [分頁 D: 本機編譯驗證]      │
│   ○ .NET ASP.NET Core    │                                                   │
│     (Roadmap / 架構已預留) │ ┌───────────────────┬───────────────────────────┐ │
│                          │ │ 專案檔案樹 (68 檔) │ OmniCashTransaction...java│ │
│   匯出模式：              │ │ ▸ 基底 platform-spi│ 1  @Service               │ │
│   [完整專案 (基底+Feature)]│ │ ▸ 基底 platform-core│ 2  public class Omni...  │ │
│   [僅匯出 Feature 模組包] │ │ ▾ feature-omni-cash│ 3    private final ...    │ │
│   [僅匯出基底平台]        │ │   ▾ orchestration/ │ 4    public EntryResult   │ │
│                          │ │     • OmniCash... │ 5      execute(...) {     │ │
│ ② 專案座標與環境參數       │ │     • DepositFlow │ 6      ...                │ │
│   GroupId: com.example   │ │     • CancelFlow  │                           │ │
│   ArtifactId: repayment  │ │ ▸ app-runtime     │  [複製] [依層級篩選]       │ │
│   Java: [21 LTS ▼]       │ │ ▸ mock-server-app │                           │ │
│   DB:   [H2 / SQLite ▼]  │ └───────────────────┴───────────────────────────┘ │
│   ☑ 包含 JUnit E2E 測試   │                                                   │
│   ☑ 包含獨立 Mock Server  │  統計：SpEL 轉譯 24/24 (100%) · ScriptTask 1/1    │
│   ☑ 包含 Docker / Compose│        既有 .java 融合 1/1 · 0 阻斷錯誤 · 0 警告    │
│                          │                                                   │
│ ③ 交付動作                │                                                   │
│  [⬇ 下載獨立專案 ZIP]     │                                                   │
│  [📁 直寫／併入本機資料夾] │                                                   │
│  [▶ 本機實機編譯驗證]     │                                                   │
└──────────────────────────┴───────────────────────────────────────────────────┘
```

### 7.3 本專案程式碼模組規劃（清晰分離，零污染現有模擬引擎）

```text
lib/projectSim/codegen/
├── ir/
│   ├── types.ts                        # FeatureBlueprintIR / StructuredStmtIR / ExprIR / GeneratedProjectTree
│   ├── schemaAnalyzer.ts               # OpenAPI 3 Schema → 強型別 DataModelIR（支援 $ref / allOf / enum / pattern）
│   ├── spelToIr.ts                     # 橋接 lib/projectSim/spelEngine.ts AST → 語言無關 ExprIR
│   ├── groovySubsetParser.ts           # 確定性 Groovy ScriptTask 子集解析器 → ScriptStmtIR
│   ├── cfgLowering.ts                  # Saga 圖 → Post-Dominator 分析 → StructuredStmtIR（核心降階演算法）
│   ├── irBuilder.ts                    # 整合 LoadedProjectBundle → FeatureBlueprintIR
│   └── readinessAnalyzer.ts            # 匯出前就緒度與相容性診斷器
├── registry.ts                         # CodegenTargetPlugin 註冊表（支援 java-spring-boot / 預留 dotnet-aspnet-core）
├── manifest.ts                         # .codegen-manifest.json 生成、SHA-256 雜湊與增量併入 Diff 引擎
├── targets/
│   ├── javaSpringBoot/
│   │   ├── index.ts                    # JavaSpringBootTargetPlugin 主入口
│   │   ├── javaExprEmitter.ts          # ExprIR → Null-Safe Java 運算式發射器
│   │   ├── javaScriptEmitter.ts        # ScriptStmtIR → 純 Java 方法發射器
│   │   ├── javaDtoEmitter.ts           # DataModelIR → Java record + Jakarta Validation + Jackson DTO
│   │   ├── javaFlowEmitter.ts          # StructuredStmtIR → 純 Java Orchestrator & Child Flow 類別
│   │   ├── javaControllerEmitter.ts    # EntryEndpointIR → Spring @RestController
│   │   ├── javaClientEmitter.ts        # ExternalClientIR → 強型別 RestClient 類別
│   │   ├── javaServiceAdapter.ts       # 既有 services/*.java Package/Import 智慧融合與 Stub 生成
│   │   ├── javaScenarioTestEmitter.ts  # tests/scenarios.yaml → JUnit 5 + MockMvc 測試套件
│   │   ├── platformBaseTemplates.ts    # platform-spi + platform-core + app-runtime + Flyway 模板
│   │   ├── mockServerTemplates.ts      # 選配獨立 mock-server-app 模板
│   │   ├── buildFilesEmitter.ts        # Parent/Module pom.xml、Dockerfile、docker-compose.yml、合併腳本、README
│   │   └── javaSpringBoot.test.ts      # 單元測試與黃金快照測試
│   └── dotnetAspNetCore/               # （未來擴充目錄，本期僅預留介面與註冊 Stub）
│       └── README.md
└── server/
    └── localVerifyRunner.ts            # 選配本機 Node.js API：寫入 temp dir 並安全執行 mvn compile/test 驗證

components/projectSim/codegen/
├── ProjectExportStudioDialog.tsx       # 匯出工作台主介面（左配置 + 右預覽/診斷/Diff/驗證）
├── ExportReadinessView.tsx             # 就緒度診斷報告面板
├── GeneratedFileTreePreview.tsx        # 依層級分組之虛擬檔案樹與程式碼預覽器
└── MergeDiffPreview.tsx                # 增量併入既有基底專案之檔案差異檢視器

app/api/project-sim/codegen/
└── verify/route.ts                     # 本機開發環境實機 Maven 編譯／測試驗證端點（靜態版自動略過）
```

---

## 8. 技術風險、邊界條件與緩解策略

| # | 風險與技術挑戰 | 潛在影響 | 緩解策略 |
| --- | --- | --- | --- |
| 1 | **任意複雜拓樸（非結構化跳轉、多重交叉匯合、循環回邊）** | 單純樹狀展開可能導致程式碼指數膨脹或無法表示回邊 | 採用 **Post-Dominator 匯合分析 + 共享區段自動抽離 `private` Helper 方法 + DFS 回邊偵測（局部有界迴圈）**，確保線性程式碼大小且可讀性極佳 |
| 2 | **非標準 Groovy `ScriptTask` 語法** | 無法完全自動轉譯為純 Java，導致編譯失敗 | 分層策略：Tier 1 覆蓋常見組裝語法（完整支援 `omni-cash-transaction`）；Tier 2 無法辨識片段自動隔離至 `*FlowHooks.java` 並附原文註解與就緒度警告，不阻斷其餘模組編譯 |
| 3 | **既有 `services/*.java` 引用舊平台內部類別或外部套件** | 直接複製進 Feature 模組會造成 `cannot find symbol` 編譯錯誤 | `platform-spi` 對齊既有核心介面簽章（`BusinessRuleValidator`、`ValidationError`、`SensitiveDataMasker`），並透過 `javaServiceAdapter` 自動重寫 `package`/`import`；未知外部相依於匯出前診斷標示 |
| 4 | **OpenAPI Schema 欄位型別不完整或使用 `allOf` / 匿名巢狀物件** | 產出的 Java DTO 缺少欄位或型別不符 | `schemaAnalyzer.ts` 完整展開 `$ref` 與 `allOf`（如 `CoreCashDepositRollbackRequest`），對未知物件退避為 `Map<String, Object>` 並支援 `@JsonAnyGetter/@JsonAnySetter` 保留未宣告欄位 |
| 5 | **跨資料庫 SQL View 方言差異（SQLite `json_extract` vs H2 vs PostgreSQL vs MSSQL）** | 測試或啟動階段執行 `omni_cash_transaction_view.sql` 語法報錯 | 基底 `FeatureSqlMigrationRunner` 依 `spring.datasource` 方言自動對應 `db/manual/`（SQLite）、`db/manual-mssql/`（MSSQL），並為 H2 / PostgreSQL 自動轉譯或提供標準化 View 模板 |
| 6 | **增量併入既有基底時覆蓋人工修改或破壞 `pom.xml`** | 開發者客製化程式碼遺失或 Maven XML 損毀 | 強制使用 `.codegen-manifest.json` SHA-256 校驗＋Generation Gap 隔離；`pom.xml` 修改採確定性標記區塊（`<!-- @codegen:feature-modules:start/end -->`）並於寫入前展示 Diff 預覽 |
| 7 | **本機實機驗證 API（執行 `mvn`）的安全風險** | 命令注入或寫出暫存目錄外 | 僅限本機 loopback 呼叫、寫入嚴格限定於系統獨立 temp directory（執行完可清理）、使用參數陣列 `spawn('mvn', [...])` 禁止 shell 拼接、固定白名單目標（僅允許 `test-compile` / `test`）與執行逾時限制 |

---

## 9. 分階段建置路線圖與驗收標準（DoD）

### 分階段建置規劃

| 階段 | 週期定位 | 核心交付物 | 階段驗收標準（DoD） |
| --- | --- | --- | --- |
| **Phase 0：架構契約與 IR 定案** | 基礎期 | 1. 定案 `FeatureBlueprintIR`、`StructuredStmtIR`、`ExprIR` 型別定義<br>2. 匯出 `spelEngine.ts` AST 供 `spelToIr.ts` 複用<br>3. 設計並手動驗證最小可編譯 Java Spring Boot 參考骨架（`platform-spi` + `platform-core` + `feature-sample` + `app-runtime`） | 參考骨架於本機通過 `mvn clean test`；所有 `platform-spi` 介面與既有 `OmniCashBusinessRuleValidator.java` 100% 相容 |
| **Phase 1：Front-End IR 與流程降階引擎** | 編譯器核心 | 1. `schemaAnalyzer.ts`（含 `$ref`/`allOf`/Validation）<br>2. `spelToIr.ts` + `groovySubsetParser.ts`<br>3. `cfgLowering.ts`（Post-Dominator、Helper 抽離、LIFO 補償、回邊偵測）<br>4. `readinessAnalyzer.ts` 匯出前診斷 | `node --test` 完整覆蓋 IR 轉換、SpEL AST 轉譯、Groovy `AssembleOutputAndEnd` 轉譯與多種 CFG 拓樸（線性、Diamond、Fan-In、補償、巢狀 Subflow、迴圈） |
| **Phase 2：Java Spring Boot 完整發射器（基底＋Feature）** | 目標語言主實作 | 1. `platform-spi` 與 `platform-core` 完整模板（Gateway、CompensationScope、RestClient、Locks、Audit、Four-Eyes、Reconciliation、Flyway）<br>2. Feature 發射器（Controller、DTO、純 Java Orchestrator/Flows、External Clients、`javaServiceAdapter`）<br>3. `app-runtime` + `mock-server-app` + `Dockerfile` / `docker-compose.yml` | 對 `omni-cash-transaction` 執行轉譯後，**零手動修改**直接執行 `mvn clean package` 成功打包，且 `java -jar` 與 `mock-server-app` 啟動正常、`/swagger-ui.html` 與 Entry API 可實際回應 |
| **Phase 3：自動化測試轉譯與多 Feature 增量併入** | 等價驗證與擴充能力 | 1. `javaScenarioTestEmitter.ts`（`scenarios.yaml` → JUnit 5 + MockMvc）<br>2. `ArchUnit` 模組邊界測試生成<br>3. 支援 `feature-module-only` 增量匯出模式、`.codegen-manifest.json` 與 `register-feature.sh/.ps1` 自動合併腳本 | **Golden Parity 達成**：匯出 `omni-cash-transaction` 後執行 `mvn test` **21/21 劇本全綠**；再增量匯出第二個通用 Feature 併入同一基底，雙 Feature 共存且全數測試通過 |
| **Phase 4：「專案模擬」UI Export Studio 與本機驗證** | 前端整合與體驗 | 1. `ProjectExportStudioDialog`（4 步設定、就緒度面板、虛擬檔案樹語法預覽、Diff 預覽）<br>2. ZIP 下載 + File System Access API 直寫／智慧併入既有基底<br>3. 選配 `/api/project-sim/codegen/verify` 本機實機編譯測試串流（含 VS Code VSIX 本地伺服器支援） | Playwright E2E 驗證完整匯出流程、無 Console 錯誤；靜態版（GitHub Pages）可正常下載完整 ZIP，本機版可觸發實機驗證 |
| **Phase 5：多 Feature 工作區與 .NET Target 插件擴充** | 生態擴充期 | 1. 多 Feature 批次打包工作區<br>2. 實作 `DotNetAspNetCoreTargetPlugin`（.NET 8/9 Solution：`Platform.Spi` + `Platform.Core` + `Features/Feature.*` + `Host.App` + xUnit + WireMock.Net）<br>3. Gradle (Kotlin DSL) 選項 | 以同一份 `FeatureBlueprintIR` 同時產出 Java Spring Boot 與 .NET ASP.NET Core 兩套獨立專案，分別通過 `mvn test` 與 `dotnet test` |

### 總體最終驗收清單（Definition of Done）

- [ ] **純 Java、零狀態機**：產出專案 `pom.xml` 與原始碼中無任何 `seata-saga` 執行期依賴，流程由清晰可讀的純 Java Orchestrator + `CompensationScope` 實作。
- [ ] **基底與 Feature 物理隔離**：`platform-spi`、`platform-core`、`features/feature-<id>`、`app-runtime` 各自獨立成模組，並由 `ArchUnit` 在編譯測試階段守護邊界。
- [ ] **新增 Feature 零侵入**：實測將第二個 Feature 透過「僅匯出 Feature 模組」模式併入既有基底後，基底核心程式碼零修改即可共同編譯與啟動。
- [ ] **開箱即編譯、即運行、即通過測試**：`omni-cash-transaction` 匯出後不經人工改碼即可通過 `mvn clean test`（涵蓋全部 21 個 E2E 情境劇本）。
- [ ] **既有資產完整遷移**：`services/OmniCashBusinessRuleValidator.java`、OpenAPI 規格、Mock 規則、對帳 Profile、SQL View 與 Four-Eyes 異常工單機制皆完整落地至產出專案。
- [ ] **多目標架構就緒**：核心 IR 與 UI 精靈與 Java 解耦，新增 `.NET` 目標僅需註冊新的 `CodegenTargetPlugin`。
- [ ] **離線與雙模相容**：純瀏覽器／GitHub Pages 靜態建置與 VS Code `.vsix` 離線環境皆可穩定匯出完整專案包。
