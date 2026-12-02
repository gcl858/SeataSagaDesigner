# 03. 雙欄雙向同步、拆分座標檔與程式碼游標連動

> 同時操作視覺畫布與 JSON／YAML 程式碼編輯器，掌握預設「拆分雙檔（*.layout.*）」架構、點選畫布即時行號閃爍定位，以及移動程式碼游標反向聯動畫布焦點的完整雙向閉環。

**分類**：雙欄同步 · **閱讀時間**：5 分鐘閱讀

## 點選畫布即時定位與區塊閃爍特效

切換至頂部導覽列的「雙欄同步」後，右側面板會展開具備同步行號列（Line Gutter）的程式碼編輯器，支援在 JSON 與 YAML 格式間隨時切換，並可拖曳中央分隔線自由調整右側編輯區寬度（340px–780px，自動記憶偏好）。

當您在左側畫布點擊任何狀態節點（例如 ReduceBalance）或任一條轉移／補償／例外連線時，底層 Source Locator 會精確計算該元素在原始碼中的起訖行號，在 240 毫秒內平滑捲動至視窗中央並以藍色光暈區塊閃爍提示，頂部列同步顯示精確範圍標籤（例如 ReduceBalance · L59-88）。

![雙欄同步模式點擊 ReduceBalance 節點並自動捲動至 YAML L59-88 行閃爍高亮截圖](../public/docs/images/03-split-view-flash.png)

*圖 3-1：雙欄同步模式下點擊畫布中的 ReduceBalance 節點，右側 YAML 面板自動跳轉至 L59-88 行並觸發藍色區塊閃爍高亮。*

## 拆分雙檔架構（*.layout.*）與全螢幕雙窗並排

為避免畫布座標（style.bounds）與手動 Catch 錨點（style.sourceAnchor）污染正式環境的 Apache Seata STATE_LANG 定義檔，設計器預設採用「拆分雙檔（Split Files）」架構，自動分離純業務邏輯檔（如 reduceInventoryAndBalance.yaml / .json）與視覺座標側車檔（reduceInventoryAndBalance.layout.yaml / .layout.json）。

在「雙欄同步」檢視下可透過「狀態機定義」與「畫布座標」分頁即時切換，且點選畫布節點或 Catch 連線時兩支檔案皆同步高亮對應區段；切換至「JSON / YAML」檢視時則左右並排同時呈現兩支檔案，並提供一鍵「打包雙檔 (.zip)」。若團隊仍維護舊版單檔，亦可隨時於工具列切換回「相容單檔」模式。

![雙欄同步模式在拆分雙檔下切換至畫布座標分頁並同步高亮 ReduceBalance 座標區塊的截圖](../public/docs/images/03-split-layout-sidecar-flash.png)

*圖 3-2：拆分雙檔模式於「畫布座標」分頁中即時顯示 .layout.json / .layout.yaml 側車檔，點擊畫布上的 ReduceBalance 同步定位並高亮 L22–29 座標區段。*

![JSON / YAML 全螢幕檢視左右並排顯示純狀態機定義與 .layout.yaml 畫布座標側車檔的截圖](../public/docs/images/03-split-side-by-side.png)

*圖 3-3：於「JSON / YAML」檢視中，系統以雙窗並排呈現純淨的 Seata 狀態機定義檔（左）與獨立畫布座標側車檔（右），修改後可立即套用至畫布。*

> **細粒度連線與側車錨點定位**
> 點擊 Choice 條件標籤、CompensateState 紫色虛線或 Catch 橘色例外線時，「狀態機定義」分頁會精確跳轉至 Choices、CompensateState 或 Catch 行號，「畫布座標」分頁則同步定位至對應節點座標或 edges.<Target>.sourceAnchor 區段。

## 程式碼游標反向聯動畫布（零回饋迴圈設計）

在「雙欄同步」檢視中，當您直接於右側 JSON／YAML 編輯器點擊文字、以方向鍵瀏覽（內建 120ms 防抖動），或在「畫布座標」分頁檢視 .layout.* 時，反向解析器會即時判讀游標所處的語意區段，並自動選取左側畫布的對應節點或細粒度連線（Next、CompensateState、Default、Choices、Catch 與側車 edges 錨點），同時疊加單次柔和藍色脈衝光環提示。

畫布鏡頭採用智慧可視區策略：僅在目標落於可視範圍外時以 280ms 平滑平移帶入畫面，已在畫面中則保持鏡頭穩定不晃動；點擊編輯器左側行號列或麵包屑列準星按鈕則可隨時強制置中。由程式碼觸發同步時，編輯器只加上柔和常駐底色而不搶奪捲動位置，徹底消除雙向回饋迴圈。

編輯器頂部麵包屑列亦會即時顯示當前焦點型別或可點擊跳轉的連線起訖節點；若游標停留在草稿中新撰寫、尚未套用的狀態區塊，系統會顯示琥珀色提示並提供「立即套用」按鈕，旁邊並備有「游標同步」鎖定開關供專心大量打字時暫時關閉。
