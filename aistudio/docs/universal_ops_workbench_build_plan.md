# AI Studio Universal Ops Workbench — 跨專案通用型開發維運工作台建置計畫書

> **文件版本**：v1.1  
> **目標目錄**：獨立隔離目錄 `aistudio/`（零污染宿主專案）  
> **統一入口前綴**：`/aistudio`（網頁 `/aistudio/`、靜態資源 `/aistudio/assets/*`、API `/aistudio/api/*`、WS `/aistudio/ws/*`）  
> **核心定位**：可跨語言、跨框架、**免額外開 Port 直接掛附於原系統既有埠號**的通用型網頁開發與維運控制台，涵蓋**系統監控、指令執行與管理、檔案管理、自訂端點 AI Chat** 與相關協同維運能力。

---

## 目錄

1. [專案背景、現況盤點與建置願景](#1-專案背景現況盤點與建置願景)
2. [整體系統架構設計](#2-整體系統架構設計)
3. [核心功能模組詳細設計](#3-核心功能模組詳細設計)
   - [3.1 系統監控與進程／服務管理](#31-系統監控與進程服務管理)
   - [3.2 指令執行與任務管理](#32-指令執行與任務管理)
   - [3.3 工作區檔案管理與線上編輯器](#33-工作區檔案管理與線上編輯器)
   - [3.4 AI Chat 工程助手（自訂 API Key 與 Base URL）](#34-ai-chat-工程助手自訂-api-key-與-base-url)
   - [3.5 相關協同與延伸功能模組](#35-相關協同與延伸功能模組)
4. [安全架構、權限模型與稽核治理](#4-安全架構權限模型與稽核治理)
5. [REST API 與 SSE 串流介面規格](#5-rest-api-與-sse-串流介面規格)
6. [前端資訊架構、模組連動與 UI/UX 規範](#6-前端資訊架構模組連動與-uiux-規範)
7. [跨專案導入規範與既有專案平滑遷移策略](#7-跨專案導入規範與既有專案平滑遷移策略)
8. [分階段建置路線圖、測試策略與驗收標準](#8-分階段建置路線圖測試策略與驗收標準)

---

## 1. 專案背景、現況盤點與建置願景

### 1.1 現有 `aistudio/` 實作盤點與分析

本專案現有的 `aistudio/` 已經奠定極佳的工程基礎，但也存在與單一專案（MyHello Seata Spring Boot）高度耦合的限制：

| 既有檔案 | 既有優勢（值得保留與發揚） | 跨專案通用化的痛點／耦合點 |
|---|---|---|
| `aistudio/server.mjs` | 單一 Node.js 入口、零外部 npm 相依、內建健康檢查與反向代理 | 硬編碼 3 個 Spring Boot 微服務（`mock-server`、`transfer-app`、`reconciliation-app`）、Maven 打包流程與固定路由規則 |
| `aistudio/ops-api.mjs` | 輕量路由、Same-Origin 檢查、Timing-Safe Token 驗證 | SSE 與下載透過 `?token=` Query 傳遞（容易留在存取紀錄與瀏覽器歷史）；尚無角色權限分級與檔案寫入／AI 代理端點 |
| `aistudio/ops-runner.mjs` | 獨立行程群組（`detached: true` + `-pid` 強殺）、CWD Sentinel 追蹤、SSE 串流、受保護 PID 機制 | `PRESET_COMMANDS` 與摘要解析器寫死 Maven / `verify.sh`；歷史僅存記憶體（重啟消失）；無 stdin 互動與大型輸出磁碟溢寫保護 |
| `aistudio/ops-inspectors.mjs` | 不受 `.gitignore` 限制瀏覽、二進位探測、SSE Log 追蹤、唯讀 SQLite（`mode=ro`） | 檔案僅唯讀無 CRUD／編輯／上傳／搜尋；`path.resolve` 尚未防範 Symlink 逃逸；Artifacts 僅限掃描 Maven `target/*.jar` |
| `aistudio/ops-ui/*` | 零建置依賴、深色工程風格清晰、零 `innerHTML` 安全渲染、響應式側邊欄 | 單一 1,690+ 行 `ops.js` 難以擴充複雜功能（如編輯器、圖表、AI 串流對話與多模組連動） |

### 1.2 目標願景與核心設計原則

將 `aistudio/` 抽離並重構為**「可複製到任何專案立即啟動的獨立通用型維運與 AI 協作工作台」**，遵循六大原則：

1. **嚴格目錄與網址雙隔離（Zero Host Pollution & `/aistudio` Namespace）**：所有程式碼、靜態資源、設定檔與執行期資料皆封裝於 `aistudio/` 內（搭配 `aistudio/.gitignore`）；所有對外網址（網頁、靜態資源、REST API、SSE、WebSocket）**統一以 `/aistudio` 開頭**，且認證 Cookie 範圍嚴格限定 `Path=/aistudio`，絕不與原系統的 `/`、`/api/*`、`/assets/*` 或原系統 Session 衝突。
2. **零外部相依核心（Zero-Dependency Core）**：後端核心僅使用 Node.js 內建標準庫（建議 Node.js >= 20 LTS：`node:http`、`node:fs`、`node:os`、`node:crypto`、`node:child_process`），無需 `npm install` 即可在任何 Linux / macOS / 容器 / 離線內網環境中啟動或嵌入。
3. **免另開 Port 原生掛附原系統（Zero-Extra-Port Host Attachment）**：支援同進程 Middleware 直接掛載（Node.js 宿主）、單埠前置透明代理（Java/Python/Go 等非 Node 宿主）與 Unix Domain Socket 零 TCP 埠掛接（Nginx/Gateway 宿主），讓原系統不需額外暴露新 Port 或修改防火牆即可開啟 `/aistudio` 工作台；同時亦保留單獨啟動選項。
4. **預設安全、分級可控（Secure by Default）**：所有破壞性操作（刪除檔案、高危指令、終止行程、AI 寫入／執行、自訂外部 URL 請求）均具備沙箱、白名單／黑名單、SSRF 防護、二次確認與稽核軌跡。
5. **跨模組上下文連動（Contextual Synergy）**：系統監控、指令執行、檔案管理、日誌檢視與 AI Chat 並非五個孤島分頁，而是可互相傳遞上下文的一體化工作流（例如：指令失敗 → 一鍵送入 AI Chat 診斷 → AI 產出修復 Patch → 檔案管理器 Diff 預覽套用 → 指令台重跑驗證）。
6. **設定宣告化與自動探索（Declarative + Auto-Discovery）**：無設定檔時「零設定開箱即用」，並自動偵測宿主專案技術棧生成快捷指令；有 `aistudio.config.json` 時可完整客製服務、代理、權限、快捷腳本與主題。

---

## 2. 整體系統架構設計

### 2.1 高階系統架構圖

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                Host Existing Port (e.g. :3000 / :8080 / :443)               │
│     • /aistudio, /aistudio/assets/*, /aistudio/api/*, /aistudio/ws/*        │
│       ──▶ Routed to AI Studio Universal Ops Workbench                       │
│     • All other routes (/, /api/*, ...)                                     │
│       ──▶ Handled directly by Host App (Zero conflict, Zero extra port!)    │
└───────────────────────────────────────┬─────────────────────────────────────┘
                                        │
┌───────────────────────────────────────▼─────────────────────────────────────┐
│                   Browser SPA (Mounted at /aistudio/)                       │
│  ┌───────────┐ ┌───────────┐ ┌───────────┐ ┌───────────┐ ┌───────────────┐  │
│  │ 系統監控   │ │ 指令管理   │ │ 檔案管理   │ │  AI Chat  │ │ Log/SQL/API   │  │
│  │ Charts/PS │ │ Runner/PTY│ │ Tree/Edit │ │ Multi-LLM │ │ 協同延伸模組   │  │
│  └─────┬─────┘ └─────┬─────┘ └─────┬─────┘ └─────┬─────┘ └───────┬───────┘  │
│        └─────────────┴─────────────┴──────┬──────┴───────────────┘          │
│         Workspace Context Bus + Unified /aistudio/api/* Auth/SSE Client     │
└───────────────────────────────────────────┼─────────────────────────────────┘
                                            │ Same Host Port (HTTP/SSE/WS)
┌───────────────────────────────────────────▼─────────────────────────────────┐
│     aistudio/index.mjs (In-Process Handler) / aistudio/server.mjs (Proxy/UDS)│
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ Security & /aistudio Namespace Router                                 │  │
│  │ • Strict Prefix /aistudio  • Cookie Path=/aistudio  • Same-Origin/CSRF│  │
│  │ • Short-Lived Ticket       • RBAC + Rate Limiter    • Audit Log       │  │
│  └──────┬──────────────────────┬───────────────────────┬─────────────────┘  │
│         │ (/aistudio/*)        │                       │ (Non-/aistudio/*)  │
│  ┌──────▼──────────────────────▼────────────────┐ ┌────▼─────────────────┐  │
│  │ Core Ops Engine (Modular ESM)                │ │ Host App Pass-Through│  │
│  │ • monitor-service.mjs  (cgroup/OS/PS/Ports)  │ │ • next() Middleware  │  │
│  │ • runner-service.mjs   (Exec/Batch/Cron/PTY) │ │ • Or Reverse Proxy   │  │
│  │ • files-service.mjs    (Sandbox CRUD/Search) │ │   to Loopback Host   │  │
│  │ • ai-service.mjs       (Multi-Adapter/SSRF)  │ └────┬─────────────────┘  │
│  │ • logs-service.mjs     (Multi-file SSE Tail) │      │                    │
│  │ • plugins/*            (SQLite/Artifacts/API)│      ▼                    │
│  └──────┬──────────────────────┬────────────────┘  Host Project Services    │
└─────────┼──────────────────────┼────────────────────────────────────────────┘
          │                      │
          ▼                      ▼
┌──────────────────┐   ┌────────────────────────────────────┐
│ Host Workspace   │   │ aistudio/.runtime/ (gitignored)    │
│ (Auto-Detected)  │   │ • audit.jsonl  • runs/  • chats/   │
│ Any Language /   │   │ • snippets.json • trash/           │
│ Framework Repo   │   │ • ai-profiles.enc.json (0600)      │
│                  │   │ • aistudio.sock (Optional UDS)     │
└──────────────────┘   └────────────────────────────────────┘
                                 │ (Outbound HTTPS Proxy)
                                 ▼
                  External / Local LLM Endpoints
          (OpenAI / Gemini / Anthropic / Ollama / Corporate GW)
```

### 2.2 統一 `/aistudio` 網址命名空間與免另開 Port 掛附模式

#### 統一 URL 命名空間規範（全模式一致）
無論採用哪一種掛附模式，所有網頁與後端端點**一律以 `/aistudio` 為前綴**，確保與原系統路徑徹底零衝突：

| 資源類型 | 統一 URL 路徑 | 隔離與相容設計 |
|---|---|---|
| **工作台主頁** | `GET /aistudio`（301/302 至 `/aistudio/`）<br>`GET /aistudio/` | HTML 注入 `window.__AISTUDIO_BASE__ = "/aistudio"`，支援反代與子路徑 |
| **前端靜態資源** | `GET /aistudio/assets/*` | 包含 `styles/*`、`lib/*`、`modules/*`、`vendor/*`，完全不佔用宿主 `/assets/` |
| **REST API** | `/aistudio/api/*` | 所有監控、指令、檔案、AI Chat、設定、認證端點皆位於此命名空間 |
| **SSE 即時串流** | `/aistudio/api/*/stream` | 自動帶 `X-Accel-Buffering: no` 與心跳 `: ping`，穿透各類反向代理 |
| **互動終端 WS（可選）** | `WS /aistudio/ws/pty` | 僅攔截 `/aistudio/ws/` 路徑之 HTTP `Upgrade`，不干擾原系統 WebSocket / HMR |
| **認證 Cookie** | `Set-Cookie: aistudio_sid=...; Path=/aistudio; HttpOnly; SameSite=Strict` | 瀏覽器僅在存取 `/aistudio/*` 時攜帶，**絕不外洩或污染原系統 Cookie** |
| **舊路徑相容（可選）** | `legacyAliases: ["/__ops"]` | 僅在舊專案遷移期可選開啟，自動重導向至 `/aistudio/` |

#### 四種掛附／啟動模式（優先支援「共用原系統 Port、不另外開 Port」）

| 掛附模式 | 是否新增對外 Port | 運作機制 | 適用宿主技術棧 |
|---|---|---|---|
| **Mode 1：同進程嵌入式掛載（`in-process`，首選）** | **0 個（完全零新 Port、零新行程）** | 透過 `aistudio/index.mjs` 匯出標準 `createAiStudioHandler()` 與 `attachToHttpServer(server)`，在原系統既有 `http.Server` / Express / Fastify / Vite / Next.js 中直接攔截 `/aistudio*` 請求，其餘原封不動交還原系統 | Node.js、Express、Fastify、Koa、Vite、Next.js、NestJS |
| **Mode 2：既有反向代理 + Unix Domain Socket（`uds-attach`，零 TCP 埠）** | **0 個（完全零新 TCP Port）** | `aistudio/server.mjs` 監聽本機檔案型 Unix Domain Socket（`aistudio/.runtime/aistudio.sock`，**不佔用任何 TCP Port**），由原系統既有的 Nginx / Caddy / Traefik / Envoy 將 `location /aistudio/` 轉發至該 Socket，直接掛附於原系統 `:80`/`:443`/`:8080` | 任何已有 Nginx / Caddy / Gateway 的 Java、Python、Go、PHP、Docker 專案 |
| **Mode 3：單埠前置整合代理（`front-proxy`，對外單埠）** | **0 個對外新 Port** | `aistudio/server.mjs` 直接監聽原系統原本對外的唯一 Port（如 `:3000` 或 `:8080`），攔截 `/aistudio*` 直接服務，其餘所有流量（含 WebSocket）透明反向代理至本機迴環埠執行的原系統服務 | Spring Boot、FastAPI、Django、Go、Rust、AI Studio Build / Cloud Run 單埠容器 |
| **Mode 4：獨立執行模式（`standalone`，可選備援）** | 獨立指定埠（如 `:3090`） | 無宿主系統時單獨啟動 `node aistudio/server.mjs`，根路徑 `/` 自動 302 導向 `/aistudio/`，所有 API 仍維持 `/aistudio/api/*` | 純伺服器維運、暫時除錯、尚未啟動宿主程式時 |

### 2.3 獨立 `aistudio/` 目錄規劃

```text
aistudio/
├── index.mjs                     # 【同進程掛載入口】匯出 createAiStudioHandler / expressMiddleware / vitePlugin / attachToHttpServer
├── server.mjs                    # 【獨立/UDS/前置代理入口】支援 TCP Port 或 Unix Domain Socket、透明反向代理與優雅關機
├── config-loader.mjs             # 設定載入、環境變數插值、宿主專案技術棧自動偵測
├── aistudio.config.example.json  # 完整設定範本（複製為 aistudio.config.json 即可啟用）
├── .env.example                  # 敏感環境變數範本（Token、加密主金鑰、監聽位址／UDS 路徑）
├── .gitignore                    # 排除 .env、.runtime/、aistudio.config.local.json
├── README.md                     # 3 分鐘跨專案導入與零新 Port 掛附指南
├── core/
│   ├── auth.mjs                  # Timing-Safe Token、HttpOnly Session、短效 Ticket、RBAC
│   ├── audit.mjs                 # 統一不可變稽核日誌寫入與查詢（JSONL 輪轉）
│   ├── http-utils.mjs            # JSON 解析、串流輔助、SSE 工具、安全標頭
│   ├── storage.mjs               # .runtime/ 檔案原子寫入、AES-256-GCM 加密金鑰庫
│   └── ssrf-guard.mjs            # 出站 URL 驗證、DNS 解析檢查、雲端 Metadata IP 封鎖
├── services/
│   ├── monitor-service.mjs       # cgroup v1/v2 + OS 資源採樣、時序環形緩衝、PS 與 Port 掃描
│   ├── lifecycle-service.mjs     # 可宣告式宿主服務啟停、健康探測、依賴順序重啟
│   ├── runner-service.mjs        # 結構化指令執行、CWD 追蹤、stdin 注入、Disk Spill、排程與安全攔截
│   ├── pty-bridge.mjs            # 可選互動式終端橋接（優先偵測 node-pty，否則提供 python3 pty 備援）
│   ├── files-service.mjs         # realpath 沙箱、CRUD、分片上傳、ZIP 匯出、軟刪除回收桶、全文搜尋
│   ├── git-service.mjs           # 偵測 .git 後提供檔案狀態、單檔 Diff、簡易 Log（唯讀安全）
│   ├── logs-service.mjs          # 泛用多來源 SSE Log Tailer（支援任意檔案與服務輸出）
│   ├── ai-service.mjs            # 多供應商轉接（OpenAI / Gemini / Anthropic）、串流歸一化、工具呼叫協調
│   └── plugins/
│       ├── sqlite-inspector.mjs  # 泛用唯讀 SQLite 檢視器與唯讀 SELECT 查詢器
│       ├── archive-inspector.mjs # 泛用壓縮檔結構檢視（ZIP / TAR / JAR / WHL）
│       └── http-prober.mjs       # 本地端點快速探測工具（容器內除錯用）
├── ui/
│   ├── index.html                # 單頁式外殼（語意化 HTML、支援深／亮雙主題）
│   ├── styles/
│   │   ├── tokens.css            # 設計權杖（沿用並擴充 Ox 工程主題）
│   │   ├── layout.css            # 響應式側邊欄、分割面板、全域命令面板
│   │   └── components.css        # 表格、終端機、檔案樹、編輯器、AI 對話氣泡與 Markdown 樣式
│   ├── lib/
│   │   ├── api-client.js         # 統一 API 呼叫、認證狀態、錯誤攔截、SSE 封裝
│   │   ├── store.js              # 輕量級響應式狀態管理與跨模組 Context Bus
│   │   ├── ansi.js               # 安全 ANSI 256 色 DOM 轉譯器（零 innerHTML）
│   │   ├── markdown-safe.js      # 安全 Markdown 轉譯與程式碼區塊動作注入（零 XSS）
│   │   └── charts.js             # 零相依 Canvas/SVG 即時折線圖與 Sparkline 繪製器
│   ├── vendor/                   # （選用，離線內網自託管）精簡單檔編輯器核心（如 CodeMirror 6 bundle）
│   └── modules/
│       ├── app.js                # 路由、命令面板（Ctrl+K）、快捷鍵與全域通知
│       ├── monitor-view.js       # 系統監控、趨勢圖、行程與埠號管理介面
│       ├── runner-view.js        # 指令執行台、範本庫、管線、歷史與排程介面
│       ├── files-view.js         # 檔案樹、編輯器、Diff、預覽、搜尋、回收桶介面
│       ├── ai-chat-view.js       # AI Chat 對話、Profile 設定、上下文附加與工具核准介面
│       └── tools-view.js         # 即時 Log、SQLite 檢視、稽核紀錄與環境診斷介面
├── tests/
│   ├── sandbox-security.test.mjs # 路徑穿越、Symlink 逃逸、ETag 衝突測試
│   ├── runner-safety.test.mjs    # 危險指令攔截、PID 保護、CWD Sentinel、Disk Spill 測試
│   ├── ai-adapters.test.mjs      # OpenAI/Gemini/Anthropic SSE 解析與 SSRF 防護測試
│   ├── monitor-cgroup.test.mjs   # cgroup v1/v2 解析與資源採樣測試
│   └── api-integration.test.mjs  # 端到端 HTTP API、認證與 RBAC 整合測試
├── docs/
│   └── universal_ops_workbench_build_plan.md
└── .runtime/                     # 執行期資料（由 .gitignore 排除，不進版控）
    ├── ai-profiles.enc.json      # 加密儲存的 AI 供應商設定檔（權限 0600）
    ├── chats/                    # AI 對話紀錄（JSON）
    ├── runs/                     # 指令歷史索引與大型輸出溢寫檔
    ├── snippets.json             # 使用者自訂指令範本與 Pipeline
    ├── trash/                    # 檔案軟刪除暫存區與還原清單
    └── audit.jsonl               # 統一操作稽核日誌
```

### 2.4 跨專案設定檔規範（`aistudio.config.json`）與自動探索

#### 設定檔載入優先順序
1. 預設值 + 自動探索（掃描宿主專案根目錄檔案）
2. `aistudio/aistudio.config.json`（團隊共用，可納入版控）
3. `aistudio/aistudio.config.local.json`（個人覆寫，已 `.gitignore`）
4. 環境變數（`AISTUDIO_*` / `PORT`，最高優先）

#### 宣告式設定結構範例
```json
{
  "projectName": "My Universal Project",
  "mode": "front-proxy",
  "server": {
    "listen": "${AISTUDIO_LISTEN:-0.0.0.0:3000}",
    "basePath": "/aistudio",
    "legacyAliases": [],
    "trustProxy": true
  },
  "security": {
    "authMode": "optional-token",
    "commandPolicy": "standard",
    "filesMode": "rw",
    "allowLocalAiEndpoints": true,
    "enablePty": false
  },
  "workspace": {
    "root": "..",
    "extraAllowedRoots": [],
    "protectedWritePaths": [".git/**", "aistudio/.runtime/**"],
    "quickJumps": ["", "src", "docs", "logs"]
  },
  "monitor": {
    "sampleIntervalMs": 2000,
    "historyPoints": 450,
    "thresholds": {
      "memoryWarnPct": 80,
      "memoryCritPct": 92,
      "diskWarnPct": 85
    }
  },
  "runner": {
    "defaultTimeoutMs": 120000,
    "maxConcurrentRuns": 4,
    "autoDiscoverScripts": true,
    "presets": [
      {
        "id": "git-status",
        "label": "Git 狀態檢視",
        "category": "quick",
        "command": "git status -sb"
      }
    ]
  },
  "ai": {
    "defaultRedaction": true,
    "maxContextBytes": 204800,
    "enableToolCalling": true,
    "toolApprovalPolicy": "write-and-exec"
  },
  "services": [],
  "proxyRoutes": []
}
```

#### 宿主專案技術棧自動探索機制（Zero-Config Auto-Discovery）
當 `autoDiscoverScripts: true` 時，啟動階段會自動掃描宿主專案根目錄（不修改任何檔案）並動態註冊快捷指令與建議快速跳轉目錄：

| 偵測到的檔案 | 推斷技術棧 | 自動產生的快捷任務範例 |
|---|---|---|
| `package.json` | Node.js / Frontend | 自動讀取 `scripts`（如 `dev`、`build`、`test`、`lint`）並辨識 `npm`/`pnpm`/`yarn` |
| `pom.xml` / `build.gradle` | Java / Spring Boot | `mvn -B test`、`mvn -B package -DskipTests`、自動啟用 JAR 檢視插件 |
| `pyproject.toml` / `requirements.txt` | Python | `pytest`、檢查虛擬環境與套件清單 |
| `go.mod` | Go | `go test ./...`、`go build ./...` |
| `Cargo.toml` | Rust | `cargo check`、`cargo test` |
| `Makefile` | 通用 Make | 解析頂層 PHONY / 具名目標 |
| `docker-compose.yml` / `compose.yaml` | Docker | `docker compose ps`、`docker compose logs --tail=100` |
| `.git/` | Git 版本控制 | 自動啟用檔案管理器的 Git 狀態標記與單檔 Diff 功能 |

### 2.5 關鍵技術選型深度評估

| 技術決策面向 | 評估方案 | 建議採用方案與理由 |
|---|---|---|
| **後端執行期** | Node.js 原生 ESM vs Express/Fastify vs Go Binary | **Node.js >= 20 原生 ESM（零外部相依）**。免編譯、免 `npm install`、與既有 `aistudio/` 完美銜接、跨 Linux/macOS/Windows 皆可直接以文字檔複製即用。 |
| **前端架構** | React+Vite 打包 vs 模組化原生 ESM（零建置） | **模組化原生 ESM（`ui/modules/*.js`）+ 選用自託管精簡 Vendor Bundle**。無需維護前端建置管線，修改即生效；若需語法高亮編輯器，將預編譯好的單檔 CodeMirror 6 放入 `ui/vendor/`，兼顧離線內網可用與專業編輯體驗。 |
| **即時通訊機制** | WebSocket vs Server-Sent Events (SSE) | **主體採用原生 SSE，僅在啟用真 PTY 終端時使用 WebSocket**。SSE 基於標準 HTTP、免第三方套件、自動重連、穿過所有企業反向代理與 AI Studio iFrame 最穩定；AI Chat 串流、Log Tail、系統監控與結構化指令輸出皆由 SSE 承載。 |
| **本機狀態持久化** | 記憶體 vs SQLite vs 原子 JSON/JSONL | **原子寫入 JSON / JSONL（`aistudio/.runtime/`）**。不依賴 native SQLite 驅動或 `python3`，跨環境 100% 可運作；搭配檔案鎖／暫存檔 `rename` 確保崩潰不損毀資料；待全面遷移至 Node 22+ 時可選擇性切換至內建 `node:sqlite`。 |
| **AI 金鑰儲存** | 瀏覽器 `localStorage` vs 後端加密檔 vs 純記憶體 | **預設後端 AES-256-GCM 加密檔（權限 `0600`）+ 支援「不落盤 Session 模式」切換**。避免金鑰長期暴露於瀏覽器 XSS 攻擊面，並提供無痕／共享環境的純記憶體選項。 |

---

## 3. 核心功能模組詳細設計

### 3.1 系統監控與進程／服務管理

#### 3.1.1 容器感知資源監控（Container-Aware Telemetry）
在 Docker、Kubernetes、Cloud Run 與 AI Studio 容器中，標準 `os.totalmem()` 與 `os.cpus()` 常會誤報底層實體主機規格，導致開發者誤判 OOM 風險。本模組實作分層採樣引擎：

- **記憶體採樣**：
  1. 優先偵測 Linux cgroup v2：讀取 `/sys/fs/cgroup/memory.max`（上限）與 `/sys/fs/cgroup/memory.current`（目前用量，並扣除 `inactive_file` 計算真實工作集）。
  2. 次選偵測 Linux cgroup v1：讀取 `/sys/fs/cgroup/memory/memory.limit_in_bytes` 與 `memory.usage_in_bytes`。
  3. 非容器環境或上限為 `max` 時，自動退回 `os.totalmem()` 與 `os.freemem()`，並在 UI 明確標註來源為 `Container cgroup` 或 `Host OS`。
- **CPU 採樣**：
  - 透過連續兩次採樣 `os.cpus()`（或 Linux `/proc/stat` + cgroup `cpu.stat` / `cpu.max`）的 tick 差值計算**即時 CPU 使用率百分比**，同時顯示 1m / 5m / 15m Load Average 與核心／配額數。
- **磁碟、網路與系統描述符**：
  - 磁碟：跨平台支援（Linux/macOS 採 `fs.statfsSync(workspaceRoot)` — Node 18.15+ 內建，**無需呼叫外部 `df` 指令**！）。
  - 網路 I/O（Linux）：解析 `/proc/net/dev` 計算每秒 RX/TX 速率。
  - Node 自身與系統健康：Process RSS、Heap 使用率、Event Loop Lag、開啟檔案數（FD）。

#### 3.1.2 即時時序趨勢圖（Live Time-Series Charts）
- 後端以固定頻率（預設每 2 秒）採樣，存入固定長度環形緩衝區（Ring Buffer，預設 450 點 = 最近 15 分鐘，記憶體佔用 < 200 KB）。
- 透過 `GET /aistudio/api/monitor/stream`（SSE）每秒／每 2 秒推送增量數據，初次連線先送出完整歷史緩衝。
- 前端透過自建零相依 Canvas/SVG 繪圖模組 `ui/lib/charts.js` 繪製：
  - 頂部 KPI 卡片內嵌迷你 Sparkline（CPU %、Memory %、Disk %、Running Jobs）。
  - 可展開之雙軸／多線趨勢面板，支援時間區間切換（1m / 5m / 15m）與滑鼠懸停數值檢視。

#### 3.1.3 行程檢視器與監聽埠號管理（Process & Port Inspector）
- **行程清單**：解析 `ps -eo pid,ppid,user,pcpu,pmem,rss,stat,etime,args`（或 `/proc`），提供搜尋、依 CPU/記憶體排序、一鍵篩選「工作區相關行程」。
- **安全行程控制**：支援對非關鍵行程送出 `SIGINT`、`SIGTERM` 或 `SIGKILL`；後端強制維護 **Protected PID Set**（PID 1、`aistudio` 本身及其父行程、以及設定檔中標記為 `protected` 的服務行程），禁止誤殺自身或容器主行程。
- **監聽埠號檢測（Port Inspector）**：解析 `ss -tlnp`（備援 `lsof -nP -iTCP -sTCP:LISTEN`），清楚呈現 `Port / Address / Protocol / PID / Process Name`，開發者可一秒定位「Address already in use」佔用元兇，並可直接對該行程執行停止或進行本地 HTTP 探測。

#### 3.1.4 跨專案可宣告式服務管理（Managed Services）
- 將既有 `server.mjs` 的服務生命週期管理抽象化為通用 `lifecycle-service.mjs`：
  - 任何專案皆可在 `aistudio.config.json` 的 `services[]` 宣告多個服務（任意指令，如 `java -jar ...`、`uvicorn ...`、`npm run dev`、`./bin/server`）。
  - 支援：`cwd`、`env`、啟動順序（`dependsOn`）、健康探測（`http` URL 或 `tcp` 埠號）、日誌自動導向 `.runtime/logs/<service>.log`、單一服務啟停重啟與全部依序重啟。
  - 若專案未設定 `services[]`，則自動隱藏微服務表格，聚焦呈現主機監控、行程與埠號。

#### 3.1.5 環境診斷與閾值告警
- **環境診斷頁籤**：自動探測常用工具鏈版本（`node`、`npm`、`java`、`mvn`、`python3`、`pip`、`go`、`docker`、`git`、`sqlite3`、`rg`、`curl`）與作業系統資訊。
- **安全環境變數檢視**：列出執行期 `process.env`，自動以正則遮罩含 `KEY|SECRET|TOKEN|PASS|PWD|CREDENTIAL|AUTH|PRIVATE|DSN|URI` 之敏感鍵值（僅顯示末 4 碼或 `[REDACTED]`）。
- **資源閾值告警**：當記憶體、磁碟或宣告服務超過設定警戒值時，於頂部狀態列顯示非侵入式告警提示，並提供一鍵跳轉至行程檢視或送往 AI Chat 診斷。

---

### 3.2 指令執行與任務管理

#### 3.2.1 雙模式執行架構（Structured Runner + Optional PTY）

| 模式 | 技術實作 | 優點 | 適用場景 |
|---|---|---|---|
| **Mode 1：結構化指令與任務執行器（核心必備）** | `child_process.spawn('bash', ['-c', wrapped])` + `detached: true` + `stdio: ['pipe', 'pipe', 'pipe']` | 零原生編譯相依、精準記錄每筆指令的 `exitCode`/`duration`/`cwdAfter`、易於歷史回溯與送往 AI 診斷 | 建置、測試、腳本、Git、Docker、curl、日常維運（覆蓋 95% 需求） |
| **Mode 2：互動式真終端 PTY（可選擴充）** | WebSocket + 優先載入可選 `node-pty`，若未安裝則以內建 `python3 -c 'import pty...'` 橋接 | 支援全螢幕互動程式（`top`、`vim`、`less`）、原生 Tab 補全與即時按鍵互動 | 需長期駐留互動 Shell 或使用 TUI 工具時（透過 `enablePty: true` 顯式開啟） |

#### 3.2.2 結構化執行器關鍵強化（相較既有 `ops-runner.mjs`）
1. **防 OOM 磁碟溢寫機制（Disk Spill）**：既有實作超過 2 MB 直接截斷。新版將記憶體即時緩衝上限維持 1 MB，超出部分自動串流寫入 `aistudio/.runtime/runs/<runId>.log`，前端檢視完整輸出時採分段讀取或提供完整 `.log` 下載，徹底消除長建置日誌遺失或 Node OOM 風險。
2. **執行中標準輸入注入（Interactive Stdin Pipe）**：將 `stdio[0]` 從 `'ignore'` 改為 `'pipe'`，提供 `POST /aistudio/api/runs/:id/stdin` 介面，讓使用者可在 UI 中對等待輸入的腳本（如 `Continue? [y/N]`）送出文字與換行。
3. **跨重啟持久化歷史**：所有執行摘要以 JSONL 記錄於 `aistudio/.runtime/runs/index.jsonl`，並設定自動保留上限（如最多 300 筆、日誌總容量上限 100 MB、FIFO 自動清理）。
4. **CWD 追蹤與環境變數覆寫**：保留既有隨機加密 Sentinel 追蹤 `cd` 結果，並新增「單次執行臨時環境變數」輸入面板（例如輸入 `SKIP_BUILD=1` 或 `DEBUG=app:*`）。
5. **獨立行程群組中止控制**：支援 `SIGINT`（溫和中斷）、`SIGTERM`、`SIGKILL`（強殺整個 Process Group `-pid`），以及自訂逾時時間（30 秒至 30 分鐘或無逾時）。

#### 3.2.3 指令庫、參數化範本與多步驟 Pipeline
- **三大指令來源**：
  1. **自動探索指令（Auto-Discovered）**：來自宿主專案 `package.json`、`Makefile`、`pom.xml`、`scripts/` 等。
  2. **專案預設指令（Project Presets）**：來自 `aistudio.config.json`。
  3. **使用者自訂指令庫（Custom Snippets）**：可於 UI 新增、分類、標籤化、編輯與刪除，儲存於 `.runtime/snippets.json`。
- **參數化變數插槽（Parameterized Templates）**：
  - 指令支援 `{{VARIABLE_NAME:default_value}}` 語法，例如：`git log -n {{LIMIT:20}} --grep="{{KEYWORD}}"`。
  - 點擊執行時自動彈出表單填寫參數並預覽展開後的實際指令，降低重複輸入與手誤風險。
- **多步驟工作流（Macro Pipeline）**：
  - 允許將數個指令串接為有序步驟（如 `Step 1: Lint` → `Step 2: Unit Test` → `Step 3: Build`），支援 `stopOnError` 與每步驟獨立狀態進度條。
- **輕量排程任務（Lightweight Scheduler）**：
  - 支援設定間隔／Cron 表達式於背景定期執行檢查或清理任務（附開關、下次執行倒數、立即觸發、最近執行結果），僅於工作台運行期間生效，不更動系統 `crontab`。

#### 3.2.4 插件式輸出摘要解析器
將既有寫死的 Maven/verify 解析器改為可擴充 Parser Registry：
- `maven-parser`（BUILD SUCCESS/FAILURE、模組數、Surefire 測試數）
- `node-test-parser`（`node:test` / Jest / Vitest pass/fail 統計）
- `pytest-parser`（passed / failed / skipped 統計）
- `go-test-parser`（PASS / FAIL package 統計）
- `generic-marker-parser`（`[OK]` / `[FAIL]` / `[ERROR]` 通用標記）

#### 3.2.5 指令安全防護策略
提供三段式策略設定（`security.commandPolicy`）：
- **`readonly`**：僅允許執行唯讀白名單與預先核准之 Preset。
- **`standard`（預設）**：開放一般 Shell 指令，但強制啟用「致命指令硬攔截（根目錄 `rm -rf /`、Fork Bomb、`mkfs`、`dd /dev/*`、終止受保護 PID）」＋「中高度風險指令（如 `rm -rf`、`git reset --hard`、`chmod -R`、`kill -9`）前端二次確認機制」。
- **`unrestricted`**：僅保留 PID 1 與工作台自身保護（需明確透過環境變數啟用）。

---

### 3.3 工作區檔案管理與線上編輯器

#### 3.3.1 嚴格沙箱與並發安全機制（核心深度設計）
1. **真實路徑沙箱（Anti-Symlink Escape）**：
   - **修正既有盲點**：僅用 `path.resolve()` 無法阻擋工作區內的符號連結指向 `/etc/shadow`。
   - **標準解法**：
     - 既有檔案／目錄：一律以 `fs.realpathSync(candidate)` 取得實體路徑，確認其等於或位於 `fs.realpathSync(root) + path.sep` 之下。
     - 新建檔案／目錄：遞迴向上找到最近存在的祖先目錄進行 `realpathSync` 驗證，並禁止在目標名稱包含 `\0` 或穿越片段。
2. **多根目錄與權限控制**：
   - 預設僅開放宿主專案根目錄（`workspace.root`），可選配置 `extraAllowedRoots`（例如獨立資料磁碟或掛載目錄）。
   - 支援全局唯讀模式（`AISTUDIO_FILES_MODE=ro`）與可寫模式（`rw`）；即使在 `rw` 模式下，仍強制保護 `protectedWritePaths`（如 `.git/objects/**`、`aistudio/.runtime/**`），並針對 `.env*`、金鑰檔提供醒目編輯警示。
3. **樂觀並發鎖（Optimistic Locking 防覆寫）**：
   - 讀取檔案時回傳 `etag`（由 `mtimeMs + size + sha256` 組成）。
   - 存檔（`PUT /aistudio/api/files/write`）必須攜帶 `expectedEtag`；若期間檔案已被外部 IDE、Git 或指令修改，後端回傳 `409 Conflict` 並附帶最新版本摘要，前端彈出三選項：**檢視差異（Diff）**、**重新載入新版**、或**強制覆寫**。

#### 3.3.2 完整檔案與目錄操作
- **雙欄／三欄瀏覽體驗**：左側可收合檔案樹（支援快速跳轉、釘選常用目錄、顯示/隱藏 `.gitignore` 與隱藏檔切換）；右側為檔案詳情／預覽／編輯區（支援多檔案分頁 Tabs）。
- **完整 CRUD**：新建檔案、新建目錄、重新命名、移動、複製、修改權限（可選 `chmod`）。
- **安全軟刪除（Soft Trash / Recycle Bin）**：
  - 預設「刪除」操作將檔案移至 `aistudio/.runtime/trash/<timestamp>-<uuid>/` 並記錄原路徑於 `manifest.json`，使用者可於「回收桶」頁籤一鍵還原或永久清空；徹底避免網頁誤點導致源碼遺失。
- **高效能串流上傳與批次下載**：
  - **上傳**：支援拖放多檔與整個資料夾上傳；後端採串流直寫磁碟（不將整個檔案載入 RAM），支援單檔大小上限設定（預設 100 MB）與衝突策略（覆寫 / 自動更名 / 略過）。
  - **下載**：單檔支援 HTTP `Content-Disposition` 串流下載；多選檔案或整個目錄支援**即時串流打包 ZIP 下載**（優先呼叫系統 `zip` 串流或內建純 JS 無壓縮/Deflate ZIP 產生器）。

#### 3.3.3 線上編輯器與多元檔案預覽
根據檔案類型與大小自動匹配最佳檢視模式：

| 檔案類型 | 預覽／編輯能力 | 技術細節與防護 |
|---|---|---|
| **一般文字／程式碼（<= 2 MB）** | 線上編輯、行號、語法高亮、搜尋取代、自動縮排、存檔前 Inline Diff 檢視、`Ctrl+S` 存檔 | 採用自託管輕量編輯器或零依賴增強編輯區；嚴格維持 UTF-8 與原始換行符（LF/CRLF）偵測 |
| **超大文字檔／日誌（> 2 MB）** | **虛擬分頁唯讀檢視（Chunked Pager）**，支援跳至檔頭、檔尾、指定行號或偏移量 | 以 `fs.open` + `fs.read` 僅讀取當前視窗 128 KB，開 1 GB 日誌依然秒開不當機；並提供「轉至即時 Log 追蹤」按鈕 |
| **Markdown（`.md`）** | 編輯／即時渲染預覽雙模式切換（支援分割預覽） | 透過安全 DOM Markdown 轉譯器渲染，嚴禁執行內嵌 `<script>` 或 `javascript:` 連結 |
| **JSON / YAML / CSV** | 原始碼編輯 + 結構化美化／語法驗證／CSV 表格檢視 | 即時標示 JSON 語法錯誤行號，CSV 支援篩選與複製 |
| **圖片（PNG/JPG/WebP/GIF/SVG）** | 縮放、背景棋盤格切換、尺寸與檔案資訊檢視 | SVG 嚴格以 `<img src>` 搭配 `Content-Security-Policy: sandbox` 載入，杜絕 SVG XSS |
| **PDF / 音訊 / 視訊** | 瀏覽器原生預覽器串流播放 | 後端實作 HTTP `Range`（`206 Partial Content`）分段串流 |
| **壓縮檔（ZIP / TAR / JAR）** | 線上瀏覽內部目錄結構與篩選條目，並可計算 SHA-256 | 整合並泛化既有 `jar tf` 能力，支援 `.zip`/`.tar.gz`/`.jar`/`.whl` |
| **未知二進位檔** | 前 4 KB Hex + ASCII Dump 檢視與檔案下載 | 自動偵測 Null Byte 與 Magic Header 辨識檔案型別 |

#### 3.3.4 全域檔名快搜與內容全文檢索
- **檔名模糊搜尋（`Ctrl+P`）**：後端快取工作區路徑索引（自動過濾 `node_modules`/`.git`/`target`，可手動切換包含 ignored），毫秒級模糊比對。
- **全文內容檢索（Workspace Grep）**：優先呼叫容器內的 `rg --json`（ripgrep），若無則自動降級至 `grep -rnI` 或 Node.js 原生流式掃描；支援正規表達式、大小寫切換、Glob 路徑過濾（如 `*.java, *.ts`），點擊搜尋結果直接開啟該檔案並捲動高亮至對應行號。

#### 3.3.5 可選 Git 狀態感知
若工作區偵測到 `.git`，自動啟用唯讀 Git 輔助層：
- 檔案樹顯示精簡狀態標記（`M` 修改、`A` 新增、`?` 未追蹤、`D` 刪除）。
- 編輯器標題列提供「檢視 Git Diff」按鈕，快速比對當前檔案與 `HEAD` 的差異。
- 檔案資訊抽屜顯示該檔案最近 10 筆 Commit 紀錄（hash、作者、時間、訊息）。

---

### 3.4 AI Chat 工程助手（自訂 API Key 與 Base URL）

本模組專為「跨專案、多模型、可自訂 API Key 與 Base URL」且深度結合維運場景而設計。

#### 3.4.1 多供應商連線設定檔（Connection Profiles）
使用者可建立並切換多組 AI 設定檔（例如：「公司內部 vLLM」、「OpenAI GPT-4o」、「Google Gemini」、「本機 Ollama」），每組設定檔包含：

| 設定欄位 | 說明與預設範例 |
|---|---|
| `id` / `name` | 設定檔識別與顯示名稱（如 `OpenAI Production`、`Local Ollama`） |
| `provider` | 協議轉接器類型：`openai-compatible`（預設，相容絕大多數端點）、`gemini`、`anthropic` |
| `baseUrl` | **自訂 API Base URL**（如 `https://api.openai.com/v1`、`http://127.0.0.1:11434/v1`、`https://generativelanguage.googleapis.com/v1beta`、`https://llm-gw.corp.internal/v1`） |
| `apiKey` | **自訂 API Key**（留空時允許連接免金鑰之本機 Ollama/LM Studio） |
| `apiKeyMode` | 金鑰存放模式：`vault`（後端加密儲存，永不回傳明文）或 `session`（僅存目前工作階段記憶體，重整／重啟即清除） |
| `model` | 預設模型名稱（支援點擊「自動拉取模型清單」呼叫 `GET /models` 自動填入） |
| `extraHeaders` | 自訂額外標頭（JSON Key-Value，如企業閘道所需的 `X-Tenant-Id`、`api-key` 等，同樣支援加密保存） |
| `params` | 預設生成參數：`temperature`、`maxTokens`、`topP`、`timeoutMs`、`systemPrompt` |

並提供**一鍵「測試連線（Test Connection）」**功能：即時驗證 URL 可達性、TLS 憑證、金鑰權限與模型可用性，並回報延遲毫秒數與具體除錯建議。

#### 3.4.2 核心架構決策：統一後端串流代理與協議歸一化
所有 LLM API 呼叫**一律經由 `aistudio` 後端代理（`POST /aistudio/api/ai/chat/stream`）**，絕不由前端瀏覽器直接發出，原因如下：
1. **徹底解決 CORS 問題**：Anthropic、Azure OpenAI、企業內部閘道與本機推論伺服器大多未開放跨網域瀏覽器請求。
2. **憑證零外洩**：使用 Vault 模式時，API Key 僅在後端記憶體組裝出站 Header，永遠不出現在瀏覽器網路請求或 `localStorage`。
3. **統一串流協議**：後端將三種不同供應商的串流格式轉譯為單一內部 SSE 格式，前端只需維護一套渲染邏輯：

```text
event: meta       data: {"conversationId":"c_123","messageId":"m_456","model":"..."}
event: reasoning  data: {"delta":"思考過程片段..."}          # 支援推理模型折疊區塊
event: delta      data: {"delta":"回覆內容片段..."}
event: tool_req   data: {"callId":"tc_1","name":"read_file","args":{...},"requiresApproval":false}
event: tool_res   data: {"callId":"tc_1","summary":"已讀取 85 行"}
event: usage      data: {"promptTokens":1240,"completionTokens":380,"totalTokens":1620}
event: done       data: {"finishReason":"stop","durationMs":3420}
event: error      data: {"code":"UPSTREAM_401","message":"API Key 無效或已過期"}
```

4. **即時中止生成（AbortController）**：使用者點擊「停止生成」時，前端呼叫中止端點或關閉串流，後端立即觸發 `AbortController.abort()` 切斷上游 LLM 請求，節省 Token 費用。

#### 3.4.3 出站 SSRF 安全防護（針對使用者自訂 URL）
由於 `baseUrl` 由使用者輸入，必須內建嚴格的 `core/ssrf-guard.mjs`：
- **強制協定限制**：僅允許 `http:` 與 `https:`（拒絕 `file:`、`gopher:`、`ftp:` 等）。
- **雲端 Metadata IP 硬封鎖（不可覆寫）**：解析 DNS 後一律阻斷 `169.254.169.254`、`fd00:ec2::254`、`metadata.google.internal` 等雲端憑證中繼站位址。
- **本機／內網端點顯式控制**：預設透過設定 `allowLocalAiEndpoints` 控制是否允許 `127.0.0.1`、`::1`、`localhost`（方便呼叫 Ollama / LM Studio）及 RFC1918 內網段（企業內部 LLM 閘道）；若部署於多租戶不可信環境可關閉並改用 Domain 白名單。
- **重導向防護**：禁止自動跟隨跨網域 3xx Redirect，避免 DNS Rebinding 與重導向繞過檢查。

#### 3.4.4 工程上下文連動與安全脫敏（殺手級整合體驗）
讓 AI Chat 成為真正的「專案維運副駕駛」，而不只是獨立聊天框：

1. **一鍵上下文附加（Context Chips）**：
   - **附加檔案／選取程式碼**：從檔案管理器點擊「送往 AI Chat」，或在輸入框輸入 `@` 觸發檔案快速選取（可指定行數區間，如 `server.mjs:120-180`），畫面即時顯示預估 Token 佔比。
   - **附加指令輸出**：在指令執行台（尤其執行失敗時）點擊「請 AI 診斷此錯誤」，自動打包指令、CWD、Exit Code 與最後 N 行輸出送入對話。
   - **附加即時日誌**：從 Log Viewer 選取錯誤片段或最近 100 行 ERROR 日誌送入分析。
   - **附加系統監控快照**：自動附帶目前 CPU、Memory（含 cgroup 上限）、磁碟、Top 10 耗資源行程與監聽埠號，協助排查 OOM 或卡頓。
2. **出站前敏感資訊自動脫敏（Outbound Secret Redaction）**：
   - 預設開啟（可逐次檢視與切換）。在將檔案或日誌上下文送往外部 LLM 之前，自動以正則掃描並替換常見憑證（JWT、Bearer Token、AWS/GCP/OpenAI Key、連線字串密碼、`password=` 欄位、信用卡號／身分證格式），並在介面顯示「已自動遮罩 N 處敏感資訊」，兼顧金融／企業級資安要求。
3. **AI 回覆互動動作（Actionable Code Blocks）**：
   - AI 輸出的 `bash` / `sh` 程式碼區塊自動附帶按鈕：**「複製」**、**「填入指令台」**（不會自動執行，交由人工檢核後按下執行）。
   - AI 輸出的程式碼修改建議附帶按鈕：**「在檔案管理器比對差異」**。
4. **可選分級工具呼叫（Optional Human-in-the-Loop Tool Calling）**：
   - 使用者可在對話上方明確切換三種授權層級（預設最安全）：
     - **`Chat Only`（預設）**：純對話模式，AI 僅能看到使用者手動附加的上下文。
     - **`Read-Only Assist`**：允許 AI 透過 Function Calling 主動呼叫唯讀工具（`list_files`、`read_file`、`search_code`、`get_system_metrics`、`tail_log`），自動自主查錯但不具備任何寫入能力。
     - **`Supervised Agent`**：額外開放提案工具（`propose_command`、`propose_file_patch`）；**每一次寫入或執行指令都會暫停串流並彈出「人工核准卡片（Approve / Reject）」**，顯示完整指令或 Unified Diff，必須由使用者點擊核准後才執行，並將結果回傳給 AI 繼續推理。

#### 3.4.5 對話管理與生產力功能
- 左側對話清單：新增對話、自動／手動命名、置頂、關鍵字搜尋、刪除，所有對話自動持久化於 `aistudio/.runtime/chats/`。
- 系統提示詞範本庫（System Prompt Presets）：內建「維運除錯專家」、「程式碼審查員」、「日誌／效能分析師」、「Shell 指令產生器」，並支援自訂。
- 對話操作：編輯重送（分支）、重新生成、單則複製、整段對話匯出為 Markdown / JSON。

---

### 3.5 相關協同與延伸功能模組

為了讓跨專案工作台達到「開箱即滿足 95% 開發維運痛點」的完整度，規劃以下高內聚延伸模組（可依設定檔開關）：

1. **通用即時日誌中心（Universal Live Log Tailer）**：
   - 泛化既有 SSE Log 串流器：除了設定檔宣告的服務日誌外，支援「從檔案管理器對任意 `.log`/`.txt` 檔案開啟即時 Tail」與「自訂追蹤路徑」。
   - 支援等級過濾（`ALL`/`ERROR`/`WARN`/`INFO`）、正規表達式篩選、關鍵字高亮、暫停捲動緩衝、雙來源並排對照（Split View）、下載原始檔與「傳送錯誤片段至 AI Chat」。
2. **唯讀 SQLite 檢視器與安全查詢台（Plugin）**：
   - 保留並強化既有 `mode=ro` 唯讀特性：自動掃描工作區內所有 `.db` / `.sqlite` / `.sqlite3` 檔案（支援自訂掃描目錄），除了瀏覽 Schema 與分頁搜尋外，新增**嚴格唯讀 SQL 查詢框**（僅允許 `SELECT` / `EXPLAIN` / `PRAGMA`，搭配 `mode=ro` + 執行逾時保護），並支援查詢結果匯出 CSV / JSON。
3. **本地 HTTP / API 快速探測器（Local API Prober，可選 Plugin）**：
   - 在雲端容器或遠端主機環境中，開發者經常需要測試本機 `127.0.0.1:<port>` 的健康端點或內部 API。提供極簡的請求建構器（Method / 本地目標埠號或設定白名單 URL / Headers / JSON Body），顯示狀態碼、耗時與格式化回應，並可一鍵匯出為 `curl` 指令。
4. **建置產物檢視器（Artifacts Plugin，可選）**：
   - 將既有 Maven JAR 掃描抽離為設定驅動的通用產物掃描器（透過 Glob 如 `**/target/*.jar`、`dist/**`、`build/*.whl`、`bin/*`），提供大小、修改時間、SHA-256 校驗、壓縮內容檢視與下載。
5. **全域命令面板（Command Palette，`Ctrl+K` / `Cmd+K`）**：
   - 跨所有分頁一鍵喚起，支援快速切換模組、模糊跳轉檔案、直接觸發指令範本、切換 AI 設定檔或搜尋歷史指令。

---

## 4. 安全架構、權限模型與稽核治理

由於工作台同時具備**指令執行、檔案讀寫、行程控制與自訂外部 URL 呼叫**能力，安全架構必須作為一等公民設計：

### 4.1 威脅模型與防禦對照表

| 威脅類型 | 潛在攻擊情境 | 強制防禦措施 |
|---|---|---|
| **未授權存取** | 開發環境連結外洩或容器埠號對外暴露 | 支援 `AISTUDIO_OPS_TOKEN` 強制驗證（建議對外部署時設為必填）；未設定時於頂部顯示「本機無認證模式」提示；實作登入失敗次數限流（Rate Limiting） |
| **Token 洩漏於 URL** | 既有實作透過 `?token=` 進行 SSE 與檔案下載，易留存於代理伺服器日誌或瀏覽器歷史 | **全面改用 `HttpOnly; SameSite=Strict; Path=/aistudio` Session Cookie**（絕不影響宿主原系統 Cookie）；若跨環境無法使用 Cookie，則改以 `POST /aistudio/api/auth/ticket` 換取 **30 秒單次性隨機 Ticket** 供下載／SSE 使用 |
| **CSRF / 跨站操控** | 惡意網頁誘導瀏覽器向原系統 `/aistudio/api/*` 發起指令或寫檔請求 | 所有非 GET/HEAD 請求嚴格驗證 `Origin` / `Referer` Same-Origin；加上自訂反 CSRF Header（`X-AiStudio-Requested-With`）或雙重提交 Token |
| **路徑穿越與 Symlink 逃逸** | 透過 `../../etc/passwd` 或工作區內惡意軟連結讀寫外部系統檔案 | 全部路徑經過 `realpathSync` 規範化並比對 Canonical Root 前綴；拒絕 Null Byte 與不合法字元；保護路徑黑名單雙重攔截 |
| **危險指令與容器崩潰** | 執行 `rm -rf /`、Fork Bomb、或誤殺 PID 1 / `server.mjs` | 三級指令策略（`readonly` / `standard` / `unrestricted`）、高危正則攔截、Protected PID Set、獨立 Process Group 隔離與記憶體/輸出上限 |
| **AI Proxy SSRF 攻擊** | 透過自訂 AI `baseUrl` 存取雲端 Metadata（`169.254.169.254`）或掃描內網服務 | DNS 解析後 IP 檢查、永久封鎖雲端 Metadata 與 Link-Local 網段、Localhost/RFC1918 明確開關、禁止跨網域自動 Redirect |
| **AI API Key 外洩** | XSS 或未授權檔案讀取竊取金鑰 | 伺服器端 AES-256-GCM 加密儲存（`0600` 權限）、金鑰為 Write-Only 永不回傳前端明文；出站上下文自動脫敏 |
| **前端 XSS 攻擊** | 指令輸出、檔案內容、檔名、Log 或 AI Markdown 內含惡意腳本 | 延續既有零 `innerHTML` 嚴格紀律：全站使用 `textContent` 與安全 DOM Builder，Markdown 轉譯採白名單 AST 節點建構，並設定嚴格 `Content-Security-Policy` 標頭 |

### 4.2 認證與三級權限模型（RBAC）

支援單一 Admin Token（簡易模式）或多 Token 角色分級（團隊共用模式，透過環境變數或設定檔指派）：

| 角色 | 系統監控／Log | 檔案管理 | 指令與行程 | AI Chat | 系統與金鑰設定 |
|---|---|---|---|---|---|
| **`viewer`** | 檢視指標、行程、Log | 僅唯讀瀏覽／下載／搜尋 | 僅檢視執行歷史 | 純對話與唯讀上下文 | 不可修改 |
| **`operator`** | 含宣告式服務啟停重啟 | 唯讀（或指定目錄可寫） | 執行 Preset 與一般指令、中止自己啟動的任務 | 含 `Read-Only Assist` | 不可修改全域安全設定 |
| **`admin`** | 完整監控與行程控制 | 完整讀寫、上傳、回收桶清理 | 完整 Shell、範本管理、排程、可選 PTY | 完整（含 `Supervised Agent` 與管理 AI Profile） | 完整控制與檢視稽核日誌 |

### 4.3 統一不可變稽核日誌（Audit Trail）
所有關鍵操作均以單行 JSON 寫入 `aistudio/.runtime/audit.jsonl`（自動依大小輪轉）：
- **記錄欄位**：`timestamp`、`eventId`、`actorRole`、`clientIp`、`action`（如 `cmd.exec`、`cmd.abort`、`file.write`、`file.delete`、`proc.kill`、`svc.restart`、`ai.profile.update`、`ai.tool.approve`）、`target`、`status`、`meta`（已自動脫敏）。
- 工作台「系統診斷／稽核」分頁提供即時檢索與匯出，便於團隊追溯維運變更。

---

## 5. REST API、網頁與 SSE 串流介面規格

所有網頁、靜態資源、REST API、SSE 與 WebSocket 端點**一律以 `/aistudio` 為根前綴**（與原系統共用同一 Port 時完全零路徑衝突）：
- 工作台首頁：`GET /aistudio`（重導向 `/aistudio/`）與 `GET /aistudio/`
- 前端靜態資源：`GET /aistudio/assets/*`
- API 與串流：`GET/POST/PUT/PATCH/DELETE /aistudio/api/*`
- 可選 PTY WebSocket：`WS /aistudio/ws/pty`

### 5.1 認證與系統中繼

| Method | Path | 說明 | 最低角色 |
|---|---|---|---|
| `GET` | `/aistudio/api/meta` | 取得專案名稱、掛附模式、啟用功能旗標、認證需求與目前角色 | Public（未認證僅回傳公開欄位） |
| `POST` | `/aistudio/api/auth/login` | 驗證 Token 並簽發 `Path=/aistudio; HttpOnly` Session Cookie | Public |
| `POST` | `/aistudio/api/auth/logout` | 清除 `/aistudio` Session Cookie | Any |
| `POST` | `/aistudio/api/auth/ticket` | 簽發 30 秒單次性短效 Ticket（供檔案下載使用） | `viewer` |
| `GET` | `/aistudio/api/audit` | 分頁查詢稽核日誌（支援依動作與關鍵字過濾） | `admin` |

### 5.2 系統監控、行程與服務管理

| Method | Path | 說明 | 最低角色 |
|---|---|---|---|
| `GET` | `/aistudio/api/monitor/snapshot` | 取得即時系統資源（含 cgroup）、磁碟、服務狀態與環境診斷摘要 | `viewer` |
| `GET` | `/aistudio/api/monitor/stream` | **SSE**：初次傳送歷史時序環形緩衝，後續定時推播即時指標 | `viewer` |
| `GET` | `/aistudio/api/monitor/processes` | 取得主機／容器行程清單（含受保護標記） | `viewer` |
| `POST` | `/aistudio/api/monitor/processes/:pid/signal` | 對指定非保護 PID 送出訊號（`SIGINT`/`SIGTERM`/`SIGKILL`） | `admin` |
| `GET` | `/aistudio/api/monitor/ports` | 取得目前監聽中的 TCP 埠號與對應行程 | `viewer` |
| `GET` | `/aistudio/api/monitor/env` | 取得工具鏈版本偵測與遮罩後的環境變數清單 | `operator` |
| `POST` | `/aistudio/api/services/:name/:action` | 執行宣告式服務控制（`start`/`stop`/`restart`） | `operator` |
| `POST` | `/aistudio/api/services/restart-all` | 依相依順序重啟所有宣告式服務 | `operator` |

### 5.3 指令執行、範本與排程

| Method | Path | 說明 | 最低角色 |
|---|---|---|---|
| `GET` | `/aistudio/api/runs` | 取得指令歷史清單、自動探索指令與 Preset 清單 | `viewer` |
| `POST` | `/aistudio/api/runs` | 啟動新指令或 Preset（支援 `cwd`、`env`、`timeoutMs`、`params`） | `operator` |
| `GET` | `/aistudio/api/runs/:id` | 取得單筆執行詳情（含摘要與輸出片段） | `viewer` |
| `GET` | `/aistudio/api/runs/:id/stream` | **SSE**：即時串流標準輸出／錯誤與結束狀態 | `viewer` |
| `GET` | `/aistudio/api/runs/:id/log` | 分段讀取或下載完整溢寫日誌檔 | `viewer` |
| `POST` | `/aistudio/api/runs/:id/stdin` | 向執行中指令注入標準輸入文字 | `operator` |
| `POST` | `/aistudio/api/runs/:id/abort` | 中止執行中指令群組（`SIGINT`/`SIGTERM`/`SIGKILL`） | `operator` |
| `GET/POST/PUT/DELETE` | `/aistudio/api/snippets` | 使用者自訂指令範本與多步驟 Pipeline CRUD | `operator` |
| `GET/POST/PUT/DELETE` | `/aistudio/api/schedules` | 輕量背景排程管理與手動觸發 | `admin` |
| `WS` | `/aistudio/ws/pty` | （可選）互動式 PTY 終端機雙向通道（支援 `resize`） | `admin` |

### 5.4 工作區檔案管理

| Method | Path | 說明 | 最低角色 |
|---|---|---|---|
| `GET` | `/aistudio/api/files/list` | 列出目錄內容（含權限、大小、時間、`ignored` 與 Git 狀態） | `viewer` |
| `GET` | `/aistudio/api/files/read` | 讀取檔案內容、二進位探測、行數分段與 `etag` | `viewer` |
| `GET` | `/aistudio/api/files/raw` | 串流原始媒體檔（支援 HTTP `Range` 供圖片／PDF／影音預覽） | `viewer` |
| `PUT` | `/aistudio/api/files/write` | 儲存文字檔（強制校驗 `expectedEtag` 防並發覆寫） | `admin` |
| `POST` | `/aistudio/api/files/mkdir` | 建立新目錄 | `admin` |
| `POST` | `/aistudio/api/files/touch` | 建立空檔案或指定初始內容檔案 | `admin` |
| `POST` | `/aistudio/api/files/rename` | 重新命名或移動檔案／目錄 | `admin` |
| `POST` | `/aistudio/api/files/copy` | 複製檔案／目錄 | `admin` |
| `DELETE` | `/aistudio/api/files/delete` | 軟刪除移入 `.runtime/trash/`（支援 `permanent=true` 永久刪除） | `admin` |
| `GET/POST/DELETE` | `/aistudio/api/files/trash` | 檢視回收桶清單、一鍵還原、或清空回收桶 | `admin` |
| `POST` | `/aistudio/api/files/upload` | 串流上傳單檔或多檔至指定目錄 | `admin` |
| `GET/POST` | `/aistudio/api/files/download` | 單檔串流下載或多路徑批次打包 ZIP 下載 | `viewer` |
| `GET` | `/aistudio/api/files/search` | 全域檔名模糊搜尋或全文內容檢索（`mode=name\|grep`） | `viewer` |
| `GET` | `/aistudio/api/files/archive` | 檢視壓縮檔（ZIP/TAR/JAR）內部條目與 SHA-256 | `viewer` |
| `GET` | `/aistudio/api/files/git-diff` | 取得單一檔案之 `git diff` 與最近變更歷史（僅 `.git` 存在時） | `viewer` |

### 5.5 AI Chat 與供應商設定

| Method | Path | 說明 | 最低角色 |
|---|---|---|---|
| `GET/POST/PUT/DELETE` | `/aistudio/api/ai/profiles` | 管理 AI 供應商連線設定檔（回傳時 `apiKey` 一律遮罩） | `admin`（`GET` 為 `viewer`） |
| `POST` | `/aistudio/api/ai/profiles/:id/test` | 測試指定設定檔連線與可用性（亦支援未存檔草稿即時測試） | `operator` |
| `POST` | `/aistudio/api/ai/profiles/:id/models` | 透過後端代理向目標 `baseUrl` 拉取可用模型清單 | `operator` |
| `GET/POST/PATCH/DELETE` | `/aistudio/api/ai/conversations` | 多對話管理（清單、建立、更名、置頂、刪除、匯出） | `viewer` |
| `POST` | `/aistudio/api/ai/chat/stream` | **SSE**：發送訊息並即時串流回覆（支援上下文附件、脫敏、工具模式與 Session 臨時 Key） | `viewer` |
| `POST` | `/aistudio/api/ai/chat/:runId/abort` | 立即中止進行中的 LLM 生成請求 | `viewer` |
| `POST` | `/aistudio/api/ai/chat/:runId/approve` | 核准或拒絕 `Supervised Agent` 提出的指令執行／檔案修改請求 | `admin` |

### 5.6 協同工具（Logs / SQLite / Local Prober）

| Method | Path | 說明 | 最低角色 |
|---|---|---|---|
| `GET` | `/aistudio/api/logs/sources` | 列出已宣告服務日誌與最近開啟的日誌檔案來源 | `viewer` |
| `GET` | `/aistudio/api/logs/stream` | **SSE**：即時追蹤指定服務或任意合法路徑日誌檔 | `viewer` |
| `GET` | `/aistudio/api/sqlite/dbs` | 掃描工作區內 SQLite 資料庫檔案 | `viewer` |
| `GET` | `/aistudio/api/sqlite/tables` | 取得唯讀資料表與 Schema 清單 | `viewer` |
| `POST` | `/aistudio/api/sqlite/query` | 執行嚴格唯讀 SQL 查詢（`mode=ro`、僅限 `SELECT`、筆數與逾時限制） | `viewer` |
| `POST` | `/aistudio/api/prober/request` | 針對本機回環服務發起 HTTP 探測請求（禁止出站 SSRF） | `operator` |

### 5.7 統一錯誤回應格式
所有非 2xx 回應皆遵循一致 JSON 結構，方便前端統一 Toast 與錯誤處理：
```json
{
  "error": {
    "code": "FILE_CONFLICT",
    "message": "檔案在開啟後已被外部修改，請先比對差異再儲存",
    "details": { "currentEtag": "sha256:...", "mtimeIso": "..." },
    "requestId": "req_9f2a1c"
  }
}
```

---

## 6. 前端資訊架構、模組連動與 UI/UX 規範

### 6.1 導覽架構與空間佈局
延續現有 Ox Dark Engineering Console 的高資訊密度、低視覺干擾美學，並升級為可收合側邊欄 + 頂部全域列 + 可拖拉分割視窗：

- **左側導覽列（5 大主模組 + 1 協同工具區）**：
  1. **系統監控（Monitor）**：KPI 卡片與 Sparkline、即時趨勢圖、宣告式服務表、行程與監聽埠號管理。
  2. **指令中心（Commands）**：快捷／探索指令列、範本與 Pipeline、指令終端與串流輸出、執行歷史、排程任務、（可選）互動 PTY 分頁。
  3. **檔案管理（Files）**：左側檔案樹與快速跳轉、多檔案分頁編輯／預覽器、Inline Diff、全域搜尋抽屜、回收桶。
  4. **AI Chat（Assistant）**：左側對話清單、中央串流對話與上下文標籤列、右側／彈出式連線 Profile 設定（API Key / Base URL / Model / 安全模式切換）。
  5. **即時日誌（Logs）**：多來源 SSE 串流、等級／正則過濾、並排檢視。
  6. **工具與診斷（Tools）**：SQLite 唯讀查詢、壓縮／建置產物、本地 API 探測、環境診斷、稽核日誌。
- **頂部全域狀態列（Top Bar）**：
  - 專案名稱與掛附模式標示（`In-Process` / `UDS` / `Front-Proxy` / `Standalone` + `RO` / `RW` 狀態）與「返回原系統 `/`」快捷連結
  - 全域命令面板按鈕（`Ctrl+K`）
  - 迷你即時指標摘要（CPU / Mem / Active Runs）
  - 主題切換（Dark Engineering / Light Daylight）與帳號／鎖定狀態按鈕

### 6.2 跨模組連動工作流（Workspace Context Bus）
透過 `ui/lib/store.js` 的跨模組事件匯流排，打通各模組間的日常工程動線：

```text
[指令執行失敗] ──(一鍵診斷)──▶ [AI Chat 自動附帶 Command + ExitCode + Tail Output]
                                              │
                                    (AI 產出修復步驟與指令)
                                              ▼
[檔案編輯器 Diff 預覽套用] ◀──(開啟對比)──┤├──(填入指令台)──▶ [指令台驗證重跑]
         ▲
         │ (點擊路徑跳轉 / @檔案引用)
[即時 Log 錯誤行 / 系統監控異常行程] ──(送往 AI 分析)──▶ [AI Chat]
```

- **從檔案管理器出發**：右鍵或工具列可「附加至 AI Chat」、「在指令台開啟此目錄（切換 CWD）」、「於即時日誌開啟 Tail」。
- **從系統監控出發**：點擊異常行程可「查看對應 Log」或「將主機快照送往 AI 排查」。
- **從 AI Chat 出發**：點擊回覆中的檔案路徑直接跳轉檔案管理器定位該行；點擊 Shell 區塊直接填入指令台待命。

### 6.3 前端工程品質與無障礙規範
- **零外部 CDN 依賴**：字體使用系統等寬與無襯線優雅降級堆疊（必要時本地提供），不載入任何外部第三方 Script，確保內網與離線環境 100% 正常渲染。
- **效能與記憶體保護**：終端機與 Log 檢視器採用行數上限滑動視窗（如 3,000 行）與 `DocumentFragment` 批次掛載，避免高頻輸出造成瀏覽器卡頓。
- **鍵盤優先與無障礙**：支援 `Ctrl+K` 命令面板、`Ctrl+P` 檔名快搜、`Ctrl+S` 存檔、`Up/Down` 指令歷史瀏覽、`Escape` 關閉彈窗，以及完整的 ARIA 標籤與焦點管理。

---

## 7. 跨專案導入規範與既有專案平滑遷移策略

### 7.1 如何在任意專案免另開 Port 掛附 `/aistudio`（實戰接法）

將 `aistudio/` 目錄複製（或以 `git submodule` 掛入）目標專案根目錄後，依宿主技術棧擇一掛附，即可在**原系統既有 Port 的 `/aistudio` 網址**直接開啟工作台：

#### 接法 A：Node.js / Express / Fastify / Vite 專案（同進程掛載，0 新增 Port、0 新增行程）
```js
// 1) Express / Connect / 原生 http.Server
import { createAiStudioExpressMiddleware } from './aistudio/index.mjs';
app.use('/aistudio', createAiStudioExpressMiddleware()); // 直接共用原系統 Port，不另開 Port

// 2) 原生 node:http 掛附（含可選 PTY WebSocket）
import { attachToHttpServer } from './aistudio/index.mjs';
attachToHttpServer(existingHttpServer, { basePath: '/aistudio' });

// 3) Vite Dev Server（vite.config.ts）
import { createAiStudioVitePlugin } from './aistudio/index.mjs';
export default { plugins: [createAiStudioVitePlugin()] }; // 直接掛於 Vite 原本埠號 /aistudio
```

#### 接法 B：已有 Nginx / Caddy / Gateway 的專案（Unix Domain Socket，0 新增 TCP Port）
```bash
# 以 Unix Domain Socket 啟動（完全不佔用任何 TCP 埠號）
AISTUDIO_LISTEN=unix:aistudio/.runtime/aistudio.sock node aistudio/server.mjs
```
在原系統既有 Nginx（例如監聽 `:80` / `:443` / `:8080`）加入一段路由即可：
```nginx
location /aistudio/ {
    proxy_pass http://unix:/path/to/project/aistudio/.runtime/aistudio.sock:;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_buffering off;       # 確保 SSE 串流即時輸出
    proxy_read_timeout 3600s;
}
location = /aistudio { return 302 /aistudio/; }
```

#### 接法 C：Java / Python / Go / 單埠容器專案（前置單埠整合代理，維持原本對外唯一 Port）
在 `aistudio/aistudio.config.json` 設定 `mode: "front-proxy"`，讓 `aistudio/server.mjs` 直接監聽原系統對外 Port（例如 `:8080` 或 `:3000`），原系統退回本機迴環埠（例如 `127.0.0.1:18080`）：
- 存取 `http://<host>:<原系統Port>/` → 透明代理至原系統，行為與原本 100% 一致
- 存取 `http://<host>:<原系統Port>/aistudio` → 進入 AI Studio 通用工作台

#### 接法 D：單純除錯／無宿主系統時（可選 Standalone）
```bash
AISTUDIO_WORKSPACE=/path/to/any-project AISTUDIO_LISTEN=0.0.0.0:3090 node aistudio/server.mjs
# 瀏覽 http://localhost:3090/aistudio/（根路徑 / 自動導向 /aistudio/）
```

### 7.2 多技術棧掛附選型速查

- **Node.js / Express / Fastify / Vite / Next.js**：優先採**接法 A（同進程掛載）**，完全零額外 Port 與零額外行程，並自動讀取 `package.json` 的 `scripts` 作為快捷指令。
- **Java / Spring Boot / Python FastAPI / Go / Rust（無外部 Nginx）**：採**接法 C（單埠前置整合代理）**，對外維持原本單一 Port，同時享有服務啟停重啟與健康探測管理。
- **已有 Nginx / Caddy / K8s Ingress / Spring Cloud Gateway**：採**接法 B（Unix Domain Socket 零 TCP 埠掛接）**，完全不更動宿主啟動流程且不佔用任何新 TCP Port。
- **純 Linux 伺服器／Docker 維運**：可採接法 B 或 D，將 `AISTUDIO_WORKSPACE` 指向目標維運目錄作為輕量級 Web 維運與 AI 除錯中樞。

### 7.3 從既有 MyHello Seata `aistudio/` 平滑遷移策略

為確保本專案現有運作不受影響，遷移採**完全向下相容設計**：
1. 既有三個 Spring Boot 服務（`mock-server :8091`、`transfer-app :8081`、`reconciliation-app :8090`）、Maven 快捷指令、反向代理規則（`/`、`/_mock`、`/_mock/proxy/*`、`/Omni/`）全部**宣告式抽離至本專案專屬的 `aistudio/aistudio.config.json`**（維持 Port `3000` 單埠對外）。
2. 新版統一主入口改為 `/aistudio`（網頁 `/aistudio/`、API `/aistudio/api/*`），同時在設定檔啟用 `legacyAliases: ["/__ops"]` 提供舊連結自動 302 導向 `/aistudio/`，確保既有文件與操作習慣無縫銜接。
3. 保留 `package.json` 的 `"dev": "node aistudio/server.mjs"` 與既有 `aistudio/tests/target-resolver.test.mjs`。

---

## 8. 分階段建置路線圖、測試策略與驗收標準

### 8.1 分階段建置路線圖（Phased Implementation Roadmap）

| 階段 | 目標與核心交付項目 | 關鍵驗收里程碑 |
|---|---|---|
| **Phase 0：通用核心、`/aistudio` 命名空間與零新 Port 掛附底座** | 建立 `index.mjs`（同進程 Middleware / `attachToHttpServer`）、`server.mjs`（支援 TCP / Unix Domain Socket / Front-Proxy）、`config-loader.mjs`（含自動偵測）、`core/auth.mjs`（`Path=/aistudio` HttpOnly Session + Ticket + RBAC）、`core/audit.mjs`、`core/storage.mjs`；將 MyHello Seata 設定抽離至 `aistudio.config.json` | 1. 在既有 Express / `http.Server` 同 Port 掛載 `/aistudio`，原系統 `/` 與 `/api/*` 零衝突、不開新 Port<br>2. 支援 Unix Socket 模式啟動（`ss -tlnp` 零新增 TCP 埠）<br>3. 在 MyHello Seata 專案下單埠 `:3000` 完整相容既有微服務代理，並透過 `/aistudio` 進入工作台 |
| **Phase 1：系統監控全面升級** | 實作 `monitor-service.mjs`（cgroup v1/v2 感知、時序環形緩衝、`/aistudio/api/monitor/stream` SSE 推播、行程清單、Protected PID 控制、Port Inspector、環境診斷）與前端 `charts.js` + `monitor-view.js` | 1. 容器內正確辨識 cgroup 記憶體上限<br>2. 即時趨勢圖穩定更新無記憶體洩漏<br>3. 嘗試終止 PID 1 或宿主／server 自身 PID 回傳 `403` |
| **Phase 2：指令執行與任務管理升級** | 重構 `runner-service.mjs`（持久化歷史、Disk Spill 防 OOM、stdin 注入、參數化範本、多步驟 Pipeline、輕量排程、插件式摘要解析器、三級安全策略）與 `runner-view.js` | 1. 輸出 > 5 MB 不會導致 OOM 且可下載完整日誌<br>2. 重啟工作台後歷史與自訂範本仍完整保留<br>3. 危險指令正確攔截並寫入稽核日誌 |
| **Phase 3：完整檔案管理與線上編輯器** | 實作 `files-service.mjs`（`realpathSync` 沙箱、CRUD、ETag 樂觀鎖、軟刪除回收桶、串流上傳、ZIP 下載、全域檔名／全文搜尋、壓縮檔與大檔分頁）與 `git-service.mjs`、`files-view.js` | 1. Symlink 逃逸與路徑穿越單元測試 100% 攔截<br>2. 並發修改觸發 `409 Conflict` 與 Diff 提示<br>3. 刪除檔案可由回收桶完整還原 |
| **Phase 4：AI Chat 工程助手與跨模組連動** | 實作 `core/ssrf-guard.mjs`、`ai-service.mjs`（OpenAI / Gemini / Anthropic 轉接、`/aistudio/api/ai/chat/stream` 串流歸一化、金鑰雙模式、自動脫敏、可選 Human-in-the-Loop 工具呼叫）、`markdown-safe.js`、`ai-chat-view.js` 與跨模組 Context Bus | 1. 可成功設定自訂 URL + API Key 並通過 OpenAI 相容端點與 Gemini 串流對話<br>2. 指向 `169.254.169.254` 之請求 100% 遭到 SSRF 攔截<br>3. 指令失敗一鍵送往 AI Chat 並自動脫敏敏感欄位 |
| **Phase 5：延伸模組、文件與跨專案掛附驗證** | 泛化通用 Log Tailer、SQLite 唯讀查詢台、本地 API 探測器、全域命令面板（`Ctrl+K`）、完整單元／整合／瀏覽器 E2E 測試與跨專案導入手冊 | 1. 實測同進程掛附（Node）、UDS 掛附（Nginx）與單埠代理（Java/Python）皆免額外開 Port 且全部網址一致位於 `/aistudio/*`<br>2. 全套自動化測試與瀏覽器無 Console Error 驗證通過 |

### 8.2 自動化測試與品質驗證策略

1. **後端單元與安全測試（使用 Node.js 內建 `node:test`，零外部相依）**：
   - **沙箱安全測試**：驗證 `../`、URL 編碼穿越、Null Byte、指向 `/etc/passwd` 的 Symlink、唯讀模式寫入拒絕、受保護路徑寫入拒絕。
   - **指令安全與穩健性測試**：驗證危險指令黑名單、受保護 PID 保護、CWD Sentinel 跨 chunk 邊界切割、超長輸出 Disk Spill、行程群組強制終止無孤兒行程。
   - **AI 轉接與 SSRF 測試**：以本機 Mock HTTP Server 模擬 OpenAI / Gemini / Anthropic SSE 串流回應（含斷線、401、429、Thinking Token），並驗證所有 Metadata IP 與非法協定均被 SSRF Guard 拒絕。
   - **監控與認證測試**：模擬 cgroup v1/v2 檔案解析、Timing-Safe Token 比對、Session Cookie、30 秒單次性 Ticket 失效驗證與 RBAC 權限阻斷。
2. **端到端整合與真實瀏覽器驗證（Playwright）**：
   - 桌面（1440×900）與行動裝置（390×844）版面檢核：無水平溢位、側邊欄收合正常、文字對比達標。
   - 完整操作流驗證：系統監控 SSE 連線 → 執行指令並中止 → 建立／編輯／Diff／軟刪除／還原檔案 → 設定 Mock LLM Base URL 與 Key 並完成串流問答與一鍵上下文附加 → 確認全程零 Console Error 與零 Uncaught Exception。

### 8.3 風險控管與緩解對策（Risk Register）

| 風險項目 | 影響程度 | 緩解對策 |
|---|---|---|
| **不同作業系統指令差異（Linux vs macOS vs Alpine 容器）** | 中 | 盡量使用 Node.js 原生 API（`fs.statfsSync`、`os.*`、`node:crypto`）；對外部指令（`ps`、`ss`、`rg`、`zip`）實作「能力探測 + 優雅降級」並在 UI 友善提示缺少工具 |
| **原生 `node-pty` 在不同 Node 版本與環境編譯失敗** | 高 | 將核心指令台建立於零原生相依的結構化執行器（含 `stdin` 注入）；PTY 列為**純可選功能**，並提供 `python3 pty` 零編譯備援，確保核心 100% 不受原生套件拖累 |
| **AI 供應商 API 格式演進或私有閘道客製標頭差異** | 中 | 透過 `extraHeaders`、可編輯 Base URL 與模組化 Adapter 介面（`openai-compatible` / `gemini` / `anthropic`）隔離變動；提供詳細的「連線測試診斷輸出」快速排查 |
| **大型工作區（數十萬檔案）導致搜尋或樹狀載入變慢** | 中 | 檔案樹採「逐層懶載入（Lazy Load）」；搜尋優先調用 `rg` 並預設排除 `.git`/`node_modules`/`target` 等目錄，且對單次搜尋設逾時與筆數上限 |
| **網頁端操作權限過大導致誤操作** | 高 | 檔案預設軟刪除可還原、存檔具 ETag 衝突保護、高危指令強制二次確認、AI 工具呼叫預設為純對話且任何寫入／執行皆需人工核准、全程留存稽核日誌 |

---

> **後續啟動建議**：當確認本計畫書的模組範圍與優先順序後，即可依 **Phase 0 → Phase 4** 順序逐步實作，每一階段皆可獨立交付、通過 `node:test` 與瀏覽器實測驗證，確保跨專案通用性與企業級安全品質同時到位。
