# 11. 專案模擬工作台（Project Simulator）完整操作指南

> 從零載入完整 Feature 專案資料夾，掌握五大核心分頁（API 與流程模擬、Mock Server 與 Chaos 注入、21 組劇本 E2E 斷言矩陣、狀態稽核與四眼覆核、契約診斷與檔案血緣），以及本機 HTTP Port 實機監聽與視覺畫布雙向連動。

**分類**：專案模擬 · **閱讀時間**：10 分鐘閱讀

## Feature 專案自動載入與五大分頁整體架構

「專案模擬（Project Simulator）」將單一狀態機設計升級為「完整微服務 Feature 專案」的端對端驗證工作台。透過頂部導覽列切換至「專案模擬」後，您可以直接一鍵載入內建標竿專案 omni-cash-transaction（臨櫃信用卡現金繳款，含 1 支父狀態機、2 支子狀態機、2 支內部入口 API、6 支外部主機 API、6 份 Mock 規則、1 份業務規則驗證器與 21 組 E2E 劇本），亦可點選「選擇資料夾」或「匯入 .zip」載入任意自訂 Feature 專案。

載入器會自動探索專案內的 feature.yaml、specs/internal/*.yaml、specs/external/*.yaml、_mocks/*.rules.yaml、statelang/*.saga.yaml、services/*.java / *.mock.js、reconciliation/profiles/*.yaml、db/*.sql 與 tests/scenarios.yaml，並於瀏覽器內建構完整的 Entry API 閘道、Saga 執行器、外部主機 Mock Server 與 L1/L2/L3 狀態帳本，完全免外部資料庫或 Seata Server 即可執行全鏈路驗證。

### 專案模擬工作台五大分頁與內建執行引擎協作架構

*架構圖 11-1：Feature 專案資料夾經自動探索進入瀏覽器端 Entry Gateway 與 Saga 執行器，串聯 SpringEL Mock Server、L1/L2/L3 稽核帳本、選配本機 HTTP Port 監聽，並可直接銜接純 Java Spring Boot 匯出工作台。*

| 頂部工具列 / 分頁 | 核心用途 | 關鍵資料來源 |
| --- | --- | --- |
| API 與流程模擬 | 送出內部入口 API（表單／JSON）、Crash 故障注入、即時畫布高亮回放與底部除錯時間軸。 | specs/internal/*.yaml · statelang/*.saga.yaml |
| Mock Server | 檢視外部主機端點、SpringEL 規則編輯與 Dry-Run AST 求值樹、Chaos 故障注入與流量日誌。 | specs/external/*.yaml · _mocks/*.rules.yaml |
| 劇本 E2E | 一鍵批次驗證所有自動化測試劇本、檢視節點／分支覆蓋率，並支援單筆畫布回放與報告匯出。 | tests/scenarios.yaml |
| 狀態與稽核 | 檢視 L1 實例、L2 拒絕稽核、L3 Step Journal、業務鎖、告警、四眼覆核異常工單與對帳 CSV 匯出。 | 執行期狀態帳本 · reconciliation/profiles/*.yaml |
| 契約診斷 | 跨檔案檢查 OpenAPI、Mock、Saga 與 Bean 契約一致性、檢視檔案血緣與注入模擬 Bean Stub。 | 全部 23+ 專案檔案與靜態參照圖 |
| 本機 Port / 匯出專案 / 畫布編輯 | 啟停本機 :8080 / :8091 實機 HTTP 監聽、開啟純 Java Spring Boot 匯出工作台、將流程帶回設計器即時修改。 | 即時執行期工作階段（ProjectSession） |

## 分頁 1：API 與流程模擬（Entry API、故障注入與除錯時間軸）

在「API 與流程模擬」分頁中，左側為依據 specs/internal/*.yaml 自動產生的 Entry API 入口請求工作台：可切換不同入口端點（例如 POST /Omni/{creditcardid}/Repayment/Execute 或 GET 查詢端點）、使用上方「快速帶入情境載荷（A1–B2）」按鈕秒填測試資料、點選「換新業務鍵」自動遞增 sequenceNumber 避免冪等衝突，或於「表單／JSON」模式間自由切換並直接複製等效 cURL 指令。

展開底部的「進階標頭與 Crash 故障注入」後，可對專案中任一子狀態機內的 ServiceTask / ScriptTask / SubStateMachine 注入崩潰或例外故障，模擬交易中段斷線。點擊「送出 Entry API 請求」後，右側畫布會即刻高亮所有經過的節點與連線（含跨父子狀態機跳轉），上方提供播放速度（0.5x–2x）、單步前後與跟隨／降噪控制，底部「除錯時間軸與診斷」則同步列出每一步的 Context 差異、SpEL 決策與求值明細、LIFO 補償堆疊以及所有對外 HTTP 呼叫紀錄。

![專案模擬 API 與流程模擬分頁執行 A1 正向繳款後的畫布高亮與除錯時間軸截圖](../public/docs/images/11-project-sim-entry-flow.png)

*圖 11-1：送出 Entry API 請求後，右側畫布即時以翠綠路徑標示執行順序（#1–#17）與終態 SU，底部除錯時間軸可逐格檢視 Context 差異、決策求值、補償堆疊與外部 HTTP 往返。*

- **Entry API 表單與快速載荷**：依據 OpenAPI Schema 自動標示必填欄位、正則約束（Pattern）與列舉下拉，支援一鍵帶入 scenarios.yaml 測試載荷並自動更新業務鍵。
- **父子流程切換與即時回放列**：上方可直接切換 omni_cash_transaction 與各子狀態機，支援全路徑回放、單步檢視、鏡頭跟隨與降噪聚焦。
- **底部四頁除錯時間軸**：以步驟編號色塊呈現完整執行軌跡，並提供 Context 差異、決策與求值、補償與堆疊及外部 HTTP 四種檢視維度，點擊「定位原始碼」可直跳 YAML 對應行號。
- **頂部快速操作列**：同列整合「本機 Port」、「匯出專案（純 Java Spring Boot）」、「畫布編輯（雙向同步修改）」與「重設狀態 / 驗證模式設定」。

## 分頁 2：外部主機 Mock Server、SpringEL 規則與 Chaos 注入

「Mock Server」分頁完整虛擬化專案 specs/external/*.yaml 所宣告的所有下游主機端點（例如核心主機入帳／沖銷、信用卡主機繳款／取消／查詢），並自動載入對應的 _mocks/*.rules.yaml 條件回應規則。

點選任一外部端點後，您可即時檢視或編修各條規則的 SpringEL 條件（when）、HTTP 狀態碼與回傳 JSON 樣板，點擊「Dry-Run」即可看到完整的 SpringEL AST 求值樹與命中規則理由；亦可針對單一端點開啟 Chaos 故障注入（固定延遲毫秒、強制回傳 HTTP 500、模擬連線逾時 Timeout），立即測試主流程的 Retry 重試、逾時反查與 LIFO 補償是否如期運作。切換至「流量日誌」分頁則可逐筆檢視每次外部 API 請求與回應的完整標頭與 Body。

![專案模擬 Mock Server 分頁顯示 6 個外部主機端點、SpringEL 規則清單與 Dry-Run 測試面板截圖](../public/docs/images/11-project-sim-mock-server.png)

*圖 11-2：外部主機 Mock Server 分頁，左側列出全部 OpenAPI 外部端點與 Chaos 狀態，右側支援 SpringEL 規則檢視、Dry-Run AST 求值測試與即時流量檢查。*

## 分頁 3：劇本 E2E 自動化斷言矩陣與覆蓋率分析

「劇本 E2E」分頁自動讀取專案的 tests/scenarios.yaml（以 omni-cash-transaction 為例共 21 組完整業務情境，涵蓋 A1–A5 繳款主路徑與補償、U1–U3 逾時反查與待查證、B1–B6 取消檢核與鎖控制、C/D/E 驗證拒絕、冪等重放與四眼覆核）。

點擊右上角「全部執行 (21)」即可於數百毫秒內完成全劇本迴歸驗證（支援自動執行前置 setup 步驟），畫面上方即時統計通過／失敗總數、狀態節點覆蓋率（如 51/55 · 93%）與分支覆蓋率；展開任一劇本可逐條核對 HTTP 狀態碼、回應欄位、L1/L2/L3 帳本與開案斷言，點擊「畫布回放」即可直接切回視覺化畫布重播該情境的完整軌跡，並可一鍵匯出 Markdown 或 JSON 測試報告。

![專案模擬劇本 E2E 分頁顯示 21 PASS / 0 FAIL 與 93% 節點覆蓋率的自動化斷言矩陣截圖](../public/docs/images/11-project-sim-scenarios-e2e.png)

*圖 11-3：21 組自動化 E2E 劇本全數通過（21 PASS / 0 FAIL，節點覆蓋率 93%），支援標籤篩選、單筆重跑、畫布回放與 Markdown / JSON 報告匯出。*

## 分頁 4：狀態與稽核帳本、四眼覆核異常工單與對帳 CSV

「狀態與稽核」分頁將交易執行後寫入的所有企業級帳本資料透明化呈現，包含：L1 流程實例清單（含 engineStatus、compensationStatus、correlationId 與耗時）、L2 前置檢核拒絕稽核紀錄、L3 每一步外部呼叫的 Step Journal、進行中業務鎖（Business Lock，例如取消鎖防重入）、維運告警（Ops Alert）與異常工單（Ops Case）。

當流程遭遇回沖失敗或逾時反查未果而自動開立異常工單時，您可直接在介面演練「四眼覆核（Maker-Checker）」流程——由經辦提交處置決議，系統會強制阻斷同一操作員自行核准，必須切換不同覆核員身分方可放行結案。切換至「對帳視圖」則可依據 reconciliation/profiles/*.yaml 比對核心主機與信用卡主機狀態，並一鍵下載標準對帳 CSV 報表。

![專案模擬狀態與稽核分頁顯示 L1 實例帳本、L2 拒絕稽核、L3 Step Journal 與異常工單管理截圖](../public/docs/images/11-project-sim-audit.png)

*圖 11-4：執行劇本後的狀態與稽核帳本總覽，集中檢視所有交易實例、拒絕紀錄、業務鎖、維運告警、四眼覆核異常工單與對帳匯出。*

## 分頁 5：契約診斷、檔案血緣追蹤與本機 HTTP 實機監聽

「契約診斷」分頁會對整個 Feature 專案進行跨檔案靜態與動態一致性檢查（OpenAPI OperationId 對應、Mock 規則覆蓋、Saga 參考的 ServiceBean 是否已註冊、子狀態機是否完整存在），並提供「雙欄整合 / 全寬檔案與來源 / 資料來源總覽矩陣」三種視圖，精準盤點專案 23 支檔案哪些已於執行期啟用、哪些僅作靜態分析或為輔助檔案。

針對僅有介面定義、尚未撰寫 .mock.js 的自訂 Service Bean，您可在診斷面板直接撰寫 JSON Stub 回傳值立即參與模擬。點擊工具列「本機 Port」則可在 Node.js 伺服器模式中開啟真實本機 HTTP 監聽（預設 Entry Gateway `:8080` 與 External Mock Server `:8091`），讓外部 Postman、curl 或整合測試腳本直接打進瀏覽器同源的專案模擬引擎；點擊「畫布編輯」則可將任一狀態機送回主設計器修改並即時回寫模擬器，無須重新匯入資料夾。

![專案模擬契約診斷分頁顯示 0 ERR 0 WARN、已註冊 Bean、檔案樹使用狀態與原始檔預覽截圖](../public/docs/images/11-project-sim-diagnostics.png)

*圖 11-5：跨檔案契約診斷確認 0 ERR / 0 WARN / 0 INFO，右側可檢視每一支專案檔案的用途血緣與原始內容，並提供「匯出 Spring Boot」快捷入口。*

> **嚴格模式（Strict）與寬鬆模式（Lenient）設定**
> 點擊工作列最右側齒輪圖示可切換 OpenAPI Schema 驗證模式（Strict 嚴格阻擋不合規欄位；Lenient 僅記錄警告便於探索測試），並可隨時點擊「重設狀態」清空 L1/L2/L3 帳本與業務鎖重新演練。
