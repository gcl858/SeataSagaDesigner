# AI Studio Universal Ops Workbench (`/aistudio`)

本工作台所有核心程式、頁面、API 路由、UI 元件、後端服務、設定與安全單元測試已**完全集中隔離於 `aistudio/` 目錄**，與宿主專案維持最嚴格的目錄邊界：

```text
aistudio/
├── app/
│   ├── page.tsx                     # 工作台頁面進入點
│   └── api/
│       ├── router.ts                # 統一 API 路由器
│       └── */route.ts               # 所有 45 個工作台 REST / SSE API 端點實作
├── components/                      # 所有前端 UI 元件與跨模組 Context Bus
├── lib/                             # 所有後端服務引擎、安全防護與 *.test.ts 單元測試
├── aistudio.config.example.json
├── .gitignore                       # 忽略 .runtime/ 與本機覆寫設定
└── .runtime/                        # 執行期紀錄（runs、chats、trash、audit.jsonl、加密 Vault）

app/aistudio/                        # Next.js App Router 僅需的 2 個 1-line 掛載橋接檔：
├── page.tsx                         # export { default } from '@/aistudio/app/page';
└── api/[[...slug]]/route.ts         # export { dynamic, GET, POST, PUT, PATCH, DELETE } from '@/aistudio/app/api/router';
```

## 整合至其他 Next.js 專案（零侵入）

1. 複製 `aistudio/` 與極簡掛載目錄 `app/aistudio/`（僅 2 個 1 行轉接檔）至目標 Next.js 專案根目錄。
2. 確認目標專案已安裝相依套件：`lucide-react`、`motion`、`recharts`、`zod`，且 `tsconfig.json` 包含 `"@/*": ["./*"]`。
3. 啟動目標專案後直接造訪 `/aistudio`，完全無須更動目標專案的業務頁面與 API。
4. 執行核心安全與純邏輯單元測試：
   ```bash
   npx --yes tsx --test aistudio/lib/*.test.ts
   ```
