-- ============================================
-- omni_cash_transaction_view.sql (SQL Server 2016+ T-SQL 版)
-- Feature: omni-cash-transaction (信用卡臨櫃現金繳款)
-- ============================================
CREATE OR ALTER VIEW dbo.vw_omni_cash_transaction_reconciliation AS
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
    JSON_VALUE(input_data, '$.partyId') AS party_id,
    JSON_VALUE(input_data, '$.branchCode') AS branch_code,
    JSON_VALUE(input_data, '$.transactionDate') AS transaction_date,
    JSON_VALUE(input_data, '$.transactionDateTime') AS transaction_date_time,
    JSON_VALUE(input_data, '$.postingDayType') AS posting_day_type,
    JSON_VALUE(input_data, '$.postingDate') AS posting_date,
    JSON_VALUE(input_data, '$.paymentSourceCode') AS payment_source_code,
    JSON_VALUE(input_data, '$.operationType') AS operation_type,
    JSON_VALUE(input_data, '$.amount') AS amount,
    JSON_VALUE(input_data, '$.sequenceNumber') AS sequence_number,
    JSON_VALUE(input_data, '$.originalSequenceNumber') AS original_sequence_number,
    JSON_VALUE(output_data, '$.finalStatus') AS final_status,
    JSON_QUERY(output_data, '$.coreResult') AS core_result,
    JSON_QUERY(output_data, '$.creditCardResult') AS credit_card_result,
    JSON_QUERY(output_data, '$.rollbackResult') AS rollback_result,
    JSON_QUERY(output_data, '$.coreCancelResult') AS core_cancel_result,
    JSON_QUERY(output_data, '$.creditCardCancelResult') AS credit_card_cancel_result,
    JSON_QUERY(output_data, '$.cancelRollbackResult') AS cancel_rollback_result
FROM dbo.workflow_execution_log
WHERE workflow_id IN (
    'omni_cash_transaction',
    'repayment_cash_deposit',
    'repayment_cash_cancellation'
);
