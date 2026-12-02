package com.example.platform.distribution.transfer.features;

import com.example.platform.common.SensitiveDataMasker;
import com.example.platform.mock.EmbeddedJdkMockHttpServer;
import com.example.platform.mock.MockTrafficEntry;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * omni-cash-transaction 完整整合測試（Spring Boot 4.1.2 + Seata Saga 2.6.0 Zero-TC + EmbeddedJdkMockHttpServer）。
 * 涵蓋全部 17 個標準場景（P1~P5, A1~A5, B1~B7）與 P0/P1 防呆、查詢、冪等重放、UN 先查後補與四眼管理 API。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
class OmniCashTransactionWorkflowTest {

    private static final String CARD = "4111222233334444";
    private static final String URL = "/Omni/" + CARD + "/Repayment/Execute";
    private static final String QUERY_URL_PREFIX = "/Omni/" + CARD + "/Repayment/";

    private static EmbeddedJdkMockHttpServer mockHostServer;
    private static int mockPort;
    private static Path tempDataDir;

    @Autowired
    private WebApplicationContext wac;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private MockMvc mockMvc;

    private static Path externalSpecsDir() {
        Path direct = Paths.get("features/omni-cash-transaction/specs/external");
        if (Files.isDirectory(direct)) {
            return direct.toAbsolutePath().normalize();
        }
        return Paths.get("../../features/omni-cash-transaction/specs/external").toAbsolutePath().normalize();
    }

    @BeforeAll
    static void startMockHostServer() throws IOException {
        tempDataDir = Files.createTempDirectory("seata-saga-test-data-");
        mockHostServer = new EmbeddedJdkMockHttpServer(List.of(externalSpecsDir()));
        mockHostServer.start();
        mockPort = mockHostServer.port();
    }

    @AfterAll
    static void stopMockHostServer() {
        if (mockHostServer != null) {
            mockHostServer.close();
        }
    }

    @DynamicPropertySource
    static void overrideProperties(DynamicPropertyRegistry registry) {
        registry.add("myhello.openapi.functions.callApiViaOpenAPI.port", () -> String.valueOf(mockPort));
        registry.add("myhello.openapi.functions.callApiViaOpenAPI.host", () -> "127.0.0.1");
        registry.add("myhello.openapi.functions.callApiViaOpenAPI.scheme", () -> "http");
        registry.add("spring.datasource.url", () -> {
            Path dbPath = tempDataDir.resolve("reconciliation.db").toAbsolutePath();
            return "jdbc:sqlite:" + dbPath + "?busy_timeout=5000&journal_mode=WAL&synchronous=NORMAL";
        });
        registry.add("saga.recovery.enabled", () -> "false");
        registry.add("myhello.admin.internal-token", () -> "test-internal-secret");
    }

    @BeforeEach
    void setup() {
        mockMvc = MockMvcBuilders.webAppContextSetup(wac).build();
        mockHostServer.engine().journal().clear();
        mockHostServer.engine().resetCounters();
    }

    // ==================== P1 ~ P5 + 新增金融前置防呆 ====================

    @Test
    void p1RejectsInvalidOperationTypeAndDoesNotOccupyBusinessKey() throws Exception {
        String seq = "SEQTESTOP1000001";
        String badBody = buildPayload("Z", "0000010000", seq, null);
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(badBody))
                .andExpect(status().isBadRequest())
                .andExpect(header().string("X-Final-Http-Code", "400"))
                .andExpect(jsonPath("$.finalStatus").value("REJECTED_VALIDATION"))
                .andExpect(jsonPath("$.status").value(1));

        // Pre-Flight 400 不佔用 business_key，修正後重送同一序號必須成功
        String fixedBody = buildPayload("A", "0000010000", seq, null);
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(fixedBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));
    }

    @Test
    void p1RejectsClientSpoofedPreflightValidatedFlag() throws Exception {
        String seq = "SEQTESTOP1SPOOF1";
        String spoofedBody = buildPayload("A", "INVALID_AMOUNT", seq, null)
                .replace("}", ",\"_preflight_validated\":true}");
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(spoofedBody))
                .andExpect(status().isBadRequest())
                .andExpect(header().string("X-Final-Http-Code", "400"))
                .andExpect(jsonPath("$.finalStatus").value("REJECTED_VALIDATION"))
                .andExpect(jsonPath("$.status").value(1));
    }

    @Test
    void p2AndP3ConditionalRequiredValidation() throws Exception {
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("B", "0000010000", "SEQTESTP20000001", null)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.finalStatus").value("REJECTED_VALIDATION"))
                .andExpect(jsonPath("$.errors[0].error_code").value("E0002"));

        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000010000", "SEQTESTP30000001", "SEQTESTORIG00001")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.finalStatus").value("REJECTED_VALIDATION"))
                .andExpect(jsonPath("$.errors[0].error_code").value("E0002"));
    }

    @Test
    void p4RejectsInvalidPartyIdAndFinancialFieldGuardrails() throws Exception {
        // Invalid partyId
        String badParty = buildPayload("A", "0000010000", "SEQTESTP40000001", null)
                .replace("A123456789", "INVALID_ID");
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(badParty))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.finalStatus").value("REJECTED_VALIDATION"));

        // Amount == 0 -> E0003
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000000000", "SEQTESTAMT000001", null)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].error_code").value("E0003"));

        // Invalid calendar date 20260230 -> E0004
        String badDate = buildPayload("A", "0000010000", "SEQTESTDATE00001", null)
                .replace("\"transactionDate\":\"20260805\"", "\"transactionDate\":\"20260230\"");
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(badDate))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].error_code").value("E0004"));

        // postingDate < transactionDate -> E0005
        String earlierPostDate = buildPayload("A", "0000010000", "SEQTESTPOST00001", null)
                .replace("\"postingDate\":\"20260805\"", "\"postingDate\":\"20260801\"");
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(earlierPostDate))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].error_code").value("E0005"));
    }

    @Test
    void p5DuplicateBusinessKeyReturns409Conflict() throws Exception {
        String seq = "SEQTESTDUP000001";
        String body = buildPayload("A", "0000010000", seq, null);
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));

        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.finalStatus").value("DUPLICATE_BUSINESS_KEY"));
    }

    // ==================== 重複業務鍵：必須寫入 L2 稽核資料庫 ====================

    @Test
    void duplicateBusinessKeyRejectionIsRecordedInL2AuditLog() throws Exception {
        String seq = "SEQTESTDUPAUD0001";
        String body = buildPayload("A", "0000010000", seq, null);
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));

        mockMvc.perform(post(URL)
                        .header("X-Correlation-Id", "cid-duplicate-bkey-test")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.finalStatus").value("DUPLICATE_BUSINESS_KEY"))
                .andExpect(jsonPath("$.businessKey").value(seq));

        // 409 拒絕必須留下 L2 稽核紀錄（error_code=E0008）
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT workflow_id, engine_status, status, http_code, error_code, correlation_id, business_key "
                        + "FROM workflow_execution_log WHERE business_key = ? AND error_code = 'E0008' "
                        + "ORDER BY id DESC",
                seq);
        assertThat(rows).isNotEmpty();
        Map<String, Object> row = rows.get(0);
        assertThat(row.get("workflow_id")).isEqualTo("omni_cash_transaction");
        assertThat(row.get("engine_status")).isEqualTo("PREFLIGHT");
        assertThat(row.get("status")).isEqualTo("REJECTED_VALIDATION");
        assertThat(row.get("http_code")).isEqualTo(409);
        assertThat(row.get("correlation_id")).isEqualTo("cid-duplicate-bkey-test");
        assertThat(row.get("business_key")).isEqualTo(seq);
    }

    @Test
    void duplicateBusinessKeyRejectionDoesNotShadowRealTransaction() throws Exception {
        String seq = "SEQTESTDUPQRY0001";
        String body = buildPayload("A", "0000010000", seq, null);
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));

        // 重送造成 409 後產生 PREFLIGHT 稽核列
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isConflict());

        // 查詢端點仍必須回傳「實際交易」結果，不可被拒絕紀錄覆蓋
        mockMvc.perform(get(QUERY_URL_PREFIX + seq))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.found").value(true))
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"))
                .andExpect(jsonPath("$.engineStatus").value("SU"))
                .andExpect(jsonPath("$.processInstanceId").value(
                        org.hamcrest.Matchers.not(org.hamcrest.Matchers.startsWith("PREFLIGHT-"))));
    }

    @Test
    void preflightRejectionDoesNotShadowRealTransactionOnQuery() throws Exception {
        String seq = "SEQTESTPFSHD0001";
        String body = buildPayload("A", "0000010000", seq, null);
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));

        // 以同一序號送一筆會被 Pre-Flight 拒絕的請求（amount 格式錯誤）
        String badBody = buildPayload("A", "INVALID_AMOUNT", seq, null);
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(badBody))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.finalStatus").value("REJECTED_VALIDATION"));

        // 查詢端點仍必須回傳「實際交易」結果（不得被 Pre-Flight 拒絕紀錄覆蓋）
        mockMvc.perform(get(QUERY_URL_PREFIX + seq))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.found").value(true))
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"))
                .andExpect(jsonPath("$.engineStatus").value("SU"));
    }

    // ==================== 格式錯誤請求：必須寫 log 與 L2 稽核 ====================

    @Test
    void malformedJsonIsRejectedAndRecordedInL2AuditLog() throws Exception {
        String malformed = "{\"partyId\":\"A123456789\",ss}";

        mockMvc.perform(post(URL)
                        .header("X-Correlation-Id", "cid-malformed-json-test")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(malformed))
                .andExpect(status().isBadRequest())
                .andExpect(header().string("X-Final-Http-Code", "400"))
                .andExpect(jsonPath("$.finalStatus").value("REJECTED_VALIDATION"))
                .andExpect(jsonPath("$.status").value(1))
                .andExpect(jsonPath("$.correlationId").value("cid-malformed-json-test"))
                .andExpect(jsonPath("$.errors[0].error_code").value("E0007"));

        // 格式錯誤必須留下 L2 稽核紀錄（PREFLIGHT 引擎狀態，不佔用業務唯一鍵）
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT workflow_id, engine_status, status, http_code, error_code, message, correlation_id "
                        + "FROM workflow_execution_log WHERE process_instance_id LIKE 'PREFLIGHT-%' "
                        + "AND error_code = 'E0007' ORDER BY created_at DESC");
        assertThat(rows).isNotEmpty();
        Map<String, Object> row = rows.get(0);
        assertThat(row.get("workflow_id")).isEqualTo("omni_cash_transaction");
        assertThat(row.get("engine_status")).isEqualTo("PREFLIGHT");
        assertThat(row.get("status")).isEqualTo("REJECTED_VALIDATION");
        assertThat(row.get("http_code")).isEqualTo(400);
        assertThat(row.get("correlation_id")).isEqualTo("cid-malformed-json-test");
        assertThat(String.valueOf(row.get("message"))).contains("JSON");
    }

    @Test
    void malformedJsonDoesNotOccupyBusinessKey() throws Exception {
        String seq = "SEQTESTMALFORM0001";
        String malformed = "{\"sequenceNumber\":\"" + seq + "\",ss}";

        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(malformed))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.finalStatus").value("REJECTED_VALIDATION"));

        // 修正後重送同一序號必須成功（格式錯誤未佔用 business_key）
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000010000", seq, null)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));
    }

    // ==================== A1 ~ A5 正向繳款全場景 ====================

    @Test
    void a1CompletesRepaymentWritesJournalCleansTypeAndSupportsGetQuery() throws Exception {
        String seq = "SEQTESTA10000001";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000011758", seq, null)))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Final-Http-Code", "200"))
                .andExpect(jsonPath("$.status").value(0))
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"))
                .andExpect(jsonPath("$.message").doesNotExist())
                .andExpect(jsonPath("$.errors").doesNotExist());

        // 驗證動態回顯與無 @type 汙染、個資已遮罩
        List<Map<String, Object>> execRows = jdbcTemplate.queryForList(
                "SELECT status, input_data, output_data FROM workflow_execution_log "
                        + "WHERE business_key = ? AND parent_instance_id IS NULL", seq);
        assertThat(execRows).hasSize(1);
        assertThat(execRows.get(0).get("status")).isEqualTo("SUCCESS");
        String inputJson = String.valueOf(execRows.get(0).get("input_data"));
        String outputJson = String.valueOf(execRows.get(0).get("output_data"));
        assertThat(inputJson).contains("A123****6789").doesNotContain("A123456789");
        assertThat(outputJson).doesNotContain("@type").doesNotContain("_global_transaction_");

        // 驗證 L2 子流程紀錄亦繼承寫入 business_key，而 L1 子實例維持 NULL（不影響唯一索引防重）
        List<Map<String, Object>> childExecRows = jdbcTemplate.queryForList(
                "SELECT workflow_id, business_key, status FROM workflow_execution_log "
                        + "WHERE business_key = ? AND parent_instance_id IS NOT NULL", seq);
        assertThat(childExecRows).hasSize(1);
        assertThat(childExecRows.get(0).get("workflow_id")).isEqualTo("repayment_cash_deposit");
        assertThat(childExecRows.get(0).get("business_key")).isEqualTo(seq);
        assertThat(childExecRows.get(0).get("status")).isEqualTo("SUCCESS");

        Integer l1ParentCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(1) FROM seata_state_machine_inst WHERE business_key = ? AND parent_id IS NULL",
                Integer.class, seq);
        Integer l1ChildWithBKeyCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(1) FROM seata_state_machine_inst WHERE business_key = ? AND parent_id IS NOT NULL",
                Integer.class, seq);
        assertThat(l1ParentCount).isEqualTo(1);
        assertThat(l1ChildWithBKeyCount).isZero();

        Integer l3ChildStepCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(1) FROM saga_step_journal WHERE business_key = ? AND parent_instance_id IS NOT NULL",
                Integer.class, seq);
        assertThat(l3ChildStepCount).isGreaterThanOrEqualTo(2);

        // 驗證 ValidateInput 在 seata_state_inst 中以 SU 記錄，且未污染 saga_step_journal
        Integer validateStateCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(1) FROM seata_state_inst s "
                        + "JOIN seata_state_machine_inst m ON s.machine_inst_id = m.id "
                        + "WHERE m.business_key = ? AND s.name = 'ValidateInput' AND s.status = 'SU'",
                Integer.class, seq);
        assertThat(validateStateCount).isEqualTo(1);
        Integer validateJournalCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(1) FROM saga_step_journal WHERE business_key = ? AND step_name = 'ValidateInput'",
                Integer.class, seq);
        assertThat(validateJournalCount).isZero();

        // 驗證 GET 單筆交易狀態查詢 API
        mockMvc.perform(get(QUERY_URL_PREFIX + seq))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.found").value(true))
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"))
                .andExpect(jsonPath("$.businessKey").value(seq));

        mockMvc.perform(get(QUERY_URL_PREFIX + "SEQ_NOT_EXIST_999"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.finalStatus").value("NOT_FOUND"));
    }

    @Test
    void a2CoreBusinessRejectionPreservesMessageAndErrorsOnHttp200() throws Exception {
        String seq = "SEQTESTA20000001";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000000001", seq, null)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value(1))
                .andExpect(jsonPath("$.finalStatus").value("FAILED"))
                .andExpect(jsonPath("$.message").value("核心入帳失敗"))
                .andExpect(jsonPath("$.errors[0].error_code").value("E0024"));
    }

    @Test
    void a3CreditCardRejectionCompensatesCoreAndPreservesErrorDetails() throws Exception {
        String seq = "SEQTESTA30000001";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000000002", seq, null)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value(1))
                .andExpect(jsonPath("$.finalStatus").value("ROLLED_BACK"))
                .andExpect(jsonPath("$.message").value("信用卡入帳失敗，已自動沖正核心入帳"))
                .andExpect(jsonPath("$.errors[0].error_code").value("E0031"));

        List<String> paths = mockHostServer.engine().journal().recent(20).stream()
                .map(MockTrafficEntry::path).toList();
        assertThat(paths).anyMatch(p -> p.contains("/CashDeposit/Execute"));
        assertThat(paths).anyMatch(p -> p.contains("/Repayment/Execute"));
        assertThat(paths).anyMatch(p -> p.contains("/CashDeposit/Rollback"));
    }

    @Test
    void a4RollbackFailedReturns409WithNonEmptyRootCauseAndOpensExceptionCase() throws Exception {
        String seq = "SEQTESTA40000001";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000000003", seq, null)))
                .andExpect(status().isConflict())
                .andExpect(header().string("X-Final-Http-Code", "409"))
                .andExpect(jsonPath("$.finalStatus").value("ROLLBACK_FAILED"))
                .andExpect(jsonPath("$.message").isNotEmpty())
                .andExpect(jsonPath("$.errors").isArray());

        // 驗證已自動開立持久化異常工單
        List<Map<String, Object>> cases = jdbcTemplate.queryForList(
                "SELECT case_id, exception_type, case_status FROM saga_exception_case WHERE business_key = ?", seq);
        assertThat(cases).hasSize(1);
        assertThat(cases.get(0).get("exception_type")).isEqualTo("ROLLBACK_FAILED");
        assertThat(cases.get(0).get("case_status")).isEqualTo("OPEN");

        // 驗證 :8080 內部管理 API 四眼覆核（Maker-Checker）
        String caseId = String.valueOf(cases.get(0).get("case_id"));
        // 未帶 Token -> 401
        mockMvc.perform(get("/internal/admin/cases"))
                .andExpect(status().isUnauthorized());

        // Maker 提交人工平帳
        mockMvc.perform(post("/internal/admin/cases/" + caseId + "/submit")
                        .header("X-Internal-Token", "test-internal-secret")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"MANUAL_RECONCILE\",\"makerId\":\"ops_alice\",\"voucherNo\":\"VCH-20261119-01\",\"note\":\"已於主機手工沖正\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.caseStatus").value("PENDING_APPROVAL"));

        // 同人自核 -> 400 違反四眼原則
        mockMvc.perform(post("/internal/admin/cases/" + caseId + "/approve")
                        .header("X-Internal-Token", "test-internal-secret")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"checkerId\":\"ops_alice\"}"))
                .andExpect(status().isBadRequest());

        // 另一位主管核准 -> 200 WRITTEN_OFF
        mockMvc.perform(post("/internal/admin/cases/" + caseId + "/approve")
                        .header("X-Internal-Token", "test-internal-secret")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"checkerId\":\"ops_bob\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.caseStatus").value("WRITTEN_OFF"));
    }

    @Test
    void a5CoreSystem500Returns200FailedWithMessage() throws Exception {
        String seq = "SEQTESTA50000001";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "999999999500", seq, null)))
                .andExpect(status().isAccepted())
                .andExpect(header().string("X-Final-Http-Code", "202"))
                .andExpect(jsonPath("$.finalStatus").value("PENDING_RECONCILIATION"))
                .andExpect(jsonPath("$.message").isNotEmpty());
    }

    // ==================== UN 逾時先查證後補償三種分支 ====================

    @Test
    void unCreditCardTimeoutQueryConfirmsSuccessAvoidsRollback() throws Exception {
        String seq = "SEQTESTUN0000007";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000000007", seq, null)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));

        List<String> paths = mockHostServer.engine().journal().recent(20).stream()
                .map(MockTrafficEntry::path).toList();
        assertThat(paths).anyMatch(p -> p.contains("/Repayment/Query"));
        assertThat(paths).noneMatch(p -> p.contains("/CashDeposit/Rollback"));
    }

    @Test
    void unCreditCardTimeoutQueryConfirmsNotFoundSafelyRollsBack() throws Exception {
        String seq = "SEQTESTUN0000008";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000000008", seq, null)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("ROLLED_BACK"));

        List<String> paths = mockHostServer.engine().journal().recent(20).stream()
                .map(MockTrafficEntry::path).toList();
        assertThat(paths).anyMatch(p -> p.contains("/Repayment/Query"));
        assertThat(paths).anyMatch(p -> p.contains("/CashDeposit/Rollback"));
    }

    @Test
    void unCreditCardTimeoutAndQueryTimeoutEntersPendingReconciliationAndOpensCase() throws Exception {
        String seq = "SEQTESTUN0000009";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000000009", seq, null)))
                .andExpect(status().isAccepted())
                .andExpect(header().string("X-Final-Http-Code", "202"))
                .andExpect(jsonPath("$.finalStatus").value("PENDING_RECONCILIATION"))
                .andExpect(jsonPath("$.message").isNotEmpty());

        Integer openCases = jdbcTemplate.queryForObject(
                "SELECT COUNT(1) FROM saga_exception_case WHERE business_key = ? AND exception_type = 'PENDING_RECONCILIATION'",
                Integer.class, seq);
        assertThat(openCases).isEqualTo(1);
    }

    // ==================== B1 ~ B7 主動取消與防呆全場景 ====================

    @Test
    void b1B4AndCancellationMatchGuardrails() throws Exception {
        String origSeq = "SEQTESTB1ORIG001";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000010000", origSeq, null)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));

        // 金額不符 -> 403 CANCEL_REJECTED (E0041)
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("B", "0000099999", "SEQTESTB1BADAMT1", origSeq)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.finalStatus").value("CANCEL_REJECTED"))
                .andExpect(jsonPath("$.errors[0].error_code").value("E0041"));

        // 跨營業日 -> 403 CANCEL_REJECTED (E0043)
        String crossDayCancel = buildPayload("B", "0000010000", "SEQTESTB1CROSSD1", origSeq)
                .replace("\"transactionDate\":\"20260805\"", "\"transactionDate\":\"20260806\"")
                .replace("\"postingDate\":\"20260805\"", "\"postingDate\":\"20260806\"");
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content(crossDayCancel))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.finalStatus").value("CANCEL_REJECTED"))
                .andExpect(jsonPath("$.errors[0].error_code").value("E0043"));

        // B1 正常取消 -> 200 CANCELLED
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("B", "0000010000", "SEQTESTB1CANC001", origSeq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("CANCELLED"));

        // B4 重複取消 -> 403 CANCEL_REJECTED
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("B", "0000010000", "SEQTESTB4CANC002", origSeq)))
                .andExpect(status().isForbidden())
                .andExpect(header().string("X-Final-Http-Code", "403"))
                .andExpect(jsonPath("$.finalStatus").value("CANCEL_REJECTED"));
    }

    @Test
    void b2LookupFailureAndB3CancelNonSuccessOriginal() throws Exception {
        // B2: 查無原交易 -> 500 LOOKUP_FAILED
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("B", "0000010000", "SEQTESTB2CANC001", "NONEXISTORIG0001")))
                .andExpect(status().isInternalServerError())
                .andExpect(header().string("X-Final-Http-Code", "500"))
                .andExpect(jsonPath("$.finalStatus").value("LOOKUP_FAILED"));

        // B3: 原交易為 FAILED -> 403 CANCEL_REJECTED
        String failedOrig = "SEQTESTB3FAIL001";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000000001", failedOrig, null)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("FAILED"));

        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("B", "0000000001", "SEQTESTB3CANC001", failedOrig)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.finalStatus").value("CANCEL_REJECTED"));
    }

    @Test
    void b5CancelCoreFailsReleasesLockAndPreservesMessage() throws Exception {
        String origSeq = "SEQTESTB5ORIG001";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000000004", origSeq, null)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));

        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("B", "0000000004", "SEQTESTB5CANC001", origSeq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("CANCEL_FAILED"))
                .andExpect(jsonPath("$.message").value("核心沖正失敗"));

        // 確認 ACTIVE 鎖已自動釋放
        Integer lockCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(1) FROM workflow_business_lock WHERE lock_key = ?", Integer.class, origSeq);
        assertThat(lockCount).isZero();
    }

    @Test
    void b6CancelCreditCardFailsCallsCoreRestoreAndReleasesLock() throws Exception {
        String origSeq = "SEQTESTB6ORIG001";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000000005", origSeq, null)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));

        mockHostServer.engine().journal().clear();
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("B", "0000000005", "SEQTESTB6CANC001", origSeq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("CANCEL_ROLLED_BACK"))
                .andExpect(jsonPath("$.message").value("信用卡沖銷失敗，已自動回補核心沖正"));

        // 驗證補償呼叫的是獨立 /CashDeposit/Restore 而非二次 /CashDeposit/Rollback！
        List<String> paths = mockHostServer.engine().journal().recent(20).stream()
                .map(MockTrafficEntry::path).toList();
        assertThat(paths).anyMatch(p -> p.contains("/CashDeposit/Restore"));

        Integer lockCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(1) FROM workflow_business_lock WHERE lock_key = ?", Integer.class, origSeq);
        assertThat(lockCount).isZero();
    }

    @Test
    void b7CancelRestoreFailsReturns409WithDiagnosticsAndOpensCase() throws Exception {
        String origSeq = "SEQTESTB7ORIG001";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("A", "0000000006", origSeq, null)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));

        String cancelSeq = "SEQTESTB7CANC001";
        mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON)
                        .content(buildPayload("B", "0000000006", cancelSeq, origSeq)))
                .andExpect(status().isConflict())
                .andExpect(header().string("X-Final-Http-Code", "409"))
                .andExpect(jsonPath("$.finalStatus").value("CANCEL_ROLLBACK_FAILED"))
                .andExpect(jsonPath("$.message").isNotEmpty());

        Integer caseCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(1) FROM saga_exception_case WHERE business_key = ?", Integer.class, cancelSeq);
        assertThat(caseCount).isEqualTo(1);
    }

    // ==================== 三態冪等重放 + 熱重載 + URI 遮罩 ====================

    @Test
    void idempotentReplayModeReplaysIdenticalRequestAndRejectsConflictingPayload() throws Exception {
        String seq = "SEQTESTREPLAY001";
        String body = buildPayload("A", "0000010000", seq, null);

        mockMvc.perform(post(URL)
                        .header("X-Idempotency-Mode", "replay")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));

        // 同 key + 同請求指紋 ➔ 直接重放原回應並附帶 X-Idempotent-Replay: true
        mockMvc.perform(post(URL)
                        .header("X-Idempotency-Mode", "replay")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Idempotent-Replay", "true"))
                .andExpect(jsonPath("$.finalStatus").value("SUCCESS"));

        // 同 key + 不同金額指紋 ➔ 409 IDEMPOTENCY_CONFLICT
        String diffBody = buildPayload("A", "0000020000", seq, null);
        mockMvc.perform(post(URL)
                        .header("X-Idempotency-Mode", "replay")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(diffBody))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.finalStatus").value("IDEMPOTENCY_CONFLICT"));
    }

    @Test
    void internalAdminFeatureReloadAndUriMaskingWork() throws Exception {
        assertThat(SensitiveDataMasker.maskUri("/Omni/4111222233334444/Repayment/Execute"))
                .isEqualTo("/Omni/4111****4444/Repayment/Execute");
        assertThat(SensitiveDataMasker.maskUri("/Omni/A123456789/Repayment/Execute"))
                .isEqualTo("/Omni/A123****6789/Repayment/Execute");

        mockMvc.perform(post("/internal/admin/features/reload")
                        .header("X-Internal-Token", "test-internal-secret"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reloaded").value(true));
    }

    private static String buildPayload(String opType, String amount, String seq, String origSeq) {
        String origField = origSeq == null ? "null" : "\"" + origSeq + "\"";
        return "{"
                + "\"partyId\":\"A123456789\","
                + "\"branchCode\":\"070\","
                + "\"transactionDate\":\"20260805\","
                + "\"transactionDateTime\":\"15061655\","
                + "\"postingDayType\":\"A\","
                + "\"postingDate\":\"20260805\","
                + "\"paymentSourceCode\":\"2500P\","
                + "\"operationType\":\"" + opType + "\","
                + "\"amount\":\"" + amount + "\","
                + "\"sequenceNumber\":\"" + seq + "\","
                + "\"originalSequenceNumber\":" + origField
                + "}";
    }
}
