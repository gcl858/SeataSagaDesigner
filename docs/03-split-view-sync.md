# 03. 雙欄同步與行號閃爍定位

> 同時開啟視覺化畫布與 JSON/YAML 程式碼面板，體驗點選節點或連線時自動捲動至精確行號並以特效閃爍標示區塊的流暢工作流。

**分類**：雙欄同步 · **閱讀時間**：4 分鐘閱讀

## 點選畫布即時定位與區塊閃爍特效

切換至頂部導覽列的「雙欄同步」後，右側面板會展開具備同步行號列（Line Gutter）的程式碼編輯器，支援在 JSON 與 YAML 之間隨時切換。

當您在左側畫布點擊任何狀態節點（例如 ReduceBalance）或任一條轉移／補償／例外連線時，底層的 Source Locator 會精確計算該元素在目前原始碼中的起始與結束行號，在 240 毫秒內平滑捲動至視窗中央，並以藍色光暈區塊閃爍提示，同時於頂部列顯示精確範圍標籤（例如 ReduceBalance · L59-88）。

![雙欄同步模式點擊 ReduceBalance 節點並自動捲動至 YAML L59-88 行閃爍高亮截圖](../public/docs/images/03-split-view-flash.png)

*圖 3-1：雙欄同步模式下點擊畫布中的 ReduceBalance 節點，右側 YAML 面板自動跳轉至 L59-88 行並觸發藍色區塊閃爍高亮。*

## 雙向同步、拆分雙檔（*.layout.*）與雙窗並排編輯

在畫布上拖曳節點、修改屬性或連線時，右側原始碼會即時反映最新結構；反之，當您直接在編輯器修改原始碼時，「套用變更至畫布」按鈕會亮起，點擊後即可即時解析並重繪畫布。

為避免畫布座標（style.bounds 與 style.sourceAnchor）污染正式環境的 Apache Seata STATE_LANG 定義檔，編輯器預設採用「拆分雙檔」架構，將純業務邏輯（如 reduceInventoryAndBalance.yaml / .json）與視覺座標側車檔（reduceInventoryAndBalance.layout.yaml / .layout.json）自動分離：在「雙欄同步」檢視下可透過「狀態機定義」與「畫布座標」分頁即時檢視，且點擊畫布節點或 Catch 連線時兩支檔案都會同步捲動並高亮對應區塊；切換至「JSON / YAML」檢視時則並排同時顯示左右兩支檔案。若專案仍使用舊版內嵌格式，亦可一鍵切換為「相容單檔」模式。

![雙欄同步模式在拆分雙檔下切換至畫布座標分頁並同步高亮 ReduceBalance 座標區塊的截圖](../public/docs/images/03-split-layout-sidecar-flash.png)

*圖 3-2：拆分雙檔模式於「畫布座標」分頁中即時顯示 .layout.json / .layout.yaml 側車檔，點擊畫布上的 ReduceBalance 同步定位並高亮 L22–29 座標區段。*

![JSON / YAML 全螢幕檢視左右並排顯示純狀態機定義與 .layout.yaml 畫布座標側車檔的截圖](../public/docs/images/03-split-side-by-side.png)

*圖 3-3：於「JSON / YAML」檢視中，系統自動以雙窗並排呈現純淨的 Seata 狀態機定義檔（左）與獨立畫布座標側車檔（右），並提供一鍵「打包雙檔 (.zip)」。*

> **支援點選連線定位特定欄位與側車檔錨點**
> 不僅是節點，點擊畫布上的 Choice 條件標籤、Compensate 紫色虛線或 Throwable 橘色例外線時，狀態機定義分頁會跳轉至 Choices、CompensateState 或 Catch 行號，畫布座標分頁則同步定位至對應的節點座標或手動釘選之 edges.<Target>.sourceAnchor 區段。

## 程式碼游標即時連動畫布（雙向同步）

在「雙欄同步」檢視中，當您直接於右側 JSON 或 YAML 編輯器點擊文字、使用方向鍵瀏覽（內建 120ms 防抖動），或在「畫布座標」分頁檢視 .layout.json／.layout.yaml 時，反向解析器會即時識別游標所在的語意區塊並同步選取左側畫布的對應節點或細粒度連線（Next、CompensateState、Default、Choices、Catch 與側車檔 edges 錨點），同時疊加單次柔和藍色脈衝光環提示。

畫布視角採用智慧可視區判斷：目標位於可視範圍外時才會以 280ms 緩動平移將其帶入中央，已在畫面內時則保持視角穩定不跳動；若想主動置中，點擊編輯器左側行號列（Line Gutter）或頂部麵包屑列的準星按鈕即可隨時強制置中。

由程式碼觸發同步時，編輯器改以柔和常駐底色標示目前區段且不搶奪捲動位置，徹底避免回饋迴圈；頂部麵包屑列會顯示節點類型或可點擊跳轉的連線起訖節點（草稿中尚未套用的新狀態也會以琥珀色提示並提供「立即套用」按鈕），工具列並提供「游標同步」鎖定開關與可拖曳調整寬度的雙欄分隔線。
