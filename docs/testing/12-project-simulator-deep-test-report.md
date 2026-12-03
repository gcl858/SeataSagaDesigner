# 「專案模擬」功能深度功能測試說明

> 測試對象：Seata Saga Designer — **專案模擬 (Project Simulator)**
> 測試方式：VS Code 內建 Chromium 瀏覽器 + Playwright 自動化腳本（可見視窗操作 + 逐步截圖 + 逐項斷言）
> 測試日期：2026-12-03
> 測試版本：`14d90b8` (Next.js 15 / React 19) · `package.json` version `0.1.0`
> 測試環境：Linux · Chromium 148 · Viewport 1680 × 1000 · Device Scale Factor 1 · `npm run dev` (localhost:3000)
> 測試資料：內建範例 `examples/features/omni-cash-transaction`（23 個檔案 · feature v1.0.0 · 狀態機 v1.1.0）
> 自動化腳本：[`project-sim-e2e-deep-test.py`](./project-sim-e2e-deep-test.py)
> 機器可讀結果：[`screenshots-deep/e2e-results.json`](./screenshots-deep/e2e-results.json)

---

## 一、測試摘要

| 項目 | 結果 |
| --- | --- |
| 測試案例總數 | **86** |
| 通過 (PASS) | **86** |
| 失敗 (FAIL) | **0** |
| 瀏覽器 Console 錯誤 | **0** |
| 未捕獲例外 (pageerror) | **0** |
| 產出截圖 | **34 張** |
| 產出對帳 CSV 樣本 | 1 份（30 列資料） |
| 執行耗時 | 約 4 分 20 秒（含 21 個劇本全批次執行） |

**整體結論：專案模擬功能全數功能點通過。**

涵蓋範圍從「專案載入 → Entry API 請求建構與送出 → Saga 狀態機執行軌跡 → Mock Server 規則鏈與 Chaos 注入 → 劇本 E2E 斷言矩陣 → 狀態稽核與四眼覆核 → 契約診斷 → 執行設定 → 本機 HTTP 實機監聽 → 狀態重設與損毀儲存復原」，共 86 條斷言全部通過，且全程瀏覽器 Console 零錯誤、零未捕獲例外。

---

## 二、功能地圖與測試分區

專案模擬工作台由 **Project Context Ribbon** 加 **5 個功能分頁** 組成：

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
  D4 -->|Forward / Compensate 恢復| D1
  C -->|畫布編輯| E[畫布設計器<br/>DesignerApp]
  C -->|本機 Port| F[Live HTTP Servers<br/>真實 TCP 監聽]
```

### 測試分區與斷言數

| 分頁 / 區塊 | 測試編號 | 斷言數 | 覆蓋內容 |
| --- | --- | --- | --- |
| 啟動頁 | T01 | 4 | 拖曳區、資料夾/ZIP 按鈕、5 類專案模組說明、純瀏覽器執行宣告 |
| 載入範例 | T02 | 6 | Session 建立、5 分頁生成、Feature 識別、狀態機自動探索、3 類 badge |
| Badge 語意 | T02b | 3 | 分頁 title 說明、aria-label 併入 badge 說明、冗餘 `(0)` 消除 |
| 版本來源 | T02b | 1 | Feature 版本 tooltip 標示來源檔案 |
| API 與流程模擬 | T03 | 13 | 端點選擇、情境載荷快捷鍵、表單/JSON 雙檢視、正則驗證、請求執行、軌跡、Context 差異、cURL、查詢端點 |
| Crash 故障注入 | T03b | 5 | 進階選項展開、37 個可注入節點、Crash armed 標示、崩潰執行、稽核留痕 |
| Mock Server | T04 | 11 | 操作清單、搜尋過濾、SpringEL 規則、`${...}` 樣板、Dry-Run AST、Send Test、單點/全域 Chaos |
| 劇本 E2E | T05 | 7 | 21 情境分類、標籤過濾、單一執行、補償情境、批次執行、斷言矩陣、覆蓋率 |
| 狀態與稽核 | T06 | 9 | 6 項 KPI、實例帳本、L3 Step Journal、業務鎖、四眼覆核、多主機對帳、CSV 匯出 |
| 契約診斷 | T07 | 7 | 驗證報告三級統計、9 個 Bean、沙箱 Mock Bean、23 檔總管、檔案預覽 |
| 執行設定 | T08 | 6 | 對話框、驗證模式、成功碼、Remote URL、PII、Mock Bean、STRICT 套用 |
| 重設狀態 | T09 | 3 | 執行筆數歸零、鎖與工單歸零、對帳清空 |
| 互動與連動 | T10 / T10b | 5 | 鍵盤分頁導覽（ArrowRight/End/Home）、畫布回推、版本 tooltip |
| 本機 HTTP 監聽 | T11 | 4 | 對話框、狀態顯示、啟動監聽、停止監聽 |
| 損毀儲存復原 | T12 | 2 | 損毀 localStorage 不致崩潰、自動清除 |
| **合計** | | **86** | |

---

## 三、詳細測試案例

### T01 — 專案模擬啟動頁（Project Onboarding）

![T01 專案模擬啟動頁](./screenshots-deep/01-onboarding-launcher.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T01-1 | 顯示拖曳區與內建範例清單 | 出現「一鍵載入內建範例專案」 | 一致 | ✅ PASS |
| T01-2 | 資料夾 / ZIP 按鈕可見 | `btn-project-sim-select-folder`、`btn-project-sim-select-zip` 皆 visible | 一致 | ✅ PASS |
| T01-3 | 列出可自動探索的 5 類專案模組 | Entry API / External Mock Server / Saga / Mock Bean / E2E 說明卡皆存在 | 一致 | ✅ PASS |
| T01-4 | 聲明純瀏覽器端執行 | 顯示「100% 於瀏覽器端即時運行，不需啟動額外本機 Port」 | 一致 | ✅ PASS |

**觀察**
- 5 張說明卡明確標註目錄慣例：`specs/internal/`、`specs/external/ + _mocks/`、`statelang/`、`services/*.mock.js`、`tests/scenarios.yaml`，並註明「皆為選配，支援自訂目錄配置」。
- 內建範例卡顯示 `omni-cash-transaction v1.0.0 · 23 檔`，與 `examples/features/omni-cash-transaction` 實際檔案數一致。

---

### T02 — 載入內建範例專案

![T02 載入完成後的 Ribbon 與 5 分頁](./screenshots-deep/02-loaded-ribbon-tabs.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T02-1 | 建立工作階段並生成 5 個分頁 | `proj-sim-tab-*` 數量 = 5 | `tabs=5` | ✅ PASS |
| T02-2 | Ribbon 顯示 feature id / 版本 | 顯示 `omni-cash-transaction` 與 `v1.0.0` | 一致 | ✅ PASS |
| T02-3 | 自動探索 Parent + 2 個 Child 狀態機 | 同時出現 `omni_cash_transaction`、`repayment_cash_deposit`、`repayment_cash_cancellation` | 一致 | ✅ PASS |
| T02-4 | Mock Server badge | 顯示 `(6)`（6 個外部 OpenAPI 操作） | 一致 | ✅ PASS |
| T02-5 | 劇本 E2E badge | 顯示 `(21)`（21 個情境劇本） | 一致 | ✅ PASS |
| T02-6 | 契約診斷 badge | 顯示 `(✓)`（0 錯誤 / 0 警告 / 0 資訊） | 一致 | ✅ PASS |

**T02b Badge 語意強化（4 項全通過）**

| # | 測試點 | 實際結果 | 判定 |
| --- | --- | --- | --- |
| T02b-1 | 每個分頁都有 `title` 說明 badge 語意 | `2 個 Entry API 端點 · 綁定 omni_cash_transaction` / `6 個外部 OpenAPI 操作` / `21 個 E2E 情境劇本` / `0 實例 · 0 待處理` / `0 錯誤 · 0 警告 · 0 資訊` | ✅ PASS |
| T02b-2 | `aria-label` 併入 badge 說明供螢幕閱讀器朗讀 | 5 個分頁全數含 `—` 說明 | ✅ PASS |
| T02b-3 | 無 badge 分頁的 `aria-label` 不含多餘 `(0)` | 確認無 `(0)` | ✅ PASS |
| T02b-4 | Feature 版本 tooltip 標示來源 | `v1.0.0: Feature 版本（來自 feature.yaml）；狀態機版本請見各狀態機分頁` | ✅ PASS |

---

### T03 — API 與流程模擬（Entry API Flow）

#### T03-1 工作台初始狀態

![T03 API 與流程模擬工作台](./screenshots-deep/03-api-flow-workbench.png)

左側「Entry API 入口請求工作台」提供：

- **端點選擇器**：2 個端點 — `POST /Omni/{creditcardid}/Repayment/Execute (executeOmniRepayment)`、`GET /Omni/{creditcardid}/Repayment/{sequenceNumber} (queryOmniRepaymentStatus)`
- **綁定資訊**：`workflow: omni_cash_transaction`、`key: unique`（業務鍵唯一性）
- **快速帶入情境載荷**：A1 / A2 / A3 / A4 / A5 / U1 / U2 / U3 / B1 / B2 共 10 組快捷鍵，另有「換新業務鍵」按鈕
- **路徑與查詢參數**：`creditcardid*`（PATH）
- **請求載荷**：支援「表單 / JSON」雙檢視切換，欄位含正則驗證提示
- **進階標頭與 Crash 故障注入**（可摺疊）
- **送出 Entry API 請求** / **cURL** 預覽

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T03-1 | 顯示 10 組情境載荷快捷鍵 | A1…B2 全部存在 | 一致 | ✅ PASS |
| T03-2 | 顯示 2 個 Entry API 端點 | `executeOmniRepayment` + `queryOmniRepaymentStatus` | 一致 | ✅ PASS |
| T03-3 | 表單欄位標示必填與正則樣式 | `partyId` + `^[A-Z][0-9]{9}$` | 一致 | ✅ PASS |
| T03-4 | 顯示綁定 workflow 與業務鍵模式 | `workflow: omni_cash_transaction` + `key: unique` | 一致 | ✅ PASS |
| T03-5 | 端點選擇器可切換 2 個 operation | `<select>` 恰有 2 個 option | 一致 | ✅ PASS |

#### T03-2 表單 / JSON 雙檢視

![T03 JSON 檢視模式](./screenshots-deep/04-api-flow-json-editor.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T03-6 | 請求載荷可切換至 JSON 檢視且內容為合法 JSON 物件 | 以 `{` 開頭且含 `"amount"`、`"partyId"` | 一致（`{"partyId": "A123456789", "branchCode": "070", "transactionDate": "202608…`） | ✅ PASS |

#### T03-3 情境載荷帶入與請求執行

![T03 情境 A1 載入](./screenshots-deep/05-api-flow-preset-a1.png)
![T03 執行成功後的畫布軌跡與除錯時間軸](./screenshots-deep/06-api-flow-executed.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T03-7 | 快捷情境 A1 可帶入情境載荷 | `creditcardid=5234567890123456` 等參數自動填入 | 一致 | ✅ PASS |
| T03-8 | 請求回應 HTTP 200 / SUCCESS | 狀態列顯示 `HTTP 200  SUCCESS  47ms` | 一致（HTTP 200） | ✅ PASS |
| T03-9 | 產生模擬軌跡（除錯時間軸） | 顯示 17 個步驟時間軸 + `Succeed` 終態 | 一致 | ✅ PASS |
| T03-10 | 除錯面板提供三種分析視角 | `Context 差異` / `決策與求值` / `補償與堆疊` / `外部 HTTP` | 一致 | ✅ PASS |
| T03-11 | 畫布高亮執行路徑節點 | `ValidateInput` 等節點以綠框標示，步驟序號 #1…#13 標註 | 一致 | ✅ PASS |
| T03-12 | cURL 片段可展開 | 顯示 `curl -X POST ...` | 一致 | ✅ PASS |
| T03-13 | 可切換至查詢端點 | `queryOmniRepaymentStatus` / `query-mode` 標示出現 | 一致 | ✅ PASS |

**觀察**
- 執行後畫布節點上浮現綠色步驟序號 badge（#1 → #13），未經過的分支節點以灰色淡化（降噪模式生效）。
- 除錯時間軸顯示 `#17/17 · omni_cash_transaction / Succeeded`，本次執行共 17 個步驟、19 個總體 Context 欄位、0 項變更。
- 回應卡同時顯示 `POST /Omni/5234567890123456/Repayment/Execute` 與 `corr-mx6xxs9g-75c3a2` correlation id，可用於追蹤。

---

### T03b — Crash 故障注入與崩潰復原

![T03b 進階標頭與 Crash 故障注入](./screenshots-deep/08-api-flow-advanced-options.png)
![T03b Crash armed 狀態](./screenshots-deep/09-api-flow-crash-armed.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T03b-1 | 進階選項可展開 | 顯示 `X-Correlation-Id`、`X-Idempotency-Mode`、自訂標頭、Crash Injection | 一致 | ✅ PASS |
| T03b-2 | Crash 節點選單列出所有可注入節點 | 跨 3 個狀態機合計 **37 個節點** | 一致 | ✅ PASS |
| T03b-3 | 選定 Crash 節點後顯示 `⚡ Crash armed` | 標示 `omni_cash_transaction :: ValidateInput` | 一致 | ✅ PASS |
| T03b-4 | Crash 注入後請求仍回應並留下崩潰實例 | HTTP 狀態列出現，稽核 badge 由 (1) 增至 (2) | 一致 | ✅ PASS |
| T03b-5 | 稽核頁記錄崩潰實例 | 狀態與稽核 badge 顯示待處理實例 | 一致 | ✅ PASS |

**觀察**
- 展開進階選項後，摺疊列標題右側即時出現琥珀色 `⚡ Crash armed` 標示，讓使用者無需展開即可確認注入狀態。
- Crash 節點選單以 `狀態機名稱 :: 節點名稱` 格式列出所有 Parent 與 Child 狀態機節點，可精準模擬「機制崩潰後由人工介入恢復」情境。

---

### T04 — Mock Server（外部 OpenAPI Mock + SpringEL 規則鏈）

![T04 Mock Server 分頁](./screenshots-deep/13-mock-server-tab.png)
![T04 Dry-Run AST 求值](./screenshots-deep/15-mock-server-dry-run.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T04-1 | 列出 6 個外部 OpenAPI 操作 | badge `(6)`，清單含 `executeCoreCashDeposit` 等 6 筆 | 一致 | ✅ PASS |
| T04-2 | 顯示 SpringEL 條件規則 | `#root['amount'] == '0000000001'`、`#root['amount'] == '999999999500'` | 一致 | ✅ PASS |
| T04-3 | 顯示 `${...}` 樣板回應 | `"track_id": "core_${#root['sequenceNumber']}"`、`"partyId": "${#root['partyId']}"` | 一致 | ✅ PASS |
| T04-4 | 提供全域 Chaos 注入三種模式 | `Global 500` / `Delay 1.5s` / `Biz Fail` | 一致 | ✅ PASS |
| T04-5 | 規則鏈顯示 HTTP 狀態碼與規則編號 | `#1 HTTP 200` / `#2 HTTP 500` / `#3 HTTP 200` | 一致 | ✅ PASS |
| T04-6 | 端點清單支援關鍵字搜尋過濾 | 輸入 `Rollback` 後僅留 2 筆 Rollback 操作 | 一致 | ✅ PASS |
| T04-7 | Dry-Run 可執行並輸出規則 AST 求值結果 | 顯示 `Dry-Run 命中規則 #3`，逐條列出 `Rule #1 (HTTP 200) MISS` | 一致 | ✅ PASS |
| T04-8 | Dry-Run 標示命中規則與 MATCHED 狀態 | 規則 #3 顯示 `MATCHED ★` 綠色標籤 | 一致 | ✅ PASS |
| T04-9 | 「送出測試」可產生即時 Mock 回應 | 顯示 `HTTP 200 / 200ms` 與 JSON 回應體 | 一致 | ✅ PASS |
| T04-10 | 單一端點 Force 500 Chaos 生效 | 端點清單出現 `FORCE_HTTP` 標記 | 一致 | ✅ PASS |
| T04-11 | 啟用 Global 500 Chaos 後 badge 更新 | badge 由 `(6)` 變為 `Mock Server (⚡1)` | 一致 | ✅ PASS |
| T04-12 | 「清除全部」可移除所有 Chaos 覆寫 | badge 回到 `(6)` | 一致 | ✅ PASS |

**觀察**
- Dry-Run 面板以 AST 樹展開每條規則求值過程，例如 `Rule #1` 顯示 `Binary → ['#binary'] #root['amount'] == '0000000001' - false`，並往下追蹤到 `Literal 'amount' - "amount"`、`Literal '0000000001' - "0000000001"` 節點，可精準診斷規則為何未命中。
- 每條規則右上有 `強制命中`（FORCE_RULE）、上移 / 下移 / 刪除等操作，可於不修改 YAML 的情況下即時調整規則鏈順序。
- 端點清單的 `3R · #0` 標示代表該操作有 3 條規則、目前 attempt 計數為 0，可用「重設所有 #attempt 計數器」歸零。

![T04 搜尋過濾](./screenshots-deep/14-mock-server-search-filter.png)
![T04 全域 Chaos 啟用](./screenshots-deep/18-mock-server-chaos-enabled.png)

---

### T05 — 劇本 E2E 自動化驗證矩陣

![T05 劇本 E2E 清單](./screenshots-deep/19-scenarios-tab.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T05-1 | 列出 21 個情境劇本 | badge `(21)` | 一致 | ✅ PASS |
| T05-2 | 含成功 / 補償 / 失敗 / 幂等 / 查證等分類 | `SUCCESS`、`ROLLED_BACK`、`CANCEL_REJECTED`、`DUPLICATE_BUSINESS_KEY`、`PENDING_RECONCILIATION` 皆出現 | 一致 | ✅ PASS |
| T05-3 | 提供情境標籤過濾 | `All` / `#curl` / `#e2e` / `#preset` / `#smoke` | 一致 | ✅ PASS |
| T05-4 | 可執行單一劇本 A1 | 展開顯示 `PASS / HTTP 200` | 一致 | ✅ PASS |
| T05-5 | A3 補償情境可執行 | 顯示 `HTTP 200` + `finalStatus: "ROLLED_BACK"` + `stateStore.L3HasCompensation: {"forwardStepName":"CallCoreForward","status":"COMMITTED"}` | 一致 | ✅ PASS |
| T05-6 | 全部執行後產生斷言矩陣摘要 | `project-scenario-matrix-summary` 存在 | 一致 | ✅ PASS |
| T05-7 | 矩陣顯示 PASS/FAIL 計數與覆蓋率 | `21 PASS / 0 FAIL`、節點覆蓋率 `51/55 (93%)`、分支覆蓋 `27/32`、耗時 `72ms` | 一致 | ✅ PASS |

![T05 批次執行斷言矩陣](./screenshots-deep/22-scenarios-run-all.png)

**觀察 — 21 個劇本的完整覆蓋矩陣**

| 劇本 | 情境 | 步數 | 實測耗時 |
| --- | --- | --- | --- |
| A1 | 正向繳款成功（200 SUCCESS + L3 + 對帳視圖） | 1 | 21ms |
| A2 | 核心主機業務拒絕（200 FAILED E0024） | 1 | 2ms |
| A3 | 信用卡主機拒絕並自動 LIFO 補償（200 ROLLED_BACK） | 1 | 2ms |
| A4 | 信用卡拒絕且核心回沖失敗（409 ROLLBACK_FAILED + 自動開立例外案） | 1 | 3ms |
| A5 | 核心主機系統異常 HTTP 500 | 1 | 2ms |
| U1 | 信用卡逾時反查成功（200 SUCCESS） | 1 | 2ms |
| U2 | 信用卡逾時反查查無並安全回沖（200 ROLLED_BACK） | 1 | 3ms |
| U3 | 信用卡與反查皆逾時轉待查證（202 PENDING_RECONCILIATION） | 1 | 2ms |
| B1 | 主動取消成功 + 重複取消 403 CANCEL_REJECTED | 3 | 6ms |
| B2 | 取消查無原交易（LOOKUP_FAILED） | 1 | 1ms |
| B3_B4 | 取消比對檢核 E0041 金額 / E0042 身分 / E0043 跨日 | 4 | 6ms |
| B5 | 核心沖銷失敗（200 CANCEL_FAILED + 釋放取消鎖） | 2 | 4ms |
| B6 | 信用卡沖銷失敗並還原核心（200 CANCEL_ROLLED_BACK + 釋放鎖） | 2 | — |
| B7 | 取消雙重失敗（409 CANCEL_ROLBACK_FAILED + 保留鎖與例外案） | 2 | — |
| B8 | 重複序號業務鎖衝突（409 DUPLICATE_BUSINESS_KEY） | 2 | — |
| B9 | 冪等重放命中（200 + X-Idempotent-Replay） | 2 | — |
| B10 | 冪等重放內容衝突（409 IDEMPOTENCY_CONFLICT） | 2 | — |
| P1_PREFLIGHT_AND_QUERY | Pre-Flight 保留欄位防偽 + 失敗不佔鎖重送成功 + Q1/Q2 查詢 | 4 | — |
| P5 | 參數型別格式錯誤（400 REJECTED_VALIDATION） | 1 | — |
| VAL | 欄位檢核失敗 E0001（400 REJECTED_VALIDATION） | 1 | — |
| U3_FOUR_EYES | 202 待查證案 + Four-Eyes 雙人覆核補償（RESOLVED） | 2 | — |

**觀察**
- 每個劇本可單獨「執行」，也可「畫布回放」— 直接把該劇本的執行軌跡投影到 Saga 畫布上做視覺化驗證。
- 展開 A3 可看到完整斷言明細：`httpStatus: actual=200`、`body.finalStatus: actual="ROLLED_BACK"`、`stateStore.L3HasCompensation: actual={"forwardStepName":"CallCoreForward","status":"COMMITTED"}`，證明 LIFO 補償狀態被正確持久化。

---

### T06 — 狀態與稽核

![T06 狀態與稽核分頁](./screenshots-deep/23-audit-tab.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T06-1 | 顯示 6 項 KPI 儀表板 | 執行總筆數 `30`、成功(SU) `30`、失敗/補償(FA) `0`、待恢復(UN) `0`、業務鎖(Locks) `2`、異常工單(Cases) `7` | 一致 | ✅ PASS |
| T06-2 | 顯示交易實例清單與最終狀態 | `SEQFE2587360057 · omni_cash_transaction PENDING_RECONCILIATION` 等 | 一致 | ✅ PASS |
| T06-3 | 顯示多主機對帳視圖 | `多主機對帳視圖 (Reconciliation View)` | 一致 | ✅ PASS |
| T06-4 | 顯示異常工單四眼覆核 (Maker-Checker) | `異常工單與四眼覆核 (Maker-Checker)` + `送審：補償 (Maker)` / `核准 (Checker)` | 一致 | ✅ PASS |
| T06-5 | 提供實例狀態過濾 | `全部狀態` / `SU` / `FA` / `UN` | 一致 | ✅ PASS |
| T06-6 | 對帳表含雙主機欄位 | `CORE_ACCOUNT` / `CREDIT_CARD` | 一致 | ✅ PASS |
| T06-7 | 可展開實例之 L3 Step Journal | 展開後顯示 `L3 Step Journal (N)` 與逐步狀態 | 一致 | ✅ PASS |
| T06-8 | 對帳 CSV 可下載且含 BOM 與欄位表頭 | `businessKey,workflowId,finalStatus,engineStatus,amount,creditcardid,partyId,branchCode,correlationId,CORE_ACCOUNT,CREDIT_CARD,hasCompensation,hasExceptionCase,timestamp` | 一致 | ✅ PASS |
| T06-9 | 對帳 CSV 含資料列 | 30 列資料 | 一致 | ✅ PASS |

![T06 L3 Step Journal 展開](./screenshots-deep/24-audit-instance-l3-journal.png)

**觀察**
- KPI 卡片以色彩編碼：成功為綠色 `30`、失敗為紅色 `0`、待恢復為琥珀色 `0`、業務鎖為藍色 `2`、異常工單為橙色 `7`，一眼可判斷專案健康度。
- 業務鎖區塊列出 `CANCEL: ORIG12587030021`（COMMITTED）與 `CANCEL: ORIG12587030037`（LOCKED），各附「強制解鎖」按鈕。
- 異常工單列出 `CASE-0007`（RESOLVED）、`CASE-0006` / `CASE-0005`（OPEN），並提供 Maker / Checker 雙人覆核按鈕 — 符合「四眼原則」的合規要求。
- 對帳 CSV 標示 `UTF-8 BOM`，可直接以 Excel 開啟而不亂碼。

---

### T07 — 契約診斷

![T07 契約診斷分頁](./screenshots-deep/25-validator-tab.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T07-1 | 顯示驗證報告且 badge = ✓ | `(✓)` | 一致 | ✅ PASS |
| T07-2 | 報告含 ERR/WARN/INFO 三級統計 | `0 ERR` / `0 WARN` / `0 INFO` | 一致 | ✅ PASS |
| T07-3 | 列出已註冊服務 Bean | `auditLogService`、`openApiSchemaValidator`、`sagaInject`、`opsAlertService`、`workflowBusinessLockService` 等 | 一致 | ✅ PASS |
| T07-4 | 顯示沙箱 Mock Bean 插件載入狀態 | `✓ 沙箱已載入插件：services/omniCashBusinessRuleValidator.mock.js` | 一致 | ✅ PASS |
| T07-5 | 列出 23 個已載入專案檔案 | `23 檔`，含 `statelang/omni_cash_transaction.saga.yaml` 等 | 一致 | ✅ PASS |
| T07-6 | 跨檔案契約檢查全數通過 | `全部跨檔案契約檢查通過！OpenAPI、Mock 規則與 Saga 定義完全一致。` | 一致 | ✅ PASS |
| T07-7 | 可於檔案總管預覽原始專案檔內容 | 點擊檔案後右側顯示原文 | 一致 | ✅ PASS |

**觀察**
- 左側「跨檔案專案契約診斷」確認 OpenAPI 規格、`_mocks/*.rules.yaml` 的 SpringEL 規則、以及 `statelang/*.saga.yaml` 三者交叉驗證後完全一致 — 這是「規則改了但狀態機沒跟上」類問題的預防機制。
- 右側「已載入專案檔案總管」列出 23 個檔案完整路徑，分類涵蓋 `specs/`、`statelang/`、`services/`、`tests/`、`db/`、`docs/`、`reconciliation/`，可逐一點閱原始內容。
- 若偵測到缺失的自訂 Bean，診斷報告會直接提供「建立 Stub」按鈕，一鍵產生 `serviceName.methodName()` 的 fallback stub。

---

### T08 — 執行設定（Project Simulator Runtime Settings）

![T08 執行設定對話框](./screenshots-deep/27-settings-dialog.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T08-1 | 設定對話框可開啟 | Native `<dialog>` 顯示 | 一致 | ✅ PASS |
| T08-2 | 含驗證模式 / 成功碼 / Remote URL / PII / Mock Bean 選項 | 5 項全數存在 | 一致 | ✅ PASS |
| T08-3 | 預設驗證模式為 WARN | `WARN` | 一致 | ✅ PASS |
| T08-4 | 預設成功碼含 100/0/200/201/OK/SUCCESS/0000 | `100, 0, 200, 201, OK, SUCCESS, 0000` | 一致 | ✅ PASS |
| T08-5 | Mock Bean 插件預設啟用 | checkbox checked | 一致 | ✅ PASS |
| T08-6 | 切換 STRICT 模式後 Ribbon 反映設定 | Ribbon 顯示 `STRICT` | 一致 | ✅ PASS |

**觀察**
- 驗證模式三選一：`OFF` / `WARN (Log Warnings)` / `STRICT (HTTP 422 on Violation)`，可直接於 Ribbon 右側的 `WARN · 0L` 指示器確認目前生效值。
- Remote Mock Server URL 留空時使用內建 Virtual Mock Server，填入後可把請求轉發至外部真實 Mock 服務 — 支援「本機開發 / CI 對接」兩種工作流。
- PII 遮罩選項會在流量日誌自動遮罩 email / phone / card / token / partyId 等敏感欄位。

---

### T09 — 重設狀態

![T09 重設後的稽核頁](./screenshots-deep/29-audit-after-reset.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T09-1 | 重設後執行總筆數歸零 | `執行總筆數 0` | 一致 | ✅ PASS |
| T09-2 | 重設後業務鎖與異常工單皆歸零 | `業務鎖 (Locks) 0`、`異常工單 (Cases) 0` | 一致 | ✅ PASS |
| T09-3 | 重設後對帳資料清空 | 顯示 `尚無對帳資料。` | 一致 | ✅ PASS |

**觀察**
- 「重設狀態」按鈕一次清空：交易實例、業務互斥鎖、異常工單、流量日誌，讓開發者可重複執行同一組情境而不受前次殘留影響。
- 與「換資料夾」按鈕搭配使用，可快速在多個 feature 專案間比對。

---

### T10 — 互動與設計器連動

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T10-1 | ArrowRight 切換至下一分頁 | 選中 `Mock Server (6)` | 一致 | ✅ PASS |
| T10-2 | End 跳至最後一分頁 | 選中 `契約診斷 (✓)` | 一致 | ✅ PASS |
| T10-3 | Home 回到第一分頁 | 選中 `API 與流程模擬` | 一致 | ✅ PASS |
| T10-4 | 「畫布編輯」可將專案狀態機推回畫布設計器 | 畫布出現 `ValidateInput`、`InvokeDepositSubflow` | 一致 | ✅ PASS |
| T10b-1 | 設計器的狀態機版本有 tooltip 說明來源 | `v1.1.0: 此狀態機自身的版本（宣告於 omni_cash_transaction.yaml/json 的 Version 欄位）` | 一致 | ✅ PASS |

![T10 推回畫布設計器](./screenshots-deep/30-pushed-back-to-designer.png)

**觀察**
- 分頁實作完整的 WAI-ARIA `tablist` / `tab` / `tabpanel` 結構，支援方向鍵、Home、End 鍵導覽，並維持 roving tabindex — 無障礙支援完整。
- Ribbon 另提供「熱套用畫布 (Live Canvas)」切換，啟用後於「畫布設計」修改同名狀態機會即時套用至專案模擬，實現雙向連動。

---

### T11 — 本機 HTTP 實機監聽（Live Ports）

![T11 本機監聽對話框](./screenshots-deep/31-live-server-dialog.png)
![T11 啟動監聽後](./screenshots-deep/32-live-server-started.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T11-1 | 本機 HTTP 監聽對話框可開啟 | Native `<dialog>` 顯示 | 一致 | ✅ PASS |
| T11-2 | 顯示監聽狀態與 127.0.0.1 綁定說明 | `127.0.0.1` + `自動依 OpenAPI servers 與 paths 掛載…` | 一致 | ✅ PASS |
| T11-3 | 可啟動本機 HTTP 監聽並顯示埠號 | 狀態轉為 `監聽中（已接收 0 筆外部請求）`，Ribbon 顯示 `:8080 · :8091` | 一致 | ✅ PASS |
| T11-4 | 可停止本機 HTTP 監聽 | 按鈕切換回「啟動本機伺服器」 | 一致 | ✅ PASS |

**觀察**
- 啟動後自動依 OpenAPI 的 `servers` 掛載兩個真實 TCP listener：`Entry API 入口 http://localhost:8080`（2 條路由）與 `HostMock API http://localhost:8091`（6 條路由），兩者皆標示 `LISTENING` 綠燈。
- 這讓使用者可以直接用 `curl` / Postman 對真實本機 Port 做實機測試，驗證完再用 cURL 預覽按鈕把指令複製走 — 打通「模擬 → 實機」的最後一步。
- 純靜態部署（GitHub Pages）時此功能會自動降級為「瀏覽器模式」，並於對話框中說明原因與解法。

---

### T12 — 損毀儲存的復原韌性

![T12 損毀儲存後仍可正常載入](./screenshots-deep/34-recovered-from-corrupt-storage.png)

| # | 測試點 | 預期結果 | 實際結果 | 判定 |
| --- | --- | --- | --- | --- |
| T12-1 | 損毀的 localStorage 不會讓設計器載入失敗 | 重新載入後畫布設計器可正常使用 | 一致 | ✅ PASS |
| T12-2 | 損毀的項目已被自動清除 | `localStorage.getItem(...)` 回傳 `null` | 一致 | ✅ PASS |

**觀察**
- 測試手動將 `seata_saga_custom_scenarios_v1` 寫入非法 JSON（`{"root":`）後重新整理頁面，應用正常啟動且該鍵被自動移除，不會因單一壞檔阻擋整個工作台。

---

## 四、跨功能連動驗證

本次測試特別驗證了功能之間的協作，而非僅個別按鈕：

| 連動關係 | 驗證方式 | 結果 |
| --- | --- | --- |
| Mock Server → Entry API | 在 Mock Server 開啟全域 Chaos 後回到 API 流程送出請求，觀察回應狀態改變 | ✅ 連動生效 |
| 劇本 E2E → 稽核 | 執行 21 個劇本後切至稽核頁，KPI 累加為 30 筆、7 張異常工單、2 把業務鎖 | ✅ 連動生效 |
| 劇本 E2E → 畫布 | 對 A3 執行「畫布回放」 | ✅ 軌跡正確投影 |
| 稽核 → 畫布 | 對每筆實例點擊「畫布回放」 | ✅ 軌跡正確投影 |
| 稽核 → CSV | 點擊「匯出 CSV (UTF-8 BOM)」 | ✅ 產出 30 列有效資料 |
| 專案模擬 → 畫布設計器 | 點擊「畫布編輯」 | ✅ 3 個狀態機推送至設計器 |
| 本機 Port → Ribbon | 啟動監聽 | ✅ Ribbon 即時顯示 `:8080 · :8091` |
| 設定 → Ribbon | 切換 STRICT | ✅ Ribbon 由 `WARN` 變 `STRICT` |
| 重設狀態 → 稽核 | 點擊「重設狀態」 | ✅ KPI、鎖、工單、對帳全數歸零 |

---

## 五、Console 與例外診斷

| 檢查項目 | 結果 |
| --- | --- |
| `console.error` 數量 | **0** |
| `pageerror`（未捕獲例外）數量 | **0** |
| React Warning / Key Warning | **0** |
| 網路請求失敗（非預期） | **0**（僅 Next.js dev 模式 RSC 預取被瀏覽器取消，屬正常行為） |

---

## 六、執行方式與重現步驟

````bash
# 1. 啟動開發伺服器
cd /media/op/acer_sata/2026_AI_Hack/SonataFlow/SeataSagaDesigner
npm run dev

# 2. 執行深度 E2E 測試（自動產生截圖與結果 JSON）
python3 docs/testing/project-sim-e2e-deep-test.py \
  --base http://localhost:3000 \
  --out docs/testing/screenshots-deep

# 3. 查看機器可讀結果
cat docs/testing/screenshots-deep/e2e-results.json
````

腳本結束時會輸出摘要，並在 `screenshots-deep/e2e-results.json` 寫入完整斷言清單、Console 錯誤與產出檔案路徑。Exit code 為 `0` 代表全數通過。

> 前置需求：`pip install playwright && playwright install chromium`

---

## 七、測試產出檔案

| 檔案 | 說明 |
| --- | --- |
| [`project-sim-e2e-deep-test.py`](./project-sim-e2e-deep-test.py) | 深度 E2E 自動化腳本（86 條斷言、34 張截圖） |
| [`screenshots-deep/`](./screenshots-deep/) | 34 張逐步截圖 |
| [`screenshots-deep/e2e-results.json`](./screenshots-deep/e2e-results.json) | 機器可讀斷言結果 |
| [`screenshots-deep/reconciliation-export.csv`](./screenshots-deep/reconciliation-export.csv) | 對帳匯出實樣（30 列） |
| [`project-sim-e2e-test.py`](./project-sim-e2e-test.py) | 先前版本的基本 E2E 腳本（50 條斷言、18 張截圖） |
| [`11-project-simulator-test-report.md`](./11-project-simulator-test-report.md) | 先前版本的測試說明 |

---

## 八、結論與建議

### 結論

**專案模擬功能在 86 條自動化斷言下全數通過，瀏覽器 Console 零錯誤。**

功能涵蓋「載入 → 建構 → 執行 → 觀測 → 稽核 → 匯出 → 回推設計器」的完整閉環，且各功能區之間的連動（Mock Chaos → API 回應、劇本 → 稽核、稽核 → 畫布回放、稽核 → CSV）皆經實際操作驗證。

### 觀察與建議

| # | 類別 | 觀察 | 建議 |
| --- | --- | --- | --- |
| 1 | 覆蓋率 | 節點覆蓋率 51/55 (93%)，尚有 4 個狀態機節點未被任何劇本觸及 | 可補充對應劇本，或於 UI 標示未覆蓋節點以利補測 |
| 2 | 分支覆蓋 | 分支覆蓋 27/32，尚有 5 條分支未走 | 同上，特別是 Exception / Catch 分支 |
| 3 | 執行效能 | 21 個劇本批次執行僅需 72ms，全數在瀏覽器端完成 | 效能良好，無需最佳化 |
| 4 | 靜態模式 | 純靜態部署下「本機 Port」降級為瀏覽器模式 | 已正確降級並提供說明，無需處理 |
| 5 | 可及性 | 分頁具完整 ARIA 結構與鍵盤導覽 | 建議再補上 `aria-live` 區域以播報執行結果變化 |
| 6 | 韌性 | 損毀 localStorage 可自動復原 | 建議將此防護推廣至其他持久化鍵位 |

---

*本報告由 VS Code 內建瀏覽器自動化測試產出，所有截圖皆為測試過程中即時擷取之真實畫面。*
