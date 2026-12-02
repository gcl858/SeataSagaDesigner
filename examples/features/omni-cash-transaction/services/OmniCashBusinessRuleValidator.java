package com.example.platform.distribution.transfer.features;

import com.example.platform.common.SensitiveDataMasker;
import com.example.transfer.workflow.BusinessRuleValidator;
import com.example.transfer.workflow.OpenApiSchemaValidator.ValidationError;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * omni-cash-transaction 專屬業務規則驗證器（存放於 features/omni-cash-transaction/services/，由 Maven 動態裝配）。
 * 1. 前置輸入檢核：條件必填、金額 > 0、合法公曆日期、postingDate >= transactionDate、取消序號不得等於原序號
 * 2. 取消資格比對：原交易狀態/未取消、金額、身分證號、卡號與交易營業日一致性檢核
 */
@Component("omniCashBusinessRuleValidator")
public class OmniCashBusinessRuleValidator implements BusinessRuleValidator {

    private static final DateTimeFormatter STRICT_YYYYMMDD =
            DateTimeFormatter.ofPattern("uuuuMMdd").withResolverStyle(ResolverStyle.STRICT);

    @Override
    public String workflowId() {
        return "omni_cash_transaction";
    }

    @Override
    public List<ValidationError> validate(JsonNode payload) {
        List<ValidationError> errors = new ArrayList<>();
        String opType = payload.path("operationType").asText("");
        String seqNo = payload.path("sequenceNumber").asText("").trim();
        JsonNode origNode = payload.get("originalSequenceNumber");
        boolean hasOrig = origNode != null && !origNode.isNull() && !origNode.asText().trim().isEmpty();
        String origSeqNo = hasOrig ? origNode.asText().trim() : "";

        // 1. 條件必填檢核
        if ("B".equals(opType) && !hasOrig) {
            errors.add(new ValidationError(
                    "originalSequenceNumber",
                    "E0002",
                    "operationType=B 時 originalSequenceNumber 為必填"));
        } else if ("A".equals(opType) && hasOrig) {
            errors.add(new ValidationError(
                    "originalSequenceNumber",
                    "E0002",
                    "operationType=A 時不得填寫 originalSequenceNumber"));
        }

        // 2. 取消交易序號不得與原交易序號相同
        if ("B".equals(opType) && hasOrig && seqNo.equals(origSeqNo)) {
            errors.add(new ValidationError(
                    "originalSequenceNumber",
                    "E0006",
                    "取消交易序號不得與原交易序號相同"));
        }

        // 3. 金額必須 > 0
        String amountStr = payload.path("amount").asText("").trim();
        if (amountStr.matches("^[0-9]{1,12}$")) {
            try {
                if (new BigDecimal(amountStr).compareTo(BigDecimal.ZERO) <= 0) {
                    errors.add(new ValidationError(
                            "amount",
                            "E0003",
                            "交易金額必須大於 0"));
                }
            } catch (NumberFormatException ignored) {
                // 格式錯誤交由 Schema 驗證處理
            }
        }

        // 4. 合法公曆日期與 postingDate >= transactionDate
        LocalDate txDate = parseStrictDate(payload.path("transactionDate").asText("").trim(), "transactionDate", errors);
        LocalDate postDate = parseStrictDate(payload.path("postingDate").asText("").trim(), "postingDate", errors);
        if (txDate != null && postDate != null && postDate.isBefore(txDate)) {
            errors.add(new ValidationError(
                    "postingDate",
                    "E0005",
                    "入帳日 (postingDate) 不得早於交易日 (transactionDate)"));
        }

        return errors;
    }

    /**
     * 取消子流程呼叫：強制校驗原交易狀態、金額、身分證號、卡號與交易營業日是否與原交易一致。
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> validateCancellationMatch(
            Map<String, Object> request,
            Map<String, Object> originalTransaction) {
        Map<String, Object> res = new LinkedHashMap<>();
        List<Map<String, Object>> errors = new ArrayList<>();

        if (originalTransaction == null || !Boolean.TRUE.equals(originalTransaction.get("found"))) {
            errors.add(err("E0044", "查無原交易紀錄"));
            res.put("valid", false);
            res.put("message", "查無原交易紀錄");
            res.put("errors", errors);
            return res;
        }

        String origStatus = str(originalTransaction.get("finalStatus"));
        boolean alreadyCancelled = Boolean.TRUE.equals(originalTransaction.get("alreadyCancelled"));
        if (!"SUCCESS".equals(origStatus) || alreadyCancelled) {
            String msg = alreadyCancelled
                    ? "原交易已完成或正在取消，禁止重複取消"
                    : "原交易狀態非 SUCCESS (" + origStatus + ")，不得執行取消";
            errors.add(err("E0044", msg));
            res.put("valid", false);
            res.put("message", msg);
            res.put("errors", errors);
            return res;
        }

        Map<String, Object> origInput = originalTransaction.get("inputData") instanceof Map<?, ?> m
                ? (Map<String, Object>) m
                : Map.of();

        // 1. 金額一致檢核
        String reqAmount = str(request != null ? request.get("amount") : null);
        String origAmount = str(origInput.get("amount"));
        if (!origAmount.isEmpty() && !reqAmount.equals(origAmount)) {
            errors.add(err("E0041", "取消金額與原交易金額不符"));
        }

        // 2. 身分證號與卡號一致檢核（支援與脫敏值比對，不於狀態表外洩明文）
        String reqPartyId = str(request != null ? request.get("partyId") : null);
        String origPartyId = str(origInput.get("partyId"));
        if (!origPartyId.isEmpty() && !matchesPossiblyMasked(reqPartyId, origPartyId)) {
            errors.add(err("E0042", "取消交易身分證字號 (partyId) 與原交易不符"));
        }

        String reqCard = str(request != null ? request.get("creditcardid") : null);
        String origCard = str(origInput.get("creditcardid"));
        if (!origCard.isEmpty() && !matchesPossiblyMasked(reqCard, origCard)) {
            errors.add(err("E0042", "取消交易信用卡號 (creditcardid) 與原交易不符"));
        }

        // 3. 交易營業日一致檢核（限當日臨櫃取消）
        String reqTxDate = str(request != null ? request.get("transactionDate") : null);
        String origTxDate = str(origInput.get("transactionDate"));
        if (!origTxDate.isEmpty() && !reqTxDate.equals(origTxDate)) {
            errors.add(err("E0043", "跨營業日交易不得執行當日臨櫃取消 (原交易日=" + origTxDate + ")"));
        }

        if (!errors.isEmpty()) {
            String combinedMsg = String.valueOf(errors.get(0).get("message"));
            res.put("valid", false);
            res.put("message", combinedMsg);
            res.put("errors", errors);
            return res;
        }

        res.put("valid", true);
        res.put("message", "");
        return res;
    }

    private static boolean matchesPossiblyMasked(String rawReq, String storedOrig) {
        if (rawReq.equals(storedOrig)) {
            return true;
        }
        String maskedReq = SensitiveDataMasker.maskValue(rawReq);
        return maskedReq != null && maskedReq.equals(storedOrig);
    }

    private static LocalDate parseStrictDate(String raw, String field, List<ValidationError> errors) {
        if (!raw.matches("^[0-9]{8}$")) {
            return null; // 格式錯誤交由 Schema regex 處理
        }
        try {
            return LocalDate.parse(raw, STRICT_YYYYMMDD);
        } catch (DateTimeParseException e) {
            errors.add(new ValidationError(field, "E0004", field + " 非合法公曆日期: " + raw));
            return null;
        }
    }

    private static Map<String, Object> err(String code, String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("error_code", code);
        m.put("message", message);
        return m;
    }

    private static String str(Object v) {
        return v == null ? "" : String.valueOf(v).trim();
    }
}
