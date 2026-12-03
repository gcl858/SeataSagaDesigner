# AI Studio Universal Ops Workbench — 跨專案整合安裝設定手冊

> **適用對象**：Java（Spring Boot / Maven / Gradle）、.NET（ASP.NET Core / C#）、Python（FastAPI / Django / Flask）、Node.js（Next.js / Express / Fastify / NestJS）專案  
> **目標目錄**：`aistudio/`（嚴格集中隔離，零污染宿主業務程式）  
> **統一入口命名空間**：`/aistudio`（主頁 `/aistudio`、REST/SSE API `/aistudio/api/*`）

---

## 目錄

1. [整合架構總覽與模式選擇](#1-整合架構總覽與模式選擇)
2. [獨立啟動器與環境相依需求](#2-獨立啟動器與環境相依需求)
3. [核心環境變數與 `aistudio.config.json` 設定詳解](#3-核心環境變數與-aistudioconfigjson-設定詳解)
4. [Node.js 專案整合指南（Next.js 原生掛載 & Express/Fastify/NestJS）](#4-nodejs-專案整合指南)
5. [Java 專案整合指南（Spring Boot / Maven / Gradle）](#5-java-專案整合指南)
6. [.NET 專案整合指南（ASP.NET Core / YARP 反向代理）](#6-net-專案整合指南)
7. [Python 專案整合指南（FastAPI / Django / Flask）](#7-python-專案整合指南)
8. [生產環境安全強化與 SSE 長連線調校清單](#8-生產環境安全強化與-sse-長連線調校清單)
9. [整合驗證步驟與常見問題排查（FAQ）](#9-整合驗證步驟與常見問題排查)

---

## 1. 整合架構總覽與模式選擇

本工作台的所有核心程式碼、API 端點、前端元件與執行期資料（`.runtime/`）皆封裝於 `aistudio/` 目錄內。依宿主專案的技術棧不同，提供兩種 **「免額外對外開 Port」** 的整合模式：

| 整合模式 | 適用技術棧 | 運作方式 | 優勢 |
|---|---|---|---|
| **模式 A：同進程原生掛載**<br>（In-Process Mount） | **Next.js 15+ (App Router)** | 將 `aistudio/` 與 2 個單行橋接檔 `app/aistudio/*` 放入既有 Next.js 專案，由同一個 Node.js 進程直接服務 | 零額外進程、零反代設定、共用 Port 3000 |
| **模式 B：Sidecar + 同埠反向代理**<br>（Sidecar Reverse Proxy） | **Java / .NET / Python / Express / Fastify / NestJS** | 本工作台作為獨立 Sidecar 監聽 `127.0.0.1:3100`（不對外開放），透過 `AISTUDIO_WORKSPACE` 指向目標專案目錄；由宿主既有的 Gateway（Nginx / Caddy / YARP / Spring Gateway / Express Proxy）將 `/aistudio` 流量轉發至內部 `127.0.0.1:3100` | 原專案零語言耦合、不需新增防火牆 Port、Java/.NET/Python 崩潰時維運工作台仍可查看日誌與行程 |

### Sidecar 模式架構示意圖（Java / .NET / Python / 非 Next.js Node）

```text
使用者瀏覽器
   │  存取單一既有對外埠號（例如 :8080 / :5000 / :8000 / :443）
   ▼
┌────────────────────────────────────────────────────────────────────┐
│  前置入口 / 宿主閘道（Nginx / Caddy / YARP / Spring GW / FastAPI）│
│  • /aistudio, /aistudio/*, /_next/*  ──▶ 轉發至 127.0.0.1:3100     │
│  • 其他所有業務路由 (/, /api/*, ...) ──▶ 宿主原專案服務處理        │
└──────────────┬───────────────────────────────────┬─────────────────┘
               │ (內部 Loopback HTTP / SSE)         │
               ▼                                   ▼
┌──────────────────────────────┐     ┌───────────────────────────────┐
│  AI Studio Ops Sidecar       │     │  宿主業務應用程式              │
│  監聽 127.0.0.1:3100         │     │  Java / .NET / Python / Node  │
│  AISTUDIO_WORKSPACE=/repo    │     └───────────────┬───────────────┘
└──────────────┬───────────────┘                     │
               │       共用同一個專案工作目錄 / Volume │
               └──────────────▶  /workspace (目標專案原始碼與日誌)
```

> **關鍵觀念**：`aistudio/lib/config.ts` 會讀取 `process.env.AISTUDIO_WORKSPACE`（未設定時預設為 `process.cwd()`）。因此當 Sidecar 與目標專案分開目錄或分開容器部署時，只要將 `AISTUDIO_WORKSPACE` 指向目標專案根目錄，系統監控、指令執行、檔案管理、日誌追蹤與 AI Chat 上下文就會自動對準該目標專案！

---

## 2. 獨立啟動器與環境相依需求

### 2.1 系統環境需求

- **Node.js**：`>= 20.x LTS`（建議 `v20` 或 `v22`）
- **套件管理器**：`npm`、`pnpm` 或 `yarn`
- **建議系統工具**（供監控與搜尋發揮完整能力，缺少時會自動優雅降級）：
  - `git`（檔案 Git 狀態與 Diff 比對）
  - `rg` (ripgrep)（高速全域程式碼搜尋，未安裝時會自動降級使用工作區遍歷）
  - `ss` 或 `lsof`（監聽埠號偵測）
  - `sqlite3`（若需使用「工具與診斷」中的唯讀 SQLite 查詢器）

### 2.2 本專案必要檔案清單

#### 若使用「模式 B（Sidecar 獨立執行環境，Java/.NET/Python/Node 通用）」
建議將工作台複製到目標專案內的獨立子目錄（例如 `ops-workbench/` 或與原專案平行的 `/opt/aistudio-ops/`），保留以下完整執行框架：

```text
ops-workbench/                      # 獨立 Sidecar 工作台啟動目錄
├── aistudio/                       # ★ 完整複製本專案的 aistudio/ 目錄
├── app/
│   ├── layout.tsx                  # Next.js Root Layout
│   ├── globals.css                 # Tailwind v4 全域樣式 (@import "tailwindcss";)
│   ├── page.tsx                    # 根路由（可選擇保留或導向 /aistudio）
│   └── aistudio/
│       ├── page.tsx                # export { default } from '@/aistudio/app/page';
│       └── api/[[...slug]]/route.ts# export { dynamic, GET, POST, PUT, PATCH, DELETE } from '@/aistudio/app/api/router';
├── next.config.ts
├── postcss.config.mjs
├── tsconfig.json
└── package.json
```

#### 核心相依套件（`package.json`）

```json
{
  "dependencies": {
    "clsx": "^2.1.1",
    "lucide-react": "^0.553.0",
    "motion": "^12.23.24",
    "next": "^15.4.9",
    "react": "^19.2.1",
    "react-dom": "^19.2.1",
    "recharts": "^3.11.3",
    "tailwind-merge": "^3.3.1",
    "zod": "^4.6.7"
  },
  "devDependencies": {
    "@tailwindcss/postcss": "4.1.11",
    "@tailwindcss/typography": "^0.5.19",
    "@types/node": "^20",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "tailwindcss": "4.1.11",
    "tw-animate-css": "^1.4.0",
    "typescript": "5.9.3"
  }
}
```

### 2.3 初始化並建置 Sidecar（模式 B 共通前置步驟）

```bash
# 1. 進入工作台目錄（假設放置於目標專案旁的 ops-workbench/）
cd ops-workbench

# 2. 安裝相依套件並進行生產建置
npm install
npm run build

# 3. 驗證核心安全與背景 AI 單元測試是否全數通過
npx --yes tsx --test aistudio/lib/*.test.ts

# 4. 以獨立內部埠 3100 啟動，並指向目標專案根目錄
AISTUDIO_WORKSPACE=/path/to/your-target-project \
AISTUDIO_OPS_TOKEN="your-strong-admin-token" \
AISTUDIO_VAULT_KEY="your-32-char-persistent-secret" \
PORT=3100 HOSTNAME=127.0.0.1 npm run start -- -p 3100 -H 127.0.0.1
```

> **重要路徑隔離提醒**：請勿將 Sidecar 的 `package.json` 直接覆蓋到原本 Node.js 專案的根目錄，應讓 Sidecar 位於 `ops-workbench/`（或獨立容器），除非宿主本身就是 Next.js 15+ App Router 專案（見第 4.1 節）。

---

## 3. 核心環境變數與 `aistudio.config.json` 設定詳解

### 3.1 環境變數一覽表

| 環境變數 | 必填 | 預設值 | 用途說明 |
|---|---|---|---|
| `AISTUDIO_WORKSPACE` | 跨專案必設 | `process.cwd()` | 指定工作台「檔案管理、指令工作目錄、技術棧自動偵測」所對應的目標專案根路徑 |
| `AISTUDIO_OPS_TOKEN` | 生產強烈建議 | （未設則為本機免驗證模式） | **Admin 等級**存取權杖。設定後即強制啟用安全認證，所有請求皆須驗證 |
| `AISTUDIO_OPERATOR_TOKEN` | 選用 | — | **Operator 等級**存取權杖（可執行標準指令與管理行程，不可改寫系統高權設定） |
| `AISTUDIO_VIEWER_TOKEN` | 選用 | — | **Viewer 等級**唯讀存取權杖（僅可檢視監控、日誌與唯讀查詢） |
| `AISTUDIO_VAULT_KEY` | 生產強烈建議 | 進程隨機金鑰（重啟即失效） | 用於 `AES-256-GCM` 加密儲存 AI Chat API Keys（`aistudio/.runtime/ai-profiles.enc.json`）的持久主金鑰 |
| `AISTUDIO_COMMAND_POLICY` | 選用 | `standard` | 指令安全策略：`readonly`（僅允許唯讀指令）、`standard`（阻擋高危並要求二次確認）、`unrestricted`（不建議於公開環境使用） |
| `AISTUDIO_FILES_MODE` | 選用 | `rw` | 檔案沙箱權限：`rw`（可編輯、建立、刪除至資源回收桶）或 `ro`（全域唯讀） |
| `AISTUDIO_ALLOW_LOCAL_AI` | 選用 | `true` | 是否允許 AI Chat 連線內網／本機 LLM（如 `127.0.0.1:11434` Ollama 或內網 vLLM）。雲端 Metadata IP（`169.254.169.254` 等）不論此設定皆**永久封鎖** |
| `GEMINI_API_KEY` | 選用 | — | 若設定，AI Chat 內建「Google Gemini API」設定檔會自動將此伺服器端金鑰作為預設憑證（不會外洩至前端） |
| `PORT` / `HOSTNAME` | 選用 | `3000` / `0.0.0.0` | Next.js 監聽埠號與位址；Sidecar 模式強烈建議設為 `HOSTNAME=127.0.0.1`、`PORT=3100` |

### 3.2 建立 `aistudio/aistudio.config.json`（專案客製設定）

工作台會在 `AISTUDIO_WORKSPACE`（或執行目錄）下尋找 `aistudio/aistudio.config.json` 與本機覆寫檔 `aistudio/aistudio.config.local.json`，支援 `${ENV_VAR:-default}` 環境變數插值語法。

> **注意**：若使用 Sidecar 模式（`AISTUDIO_WORKSPACE` 指向目標專案），設定檔路徑應放在 **`$AISTUDIO_WORKSPACE/aistudio/aistudio.config.json`**（同時執行期紀錄也會生成於 `$AISTUDIO_WORKSPACE/aistudio/.runtime/`，建議在目標專案 `.gitignore` 加入 `aistudio/.runtime/` 與 `aistudio/aistudio.config.local.json`）。

範例模板：

```json
{
  "projectName": "${APP_NAME:-My Target Project}",
  "mode": "front-proxy",
  "server": {
    "basePath": "/aistudio",
    "legacyAliases": ["/__ops"],
    "trustProxy": true
  },
  "security": {
    "authMode": "required-token",
    "commandPolicy": "standard",
    "filesMode": "rw",
    "allowLocalAiEndpoints": true,
    "enablePty": false
  },
  "workspace": {
    "root": ".",
    "extraAllowedRoots": [],
    "protectedWritePaths": [
      ".git/objects/**",
      ".git/refs/**",
      "aistudio/.runtime/**",
      ".env.production"
    ],
    "quickJumps": ["", "src", "logs", "aistudio"]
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
    "presets": []
  },
  "ai": {
    "defaultRedaction": true,
    "maxContextBytes": 204800,
    "enableToolCalling": true,
    "toolApprovalPolicy": "write-and-exec"
  },
  "services": []
}
```

### 3.3 反向代理必知：`/_next/*` 靜態資源路徑轉發規則

本工作台的 UI 入口位於 `/aistudio`，API 位於 `/aistudio/api/*`，而 Next.js 編譯後的 JS/CSS 靜態區塊預設位於 `/_next/*`。

因此當您使用 **Java / .NET / Python / Express** 作為前置入口代理時，請遵循以下二選一規則：

1. **方案 1（推薦，最無痛）**：在前端閘道 / Nginx / YARP 同時轉發 `/aistudio`（含子路徑）與 `/_next/` 至 `http://127.0.0.1:3100`。
   - 適用於所有非 Next.js 專案（Java、.NET、Python、Express 等），因為宿主不會佔用 `/_next/`！
2. **方案 2（若宿主自身也有 `/_next/` 或要求嚴格只放行 `/aistudio` 單一前綴）**：
   - 在 Sidecar 的 `next.config.ts` 中加入 `assetPrefix: '/aistudio'`，並在代理層將 `/aistudio/_next/*` Rewrite 為 `/_next/*` 轉給 Sidecar，或直接將 Sidecar 視為同進程 Next.js 專案整合。

---

## 4. Node.js 專案整合指南

Node.js 專案依架構分為「Next.js 15+ App Router 原生專案」與「Express / Fastify / NestJS 後端專案」兩種情境。

### 4.1 情境 A：既有 Next.js 15+（App Router）專案 — 零額外進程、同進程掛載

這是侵入度最低、體驗最佳的整合方式，**不需額外起第二個進程或反代**：

#### 步驟 1：複製檔案到目標 Next.js 專案

將本專案的兩個核心資料夾複製至目標 Next.js 專案根目錄：
1. 完整複製 `aistudio/` → `<目標專案>/aistudio/`
2. 建立以下兩個 1 行橋接檔於 `<目標專案>/app/aistudio/`（若目標專案使用 `src/app/`，則放於 `src/app/aistudio/`）：

```ts
// app/aistudio/page.tsx
export { default } from '@/aistudio/app/page';
```

```ts
// app/aistudio/api/[[...slug]]/route.ts
export { dynamic, GET, POST, PUT, PATCH, DELETE } from '@/aistudio/app/api/router';
```

#### 步驟 2：檢查路徑別名（`tsconfig.json`）

確認目標專案 `tsconfig.json` 包含 `@/*` 對應專案根目錄（若目標專案使用 `src/`，請將 `@/aistudio/*` 顯式加入 `paths`）：

```json
{
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["./*"],
      "@/aistudio/*": ["./aistudio/*"]
    }
  }
}
```

#### 步驟 3：安裝必要相依套件並更新 `next.config.ts`

```bash
npm install lucide-react motion recharts zod clsx tailwind-merge
```

確認目標專案的 `next.config.ts` 包含 `transpilePackages: ['motion']`，且全域 CSS（如 `app/globals.css`）已載入 Tailwind v4（`@import "tailwindcss";`）。若目標專案尚使用 Tailwind v3，建議在隔離的獨立 Sidecar（模式 B）啟動以免 CSS 版本衝突。

#### 步驟 4：排除版本控制與驗證

在目標專案根 `.gitignore` 新增：
```gitignore
aistudio/.runtime/
aistudio/aistudio.config.local.json
```

啟動目標 Next.js 專案後直接造訪 `http://localhost:3000/aistudio` 即可使用。

---

### 4.2 情境 B：Express / Fastify / NestJS / Koa 專案 — Sidecar 同埠透明掛載

若原系統是純後端 API 伺服器（Express / Fastify / NestJS），推薦採用 **「獨立 Sidecar（`127.0.0.1:3100`） + HTTP Middleware Proxy」**，既不污染原 API 依賴，也能在單一埠號對外提供 `/aistudio`。

#### 步驟 1：依照第 2.3 節準備獨立 Sidecar 目錄
例如放在專案旁的 `ops-workbench/`（記得在主專案 `.gitignore` 忽略 `aistudio/.runtime/`）。

#### 步驟 2：在 Express / NestJS 主程式掛載反向代理 Middleware

```bash
npm install http-proxy-middleware
```

```ts
// src/aistudio-proxy.ts (Express / NestJS Middleware 範例)
import type { Express } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';

export function mountAiStudioWorkbench(app: Express) {
  const target = process.env.AISTUDIO_INTERNAL_URL || 'http://127.0.0.1:3100';

  const opsProxy = createProxyMiddleware({
    target,
    changeOrigin: false, // 保留原始 Host 標頭以通過工作台 Same-Origin/CSRF 檢查
    ws: true,
    proxyTimeout: 0,     // 不限制上游讀取逾時（支援長時間 AI 推理 SSE）
    timeout: 0,
    on: {
      proxyReq: (proxyReq, req) => {
        if (req.headers.host) {
          proxyReq.setHeader('X-Forwarded-Host', req.headers.host);
        }
      },
    },
  });

  // 掛載 /aistudio 與 Next.js 靜態資源 /_next
  app.use(['/aistudio', '/_next'], opsProxy);
}
```

> **重要提示**：請務必將 `mountAiStudioWorkbench(app)` 註冊在 Express **全域 JSON Body Parser (`app.use(express.json())`) 之前**！否則 `POST` 請求的 Body 流會被宿主提前消費，導致 `/aistudio/api/*` 代理掛起。

#### 步驟 3：推薦 `aistudio/aistudio.config.json`（Node.js 專案專屬設定）

```json
{
  "projectName": "Node.js Service Ops",
  "mode": "front-proxy",
  "workspace": {
    "protectedWritePaths": [".git/objects/**", ".git/refs/**", "aistudio/.runtime/**", "dist/**", "node_modules/**"],
    "quickJumps": ["", "src", "logs", "aistudio"]
  },
  "runner": {
    "presets": [
      {
        "id": "node-typecheck",
        "label": "TypeScript 型別檢查",
        "category": "project",
        "command": "npx tsc --noEmit",
        "tags": ["node", "ts"]
      },
      {
        "id": "node-heap-check",
        "label": "檢查 Node 行程記憶體與事件迴圈",
        "category": "quick",
        "command": "ps -eo pid,ppid,%cpu,%mem,rss,cmd | grep -E 'node|tsx|nest' | grep -v grep",
        "tags": ["node", "ops"]
      }
    ]
  }
}
```

---

## 5. Java 專案整合指南

適用技術棧：**Spring Boot 3.x / 2.x、Quarkus、Micronaut、Maven (`pom.xml`)、Gradle (`build.gradle` / `build.gradle.kts`)**。

工作台內建會自動偵測 `pom.xml` 與 `java -version`，自動產生 `mvn -B test`、`mvn -B package -DskipTests` 等快捷指令，並可在 **Tools（工具與診斷）** 中看到本地 `java` 工具鏈版本。

### 5.1 整合架構（建議優先順序）

1. **架構 1（生產環境最推薦）：Nginx / Caddy 前置單埠反向代理**
   由 Nginx 監聽原本對外 Port（如 `80` / `443` / `8080`），`/aistudio` 與 `/_next` 轉給本機 Sidecar `127.0.0.1:3100`，其餘轉給 Spring Boot（如 `127.0.0.1:8081`）。
2. **架構 2（無獨立 Nginx 時）：Spring Cloud Gateway 或 Spring Boot 輕量轉發控制器**
   直接在既有 Spring Boot / Gateway 內部將 `/aistudio/**` 與 `/_next/**` 轉送至 `127.0.0.1:3100`。

### 5.2 方式一：Nginx 前置單埠反代設定（含 SSE 長推理調校）

```nginx
server {
    listen 8080;
    server_name _;

    # 1. AI Studio Ops Workbench (/aistudio 與 /_next)
    location ~ ^/(aistudio|_next)(/|$) {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        # 保留原始 Host 與來源資訊（通過工作台 Same-Origin & CSRF 驗證）
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-Host $http_host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Connection "";

        # ★ 關閉緩衝並延長閒置逾時：確保系統監控 SSE 與長推理 AI Chat 串流不會斷線
        proxy_buffering off;
        proxy_cache off;
        chunked_transfer_encoding on;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }

    # 2. 原 Java Spring Boot 業務流量
    location / {
        proxy_pass http://127.0.0.1:8081;
        proxy_set_header Host $http_host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### 5.3 方式二：Spring Cloud Gateway 路由掛載（`application.yml`）

若使用 Spring Cloud Gateway 作為統一入口，直接加入路由（無須修改 Java 程式碼）：

```yaml
spring:
  cloud:
    gateway:
      routes:
        - id: aistudio-ops-workbench
          uri: http://127.0.0.1:3100
          predicates:
            - Path=/aistudio/**,/_next/**
          filters:
            - PreserveHostHeader
```

> 若使用 Spring Security，請確認將 `/aistudio/**` 與 `/_next/**` 放行給工作台內建的 `AISTUDIO_OPS_TOKEN` 認證（或整合至您的 SSO / Gateway 驗證層後再轉發）：
> ```java
> http.authorizeHttpRequests(auth -> auth
>     .requestMatchers("/aistudio/**", "/_next/**").permitAll()
>     .anyRequest().authenticated()
> );
> // 若由工作台自行處理 POST 表單/JSON，需忽略 Spring Security CSRF 對代理路徑的攔截（工作台已有獨立 Same-Origin/CSRF 驗證）
> http.csrf(csrf -> csrf.ignoringRequestMatchers("/aistudio/**"));
> ```

### 5.4 Java 專案專屬 `aistudio/aistudio.config.json` 範本

將此檔案放置於 `<Java專案根目錄>/aistudio/aistudio.config.json`：

```json
{
  "projectName": "Java Enterprise Service",
  "mode": "front-proxy",
  "security": {
    "authMode": "required-token",
    "commandPolicy": "standard",
    "filesMode": "rw",
    "allowLocalAiEndpoints": true
  },
  "workspace": {
    "protectedWritePaths": [
      ".git/objects/**",
      ".git/refs/**",
      "aistudio/.runtime/**",
      "target/**",
      ".gradle/**",
      "build/**"
    ],
    "quickJumps": ["", "src/main/java", "src/main/resources", "logs", "aistudio"]
  },
  "runner": {
    "defaultTimeoutMs": 180000,
    "presets": [
      {
        "id": "gradle-test",
        "label": "Gradle 執行測試",
        "category": "project",
        "command": "./gradlew test --no-daemon",
        "tags": ["java", "gradle"]
      },
      {
        "id": "jvm-threads",
        "label": "JVM 執行緒與 Heap 狀態 (jcmd)",
        "category": "quick",
        "command": "jcmd $(pgrep -f 'java.*jar' | head -n 1) VM.native_memory summary 2>/dev/null || ps -eo pid,%cpu,%mem,rss,cmd | grep java",
        "tags": ["java", "jvm", "diagnostics"]
      },
      {
        "id": "maven-verify",
        "label": "Maven 編譯與測試",
        "category": "project",
        "command": "./mvnw -B verify",
        "tags": ["java", "maven"]
      }
    ]
  }
}
```

### 5.5 Java + Ops Workbench Docker Compose 部署範例

```yaml
services:
  java-app:
    build: .
    environment:
      - SERVER_PORT=8081
    volumes:
      - ./:/workspace:rw
    expose:
      - "8081"

  aistudio-ops:
    build: ./ops-workbench
    environment:
      - PORT=3100
      - HOSTNAME=0.0.0.0
      - AISTUDIO_WORKSPACE=/workspace
      - AISTUDIO_OPS_TOKEN=${AISTUDIO_OPS_TOKEN}
      - AISTUDIO_VAULT_KEY=${AISTUDIO_VAULT_KEY}
    volumes:
      - ./:/workspace:rw
    expose:
      - "3100"

  gateway:
    image: nginx:alpine
    ports:
      - "8080:8080"
    volumes:
      - ./nginx.conf:/etc/nginx/conf.d/default.conf:ro
    depends_on:
      - java-app
      - aistudio-ops
```

---

## 6. .NET 專案整合指南

適用技術棧：**ASP.NET Core 8 / 9、Minimal API、MVC / Blazor、Kestrel**。

### 6.1 推薦整合方式：使用微軟官方 YARP（`Yarp.ReverseProxy`）免開新埠掛載

ASP.NET Core 可透過微軟官方高效能反向代理套件 **YARP**，直接於既有 Kestrel Port（例如 `:5000` 或 `:8080`）將 `/aistudio` 與 `/_next` 串流轉發至本機 Sidecar `127.0.0.1:3100`，**完全支援 SSE 長連線且不需要額外 Nginx**。

#### 步驟 1：安裝 YARP 套件

```bash
dotnet add package Yarp.ReverseProxy
```

#### 步驟 2：在 `Program.cs` 註冊與掛載 `/aistudio` 反向代理

```csharp
// Program.cs
var builder = WebApplication.CreateBuilder(args);

// 加入 YARP 反向代理並設定記憶體組態（支援超長 SSE 串流逾時）
builder.Services.AddReverseProxy().LoadFromMemory(
    new[]
    {
        new Yarp.ReverseProxy.Configuration.RouteConfig
        {
            RouteId = "aistudio-ui-api",
            ClusterId = "aistudio-sidecar",
            Match = new Yarp.ReverseProxy.Configuration.RouteMatch { Path = "/aistudio/{**catch-all}" }
        },
        new Yarp.ReverseProxy.Configuration.RouteConfig
        {
            RouteId = "aistudio-next-assets",
            ClusterId = "aistudio-sidecar",
            Match = new Yarp.ReverseProxy.Configuration.RouteMatch { Path = "/_next/{**catch-all}" }
        }
    },
    new[]
    {
        new Yarp.ReverseProxy.Configuration.ClusterConfig
        {
            ClusterId = "aistudio-sidecar",
            HttpRequest = new Yarp.ReverseProxy.Forwarder.ForwarderRequestConfig
            {
                // 設為 60 分鐘以確保長時間 AI 推理 SSE 不會被 Kestrel/YARP 主動切斷
                ActivityTimeout = TimeSpan.FromMinutes(60)
            },
            Destinations = new Dictionary<string, Yarp.ReverseProxy.Configuration.DestinationConfig>
            {
                ["local"] = new() { Address = Environment.GetEnvironmentVariable("AISTUDIO_INTERNAL_URL") ?? "http://127.0.0.1:3100/" }
            }
        }
    }
);

var app = builder.Build();

// 原有 ASP.NET Core 業務端點
app.MapGet("/", () => "ASP.NET Core Host Running");

// 掛載工作台反向代理路由（免開新 Port，與業務服務共用同一個 Port）
app.MapReverseProxy();

app.Run();
```

> **重要細節**：YARP 預設保留原始 `Host` 標頭，並自動以串流方式處理 `text/event-stream`（不會緩存 SSE chunk），因此系統即時監控（`monitor/stream`）與 AI Chat 背景長推理（`ai/chat/stream`）皆可正常即時推送。若您的專案有全域授權中介軟體，請注意別誤擋 `/_next/` 靜態資源或重複驗證導致 401。

### 6.2 .NET 專案專屬 `aistudio/aistudio.config.json` 範本

將此檔案放置於 `<.NET 方案根目錄>/aistudio/aistudio.config.json`：

```json
{
  "projectName": ".NET Core Ops Workspace",
  "mode": "front-proxy",
  "security": {
    "authMode": "required-token",
    "commandPolicy": "standard",
    "filesMode": "rw",
    "allowLocalAiEndpoints": true
  },
  "workspace": {
    "protectedWritePaths": [
      ".git/objects/**",
      ".git/refs/**",
      "aistudio/.runtime/**",
      "**/bin/**",
      "**/obj/**"
    ],
    "quickJumps": ["", "src", "Controllers", "logs", "aistudio"]
  },
  "runner": {
    "defaultTimeoutMs": 180000,
    "presets": [
      {
        "id": "dotnet-build",
        "label": "dotnet build (Release)",
        "category": "project",
        "command": "dotnet build -c Release --nologo",
        "tags": ["dotnet", "build"]
      },
      {
        "id": "dotnet-test",
        "label": "dotnet test 單元測試",
        "category": "project",
        "command": "dotnet test --no-build --verbosity normal",
        "tags": ["dotnet", "test"]
      },
      {
        "id": "dotnet-runtime-check",
        "label": "檢查 .NET SDK 與執行中行程",
        "category": "quick",
        "command": "dotnet --info | head -n 15 && ps -eo pid,%cpu,%mem,rss,cmd | grep dotnet | grep -v grep",
        "tags": ["dotnet", "diagnostics"]
      }
    ]
  }
}
```

---

## 7. Python 專案整合指南

適用技術棧：**FastAPI（Uvicorn）、Django（Gunicorn / ASGI）、Flask、Poetry / uv / pip**。

工作台會自動偵測專案根目錄的 `pyproject.toml` 或 `requirements.txt`，自動建立 `pytest -q` 與 `python3 -m pip list` 指令範本，並於 **Tools（工具與診斷）** 顯示 `python3` 版本。

### 7.1 整合方式一：Nginx / Caddy 前置單埠反代（正式環境首選）

使用第 5.2 節相同的 Nginx 設定（只需將業務 `location /` 的 `proxy_pass` 改為 `http://127.0.0.1:8000` 即 FastAPI/Gunicorn 埠號即可）。

若偏好更簡潔的 **Caddyfile**（自動關閉 SSE 串流緩衝）：

```caddyfile
:8000 {
    # 1. AI Studio Ops Workbench
    @aistudio path /aistudio /aistudio/* /_next/*
    handle @aistudio {
        reverse_proxy 127.0.0.1:3100 {
            flush_interval -1
        }
    }

    # 2. 原 Python FastAPI / Django / Flask 服務
    handle {
        reverse_proxy 127.0.0.1:8001
    }
}
```

### 7.2 整合方式二：FastAPI 開發期同埠透明代理（免另裝 Nginx）

若在開發或單容器環境希望直接透過 FastAPI（`:8000`）提供 `/aistudio` 介面，可加入一個輕量級非同步串流轉發 Router：

```bash
pip install httpx
```

```python
# aistudio_proxy.py (掛載於 FastAPI 主程式)
import os
import httpx
from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

router = APIRouter()
SIDECAR_URL = os.getenv("AISTUDIO_INTERNAL_URL", "http://127.0.0.1:3100")

# 使用長連線 AsyncClient（read=None 確保長推理 SSE 不會超時）
_client = httpx.AsyncClient(
    base_url=SIDECAR_URL,
    timeout=httpx.Timeout(connect=10.0, read=None, write=30.0, pool=10.0),
)

@router.api_route("/aistudio", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
@router.api_route("/aistudio/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
@router.api_route("/_next/{path:path}", methods=["GET"])
async def proxy_aistudio(request: Request):
    url = httpx.URL(path=request.url.path, query=request.url.query.encode("utf-8"))
    headers = {k: v for k, v in request.headers.items() if k.lower() != "content-length"}
    headers.setdefault("x-forwarded-host", request.headers.get("host", ""))

    body = await request.body()
    req = _client.build_request(request.method, url, headers=headers, content=body)
    resp = await _client.send(req, stream=True)

    excluded = {"content-encoding", "transfer-encoding", "connection"}
    resp_headers = {k: v for k, v in resp.headers.items() if k.lower() not in excluded}

    async def stream_body():
        try:
            async for chunk in resp.aiter_raw():
                yield chunk
        finally:
            await resp.aclose()

    return StreamingResponse(
        stream_body(),
        status_code=resp.status_code,
        headers=resp_headers,
    )
```

在 `main.py` 中掛載：
```python
from fastapi import FastAPI
from aistudio_proxy import router as aistudio_router

app = FastAPI()
app.include_router(aistudio_router)
```

### 7.3 Python 專案專屬 `aistudio/aistudio.config.json` 範本

將此檔案放置於 `<Python 專案根目錄>/aistudio/aistudio.config.json`：

```json
{
  "projectName": "Python FastAPI / ML Service",
  "mode": "front-proxy",
  "security": {
    "authMode": "required-token",
    "commandPolicy": "standard",
    "filesMode": "rw",
    "allowLocalAiEndpoints": true
  },
  "workspace": {
    "protectedWritePaths": [
      ".git/objects/**",
      ".git/refs/**",
      "aistudio/.runtime/**",
      ".venv/**",
      "__pycache__/**"
    ],
    "quickJumps": ["", "app", "src", "tests", "logs", "aistudio"]
  },
  "runner": {
    "defaultTimeoutMs": 120000,
    "presets": [
      {
        "id": "py-venv-pytest",
        "label": "Pytest（自動偵測 .venv）",
        "category": "project",
        "command": "if [ -x .venv/bin/pytest ]; then .venv/bin/pytest -q; else pytest -q; fi",
        "tags": ["python", "test"]
      },
      {
        "id": "py-ruff-check",
        "label": "Ruff 靜態檢查",
        "category": "project",
        "command": "ruff check .",
        "tags": ["python", "lint"]
      },
      {
        "id": "py-procs",
        "label": "檢視 Uvicorn / Gunicorn Worker",
        "category": "quick",
        "command": "ps -eo pid,ppid,%cpu,%mem,rss,cmd | grep -E 'python|uvicorn|gunicorn' | grep -v grep",
        "tags": ["python", "ops"]
      }
    ]
  }
}
```

---

## 8. 生產環境安全強化與 SSE 長連線調校清單

上線至內網或雲端測試／正式環境前，請逐項核對以下安全與穩定性設定：

1. **強制啟用認證權杖（必設）**
   - 務必設定強密碼：`AISTUDIO_OPS_TOKEN`（至少 24 字元隨機字串）。未設定時工作台處於「本機無認證模式」，僅限 `127.0.0.1` 本機開發使用！
   - 若需開放團隊唯讀查看，可額外設定 `AISTUDIO_VIEWER_TOKEN` 或 `AISTUDIO_OPERATOR_TOKEN` 進行角色分級。
2. **固定 Vault 加密金鑰（必設）**
   - 設定 `AISTUDIO_VAULT_KEY`，確保 AI Chat 中儲存的外部供應商 API Key 在容器或進程重啟後仍能正確解密，且權限僅寫不讀（前端永遠只看到遮罩）。
3. **依環境收緊操作權限**
   - 正式環境建議設定 `AISTUDIO_COMMAND_POLICY=readonly` 與 `AISTUDIO_FILES_MODE=ro`，將工作台限制為「純觀測與 AI 診斷」用途。
   - Sidecar 進程務必綁定 `127.0.0.1:3100` 或私有 Docker Internal Network，不可將 `3100` 直接暴露於公網。
4. **反代與 CDN 長推理（SSE）調校**
   - 本工作台後端已內建無上限原生 `node:http/https` 串流傳輸及每 15 秒 `: keepalive` SSE 心跳，並且離開或重載頁面都不會中斷推理；但若前方經過 **Nginx / ALB / Cloudflare / Envoy**，仍須關閉 Proxy Buffering 並將閒置讀取逾時設為 `>= 1800s ~ 3600s`，避免邊緣節點中途切斷長思考連線。
5. **敏感檔案與 `.gitignore` 防護**
   - `.env*`、`*.pem`、`*.key`、`credentials.json` 等在檔案瀏覽器讀取與 AI Chat 送出前皆受預設遮罩或脫敏檢查保護。
   - 請確保目標專案 `.gitignore` 已加入 `aistudio/.runtime/` 與 `aistudio/aistudio.config.local.json`。

---

## 9. 整合驗證步驟與常見問題排查

### 9.1 整合後快速驗證清單

```bash
# 1. 執行工作台核心安全測試（沙箱、指令策略、SSRF、脫敏、背景 AI 斷線重連）
npx --yes tsx --test aistudio/lib/*.test.ts

# 2. 驗證透過宿主單一入口埠號（例如 8080）可正常取得 Meta API
curl -i http://127.0.0.1:8080/aistudio/api/meta

# 3. 確認原本的業務首頁與 API 完全未受影響
curl -i http://127.0.0.1:8080/
```

開啟瀏覽器進入 `http://<your-host>:<existing-port>/aistudio` 後確認：
- **系統監控**：左上角「技術棧標籤」正確辨識出宿主語言（`Java / Maven`、`Python`、`Node.js` 等），且上方指標與即時圖表每 2 秒跳動。
- **檔案管理**：能瀏覽到目標專案的目錄與原始碼（若為空或看到 Sidecar 自己的資料夾，請檢查 `AISTUDIO_WORKSPACE` 是否指向目標專案路徑）。
- **指令中心**：可見依語言自動偵測的快捷指令與 `aistudio.config.json` 自訂 Preset。
- **AI Chat**：送出測試訊息後切換到「系統監控」分頁再切回（或直接 F5 重載頁面），頂部與對話紀錄皆能無縫接續背景生成結果。

### 9.2 常見問題排查（FAQ）

| 現象 | 常見原因 | 解決方式 |
|---|---|---|
| **瀏覽器開 `/aistudio` 一片空白或 CSS/JS 404** | 前置閘道（Nginx / YARP / Spring / FastAPI）只轉發了 `/aistudio`，漏轉 `/_next/*` | 將 `/_next/*` 一併代理轉發至 Sidecar `127.0.0.1:3100` |
| **寫入／POST API 回傳 `403 CSRF_BLOCKED`** | 反向代理改寫了 `Host` 標頭導致與瀏覽器 `Origin` 不符 | 於代理設定保留原 `Host`（如 Nginx `proxy_set_header Host $http_host;`、YARP 預設保留）並傳入 `X-Forwarded-Host` |
| **檔案管理器看到的是 Sidecar 本身而非目標專案** | 未設定 `AISTUDIO_WORKSPACE` 或容器未掛載共用 Volume | 啟動 Sidecar 時明確傳入 `AISTUDIO_WORKSPACE=/path/to/target-project` |
| **系統監控或 AI 串流在 60 秒後卡住不動** | 反向代理開啟了 Response Buffering 或預設 Read Timeout 為 60 秒 | 關閉代理緩衝（Nginx `proxy_buffering off;`）並調高 Read Timeout 至 `3600s` |
| **AI Chat 儲存的 API Key 在重啟後不見** | 未設定固定 `AISTUDIO_VAULT_KEY`，系統使用了臨時金鑰 | 設定環境變數 `AISTUDIO_VAULT_KEY` 後重新儲存一次設定檔即可永久解密 |
| **指令執行找不到 `mvn` / `dotnet` / `python` / `.venv`** | 非互動式子行程 `PATH` 未包含工具目錄 | 於 Sidecar 啟動環境補齊 `PATH`，或在 `aistudio.config.json` Preset 中寫入完整路徑（如 `.venv/bin/pytest`） |
