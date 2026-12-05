# Apache Seata Saga State Machine Designer 完整使用與架構說明文件

本系列共 12 章工程文件，完整涵蓋視覺化設計器、畫布關聯聚焦追蹤（Spotlight）、雙欄游標雙向同步、YAML `#` 註解無損保留、高解析 SVG／PNG 2x・3x 與剪貼簿圖表匯出、多層 `SubStateMachine` 鑽取、五層語意自動排版、360° Catch 錨點、MiniMax AI 偏好預設集與連線診斷、LIFO 補償模擬、VS Code 離線 `.vsix` 本地伺服器掛載、**專案模擬工作台（Project Simulator）**，以及**純 Java Spring Boot 多模組專案匯出（基底與 Feature 嚴格分離・多目標 IR 架構）**。

## GitHub Pages 部署

部署前，請由儲存庫管理員在 **Settings → Pages → Build and deployment → Source** 選擇 **GitHub Actions**。之後推送至 `main` 或手動執行 **Deploy to GitHub Pages** workflow；若先前執行失敗，請重新執行。靜態建置可在未啟用 Pages 時完成，但部署仍需要此設定。

## 文件目錄（共 12 章）

- [01. 總覽、工作區架構與快捷鍵地圖](./01-getting-started.md) — 快速掌握 Apache Seata Saga State Machine Designer 的四區域工程工作區、內建實務範本、3 步驟建模流程，以及涵蓋關聯聚焦與巢狀鑽取的完整快捷鍵地圖。
- [02. 視覺化畫布、8 類狀態節點與關聯聚焦追蹤](./02-canvas-and-states.md) — 深入掌握 8 種官方 Apache Seata 狀態節點、4 種轉移與補償連線語意、懸浮快速操作列，以及專為大型複雜拓樸打造的「畫布關聯聚焦追蹤（Spotlight）」與頂部關聯導覽列。
- [03. 雙欄雙向同步、拆分座標檔與程式碼游標連動](./03-split-view-sync.md) — 同時操作視覺畫布與 JSON／YAML 程式碼編輯器，掌握預設「拆分雙檔（*.layout.*）」架構、點選畫布即時行號閃爍定位，以及移動程式碼游標反向聯動畫布焦點的完整雙向閉環。
- [04. YAML 註解無損保留、批次匯入與高解析圖表匯出](./04-yaml-comments.md) — 深入了解雙檔 YAML v2 AST 註解保留技術、多檔／.zip 自動配對匯入，以及專為架構文件與簡報打造的高解析度 SVG、PNG 2x/3x 與剪貼簿一鍵圖表匯出工作流。
- [05. 多層 SubStateMachine 鑽取與專案父子協作](./05-sub-state-machine.md) — 透過內建三層巢狀範例（訂單履約 → 支付結算 → 反詐欺驗證）與真實臨櫃現金專案範例，完整掌握雙擊鑽取、麵包屑返回、循環防護、獨立復原歷史與多檔父子專案匯入匯出。
- [06. 五層語意自動排版、360° Catch 錨點與 AI 偏好預設集](./06-auto-layout-and-ai.md) — 深入掌握針對大型實務流程設計的五層語意泳道自動排版、360° 可拖曳 Catch 錨點與無遮擋通道繞道，以及整合 MiniMax 模型的 AI 智慧排版、個人化偏好預設集管理與連線診斷工具。
- [07. 即時拓樸驗證與 LIFO 分散式補償模擬](./07-validation-and-simulation.md) — 運用即時 Seata STATE_LANG 診斷抽屜與互動式執行模擬器，在部署至微服務叢集前完整演練正向提交、異常捕獲（Catch）、LIFO 反向補償與巢狀子流程遞迴模擬。
- [08. VS Code 離線擴充套件（.vsix）與本地伺服器掛載](./08-vscode-extension.md) — 透過 npm run build:vsix 手動編譯完全離線自包含的 .vsix 擴充套件，於 VS Code Extension Host 掛載完整設計器網站至本地 Port，並支援底部狀態列一鍵啟停與 Custom Editor 雙向同步。
- [09. Seata STATE_LANG 規格、側車座標 Schema 與部署設定](./09-schema-and-deployment.md) — Apache Seata Saga STATE_LANG JSON／YAML 核心欄位總表、SEATA_SAGA_LAYOUT 側車座標檔規格、Input/Output 與 SpEL 表達式速查，以及伺服器環境變數與 GitHub Pages 部署指南。
- [10. 常見問題排除（FAQ）與團隊最佳實務清單](./10-troubleshooting-and-faq.md) — 彙整實務開發中最常遇到的雙檔匯入、大型圖排版、關聯聚焦、高解析 PNG 匯出、AI 排版連線診斷、YAML 註解保留與 VS Code 離線部署排錯解法與團隊規範清單。
- [11. 專案模擬工作台（Project Simulator）完整操作指南](./11-project-simulator.md) — 從零載入完整 Feature 專案資料夾，掌握五大核心分頁（API 與流程模擬、Mock Server 與 Chaos 注入、21 組劇本 E2E 斷言矩陣、狀態稽核與四眼覆核、契約診斷與檔案血緣），以及本機 HTTP Port 實機監聽與視覺畫布雙向連動。
- [12. 純 Java Spring Boot 專案匯出工作台（基底與 Feature 分離）](./12-project-codegen-export.md) — 將驗證完成的 Feature 專案資料夾一鍵轉譯為獨立可編譯、執行的純 Java Spring Boot 3.4 多模組專案（零 Seata 狀態機引擎依賴），採嚴格「共用企業基底＋可插拔 Feature 模組」分離設計、多目標 IR 編譯架構（預留 .NET 9），並內建安全增量合併 Diff 與 JUnit 5 + ArchUnit 自動化測試。

## 架構規劃與測試報告

- [Feature 專案轉譯純 Java Spring Boot（擴充 .NET）建置規劃書](./plans/feature-to-springboot-codegen-plan.md) — 完整記錄語言無關編譯器 IR、基底與 Feature 分離架構、CFG 純 Java 降階演算法、增量合併防護與驗證標準（已完成實作）。
- [專案模擬功能深度測試說明](./testing/12-project-simulator-deep-test-report.md) — 以 Chromium 瀏覽器深度驗證「專案模擬」工作台：涵蓋 Crash 故障注入、SpringEL Dry-Run AST、Chaos 注入、21 個劇本 E2E 斷言矩陣、四眼覆核異常工單、對帳 CSV 匯出、契約診斷與本機 HTTP 實機監聽（:8080 / :8091），共 86 項斷言全數通過。
- [專案模擬功能詳細測試說明](./testing/11-project-simulator-test-report.md) — 以內建瀏覽器自動化驗證「專案模擬」工作台核心操作流，共 50 項斷言全數通過（附 18 張截圖與可重現的 Playwright 腳本）。
