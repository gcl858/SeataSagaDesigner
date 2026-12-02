# 04. YAML 註解無損保留、批次匯入與高解析圖表匯出

> 深入了解雙檔 YAML v2 AST 註解保留技術、多檔／.zip 自動配對匯入，以及專為架構文件與簡報打造的高解析度 SVG、PNG 2x/3x 與剪貼簿一鍵圖表匯出工作流。

**分類**：工程化匯入匯出 · **閱讀時間**：6 分鐘閱讀

## YAML # 註解無損保留機制

實務微服務團隊常在 Seata Saga YAML 中撰寫業務規則理由、風控閾值與維運聯絡人等 # 註解。傳統「解析成物件再重新序列化」會清空所有註解，導致視覺化工具難以融入 Git Code Review 流程。

本設計器採用基於 YAML v2 Document AST 的就地調和演算法：舉凡表頭註解、區塊前註解（commentBefore）、行尾註解（inline # comment）、陣列項目註解與檔尾註解，在畫布拖曳座標、調整 Catch 邊界錨點、修改屬性或重新命名節點後重新匯出 YAML 時，全數都會精準保留在原位。亦支援以 --- 分隔的多文件 YAML 批次匯入並各自保存註解範本。

![YAML 編輯器中完整保留表頭註解、行尾註解與節點區塊註解的截圖](../public/docs/images/04-yaml-comments-editor.png)

*圖 4-1：於 JSON/YAML 檢視中匯入含表頭註解、StartState 行尾註解與 ReduceInventory 區塊註解的 YAML，套用至畫布並編輯後所有 # 註解依然完整保留。*

## 雙檔 YAML AST 調和管線與自動配對匯入

每次匯入或套用 YAML 時，系統除建立視覺化圖形（SagaGraph）外，還會分別將純狀態機保存為 yamlTemplate、將座標側車保存為 layoutYamlTemplate。當節點更名或座標變動時，兩支 AST 範本皆會同步就地更新與鍵名遷移，確保極簡 Git Diff。

點擊工作列「匯入」或直接將檔案拖曳進視窗（單次最多 40 檔，支援 .yaml、.yml、.json 與 .zip 拆分包），匯入器會自動依據 StateMachineName 與檔名規則將主定義檔與 *.layout.* 側車檔配對組合（甚至支援 .yaml 搭配 .layout.json 跨格式組合）；亦支援單獨匯入一支 .layout.* 檔案，直接將其座標即時套用至目前開啟的畫布。

![工作列匯出下拉選單顯示自動拆分雙檔包、單檔匯出與圖表匯出選項的截圖](../public/docs/images/04-split-export-menu.png)

*圖 4-2：工作列統一「匯出 ▾」選單整合拆分雙檔包 (.zip)、分別下載雙檔、父子完整專案包、單檔與高解析架構圖匯出。*

### YAML v2 AST 雙檔註解無損調和管線

*架構圖 4-1：原始 YAML 同時驅動視覺圖形與 AST 註解範本，經畫布編輯與鍵名遷移後輸出無損註解的 .saga.yaml 與 .layout.yaml。*

## 簡報級架構圖匯出：SVG、PNG 2x / 3x 與剪貼簿一鍵複製

為滿足技術設計書（RFC）、Confluence Wiki、簡報投影片與即時通訊討論需求，工作列「匯出 ▾」選單底部內建「架構圖表匯出」專區，直接採用獨立高對比列印色盤與無遮擋通道繞道引擎產出清晰成品，不受目前網頁是否處於深色模式影響。

所有點陣 PNG 匯出皆於瀏覽器端以高畫質抗鋸齒光柵化並鋪設 100% 純白不透明背景，同時內建超大型流程圖安全防護機制：當畫布尺寸乘以縮放倍率超過 12,000px 單邊上限或 4,800 萬像素記憶體上限時，系統會自動計算最安全縮放倍率（effectiveScale）避免瀏覽器 Canvas 輸出空白圖。

| 匯出動作 | 輸出規格與技術細節 | 建議使用情境 |
| --- | --- | --- |
| 匯出 SVG 向量圖 | 含精準邊界裁切、高對比節點與繞道標籤的獨立 .svg 檔案。 | Git 文件庫、可無損縮放的網頁與架構系統書。 |
| PNG 2x / PNG 3x | 2 倍或 3 倍 Retina 超清點陣 .png（純白底色，內建 12,000px / 48MP 安全防呆降尺度）。 | 簡報投影片、印刷文件與高解析度評審截圖。 |
| 複製 SVG | 將完整 SVG 原始碼直接寫入系統剪貼簿（含受限 iframe 回退複製機制）。 | 快速貼入 Figma、Excalidraw 或 Markdown 原始碼。 |
| 複製 PNG | 透過 ClipboardItem 直接將 2x 高清 PNG 影像寫入剪貼簿（不支援環境自動提示）。 | 直接 Ctrl+V 貼入 Slack、Teams、Notion 或 Google Docs。 |
| 含標題與圖例開關 | 於選單底部的核取開關控制是否在圖表上下方附加狀態機名稱／版本／節點統計頁首與 4 種連線語意圖例（偏好自動記憶）。 | 正式文件建議開啟；嵌入簡報排版需要純圖形時可一鍵關閉。 |

## 支援註解保留的 Seata Saga YAML 範例

您可以直接複製以下含完整註解的 YAML 貼入「JSON / YAML」檢視，或另存為 .saga.yaml 拖入工作區測試：

**orderInventory.saga.yaml**

```yaml
# Apache Seata Saga 庫存與餘額扣減流程
# 團隊規範：所有正向 ServiceTask 均需綁定 CompensateState
Name: reduceInventoryAndBalance
Comment: Reduce inventory then reduce balance
StartState: ReduceInventory # 流程起始節點
Version: 1.0.0
Type: STATE_LANG
Persist: true
States:
  # 步驟 1：扣減商品庫存（失敗時由 CompensateReduceInventory 回補）
  ReduceInventory:
    Type: ServiceTask
    ServiceName: inventoryAction
    ServiceMethod: reduce
    ServiceType: SpringBean
    CompensateState: CompensateReduceInventory # 綁定補償節點
    Input:
      - $. [businessKey] # 訂單唯一業務鍵
      - $. [count]       # 購買數量
    Next: Succeed
```
