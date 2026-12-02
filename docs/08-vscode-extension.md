# 08. VS Code 離線擴充套件（.vsix）與本地伺服器掛載

> 透過 npm run build:vsix 手動編譯完全離線自包含的 .vsix 擴充套件，於 VS Code Extension Host 掛載完整設計器網站至本地 Port，並支援底部狀態列一鍵啟停與 Custom Editor 雙向同步。

**分類**：IDE 擴充整合 · **閱讀時間**：5 分鐘閱讀

## 手動編譯並產出離線 .vsix 安裝包

在專案根目錄執行 npm run build:vsix，建置腳本會自動完成 Next.js 靜態網站輸出（BUILD_TARGET=vscode-extension）、編譯 vscode-extension/ TypeScript 原始碼，並直接封裝為符合 OPC 規範的壓縮 .vsix 安裝包（dist-vsix/seata-saga-designer-1.0.0.vsix），全程不需額外安裝 vsce。

安裝完成後即可 100% 離線運作：擴充套件在 VS Code Extension Host 內建零依賴 Node.js HTTP 伺服器，毫秒級啟動並提供完整設計器畫布、關聯聚焦、雙欄編輯、高解析匯出、補償模擬、/docs 說明文件與原生 /api/saga/ai-layout 端點。

**手動編譯與安裝指令**

```bash
# 1. 編譯完整靜態網站與 VS Code 擴充套件，產出 dist-vsix/seata-saga-designer-1.0.0.vsix
npm run build:vsix

# 2. 僅修改擴充 TypeScript 時快速重打包（沿用既有 out/ 靜態網站）
npm run build:vsix:skip-web

# 3. 安裝至本機 VS Code
code --install-extension dist-vsix/seata-saga-designer-1.0.0.vsix
```

## 底部狀態列手動啟停與本地 Port 自動探測

擴充啟用後會在 VS Code 底部右側狀態列顯示伺服器狀態（預設為已停用：Seata Saga: 已停用）。點擊狀態列即可手動啟動或停用本地伺服器（預設綁定 127.0.0.1:18090）；若指定 Port 已被佔用，伺服器會自動遞增探測下一個空閒 Port 並即時顯示於狀態列（例如 Seata Saga :18091）。

伺服器運行時，狀態列旁會浮現地球圖示供一鍵於外部瀏覽器開啟完整網站；將滑鼠移至狀態列上亦可透過 Hover Tooltip 快捷連結執行「瀏覽器開啟」、「VS Code 分頁開啟」、「複製網址」、「更換 Port」、「檢視日誌」或「停用伺服器」。停用時會主動追蹤並關閉 Keep-Alive 連線，確保 Port 即時釋放。

## 本地 HTTP 伺服器架構、Custom Editor 同步與設定項目

除了獨立瀏覽器與 VS Code 內嵌分頁檢視外，擴充完整支援 CustomTextEditorProvider（*.saga.yaml / *.saga.json）、雙向游標同步、同目錄側車座標檔（*.layout.*）自動監聽、Problems 面板即時診斷、CodeLens、JSON Schema 驗證與 Snippets——開啟工作區 Saga 檔案時若伺服器尚未啟動將自動按需啟動，並透過 vscode.env.asExternalUri 完整相容 WSL、Remote-SSH 與 Dev Containers。

### VS Code 離線本地 HTTP 伺服器與 Custom Editor 雙向同步架構

*架構圖 8-1：VS Code Extension Host 內建本地 HTTP 伺服器（127.0.0.1:18090）掛載完整靜態網站與 AI 排版 API，同時驅動外部瀏覽器、內嵌分頁與 Custom Editor 雙向檔案／側車座標同步。*

| VS Code 設定項 | 預設值 | 功能說明 |
| --- | --- | --- |
| seataSaga.serverPort | 18090 | 本地掛載完整網站的 HTTP Port（設為 0 由作業系統自動指派空閒 Port）。 |
| seataSaga.serverHost | 127.0.0.1 | 本地伺服器綁定位址（預設僅限本機迴路存取，確保安全）。 |
| seataSaga.autoStart | false | 開啟 VS Code 時是否自動啟動本地伺服器（預設由狀態列手動切換）。 |
| seataSaga.statusBarClickAction | toggle | 點擊狀態列行為：toggle 直接切換啟停；menu 開啟快捷操作選單。 |
| seataSaga.splitLayoutFile | true | 預設啟用拆分雙檔模式：將畫布座標與 Catch 錨點儲存於同目錄 *.layout.yaml / *.layout.json。 |
| seataSaga.syncDiagnostics | true | 是否將即時拓樸驗證錯誤與警告同步至 VS Code「問題（Problems）」面板。 |
| seataSaga.aiLayout.apiKey | "" | 選填：MiniMax AI 排版 API Key（未填時自動回退讀取環境變數 MINIMAX_API_KEY）。 |
