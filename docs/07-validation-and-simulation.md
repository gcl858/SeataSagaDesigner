# 07. 即時拓樸驗證與 LIFO 分散式補償模擬

> 運用即時 Seata STATE_LANG 診斷抽屜與互動式執行模擬器，在部署至微服務叢集前完整演練正向提交、異常捕獲（Catch）、LIFO 反向補償與巢狀子流程遞迴模擬。

**分類**：驗證與模擬 · **閱讀時間**：5 分鐘閱讀

## 互動式執行模擬、錯誤注入與 LIFO 回滾演練

切換至頂部「執行模擬」檢視後，可自由編輯初始 JSON 上下文（例如 businessKey、count、amount），並為每個 ServiceTask、ScriptTask 與 SubStateMachine 指定模擬結果：SU（成功）、FA（業務失敗）或 Throw Exception（拋出例外）。

以官方範例為例：將 ReduceBalance 設為 Throw Exception 並點擊「執行完整模擬」，模擬器會完整走訪 Start → ReduceInventory（註冊補償）→ ChoiceState → ReduceBalance（拋出例外）→ Catch → CompensationTrigger → CompensateReduceInventory（LIFO 反向補償）→ Fail，並以綠、琥珀、紫、紅高亮即時標示畫布節點與連線。執行模擬期間，畫布關聯聚焦會自動禮讓模擬軌跡著色，確保回滾路徑一目了然。

![Saga 執行模擬器模擬 ReduceBalance 拋出例外並觸發補償軌跡的截圖](../public/docs/images/06-simulation-compensation.png)

*圖 7-1：將 ReduceBalance 設為 Throw Exception 執行完整模擬後，畫布即時著色顯示執行與捕獲路徑，右側完整列出逐步執行與補償軌跡（COMPENSATED）。*

## Seata Saga 正向執行與 LIFO 反向補償生命週期

模擬器同時支援「單步前進」逐一檢視每個狀態執行前後的 Context 變數變化，並對多層 SubStateMachine 提供遞迴子流程模擬，於執行軌跡清單中完整保留跨層級呼叫與回滾步驟。

### Seata Saga 正向推進與 LIFO 補償執行流程

*架構圖 7-1：正向任務每成功一步即推入補償堆疊；後續任務拋出例外經 Catch 導向 CompensationTrigger 時，引擎依後進先出順序依序執行已註冊的補償任務。*

## 即時語法與結構診斷抽屜

點擊工作列上的「驗證 (錯誤數/警告數)」按鈕即可在畫布底部展開診斷清單。點擊任一錯誤或警告項目，系統會自動選取並聚焦於問題節點或連線，協助部署前徹底排除拓樸隱患。

![畫布底部展開狀態機語法與結構驗證抽屜顯示零錯誤通過狀態的截圖](../public/docs/images/06-validation-drawer.png)

*圖 7-2：驗證抽屜即時檢核狀態機拓樸完整性，零錯誤與警告時顯示綠色通過提示。*

| 診斷代碼 | 嚴重程度 | 檢核條件說明 |
| --- | --- | --- |
| NO_START_STATE | Error | 狀態機缺少 StartState 起始節點，或 StartState 尚未連接至第一個任務。 |
| MISSING_SERVICE_META | Error | ServiceTask 缺少必填的 ServiceName 或 ServiceMethod 欄位。 |
| EMPTY_SCRIPT | Error | ScriptTask 缺少可執行的 ScriptContent 腳本內容。 |
| SUBMACHINE_SELF_CYCLE | Error | SubStateMachine 的 StateMachineName 指向目前狀態機本身形成無限遞迴。 |
| UNRESOLVED_SUBMACHINE | Warning | SubStateMachine 參考的目標子狀態機尚未在工作區建立定義檔。 |
| UNREACHABLE_STATE | Warning | 畫布上存在無法由 StartState 到達且非補償用途的孤立節點。 |
