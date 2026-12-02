# 05. 多層 SubStateMachine 鑽取與專案父子協作

> 透過內建三層巢狀範例（訂單履約 → 支付結算 → 反詐欺驗證）與真實臨櫃現金專案範例，完整掌握雙擊鑽取、麵包屑返回、循環防護、獨立復原歷史與多檔父子專案匯入匯出。

**分類**：進階巢狀流程 · **閱讀時間**：6 分鐘閱讀

## 雙擊 SubStateMachine 節點直接進入子狀態機

大型分散式事務常需依領域邊界模組化拆分。切換範本至「訂單履約與子狀態機（多層範例）」後，您會在主流程 orderFulfillmentSaga 中看到天藍色雙層卡片樣式的 PaymentSubMachine（SubStateMachine）節點。

只需在畫布上「雙擊」PaymentSubMachine，或點選該節點後點擊右側屬性面板的「進入子狀態機」按鈕（亦可使用懸浮工具列頂端的資料夾圖示），畫布就會立即載入對應的 paymentSettlementSubSaga 子狀態機。

![orderFulfillmentSaga 父狀態機中選取 PaymentSubMachine 子狀態機節點的截圖](../public/docs/images/05-submachine-parent.png)

*圖 5-1：在頂層 orderFulfillmentSaga 選取 PaymentSubMachine 節點，右側面板即時顯示已連結工作區子狀態機（9 節點）與「進入子狀態機」入口。*

## 層級導覽麵包屑與零遺失返回父層

進入子狀態機後，工作列下方會自動顯示層級導覽列（Breadcrumb），標示完整呼叫路徑（orderFulfillmentSaga > paymentSettlementSubSaga (PaymentSubMachine)）與目前層級深度。

在層級 2 的 paymentSettlementSubSaga 中還包含第三層子狀態機節點 FraudSubCheck（指向 fraudVerificationSubSaga），可繼續雙擊深入至層級 3。隨時點擊「返回父狀態機」、點擊麵包屑任一父層，或按下快捷鍵 Alt + ←，都能瞬間返回父層並自動重新選取原進入節點。

![雙擊進入 paymentSettlementSubSaga 子狀態機後顯示返回父狀態機麵包屑與第三層 FraudSubCheck 的截圖](../public/docs/images/05-submachine-level2.png)

*圖 5-2：已進入層級 2 的 paymentSettlementSubSaga，頂部提供「返回父狀態機」按鈕與層級麵包屑，畫布內可繼續雙擊 FraudSubCheck 進入層級 3。*

## 三層狀態機呼叫堆疊與四大安全防護

工作區子狀態機引擎（subMachines）在任意巢狀深度下皆強制落實四項企業級安全保障：

1. 自動鷹架建立（Auto-Scaffolding）：雙擊指向新名稱的 SubStateMachine 時，系統自動建立含 Start、ServiceTask、補償任務與 Succeed 的標準子狀態機，無須手動從空白建檔。
2. 循環參考偵測與阻斷：無論是自我呼叫（A → A）或跨層環狀參考（A → B → A），皆會在鑽取與結構驗證階段即時阻斷並報錯。
3. 每層獨立 Undo / Redo 歷史：在子狀態機按 Ctrl+Z 只復原該子狀態機本身的變更，絕不誤刪父狀態機節點。
4. 子狀態機更名與父子專案包聯動：修改子狀態機全域 Name 會自動同步父節點的 StateMachineName；且當工作區包含可達子狀態機時，「匯出 ▾」選單會自動出現「匯出完整父子專案包 (.zip)」，一次將所有父子狀態機拆分為成對定義檔與座標側車檔打包輸出。

### 三層 SubStateMachine 呼叫堆疊與防護機制

*架構圖 5-1：orderFulfillmentSaga → paymentSettlementSubSaga → fraudVerificationSubSaga 三層呼叫鏈、獨立復原歷史與循環參考防護。*

## 多檔父子批次匯入與實務臨櫃現金專案範例

透過工作列「匯入」或拖放檔案，可一次選取多達 40 支檔案（含 .yaml/.yml/.json、多文件 YAML ---、JSON 陣列與 .zip）。系統會自動分析 SubStateMachine 的 StateMachineName 依賴圖，忽略選檔順序自動推斷頂層父流程、連結所有子流程並顯示天藍色快速切換列（標示「父」、「子」、「獨立」），同時回報遺失參照、重複命名或部分語法錯誤。

專案內建 examples/omni-cash-transaction/ 真實實務範例組（主流程 omni_cash_transaction.saga.yaml 與兩個子流程 repayment_cash_deposit.saga.yaml、repayment_cash_cancellation.saga.yaml），一次全選匯入即可實際體驗自動父子串聯與 27 節點大型圖語意排版。

![一次匯入三支 omni-cash-transaction 父子 YAML 檔案後顯示多檔父子切換列與自動排版模式選單的截圖](../public/docs/images/09-auto-layout-omni-menu.png)

*圖 5-3：一次匯入三支臨櫃現金繳款 YAML 檔案後，頂部自動建立「父 omni_cash_transaction」與兩個子狀態機快速切換按鈕，無須額外設定即可雙擊鑽取。*
