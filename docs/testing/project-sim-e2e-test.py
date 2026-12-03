#!/usr/bin/env python3
"""End-to-end functional test for the "專案模擬" (Project Simulator) feature.

Drives a real Chromium browser against a local Next.js dev server,
captures screenshots for each functional area, and records assertions.

Usage:
    python3 docs/testing/project-sim-e2e-test.py [--base http://localhost:3000]
                                                  [--out docs/testing/screenshots]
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
DEFAULT_OUT = REPO_ROOT / "docs" / "testing" / "screenshots"

RESULTS: list[dict] = []
STEP = 0


def log(msg: str) -> None:
    print(f"[e2e] {msg}", flush=True)


def record(area: str, name: str, ok: bool, detail: str = "") -> None:
    RESULTS.append({"area": area, "name": name, "ok": bool(ok), "detail": detail})
    log(f"{'PASS' if ok else 'FAIL'} | {area} | {name}" + (f" | {detail}" if detail else ""))


def shot(page: Page, out: Path, slug: str, full: bool = False) -> Path:
    global STEP
    STEP += 1
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"{STEP:02d}-{slug}.png"
    page.screenshot(path=str(path), full_page=full)
    log(f"shot -> {path.name}")
    return path


def goto_app(page: Page, base: str, attempts: int = 4) -> None:
    """Navigate to the app, retrying on transient dev-server errors."""
    last: Exception | None = None
    for _ in range(attempts):
        try:
            page.goto(base, wait_until="domcontentloaded", timeout=45000)
            page.wait_for_selector('[data-testid="nav-view-project-simulate"]', timeout=20000)
            # Give React a moment to hydrate so the nav click is not a no-op.
            page.wait_for_timeout(1500)
            return
        except Exception as exc:  # noqa: BLE001 - retry on any navigation failure
            last = exc
            page.wait_for_timeout(1500)
    raise AssertionError(f"could not reach {base}: {last}")


def switch_to_project_sim(page: Page, timeout: int = 25000) -> None:
    """Click the 專案模擬 nav button until the simulator view is visible."""
    deadline = time.time() + timeout / 1000
    while time.time() < deadline:
        if page.get_by_test_id("btn-load-example-omni-cash-transaction").count() > 0 or (
            page.get_by_test_id("proj-sim-tab-api-flow").count() > 0
        ):
            return
        page.get_by_test_id("nav-view-project-simulate").click()
        try:
            page.wait_for_selector(
                '[data-testid="btn-load-example-omni-cash-transaction"],'
                '[data-testid="proj-sim-tab-api-flow"]',
                timeout=3000,
            )
        except Exception:  # noqa: BLE001 - keep retrying until deadline
            page.wait_for_timeout(400)
    raise AssertionError("專案模擬 view did not open")


def boot_project_sim(page: Page, base: str) -> None:
    """Open the app, switch to 專案模擬 and load the built-in example."""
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

    console_errors: list[str] = []
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        ctx = browser.new_context(viewport={"width": 1680, "height": 1000}, device_scale_factor=1)
        page = ctx.new_page()

        page.on("pageerror", lambda e: console_errors.append(f"pageerror: {e}"))
        page.on(
            "console",
            lambda m: console_errors.append(f"console.{m.type}: {m.text}")
            if m.type == "error"
            else None,
        )

        # ------------------------------------------------------------------
        # T01 啟動頁 / Onboarding
        # ------------------------------------------------------------------
        page.goto(args.base, wait_until="domcontentloaded")
        page.wait_for_selector('[data-testid="nav-view-project-simulate"]', timeout=25000)
        switch_to_project_sim(page)
        page.wait_for_selector('[data-testid="btn-project-sim-select-folder"]', timeout=25000)
        page.wait_for_timeout(1200)
        shot(page, out, "onboarding-launcher")
        onb = page.locator("main").inner_text()
        record("T01 啟動頁", "顯示拖曳區與內建範例清單", "一鍵載入內建範例專案" in onb)
        record(
            "T01 啟動頁",
            "顯示選取資料夾 / ZIP 按鈕",
            page.get_by_test_id("btn-project-sim-select-folder").is_visible()
            and page.get_by_test_id("btn-project-sim-select-zip").is_visible(),
        )
        record(
            "T01 啟動頁",
            "列出可自動探索的 5 類專案模組",
            all(
                k in onb
                for k in ["Entry API", "External Mock Server", "Saga", "Mock Bean", "E2E"]
            ),
        )

        # ------------------------------------------------------------------
        # T02 載入內建範例
        # ------------------------------------------------------------------
        boot_project_sim(page, args.base)
        shot(page, out, "loaded-ribbon-tabs")
        tabs = page.locator('[data-testid^="proj-sim-tab-"]')
        record("T02 載入範例", "建立工作階段並顯示 5 個分頁", tabs.count() == 5, f"tabs={tabs.count()}")
        ribbon = page.locator("main").inner_text()
        record(
            "T02 載入範例",
            "Ribbon 顯示 feature id / version",
            "omni-cash-transaction" in ribbon and "v1.0.0" in ribbon,
        )
        record(
            "T02 載入範例",
            "自動載入 3 個狀態機 (parent + 2 sub-machines)",
            all(
                k in ribbon
                for k in [
                    "omni_cash_transaction",
                    "repayment_cash_deposit",
                    "repayment_cash_cancellation",
                ]
            ),
        )

        # --- T02b 分頁 badge 語意強化（建議 1）---
        tab_titles = page.locator('[data-testid^="proj-sim-tab-"]').evaluate_all(
            "els => els.map(e => e.getAttribute('title'))"
        )
        tab_aria = page.locator('[data-testid^="proj-sim-tab-"]').evaluate_all(
            "els => els.map(e => e.getAttribute('aria-label'))"
        )
        record(
            "T02b Badge 語意",
            "每個分頁都有 title 說明 badge 語意",
            len(tab_titles) == 5 and all(t for t in tab_titles),
            " | ".join(str(t) for t in tab_titles),
        )
        record(
            "T02b Badge 語意",
            "狀態與稽核 badge 說明同時包含實例數與待處理數",
            any(t and ("實例" in t and "待處理" in t) for t in tab_titles),
        )
        record(
            "T02b Badge 語意",
            "aria-label 併入 badge 說明以供螢幕閱讀器朗讀",
            len(tab_aria) == 5 and all(a and "—" in a for a in tab_aria),
            " | ".join(str(a) for a in tab_aria),
        )
        record(
            "T02b Badge 語意",
            "無 badge 的分頁 aria-label 不含多餘的 (0)",
            not any("(0)" in (a or "") for a in tab_aria),
            " | ".join(str(a) for a in tab_aria),
        )

        # Ribbon 的 Feature 版本應說明來源（與狀態機版本區隔）
        feature_ver_titles = page.locator("span[title]").evaluate_all(
            "els => els.map(e => ({ t: e.getAttribute('title'), txt: e.textContent.trim() }))"
        )
        feature_ver = [
            v
            for v in feature_ver_titles
            if v["txt"].startswith("v") and "Feature 版本" in (v["t"] or "")
        ]
        record(
            "T02b 版本來源",
            "Ribbon 的 Feature 版本 tooltip 說明來源檔案",
            len(feature_ver) >= 1,
            " | ".join(f"{v['txt']}: {v['t'][:60]}" for v in feature_ver),
        )

        # ------------------------------------------------------------------
        # T03 API 與流程模擬
        # ------------------------------------------------------------------
        page.wait_for_timeout(800)
        shot(page, out, "api-flow-workbench")
        body0 = page.locator("main").inner_text()
        record("T03 API 流程", "顯示情境載荷快捷鍵 (A1..B2)",
               all(k in body0 for k in ["A1", "A5", "B2"]))
        record("T03 API 流程", "顯示兩個 Entry API 端點",
               "executeOmniRepayment" in body0 and "queryOmniRepaymentStatus" in body0)
        record("T03 API 流程", "欄位表單標示必填與正則驗證",
               "partyId" in body0 and "^[A-Z][0-9]{9}$" in body0)

        page.get_by_test_id("btn-execute-entry-api").click()
        page.wait_for_timeout(4000)
        body = page.locator("main").inner_text()
        shot(page, out, "api-flow-executed")
        m = re.search(r"HTTP (\d+)", body)
        record("T03 API 流程", "請求回應 HTTP 200 / SUCCESS",
               bool(m) and m.group(1) == "200" and "SUCCESS" in body,
               m.group(0) if m else "no http code")
        record("T03 API 流程", "產生模擬軌跡 (除錯時間軸)",
               "Succeed" in body and "步驟" in body)
        record("T03 API 流程", "除錯面板顯示 Context 差異", "Context" in body)
        record("T03 API 流程", "畫布高亮執行路徑節點", "ValidateInput" in body)

        page.get_by_role("button", name="cURL").click()
        page.wait_for_timeout(700)
        curl_text = page.locator("main").inner_text()
        shot(page, out, "api-flow-curl")
        record("T03 API 流程", "cURL 片段可展開", "curl" in curl_text.lower())
        page.get_by_role("button", name="cURL").click()
        page.wait_for_timeout(300)

        # ------------------------------------------------------------------
        # T04 Mock Server
        # ------------------------------------------------------------------
        page.get_by_test_id("proj-sim-tab-mocks").click()
        page.wait_for_timeout(1500)
        shot(page, out, "mock-server-tab")
        mock_text = page.locator("main").inner_text()
        record(
            "T04 Mock Server",
            "列出外部 OpenAPI 操作 (badge=6)",
            "(6)" in page.locator('[data-testid="proj-sim-tab-mocks"]').inner_text(),
        )
        record(
            "T04 Mock Server",
            "顯示 SpringEL 條件規則與 ${...} 樣板回應",
            "#root['amount']" in mock_text and "${" in mock_text,
        )
        record(
            "T04 Mock Server",
            "提供全域 Chaos 注入 (Global 500 / Biz Fail / Delay)",
            all(k in mock_text for k in ["Global 500", "Biz Fail", "Delay"]),
        )

        # Dry-Run
        page.get_by_test_id("btn-mock-dry-run").click()
        page.wait_for_timeout(1500)
        shot(page, out, "mock-server-dry-run")
        dry_text = page.locator("main").inner_text()
        record("T04 Mock Server", "Dry-Run 可執行並輸出稽核結果",
               "Dry-Run" in dry_text and len(dry_text) > 0)

        # Chaos: Global 500 → chaos override badge 改變
        page.get_by_role("button", name="Global 500").click()
        page.wait_for_timeout(900)
        chaos_badge = page.locator('[data-testid="proj-sim-tab-mocks"]').inner_text()
        shot(page, out, "mock-server-chaos-enabled")
        record("T04 Mock Server", "啟用 Global 500 Chaos 後 badge 更新",
               "⚡" in chaos_badge, chaos_badge.replace("\n", " "))
        page.get_by_role("button", name="清除全部").click()
        page.wait_for_timeout(700)

        # ------------------------------------------------------------------
        # T05 劇本 E2E
        # ------------------------------------------------------------------
        page.get_by_test_id("proj-sim-tab-scenarios").click()
        page.wait_for_timeout(1500)
        shot(page, out, "scenarios-tab")
        scen_text = page.locator("main").inner_text()
        record(
            "T05 劇本 E2E",
            "列出 21 個情境",
            "(21)" in page.locator('[data-testid="proj-sim-tab-scenarios"]').inner_text(),
        )
        record(
            "T05 劇本 E2E",
            "含成功 / 補償 / 失敗 / 冪等 等情境分類",
            all(k in scen_text for k in ["SUCCESS", "ROLLED_BACK", "CANCEL_REJECTED"]),
        )

        # 執行單一劇本 A1
        page.get_by_test_id("btn-run-scenario-A1").click()
        page.wait_for_timeout(3000)
        shot(page, out, "scenarios-single-run")
        single_text = page.locator("main").inner_text()
        record("T05 劇本 E2E", "可執行單一劇本 (A1) 並顯示結果",
               "PASS" in single_text or "FAIL" in single_text)

        # 全部執行
        page.get_by_test_id("btn-run-all-project-scenarios").click()
        page.wait_for_timeout(20000)
        shot(page, out, "scenarios-run-all")
        matrix = page.get_by_test_id("project-scenario-matrix-summary")
        record("T05 劇本 E2E", "全部執行後產生斷言矩陣摘要", matrix.count() == 1)
        if matrix.count() == 1:
            mt = matrix.inner_text().replace("\n", " ")
            record("T05 劇本 E2E", "矩陣顯示 PASS/FAIL 計數與覆蓋率",
                   "PASS" in mt and "%" in mt, mt[:160])

        # ------------------------------------------------------------------
        # T06 狀態與稽核
        # ------------------------------------------------------------------
        page.get_by_test_id("proj-sim-tab-audit").click()
        page.wait_for_timeout(1500)
        shot(page, out, "audit-tab")
        audit_text = page.locator("main").inner_text()
        record(
            "T06 狀態與稽核",
            "顯示 6 項 KPI (總數/SU/FA/UN/Locks/Cases)",
            all(k in audit_text for k in ["執行總筆數", "成功", "失敗", "待恢復", "Locks", "Cases"]),
        )
        record(
            "T06 狀態與稽核",
            "顯示交易實例清單與狀態",
            "omni_cash_transaction" in audit_text and "SUCCESS" in audit_text,
        )
        record(
            "T06 狀態與稽核",
            "顯示多主機對帳視圖",
            "對帳" in audit_text or "Reconciliation" in audit_text,
        )
        record(
            "T06 狀態與稽核",
            "顯示異常工單四眼覆核 (Maker-Checker)",
            "Maker" in audit_text or "覆核" in audit_text,
        )

        # ------------------------------------------------------------------
        # T07 契約診斷
        # ------------------------------------------------------------------
        page.get_by_test_id("proj-sim-tab-validator").click()
        page.wait_for_timeout(1500)
        shot(page, out, "validator-tab")
        val_text = page.locator("main").inner_text()
        record(
            "T07 契約診斷",
            "顯示驗證報告 (badge=✓)",
            "(✓)" in page.locator('[data-testid="proj-sim-tab-validator"]').inner_text(),
        )
        record("T07 契約診斷", "報告內容非空", len(val_text.strip()) > 40)
        record(
            "T07 契約診斷",
            "列出已註冊 Bean 與沙箱 Mock Bean",
            "auditLogService" in val_text and "mock.js" in val_text,
        )
        record(
            "T07 契約診斷",
            "可檢視已載入的專案檔案原始內容",
            "specs/external" in val_text or "23 檔" in val_text,
        )

        # ------------------------------------------------------------------
        # T08 執行設定對話框
        # ------------------------------------------------------------------
        page.get_by_test_id("proj-sim-tab-api-flow").click()
        page.wait_for_timeout(500)
        page.get_by_label("專案模擬器設定").click()
        page.wait_for_timeout(800)
        shot(page, out, "settings-dialog")
        dlg = page.locator("dialog")
        record("T08 執行設定", "設定對話框可開啟", dlg.is_visible())
        dlg_text = dlg.inner_text()
        record(
            "T08 執行設定",
            "包含驗證模式 / 成功碼 / Remote URL / PII / Mock Bean 選項",
            all(
                k in dlg_text
                for k in ["OpenAPI", "Success Codes", "Remote Mock Server", "PII", "Mock Bean"]
            ),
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

        # 切換為 STRICT 並套用
        dlg.locator("select").first.select_option("STRICT")
        dlg.get_by_role("button", name="套用設定").click()
        page.wait_for_timeout(1000)
        strict_text = page.locator("main").inner_text()
        record("T08 執行設定", "切換為 STRICT 模式後 Ribbon 反映設定",
               "STRICT" in strict_text)
        shot(page, out, "settings-applied-strict")

        # 還原為 WARN
        page.get_by_label("專案模擬器設定").click()
        page.wait_for_timeout(700)
        page.locator("dialog select").first.select_option("WARN")
        page.locator("dialog").get_by_role("button", name="套用設定").click()
        page.wait_for_timeout(800)

        # ------------------------------------------------------------------
        # T09 重設狀態
        # ------------------------------------------------------------------
        page.get_by_test_id("btn-project-sim-reset").click()
        page.wait_for_timeout(1200)
        page.get_by_test_id("proj-sim-tab-audit").click()
        page.wait_for_timeout(1200)
        shot(page, out, "audit-after-reset")
        after_reset = page.locator("main").inner_text()
        record("T09 重設狀態", "重設後執行總筆數歸零",
               re.search(r"執行總筆數\s*\n?\s*0", after_reset) is not None)

        # ------------------------------------------------------------------
        # T10 鍵盤導覽 + 畫布回推
        # ------------------------------------------------------------------
        page.get_by_test_id("proj-sim-tab-api-flow").focus()
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(600)
        selected = page.locator('[role="tab"][aria-selected="true"]').inner_text()
        record("T10 鍵盤導覽", "ArrowRight 切換至下一分頁", "Mock Server" in selected, selected.strip())
        page.keyboard.press("End")
        page.wait_for_timeout(500)
        selected_end = page.locator('[role="tab"][aria-selected="true"]').inner_text()
        record("T10 鍵盤導覽", "End 跳至最後一分頁", "契約診斷" in selected_end, selected_end.strip())

        # 畫布編輯按鈕：把專案狀態機推回設計器
        page.get_by_role("button", name="畫布編輯").click()
        page.wait_for_timeout(2500)
        shot(page, out, "pushed-back-to-designer")
        pushed = page.locator("main").inner_text()
        record(
            "T10 畫布回推",
            "「畫布編輯」可將專案狀態機推回畫布設計器",
            "ValidateInput" in pushed and "InvokeDepositSubflow" in pushed,
        )

        # --- T10b 版本來源標示（建議 2）---
        version_titles = page.locator("span[title]").evaluate_all(
            "els => els.map(e => ({ t: e.getAttribute('title'), txt: e.textContent.trim() }))"
        )
        machine_ver = [
            v
            for v in version_titles
            if v["txt"].startswith("v") and "Version" in (v["t"] or "")
        ]
        record(
            "T10b 版本標示",
            "設計器的狀態機版本有 tooltip 說明其來源",
            len(machine_ver) >= 1,
            " | ".join(f"{v['txt']}: {v['t'][:50]}" for v in machine_ver),
        )

        # --- T11 損毀的 localStorage 不得中斷載入（建議 3）---
        page.evaluate(
            "() => window.localStorage.setItem('seata_saga_custom_scenarios_v1', '{\"root\":')"
        )
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector('[data-testid="nav-view-project-simulate"]', timeout=25000)
        switch_to_project_sim(page)
        page.wait_for_timeout(1500)
        recovered = page.locator("main").inner_text()
        record(
            "T11 損毀儲存",
            "損毀的 localStorage 不會讓設計器載入失敗",
            page.get_by_test_id("nav-view-canvas").count() > 0
            and len(recovered.strip()) > 0,
            recovered[:60].replace("\n", " "),
        )
        cleared = page.evaluate(
            "() => window.localStorage.getItem('seata_saga_custom_scenarios_v1')"
        )
        record("T11 損毀儲存", "損毀的項目已被清除", cleared is None, str(cleared))
        shot(page, out, "recovered-from-corrupt-storage")

        ctx.close()
        browser.close()

    report = {
        "generatedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "total": len(RESULTS),
        "passed": sum(1 for r in RESULTS if r["ok"]),
        "failed": sum(1 for r in RESULTS if not r["ok"]),
        "consoleErrors": console_errors,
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
