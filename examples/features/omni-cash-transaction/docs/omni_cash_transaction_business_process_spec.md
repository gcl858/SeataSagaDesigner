# 信用卡臨櫃現金繳款（omni-cash-transaction）完整業務流程與系統架構規格書

> **專案名稱**：`seata_saga_project`  
> **特徵模組**：`features/omni-cash-transaction`（信用卡臨櫃現金繳款與取消）  
> **技術棧架構**：Java 21 + Spring Boot 4.1.2 + Apache Seata Saga 2.6.0（Zero-TC 本地狀態機模式）  
> **雙軌資料庫**：SQLite 3.x（WAL 模式 / 本地與測試）＋ Microsoft SQL Server 2019+（UAT 與生產正式環境）  
> **規格標準**：OpenAPI 3.0.3 Contract-First、Seata 原生狀態映射與 LIFO 補償、終點 `_finalHttpCode` 統一算碼、零侵入自治特徵外掛

---

## 目錄

1. [業務背景、核心術語與交易參與方定義](#1-業務背景核心術語與交易參與方定義)
2. [OpenAPI 契約定義與動態路由機制](#2-openapi-契約定義與動態路由機制)
3. [雙層校驗機制 (Two-Tier Validation)](#3-雙層校驗機制-two-tier-validation)
4. [端到端業務生命週期與流程決策樹](#4-端到端業務生命週期與流程決策樹)
5. [Apache Seata Saga 狀態機機制與 LIFO 原生補償深度剖析](#5-apache-seata-saga-狀態機機制與-lifo-原生補償深度剖析)
6. [資料庫 Table 存取時序與 CRUD 矩陣 (五表一視圖)](#6-資料庫-table-存取時序與-crud-矩陣-五表一視圖)
7. [狀態轉換矩陣與終端 HTTP 狀態碼映射](#7-狀態轉換矩陣與終端-http-狀態碼映射)
8. [高可用、故障恢復與運維告警機制](#8-高可用故障恢復與運維告警機制)
9. [敏感資料脫敏 (PII Masking) 與金融審計規範](#9-敏感資料脫敏-pii-masking-與金融審計規範)
10. [獨立對帳監控微服務 (:8090) 與視覺化控制台](#10-獨立對帳監控微服務-8090-與視覺化控制台)
11. [完整測試情境清單與整合驗證 (17 個場景)](#11-完整測試情境清單與整合驗證-17-個場景)
12. [架構演進：從 SonataFlow 走向 Seata Saga Zero-TC](#12-架構演進從-sonataflow-走向-seata-saga-zero-tc)

---

## 1. 業務背景、核心術語與交易參與方定義

### 1.1 業務背景
本特徵模組（`omni-cash-transaction`）專為金融機構分行臨櫃（Teller Window）或智慧櫃員機之現金繳納信用卡款業務設計。
在傳統金融長事務架構中，臨櫃現金繳款涵蓋**核心帳務系統**（借記分行現金箱庫存／貸記內部過渡帳）與**信用卡主機系統**（恢復持卡人信用額度／銷帳入帳）兩個異質獨立子系統。任何一側失敗或逾時，均可能造成客戶現金被收納但信用卡額度未恢復、或是額度已放行但現金未入帳之嚴重帳務不平衡風險。

本特徵透過 **Apache Seata Saga 原生長事務機制**，確保在跨系統分散式環境下達成「最終一致性（Eventual Consistency）」：
1. **正向繳款（operationType=A）**：依序調用核心帳務現金入帳與信用卡還款；若信用卡端失敗，自動逆序（LIFO）沖正核心入帳。
2. **主動取消（operationType=B）**：當日櫃員誤操作或客戶撤銷繳款時，先反查驗證原交易合法性，再依序執行核心沖正與信用卡沖銷；若信用卡沖銷失敗，自動回補核心沖正。

### 1.2 參與實體與系統邊界
```mermaid
flowchart LR
    Teller["臨櫃行員 / 櫃員終端 (Client)"]
    Gateway["線上交易應用 (:8080)<br/>InternalOpenApiDynamicRouter"]
    Saga["Seata Saga Engine<br/>Zero-TC Local State Machine"]
    CoreAccount["核心帳務主機 (Core Account)<br/>/CoreAccount/.../CashDeposit"]
    CreditCard["信用卡主機 (Credit Card)<br/>/CreditCard/.../Repayment"]
    ReconDB[("雙軌儲存庫 (DB)<br/>SQLite WAL / SQL Server")]
    ReconApp["獨立對帳微服務 (:8090)<br/>Web 視覺化審計平台"]

    Teller -->|"HTTP POST (統一入口)"| Gateway
    Gateway -->|"啟動狀態機"| Saga
    Saga -->|"調用 OpenAPI"| CoreAccount
    Saga -->|"調用 OpenAPI"| CreditCard
    Saga -->|"單次寫入 / 狀態持久化"| ReconDB
    ReconApp -->|"唯讀查詢"| ReconDB
```

| 系統參與方 | 職責與系統邊界 |
| :--- | :--- |
| **臨櫃終端 (Teller)** | 採單一統一入口 `POST /Omni/{creditcardid}/Repayment/Execute` 發送交易，接收標準化 JSON 回執與 HTTP 狀態碼。 |
| **動態路由層 (`InternalOpenApiDynamicRouter`)** | 動態解析 OpenAPI 契約、綁定端點、依 `sequenceNumber` 提取 Business Key、防範重複業務鍵衝突 (HTTP 409)。 |
| **Seata Saga 引擎** | 內嵌於 JVM 的 Zero-TC 狀態機引擎，無須部署外部協調器；負責狀態節點跳轉、輸入輸出轉換與 LIFO 補償鏈調度。 |
| **核心帳務主機 (Core Account)** | 提供現金入帳 (`/CashDeposit/Execute`) 與回沖/沖正 (`/CashDeposit/Rollback`) 介面。 |
| **信用卡主機 (Credit Card)** | 提供信用卡額度恢復 (`/Repayment/Execute`) 與額度沖銷 (`/Repayment/Rollback`) 介面。 |
| **雙軌資料庫 (SQLite / MSSQL)** | 儲存狀態機定義、執行實例、高性能步驟日誌與對帳審計主檔。 |
| **對帳微服務 (`reconciliation-app`)** | 獨立於交易程序的 `:8090` 服務，以唯讀模式連線資料庫，提供即時狀態監控、節點追蹤與 CSV 匯出。 |

---

## 2. OpenAPI 契約定義與動態路由機制

### 2.1 契約即單一真實來源 (Contract-First SSOT)
所有外部進入系統的請求與本系統對外調用的請求，皆以 OpenAPI 3.0.3 YAML 檔案作為唯一的系統契約規格：
- **對外統一入口契約**：`specs/internal/omni_repayment_api.yaml`
- **核心主機依賴契約**：`specs/external/core_account_cash_deposit_api.yaml`
- **信用卡主機依賴契約**：`specs/external/credit_card_repayment_api.yaml`

### 2.2 動態路由解析機制 (`InternalOpenApiDynamicRouter`)
傳統 Spring 應用程式需針對每個業務端點撰寫 `@RestController`。本架構透過 `InternalOpenApiDynamicRouter` 實現**零侵入動態註冊**：
1. **規格掃描**：系統開機或收到 `FeatureReloadedEvent` 時，自動掃描 `features/*/specs/internal/*.yaml`。
2. **多 Method 動態註冊**：支援 `POST`, `PUT`, `PATCH`, `GET`, `DELETE`，向 Spring MVC `RequestMappingHandlerMapping` 動態註冊端點。
3. **路徑與 Payload 合併**：自動將 URL Path 變數（如 `{creditcardid}`）、Query 參數與 Request Body 合併為單一 Context Map。
4. **業務鍵 (Business Key) 提取**：
   依據 OpenAPI 標籤宣告 `x-business-key-field: sequenceNumber` 與 `x-business-key-mode: unique` 提取唯一業務鍵：
   $$\text{BusinessKey} = \text{payload.get}(\text{"sequenceNumber"})$$
5. **重複鍵 409 防護**：
   若相同 `sequenceNumber` 重複發送，底層資料庫觸發 `uq_seata_sm_inst_bkey` 唯一約束衝突，動態路由層捕獲後直接轉換為標準 HTTP 409 Conflict：
   ```json
   {
     "status": 1,
     "finalStatus": "DUPLICATE_BUSINESS_KEY",
     "message": "業務鍵重複或交易已受理",
     "businessKey": "A1234567890000015061655"
   }
   ```

### 2.3 對外統一介面定義
- **端點 URL**：`POST /Omni/{creditcardid}/Repayment/Execute`
- **路徑參數**：`creditcardid`（信用卡號或統一編號，10~19 碼）
- **核心請求體 (`OmniRepaymentRequest`)**：

| 欄位名稱 | 型別 | 必填 | 格式/正則 | 說明 |
| :--- | :---: | :---: | :--- | :--- |
| `partyId` | String | 是 | `^[A-Z][0-9]{9}$` | 持卡人身分證字號（10 碼） |
| `branchCode` | String | 是 | `^[0-9]{3}$` | 交易分行代碼（3 碼數字） |
| `transactionDate` | String | 是 | `^[0-9]{8}$` | 交易日期（YYYYMMDD） |
| `transactionDateTime` | String | 是 | `^[0-9]{8}$` | 交易時間（HHmmssSS） |
| `postingDayType` | String | 是 | `^[AB]$` | 帳務日別（A: 當日帳 / B: 次日帳） |
| `postingDate` | String | 是 | `^[0-9]{8}$` | 帳務日期（YYYYMMDD） |
| `paymentSourceCode` | String | 是 | `^[A-Z0-9]{1,5}$` | 繳款來源代碼（如 2500P） |
| `operationType` | String | 是 | `^[AB]$` | **A: 現金繳款 / B: 主動取消** |
| `amount` | String | 是 | `^[0-9]{1,12}$` | 交易金額（單位：分，左側補零） |
| `sequenceNumber` | String | 是 | `^[A-Za-z0-9_]{13,32}$` | 本筆交易唯一序號（業務鍵） |
| `originalSequenceNumber`| String | **條件** | `^[A-Za-z0-9_]{13,32}$` | **原交易序號（operationType=B 必填；A 嚴禁填寫）** |

---

## 3. 雙層校驗機制 (Two-Tier Validation)

為落實嚴謹的金融防禦體系，系統在進入核心長事務前實施雙層校驗架構：

```mermaid
flowchart TD
    Req[客戶端請求 Payload] --> Tier1[第一層：OpenApiSchemaValidator]
    Tier1 -->|格式不符 / 必填缺失 / 正則錯誤| Rej1[注入 REJECTED_VALIDATION<br/>HTTP 400 Bad Request]
    Tier1 -->|Schema 校驗通過| Tier2[第二層：OmniCashBusinessRuleValidator]
    Tier2 -->|B 缺少原序號 / A 夾帶原序號| Rej2[注入 REJECTED_VALIDATION<br/>HTTP 400 Bad Request]
    Tier2 -->|條件必填檢核通過| Dispatch[進入 DispatchOperation 分流]
```

> [!IMPORTANT]
> **第 3 章說明的是「校驗內容」，不代表「執行位置」。**  
> 第一層與第二層校驗程式碼實際位於 `OpenApiSchemaValidator.doValidate()` 內部的三個步驟之中，由平台以 `workflowId` 分派對應的 `BusinessRuleValidator` 實作。
> 該同一份校驗邏輯在架構上有**兩個執行位置**：動態路由層的 **Pre-Flight 攔截**（主要路徑）與狀態機層的 **`ValidateInput` 節點**（備援防護網）。完整觸發時機與執行順序請見 [3.3 前置輸入規則的觸發時機](#33-前置輸入規則的觸發時機) 與 [3.4 與 ValidateInput 節點的關係與執行順序](#34-與-validateinput-節點的關係與執行順序)。

### 3.1 第一層：OpenAPI Schema 嚴格型別校驗
由平台通用服務 `OpenApiSchemaValidator` 執行：
1. **全型別覆蓋**：完整校驗 String, Integer, Number, Boolean, Object, Array。
2. **正則快取最佳化**：內部建立 `ConcurrentHashMap<String, Pattern>` 快取，編譯過的正則表達式不再重複開銷。
3. **零假資料機制**：全面遵循真實 OpenAPI 定義，無任何 `FAIL_` 後門。

### 3.2 第二層：金融前置防呆與取消資格業務規則校驗 (`OmniCashBusinessRuleValidator`)
存放於特徵目錄 `services/OmniCashBusinessRuleValidator.java`，實作 `BusinessRuleValidator` 介面：
- **前置輸入規則**：
  - `E0002`（條件必填）：`operationType == "B"` 時 `originalSequenceNumber` 必填；`operationType == "A"` 時不得填寫。
  - `E0003`（金額防呆）：`amount` 數值必須大於 `0`（攔截全零金額）。
  - `E0004`（嚴格日期）：`transactionDate` 與 `postingDate` 須為合法公曆日期（攔截如 `20260230`）。
  - `E0005`（日期序位）：`postingDate` 不得早於 `transactionDate`。
  - `E0006`（序號防自指）：`operationType == "B"` 時 `sequenceNumber` 不得等於 `originalSequenceNumber`。
- **主動取消資格比對 (`validateCancellationMatch`)**：
  - `E0044`：原交易必須為 `SUCCESS` 且未被取消。
  - `E0041`：取消金額必須與原交易金額完全一致。
  - `E0042`：取消交易 `partyId` 與 `creditcardid` 必須與原交易一致。
  - `E0043`：交易營業日 (`transactionDate`) 須與原交易一致（限當日臨櫃取消）。
- **防併發雙重取消鎖 (`workflow_business_lock`)**：透過 `(workflow_id, 'CANCEL', originalSequenceNumber)` 主鍵鎖阻擋併發競爭；取消成功轉為 `COMMITTED`，若取消失敗/回補成功則釋放 `ACTIVE` 鎖允許重新取消。

### 3.2.1 入口層拒絕錯誤碼（非業務規則，平台層寫入 L2 稽核）
| 錯誤碼 | 觸發情境 | HTTP | 說明 |
| :---: | :--- | :---: | :--- |
| `E0001` | Pre-Flight 驗證失敗（格式/必填/防呆） | 400 | 一般輸入驗證拒絕 |
| `E0007` | 請求本文 JSON 語法錯誤（無法解析） | 400 | 由 `GlobalWorkflowExceptionHandler` 寫入，日誌含完整 stack trace |
| `E0008` | 重複業務鍵（`DUPLICATE_BUSINESS_KEY`） | 409 | 由 `InternalOpenApiDynamicRouter` 寫入，記錄原請求內容與 `correlation_id` |

> 上述三類拒絕紀錄皆以 `engine_status='PREFLIGHT'` 寫入 `workflow_execution_log`，
> **不佔用** `sequenceNumber` 唯一業務鍵，且**不會遮蔽**同一業務鍵的真實交易紀錄
> （所有以 `business_key` 反查交易狀態的作業皆排除 `PREFLIGHT` 紀錄）。

### 3.3 前置輸入規則的觸發時機

第二層「前置輸入規則」（`E0002`～`E0006`）**並非獨立的 Saga 節點**，而是內嵌於第一層 `OpenApiSchemaValidator.doValidate()` 的**步驟 3**，因此其執行時機等同於「OpenAPI Schema 校驗」的執行時機：

````java
// domain-transfer/transfer-workflow/.../OpenApiSchemaValidator.java
private List<ValidationError> doValidate(String workflowId, WorkflowSchemaInfo schemaInfo, JsonNode payload) {
    // 1. 驗證 Path / Query Parameters
    // 2. 驗證 RequestBody Schema（含 allOf / 巢狀物件 / 陣列）
    // 3. 業務條件式驗證（由特徵服務注入）★「前置輸入規則」在此被執行
    BusinessRuleValidator rule = ruleDispatchCache.get(workflowId);
    if (rule != null) {
        errors.addAll(rule.validate(payload));
    }
    return errors;
}
````

平台以 `workflowId` 為鍵分派：`OmniCashBusinessRuleValidator.workflowId()` 回傳 `omni_cash_transaction`（見 `services/OmniCashBusinessRuleValidator.java`），故**只有 `workflowId` 對得上的規則才會被執行**。

此校驗共有兩條執行路徑：

| 路徑 | 觸發點 | 說明 |
| :--- | :--- | :--- |
| **A. Pre-Flight（主要路徑）** | `InternalOpenApiDynamicRouter`（`platform-security`） | 請求進入 Seata 引擎**之前**攔截。開關 `myhello.router.pre-flight-validation`（預設 `true`）。失敗即回 HTTP 400 `REJECTED_VALIDATION`，寫入 L2 `PREFLIGHT-<uuid>` 紀錄，**不佔用 `sequenceNumber` 唯一業務鍵**。 |
| **B. 狀態機內 `ValidateInput` 節點** | `statelang/omni_cash_transaction.saga.yaml` | 僅在 Pre-Flight 被停用，或直接呼叫 Seata 引擎（未經動態路由）時才會走到。 |

### 3.4 與 `ValidateInput` 節點的關係與執行順序

#### 3.4.1 兩者的關係：同一份校驗程式碼的兩個執行位置

| 面向 | Pre-Flight（路由器層） | `ValidateInput`（狀態機層） |
| :--- | :--- | :--- |
| 執行者 | `InternalOpenApiDynamicRouter` | Seata Saga 引擎（Parent 狀態機節點） |
| 呼叫的服務 | `openApiSchemaValidator.validate(workflowId, payload)` | `openApiSchemaValidator.validate`（同一 Bean） |
| 內含的校驗層 | Tier1 OpenAPI Schema + Tier2 `BusinessRuleValidator` | **完全相同**（Tier2 於 `doValidate()` 步驟 3 被內嵌） |
| 執行時機 | Seata 引擎**啟動前** | Seata 引擎**內部**、第一個業務節點 |
| 失敗後果 | HTTP 400 `REJECTED_VALIDATION`，寫 `PREFLIGHT-<uuid>` L2 紀錄，**不佔用唯一業務鍵** | `InjectValidationFailedStatus` → 終點算碼 400，仍會建立狀態機實例 |
| 開關 | `myhello.router.pre-flight-validation`（預設 `true`） | 無開關（於 `OpenApiSchemaValidator.validate()` 依 `_preflight_validated` 旗標決定 O(1) 短路或完整檢核） |

> `ValidateInput` 為狀態機內的統一驗證起點，與 Pre-Flight 共用同一支 `OpenApiSchemaValidator.validate()` 方法，並非為了重複校驗，而是為了：
> 1. **單一來源零重複** —— 校驗邏輯與 Pre-Flight 短路判斷皆內聚於 `OpenApiSchemaValidator.validate()` 一處，Parent 狀態機 YAML 無需維護額外 `Choice` 樣板節點，也不會出現兩份規則不同步的維護負擔。
> 2. **邊界防偽造 + 不佔用唯一業務鍵** —— `InternalOpenApiDynamicRouter` 於入口強制剔除外部傳入的 `_preflight_validated` 等保留控制鍵；預設走 Pre-Flight 攔截，格式錯誤的請求不會在 `seata_state_machine_inst` 留下實例、也不會永久佔用 `uq_seata_sm_inst_bkey`。

#### 3.4.2 完整執行順序

````
HTTP POST /Omni/{creditcardid}/Repayment/Execute
│
├─ (A) 動態路由層 ── InternalOpenApiDynamicRouter
│    1. 合併 Path / Query / Body → startParams，強制剔除保留控制鍵（防偽造），解析 businessKey
│    2. Pre-Flight: openApiSchemaValidator.validate("omni_cash_transaction", startParams)
│         ├─ Tier1 OpenAPI Schema（型別 / 必填 / 正則）
│         └─ Tier2 BusinessRuleValidator.validate()  ← ★「前置輸入規則」E0002~E0006
│       ├─ isValid == false → HTTP 400 REJECTED_VALIDATION（PREFLIGHT 紀錄，終止）
│       └─ isValid == true  → startParams.put("_preflight_validated", true)
│
└─ (B) Seata 引擎 ── Parent: omni_cash_transaction
     StartState: ValidateInput   ← ★ 唯一驗證起點 (openApiSchemaValidator.validate)
        │
        ├─ payload._preflight_validated === true（O(1) 短路）
        │     └─ 回傳 {isValid: true, skipped: true} → CheckValidationResult → DispatchOperation
        │
        └─ 旗標缺失或非 true（Pre-Flight 關閉或直調引擎）
              └─ 執行完整 Tier1 + Tier2 驗證
                    ├─ Catch Throwable → InjectValidationFailedStatus
                    └─ Next: CheckValidationResult
                         ├─ isValid == false → InjectValidationFailedStatus
                         └─ Default → DispatchOperation
````

#### 3.4.3 關鍵節點語意

- `ValidateInput`（`ServiceTask`）：`StartState` 起點，`Input` 為 `['omni_cash_transaction', '$.#root']`，統一呼叫 `openApiSchemaValidator.validate`。若 `_preflight_validated == Boolean.TRUE` 則 O(1) 短路回傳通過；否則執行完整雙層校驗。
- `CheckValidationResult`（`Choice`）：僅當 `validationResult.isValid == false` 才轉 `InjectValidationFailedStatus`，否則走 `Default: DispatchOperation`。
- `DispatchOperation`（`Choice`）：`operationType == 'A'` → `InvokeDepositSubflow`；`'B'` → `InvokeCancellationSubflow`；其他 → `InjectValidationFailedStatus`。

#### 3.4.4 各情境下的實際執行結果

| 情境 | 實際執行 | 結果 |
| :--- | :--- | :--- |
| 正常對外 API（預設） | Pre-Flight 執行 → 進入 `ValidateInput` 偵測旗標 O(1) 短路 → `DispatchOperation` | 校驗只跑 1 次 |
| `myhello.router.pre-flight-validation=false` | Pre-Flight 不跑 → `ValidateInput` 執行完整雙層校驗 | 校驗跑 1 次，但會佔用 business key |
| 直接呼叫 Seata 引擎（繞過動態路由） | 旗標不存在 → `ValidateInput` 執行完整雙層校驗 | 安全防護網生效 |
| 外部請求偽造 `_preflight_validated: true` | Router 入口強制剔除保留控制鍵 → 仍執行完整校驗 | 無法繞過驗證 |

> [!NOTE]
> `validateCancellationMatch()`（`E0041`～`E0044`）**不屬於**「前置輸入規則」。它是取消專屬的比對，觸發點在取消子狀態機的 `VerifyCancellationEligibility` 節點（`statelang/repayment_cash_cancellation.saga.yaml`），只有 `operationType == 'B'` 走 `InvokeCancellationSubflow` 時才會到達。

---

## 4. 端到端業務生命週期與流程決策樹

全流程由一個 Parent 狀態機與兩個專屬 Child 狀態機組成，具備階層化事務隔離能力：

```mermaid
flowchart TD
    Start([請求進入 /Omni/.../Execute]) --> PF{Pre-Flight 校驗<br/>_preflight_validated?}
    PF -- 失敗 --> PF_REJ[HTTP 400 REJECTED_VALIDATION<br/>不佔用唯一業務鍵]
    PF -- 通過 → 旗標 true --> D_OP{operationType 分流}
    PF -- 旗標缺失/停用 --> V1[ValidateInput: OpenAPI Schema 檢驗]
    V1 --> C1{校驗結果 isValid?}
    C1 -- 失敗 --> E_VAL[InjectValidationFailedStatus<br/>HTTP 400 REJECTED_VALIDATION]
    C1 -- 通過 --> D_OP

    %% 正向分支
    D_OP -- "A" (繳款) --> SubA[InvokeDepositSubflow<br/>子流程: repayment_cash_deposit]
    subgraph ChildA["Child A: 正向繳款子狀態機"]
        A_Core[CallCoreForward: 核心現金入帳] --> A_ChkCore{Core 狀態?}
        A_ChkCore -- 失敗 (status!=0) --> A_Fail[InjectFailedStatus<br/>HTTP 200 FAILED]
        A_ChkCore -- 成功 (status=0) --> A_CC[CallCreditCardForward: 信用卡還款]
        A_CC --> A_ChkCC{信用卡狀態?}
        A_ChkCC -- 成功 (status=0) --> A_Succ[InjectSuccessStatus<br/>HTTP 200 SUCCESS]
        A_ChkCC -- "UN (逾時/5xx)" --> A_Qry[QueryCreditCardStatus<br/>先查證後補償]
        A_Qry -- "hostTxStatus=SUCCESS" --> A_Succ
        A_Qry -- "NOT_FOUND / FAILED" --> A_Trig
        A_Qry -- "反查亦逾時" --> A_Pend[InjectPendingReconciliationStatus<br/>HTTP 202 PENDING_RECONCILIATION]
        A_ChkCC -- "FA (明確業務拒絕)" --> A_Trig[CompensationTrigger<br/>觸發 Seata 原生 LIFO 補償]
        A_Trig --> A_RollCore[RollbackCore: 核心回沖沖正]
        A_RollCore --> A_ChkRB{回沖狀態?}
        A_ChkRB -- 成功 --> A_Rolled[InjectRolledBackStatus<br/>HTTP 200 ROLLED_BACK]
        A_ChkRB -- 失敗 --> A_RBFail[InjectRollbackFailedStatus<br/>HTTP 409 ROLLBACK_FAILED<br/>L3根因透傳 + 異常工單 + 告警]
    end

    %% 取消分支
    D_OP -- "B" (取消) --> SubB[InvokeCancellationSubflow<br/>子流程: repayment_cash_cancellation]
    subgraph ChildB["Child B: 主動取消子狀態機"]
        B_Look[LookupOriginalTransaction: 反查原交易] --> B_ChkEx{原交易是否存在?}
        B_ChkEx -- 不存在 / DB異常 --> B_LkFail[InjectLookupFailedStatus<br/>HTTP 500 LOOKUP_FAILED]
        B_ChkEx -- 存在 --> B_Elig[VerifyCancellationEligibility<br/>狀態/金額/身分/營業日比對]
        B_Elig -- 不符 --> B_Rej[InjectCancelRejectedStatus<br/>HTTP 403 CANCEL_REJECTED]
        B_Elig -- 通過 --> B_Lock[AcquireCancelLock<br/>防併發雙重取消鎖]
        B_Lock -- 失敗 --> B_Rej
        B_Lock -- 取得鎖 --> B_CanCore[CancelCore: 核心回沖]
        B_CanCore --> B_ChkCore{核心沖正狀態?}
        B_ChkCore -- 失敗 --> B_CanFail[釋放鎖 → InjectCancelFailedStatus<br/>HTTP 200 CANCEL_FAILED]
        B_ChkCore -- 成功 --> B_CanCC[CancelCreditCard: 信用卡沖銷]
        B_CanCC --> B_ChkCC{信用卡沖銷狀態?}
        B_ChkCC -- 成功 --> B_CanSucc[鎖轉 COMMITTED → InjectCancelledStatus<br/>HTTP 200 CANCELLED]
        B_ChkCC -- 失敗 / 異常 --> B_Trig[CompensationTrigger<br/>觸發 Seata 原生 LIFO 補償]
        B_Trig --> B_RollCan[RollbackCancelCore: 獨立 Restore 還原核心]
        B_RollCan --> B_ChkRB{還原狀態?}
        B_ChkRB -- 成功 --> B_CanRB[InjectCancelRolledBackStatus<br/>HTTP 200 CANCEL_ROLLED_BACK]
        B_ChkRB -- 失敗 --> B_CanRBFail[InjectCancelRollbackFailedStatus<br/>HTTP 409 CANCEL_ROLLBACK_FAILED<br/>觸發 OpsAlertService]
    end

    SubA --> Audit[FinalAuditAndEnd: 審計日誌落盤]
    SubB --> Audit
    E_VAL --> Audit
    Audit --> Alert[NotifyOpsIfNeeded: 運維告警]
    Alert --> Out[AssembleOutputAndEnd: 終點算碼與解包]
    Out --> End([返回乾淨 JSON 回執給客戶端])
```

---

## 5. Apache Seata Saga 狀態機機制與 LIFO 原生補償深度剖析

### 5.1 零 TC (Zero-TC) 內嵌架構
平台採用完全去除外部 `seata-server` 的 Zero-TC 架構：
1. **無外部相依**：排除 `seata-spring-boot-starter`，直接手動建立 `DbStateMachineConfig` 與 `ProcessCtrlStateMachineEngine`。
2. **Spring Boot 4.1.2 完美相容**：徹底規避官方 Starter 於 Spring Boot 4.x 因套件搬移導致的 `TypeNotPresentException`。
3. **本地事務持久化**：直接由 `DbAndReportTcStateLogStore` 透過本地 `DataSource` 寫入狀態機資料表。

### 5.2 Seata 原生狀態映射矩陣 (Status Matrix)
在各 `ServiceTask` 節點中，透過 Spring EL 與 Seata Status 矩陣將外部 HTTP 回應轉換為 Seata 原生狀態：
```yaml
Status:
  "#root['status'] == 0": SU
  "#root['status'] != 0": FA
  "$Exception{java.lang.Throwable}": UN
```
- **`SU` (Succeeded)**：節點執行成功，**Seata 引擎將其標記為已提交，納入後續可能的補償候選清單**。
- **`FA` (Failed)**：業務拒絕或失敗，該節點不會被補償。
- **`UN` (Unknown)**：網路逾時或連線中斷，引擎將狀態判定為未知，供重試或人工介入。

### 5.3 LIFO 自動逆序補償機制與防死循環鐵律
#### 正向補償鏈 (Child A)
```yaml
CallCoreForward:
  Type: ServiceTask
  ServiceName: myOpenApiService
  ServiceMethod: callOpenApi
  CompensateState: RollbackCore    # 宣告補償節點
  ...
RollbackCore:
  Type: ServiceTask
  ServiceName: myOpenApiService
  ServiceMethod: callOpenApi       # 嚴禁宣告 CompensateState！
```
當 `CallCoreForward` 成功（狀態為 `SU`）而其後的 `CallCreditCardForward` 失敗時，狀態機跳轉至 `TriggerCompensation`（類型為 `CompensationTrigger`）。
Seata Saga 引擎會自動查詢該實例中所有狀態為 `SU` 且具備 `CompensateState` 的節點，**依照後進先出（LIFO）順序自動執行 `RollbackCore`**。

> [!CAUTION]
> **架構防死循環鐵律**  
> 補償節點（如 `RollbackCore`、`RollbackCancelCore`）**嚴禁再配置 `CompensateState`**！若補償節點再次配置補償，當補償失敗時將引發無窮補償遞迴，導致系統線程耗盡崩潰。

#### 主動取消的逆向補償鏈 (Child B)
在主動取消情境中，先沖正核心（`CancelCore`），再沖銷信用卡（`CancelCreditCard`）。若信用卡沖銷失敗，其補償節點 `RollbackCancelCore` 會發起**反向沖還（恢復先前扣除之現金入帳）**，維持核心帳與信用卡帳之平衡。

---

## 6. 資料庫 Table 存取時序與 CRUD 矩陣 (五表一視圖)

系統採用雙軌資料庫設計（開發/測試為 SQLite 3 WAL，生產環境為 SQL Server 2019+），共涉及五張核心實體表與一張特徵專屬視圖：

### 6.1 核心實體表結構定義

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                    雙軌資料庫實體表拓撲架構                                      │
├───────────────────────────────┬─────────────────────────────────┬───────────────────────────────┤
│    Seata 狀態機引擎核心三表   │   高性能單次寫入步驟日誌表      │     金融審計與對帳主檔表      │
│  - seata_state_machine_def    │   - saga_step_journal           │   - workflow_execution_log    │
│  - seata_state_machine_inst   │     (instance_id, step_name,    │   - vw_omni_cash_transaction  │
│  - seata_state_inst           │      step_seq PK)               │     _reconciliation (View)    │
└───────────────────────────────┴─────────────────────────────────┴───────────────────────────────┘
```

#### 1. `seata_state_machine_def` (狀態機定義檔)
- **主鍵**：`id (VARCHAR(32))`
- **重要欄位**：`name` (狀態機名稱), `ver` (版本), `status` (狀態), `content` (狀態機 YAML/JSON 內容)。
- **時機**：系統啟動或更新狀態機規格時讀取或寫入。

#### 2. `seata_state_machine_inst` (狀態機實例主檔)
- **主鍵**：`id (VARCHAR(128))`
- **重要欄位**：`machine_id`, `parent_id` (關聯父流程，格式 `<parentInstId>:<parentStateInstId>`), `business_key (VARCHAR(128))`, `status` (狀態), `is_running` (執行中標記)。
- **核心索引**：`uq_seata_sm_inst_bkey` (唯一索引：`business_key, tenant_id`)，從資料庫層級保證同一業務序號不可重複執行。

#### 3. `seata_state_inst` (狀態節點執行實例表)
- **複合主鍵**：`(id, machine_inst_id)`
- **重要欄位**：`name`, `type`, `service_name`, `status` (`SU`/`FA`/`UN`), `input_params`, `output_params`, `state_id_retried_for`, `state_id_compensated_for` (標記其為誰的補償節點)。

#### 4. `saga_step_journal` (L3 不可變 Append-Only 步驟日誌表)
- **複合主鍵**：`(instance_id, node_instance_id)`（對應 Seata `StateInstance.getId()`，每筆正向、重試與補償節點各自獨立留存，不覆蓋重試與補償失敗證據）
- **重要欄位**：`parent_instance_id`, `root_instance_id`（純淨頂層實例 ID）, `workflow_id`, `business_key`, `correlation_id`, `step_name`, `step_seq`, `step_role` (`FORWARD`/`RETRY`/`COMPENSATION`), `retried_for_node_id`, `compensated_for_node_id`, `engine_status`, `status` (`COMMITTED` / `FAILED`), `input_data` (已遮罩), `output_data` (已遮罩，業務拒絕亦保存), `error_class`, `error_message`, `started_at`, `ended_at`, `duration_ms`, `created_at`（全部統一 UTC 毫秒精度）。

#### 5. `workflow_execution_log` (L2 平台通用稽核與對帳主檔)
- **主鍵**：`id (BIGINT IDENTITY)`；唯一鍵：`process_instance_id`（真實 `StateMachineInstance.getId()`，Pre-Flight 驗證失敗則為 `PREFLIGHT-<uuid>`）
- **重要欄位**：`workflow_id`, `workflow_version`, `tenant_id`, `process_instance_id`, `parent_instance_id`, `root_instance_id`, `business_key`, `correlation_id`, `engine_status` (`SU`/`FA`/`UN`/`PREFLIGHT`), `compensation_status` (`SU`/`FA`/`UN`), `status` (業務終態：`SUCCESS`/`ROLLED_BACK`/`ROLLBACK_FAILED`/`CANCELLED`/`REJECTED_VALIDATION`), `http_code`, `error_code`, `message`, `input_data` (乾淨 `StartParams` 且已遮罩), `output_data` (結構化業務輸出與步驟結果且已遮罩), `started_at`, `ended_at`, `duration_ms`, `created_at`, `updated_at`（統一 UTC 毫秒精度）。
- **寫入機制**：由平台層生命週期（`InternalOpenApiDynamicRouter` + `LocalSagaRecoveryScheduler`）自動冪等寫入，無須於 YAML 撰寫 `FinalAuditAndEnd` 節點，確保異常結束與當機恢復 0 漏帳。
- **合規性**：由金融法規要求強制保留 7 年，支援稽核調閱與不可否認性。

#### 6. `vw_omni_cash_transaction_reconciliation` (特徵專屬對帳視圖)
透過 JSON 欄位虛擬化展平，將 `input_data` 與 `output_data` 解構為關聯式欄位：
```sql
-- SQLite 語法範例
SELECT
    id, created_at, started_at, ended_at, duration_ms,
    workflow_id, workflow_version, business_key, process_instance_id,
    parent_instance_id, root_instance_id, correlation_id,
    engine_status, compensation_status, status, http_code, error_code, message,
    json_extract(input_data, '$.partyId') AS party_id,
    json_extract(input_data, '$.amount') AS amount,
    json_extract(input_data, '$.sequenceNumber') AS sequence_number,
    json_extract(input_data, '$.originalSequenceNumber') AS original_sequence_number,
    json_extract(output_data, '$.finalStatus') AS final_status,
    json_extract(output_data, '$.coreResult') AS core_result,
    json_extract(output_data, '$.creditCardResult') AS credit_card_result,
    json_extract(output_data, '$.rollbackResult') AS rollback_result
FROM workflow_execution_log
WHERE workflow_id IN ('omni_cash_transaction', 'repayment_cash_deposit', 'repayment_cash_cancellation');
```

### 6.2 高性能單次寫入不可變步驟日誌機制 (`SeataSagaStepJournalInterceptor`)
傳統 Saga 框架在節點進入（Entry）與離開（Exit）皆會發出 DB Write，造成雙倍 I/O 負擔。本架構採用**單次寫入、L1/L2 精確節點 ID 對齊與 Append-Only 不可變保存**：

```mermaid
sequenceDiagram
    autonumber
    participant Engine as Seata Saga Engine
    participant Interceptor as SeataSagaStepJournalInterceptor
    participant L1 as 記憶體有界 LRU Cache (max 2048)
    participant DB as saga_step_journal (DB)

    Note over Engine,Interceptor: 節點進入階段 (Node Entry)
    Engine->>Interceptor: preProcess(ServiceTask / SubStateMachine)
    alt 正向或重試節點
        Interceptor->>L1: 依 nodeInstanceId 暫存 inputParams (0 次 DB I/O！)
    else 補償節點
        Interceptor->>L1: 依 stateIdCompensatedFor 讀取原步驟快照
        alt L1 命中 (一般執行)
            Interceptor-->>Engine: 注入 context._saga
        else L1 未命中 (伺服器當機重啟後恢復)
            Interceptor->>DB: Fallback 查詢 L2 DB (依 node_instance_id 反查)
            DB-->>Interceptor: 回傳原始記錄
            Interceptor-->>Engine: 注入 context._saga
        end
    end

    Note over Engine,Interceptor: 節點離開階段 (Node Exit)
    Engine->>Interceptor: postProcess(ServiceTask / SubStateMachine)
    alt 正向或重試節點 (SU / FA / UN)
        Interceptor->>DB: PII 遮罩後單次寫入 saga_step_journal (FORWARD/RETRY, 失敗亦保存 output_data)
        Interceptor->>L1: 快取已成功步驟供可能之補償使用
    else 補償節點收尾
        Interceptor->>DB: PII 遮罩後單次寫入獨立 COMPENSATION 紀錄 (compensated_for_node_id 關聯原步驟)
        Interceptor->>L1: 清理 LRU 快取
    end
```

### 6.3 階段性 CRUD 資料表存取矩陣 (Table Access Matrix)

下表精確描述交易生命週期各階段中，對 5 張資料表與 1 張視圖的操作類型：
- **C** (Create / Insert)
- **R** (Read / Select)
- **U** (Update)
- **-** (無存取)

| 生命週期階段 | `seata_state_machine_def` | `seata_state_machine_inst` | `seata_state_inst` | `saga_step_journal` | `workflow_execution_log` | `vw_omni_cash_..._reconciliation` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **1. 系統啟動與規格載入** | **R** | - | - | - | - | - |
| **2. Pre-Flight 參數檢核失敗 (400)** | - | - | - | - | **C** *(PREFLIGHT)* | - |
| **3. 請求進線與唯一鍵檢核** | - | **R / C**<br>*(uq_bkey 檢查)* | - | - | - | - |
| **4. 父／子流程啟動** | - | **C**<br>*(Parent / Child Inst)* | - | - | - | - |
| **5. 步驟調用進入 (PreProcess)** | - | - | - | **-**<br>*(L1 記憶體暫存)* | - | - |
| **6. 步驟調用離開 (PostProcess)**| - | **U** | **C** | **C**<br>*(Append-Only COMMITTED/FAILED)* | - | - |
| **7. 補償節點執行 (若觸發)** | - | **U** | **C** | **C**<br>*(Append-Only COMPENSATION)* | - | - |
| **8. 流程終止自動稽核 (`WorkflowExecutionRecorder`)** | - | **R** *(讀取子實例)* | - | - | **C / U**<br>*(依 process_instance_id 冪等)* | - |
| **9. 終點回執組裝與響應** | - | **U**<br>*(標記 is_running=0)* | - | - | - | - |
| **10. 對帳服務查詢與 CSV 匯出** | - | **R** | **R** | **R** | **R** | **R**<br>*(唯讀視圖查詢)* |
| **11. 當機排程復原 (`Scheduler`)** | - | **R / U**<br>*(parent_id LIKE 檢查)* | **R / C** | **R / C**<br>*(L2 DB 反查補償)* | **C / U**<br>*(自動補寫 L2 紀錄)* | - |

---

## 7. 狀態轉換矩陣與終端 HTTP 狀態碼映射

### 7.1 業務狀態碼與終態全集
系統定義了 2 個業務狀態碼（`status`）與主要最終狀態（`finalStatus`），同時提供 `GET /Omni/{creditcardid}/Repayment/{sequenceNumber}` 單筆查詢端點（執行中回傳 `PROCESSING`）：

| 業務狀態 `status` | 終態名稱 `finalStatus` | 觸發原因與業務意義 | 最終 HTTP 狀態碼 |
| :---: | :--- | :--- | :---: |
| **0** | `SUCCESS` | 正向繳款成功（核心帳務入帳且信用卡額度恢復成功） | **200 OK** |
| **0** | `CANCELLED` | 主動取消成功（核心沖正且信用卡沖銷成功） | **200 OK** |
| **1** | `PENDING_RECONCILIATION` | 下游主機通訊逾時且反查未果，已轉入待查證平帳佇列與異常工單 | **202 Accepted** |
| **1** | `REJECTED_VALIDATION` | 輸入參數格式錯誤、金額/日期防呆不符或條件必填校驗失敗 | **400 Bad Request** |
| **1** | `DUPLICATE_BUSINESS_KEY`| 業務鍵重複，同一 `sequenceNumber` 再次進線（若啟用 `idempotent-replay` 則依指紋重放或回 `409 IDEMPOTENCY_CONFLICT`）；拒絕同時寫入 L2 稽核（`error_code=E0008`） | **409 Conflict** |
| **1** | `CANCEL_REJECTED` | 原交易非 `SUCCESS`、已被取消、金額/身分/營業日不符或併發取消鎖定中 | **403 Forbidden** |
| **1** | `FAILED` | 核心入帳業務拒絕或核心主機系統異常（保留 `message` 與 `errors`） | **200 OK** |
| **1** | `ROLLED_BACK` | 信用卡還款失敗，**Seata 已成功自動逆序回沖核心現金入帳**（保留 `message` 與 `errors`） | **200 OK** |
| **1** | `ROLLBACK_FAILED` | 信用卡還款失敗，**且核心回沖亦失敗（透傳 L3 根因並自動開立異常工單）** | **409 Conflict** |
| **1** | `CANCEL_FAILED` | 取消時核心沖正失敗（自動釋放取消鎖，保留 `message` 與 `errors`） | **200 OK** |
| **1** | `CANCEL_ROLLED_BACK` | 取消時信用卡沖銷失敗，**已透過獨立 `/CashDeposit/Restore` 成功還原核心沖正** | **200 OK** |
| **1** | `CANCEL_ROLLBACK_FAILED`| 取消時信用卡沖銷失敗，**且還原亦失敗（透傳 L3 根因並自動開立異常工單）** | **409 Conflict** |
| **1** | `LOOKUP_FAILED` | 主動取消時查無原交易或審計資料庫異常 | **500 Internal Server Error** |

### 7.2 終點 `_finalHttpCode` 計算邏輯 (`AssembleOutputAndEnd`)
在 `omni_cash_transaction.saga.yaml` 終點節點 `AssembleOutputAndEnd`，透過 Groovy 腳本動態判定 HTTP 狀態碼與組裝回執（注意：僅業務成功 `st == 0` 時移除 `message` 與 `errors`，業務失敗與系統異常皆完整保留診斷資訊）：
```groovy
int st = (ctx.status != null) ? (ctx.status as int) : 1
String fs = ctx.finalStatus ?: 'FAILED'
int httpCode = 200

if (st == 0) {
  httpCode = 200
} else if (fs == 'PENDING_RECONCILIATION') {
  httpCode = 202
} else if (fs == 'REJECTED_VALIDATION') {
  httpCode = 400
} else if (fs == 'IDEMPOTENT_REPLAY' || fs == 'CANCEL_REJECTED') {
  httpCode = 403
} else if (fs == 'ROLLBACK_FAILED' || fs == 'CANCEL_ROLLBACK_FAILED') {
  httpCode = 409
} else if (fs == 'LOOKUP_FAILED') {
  httpCode = 500
}
// 僅業務成功 (st == 0) 省略 message 與 errors
if (st == 0) {
  resp.remove('message')
  resp.remove('errors')
}
  resp.remove('errors')
}
return resp
```

### 7.3 `WorkflowResponseBodyAdvice` 切面處理
為保持業務狀態機與 HTTP 傳輸層乾淨解耦，由 Spring MVC 切面統一處理：
1. **唯讀讀取 `_finalHttpCode`**：從 Body Map 提取狀態碼並設定至 `HttpServletResponse.setStatus(code)`。
2. **寫入標準標頭**：加入 HTTP 標頭 `X-Final-Http-Code: <code\>`。
3. **安全脫敏與剝離**：從最終 Response Body 中**強制移除內部欄位 `_finalHttpCode`**，確保回傳給客戶端的 JSON 符合對外公開規範。

---

## 8. 高可用、故障恢復與運維告警機制

### 8.1 斷電當機自動復原 (`LocalSagaRecoveryScheduler`)
當應用程式伺服器突然重啟、斷電或崩潰，處於執行中（`is_running = 1`）的未完成長事務需由背景排程自動收斂：
1. **排程執行週期**：每 60 秒掃描一次資料庫（`fixedDelay = 60000`）。
2. **層級依賴優先級**：
   - 掃描條件：`WHERE is_running = 1 AND gmt_updated < (now - stuckSeconds) ORDER BY gmt_started DESC`。
   - **子狀態機優先原則**：若父狀態機旗下仍有未結束的子狀態機，暫緩父狀態機補償，優先等待子流程收斂。
3. **毒藥實例 (Poison Instance) 隔離保護**：
   - 維護記憶體重試計數器 `failureCounts`。
   - 若某實例連續補償失敗達到上限（`saga.recovery.max-attempts: 3`），排程器將停止無效重試，標記中斷並觸發 `SagaRecoveryExhaustedEvent`，避免損壞的實例無限佔用線程資源。

### 8.2 多節點分散式防重鎖 (`@SchedulerLock` + `dbo.shedlock`)
在正式環境（多台伺服器負載平衡）下，為避免多個節點同時對同一筆失敗交易重複發起補償，排程器標註 ShedLock：
```java
@Scheduled(fixedDelayString = "${saga.recovery.fixed-delay-ms:60000}")
@SchedulerLock(name = "sagaRecovery", lockAtMostFor = "5m", lockAtLeastFor = "30s")
public void recoverInterruptedSagas() { ... }
```
透過 SQL Server 之 `dbo.shedlock` 實體表進行競爭，確保同一時間僅單一節點執行當機恢復。

### 8.3 運維告警服務 (`OpsAlertService`)
當交易進入不可逆或需人工介入的終態（`ROLLBACK_FAILED`, `CANCEL_ROLLBACK_FAILED`）時：
1. 狀態機觸發 `NotifyRollbackFailure` 節點調用 `opsAlertService.raise(...)`。
2. 告警服務將參數經 `SensitiveDataMasker` 遮罩後，向標準日誌通道輸出 `[OPS-ALERT]` 等級之結構化 JSON 告警日誌。
3. 監控系統（如 ELK, Splunk, Prometheus Alertmanager）可針對 `[OPS-ALERT]` 關鍵字配置即時簡訊或 PagerDuty 通報維運小組。

---

## 9. 敏感資料脫敏 (PII Masking) 與金融審計規範

### 9.1 金融個資脫敏器 (`SensitiveDataMasker`)
平台遵守主管機關個資保護與金融稽核規範，所有寫入 `workflow_execution_log`、`saga_step_journal` 或輸出至 Log 的資料皆進行欄位級別或正則模式遮罩：
- **身分證字號 (`partyId`)**：保留前 3 碼與末 2 碼，其餘遮罩為 `*****`（例：`A12*****89`）。
- **信用卡號 (`creditcardid`)**：遮罩中間 6 碼（例：`4000-22**-****-1234`）。
- **聯絡電話 / 手機**：遮罩中段 4 碼（例：`0912-***-456`）。

### 9.2 審計不可否認性設計
`workflow_execution_log` 記錄包含：
- 完整請求 Payload 快照（含時間戳與分行櫃員機資訊）。
- 完整主機回應 Payload 快照。
- 實際執行歷程與關聯之 Seata 實例 ID。
- 透過獨立資料庫權限隔離，交易程序僅具備 `INSERT` 權限，禁止任何 `UPDATE` 或 `DELETE` 操作，落實不可竄改之法定 7 年保留機制。

---

## 10. 獨立對帳監控微服務 (:8090) 與視覺化控制台

為避免龐大的對帳批次查詢或報表匯出搶佔線上交易執行緒，平台架構為雙微服務拓撲：
- **交易微服務 (`transfer-app` :8080)**：處理交易請求。
- **對帳微服務 (`reconciliation-app` :8090)**：提供對帳與監控 UI。

### 10.1 雙軌雙庫連線池隔離
- **核心交易庫**：在 SQLite 模式下，`:8090` 採用 `mode=ro` 唯讀連線（由 `:8080` 單寫者獨佔寫入）；在 SQL Server 模式下，使用獨立唯讀連線池並啟用 `READ_COMMITTED_SNAPSHOT`，確保對帳查詢永不阻塞線上繳款。
- **控制台獨立運維庫**：`:8090` 另透過獨立 `console_ops.db`（MSSQL 模式共用手動建置之運維表）存放操作審計、三方對帳批次與報表任務，所有異常工單干預與特徵熱重載則透過受保護之 `:8080/internal/admin/**` 單寫者執行。

### 10.2 內建五套統一 Web 控制台（Zero-External-CDN）
微服務內嵌 5 套無外部 CDN 相依之 Seata-Native 監控頁面（任意頁面支援 `Cmd+K` 快速跳轉 Trace）：
1. **營運總覽儀表板 (`/Ox_dashboard.html`，`/` 首頁)**：即時業務 KPI、原生 SVG 趨勢圖、P0 待處置異常與白名單服務健康矩陣。
2. **流程查詢與追蹤 (`/Ox_workflow-monitor.html`)**：Parent 區間查詢、Subflow 抽屜展開、Parent ➔ Subflow ➔ LIFO 補償泳道圖與無上限串流匯出 UTF-8 BOM CSV。
3. **異常處置中心 (`/Ox_exceptions.html`)**：集中處置 `ROLLBACK_FAILED` / `RECOVERY_EXHAUSTED` 工單與卡單，支援手動補償、正向續跑、人工平帳、四眼覆核與操作審計。
4. **對帳中心與報表庫 (`/Ox_reconciliation.html`)**：動態查詢 `vw_omni_cash_transaction_reconciliation` 視圖、上傳核心/卡機日終檔進行三方對帳比對，以及安全預覽/下載報表。
5. **特徵、契約與沙盒中心 (`/Ox_workbench.html`)**：自動解析 `omni_repayment_api.yaml` 提供場景沙盒測試（PROD 自動禁用）、`.saga.yaml` 拓樸預覽、跨服務熱重載與白名單端點點檢。

---

## 11. 完整測試情境清單與整合驗證 (17 個場景)

本特徵具備業界最高標準的自動化測試覆蓋率，17 個場景完整覆蓋所有邊界條件與例外分支：

### 11.1 測試場景矩陣總表

| 場景編號 | 所屬層級 | 測試情境說明 | 觸發條件 / Mock 哨兵金額 | 預期 finalStatus | 預期 HTTP 狀態碼 |
|:---:|:---|:---|:---|:---:|:---:|
| **P1** | Parent | 無效操作類型 | `operationType: "C"` | `REJECTED_VALIDATION` | 400 |
| **P2** | Parent | 取消缺少原序號 | `operationType: "B"`, `originalSequenceNumber: null` | `REJECTED_VALIDATION` | 400 |
| **P3** | Parent | 繳款夾帶原序號 | `operationType: "A"`, 填寫 `originalSequenceNumber` | `REJECTED_VALIDATION` | 400 |
| **P4** | Parent | 身分證長度不合 | `partyId: "12345"` (長度未達 10 碼) | `REJECTED_VALIDATION` | 400 |
| **P5** | Parent | 重複業務鍵防護 | 同一 `sequenceNumber` 發送第二次 | `DUPLICATE_BUSINESS_KEY` | 409 |
| **A1** | Child A | 正向繳款成功 | `amount: "0000011758"` (正常交易) | `SUCCESS` | 200 |
| **A2** | Child A | 核心入帳業務拒絕 | `amount: "0000000001"` (核心拒絕入帳) | `FAILED` | 200 |
| **A3** | Child A | 信用卡失敗 + 核心回沖成功 | `amount: "0000000002"` (觸發 Seata LIFO 回沖) | `ROLLED_BACK` | 200 |
| **A4** | Child A | 信用卡失敗 + 核心回沖失敗 | `amount: "0000000003"` (回沖失敗發出告警) | `ROLLBACK_FAILED` | 409 |
| **A5** | Child A | 核心主機系統異常 | `amount: "999999999500"` (主機 HTTP 500) | `PENDING_RECONCILIATION` | 202 |
| **B1** | Child B | 主動取消成功 | 針對 A1 成功交易發起取消 (`operationType: "B"`) | `CANCELLED` | 200 |
| **B2** | Child B | 原交易查無資料 | `originalSequenceNumber: "X9999999990000000000000"` | `LOOKUP_FAILED` | 500 |
| **B3** | Child B | 原交易非 SUCCESS | 針對失敗（如 A2 或 A3）之序號發起取消 | `CANCEL_REJECTED` | 403 |
| **B4** | Child B | 原交易已被取消過 | 對同一筆 A1 交易發起第二次取消 | `CANCEL_REJECTED` | 403 |
| **B5** | Child B | 取消時核心沖正失敗 | `amount: "0000000004"` | `CANCEL_FAILED` | 200 |
| **B6** | Child B | 信用卡沖銷失敗 + 還原成功 | `amount: "0000000005"` (觸發 Seata LIFO 還原) | `CANCEL_ROLLED_BACK` | 200 |
| **B7** | Child B | 信用卡沖銷失敗 + 還原失敗 | `amount: "0000000006"` (還原失敗發出告警) | `CANCEL_ROLLBACK_FAILED` | 409 |

### 11.2 整合測試程式碼實現剖析 (`OmniCashTransactionWorkflowTest.java`)
位於特徵目錄 `tests/OmniCashTransactionWorkflowTest.java`，共涵蓋 **21 項自動化整合測試（19 項工作流全場景 + 2 項平台加固測試）**：
1. **共用 `EmbeddedJdkMockHttpServer`**：直接掛載 `specs/external/` 與 `_mocks/*.rules.yaml`，隨機綁定可用 Port 並動態註冊至 `myhello.openapi.functions.callApiViaOpenAPI.port`，確保測試與正式 Mock 規則單一事實來源。
2. **涵蓋範圍**：完整覆蓋上述 **17 個標準場景（P1–P5、A1–A5、B1–B7）**，以及 **`UN` 先查證後補償（3 種分支）**、**取消金額/營業日比對與防雙重取消鎖**、**`GET` 單筆查詢**、**三態冪等重放**、**`:8080/internal/admin/*` 四眼覆核**與 **URI 個資遮罩**。
3. **驗證斷言重點**：
   - 驗證 HTTP Status Code 與 `X-Final-Http-Code` 標頭一致，且業務失敗與 `ROLLBACK_FAILED` 均帶出非空 `message` 與 `errors`。
   - 驗證 `workflow_execution_log` 不含 `@type` 與內部鍵、敏感欄位已遮罩，且 `saga_exception_case` 正確開立與四眼結案。

---

## 12. 架構演進：從 SonataFlow 走向 Seata Saga Zero-TC

本平台早期曾採用 Red Hat Kogito / SonataFlow（CloudEvents + Serverless Workflow 規格），在深入大規模金融壓力測試後，全面重構成目前的 **Apache Seata Saga 2.6.x Zero-TC** 架構。主要演進維度如下：

| 評估維度 | 舊制架構 (SonataFlow / Kogito) | 當前新制架構 (Seata Saga Zero-TC) | 演進效益說明 |
| :--- | :--- | :--- | :--- |
| **框架依賴** | 深度綁定 Quarkus 與 Kogito 閉源/半開源生態系 | 標準 Spring Boot 4.1.2 + 純 Java Seata 引擎 | 團隊 Java 技術棧無縫承接，免除學習門檻 |
| **TC 協調器** | 需額外維運複雜之事件中繼器或 Coordinator | **零 TC (Zero-TC)**，完全內嵌於微服務 JVM 記憶體 | 系統架構精簡 50%，消除網路跳轉與單點故障 |
| **補償機制** | 仰賴自訂 Action 與大量 Try-Catch 流程分支 | **Seata 原生 LIFO 逆序補償** (`CompensationTrigger`) | 補償邏輯由引擎全自動反向回溯，流程圖乾淨簡潔 |
| **步驟記錄** | 每節點 Entry/Exit 皆寫入 DB（多次磁碟 I/O） | **單次寫入 (`SeataSagaStepJournalInterceptor`)** | 搭配 L1 記憶體快取與 L2 DB 回查，I/O 降低 >50% |
| **資料庫治理**| 依賴開機 Flyway 自動遷移，難以通過銀行 DBA 審查 | **雙軌手動 SQL 治理 (SQLite / MSSQL)** | 符合大型金融機構環境變更與 DBA 安全審查法規 |
| **特徵組織** | 設定散落在各模組的 resources 目錄 | **單一目錄自治 (`features/<name>/`)** | 新增特徵不改一行 Core Code，具備熱重載能力 |

---

## 結語與維運檢核清單

本份文件已完整涵蓋 `omni-cash-transaction` 信用卡臨櫃現金繳款業務從業務定義、API 契約、雙層驗證、Seata Saga 補償機制、資料庫時序、狀態映射到高可用復原之全方位細節。

維運與開發人員日常作業請遵循以下檢核清單：
- [ ] 異動任何欄位長度或正則規則前，必須同步更新 `specs/internal/omni_repayment_api.yaml`。
- [ ] 涉及條件必填變更時，必須同步修改 `services/OmniCashBusinessRuleValidator.java`（校驗邏輯僅此一處，Pre-Flight 與 `ValidateInput` 共用，勿重複實作）。
- [ ] 調整校驗執行位置或開關時，須同步檢視 `myhello.router.pre-flight-validation` 與 `OpenApiSchemaValidator.validate()` 的 `_preflight_validated` 短路機制（見 [3.4](#34-與-validateinput-節點的關係與執行順序)）。
- [ ] 新增或調整狀態節點時，補償節點**嚴禁設置 `CompensateState`**。
- [ ] 生產環境上線前，確認已由 DBA 執行 `db/manual-mssql/omni_cash_transaction_view.sql` 建立最新對帳視圖。
- [ ] 定期登入對帳監控微服務（`:8090/Ox_exceptions.html`）檢查是否有累積之 `SagaRecoveryExhaustedEvent` 毒藥實例與待覆核異常工單。
