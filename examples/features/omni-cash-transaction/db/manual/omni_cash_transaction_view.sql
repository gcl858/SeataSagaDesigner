-- ============================================
-- omni_cash_transaction_view.sql (SQLite 版)
-- Feature: omni-cash-transaction (信用卡臨櫃現金繳款)
-- ============================================
DROP VIEW IF EXISTS vw_omni_cash_transaction_reconciliation;

CREATE VIEW IF NOT EXISTS vw_omni_cash_transaction_reconciliation AS
SELECT
    id,
    created_at,
    started_at,
    ended_at,
    duration_ms,
    workflow_id,
    workflow_version,
    business_key,
    process_instance_id,
    parent_instance_id,
    root_instance_id,
    correlation_id,
    engine_status,
    compensation_status,
    status,
    http_code,
    error_code,
    message,
    -- input_data 拆解 (乾淨 StartParams 入口，含遮罩後之 partyId)
    json_extract(input_data, '$.partyId') AS party_id,
    json_extract(input_data, '$.branchCode') AS branch_code,
    json_extract(input_data, '$.transactionDate') AS transaction_date,
    json_extract(input_data, '$.transactionDateTime') AS transaction_date_time,
    json_extract(input_data, '$.postingDayType') AS posting_day_type,
    json_extract(input_data, '$.postingDate') AS posting_date,
    json_extract(input_data, '$.paymentSourceCode') AS payment_source_code,
    json_extract(input_data, '$.operationType') AS operation_type,
    json_extract(input_data, '$.amount') AS amount,
    json_extract(input_data, '$.sequenceNumber') AS sequence_number,
    json_extract(input_data, '$.originalSequenceNumber') AS original_sequence_number,
    -- output_data 拆解 (結構化業務輸出)
    json_extract(output_data, '$.finalStatus') AS final_status,
    json_extract(output_data, '$.coreResult') AS core_result,
    json_extract(output_data, '$.creditCardResult') AS credit_card_result,
    json_extract(output_data, '$.rollbackResult') AS rollback_result,
    json_extract(output_data, '$.coreCancelResult') AS core_cancel_result,
    json_extract(output_data, '$.creditCardCancelResult') AS credit_card_cancel_result,
    json_extract(output_data, '$.cancelRollbackResult') AS cancel_rollback_result
FROM workflow_execution_log
WHERE workflow_id IN (
    'omni_cash_transaction',
    'repayment_cash_deposit',
    'repayment_cash_cancellation'
);
