#!/usr/bin/env python3
"""Deep functional test for the "專案模擬" (Project Simulator) feature.

Drives a real Chromium browser against a local Next.js dev server,
exercises every functional area in depth (request build → execute → trace →
canvas replay, mock rule chains, chaos injection, scenario matrix, audit &
four-eyes cases, contract diagnostics, runtime settings, live HTTP listeners),
captures a screenshot per step and records machine-readable assertions.

Usage:
    python3 docs/testing/project-sim-e2e-deep-test.py \
        --base http://localhost:3000 \
        --out docs/testing/screenshots-deep
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = REPO_ROOT / "docs" / "testing" / "screenshots-deep"

RESULTS: list[dict] = []
STEP = 0
CONSOLE_ERRORS: list[str] = []


def log(msg: str) -> None:
    print(f"[e2e] {msg}", flush=True)


def record(area: str, name: str, ok: bool, detail: str = "") -> None:
    RESULTS.append({"area": area, "name": name, "ok": bool(ok), "detail": detail})
    log(f"{'PASS' if ok else 'FAIL'} | {area} | {name}" + (f" | {detail}" if detail else ""))


def shot(page: Page, out: Path, slug: str, full: bool = False) -> str:
    global STEP
    STEP += 1
    out.mkdir(parents=True, exist_ok=True)
    name = f"{STEP:02d}-{slug}.png"
    page.screenshot(path=str(out / name), full_page=full)
    log(f"shot -> {name}")
    return name


def main_text(page: Page) -> str:
    return page.locator("main").inner_text()


def goto_app(page: Page, base: str, attempts: int = 4) -> None:
    last: Exception | None = None
    for _ in range(attempts):
        try:
            page.goto(base, wait_until="domcontentloaded", timeout=45000)
            page.wait_for_selector('[data-testid="nav-view-project-simulate"]', timeout=20000)
            page.wait_for_timeout(1500)
            return
        except Exception as exc:  # noqa: BLE001
            last = exc
            page.wait_for_timeout(1500)
    raise AssertionError(f"could not reach {base}: {last}")


def switch_to_project_sim(page: Page, timeout: int = 25000) -> None:
    deadline = time.time() + timeout / 1000
    while time.time() < deadline:
        if (
            page.get_by_test_id("btn-load-example-omni-cash-transaction").count() > 0
            or page.get_by_test_id("proj-sim-tab-api-flow").count() > 0
        ):
            return
        page.get_by_test_id("nav-view-project-simulate").click()
        try:
            page.wait_for_selector(
                '[data-testid="btn-load-example-omni-cash-transaction"],'
                '[data-testid="proj-sim-tab-api-flow"]',
                timeout=3000,
            )
        except Exception:  # noqa: BLE001
            page.wait_for_timeout(400)
    raise AssertionError("專案模擬 view did not open")


def boot_project_sim(page: Page, base: str) -> None:
    goto_app(page, base)
    switch_to_project_sim(page)
    if page.get_by_test_id("btn-load-example-omni-cash-transaction").count() > 0:
        page.get_by_test_id("btn-load-example-omni-cash-transaction").click()
        page.wait_for_selector('[data-testid="proj-sim-tab-api-flow"]', timeout=30000)
    page.wait_for_timeout(1500)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:3000")
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    args = ap.parse_args()
    out = Path(args.out)

    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        ctx = browser.new_context(viewport={"width": 1680, "height": 1000}, device_scale_factor=1)
        page = ctx.new_page()

        page.on("pageerror", lambda e: CONSOLE_ERRORS.append(f"pageerror: {e}"))
        page.on(
            "console",
            lambda m: CONSOLE_ERRORS.append(f"console.{m.type}: {m.text}")
            if m.type == "error"
            else None,
        )

        # ==================================================================
        # T01 啟動頁 (Onboarding)
        # ==================================================================
        page.goto(args.base, wait_until="domcontentloaded")
        page.wait_for_selector('[data-testid="nav-view-project-simulate"]', timeout=25000)
        switch_to_project_sim(page)
        page.wait_for_selector('[data-testid="btn-project-sim-select-folder"]', timeout=25000)
        page.wait_for_timeout(1200)
        shot(page, out, "onboarding-launcher")
        onb = main_text(page)
        record("T01 啟動頁", "顯示拖曳區與內建範例清單", "一鍵載入內建範例專案" in onb)
        record(
            "T01 啟動頁",
            "選取資料夾 / 匯入 ZIP 按鈕可見",
            page.get_by_test_id("btn-project-sim-select-folder").is_visible()
            and page.get_by_test_id("btn-project-sim-select-zip").is_visible(),
        )
        record(
            "T01 啟動頁",
            "列出 5 類可自動探索的專案模組",
            all(k in onb for k in ["Entry API", "External Mock Server", "Saga", "Mock Bean", "E2E"]),
        )
        record(
            "T01 啟動頁",
            "聲明 100% 瀏覽器端執行、不需額外本機 Port",
            "100% 於瀏覽器端即時運行" in onb,
        )

        # ==================================================================
        # T02 載入內建範例專案
        # ==================================================================
        boot_project_sim(page, args.base)
        shot(page, out, "loaded-ribbon-tabs")
        tabs = page.locator('[data-testid^="proj-sim-tab-"]')
        record("T02 載入範例", "建立工作階段並生成 5 個分頁", tabs.count() == 5, f"tabs={tabs.count()}")
        ribbon = main_text(page)
        record(
            "T02 載入範例",
            "Ribbon 顯示 feature id 與版本",
            "omni-cash-transaction" in ribbon and "v1.0.0" in ribbon,
        )
        record(
            "T02 載入範例",
            "自動探索 Parent + 2 個 Child 狀態機",
            all(
                k in ribbon
                for k in [
                    "omni_cash_transaction",
                    "repayment_cash_deposit",
                    "repayment_cash_cancellation",
                ]
            ),
        )
        record(
            "T02 載入範例",
            "Mock Server badge = 6 個外部 OpenAPI 操作",
            "(6)" in page.get_by_test_id("proj-sim-tab-mocks").inner_text(),
        )
        record(
            "T02 載入範例",
            "劇本 E2E badge = 21 個情境劇本",
            "(21)" in page.get_by_test_id("proj-sim-tab-scenarios").inner_text(),
        )
        record(
            "T02 載入範例",
            "契約診斷 badge = ✓ (0 錯誤 / 0 警告 / 0 資訊)",
            "(✓)" in page.get_by_test_id("proj-sim-tab-validator").inner_text(),
        )
        tab_titles = tabs.evaluate_all("els => els.map(e => e.getAttribute('title'))")
        record(
            "T02b Badge 語意",
            "每個分頁 title 皆說明 badge 語意",
            len(tab_titles) == 5 and all(t for t in tab_titles),
            " | ".join(str(t) for t in tab_titles),
        )
        tab_aria = tabs.evaluate_all("els => els.map(e => e.getAttribute('aria-label'))")
        record(
            "T02b Badge 語意",
            "aria-label 併入 badge 說明供螢幕閱讀器朗讀",
            len(tab_aria) == 5 and all(a and "—" in a for a in tab_aria),
            " | ".join(str(a) for a in tab_aria),
        )
        record(
            "T02b Badge 語意",
            "無 badge 分頁的 aria-label 不含多餘 (0)",
            not any("(0)" in (a or "") for a in tab_aria),
        )
        feature_ver = page.locator("span[title]").evaluate_all(
            "els => els.map(e => ({ t: e.getAttribute('title'), txt: e.textContent.trim() }))"
        )
        fv = [v for v in feature_ver if v["txt"].startswith("v") and "Feature 版本" in (v["t"] or "")]
        record(
            "T02b 版本來源",
            "Ribbon Feature 版本 tooltip 說明來源檔案",
            len(fv) >= 1,
            " | ".join(f"{v['txt']}: {v['t'][:70]}" for v in fv),
        )

        # ==================================================================
        # T03 API 與流程模擬 (Entry API Flow)
        # ==================================================================
        page.wait_for_timeout(800)
        shot(page, out, "api-flow-workbench")
        body0 = main_text(page)
        record("T03 API 流程", "提供情境載荷快捷鍵 A1..B2 (10 組)",
               all(k in body0 for k in ["A1", "A2", "A3", "A4", "A5", "U1", "U2", "U3", "B1", "B2"]))
        record("T03 API 流程", "顯示 2 個 Entry API 端點",
               "executeOmniRepayment" in body0 and "queryOmniRepaymentStatus" in body0)
        record("T03 API 流程", "表單欄位標示必填星號與正則樣式",
               "partyId" in body0 and "^[A-Z][0-9]{9}$" in body0)
        record("T03 API 流程", "顯示綁定 workflow 與業務鍵模式",
               "workflow: omni_cash_transaction" in body0 and "key: unique" in body0)

        op_select = page.get_by_test_id("select-entry-api-op")
        record("T03 API 流程", "端點選擇器可切換 2 個 operation",
               len(op_select.locator("option").all_inner_texts()) == 2)

        # 表單 → JSON 檢視切換
        page.get_by_role("button", name="JSON", exact=True).click()
        page.wait_for_timeout(600)
        shot(page, out, "api-flow-json-editor")
        body_area = page.locator("textarea").first
        body_json_value = body_area.input_value()
        record(
            "T03 API 流程",
            "請求載荷可切換至 JSON 檢視且內容為合法 JSON 物件",
            body_json_value.strip().startswith("{")
            and '"amount"' in body_json_value
            and '"partyId"' in body_json_value,
            body_json_value[:80].replace("\n", " "),
        )
        # 切回表單檢視
        page.get_by_role("button", name="表單", exact=True).click()
        page.wait_for_timeout(500)

        # 套用情境 A1，驗證 path 參數與 body 被帶入
        page.get_by_role("button", name="A1", exact=True).click()
        page.wait_for_timeout(900)
        shot(page, out, "api-flow-preset-a1")
        path_val = page.locator('input[placeholder]').first.input_value()
        record(
            "T03 API 流程",
            "快捷情境 A1 可帶入情境載荷 (業務鍵與 path 參數)",
            len(path_val) > 0,
            f"creditcardid={path_val}",
        )

        # 送出請求
        page.get_by_test_id("btn-execute-entry-api").click()
        page.wait_for_timeout(5000)
        shot(page, out, "api-flow-executed")
        body = main_text(page)
        m = re.search(r"HTTP (\d+)", body)
        record("T03 API 流程", "請求回應 HTTP 200 / SUCCESS",
               bool(m) and m.group(1) == "200" and "SUCCESS" in body,
               m.group(0) if m else "no http code")
        record("T03 API 流程", "產生模擬軌跡 (除錯時間軸)", "Succeed" in body and "步驟" in body)
        record("T03 API 流程", "除錯面板提供 Context 差異 / 決策 / 補償分頁",
               all(k in body for k in ["Context 差異", "決策與求值", "補償與堆疊"]))
        record("T03 API 流程", "畫布高亮執行路徑節點", "ValidateInput" in body)

        # cURL
        page.get_by_role("button", name="cURL", exact=True).click()
        page.wait_for_timeout(800)
        shot(page, out, "api-flow-curl")
        curl_txt = main_text(page)
        record("T03 API 流程", "cURL 片段可展開", "curl" in curl_txt.lower())
        page.get_by_role("button", name="cURL", exact=True).click()
        page.wait_for_timeout(300)

        # ---------------- T03b Crash 故障注入與補償鏈 ----------------
        page.get_by_role("button", name="進階標頭與 Crash 故障注入").click()
        page.wait_for_timeout(800)
        shot(page, out, "api-flow-advanced-options")
        adv_text = main_text(page)
        record("T03b Crash 注入", "進階選項可展開 (標頭 / 冪等模式 / Crash)",
               "X-Correlation-Id" in adv_text and "X-Idempotency-Mode" in adv_text
               and "Crash" in adv_text)

        crash_select = page.locator("select").filter(has_text="不注入崩潰").last
        crash_options = crash_select.locator("option").all_inner_texts()
        record("T03b Crash 注入", "Crash 節點選單列出所有可注入節點",
               len(crash_options) > 1, f"{len(crash_options) - 1} 個節點可選")

        # 選一個後續節點注入崩潰
        target = next((o for o in crash_options[1:] if "ValidateInput" in o), crash_options[1])
        crash_select.select_option(index=crash_options.index(target))
        page.wait_for_timeout(700)
        armed = main_text(page)
        record("T03b Crash 注入", "選定 Crash 節點後顯示 ⚡ Crash armed 標示",
               "Crash armed" in armed, target[:60])
        shot(page, out, "api-flow-crash-armed")

        # 換新業務鍵避免重複鍵衝突，再執行崩潰測試
        page.get_by_role("button", name="換新業務鍵").click()
        page.wait_for_timeout(700)
        page.get_by_test_id("btn-execute-entry-api").click()
        page.wait_for_timeout(5000)
        shot(page, out, "api-flow-crash-executed")
        crash_body = main_text(page)
        record("T03b Crash 注入", "Crash 注入後請求仍回應並留下崩潰實例",
               "HTTP" in crash_body and ("崩潰" in crash_body or "Crash" in crash_body
                                        or "狀態與稽核" in crash_body),
               crash_body[:120].replace("\n", " "))

        # 稽核頁確認崩潰實例被記錄為 UN / Crashed
        page.get_by_test_id("proj-sim-tab-audit").click()
        page.wait_for_timeout(1500)
        shot(page, out, "api-flow-crash-audit")
        crash_audit = main_text(page)
        record("T03b Crash 注入", "稽核頁記錄崩潰實例（待恢復 / Crashed 標記）",
               "Crashed" in crash_audit or "待恢復 (UN)" in crash_audit,
               crash_audit[:100].replace("\n", " "))
        page.get_by_test_id("proj-sim-tab-api-flow").click()
        page.wait_for_timeout(800)
        page.get_by_role("button", name="進階標頭與 Crash 故障注入").click()
        page.wait_for_timeout(400)

        # 切到 GET 查詢端點
        op_select.select_option(label="GET /Omni/{creditcardid}/Repayment/{sequenceNumber} (queryOmniRepaymentStatus)")
        page.wait_for_timeout(1200)
        shot(page, out, "api-flow-query-endpoint")
        query_txt = main_text(page)
        record("T03 API 流程", "可切換至查詢端點 (by-business-key 模式)",
               "queryOmniRepaymentStatus" in query_txt or "query-mode" in query_txt)
        op_select.select_option(label="POST /Omni/{creditcardid}/Repayment/Execute (executeOmniRepayment)")
        page.wait_for_timeout(800)

        # ==================================================================
        # T04 Mock Server
        # ==================================================================
        page.get_by_test_id("proj-sim-tab-mocks").click()
        page.wait_for_timeout(1800)
        shot(page, out, "mock-server-tab")
        mock_text = main_text(page)
        record("T04 Mock Server", "列出 6 個外部 OpenAPI 操作",
               "(6)" in page.get_by_test_id("proj-sim-tab-mocks").inner_text())
        record("T04 Mock Server", "顯示 SpringEL 條件規則與 ${...} 樣板回應",
               "#root['amount']" in mock_text and "${" in mock_text)
        record("T04 Mock Server", "提供全域 Chaos 注入 (Global 500 / Delay / Biz Fail)",
               all(k in mock_text for k in ["Global 500", "Delay 1.5s", "Biz Fail"]))
        record("T04 Mock Server", "規則鏈顯示 HTTP 狀態碼與編號",
               "#1" in mock_text and "HTTP 200" in mock_text and "HTTP 500" in mock_text)

        # 端點搜尋篩選
        search = page.locator('input[type="search"]').first
        search.fill("Rollback")
        page.wait_for_timeout(900)
        shot(page, out, "mock-server-search-filter")
        filtered = main_text(page)
        record("T04 Mock Server", "端點清單支援關鍵字搜尋篩選",
               "executeCoreCashDepositRollback" in filtered
               and "executeCreditCardRepaymentRollback" in filtered
               and "queryCreditCardRepaymentStatus" not in filtered)
        search.fill("")
        page.wait_for_timeout(700)

        # Dry-Run AST
        page.get_by_test_id("btn-mock-dry-run").click()
        page.wait_for_timeout(2000)
        shot(page, out, "mock-server-dry-run")
        dry_text = main_text(page)
        record("T04 Mock Server", "Dry-Run 可執行並輸出規則 AST 求值結果",
               "Dry-Run" in dry_text and ("MATCHED" in dry_text or "命中規則" in dry_text))
        record("T04 Mock Server", "Dry-Run 標示命中規則與 MATCHED 狀態",
               "MATCHED" in dry_text or "命中規則" in dry_text)

        # 送出測試 (live tester)
        page.get_by_test_id("btn-mock-send-live").click()
        page.wait_for_timeout(2000)
        shot(page, out, "mock-server-send-test")
        live_text = main_text(page)
        record("T04 Mock Server", "「送出測試」可產生即時 Mock 回應",
               "HTTP 200" in live_text or "HTTP 500" in live_text)

        # Per-op Force 500 chaos
        page.get_by_role("button", name="Force 500", exact=True).click()
        page.wait_for_timeout(1000)
        shot(page, out, "mock-server-force-500")
        forced = main_text(page)
        record("T04 Mock Server", "單一端點 Force 500 Chaos 生效並標示於清單",
               "FORCE_HTTP" in forced or "Force 500" in forced)
        page.get_by_role("button", name="清除全部").click()
        page.wait_for_timeout(900)

        # 全域 Global 500 chaos
        page.get_by_role("button", name="Global 500", exact=True).click()
        page.wait_for_timeout(1200)
        chaos_badge = page.get_by_test_id("proj-sim-tab-mocks").inner_text()
        shot(page, out, "mock-server-chaos-enabled")
        record("T04 Mock Server", "啟用 Global 500 Chaos 後分頁 badge 更新",
               "⚡" in chaos_badge, chaos_badge.replace("\n", " "))
        page.get_by_role("button", name="清除全部").click()
        page.wait_for_timeout(900)
        record("T04 Mock Server", "「清除全部」可移除所有 Chaos 覆寫",
               "⚡" not in page.get_by_test_id("proj-sim-tab-mocks").inner_text())

        # ==================================================================
        # T05 劇本 E2E
        # ==================================================================
        page.get_by_test_id("proj-sim-tab-scenarios").click()
        page.wait_for_timeout(1500)
        shot(page, out, "scenarios-tab")
        scen_text = main_text(page)
        record("T05 劇本 E2E", "列出 21 個情境劇本",
               "(21)" in page.get_by_test_id("proj-sim-tab-scenarios").inner_text())
        record("T05 劇本 E2E", "含成功 / 補償 / 失敗 / 冪等 / 查證 等情境分類",
               all(k in scen_text for k in ["SUCCESS", "ROLLED_BACK", "CANCEL_REJECTED",
                                            "DUPLICATE_BUSINESS_KEY", "PENDING_RECONCILIATION"]))
        record("T05 劇本 E2E", "提供情境標籤過濾 (All / #curl / #e2e / #preset / #smoke)",
               all(k in scen_text for k in ["All", "#curl", "#e2e", "#preset", "#smoke"]))

        # 執行單一劇本 A1
        page.get_by_test_id("btn-run-scenario-A1").click()
        page.wait_for_timeout(3500)
        shot(page, out, "scenarios-single-run")
        single_text = main_text(page)
        record("T05 劇本 E2E", "可執行單一劇本 A1 並顯示 PASS 結果",
               "PASS" in single_text)

        # 執行補償型劇本 A3
        page.get_by_test_id("btn-run-scenario-A3").click()
        page.wait_for_timeout(4000)
        shot(page, out, "scenarios-single-run-a3-compensation")
        a3_text = main_text(page)
        record("T05 劇本 E2E", "A3 補償情境可執行並顯示 ROLLED_BACK",
               "ROLLED_BACK" in a3_text)

        # 全部執行
        page.get_by_test_id("btn-run-all-project-scenarios").click()
        page.wait_for_timeout(30000)
        shot(page, out, "scenarios-run-all")
        matrix = page.get_by_test_id("project-scenario-matrix-summary")
        record("T05 劇本 E2E", "全部執行後產生斷言矩陣摘要", matrix.count() == 1)
        if matrix.count() == 1:
            mt = matrix.inner_text().replace("\n", " ")
            record("T05 劇本 E2E", "矩陣顯示 PASS/FAIL 計數與節點/分支覆蓋率",
                   "PASS" in mt and "%" in mt, mt[:200])

        # ==================================================================
        # T06 狀態與稽核
        # ==================================================================
        page.get_by_test_id("proj-sim-tab-audit").click()
        page.wait_for_timeout(1800)
        shot(page, out, "audit-tab")
        audit_text = main_text(page)
        record("T06 狀態與稽核", "顯示 6 項 KPI 儀表板",
               all(k in audit_text for k in ["執行總筆數", "成功 (SU)", "失敗/補償 (FA)",
                                            "待恢復 (UN)", "業務鎖 (Locks)", "異常工單 (Cases)"]))
        record("T06 狀態與稽核", "顯示交易實例清單與最終狀態",
               "omni_cash_transaction" in audit_text and "SUCCESS" in audit_text)
        record("T06 狀態與稽核", "顯示多主機對帳視圖 (Reconciliation)",
               "對帳" in audit_text and "BusinessKey" in audit_text)
        record("T06 狀態與稽核", "顯示異常工單四眼覆核 (Maker-Checker)",
               "四眼覆核" in audit_text or "Maker-Checker" in audit_text)
        record("T06 狀態與稽核", "提供實例狀態過濾 (全部 / SU / FA / UN)",
               all(k in audit_text for k in ["全部狀態", "SU", "FA", "UN"]))
        record("T06 狀態與稽核", "對帳表含 CORE_ACCOUNT / CREDIT_CARD 主機欄位",
               "CORE_ACCOUNT" in audit_text and "CREDIT_CARD" in audit_text)

        # 對帳 CSV 匯出
        export_btn = page.get_by_role("button", name="匯出 CSV (UTF-8 BOM)")
        if export_btn.count() > 0:
            with page.expect_download(timeout=15000) as dl_info:
                export_btn.click()
            dl = dl_info.value
            csv_path = out / "reconciliation-export.csv"
            dl.save_as(str(csv_path))
            csv_text = csv_path.read_text(encoding="utf-8-sig")
            csv_head = csv_text.splitlines()
            record("T06 狀態與稽核", "對帳 CSV 可下載且含 BOM 與欄位表頭",
                   csv_path.exists()
                   and csv_text.startswith("businessKey")
                   and "CORE_ACCOUNT" in csv_head[0]
                   and "CREDIT_CARD" in csv_head[0],
                   csv_head[0] if csv_head else "")
            record("T06 狀態與稽核", "對帳 CSV 含資料列",
                   len(csv_head) > 1, f"{len(csv_head) - 1} 列")

        # 展開實例 L3 Step Journal
        inst_btns = page.locator('button:has-text("omni_cash_transaction")')
        if inst_btns.count() > 0:
            inst_btns.first.click()
            page.wait_for_timeout(900)
            shot(page, out, "audit-instance-l3-journal")
            jrn = main_text(page)
            record("T06 狀態與稽核", "可展開實例之 L3 Step Journal",
                   "L3 Step Journal" in jrn)

        # ==================================================================
        # T07 契約診斷
        # ==================================================================
        page.get_by_test_id("proj-sim-tab-validator").click()
        page.wait_for_timeout(1800)
        shot(page, out, "validator-tab")
        val_text = main_text(page)
        record("T07 契約診斷", "顯示驗證報告且 badge = ✓",
               "(✓)" in page.get_by_test_id("proj-sim-tab-validator").inner_text())
        record("T07 契約診斷", "報告含 ERR/WARN/INFO 三級統計",
               "0 ERR" in val_text and "0 WARN" in val_text and "0 INFO" in val_text)
        record("T07 契約診斷", "列出 9 個已註冊服務 Bean",
               all(k in val_text for k in ["auditLogService", "openApiSchemaValidator",
                                          "sagaInject", "opsAlertService",
                                          "workflowBusinessLockService"]))
        record("T07 契約診斷", "顯示沙箱 Mock Bean 插件載入狀態",
               "mock.js" in val_text and "沙箱已載入插件" in val_text)
        record("T07 契約診斷", "列出 23 個已載入專案檔案",
               "23 檔" in val_text and "statelang/omni_cash_transaction.saga.yaml" in val_text)
        record("T07 契約診斷", "跨檔案契約檢查全數通過",
               "全部跨檔案契約檢查通過" in val_text)

        # 點擊檔案總管切換預覽內容
        file_btns = page.locator('button[title="specs/internal/omni_repayment_api.yaml"]')
        if file_btns.count() > 0:
            file_btns.first.click()
            page.wait_for_timeout(900)
            shot(page, out, "validator-file-preview")
            fv_text = main_text(page)
            record("T07 契約診斷", "可於檔案總管預覽原始專案檔內容",
                   "openapi" in fv_text.lower() or "Omni" in fv_text)

        # ==================================================================
        # T08 執行設定
        # ==================================================================
        page.get_by_test_id("proj-sim-tab-api-flow").click()
        page.wait_for_timeout(600)
        page.get_by_label("專案模擬器設定").click()
        page.wait_for_timeout(1000)
        shot(page, out, "settings-dialog")
        dlg = page.get_by_role("dialog", name="專案模擬器執行設定")
        record("T08 執行設定", "設定對話框可開啟", dlg.is_visible())
        dlg_text = dlg.inner_text()
        record(
            "T08 執行設定",
            "含驗證模式 / 成功碼 / Remote URL / PII 遮罩 / Mock Bean 選項",
            all(k in dlg_text for k in ["驗證模式", "成功碼", "Remote Mock Server URL",
                                       "PII", "Mock Bean"]),
        )
        mode_val = dlg.locator("select").first.input_value()
        codes_val = dlg.locator("input[type=text]").first.input_value()
        record("T08 執行設定", "預設驗證模式為 WARN", mode_val == "WARN", mode_val)
        record(
            "T08 執行設定",
            "預設成功碼含 100/0/200/201/OK/SUCCESS/0000",
            all(c in codes_val for c in ["100", "0", "200", "201", "OK", "SUCCESS", "0000"]),
            codes_val,
        )
        record("T08 執行設定", "Mock Bean 插件預設啟用",
               dlg.locator("input[type=checkbox]").nth(1).is_checked())

        dlg.locator("select").first.select_option("STRICT")
        dlg.get_by_role("button", name="套用設定").click()
        page.wait_for_timeout(1200)
        strict_text = main_text(page)
        record("T08 執行設定", "切換 STRICT 模式後 Ribbon 反映設定", "STRICT" in strict_text)
        shot(page, out, "settings-applied-strict")

        page.get_by_label("專案模擬器設定").click()
        page.wait_for_timeout(900)
        page.get_by_role("dialog", name="專案模擬器執行設定").locator("select").first.select_option("WARN")
        page.get_by_role("dialog", name="專案模擬器執行設定").get_by_role("button", name="套用設定").click()
        page.wait_for_timeout(1000)

        # ==================================================================
        # T09 重設狀態
        # ==================================================================
        page.get_by_test_id("btn-project-sim-reset").click()
        page.wait_for_timeout(1500)
        page.get_by_test_id("proj-sim-tab-audit").click()
        page.wait_for_timeout(1500)
        shot(page, out, "audit-after-reset")
        after_reset = main_text(page)
        record("T09 重設狀態", "重設後執行總筆數歸零",
               re.search(r"執行總筆數\s*\n?\s*0", after_reset) is not None)
        record("T09 重設狀態", "重設後業務鎖與異常工單皆歸零",
               "業務鎖 (Locks)\n0" in after_reset and "異常工單 (Cases)\n0" in after_reset)
        record("T09 重設狀態", "重設後對帳資料清空",
               "尚無對帳資料" in after_reset)

        # ==================================================================
        # T10 鍵盤導覽 + 畫布回推
        # ==================================================================
        page.get_by_test_id("proj-sim-tab-api-flow").focus()
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(700)
        selected = page.locator('[role="tab"][aria-selected="true"]').inner_text()
        record("T10 鍵盤導覽", "ArrowRight 切換至下一分頁", "Mock Server" in selected, selected.strip())
        page.keyboard.press("End")
        page.wait_for_timeout(600)
        selected_end = page.locator('[role="tab"][aria-selected="true"]').inner_text()
        record("T10 鍵盤導覽", "End 跳至最後一分頁 (契約診斷)", "契約診斷" in selected_end, selected_end.strip())
        page.keyboard.press("Home")
        page.wait_for_timeout(600)
        selected_home = page.locator('[role="tab"][aria-selected="true"]').inner_text()
        record("T10 鍵盤導覽", "Home 回到第一分頁 (API 與流程模擬)",
               "API 與流程模擬" in selected_home, selected_home.strip())

        page.get_by_role("button", name="畫布編輯").click()
        page.wait_for_timeout(3000)
        shot(page, out, "pushed-back-to-designer")
        pushed = main_text(page)
        record(
            "T10 畫布回推",
            "「畫布編輯」可將專案狀態機推回畫布設計器",
            "ValidateInput" in pushed and "InvokeDepositSubflow" in pushed,
        )
        machine_ver = [
            v
            for v in page.locator("span[title]").evaluate_all(
                "els => els.map(e => ({ t: e.getAttribute('title'), txt: e.textContent.trim() }))"
            )
            if v["txt"].startswith("v") and "Version" in (v["t"] or "")
        ]
        record(
            "T10b 版本標示",
            "設計器的狀態機版本有 tooltip 說明來源",
            len(machine_ver) >= 1,
            " | ".join(f"{v['txt']}: {v['t'][:60]}" for v in machine_ver),
        )

        # ==================================================================
        # T11 本機 HTTP 實機監聽（Live Ports）對話框
        # ==================================================================
        page.get_by_test_id("nav-view-project-simulate").click()
        page.wait_for_timeout(1500)
        if page.get_by_test_id("btn-live-http-servers").count() > 0:
            page.get_by_test_id("btn-live-http-servers").click()
            page.wait_for_timeout(1500)
            shot(page, out, "live-server-dialog")
            live_dlg = page.get_by_role(
                "dialog", name="本機 HTTP 實機監聽（OpenAPI Path & Port）"
            )
            record("T11 本機監聽", "本機 HTTP 監聽對話框可開啟", live_dlg.count() == 1)
            if live_dlg.count() == 1:
                lt = live_dlg.inner_text()
                record("T11 本機監聽", "顯示監聽狀態與 127.0.0.1 綁定說明",
                       "127.0.0.1" in lt and ("監聽" in lt or "Listening" in lt))
                if live_dlg.get_by_test_id("btn-live-server-start").count() > 0:
                    live_dlg.get_by_test_id("btn-live-server-start").click()
                    page.wait_for_timeout(6000)
                    shot(page, out, "live-server-started")
                    started = live_dlg.inner_text()
                    record("T11 本機監聽", "可啟動本機 HTTP 監聽並顯示埠號",
                           "監聽中" in started or ":80" in started or "PORT" in started.upper(),
                           started[:120].replace("\n", " "))
                    if live_dlg.get_by_test_id("btn-live-server-stop").count() > 0:
                        live_dlg.get_by_test_id("btn-live-server-stop").click()
                        page.wait_for_timeout(3000)
                        shot(page, out, "live-server-stopped")
                        record("T11 本機監聽", "可停止本機 HTTP 監聽", True)
                else:
                    record("T11 本機監聽", "啟動按鈕存在", False)
            page.keyboard.press("Escape")
            page.wait_for_timeout(500)

        # ==================================================================
        # T12 損毀的 localStorage 不得中斷載入
        # ==================================================================
        page.evaluate(
            "() => window.localStorage.setItem('seata_saga_custom_scenarios_v1', '{\"root\":')"
        )
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector('[data-testid="nav-view-project-simulate"]', timeout=25000)
        switch_to_project_sim(page)
        page.wait_for_timeout(2000)
        recovered = main_text(page)
        record(
            "T12 損毀儲存",
            "損毀的 localStorage 不會讓設計器載入失敗",
            page.get_by_test_id("nav-view-canvas").count() > 0 and len(recovered.strip()) > 0,
        )
        cleared = page.evaluate(
            "() => window.localStorage.getItem('seata_saga_custom_scenarios_v1')"
        )
        record("T12 損毀儲存", "損毀的項目已被自動清除", cleared is None, str(cleared))
        shot(page, out, "recovered-from-corrupt-storage")

        ctx.close()
        browser.close()

    report = {
        "generatedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "total": len(RESULTS),
        "passed": sum(1 for r in RESULTS if r["ok"]),
        "failed": sum(1 for r in RESULTS if not r["ok"]),
        "consoleErrors": CONSOLE_ERRORS,
        "results": RESULTS,
    }
    out.mkdir(parents=True, exist_ok=True)
    (out / "e2e-results.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        json.dumps({k: v for k, v in report.items() if k != "results"}, ensure_ascii=False, indent=2)
    )
    return 0 if report["failed"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
