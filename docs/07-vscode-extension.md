# 07. VS Code 擴充套件編譯（.vsix）與整合

> 一鍵直接編譯標準 OPC 規範的 `.vsix` 安裝包，免本機 Node.js / `vsce` 編譯環境，立即安裝至 VS Code 並享受雙向游標同步、側車座標檔與即時驗證。

**分類**：IDE 擴充整合 · **閱讀時間**：4 分鐘閱讀

## 一鍵編譯並下載 `.vsix` 安裝檔

點擊工作列右側的「VS Code 擴充」按鈕，即可開啟 `.vsix` 編譯視窗。系統會自動帶入目前應用程式的 Designer 網址（`seataSaga.designerUrl`）與預設格式，並可依需求於「進階編譯設定」調整套件版本號、Publisher ID 與預設功能開關。

點擊 **「編譯並下載 .vsix」** 後，瀏覽器會在數毫秒內直接封裝符合 VS Code OPC 規範的 `seata-saga-designer-<version>.vsix`（內含 `[Content_Types].xml`、`extension.vsixmanifest`、`extension/package.json`、`extension/dist/extension.js`、JSON Schema、程式碼片段、授權與擴充圖示）。

**兩種快速安裝方式**

1. **圖形介面安裝（免指令）**：於 VS Code 開啟擴充功能側邊欄（`Ctrl+Shift+X`）→ 點右上角 `⋯` → 選擇 **「從 VSIX 安裝...」** 並挑選下載的 `.vsix` 檔（或直接拖曳 `.vsix` 至擴充功能面板）。
2. **終端機一行安裝**：

```bash
code --install-extension seata-saga-designer-1.0.0.vsix
```

## 內建 IDE 整合能力

- **Custom Editor 與並排雙向游標同步**：開啟 `*.saga.yaml` / `*.saga.json` / `*.statemachine.*` 自動以視覺畫布呈現；與 VS Code 文字編輯器並排時，點擊畫布節點會捲動並閃爍對應程式碼行號，移動程式碼游標（支援主檔與 `.layout.*` 側車檔）亦會自動聚焦畫布節點。
- **側車座標檔自動監聽（Split Layout Sidecar）**：將畫布座標與 Catch 錨點獨立寫入同目錄 `*.layout.yaml` / `*.layout.json`，並透過 `FileSystemWatcher` 偵測外部變更（例如 `git checkout`）即時重載。
- **CodeLens、狀態列、JSON Schema 與 Snippets**：在純文字模式下提供頂部 CodeLens 快捷開啟、狀態列按鈕、Seata Saga JSON Schema 自動補全與常用 YAML/JSON 狀態節點片段。
- **Problems 面板即時驗證**：將拓樸驗證錯誤與警告同步至 VS Code「問題（Problems）」面板並標示行號波浪底線。

## VS Code 設定項目 (`settings.json`)

| VS Code 設定項 | 預設值 | 功能說明 |
| --- | --- | --- |
| `seataSaga.designerUrl` | 當前應用程式網址 | 指定 Webview 載入的 Seata Saga Designer 網址（僅接受 `https://` 或 `http://localhost`）。 |
| `seataSaga.defaultFormat` | `yaml` | 建立新狀態機或自動建立子狀態機檔案時的預設格式（`yaml` 或 `json`）。 |
| `seataSaga.syncDiagnostics` | `true` | 是否將即時拓樸驗證錯誤與警告同步顯示至 VS Code「問題（Problems）」面板。 |
| `seataSaga.autoScanSubMachines` | `true` | 是否自動掃描工作區內的 `*.saga.*` 與對應 `*.layout.*` 檔案以支援跨檔 `SubStateMachine` 雙擊鑽取。 |
| `seataSaga.splitLayoutFile` | `true` | 預設啟用拆分雙檔模式：將畫布座標與 Catch 錨點獨立儲存於同目錄 `*.layout.yaml` / `*.layout.json`，保持狀態機定義檔純淨。 |
