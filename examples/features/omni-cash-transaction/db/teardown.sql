-- ============================================
-- teardown.sql
-- Feature: omni-cash-transaction 特徵抽離清理腳本
-- 由 DBA 於特徵下線時手動執行
-- 2026-10 手動 SQL 模式：不再清理版本紀錄表，僅清理業務 View
-- ============================================

-- 清理業務對帳 View
DROP VIEW IF EXISTS vw_omni_cash_transaction_reconciliation;

-- （若未來新增業務相關 Table，於此處加 DROP TABLE 語句）

-- 注意事項：
-- 1. 本腳本僅清理 View；workflow_execution_log 紀錄由 AuditLogService 統一管理（7 年保留）
-- 2. 若需清理測試資料（amount 哨兵、CA_RB_/CC_RB_ 序號），另寫專屬清理腳本
-- 3. 執行前請先確認無業務方查詢正在使用該 View
