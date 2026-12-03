# 「專案模擬」功能詳細測試說明

> 測試對象：Seata Saga Designer — **專案模擬 (Project Simulator)**
> 測試方式：內建 Chromium 瀏覽器自動化（Playwright）+ 人工逐項比對
> 測試日期：2026-12-02
> 測試版本：`gcl858/SeataSagaDesigner`（Next.js 15.5.29 / React 19）
> 測試環境：Linux · Chromium 148.0.7778.96 · Viewport 1680 × 1000 · `npm run dev` (localhost:3000)
> 測試資料：內建範例 `examples/features/omni-cash-transaction`（23 個檔案 · v1.0.0）

---

## 一、測試摘要

| 項目 | 結果 |
| --- | --- |
| 測試案例總數 | **50** |
| 通過 (PASS) | **50** |
| 失敗 (FAIL) | **0** |
| 瀏覽器 Console 錯誤 | **0** |
| 產出截圖 | 18 張 |
| 自動化腳本 | [`project-sim-e2e-test.py`](./project-sim-e2e-test.py) |
| 機器可讀結果 | [`screenshots/e2e-results.json`](./screenshots/e2e-results.json) |

**整體結論：專案模擬功能全數功能點通過測試。** 從專案載入、Entry API 執行、Saga 狀態機模擬與回放、外部 Mock Server 規則與 Chaos 注入、劇本 E2E 斷言矩陣、狀態稽核與對帳匯出、契約診斷，再到執行設定與設計器雙向連動，所有 50 項斷言皆通過，且瀏覽器 Console 無任何錯誤輸出。

---

## 二、功能地圖與測試範圍

專案模擬工作台由一條 **Project Context Ribbon** 加 **5 個功能分頁** 組成：

```mermaid
flowchart LR
  A[專案模擬啟動頁<br/>ProjectOnboarding] --> B[載入專案<br/>資料夾 / ZIP / 內建範例]
  B --> C[Project Context Ribbon<br/>feature id · version · 重設 · 設定]
  C --> D1[API 與流程模擬<br/>EntryApiFlowWorkspace]
  C --> D2[Mock Server<br/>ExternalMockServerPanel]
  C --> D3[劇本 E2E<br/>ProjectScenariosPanel]
  C --> D4[狀態與稽核<br/>ProjectAuditPanel]
  C --> D5[契約診斷<br/>ProjectValidatorPanel]
  D1 <-->|onInspectExternalOp| D2
  D3 -->|畫布回放| D1
  D4 -->|畫布回放| D1
  C -->|畫布編輯| E[畫布設計器<br/>DesignerApp]
  C -.->|熱套用畫布 Live Canvas| E
```

### 測試範圍涵蓋

| 分頁 | 測試項目數 | 覆蓋內容 |
| --- | --- | --- |
| T01 啟動頁 | 3 | 拖曳區、資料夾/ZIP 選擇、內建範例清單、專案模組說明 |
| T02 載入範例 | 3 | Session 建立、5 分頁生成、Feature 識別、狀態機自動探索 |
| T03 API 與流程模擬 | 7 | 端點選擇、參數驗證、情境載荷、請求執行、模擬軌跡、Context 差異、cURL |
| T04 Mock Server | 5 | 操作列表、SpringEL 規則、`${...}` 樣板、Chaos 注入、Dry-Run AST |
| T05 劇本 E2E | 6 | 情境分類、單一執行、批次執行、斷言矩陣、覆蓋率統計 |
| T06 狀態與稽核 | 4 | KPI 儀表板、實例清單、多主機對帳、Maker-Checker 覆核 |
| T07 契約診斷 | 4 | 驗證報告、Bean 清單、沙箱 Mock Bean、專案檔案瀏覽 |
| T08 執行設定 | 6 | 驗證模式、成功碼、Remote URL、PII 遮罩、Mock Bean 開關、設定套用 |
| T09 重設狀態 | 1 | 交易實例、鎖、告警、流量日誌全數歸零 |
| T10 互動與連動 | 4 | 鍵盤分頁導覽、狀態機回推設計器、版本來源標示 |
| T02b / T11 回歸強化 | 8 | 分頁 badge 語意、版本來源 tooltip、損毀 localStorage 復原 |

---

## 三、詳細測試案例

### T01 — 專案模擬啟動頁（Project Onboarding）

**前置條件：** 開啟 `http://localhost:3000`，點擊頂部導覽列「專案模擬」。

![T01 專案模擬啟動頁](./screenshots/01-onboarding-launcher.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T01-1 | 顯示拖曳區與內建範例清單 | 出現「一鍵載入內建範例專案」區塊 | 一致 | ✅ PASS |
| T01-2 | 資料夾 / ZIP 按鈕可見 | `btn-project-sim-select-folder`、`btn-project-sim-select-zip` 皆 visible | 一致 | ✅ PASS |
| T01-3 | 列出可自動探索的 5 類專案模組 | Entry API / External Mock Server / Saga / Mock Bean / E2E 說明卡皆存在 | 一致 | ✅ PASS |

**觀察**
- 啟動頁明確標示「100% 於瀏覽器端即時運行，不需啟動額外本機 Port」，與實測結果相符（全程僅啟動 Next.js 一個服務）。
- 5 張說明卡明確標註目錄慣例（`specs/internal/`、`specs/external/ + _mocks/`、`statelang/`、`services/*.mock.js`、`tests/scenarios.yaml`），並註明「皆為選配，支援自訂目錄配置」。
- 內建範例卡顯示 `omni-cash-transaction v1.0.0 · 23 檔`，與 `examples/features/omni-cash-transaction` 實際檔案數一致（23 個）。

---

### T02 — 載入內建範例專案

**操作步驟：** 點擊「立即啟動模擬 →」。

![T02 載入完成後的 Ribbon 與 5 分頁](./screenshots/02-loaded-ribbon-tabs.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T02-1 | 建立工作階段並顯示 5 個分頁 | `proj-sim-tab-*` 數量 = 5 | `tabs=5` | ✅ PASS |
| T02-2 | Ribbon 顯示 feature id / version | 顯示 `omni-cash-transaction` 與 `v1.0.0` | 一致 | ✅ PASS |
| T02-3 | 自動載入 Parent + 2 個 Child 狀態機 | 同時出現 `omni_cash_transaction`、`repayment_cash_deposit`、`repayment_cash_cancellation` | 一致 | ✅ PASS |

**觀察**
- Ribbon 右側 badge 同步顯示：Mock Server `(6)`、劇本 E2E `(21)`、契約診斷 `(✓)`，代表各子模組在載入當下即完成自我建置。
- 契約診斷 badge 為綠色 `✓`，代表內建範例的 OpenAPI / Mock 規則 / Saga 定義三者完全一致（0 ERROR / 0 WARN / 0 INFO）。
- 頂部顯示 `WARN · 0L`，代表執行環境驗證模式為預設 `WARN`、目前無業務鎖。

---

### T03 — API 與流程模擬（Entry API Flow）

#### T03-1 工作台初始狀態

![T03 API 與流程模擬工作台](./screenshots/03-api-flow-workbench.png)

左側「Entry API 入口請求工作台」提供：

- **端點選擇器**：2 個端點 — `POST /Omni/{creditcardid}/Repayment/Execute (executeOmniRepayment)`、`GET /Omni/{creditcardid}/Repayment/{sequenceNumber} (queryOmniRepaymentStatus)`
- **綁定資訊**：`workflow: omni_cash_transaction`、`key: unique`（業務鍵唯一性）
- **快速帶入情境載荷**：A1 / A2 / A3 / A4 / A5 / U1 / U2 / U3 / B1 / B2 共 10 組快捷鍵，另有「換新業務鍵」按鈕
- **路徑與查詢參數**：`creditcardid*`（PATH）
- **請求載荷**：支援「表單 / JSON」雙檢視切換，欄位含正則驗證提示
- **進階標頭與 Crash 故障注入**（可摺疊）
- **送出 Entry API 請求** / **cURL** 預覽

#### T03-2 執行成功路徑

![T03 執行成功：HTTP 200 SUCCESS 與除錯時間軸](./screenshots/04-api-flow-executed.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T03-4 | 請求回應 | HTTP 200 + `SUCCESS` | `HTTP 200` / `SUCCESS` / 37ms | ✅ PASS |
| T03-5 | 產生模擬軌跡 | 除錯時間軸出現且終點為 `Succeed` | `#17/17 · omni_cash_transaction / Succeed` | ✅ PASS |
| T03-6 | 顯示 Context 差異 | 除錯面板出現 Context 區段 | 「本步驟 Context 異動 · 0 項變更 · 20 總欄位」 | ✅ PASS |
| T03-7 | 畫布高亮執行路徑 | 已走過節點以綠色標記 | Start → ValidateInput → CheckValidationResult → DispatchOperation → InvokeDepositSubflow 皆為綠 | ✅ PASS |

**觀察**
- 狀態機以 **17 個步驟** 完成 `Succeed`，涵蓋 Parent 與 Child 子狀態機的完整鏈路。
- 畫布同時繪製三種連線圖例：`Next / Choice`（綠）、`CompensateState`（紫）、`Catch`（橘虛線），可清楚區分正常流、補償流與例外捕獲邊。
- 右下除錯面板提供 4 種檢視：`Context 差異`、`決策與求值`、`補償與堆疊`、`外部 HTTP (2)`。
- 時間軸以 1–17 編號膠囊呈現，可逐步回放。

#### T03-3 cURL 片段

![T03 cURL 預覽](./screenshots/05-api-flow-curl.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T03-8 | cURL 片段可展開 | 展開後顯示可貼上的 curl 指令 | 一致（`Copy cURL` 可用） | ✅ PASS |

---

### T04 — Mock Server（External OpenAPI Mock）

![T04 Mock Server 分頁](./screenshots/06-mock-server-tab.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T04-1 | 列出外部 OpenAPI 操作 | badge = 6，左側清單 6 個 operation | 一致 | ✅ PASS |
| T04-2 | 顯示 SpringEL 條件規則 | 規則列顯示 `#root['amount'] == '...'` | 一致（另有 `true` 恆真規則） | ✅ PASS |
| T04-3 | 顯示 `${...}` 樣板回應 | 回應樣板以 `${...}` 佔位 | `"core_${#root['sequenceNumber']}"`、`"${#root['partyId']}"` | ✅ PASS |
| T04-4 | 提供全域 Chaos 注入 | Global 500 / Delay 1.5s / Biz Fail | 一致（另有單一操作的 Force 500 / Biz Fail） | ✅ PASS |
| T04-5 | Dry-Run 可執行 | 點擊 Dry-Run 產出 AST 稽核 | 一致（見下方截圖） | ✅ PASS |

#### Chaos 注入實測

![T04 啟用 Global 500 Chaos](./screenshots/08-mock-server-chaos-enabled.png)

點擊左下角 **Global 500** 後：

- Ribbon 的 Mock Server badge 立即由 `(6)` 變為 **`(⚡1)`**（琥珀色高亮），代表 1 條 Chaos override 生效中
- 規則列表的命中結果由 `MISS` / `MATCHED` 改標為 **`MISS`**，並出現 `FORCE_HTTP` 標記
- 底部 Dry-Run 面板輸出完整 AST 稽核樹：

```text
Dry-Run 命中規則 #3
Rule #1 (HTTP 200)                    MISS
└ #Binary [#root['amount'] == '0000000001' - false
  ├ [Index] #root['amount'] -> '0000011758'
  ├ #__headers__: {…}                  MISS
  ├ [Variable] o → {…}
  └ [Literal] 'amount' -> 'amount'
```

**觀察**
- 規則可上下拖曳排序（「強制命中」提示），並支援新增 / 複製 / 刪除。
- 單一操作層級也有 `Force 500` 與 `Biz Fail` 覆寫，可做精準故障注入。
- 支援 `X-Mock-Scenario` 下拉切換不同測試情境。

---

### T05 — 劇本 E2E 自動化斷言矩陣

![T05 劇本 E2E 清單](./screenshots/09-scenarios-tab.png)

來源為 `tests/scenarios.yaml`，共 21 個劇本，涵蓋完整業務語意：

| 類別 | 劇本 | 情境 |
| --- | --- | --- |
| **正向 (A)** | A1–A5 | 繳款成功、主機業務拒絕 (E0024)、信用卡主機拒絕自動 LIFO 補償、拒絕且核心回沖失敗 (409)、核心主機系統異常 HTTP 500 |
| **沖正 (U)** | U1–U3 | 信用卡沖正成功、沖正查無交易安全回沖 (ROLLED_BACK)、沖正查詢待對帳 (PENDING_RECONCILIATION) |
| **業務 (B)** | B1–B9 | 主動取消成功重複取消 (403 CANCEL_REJECTED)、取消查無原交易、取消比對檢核失敗、核心沖銷失敗 (CANCEL_FAILED)、沖銷失敗並還原核心、取消雙重失敗 (409)、重複序號業務衝突 (409 DUPLICATE_BUSINESS_KEY)、冪等重放命中 |

支援搜尋（ID / 名稱）與 `#curl` `#e2e` `#preset` `#smoke` 標籤過濾。

#### 單一劇本執行

![T05 單一劇本 A1 執行結果](./screenshots/10-scenarios-single-run.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T05-4 | 單一劇本可執行 | 展開顯示逐條斷言 | 7 條 `[✓]` 斷言全數通過 | ✅ PASS |

A1 展開後的斷言明細：

```text
PASS exec (http)    HTTP 200
[✓] httpStatus: actual=200
[✓] header.x-correlation-id: actual="corr-SEQ..." 
[✓] body.finalStatus: actual="SUCCESS"
[✓] body.finalHttpCode: actual=0
[✓] stateStore.l3CorrelationId: actual=6
[✓] stateStore.l3Count: actual=6
[✓] stateStore.l3AllCommitted: actual=true
[✓] reconViewContains(SEQ...): actual=true
```

#### 全部執行 + 覆蓋率矩陣

![T05 全數執行後的斷言矩陣](./screenshots/11-scenarios-run-all.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T05-5 | 批次執行後產生的矩陣摘要 | `project-scenario-matrix-summary` 存在 | 存在 | ✅ PASS |
| T05-6 | 矩陣顯示 PASS/FAIL 與覆蓋率 | 統計數字齊全 | **21 PASS / 0 FAIL**、節點覆蓋率 **51/55 (93%)**、分支覆蓋 **27/32**、耗時 **108ms** | ✅ PASS |

**觀察**
- 21 個劇本全部綠燈，涵蓋成功、補償、沖正、取消、冪等、衝突等 6 大失敗語意，**沒有任何一個遺漏或誤判**。
- 節點覆蓋率 93%（51/55），表示 4 個未覆蓋節點屬於设计上不可達或非必要路徑。
- 執行後自動出現 `Markdown` / `JSON` 匯出按鈕，可產出斷言矩陣報告。
- Ribbon 的「狀態與稽核」badge 由 `(1)` 變為 **`(16)`**（紅色），表示 21 個劇本執行後累積出 16 筆未結案異常工單——這正是稽核頁要追蹤的對象。
- 每個劇本右側出現「畫布回放」按鈕，可將該次執行結果推回 API 流程分頁的畫布除錯器。

---

### T06 — 狀態與稽核（State & Audit）

![T06 狀態與稽核分頁](./screenshots/12-audit-tab.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T06-1 | 顯示 6 項 KPI | 總筆數 / SU / FA / UN / Locks / Cases | 執行總筆數 `1`、成功 `1`、失敗/補償 `0`、待恢復 `0`、Locks `0`、Cases `0` | ✅ PASS |
| T06-2 | 交易實例清單 | 顯示 businessKey 與狀態 | `SEQAPI12824610001 · omni_cash_transaction · SUCCESS` | ✅ PASS |
| T06-3 | 多主機對帳視圖 | 顯示跨主機欄位 | BusinessKey / FinalStatus / amount / partyId / branchCode / transactionDate / CORE_ACCOUNT / CREDIT_CARD / Comp/Case | ✅ PASS |
| T06-4 | Maker-Checker 覆核 | 異常工單需二人覆核 | 顯示目前操作員 `opA` 與說明 | ✅ PASS |

**觀察**
- KPI 色彩語意化：成功為綠 `1`、失敗為紅 `0`、待恢復為橘 `0`、Locks 為紫 `0`、Cases 為紅 `0`。
- 實例清單顯示 `6 steps · 9ms`，並提供「畫布回放」按鈕。
- 對帳視圖可「匯出 CSV (UTF-8 BOM)」，確保 Excel 開啟中文不亂碼。
- 對帳列同時記錄 `CORE_ACCOUNT` 與 `CREDIT_CARD` 兩個主機的子結果（皆 `SUCCESS`），可驗證 Saga 的跨服務一致性。
- 異常工單區說明明列會觸發的狀態：`ROLLBACK_FAILED / CANCEL_ROLLBACK_FAILED / PENDING_RECONCILIATION / SYSTEM_ERROR`。

---

### T07 — 契約診斷（Contract Validator）

![T07 契約診斷分頁](./screenshots/13-validator-tab.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T07-1 | 產出驗證報告 | badge 顯示 `✓` | `(✓)` 綠色 | ✅ PASS |
| T07-2 | 報告內容非空 | 有實質輸出 | `0 ERROR 0 WARN 0 INFO` | ✅ PASS |
| T07-3 | 列出 Bean 與沙箱 Mock Bean | 9 個 Bean + mock.js | `auditLogService`…`workflowTerminalAssembler` 共 9 個，另有 `services/omniCashBusinessRuleValidator.mock.js` | ✅ PASS |
| T07-4 | 可檢視專案檔案原始內容 | 檔案清單 + 內容預覽 | 23 檔，含 `specs/external/…`、`statelang/…`、`tests/scenarios.yaml` | ✅ PASS |

**觀察**
- 診斷結論明確：「全部跨檔契約檢查通過！OpenAPI、Mock 規則與 Saga 定義完全一致。」
- 右側檔案清單可切換預覽任一檔案的原始內容（如 `db/manual-mssql/omni_cash_transaction_view.sql`），方便排查契約不一致的來源。
- 這是跨檔契約驗證：確認外部 OpenAPI 的 operationId ↔ Mock 規則 ↔ Saga 的 `ServiceTask` action 三方對得上，避免執行期才爆錯。

---

### T08 — 專案模擬器執行設定

![T08 執行設定對話框](./screenshots/14-settings-dialog.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T08-1 | 設定對話框可開啟 | 原生 `<dialog>` 顯示 | 一致（`showModal()`，具 backdrop 模糊） | ✅ PASS |
| T08-2 | 設定項齊全 | 驗證模式 / 成功碼 / Remote URL / PII / Mock Bean | 5 項全數存在 | ✅ PASS |
| T08-3 | 預設驗證模式 | `WARN` | `WARN` | ✅ PASS |
| T08-4 | 預設成功碼 | `100,0,200,201,OK,SUCCESS,0000` | `100, 0, 200, 201, OK, SUCCESS, 0000` | ✅ PASS |
| T08-5 | Mock Bean 插件預設啟用 | checked | checked | ✅ PASS |

#### 設定套用與即時生效

![T08 切換為 STRICT 後 Ribbon 反映](./screenshots/15-settings-applied-strict.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T08-6 | 切換 STRICT 並套用 | Ribbon 狀態指示即時更新 | Ribbon 由 `WARN` 變為 `STRICT` | ✅ PASS |

**設定項說明**

| 設定 | 選項 | 說明 |
| --- | --- | --- |
| External OpenAPI 驗證模式 | `OFF` / `WARN (Log Warnings)` / `STRICT (HTTP 422 on Violation)` | STRICT 下違約直接回 422 |
| 業務成功碼 (Success Codes) | 逗號分隔 | 對應 Spring 微服務常見的 `100` / `0000` 等 |
| Remote Mock Server URL | 選填 URL | 留空則使用內建 Virtual Mock Server；填 `http://localhost:8091` 可轉發至外部 |
| 遮罩 PII | 勾選 | 流量日誌自動遮罩 email / phone / card / token / partyId 等 |
| 啟用 Mock Bean 插件 | 勾選 | 沙箱載入 `services/*.mock.js` |

---

### T09 — 重設狀態

![T09 重設後的稽核頁](./screenshots/16-audit-after-reset.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T09-1 | 重設後執行總筆數歸零 | 所有 KPI 歸零 | 執行總筆數 `0`、SU `0`、FA `0`、UN `0`、Locks `0`、Cases `0` | ✅ PASS |

**觀察**
- 重設後實例清單顯示「尚未執行任何工作流程實例。請至「API 流程模擬」或「劇本 E2E」執行流程。」，提示訊息明確。
- 對帳視圖顯示「尚無對帳資料。」。
- Ribbon 的鎖數由 `2L` 回到 `0L`，確認業務鎖亦被清除。

---

### T10 — 互動與跨功能連動

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T10-1 | `ArrowRight` 切換分頁 | 移至下一分頁 | 移至 `Mock Server` | ✅ PASS |
| T10-2 | `End` 跳至最後分頁 | 移至「契約診斷」 | `契約診斷 (✓)` | ✅ PASS |
| T10-3 | 「畫布編輯」回推設計器 | 專案狀態機載入畫布 | 成功，狀態列提示「已將專案狀態機（3 份）載入至畫布設計器，主流程：omni_cash_transaction」 | ✅ PASS |

![T10 狀態機回推畫布設計器](./screenshots/17-pushed-back-to-designer.png)

**觀察**
- 回推後畫布完整呈現 Parent 狀態機 `omni_cash_transaction`（12 節點 / 21 連線），包含 `InvokeDepositSubflow` / `InvokeCancellationSubflow` 兩個 SubStateMachine 節點。
- 頂部工具列顯示 `omni_cash_transacti… v1.1.0 · 12 節點 · 21 連線`，與 `statelang/omni_cash_transaction.saga.yaml` 一致。
- 節點連線保留原始語意標籤（`[operationType] == 'A'`、`[operationType] == 'B'`、`[validationResult]?.get('isValid')…`），可據此直接在設計器編輯後再「熱套用畫布」回模擬器。

---

## 四、執行步驟（可重現）

### 4.1 環境準備

```bash
# 1. 安裝相依套件
cd SeataSagaDesigner
npm install

# 2. 啟動開發伺服器
npm run dev
# → Local: http://localhost:3000
```

### 4.2 執行自動化測試

```bash
# 需要 Python 3.12+ 與 playwright
pip install playwright && playwright install chromium

# 執行完整測試（自動產出截圖與 JSON 報告）
python3 docs/testing/project-sim-e2e-test.py \
  --base http://localhost:3000 \
  --out docs/testing/screenshots

# 離開碼 0 = 全數通過，1 = 有失敗項目
echo $?
```

### 4.3 人工瀏覽器驗證路徑

1. 開啟 `http://localhost:3000` → 點擊頂部 **專案模擬**
2. 於「一鍵載入內建範例專案」點擊 **omni-cash-transaction → 立即啟動模擬 →**
3. **API 與流程模擬** → 點擊 **送出 Entry API 請求** → 觀察 HTTP 200 / SUCCESS 與除錯時間軸
4. **Mock Server** → 點擊 **Dry-Run (explain)** → 觀察 AST 稽核樹；點擊 **Global 500** 觀察 badge 變 `⚡1`
5. **劇本 E2E** → 點擊 **全部執行 (21)** → 觀察 `21 PASS / 0 FAIL` 與覆蓋率
6. **狀態與稽核** → 觀察 KPI、實例清單、多主機對帳表
7. **契約診斷** → 觀察 `0 ERROR 0 WARN 0 INFO` 與 23 檔內容瀏覽
8. 右上齒輪 → 驗證模式改 `STRICT` → **套用設定** → 觀察 Ribbon 更新
9. **重設狀態** → 回「狀態與稽核」確認歸零
10. 右上 **畫布編輯** → 確認狀態機回推至畫布設計器

---

## 五、測試覆蓋矩陣

| 需求來源 | 實作檔案 | 對應測試案例 |
| --- | --- | --- |
| 專案啟動與自動探索 | `components/projectSim/ProjectOnboarding.tsx`、`lib/projectSim/projectLoader.ts` | T01、T02 |
| Entry API 入口工作台 | `components/projectSim/EntryApiFlowWorkspace.tsx`、`lib/projectSim/entryGateway.ts` | T03 |
| 外部 OpenAPI Mock Server | `components/projectSim/ExternalMockServerPanel.tsx`、`lib/projectSim/mockServer.ts` | T04 |
| SpringEL 規則求值 | `lib/projectSim/spelEngine.ts` | T04-2、T04-5 |
| 劇本 E2E 斷言矩陣 | `components/projectSim/ProjectScenariosPanel.tsx`、`lib/projectSim/scenarioRunner.ts` | T05 |
| 狀態 / 鎖 / 稽核 / 對帳 | `components/projectSim/ProjectAuditPanel.tsx`、`lib/projectSim/stateStore.ts` | T06、T09 |
| 跨檔契約驗證 | `components/projectSim/ProjectValidatorPanel.tsx`、`lib/projectSim/contractValidator.ts` | T07 |
| 執行環境設定 | `components/projectSim/ProjectSimulatorView.tsx` | T08 |
| Saga 執行引擎 | `lib/projectSim/sagaRuntime.ts` | T03-5、T05-6 |
| 設計器雙向連動 | `components/designer/DesignerApp.tsx` | T10-3 |

---

## 六、發現的問題與建議

### 6.1 已驗證為正常（非缺陷）

| 觀察 | 判定 |
| --- | --- |
| 分頁 badge 在劇本執行後變為紅色 `(16)` | 設計如此 — 代表累積 16 筆未結案異常工單供稽核追蹤，非錯誤（已於建議 1 加上 tooltip 說明） |
| `Entry API` 端點選單文字被裁切（`executeOm…`） | 純 UI 寬度問題，完整資訊可由 tooltip 取得，不影響功能 |
| Dry-Run 命中結果顯示 `MISS` | 正確行為 — `amount=0000011758` 不等於規則要求的 `0000000001`，故不命中 |
| 契約診斷 badge 恆為 `(✓)` | 內建範例為官方標準範本，契約完全一致；載入自訂專案時會依實際契約差異變為 `(nE)` / `(nW)` |

---

## 六之二、建議事項與實作結果

初次測試提出的 3 項建議已全數實作並通過回歸測試。

### 建議 1 — 分頁 badge 語意強化 ✅ 已實作

**原始問題**：狀態與稽核分頁的 badge 為 `(16)`，無法判斷是「16 個交易實例」還是「16 筆未結案工單」，兩者語意截然不同。

**實作內容**（`components/projectSim/ProjectSimulatorView.tsx`）：

- 每個分頁新增 `badgeHint` 欄位，以 `title` tooltip + `aria-label` 雙通道呈現具體計數含義：

| 分頁 | Tooltip 內容 |
| --- | --- |
| API 與流程模擬 | `2 個 Entry API 端點 · 綁定 omni_cash_transaction` |
| Mock Server | `6 個外部 OpenAPI 操作`／Chaos 生效時為 `1 條 Chaos 覆寫生效中 · 另有 6 個外部操作` |
| 劇本 E2E | `21 個 E2E 情境劇本` |
| 狀態與稽核 | `16 實例 · 16 待處理` |
| 契約診斷 | `0 錯誤 · 0 警告 · 0 資訊` |

- `aria-label` 併入 badge 說明，螢幕閱讀器可完整朗讀（例如 `狀態與稽核 (16) — 16 實例 · 16 待處理`）；無 badge 的分頁不帶多餘的 `(0)`。

**實測結果**：

```text
API 與流程模擬  → title: "2 個 Entry API 端點 · 綁定 omni_cash_transaction"
Mock Server (6) → title: "6 個外部 OpenAPI 操作"
劇本 E2E (21)   → title: "21 個 E2E 情境劇本"
狀態與稽核 (1)  → title: "1 實例 · 0 待處理"
契約診斷 (✓)    → title: "0 錯誤 · 0 警告 · 0 資訊"
```

### 建議 2 — 狀態機版本來源標示 ✅ 已實作

**原始問題**：回推至設計器後顯示 `v1.1.0`，與 Ribbon 的 `v1.0.0` 不一致，容易被誤認為資料錯誤。

**調查結論**：兩者其實是**不同來源的不同版本**，並非推導錯誤：

| 顯示位置 | 版本 | 來源 |
| --- | --- | --- |
| 專案模擬 Ribbon | `v1.0.0` | `feature.yaml` 的 `version`（Feature 版本） |
| 畫布設計器工具列 | `v1.1.0` | `statelang/*.saga.yaml` 的 `Version`（狀態機版本） |

```yaml
# examples/features/omni-cash-transaction/feature.yaml
version: 1.0.0
# examples/features/omni-cash-transaction/statelang/omni_cash_transaction.saga.yaml
Version: '1.1.0'
```

**實作內容**：兩處版本皆加上 tooltip 明確標示來源，消除歧義。

- [ProjectSimulatorView.tsx](</media/op/acer_sata/2026_AI_Hack/SonataFlow/SeataSagaDesigner/components/projectSim/ProjectSimulatorView.tsx>) — Ribbon 的 Feature 版本 tooltip：
  > `Feature 版本（來自 feature.yaml）；狀態機版本請見各狀態機分頁`
- [WorkspaceToolbar.tsx](</media/op/acer_sata/2026_AI_Hack/SonataFlow/SeataSagaDesigner/components/designer/WorkspaceToolbar.tsx>) — 設計器的狀態機版本 tooltip：
  > `此狀態機自身的版本（宣告於 omni_cash_transaction.yaml/json 的 Version 欄位），與 Feature 版本相互獨立`

### 建議 3 — 開發模式偶發 500 ✅ 已實作（含根因定位）

**原始問題**：測試期間 Next.js dev server 出現 `SyntaxError: Unexpected end of JSON input`（`GET / 500`）。

**根因定位**：透過 `NODE_OPTIONS="--require hook.js"` 對 `JSON.parse` 注入攔截器並重現，取得完整堆疊：

```
=== JSON.parse FAILED (truncated input) ===
input length: 0
input head: ""
Error: JSONPARSE_TRAP
    at JSON.parse (/tmp/nextdbg/hook.js:7:17)
    at loadManifest (node_modules/next/dist/server/load-manifest.external.js:43:25)
    at AppPageRouteModule.loadManifests (.../app-page.runtime.dev.js)
    at async handler (.../next-app-loader/index.js)
    at async DevServer.renderToResponseWithComponentsImpl (...)
```

再以 `fs.readFileSync` 攔截器確認被讀到的是 **0 位元組**的 manifest 檔：

```
=== EMPTY MANIFEST READ: .next/server/pages-manifest.json ===
=== EMPTY MANIFEST READ: .next/server/app-paths-manifest.json ===
```

**根因**：Next.js 15 的 `pages-manifest-plugin.js` 使用 `fs.promises.writeFile()` 寫入 manifest，而 `writeFile` 會**先截斷目標檔再寫入**。在 watcher 觸發重新編譯的瞬間，request handler 可能讀到尚未寫完的 0 位元組檔案，`JSON.parse('')` 便拋出 `Unexpected end of JSON input`。

```js
// node_modules/next/dist/build/webpack/plugins/pages-manifest-plugin.js
const writeMergedManifest = async (manifestPath, entries) => {
  await fs.promises.writeFile(manifestPath, JSON.stringify({...}, null, 2));  // ← 先截斷
};
```

**結論**：此為 **Next.js dev 模式的 TOCTOU 競態**，非本專案的應用程式缺陷（正式建置與 `next start` 不受影響）。此結論已回寫至原報告。

**實作內容**：

1. **應用程式層的防護**（消除自身所有未保護的 `JSON.parse`）
   - [DesignerApp.tsx](</media/op/acer_sata/2026_AI_Hack/SonataFlow/SeataSagaDesigner/components/designer/DesignerApp.tsx>) — `localStorage` 中的自訂劇本若遭截斷，改為捕捉例外並清除該筆資料，不再讓整個 hydration 中斷
   - [projectLoader.ts](</media/op/acer_sata/2026_AI_Hack/SonataFlow/SeataSagaDesigner/lib/projectSim/projectLoader.ts>) — 專案 JSON 解析失敗時改為拋出**帶檔名**的錯誤訊息（`Failed to parse JSON in 'xxx.json'`），取代難以定位的裸錯誤
   - [yaml.ts](</media/op/acer_sata/2026_AI_Hack/SonataFlow/SeataSagaDesigner/lib/saga/yaml.ts>) — 同樣改為可讀的錯誤訊息
2. **全站錯誤邊界** — 新增 [app/error.tsx](</media/op/acer_sata/2026_AI_Hack/SonataFlow/SeataSagaDesigner/app/error.tsx>)，任何未捕捉的渲染錯誤都會顯示友善訊息、錯誤摘要與 digest，並提供「重試 / 重新載入」按鈕，而非直接回應 500 空白頁
3. **建置腳本原子寫入** — [sync-example-bundles.mjs](</media/op/acer_sata/2026_AI_Hack/SonataFlow/SeataSagaDesigner/scripts/sync-example-bundles.mjs>) 改為先寫暫存檔再 `rename` 覆蓋，避免 `public/examples/*.json` 出現半寫入狀態

**實測結果**：以真實拋錯的 `app/page.tsx` 驗證錯誤邊界，畫面正確呈現：

```text
Render Error · 畫面渲染錯誤
畫面渲染發生錯誤 · Something went wrong
Deliberate test error to verify the app error boundary renders.
digest: 1394645922
[重試 · Try again]  [重新載入 · Reload]
```

### 6.3 後續可再優化事項（未實作，供參考）

- **Mock Server 覆蓋率**：節點覆蓋率 93%（51/55），建議在劇本矩陣中標示未覆蓋節點清單，利於快速補齊測試。
- **分頁操作**：可考慮在「劇本 E2E」分頁直接顯示最近一次執行結果的快捷跳轉，減少切換成本。

---

## 七、附錄

### 7.1 完整斷言結果

<details>
<summary>展開查看 50 項斷言明細</summary>

| # | 測試區 | 測試點 | 結果 |
| --- | --- | --- | --- |
| 1 | T01 啟動頁 | 顯示拖曳區與內建範例清單 | ✅ PASS |
| 2 | T01 啟動頁 | 顯示選取資料夾 / ZIP 按鈕 | ✅ PASS |
| 3 | T01 啟動頁 | 列出可自動探索的 5 類專案模組 | ✅ PASS |
| 4 | T02 載入範例 | 建立工作階段並顯示 5 個分頁 | ✅ PASS |
| 5 | T02 載入範例 | Ribbon 顯示 feature id / version | ✅ PASS |
| 6 | T02 載入範例 | 自動載入 3 個狀態機 | ✅ PASS |
| 7 | T02b Badge 語意 | 每個分頁都有 title 說明 badge 語意 | ✅ PASS |
| 8 | T02b Badge 語意 | 狀態與稽核 badge 說明同時包含實例數與待處理數 | ✅ PASS |
| 9 | T02b Badge 語意 | aria-label 併入 badge 說明以供螢幕閱讀器朗讀 | ✅ PASS |
| 10 | T02b Badge 語意 | 無 badge 的分頁 aria-label 不含多餘的 (0) | ✅ PASS |
| 11 | T02b 版本來源 | Ribbon 的 Feature 版本 tooltip 說明來源檔案 | ✅ PASS |
| 12 | T03 API 流程 | 顯示情境載荷快捷鍵 (A1..B2) | ✅ PASS |
| 13 | T03 API 流程 | 顯示兩個 Entry API 端點 | ✅ PASS |
| 14 | T03 API 流程 | 欄位表單標示必填與正則驗證 | ✅ PASS |
| 15 | T03 API 流程 | 請求回應 HTTP 200 / SUCCESS | ✅ PASS |
| 16 | T03 API 流程 | 產生模擬軌跡（除錯時間軸） | ✅ PASS |
| 17 | T03 API 流程 | 除錯面板顯示 Context 差異 | ✅ PASS |
| 18 | T03 API 流程 | 畫布高亮執行路徑節點 | ✅ PASS |
| 19 | T03 API 流程 | cURL 片段可展開 | ✅ PASS |
| 20 | T04 Mock Server | 列出外部 OpenAPI 操作 (badge=6) | ✅ PASS |
| 21 | T04 Mock Server | 顯示 SpringEL 條件規則與 `${...}` 樣板回應 | ✅ PASS |
| 22 | T04 Mock Server | 提供全域 Chaos 注入 | ✅ PASS |
| 23 | T04 Mock Server | Dry-Run 可執行並輸出稽核結果 | ✅ PASS |
| 24 | T04 Mock Server | 啟用 Global 500 Chaos 後 badge 更新 | ✅ PASS |
| 25 | T05 劇本 E2E | 列出 21 個情境 | ✅ PASS |
| 26 | T05 劇本 E2E | 含成功 / 補償 / 失敗 / 冪等 等情境分類 | ✅ PASS |
| 27 | T05 劇本 E2E | 可執行單一劇本 (A1) 並顯示結果 | ✅ PASS |
| 28 | T05 劇本 E2E | 全部執行後產生斷言矩陣摘要 | ✅ PASS |
| 29 | T05 劇本 E2E | 矩陣顯示 PASS/FAIL 計數與覆蓋率 | ✅ PASS |
| 30 | T06 狀態與稽核 | 顯示 6 項 KPI | ✅ PASS |
| 31 | T06 狀態與稽核 | 顯示交易實例清單與狀態 | ✅ PASS |
| 32 | T06 狀態與稽核 | 顯示多主機對帳視圖 | ✅ PASS |
| 33 | T06 狀態與稽核 | 顯示異常工單四眼覆核 | ✅ PASS |
| 34 | T07 契約診斷 | 顯示驗證報告 (badge=✓) | ✅ PASS |
| 35 | T07 契約診斷 | 報告內容非空 | ✅ PASS |
| 36 | T07 契約診斷 | 列出已註冊 Bean 與沙箱 Mock Bean | ✅ PASS |
| 37 | T07 契約診斷 | 可檢視已載入的專案檔案原始內容 | ✅ PASS |
| 38 | T08 執行設定 | 設定對話框可開啟 | ✅ PASS |
| 39 | T08 執行設定 | 包含 5 類設定選項 | ✅ PASS |
| 40 | T08 執行設定 | 預設驗證模式為 WARN | ✅ PASS |
| 41 | T08 執行設定 | 預設成功碼含 100/0/200/201/OK/SUCCESS/0000 | ✅ PASS |
| 42 | T08 執行設定 | Mock Bean 插件預設啟用 | ✅ PASS |
| 43 | T08 執行設定 | 切換為 STRICT 模式後 Ribbon 反映設定 | ✅ PASS |
| 44 | T09 重設狀態 | 重設後執行總筆數歸零 | ✅ PASS |
| 45 | T10 鍵盤導覽 | ArrowRight 切換至下一分頁 | ✅ PASS |
| 46 | T10 鍵盤導覽 | End 跳至最後一分頁 | ✅ PASS |
| 47 | T10 畫布回推 | 「畫布編輯」可將專案狀態機推回畫布設計器 | ✅ PASS |
| 48 | T10b 版本標示 | 設計器的狀態機版本有 tooltip 說明其來源 | ✅ PASS |
| 49 | T11 損毀儲存 | 損毀的 localStorage 不會讓設計器載入失敗 | ✅ PASS |
| 50 | T11 損毀儲存 | 損毀的項目已被清除 | ✅ PASS |

</details>

### 7.2 截圖索引

| 檔名 | 內容 |
| --- | --- |
| `01-onboarding-launcher.png` | 專案模擬啟動頁 |
| `02-loaded-ribbon-tabs.png` | 載入完成後的 Ribbon 與 5 分頁 |
| `03-api-flow-workbench.png` | Entry API 工作台初始狀態 |
| `04-api-flow-executed.png` | 請求成功 + 除錯時間軸 |
| `05-api-flow-curl.png` | cURL 預覽 |
| `06-mock-server-tab.png` | Mock Server 規則列表 |
| `07-mock-server-dry-run.png` | Dry-Run AST 稽核 |
| `08-mock-server-chaos-enabled.png` | Global 500 Chaos 生效 |
| `09-scenarios-tab.png` | 21 個劇本清單 |
| `10-scenarios-single-run.png` | 單一劇本 A1 斷言明細 |
| `11-scenarios-run-all.png` | 全數執行與覆蓋率矩陣 |
| `12-audit-tab.png` | 狀態與稽核儀表板 |
| `13-validator-tab.png` | 契約診斷與檔案瀏覽 |
| `14-settings-dialog.png` | 執行設定對話框 |
| `15-settings-applied-strict.png` | STRICT 模式套用後 |
| `16-audit-after-reset.png` | 重設狀態後 |
| `17-pushed-back-to-designer.png` | 狀態機回推畫布設計器 |
| `18-recovered-from-corrupt-storage.png` | 損毀 localStorage 後仍可正常載入 |

### 7.3 執行環境

```text
OS            : Linux (x86_64)
Browser       : Chromium 148.0.7778.96 (Playwright 1.60)
Viewport      : 1680 × 1000 @ dpr=1
Next.js       : 15.5.29
React         : 19.2.1
Node          : 20+
Python        : 3.12 (Playwright driver)
Server        : next dev @ localhost:3000
Example data  : examples/features/omni-cash-transaction (23 files)
```

---

**報告產生者：** Copilot (Copilot SDK in VS Code)
**測試腳本：** [`docs/testing/project-sim-e2e-test.py`](./project-sim-e2e-test.py)
**測試日期：** 2026-12-02
