import type { CodegenOptions, FeatureBlueprintIR, GeneratedFile } from '../../ir/types';

function pkgPath(basePackage: string): string {
  return basePackage.replace(/\./g, '/');
}

function javaFile(
  path: string,
  content: string,
  category: GeneratedFile['category'],
  description: string,
  ownership: GeneratedFile['ownership'] = 'generated-managed'
): GeneratedFile {
  return {
    path,
    content: content.trimStart(),
    category,
    ownership,
    language: 'java',
    description,
  };
}

export function emitPlatformSpiFiles(options: CodegenOptions): GeneratedFile[] {
  const bp = options.basePackage;
  const p = pkgPath(bp);
  const root = `platform-spi/src/main/java/${p}/spi`;
  const files: GeneratedFile[] = [];

  files.push(
    javaFile(
      `${root}/ValidationError.java`,
      `package ${bp}.spi;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Standard pre-flight / business-rule validation error item.
 */
public record ValidationError(
        String field,
        @JsonProperty("error_code") String errorCode,
        String message
) {
    public Map<String, Object> toMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("field", field);
        m.put("error_code", errorCode);
        m.put("message", message);
        return m;
    }
}
`,
      'platform-spi',
      'SPI validation error record'
    )
  );

  files.push(
    javaFile(
      `${root}/BusinessRuleValidator.java`,
      `package ${bp}.spi;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;

/**
 * SPI implemented by Feature modules to perform domain-specific pre-flight request validation.
 */
public interface BusinessRuleValidator {
    String workflowId();

    List<ValidationError> validate(JsonNode payload);
}
`,
      'platform-spi',
      'SPI interface for Feature business rule validators'
    )
  );

  files.push(
    javaFile(
      `${root}/SensitiveDataMasker.java`,
      `package ${bp}.spi;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * Deterministic PII masking utility shared across platform-core and feature modules.
 */
public final class SensitiveDataMasker {
    private static final Set<String> SENSITIVE_KEYS = Set.of(
            "partyid", "creditcardid", "cardno", "cardnumber", "accountno", "accountnumber",
            "idnumber", "nationalid", "ssn", "mobile", "phone", "password", "token", "secret"
    );

    private SensitiveDataMasker() {}

    public static String maskValue(String raw) {
        if (raw == null) return null;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return "";
        if (trimmed.length() <= 4) {
            return "*".repeat(trimmed.length());
        }
        if (trimmed.length() <= 10) {
            return trimmed.substring(0, 2) + "*".repeat(trimmed.length() - 4) + trimmed.substring(trimmed.length() - 2);
        }
        return trimmed.substring(0, 4) + "*".repeat(trimmed.length() - 8) + trimmed.substring(trimmed.length() - 4);
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> maskMap(Map<String, Object> source) {
        if (source == null) return Map.of();
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<String, Object> entry : source.entrySet()) {
            String key = entry.getKey();
            Object val = entry.getValue();
            if (val instanceof Map<?, ?> nested) {
                out.put(key, maskMap((Map<String, Object>) nested));
            } else if (val instanceof String s && isSensitiveKey(key)) {
                out.put(key, maskValue(s));
            } else {
                out.put(key, val);
            }
        }
        return out;
    }

    public static boolean isSensitiveKey(String key) {
        if (key == null) return false;
        String norm = key.toLowerCase().replaceAll("[^a-z0-9]", "");
        return SENSITIVE_KEYS.contains(norm);
    }
}
`,
      'platform-spi',
      'PII masking helper shared by platform and features'
    )
  );

  files.push(
    javaFile(
      `${root}/StepOutcome.java`,
      `package ${bp}.spi;

/**
 * Execution outcome classification for an orchestration step.
 */
public enum StepOutcome {
    /** Succeeded / committed */
    SU,
    /** Definitively failed */
    FA,
    /** Unknown / timeout / unconfirmed */
    UN,
    /** Skipped */
    SK
}
`,
      'platform-spi',
      'Step outcome enum'
    )
  );

  files.push(
    javaFile(
      `${root}/ExecutionContext.java`,
      `package ${bp}.spi;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Mutable execution context passed across pure Java orchestration flows and sub-flows.
 * Carries request fields, intermediate step results, correlation metadata, and final HTTP status.
 */
public class ExecutionContext {
    private final String executionId;
    private final String workflowId;
    private final String businessKey;
    private final String correlationId;
    private final Map<String, Object> data;

    public ExecutionContext(
            String executionId,
            String workflowId,
            String businessKey,
            String correlationId,
            Map<String, Object> initialData
    ) {
        this.executionId = executionId;
        this.workflowId = workflowId;
        this.businessKey = businessKey;
        this.correlationId = correlationId;
        this.data = new LinkedHashMap<>();
        if (initialData != null) {
            this.data.putAll(initialData);
        }
        this.data.putIfAbsent("_executionId", executionId);
        this.data.putIfAbsent("_workflowId", workflowId);
        this.data.putIfAbsent("_businessKey", businessKey);
        this.data.putIfAbsent("_correlationId", correlationId);
    }

    public String getExecutionId() { return executionId; }
    public String getWorkflowId() { return workflowId; }
    public String getBusinessKey() { return businessKey; }
    public String getCorrelationId() { return correlationId; }

    public Map<String, Object> asMap() { return data; }

    public Object get(String key) { return data.get(key); }

    public String getString(String key) {
        Object v = data.get(key);
        return v == null ? null : String.valueOf(v);
    }

    public void put(String key, Object value) {
        data.put(key, value);
    }

    public void putAll(Map<String, Object> values) {
        if (values != null) {
            data.putAll(values);
        }
    }

    public ExecutionContext deriveChild(String childWorkflowId, Map<String, Object> childInput) {
        Map<String, Object> merged = new LinkedHashMap<>(this.data);
        if (childInput != null) {
            merged.putAll(childInput);
        }
        return new ExecutionContext(this.executionId, childWorkflowId, this.businessKey, this.correlationId, merged);
    }
}
`,
      'platform-spi',
      'Mutable execution context for pure Java orchestration'
    )
  );

  files.push(
    javaFile(
      `${root}/CompensationScope.java`,
      `package ${bp}.spi;

import java.util.List;

/**
 * Lightweight LIFO compensation scope replacing external Saga state-machine engines.
 * Forward steps register rollback lambdas immediately upon commitment; failure handlers
 * unwind them in reverse order while recording every rollback attempt into L3 step journals.
 */
public interface CompensationScope {
    @FunctionalInterface
    interface CompensationAction {
        StepOutcome compensate() throws Exception;
    }

    record CompensationEntryResult(
            String forwardStepName,
            String compensationStepName,
            StepOutcome outcome,
            String errorMessage
    ) {}

    record CompensationReport(
            boolean allSucceeded,
            List<CompensationEntryResult> results
    ) {}

    void register(String forwardStepName, String compensationStepName, CompensationAction action);

    CompensationReport compensateAll();

    boolean hasRegisteredActions();
}
`,
      'platform-spi',
      'LIFO compensation scope SPI'
    )
  );

  files.push(
    javaFile(
      `${root}/NormalizedHostResponse.java`,
      `package ${bp}.spi;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Normalized response returned by external host HTTP calls so pure Java orchestration
 * flows can evaluate status rules deterministically without boilerplate.
 */
public record NormalizedHostResponse(
        int httpCode,
        String status,
        String errorCode,
        String message,
        Map<String, Object> body
) {
    public Map<String, Object> toMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        if (body != null) {
            m.putAll(body);
        }
        m.put("httpCode", httpCode);
        m.put("httpcode", httpCode);
        m.put("status", status);
        if (errorCode != null) {
            m.putIfAbsent("errorCode", errorCode);
            m.putIfAbsent("error_code", errorCode);
        }
        if (message != null) {
            m.putIfAbsent("message", message);
        }
        return m;
    }
}
`,
      'platform-spi',
      'Normalized external host response DTO'
    )
  );

  files.push(
    javaFile(
      `${root}/ExternalOperationDescriptor.java`,
      `package ${bp}.spi;

/**
 * Declarative descriptor registered by Feature modules to map external operationId to HTTP route & base URL.
 */
public record ExternalOperationDescriptor(
        String opId,
        String hostKey,
        String method,
        String baseUrl,
        String pathTemplate
) {}
`,
      'platform-spi',
      'Descriptor for external host operations'
    )
  );

  files.push(
    javaFile(
      `${root}/ExternalApiClient.java`,
      `package ${bp}.spi;

import java.util.Map;

/**
 * Platform HTTP client abstraction used by generated Feature host clients and orchestration steps.
 */
public interface ExternalApiClient {
    NormalizedHostResponse invokeOperation(String opId, Map<String, Object> payload);

    NormalizedHostResponse invokeHttp(
            String method,
            String baseUrl,
            String pathTemplate,
            Map<String, String> pathParams,
            Map<String, String> queryParams,
            Map<String, String> headers,
            Object body
    );
}
`,
      'platform-spi',
      'External API HTTP client SPI'
    )
  );

  files.push(
    javaFile(
      `${root}/WorkflowBusinessLockService.java`,
      `package ${bp}.spi;

import java.util.Map;

/**
 * Persistent business-level lock SPI (e.g., preventing concurrent cancellation of the same original transaction).
 */
public interface WorkflowBusinessLockService {
    Map<String, Object> acquireLock(String workflowId, String lockType, String targetKey, String ownerSeq);

    boolean commitLock(String workflowId, String lockType, String targetKey, String ownerSeq);

    boolean releaseLock(String workflowId, String lockType, String targetKey, String ownerSeq);

    boolean isBusinessLocked(String workflowId, String lockType, String targetKey);
}
`,
      'platform-spi',
      'Business lock SPI'
    )
  );

  files.push(
    javaFile(
      `${root}/AuditLogService.java`,
      `package ${bp}.spi;

import java.util.Map;

/**
 * L3 step execution journal & transaction lookup SPI.
 */
public interface AuditLogService {
    Map<String, Object> queryByBusinessKey(String workflowId, String businessKey);

    void recordStep(
            String executionId,
            String workflowId,
            String businessKey,
            String correlationId,
            String stepName,
            String phase,
            String forwardStepName,
            String status,
            Object inputData,
            Object outputData,
            String errorMessage,
            long durationMs
    );
}
`,
      'platform-spi',
      'Audit log and step journal SPI'
    )
  );

  files.push(
    javaFile(
      `${root}/OpsAlertService.java`,
      `package ${bp}.spi;

/**
 * Operations alert & exception case escalation SPI (for UNKNOWN / COMPENSATION_FAILED states).
 */
public interface OpsAlertService {
    void sendAlert(
            String workflowId,
            String businessKey,
            String sequenceNumber,
            String finalStatus,
            String message,
            Object extra
    );
}
`,
      'platform-spi',
      'Operations alert SPI'
    )
  );

  files.push(
    javaFile(
      `${root}/FeatureOrchestrator.java`,
      `package ${bp}.spi;

import java.util.Map;

/**
 * Pure Java orchestration entry point implemented by each Feature module's root orchestrator.
 */
public interface FeatureOrchestrator {
    String workflowId();

    Map<String, Object> execute(ExecutionContext context);
}
`,
      'platform-spi',
      'Feature orchestrator SPI'
    )
  );

  files.push(
    javaFile(
      `${root}/FeatureModuleDescriptor.java`,
      `package ${bp}.spi;

import java.util.List;

/**
 * Metadata registered by every pluggable Feature module for dynamic discovery & governance.
 */
public record FeatureModuleDescriptor(
        String featureId,
        String displayName,
        String version,
        String rootWorkflowId,
        String businessKeyField,
        String businessKeyMode,
        List<String> alertStatuses
) {}
`,
      'platform-spi',
      'Pluggable feature module descriptor record'
    )
  );

  files.push(
    javaFile(
      `${root}/ReconciliationProfileProvider.java`,
      `package ${bp}.spi;

import java.util.List;

/**
 * Declares host reconciliation metadata for a Feature module.
 */
public record ReconciliationProfileProvider(
        String featureId,
        String workflowId,
        String businessKeyField,
        int cutoffToleranceDays,
        List<String> hostIds
) {}
`,
      'platform-spi',
      'Reconciliation profile SPI record'
    )
  );

  files.push(
    javaFile(
      `${root}/EntryApiGateway.java`,
      `package ${bp}.spi;

import org.springframework.http.ResponseEntity;
import java.util.Map;

/**
 * Platform entry API gateway handling correlation ID, pre-flight validation, business-key
 * idempotency / concurrency guard, orchestrator execution, and business-key query.
 */
public interface EntryApiGateway {
    ResponseEntity<Map<String, Object>> executeWorkflow(
            String workflowId,
            String businessKeyField,
            String businessKeyMode,
            Map<String, Object> requestPayload,
            Map<String, String> headers
    );

    ResponseEntity<Map<String, Object>> queryByBusinessKey(
            String workflowId,
            String businessKey,
            Map<String, String> headers
    );
}
`,
      'platform-spi',
      'Platform EntryApiGateway SPI'
    )
  );

  return files;
}

export function emitPlatformCoreFiles(options: CodegenOptions): GeneratedFile[] {
  const bp = options.basePackage;
  const p = pkgPath(bp);
  const root = `platform-core/src/main/java/${p}/core`;
  const resRoot = `platform-core/src/main/resources`;
  const files: GeneratedFile[] = [];

  // 1. ExprOps: Null-safe expression runtime for transpiled SpEL/Groovy expressions
  files.push(
    javaFile(
      `${root}/runtime/ExprOps.java`,
      `package ${bp}.core.runtime;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Pattern;

/**
 * Pure Java null-safe expression helpers used by generated orchestration flows.
 */
public final class ExprOps {
    private ExprOps() {}

    public static boolean eq(Object a, Object b) {
        if (a == b) return true;
        if (a == null || b == null) return false;
        if (a instanceof Number && b instanceof Number) {
            return new BigDecimal(a.toString()).compareTo(new BigDecimal(b.toString())) == 0;
        }
        return Objects.equals(String.valueOf(a), String.valueOf(b));
    }

    public static boolean neq(Object a, Object b) {
        return !eq(a, b);
    }

    public static int compare(Object a, Object b) {
        if (a == null && b == null) return 0;
        if (a == null) return -1;
        if (b == null) return 1;
        try {
            return new BigDecimal(a.toString().trim()).compareTo(new BigDecimal(b.toString().trim()));
        } catch (NumberFormatException ignored) {
            return String.valueOf(a).compareTo(String.valueOf(b));
        }
    }

    public static boolean gt(Object a, Object b) { return compare(a, b) > 0; }
    public static boolean gte(Object a, Object b) { return compare(a, b) >= 0; }
    public static boolean lt(Object a, Object b) { return compare(a, b) < 0; }
    public static boolean lte(Object a, Object b) { return compare(a, b) <= 0; }

    public static boolean toBool(Object v) {
        if (v == null) return false;
        if (v instanceof Boolean b) return b;
        if (v instanceof Number n) return n.doubleValue() != 0.0;
        if (v instanceof String s) return !s.isBlank() && !"false".equalsIgnoreCase(s.trim());
        if (v instanceof Collection<?> c) return !c.isEmpty();
        if (v instanceof Map<?, ?> m) return !m.isEmpty();
        return true;
    }

    public static int toInt(Object v, int fallback) {
        if (v == null) return fallback;
        if (v instanceof Number n) return n.intValue();
        try {
            return Integer.parseInt(String.valueOf(v).trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    public static String str(Object v) {
        return v == null ? "" : String.valueOf(v);
    }

    public static Object elvis(Object primary, Object fallback) {
        if (primary == null) return fallback;
        if (primary instanceof String s && s.isEmpty()) return fallback;
        return primary;
    }

    public static boolean matches(Object target, Object regex) {
        if (target == null || regex == null) return false;
        return Pattern.compile(String.valueOf(regex)).matcher(String.valueOf(target)).matches();
    }

    public static boolean isEmpty(Object v) {
        if (v == null) return true;
        if (v instanceof String s) return s.isEmpty();
        if (v instanceof Collection<?> c) return c.isEmpty();
        if (v instanceof Map<?, ?> m) return m.isEmpty();
        return false;
    }

    @SuppressWarnings("unchecked")
    public static Object prop(Object target, String property) {
        if (target == null || property == null) return null;
        if (target instanceof Map<?, ?> m) {
            return m.get(property);
        }
        try {
            String getter = "get" + Character.toUpperCase(property.charAt(0)) + property.substring(1);
            return target.getClass().getMethod(getter).invoke(target);
        } catch (Exception ignored) {
            try {
                return target.getClass().getMethod(property).invoke(target);
            } catch (Exception ignored2) {
                return null;
            }
        }
    }

    public static Object index(Object target, Object idx) {
        if (target == null || idx == null) return null;
        if (target instanceof Map<?, ?> m) {
            return m.get(String.valueOf(idx));
        }
        if (target instanceof List<?> list) {
            int i = toInt(idx, -1);
            return (i >= 0 && i < list.size()) ? list.get(i) : null;
        }
        return null;
    }

    public static Map<String, Object> mapOf(Object... kvPairs) {
        Map<String, Object> map = new LinkedHashMap<>();
        for (int i = 0; i + 1 < kvPairs.length; i += 2) {
            map.put(String.valueOf(kvPairs[i]), kvPairs[i + 1]);
        }
        return map;
    }

    public static List<Object> listOf(Object... items) {
        List<Object> list = new ArrayList<>(items.length);
        for (Object item : items) {
            list.add(item);
        }
        return list;
    }
}
`,
      'platform-core',
      'Pure Java null-safe expression helper runtime'
    )
  );

  // 2. RetryExecutor
  files.push(
    javaFile(
      `${root}/runtime/RetryExecutor.java`,
      `package ${bp}.core.runtime;

import java.util.List;
import java.util.concurrent.Callable;

/**
 * Pure Java exponential-backoff retry executor for orchestration service steps.
 */
public final class RetryExecutor {
    private RetryExecutor() {}

    public static <T> T executeWithRetry(
            int maxAttempts,
            long initialIntervalMs,
            double backoffRate,
            List<String> retryableExceptionNames,
            Callable<T> action
    ) throws Exception {
        int attempts = Math.max(1, maxAttempts);
        long sleepMs = Math.max(0L, initialIntervalMs);
        Exception lastException = null;

        for (int attempt = 1; attempt <= attempts; attempt++) {
            try {
                return action.call();
            } catch (Exception ex) {
                lastException = ex;
                if (attempt >= attempts || !isRetryable(ex, retryableExceptionNames)) {
                    throw ex;
                }
                if (sleepMs > 0) {
                    try {
                        Thread.sleep(Math.min(sleepMs, 5_000L));
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        throw ex;
                    }
                    sleepMs = Math.round(sleepMs * Math.max(1.0, backoffRate));
                }
            }
        }
        throw lastException != null ? lastException : new IllegalStateException("Retry loop terminated unexpectedly");
    }

    private static boolean isRetryable(Throwable ex, List<String> names) {
        if (names == null || names.isEmpty()) return true;
        String cls = ex.getClass().getName();
        String simple = ex.getClass().getSimpleName();
        for (String n : names) {
            if (n == null) continue;
            if (n.contains("Throwable") || n.contains("Exception") || cls.equals(n) || simple.equals(n)) {
                return true;
            }
        }
        return false;
    }
}
`,
      'platform-core',
      'Exponential-backoff retry executor'
    )
  );

  // 3. DefaultCompensationScope
  files.push(
    javaFile(
      `${root}/runtime/DefaultCompensationScope.java`,
      `package ${bp}.core.runtime;

import ${bp}.spi.AuditLogService;
import ${bp}.spi.CompensationScope;
import ${bp}.spi.ExecutionContext;
import ${bp}.spi.StepOutcome;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;

/**
 * Thread-confined LIFO compensation scope for pure Java orchestration flows.
 */
public class DefaultCompensationScope implements CompensationScope {

    private record RegisteredCompensation(
            String forwardStepName,
            String compensationStepName,
            CompensationAction action
    ) {}

    private final Deque<RegisteredCompensation> stack = new ArrayDeque<>();
    private final ExecutionContext context;
    private final AuditLogService auditLogService;

    public DefaultCompensationScope(ExecutionContext context, AuditLogService auditLogService) {
        this.context = context;
        this.auditLogService = auditLogService;
    }

    @Override
    public void register(String forwardStepName, String compensationStepName, CompensationAction action) {
        stack.push(new RegisteredCompensation(forwardStepName, compensationStepName, action));
    }

    @Override
    public CompensationReport compensateAll() {
        List<CompensationEntryResult> results = new ArrayList<>();
        boolean allSucceeded = true;

        while (!stack.isEmpty()) {
            RegisteredCompensation entry = stack.pop();
            long start = System.currentTimeMillis();
            StepOutcome outcome = StepOutcome.FA;
            String errorMsg = null;
            try {
                outcome = entry.action().compensate();
                if (outcome != StepOutcome.SU) {
                    allSucceeded = false;
                }
            } catch (Exception ex) {
                allSucceeded = false;
                outcome = StepOutcome.FA;
                errorMsg = ex.getMessage();
            }
            long duration = System.currentTimeMillis() - start;
            if (auditLogService != null && context != null) {
                auditLogService.recordStep(
                        context.getExecutionId(),
                        context.getWorkflowId(),
                        context.getBusinessKey(),
                        context.getCorrelationId(),
                        entry.compensationStepName(),
                        "compensation",
                        entry.forwardStepName(),
                        outcome == StepOutcome.SU ? "COMMITTED" : "FAILED",
                        null,
                        null,
                        errorMsg,
                        duration
                );
            }
            results.add(new CompensationEntryResult(
                    entry.forwardStepName(),
                    entry.compensationStepName(),
                    outcome,
                    errorMsg
            ));
        }

        return new CompensationReport(allSucceeded, results);
    }

    @Override
    public boolean hasRegisteredActions() {
        return !stack.isEmpty();
    }
}
`,
      'platform-core',
      'LIFO compensation scope implementation'
    )
  );

  // 4. JPA Entities
  files.push(
    javaFile(
      `${root}/persistence/WorkflowExecutionEntity.java`,
      `package ${bp}.core.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "platform_workflow_execution")
public class WorkflowExecutionEntity {
    @Id
    @Column(length = 64)
    private String executionId;

    @Column(nullable = false, length = 128)
    private String workflowId;

    @Column(length = 128)
    private String businessKey;

    @Column(length = 128)
    private String correlationId;

    @Column(nullable = false, length = 48)
    private String finalStatus;

    @Column(nullable = false)
    private int httpStatus;

    @Column(nullable = false)
    private boolean running;

    @Column(columnDefinition = "TEXT")
    private String maskedInputJson;

    @Column(columnDefinition = "TEXT")
    private String responseJson;

    @Column(nullable = false)
    private Instant startedAt;

    private Instant endedAt;

    public String getExecutionId() { return executionId; }
    public void setExecutionId(String executionId) { this.executionId = executionId; }
    public String getWorkflowId() { return workflowId; }
    public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }
    public String getBusinessKey() { return businessKey; }
    public void setBusinessKey(String businessKey) { this.businessKey = businessKey; }
    public String getCorrelationId() { return correlationId; }
    public void setCorrelationId(String correlationId) { this.correlationId = correlationId; }
    public String getFinalStatus() { return finalStatus; }
    public void setFinalStatus(String finalStatus) { this.finalStatus = finalStatus; }
    public int getHttpStatus() { return httpStatus; }
    public void setHttpStatus(int httpStatus) { this.httpStatus = httpStatus; }
    public boolean isRunning() { return running; }
    public void setRunning(boolean running) { this.running = running; }
    public String getMaskedInputJson() { return maskedInputJson; }
    public void setMaskedInputJson(String maskedInputJson) { this.maskedInputJson = maskedInputJson; }
    public String getResponseJson() { return responseJson; }
    public void setResponseJson(String responseJson) { this.responseJson = responseJson; }
    public Instant getStartedAt() { return startedAt; }
    public void setStartedAt(Instant startedAt) { this.startedAt = startedAt; }
    public Instant getEndedAt() { return endedAt; }
    public void setEndedAt(Instant endedAt) { this.endedAt = endedAt; }
}
`,
      'platform-core',
      'Workflow execution JPA entity'
    )
  );

  files.push(
    javaFile(
      `${root}/persistence/StepJournalEntity.java`,
      `package ${bp}.core.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "platform_step_journal")
public class StepJournalEntity {
    @Id
    @Column(length = 64)
    private String id;

    @Column(nullable = false, length = 64)
    private String executionId;

    @Column(nullable = false, length = 128)
    private String workflowId;

    @Column(length = 128)
    private String businessKey;

    @Column(length = 128)
    private String correlationId;

    @Column(nullable = false, length = 128)
    private String stepName;

    @Column(nullable = false, length = 32)
    private String phase;

    @Column(length = 128)
    private String forwardStepName;

    @Column(nullable = false, length = 32)
    private String status;

    @Column(columnDefinition = "TEXT")
    private String inputJson;

    @Column(columnDefinition = "TEXT")
    private String outputJson;

    @Column(columnDefinition = "TEXT")
    private String errorMessage;

    private long durationMs;

    @Column(nullable = false)
    private Instant recordedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getExecutionId() { return executionId; }
    public void setExecutionId(String executionId) { this.executionId = executionId; }
    public String getWorkflowId() { return workflowId; }
    public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }
    public String getBusinessKey() { return businessKey; }
    public void setBusinessKey(String businessKey) { this.businessKey = businessKey; }
    public String getCorrelationId() { return correlationId; }
    public void setCorrelationId(String correlationId) { this.correlationId = correlationId; }
    public String getStepName() { return stepName; }
    public void setStepName(String stepName) { this.stepName = stepName; }
    public String getPhase() { return phase; }
    public void setPhase(String phase) { this.phase = phase; }
    public String getForwardStepName() { return forwardStepName; }
    public void setForwardStepName(String forwardStepName) { this.forwardStepName = forwardStepName; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getInputJson() { return inputJson; }
    public void setInputJson(String inputJson) { this.inputJson = inputJson; }
    public String getOutputJson() { return outputJson; }
    public void setOutputJson(String outputJson) { this.outputJson = outputJson; }
    public String getErrorMessage() { return errorMessage; }
    public void setErrorMessage(String errorMessage) { this.errorMessage = errorMessage; }
    public long getDurationMs() { return durationMs; }
    public void setDurationMs(long durationMs) { this.durationMs = durationMs; }
    public Instant getRecordedAt() { return recordedAt; }
    public void setRecordedAt(Instant recordedAt) { this.recordedAt = recordedAt; }
}
`,
      'platform-core',
      'L3 step journal JPA entity'
    )
  );

  files.push(
    javaFile(
      `${root}/persistence/RejectedRequestEntity.java`,
      `package ${bp}.core.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "platform_rejected_request")
public class RejectedRequestEntity {
    @Id
    @Column(length = 64)
    private String id;

    @Column(nullable = false, length = 128)
    private String workflowId;

    @Column(length = 128)
    private String businessKey;

    @Column(length = 128)
    private String correlationId;

    @Column(nullable = false)
    private int httpCode;

    @Column(length = 64)
    private String errorCode;

    @Column(columnDefinition = "TEXT")
    private String message;

    @Column(columnDefinition = "TEXT")
    private String maskedInputJson;

    @Column(columnDefinition = "TEXT")
    private String errorsJson;

    @Column(nullable = false)
    private Instant recordedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getWorkflowId() { return workflowId; }
    public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }
    public String getBusinessKey() { return businessKey; }
    public void setBusinessKey(String businessKey) { this.businessKey = businessKey; }
    public String getCorrelationId() { return correlationId; }
    public void setCorrelationId(String correlationId) { this.correlationId = correlationId; }
    public int getHttpCode() { return httpCode; }
    public void setHttpCode(int httpCode) { this.httpCode = httpCode; }
    public String getErrorCode() { return errorCode; }
    public void setErrorCode(String errorCode) { this.errorCode = errorCode; }
    public String getMessage() { return message; }
    public void setMessage(String message) { this.message = message; }
    public String getMaskedInputJson() { return maskedInputJson; }
    public void setMaskedInputJson(String maskedInputJson) { this.maskedInputJson = maskedInputJson; }
    public String getErrorsJson() { return errorsJson; }
    public void setErrorsJson(String errorsJson) { this.errorsJson = errorsJson; }
    public Instant getRecordedAt() { return recordedAt; }
    public void setRecordedAt(Instant recordedAt) { this.recordedAt = recordedAt; }
}
`,
      'platform-core',
      'L2 pre-flight rejected request JPA entity'
    )
  );

  files.push(
    javaFile(
      `${root}/persistence/BusinessLockEntity.java`,
      `package ${bp}.core.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "platform_business_lock")
public class BusinessLockEntity {
    @Id
    @Column(length = 256)
    private String lockKey;

    @Column(nullable = false, length = 128)
    private String workflowId;

    @Column(nullable = false, length = 64)
    private String lockType;

    @Column(nullable = false, length = 128)
    private String targetKey;

    @Column(nullable = false, length = 128)
    private String ownerSeq;

    @Column(nullable = false, length = 32)
    private String status;

    @Column(nullable = false)
    private Instant createdAt;

    @Column(nullable = false)
    private Instant updatedAt;

    public String getLockKey() { return lockKey; }
    public void setLockKey(String lockKey) { this.lockKey = lockKey; }
    public String getWorkflowId() { return workflowId; }
    public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }
    public String getLockType() { return lockType; }
    public void setLockType(String lockType) { this.lockType = lockType; }
    public String getTargetKey() { return targetKey; }
    public void setTargetKey(String targetKey) { this.targetKey = targetKey; }
    public String getOwnerSeq() { return ownerSeq; }
    public void setOwnerSeq(String ownerSeq) { this.ownerSeq = ownerSeq; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
`,
      'platform-core',
      'Business lock JPA entity'
    )
  );

  files.push(
    javaFile(
      `${root}/persistence/ExceptionCaseEntity.java`,
      `package ${bp}.core.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "platform_exception_case")
public class ExceptionCaseEntity {
    @Id
    @Column(length = 64)
    private String id;

    @Column(nullable = false, length = 128)
    private String workflowId;

    @Column(nullable = false, length = 128)
    private String businessKey;

    @Column(length = 128)
    private String sequenceNumber;

    @Column(nullable = false, length = 48)
    private String finalStatus;

    @Column(nullable = false, length = 16)
    private String severity;

    @Column(nullable = false, length = 32)
    private String status;

    @Column(columnDefinition = "TEXT")
    private String message;

    @Column(length = 48)
    private String proposedAction;

    @Column(length = 128)
    private String makerId;

    @Column(columnDefinition = "TEXT")
    private String makerNote;

    @Column(length = 128)
    private String checkerId;

    @Column(columnDefinition = "TEXT")
    private String checkerNote;

    @Column(nullable = false)
    private Instant createdAt;

    @Column(nullable = false)
    private Instant updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getWorkflowId() { return workflowId; }
    public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }
    public String getBusinessKey() { return businessKey; }
    public void setBusinessKey(String businessKey) { this.businessKey = businessKey; }
    public String getSequenceNumber() { return sequenceNumber; }
    public void setSequenceNumber(String sequenceNumber) { this.sequenceNumber = sequenceNumber; }
    public String getFinalStatus() { return finalStatus; }
    public void setFinalStatus(String finalStatus) { this.finalStatus = finalStatus; }
    public String getSeverity() { return severity; }
    public void setSeverity(String severity) { this.severity = severity; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getMessage() { return message; }
    public void setMessage(String message) { this.message = message; }
    public String getProposedAction() { return proposedAction; }
    public void setProposedAction(String proposedAction) { this.proposedAction = proposedAction; }
    public String getMakerId() { return makerId; }
    public void setMakerId(String makerId) { this.makerId = makerId; }
    public String getMakerNote() { return makerNote; }
    public void setMakerNote(String makerNote) { this.makerNote = makerNote; }
    public String getCheckerId() { return checkerId; }
    public void setCheckerId(String checkerId) { this.checkerId = checkerId; }
    public String getCheckerNote() { return checkerNote; }
    public void setCheckerNote(String checkerNote) { this.checkerNote = checkerNote; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
`,
      'platform-core',
      'Four-eyes exception case JPA entity'
    )
  );

  // 5. JPA Repositories
  files.push(
    javaFile(
      `${root}/persistence/WorkflowExecutionRepository.java`,
      `package ${bp}.core.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;

public interface WorkflowExecutionRepository extends JpaRepository<WorkflowExecutionEntity, String> {
    Optional<WorkflowExecutionEntity> findFirstByWorkflowIdAndBusinessKeyOrderByStartedAtDesc(
            String workflowId, String businessKey);

    List<WorkflowExecutionEntity> findByWorkflowIdOrderByStartedAtDesc(String workflowId);
}
`,
      'platform-core',
      'Workflow execution JPA repository'
    ),
    javaFile(
      `${root}/persistence/StepJournalRepository.java`,
      `package ${bp}.core.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface StepJournalRepository extends JpaRepository<StepJournalEntity, String> {
    List<StepJournalEntity> findByExecutionIdOrderByRecordedAtAsc(String executionId);

    List<StepJournalEntity> findByBusinessKeyOrderByRecordedAtAsc(String businessKey);

    List<StepJournalEntity> findByCorrelationIdOrderByRecordedAtAsc(String correlationId);
}
`,
      'platform-core',
      'L3 step journal JPA repository'
    ),
    javaFile(
      `${root}/persistence/RejectedRequestRepository.java`,
      `package ${bp}.core.persistence;

import org.springframework.data.jpa.repository.JpaRepository;

public interface RejectedRequestRepository extends JpaRepository<RejectedRequestEntity, String> {}
`,
      'platform-core',
      'L2 rejected request JPA repository'
    ),
    javaFile(
      `${root}/persistence/BusinessLockRepository.java`,
      `package ${bp}.core.persistence;

import org.springframework.data.jpa.repository.JpaRepository;

public interface BusinessLockRepository extends JpaRepository<BusinessLockEntity, String> {}
`,
      'platform-core',
      'Business lock JPA repository'
    ),
    javaFile(
      `${root}/persistence/ExceptionCaseRepository.java`,
      `package ${bp}.core.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;

public interface ExceptionCaseRepository extends JpaRepository<ExceptionCaseEntity, String> {
    Optional<ExceptionCaseEntity> findFirstByBusinessKeyOrderByCreatedAtDesc(String businessKey);

    List<ExceptionCaseEntity> findAllByOrderByCreatedAtDesc();
}
`,
      'platform-core',
      'Exception case JPA repository'
    )
  );

  // 6. Core Services (Lock, Audit, OpsAlert, ExternalApiClient, EntryApiGateway, AdminAuditController)
  files.push(
    javaFile(
      `${root}/service/JpaWorkflowBusinessLockService.java`,
      `package ${bp}.core.service;

import ${bp}.core.persistence.BusinessLockEntity;
import ${bp}.core.persistence.BusinessLockRepository;
import ${bp}.spi.WorkflowBusinessLockService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

@Service("workflowBusinessLockService")
public class JpaWorkflowBusinessLockService implements WorkflowBusinessLockService {

    private final BusinessLockRepository repository;

    public JpaWorkflowBusinessLockService(BusinessLockRepository repository) {
        this.repository = repository;
    }

    private static String compositeKey(String workflowId, String lockType, String targetKey) {
        return workflowId + "::" + lockType + "::" + targetKey;
    }

    @Override
    @Transactional
    public Map<String, Object> acquireLock(String workflowId, String lockType, String targetKey, String ownerSeq) {
        String key = compositeKey(workflowId, lockType, targetKey);
        Map<String, Object> res = new LinkedHashMap<>();
        Optional<BusinessLockEntity> existingOpt = repository.findById(key);
        if (existingOpt.isPresent()) {
            BusinessLockEntity existing = existingOpt.get();
            if ("LOCKED".equals(existing.getStatus()) && !existing.getOwnerSeq().equals(ownerSeq)) {
                res.put("acquired", false);
                res.put("reason", "IN_FLIGHT");
                res.put("message", "目標交易已有進行中的鎖定作業");
                return res;
            }
            if ("COMMITTED".equals(existing.getStatus())) {
                res.put("acquired", false);
                res.put("reason", "ALREADY_COMMITTED");
                res.put("message", "目標交易已完成鎖定作業，禁止重複執行");
                return res;
            }
            res.put("acquired", true);
            res.put("lockKey", key);
            return res;
        }
        Instant now = Instant.now();
        BusinessLockEntity entity = new BusinessLockEntity();
        entity.setLockKey(key);
        entity.setWorkflowId(workflowId);
        entity.setLockType(lockType);
        entity.setTargetKey(targetKey);
        entity.setOwnerSeq(ownerSeq == null ? "" : ownerSeq);
        entity.setStatus("LOCKED");
        entity.setCreatedAt(now);
        entity.setUpdatedAt(now);
        repository.save(entity);
        res.put("acquired", true);
        res.put("lockKey", key);
        return res;
    }

    @Override
    @Transactional
    public boolean commitLock(String workflowId, String lockType, String targetKey, String ownerSeq) {
        String key = compositeKey(workflowId, lockType, targetKey);
        return repository.findById(key).map(e -> {
            e.setStatus("COMMITTED");
            e.setUpdatedAt(Instant.now());
            repository.save(e);
            return true;
        }).orElse(false);
    }

    @Override
    @Transactional
    public boolean releaseLock(String workflowId, String lockType, String targetKey, String ownerSeq) {
        String key = compositeKey(workflowId, lockType, targetKey);
        Optional<BusinessLockEntity> existing = repository.findById(key);
        if (existing.isPresent() && "LOCKED".equals(existing.get().getStatus())) {
            repository.deleteById(key);
            return true;
        }
        return false;
    }

    @Override
    public boolean isBusinessLocked(String workflowId, String lockType, String targetKey) {
        return repository.findById(compositeKey(workflowId, lockType, targetKey)).isPresent();
    }
}
`,
      'platform-core',
      'JPA-backed business lock service'
    )
  );

  files.push(
    javaFile(
      `${root}/service/JpaAuditLogService.java`,
      `package ${bp}.core.service;

import ${bp}.core.persistence.BusinessLockRepository;
import ${bp}.core.persistence.StepJournalEntity;
import ${bp}.core.persistence.StepJournalRepository;
import ${bp}.core.persistence.WorkflowExecutionEntity;
import ${bp}.core.persistence.WorkflowExecutionRepository;
import ${bp}.spi.AuditLogService;
import ${bp}.spi.SensitiveDataMasker;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service("auditLogService")
public class JpaAuditLogService implements AuditLogService {

    private final WorkflowExecutionRepository executionRepository;
    private final StepJournalRepository stepJournalRepository;
    private final BusinessLockRepository businessLockRepository;
    private final ObjectMapper objectMapper;

    public JpaAuditLogService(
            WorkflowExecutionRepository executionRepository,
            StepJournalRepository stepJournalRepository,
            BusinessLockRepository businessLockRepository,
            ObjectMapper objectMapper
    ) {
        this.executionRepository = executionRepository;
        this.stepJournalRepository = stepJournalRepository;
        this.businessLockRepository = businessLockRepository;
        this.objectMapper = objectMapper;
    }

    @Override
    public Map<String, Object> queryByBusinessKey(String workflowId, String businessKey) {
        Map<String, Object> res = new LinkedHashMap<>();
        if (businessKey == null || businessKey.isBlank()) {
            res.put("found", false);
            return res;
        }
        Optional<WorkflowExecutionEntity> found = executionRepository
                .findFirstByWorkflowIdAndBusinessKeyOrderByStartedAtDesc(workflowId, businessKey);
        if (found.isEmpty()) {
            res.put("found", false);
            return res;
        }
        WorkflowExecutionEntity entity = found.get();
        boolean alreadyCancelled = businessLockRepository
                .findById(workflowId + "::CANCEL_TX::" + businessKey)
                .isPresent();

        res.put("found", true);
        res.put("executionId", entity.getExecutionId());
        res.put("workflowId", entity.getWorkflowId());
        res.put("businessKey", entity.getBusinessKey());
        res.put("correlationId", entity.getCorrelationId());
        res.put("finalStatus", entity.getFinalStatus());
        res.put("httpStatus", entity.getHttpStatus());
        res.put("alreadyCancelled", alreadyCancelled);
        res.put("inputData", readJsonMap(entity.getMaskedInputJson()));
        res.put("response", readJsonMap(entity.getResponseJson()));
        return res;
    }

    @Override
    @Transactional
    public void recordStep(
            String executionId,
            String workflowId,
            String businessKey,
            String correlationId,
            String stepName,
            String phase,
            String forwardStepName,
            String status,
            Object inputData,
            Object outputData,
            String errorMessage,
            long durationMs
    ) {
        StepJournalEntity e = new StepJournalEntity();
        e.setId(UUID.randomUUID().toString());
        e.setExecutionId(executionId == null ? "unknown" : executionId);
        e.setWorkflowId(workflowId == null ? "unknown" : workflowId);
        e.setBusinessKey(businessKey);
        e.setCorrelationId(correlationId);
        e.setStepName(stepName);
        e.setPhase(phase == null ? "forward" : phase);
        e.setForwardStepName(forwardStepName);
        e.setStatus(status == null ? "COMMITTED" : status);
        e.setInputJson(toMaskedJson(inputData));
        e.setOutputJson(toMaskedJson(outputData));
        e.setErrorMessage(errorMessage);
        e.setDurationMs(durationMs);
        e.setRecordedAt(Instant.now());
        stepJournalRepository.save(e);
    }

    @SuppressWarnings("unchecked")
    private String toMaskedJson(Object obj) {
        if (obj == null) return null;
        try {
            Object target = obj;
            if (obj instanceof Map<?, ?> m) {
                target = SensitiveDataMasker.maskMap((Map<String, Object>) m);
            }
            return objectMapper.writeValueAsString(target);
        } catch (Exception e) {
            return String.valueOf(obj);
        }
    }

    private Map<String, Object> readJsonMap(String json) {
        if (json == null || json.isBlank()) return Map.of();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return Map.of();
        }
    }
}
`,
      'platform-core',
      'JPA-backed L3 step journal and lookup service'
    )
  );

  files.push(
    javaFile(
      `${root}/service/JpaOpsAlertAndCaseService.java`,
      `package ${bp}.core.service;

import ${bp}.core.persistence.ExceptionCaseEntity;
import ${bp}.core.persistence.ExceptionCaseRepository;
import ${bp}.spi.OpsAlertService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.UUID;

@Service("opsAlertService")
public class JpaOpsAlertAndCaseService implements OpsAlertService {
    private static final Logger log = LoggerFactory.getLogger(JpaOpsAlertAndCaseService.class);
    private final ExceptionCaseRepository caseRepository;

    public JpaOpsAlertAndCaseService(ExceptionCaseRepository caseRepository) {
        this.caseRepository = caseRepository;
    }

    @Override
    @Transactional
    public void sendAlert(
            String workflowId,
            String businessKey,
            String sequenceNumber,
            String finalStatus,
            String message,
            Object extra
    ) {
        String severity = "COMPENSATION_FAILED".equals(finalStatus) ? "P0" : "P1";
        log.warn("[OPS-ALERT][{}] workflow={} businessKey={} finalStatus={} message={}",
                severity, workflowId, businessKey, finalStatus, message);

        Instant now = Instant.now();
        ExceptionCaseEntity c = new ExceptionCaseEntity();
        c.setId("CASE-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());
        c.setWorkflowId(workflowId == null ? "unknown" : workflowId);
        c.setBusinessKey(businessKey == null ? "" : businessKey);
        c.setSequenceNumber(sequenceNumber == null ? businessKey : sequenceNumber);
        c.setFinalStatus(finalStatus == null ? "UNKNOWN" : finalStatus);
        c.setSeverity(severity);
        c.setStatus("OPEN");
        c.setMessage(message == null ? "Requires manual reconciliation" : message);
        c.setCreatedAt(now);
        c.setUpdatedAt(now);
        caseRepository.save(c);
    }
}
`,
      'platform-core',
      'Operations alert & exception case escalation service'
    )
  );

  files.push(
    javaFile(
      `${root}/client/RestClientExternalApiClient.java`,
      `package ${bp}.core.client;

import ${bp}.spi.ExternalApiClient;
import ${bp}.spi.ExternalOperationDescriptor;
import ${bp}.spi.NormalizedHostResponse;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.MDC;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.util.UriComponentsBuilder;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Spring 6 RestClient-based ExternalApiClient translating opId calls and typed host calls
 * into HTTP requests with correlation propagation and normalized host responses.
 */
@Service("myOpenApiService")
public class RestClientExternalApiClient implements ExternalApiClient {

    private static final Pattern PATH_VAR_PATTERN = Pattern.compile("\\\\{([^}]+)\\\\}");
    private final RestClient restClient;
    private final ObjectMapper objectMapper;
    private final Map<String, ExternalOperationDescriptor> descriptorsByOpId = new LinkedHashMap<>();

    public RestClientExternalApiClient(
            RestClient.Builder restClientBuilder,
            ObjectMapper objectMapper,
            List<ExternalOperationDescriptor> descriptors
    ) {
        this.restClient = restClientBuilder.build();
        this.objectMapper = objectMapper;
        if (descriptors != null) {
            for (ExternalOperationDescriptor d : descriptors) {
                descriptorsByOpId.put(d.opId(), d);
            }
        }
    }

    @Override
    public NormalizedHostResponse invokeOperation(String opId, Map<String, Object> payload) {
        ExternalOperationDescriptor desc = descriptorsByOpId.get(opId);
        if (desc == null) {
            return new NormalizedHostResponse(
                    500, "FA", "UNKNOWN_OPERATION", "Unregistered external operation: " + opId, Map.of());
        }
        Map<String, String> pathParams = new LinkedHashMap<>();
        Map<String, Object> body = payload == null ? new LinkedHashMap<>() : new LinkedHashMap<>(payload);
        Matcher m = PATH_VAR_PATTERN.matcher(desc.pathTemplate());
        while (m.find()) {
            String key = m.group(1);
            Object val = body.get(key);
            if (val != null) {
                pathParams.put(key, String.valueOf(val));
            }
        }
        return invokeHttp(desc.method(), desc.baseUrl(), desc.pathTemplate(), pathParams, Map.of(), Map.of(), body);
    }

    @Override
    public NormalizedHostResponse invokeHttp(
            String method,
            String baseUrl,
            String pathTemplate,
            Map<String, String> pathParams,
            Map<String, String> queryParams,
            Map<String, String> headers,
            Object body
    ) {
        String resolvedPath = pathTemplate;
        if (pathParams != null) {
            for (Map.Entry<String, String> e : pathParams.entrySet()) {
                resolvedPath = resolvedPath.replace("{" + e.getKey() + "}", e.getValue());
            }
        }
        String normalizedBase = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        String normalizedPath = resolvedPath.startsWith("/") ? resolvedPath : "/" + resolvedPath;
        UriComponentsBuilder uriBuilder = UriComponentsBuilder.fromUriString(normalizedBase + normalizedPath);
        if (queryParams != null) {
            queryParams.forEach(uriBuilder::queryParam);
        }
        String url = uriBuilder.build(false).toUriString();

        try {
            RestClient.RequestBodySpec spec = restClient
                    .method(HttpMethod.valueOf(method.toUpperCase()))
                    .uri(url)
                    .contentType(MediaType.APPLICATION_JSON);

            String corrId = MDC.get("correlationId");
            if (corrId != null && !corrId.isBlank()) {
                spec.header("X-Correlation-Id", corrId);
            }
            if (headers != null) {
                headers.forEach(spec::header);
            }
            if (body != null && !"GET".equalsIgnoreCase(method) && !"DELETE".equalsIgnoreCase(method)) {
                spec.body(body);
            }
            ResponseEntity<String> entity = spec.retrieve().toEntity(String.class);
            int code = entity.getStatusCode().value();
            return normalize(code, entity.getBody());
        } catch (RestClientResponseException ex) {
            return normalize(ex.getStatusCode().value(), ex.getResponseBodyAsString());
        } catch (Exception ex) {
            return new NormalizedHostResponse(504, "UN", "HOST_UNREACHABLE", ex.getMessage(), Map.of());
        }
    }

    private NormalizedHostResponse normalize(int httpCode, String rawBody) {
        Map<String, Object> parsed = parseJson(rawBody);
        String respCode = firstNonBlank(parsed, "returnCode", "return_code", "code", "status");
        String errorCode = firstNonBlank(parsed, "errorCode", "error_code");
        String message = firstNonBlank(parsed, "returnMessage", "message", "errorMessage");

        String status;
        if (httpCode == 408 || httpCode == 502 || httpCode == 503 || httpCode == 504) {
            status = "UN";
        } else if (httpCode >= 200 && httpCode < 300) {
            if (respCode != null && !respCode.isBlank()
                    && !"0000".equals(respCode) && !"00".equals(respCode)
                    && !"SUCCESS".equalsIgnoreCase(respCode) && !"SU".equalsIgnoreCase(respCode)
                    && !"OK".equalsIgnoreCase(respCode)) {
                status = "FA";
            } else {
                status = "SU";
            }
        } else {
            status = "FA";
        }

        return new NormalizedHostResponse(httpCode, status, errorCode, message, parsed);
    }

    private Map<String, Object> parseJson(String rawBody) {
        if (rawBody == null || rawBody.isBlank()) return new LinkedHashMap<>();
        try {
            return objectMapper.readValue(rawBody, new TypeReference<>() {});
        } catch (Exception e) {
            Map<String, Object> fallback = new LinkedHashMap<>();
            fallback.put("rawBody", rawBody);
            return fallback;
        }
    }

    private static String firstNonBlank(Map<String, Object> map, String... keys) {
        for (String k : keys) {
            Object v = map.get(k);
            if (v != null && !String.valueOf(v).isBlank()) {
                return String.valueOf(v);
            }
        }
        return null;
    }
}
`,
      'platform-core',
      'Spring RestClient-based ExternalApiClient'
    )
  );

  // 7. DefaultEntryApiGateway
  files.push(
    javaFile(
      `${root}/gateway/DefaultEntryApiGateway.java`,
      `package ${bp}.core.gateway;

import ${bp}.core.persistence.RejectedRequestEntity;
import ${bp}.core.persistence.RejectedRequestRepository;
import ${bp}.core.persistence.WorkflowExecutionEntity;
import ${bp}.core.persistence.WorkflowExecutionRepository;
import ${bp}.spi.AuditLogService;
import ${bp}.spi.BusinessRuleValidator;
import ${bp}.spi.EntryApiGateway;
import ${bp}.spi.ExecutionContext;
import ${bp}.spi.FeatureOrchestrator;
import ${bp}.spi.SensitiveDataMasker;
import ${bp}.spi.ValidationError;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Unified Entry API Gateway implementing Correlation-ID, Pre-Flight business rule validation,
 * L2 rejected logging, Business-Key idempotency / in-flight conflict guard, and Orchestrator dispatch.
 */
@Service
public class DefaultEntryApiGateway implements EntryApiGateway {

    private final Map<String, FeatureOrchestrator> orchestratorsByWorkflow = new LinkedHashMap<>();
    private final Map<String, List<BusinessRuleValidator>> validatorsByWorkflow = new LinkedHashMap<>();
    private final WorkflowExecutionRepository executionRepository;
    private final RejectedRequestRepository rejectedRequestRepository;
    private final AuditLogService auditLogService;
    private final ObjectMapper objectMapper;

    @Value("\${platform.validation.mode:${options.validationModeDefault}}")
    private String validationMode;

    public DefaultEntryApiGateway(
            List<FeatureOrchestrator> orchestrators,
            List<BusinessRuleValidator> validators,
            WorkflowExecutionRepository executionRepository,
            RejectedRequestRepository rejectedRequestRepository,
            AuditLogService auditLogService,
            ObjectMapper objectMapper
    ) {
        if (orchestrators != null) {
            for (FeatureOrchestrator o : orchestrators) {
                orchestratorsByWorkflow.put(o.workflowId(), o);
            }
        }
        if (validators != null) {
            for (BusinessRuleValidator v : validators) {
                validatorsByWorkflow.computeIfAbsent(v.workflowId(), k -> new ArrayList<>()).add(v);
            }
        }
        this.executionRepository = executionRepository;
        this.rejectedRequestRepository = rejectedRequestRepository;
        this.auditLogService = auditLogService;
        this.objectMapper = objectMapper;
    }

    @Override
    public ResponseEntity<Map<String, Object>> executeWorkflow(
            String workflowId,
            String businessKeyField,
            String businessKeyMode,
            Map<String, Object> requestPayload,
            Map<String, String> headers
    ) {
        Map<String, Object> payload = requestPayload == null ? new LinkedHashMap<>() : new LinkedHashMap<>(requestPayload);
        String correlationId = resolveCorrelationId(headers);
        MDC.put("correlationId", correlationId);

        String bkField = (businessKeyField == null || businessKeyField.isBlank()) ? "sequenceNumber" : businessKeyField;
        String businessKey = payload.get(bkField) != null ? String.valueOf(payload.get(bkField)).trim() : "";

        // 1. Pre-Flight Business Rule Validation
        if (!"OFF".equalsIgnoreCase(validationMode)) {
            JsonNode jsonNode = objectMapper.valueToTree(payload);
            List<ValidationError> allErrors = new ArrayList<>();
            for (BusinessRuleValidator validator : validatorsByWorkflow.getOrDefault(workflowId, List.of())) {
                List<ValidationError> errs = validator.validate(jsonNode);
                if (errs != null) {
                    allErrors.addAll(errs);
                }
            }
            if (!allErrors.isEmpty() && "STRICT".equalsIgnoreCase(validationMode)) {
                recordRejected(workflowId, businessKey, correlationId, 400, allErrors.get(0).errorCode(),
                        allErrors.get(0).message(), payload, allErrors);
                Map<String, Object> errBody = new LinkedHashMap<>();
                errBody.put("status", "REJECTED");
                errBody.put("finalStatus", "REJECTED");
                errBody.put("errorCode", allErrors.get(0).errorCode());
                errBody.put("message", allErrors.get(0).message());
                errBody.put("errors", allErrors.stream().map(ValidationError::toMap).toList());
                errBody.put("correlationId", correlationId);
                return ResponseEntity.badRequest()
                        .header("X-Correlation-Id", correlationId)
                        .body(errBody);
            }
        }

        // 2. Business-Key Idempotency / In-Flight Guard
        if (!businessKey.isEmpty() && !"none".equalsIgnoreCase(businessKeyMode)) {
            Optional<WorkflowExecutionEntity> existingOpt = executionRepository
                    .findFirstByWorkflowIdAndBusinessKeyOrderByStartedAtDesc(workflowId, businessKey);
            if (existingOpt.isPresent()) {
                WorkflowExecutionEntity existing = existingOpt.get();
                if (existing.isRunning()) {
                    Map<String, Object> conflict = new LinkedHashMap<>();
                    conflict.put("status", "IN_FLIGHT");
                    conflict.put("errorCode", "E4090");
                    conflict.put("message", "相同交易序號正在處理中，請勿重複送出");
                    conflict.put("businessKey", businessKey);
                    conflict.put("correlationId", correlationId);
                    return ResponseEntity.status(HttpStatus.CONFLICT)
                            .header("X-Correlation-Id", correlationId)
                            .body(conflict);
                }
                Map<String, Object> replayed = readJsonMap(existing.getResponseJson());
                HttpHeaders replayHeaders = new HttpHeaders();
                replayHeaders.add("X-Correlation-Id", correlationId);
                replayHeaders.add("X-Idempotent-Replay", "true");
                return ResponseEntity.status(existing.getHttpStatus())
                        .headers(replayHeaders)
                        .body(replayed);
            }
        }

        // 3. Locate Pure Java Orchestrator
        FeatureOrchestrator orchestrator = orchestratorsByWorkflow.get(workflowId);
        if (orchestrator == null) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("status", "ERROR");
            err.put("message", "No FeatureOrchestrator registered for workflowId=" + workflowId);
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .header("X-Correlation-Id", correlationId)
                    .body(err);
        }

        // 4. Create Execution Record & Execute Pure Java Orchestrator
        String executionId = UUID.randomUUID().toString();
        WorkflowExecutionEntity record = new WorkflowExecutionEntity();
        record.setExecutionId(executionId);
        record.setWorkflowId(workflowId);
        record.setBusinessKey(businessKey);
        record.setCorrelationId(correlationId);
        record.setFinalStatus("RUNNING");
        record.setHttpStatus(202);
        record.setRunning(true);
        record.setMaskedInputJson(toJson(SensitiveDataMasker.maskMap(payload)));
        record.setStartedAt(Instant.now());
        executionRepository.save(record);

        ExecutionContext ctx = new ExecutionContext(executionId, workflowId, businessKey, correlationId, payload);
        Map<String, Object> result = orchestrator.execute(ctx);

        int httpCode = resolveHttpCode(result, ctx);
        String finalStatus = resolveFinalStatus(result, ctx);

        Map<String, Object> responseBody = new LinkedHashMap<>();
        if (result != null) {
            responseBody.putAll(result);
        }
        responseBody.remove("_finalHttpCode");
        responseBody.putIfAbsent("correlationId", correlationId);

        record.setRunning(false);
        record.setFinalStatus(finalStatus);
        record.setHttpStatus(httpCode);
        record.setResponseJson(toJson(responseBody));
        record.setEndedAt(Instant.now());
        executionRepository.save(record);

        return ResponseEntity.status(httpCode)
                .header("X-Correlation-Id", correlationId)
                .body(responseBody);
    }

    @Override
    public ResponseEntity<Map<String, Object>> queryByBusinessKey(
            String workflowId,
            String businessKey,
            Map<String, String> headers
    ) {
        String correlationId = resolveCorrelationId(headers);
        Map<String, Object> lookup = auditLogService.queryByBusinessKey(workflowId, businessKey);
        if (!Boolean.TRUE.equals(lookup.get("found"))) {
            Map<String, Object> notFound = new LinkedHashMap<>();
            notFound.put("found", false);
            notFound.put("businessKey", businessKey);
            notFound.put("message", "查無交易紀錄");
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .header("X-Correlation-Id", correlationId)
                    .body(notFound);
        }
        return ResponseEntity.ok()
                .header("X-Correlation-Id", correlationId)
                .body(lookup);
    }

    private void recordRejected(
            String workflowId,
            String businessKey,
            String correlationId,
            int httpCode,
            String errorCode,
            String message,
            Map<String, Object> payload,
            List<ValidationError> errors
    ) {
        RejectedRequestEntity e = new RejectedRequestEntity();
        e.setId(UUID.randomUUID().toString());
        e.setWorkflowId(workflowId);
        e.setBusinessKey(businessKey);
        e.setCorrelationId(correlationId);
        e.setHttpCode(httpCode);
        e.setErrorCode(errorCode);
        e.setMessage(message);
        e.setMaskedInputJson(toJson(SensitiveDataMasker.maskMap(payload)));
        e.setErrorsJson(toJson(errors.stream().map(ValidationError::toMap).toList()));
        e.setRecordedAt(Instant.now());
        rejectedRequestRepository.save(e);
    }

    private static int resolveHttpCode(Map<String, Object> result, ExecutionContext ctx) {
        Object raw = result != null && result.containsKey("_finalHttpCode")
                ? result.get("_finalHttpCode")
                : ctx.get("_finalHttpCode");
        if (raw instanceof Number n) return n.intValue();
        if (raw != null) {
            try { return Integer.parseInt(String.valueOf(raw)); } catch (NumberFormatException ignored) {}
        }
        String status = resolveFinalStatus(result, ctx);
        return switch (status) {
            case "SUCCESS" -> 200;
            case "UNKNOWN", "COMPENSATION_FAILED" -> 202;
            case "REJECTED" -> 400;
            case "CONFLICT" -> 409;
            default -> 422;
        };
    }

    private static String resolveFinalStatus(Map<String, Object> result, ExecutionContext ctx) {
        Object raw = result != null && result.get("finalStatus") != null
                ? result.get("finalStatus")
                : ctx.get("finalStatus");
        if (raw != null && !String.valueOf(raw).isBlank()) {
            return String.valueOf(raw);
        }
        Object st = result != null ? result.get("status") : null;
        return st != null ? String.valueOf(st) : "SUCCESS";
    }

    private static String resolveCorrelationId(Map<String, String> headers) {
        if (headers != null) {
            for (Map.Entry<String, String> e : headers.entrySet()) {
                if ("x-correlation-id".equalsIgnoreCase(e.getKey()) && e.getValue() != null && !e.getValue().isBlank()) {
                    return e.getValue().trim();
                }
            }
        }
        return "CORR-" + UUID.randomUUID().toString().substring(0, 12).toUpperCase();
    }

    private String toJson(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (Exception e) {
            return "{}";
        }
    }

    private Map<String, Object> readJsonMap(String json) {
        if (json == null || json.isBlank()) return new LinkedHashMap<>();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return new LinkedHashMap<>();
        }
    }
}
`,
      'platform-core',
      'Unified EntryApiGateway implementation'
    )
  );

  // 8. AdminAuditController (Four-Eyes Maker-Checker + L3 Audit + Reconciliation CSV)
  files.push(
    javaFile(
      `${root}/web/AdminAuditController.java`,
      `package ${bp}.core.web;

import ${bp}.core.persistence.ExceptionCaseEntity;
import ${bp}.core.persistence.ExceptionCaseRepository;
import ${bp}.core.persistence.StepJournalEntity;
import ${bp}.core.persistence.StepJournalRepository;
import ${bp}.core.persistence.WorkflowExecutionEntity;
import ${bp}.core.persistence.WorkflowExecutionRepository;
import ${bp}.spi.FeatureModuleDescriptor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/admin")
public class AdminAuditController {

    private final WorkflowExecutionRepository executionRepository;
    private final StepJournalRepository stepJournalRepository;
    private final ExceptionCaseRepository caseRepository;
    private final List<FeatureModuleDescriptor> featureDescriptors;

    public AdminAuditController(
            WorkflowExecutionRepository executionRepository,
            StepJournalRepository stepJournalRepository,
            ExceptionCaseRepository caseRepository,
            List<FeatureModuleDescriptor> featureDescriptors
    ) {
        this.executionRepository = executionRepository;
        this.stepJournalRepository = stepJournalRepository;
        this.caseRepository = caseRepository;
        this.featureDescriptors = featureDescriptors == null ? List.of() : featureDescriptors;
    }

    @GetMapping("/features")
    public List<FeatureModuleDescriptor> listFeatures() {
        return featureDescriptors;
    }

    @GetMapping("/executions/{workflowId}")
    public List<WorkflowExecutionEntity> listExecutions(@PathVariable String workflowId) {
        return executionRepository.findByWorkflowIdOrderByStartedAtDesc(workflowId);
    }

    @GetMapping("/steps/by-business-key/{businessKey}")
    public List<StepJournalEntity> stepsByBusinessKey(@PathVariable String businessKey) {
        return stepJournalRepository.findByBusinessKeyOrderByRecordedAtAsc(businessKey);
    }

    @GetMapping("/cases")
    public List<ExceptionCaseEntity> listCases() {
        return caseRepository.findAllByOrderByCreatedAtDesc();
    }

    @PostMapping("/cases/{caseId}/propose")
    public ResponseEntity<Map<String, Object>> proposeCase(
            @PathVariable String caseId,
            @RequestBody Map<String, String> body
    ) {
        return caseRepository.findById(caseId).map(c -> {
            c.setProposedAction(body.getOrDefault("action", "COMPENSATE"));
            c.setMakerId(body.getOrDefault("makerId", "maker-1"));
            c.setMakerNote(body.getOrDefault("note", ""));
            c.setStatus("PENDING_APPROVAL");
            c.setUpdatedAt(Instant.now());
            caseRepository.save(c);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("id", c.getId());
            out.put("status", c.getStatus());
            return ResponseEntity.ok(out);
        }).orElseGet(() -> ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("message", "Case not found")));
    }

    @PostMapping("/cases/{caseId}/approve")
    public ResponseEntity<Map<String, Object>> approveCase(
            @PathVariable String caseId,
            @RequestBody Map<String, String> body
    ) {
        return caseRepository.findById(caseId).map(c -> {
            String checkerId = body.getOrDefault("checkerId", "checker-1");
            if (c.getMakerId() != null && c.getMakerId().equalsIgnoreCase(checkerId)) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                        .body(Map.<String, Object>of("errorCode", "FOUR_EYES_VIOLATION",
                                "message", "Maker and Checker must be distinct actors"));
            }
            c.setCheckerId(checkerId);
            c.setCheckerNote(body.getOrDefault("note", ""));
            c.setStatus("RESOLVED");
            c.setUpdatedAt(Instant.now());
            caseRepository.save(c);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("id", c.getId());
            out.put("status", c.getStatus());
            return ResponseEntity.ok(out);
        }).orElseGet(() -> ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("message", "Case not found")));
    }

    @GetMapping(value = "/reconciliation/{workflowId}.csv", produces = "text/csv")
    public ResponseEntity<String> exportReconciliationCsv(@PathVariable String workflowId) {
        List<WorkflowExecutionEntity> rows = executionRepository.findByWorkflowIdOrderByStartedAtDesc(workflowId);
        StringBuilder sb = new StringBuilder();
        sb.append("executionId,workflowId,businessKey,correlationId,finalStatus,httpStatus,startedAt,endedAt\\n");
        for (WorkflowExecutionEntity r : rows) {
            sb.append(csv(r.getExecutionId())).append(',')
              .append(csv(r.getWorkflowId())).append(',')
              .append(csv(r.getBusinessKey())).append(',')
              .append(csv(r.getCorrelationId())).append(',')
              .append(csv(r.getFinalStatus())).append(',')
              .append(r.getHttpStatus()).append(',')
              .append(r.getStartedAt()).append(',')
              .append(r.getEndedAt() == null ? "" : r.getEndedAt())
              .append('\\n');
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=reconciliation-" + workflowId + ".csv")
                .contentType(MediaType.parseMediaType("text/csv"))
                .body(sb.toString());
    }

    private static String csv(String v) {
        if (v == null) return "";
        String escaped = v.replace("\\"", "\\"\\"");
        return escaped.contains(",") ? "\\"" + escaped + "\\"" : escaped;
    }
}
`,
      'platform-core',
      'Admin Audit, Four-Eyes Maker-Checker, and Reconciliation CSV controller'
    )
  );

  // 9. CorrelationIdFilter & PlatformCoreAutoConfiguration
  files.push(
    javaFile(
      `${root}/web/CorrelationIdFilter.java`,
      `package ${bp}.core.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.UUID;

@Component
public class CorrelationIdFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String corrId = request.getHeader("X-Correlation-Id");
        if (corrId == null || corrId.isBlank()) {
            corrId = "CORR-" + UUID.randomUUID().toString().substring(0, 12).toUpperCase();
        }
        MDC.put("correlationId", corrId);
        response.setHeader("X-Correlation-Id", corrId);
        try {
            filterChain.doFilter(request, response);
        } finally {
            MDC.remove("correlationId");
        }
    }
}
`,
      'platform-core',
      'HTTP correlation ID MDC filter'
    ),
    javaFile(
      `${root}/PlatformCoreAutoConfiguration.java`,
      `package ${bp}.core;

import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

import java.time.Duration;

@AutoConfiguration
@ComponentScan(basePackages = "${bp}.core")
@EntityScan(basePackages = "${bp}.core.persistence")
@EnableJpaRepositories(basePackages = "${bp}.core.persistence")
public class PlatformCoreAutoConfiguration {

    @Bean
    public RestClient.Builder platformRestClientBuilder(
            @Value("\${platform.http.connect-timeout-ms:3000}") int connectTimeoutMs,
            @Value("\${platform.http.read-timeout-ms:10000}") int readTimeoutMs
    ) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofMillis(connectTimeoutMs));
        factory.setReadTimeout(Duration.ofMillis(readTimeoutMs));
        return RestClient.builder()
                .requestFactory(factory)
                .requestInterceptor((request, body, execution) -> {
                    String corrId = MDC.get("correlationId");
                    if (corrId != null && !corrId.isBlank() && !request.getHeaders().containsKey("X-Correlation-Id")) {
                        request.getHeaders().add("X-Correlation-Id", corrId);
                    }
                    return execution.execute(request, body);
                });
    }
}
`,
      'platform-core',
      'Spring Boot AutoConfiguration for platform-core with HTTP timeouts and correlation propagation'
    ),
    ...(options.includeObservability
      ? [
          javaFile(
            `${root}/service/PlatformMetricsRecorder.java`,
            `package ${bp}.core.service;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

import java.util.concurrent.TimeUnit;

/**
 * Micrometer metrics facade for recording workflow execution throughput, latency, and compensation outcomes.
 * Safely degrades to no-op when MeterRegistry is not registered (e.g. lightweight unit tests).
 */
@Component
public class PlatformMetricsRecorder {

    private final ObjectProvider<MeterRegistry> meterRegistryProvider;

    public PlatformMetricsRecorder(ObjectProvider<MeterRegistry> meterRegistryProvider) {
        this.meterRegistryProvider = meterRegistryProvider;
    }

    public void recordWorkflowExecution(String workflowId, String finalStatus, long durationMs) {
        MeterRegistry registry = meterRegistryProvider.getIfAvailable();
        if (registry == null) return;
        Counter.builder("platform.workflow.executions")
                .tag("workflow", workflowId == null ? "unknown" : workflowId)
                .tag("status", finalStatus == null ? "UNKNOWN" : finalStatus)
                .register(registry)
                .increment();
        Timer.builder("platform.workflow.duration")
                .tag("workflow", workflowId == null ? "unknown" : workflowId)
                .tag("status", finalStatus == null ? "UNKNOWN" : finalStatus)
                .register(registry)
                .record(Math.max(0L, durationMs), TimeUnit.MILLISECONDS);
    }

    public void recordCompensation(String workflowId, String stepName, boolean succeeded) {
        MeterRegistry registry = meterRegistryProvider.getIfAvailable();
        if (registry == null) return;
        Counter.builder("platform.workflow.compensations")
                .tag("workflow", workflowId == null ? "unknown" : workflowId)
                .tag("step", stepName == null ? "unknown" : stepName)
                .tag("outcome", succeeded ? "SU" : "FA")
                .register(registry)
                .increment();
    }
}
`,
            'platform-core',
            'Micrometer workflow & compensation metrics recorder'
          ),
        ]
      : []),
    {
      path: `${resRoot}/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`,
      content: `${bp}.core.PlatformCoreAutoConfiguration\n`,
      category: 'platform-core',
      ownership: 'generated-managed',
      language: 'text',
      description: 'Spring Boot 3 AutoConfiguration registration for platform-core',
    },
    {
      path: `${resRoot}/db/migration/V1__init_platform_tables.sql`,
      content: `-- Platform Core Base Schema (compatible with H2 / PostgreSQL / SQLite / MSSQL)
CREATE TABLE IF NOT EXISTS platform_workflow_execution (
    execution_id VARCHAR(64) PRIMARY KEY,
    workflow_id VARCHAR(128) NOT NULL,
    business_key VARCHAR(128),
    correlation_id VARCHAR(128),
    final_status VARCHAR(48) NOT NULL,
    http_status INT NOT NULL,
    running BOOLEAN NOT NULL,
    masked_input_json TEXT,
    response_json TEXT,
    started_at TIMESTAMP NOT NULL,
    ended_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_wf_exec_wf_bk ON platform_workflow_execution (workflow_id, business_key);

CREATE TABLE IF NOT EXISTS platform_step_journal (
    id VARCHAR(64) PRIMARY KEY,
    execution_id VARCHAR(64) NOT NULL,
    workflow_id VARCHAR(128) NOT NULL,
    business_key VARCHAR(128),
    correlation_id VARCHAR(128),
    step_name VARCHAR(128) NOT NULL,
    phase VARCHAR(32) NOT NULL,
    forward_step_name VARCHAR(128),
    status VARCHAR(32) NOT NULL,
    input_json TEXT,
    output_json TEXT,
    error_message TEXT,
    duration_ms BIGINT DEFAULT 0,
    recorded_at TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_step_journal_bk ON platform_step_journal (business_key);
CREATE INDEX IF NOT EXISTS idx_step_journal_corr ON platform_step_journal (correlation_id);

CREATE TABLE IF NOT EXISTS platform_rejected_request (
    id VARCHAR(64) PRIMARY KEY,
    workflow_id VARCHAR(128) NOT NULL,
    business_key VARCHAR(128),
    correlation_id VARCHAR(128),
    http_code INT NOT NULL,
    error_code VARCHAR(64),
    message TEXT,
    masked_input_json TEXT,
    errors_json TEXT,
    recorded_at TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_business_lock (
    lock_key VARCHAR(256) PRIMARY KEY,
    workflow_id VARCHAR(128) NOT NULL,
    lock_type VARCHAR(64) NOT NULL,
    target_key VARCHAR(128) NOT NULL,
    owner_seq VARCHAR(128) NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_exception_case (
    id VARCHAR(64) PRIMARY KEY,
    workflow_id VARCHAR(128) NOT NULL,
    business_key VARCHAR(128) NOT NULL,
    sequence_number VARCHAR(128),
    final_status VARCHAR(48) NOT NULL,
    severity VARCHAR(16) NOT NULL,
    status VARCHAR(32) NOT NULL,
    message TEXT,
    proposed_action VARCHAR(48),
    maker_id VARCHAR(128),
    maker_note TEXT,
    checker_id VARCHAR(128),
    checker_note TEXT,
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP NOT NULL
);
`,
      category: 'platform-core',
      ownership: 'generated-managed',
      language: 'sql',
      description: 'Flyway V1 platform base tables DDL',
    }
  );

  return files;
}

export function emitAppRuntimeFiles(
  blueprints: FeatureBlueprintIR[],
  options: CodegenOptions
): GeneratedFile[] {
  const bp = options.basePackage;
  const p = pkgPath(bp);
  const files: GeneratedFile[] = [];

  files.push(
    javaFile(
      `app-runtime/src/main/java/${p}/app/PlatformApplication.java`,
      `package ${bp}.app;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * Thin runtime assembly application.
 * Feature modules are discovered automatically via Spring Boot AutoConfiguration.imports —
 * adding a new Feature module requires zero changes to this class.
 */
@SpringBootApplication
public class PlatformApplication {
    public static void main(String[] args) {
        SpringApplication.run(PlatformApplication.class, args);
    }
}
`,
      'app-runtime',
      'Thin Spring Boot runtime assembly entry point',
      'user-scaffold'
    )
  );

  if (options.includeObservability) {
    const featureGroups = blueprints
      .map(
        (b) => `    @Bean
    public GroupedOpenApi ${b.packageSegment}OpenApiGroup() {
        return GroupedOpenApi.builder()
                .group("feature-${b.featureId}")
                .packagesToScan("${bp}.features.${b.packageSegment}.web")
                .build();
    }`
      )
      .join('\n\n');

    files.push(
      javaFile(
        `app-runtime/src/main/java/${p}/app/OpenApiConfig.java`,
        `package ${bp}.app;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import org.springdoc.core.models.GroupedOpenApi;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Grouped Springdoc OpenAPI 3 specification configuration.
 * Separates Platform Admin APIs from individual pluggable Feature module APIs in Swagger UI.
 */
@Configuration
public class OpenApiConfig {

    @Bean
    public OpenAPI platformOpenAPI() {
        return new OpenAPI()
                .info(new Info()
                        .title("${options.artifactId} API")
                        .version("${options.projectVersion}")
                        .description("Pure Java Spring Boot ${options.springBootVersion} multi-module orchestration platform (zero state-machine runtime)."));
    }

    @Bean
    public GroupedOpenApi platformAdminOpenApiGroup() {
        return GroupedOpenApi.builder()
                .group("platform-admin")
                .pathsToMatch("/api/admin/**")
                .build();
    }
${featureGroups ? '\n' + featureGroups + '\n' : ''}}
`,
        'app-runtime',
        'Grouped Springdoc OpenAPI 3 & Swagger UI configuration'
      )
    );
  }

  if (options.includeStructuredLogging) {
    files.push({
      path: 'app-runtime/src/main/resources/logback-spring.xml',
      content: `<?xml version="1.0" encoding="UTF-8"?>
<configuration>
    <include resource="org/springframework/boot/logging/logback/defaults.xml"/>

    <springProfile name="!prod">
        <appender name="CONSOLE_HUMAN" class="ch.qos.logback.core.ConsoleAppender">
            <encoder>
                <pattern>%d{yyyy-MM-dd HH:mm:ss.SSS} %-5level [%thread] [corr=%X{correlationId:-none} wf=%X{workflowId:--} bk=%X{businessKey:--}] %logger{36} - %msg%n</pattern>
            </encoder>
        </appender>
        <root level="INFO">
            <appender-ref ref="CONSOLE_HUMAN"/>
        </root>
    </springProfile>

    <springProfile name="prod">
        <include resource="org/springframework/boot/logging/logback/console-appender.xml"/>
        <root level="INFO">
            <appender-ref ref="CONSOLE"/>
        </root>
    </springProfile>
</configuration>
`,
      category: 'app-runtime',
      ownership: 'user-scaffold',
      language: 'xml',
      description: 'Profile-aware Logback configuration with MDC correlation/workflow/businessKey fields',
    });
  }

  const externalHostYamlLines: string[] = [];
  const seenHostKeys = new Set<string>();
  for (const b of blueprints) {
    for (const hg of b.externalHostGroups) {
      if (seenHostKeys.has(hg.hostKey)) continue;
      seenHostKeys.add(hg.hostKey);
      externalHostYamlLines.push(
        `    ${hg.hostKey}:`,
        `      base-url: \${EXTERNAL_${hg.hostKey.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_URL:${hg.defaultBaseUrl}}`
      );
    }
  }

  const dbConfig = (() => {
    switch (options.databaseDialect) {
      case 'postgresql':
        return {
          url: '${DB_URL:jdbc:postgresql://localhost:5432/platform}',
          driver: 'org.postgresql.Driver',
          user: '${DB_USER:platform}',
          pass: '${DB_PASS:platform}',
          ddl: 'validate',
        };
      case 'mssql':
        return {
          url: '${DB_URL:jdbc:sqlserver://localhost:1433;databaseName=platform;encrypt=false}',
          driver: 'com.microsoft.sqlserver.jdbc.SQLServerDriver',
          user: '${DB_USER:sa}',
          pass: '${DB_PASS:ChangeMe123!}',
          ddl: 'validate',
        };
      case 'sqlite':
        return {
          url: '${DB_URL:jdbc:sqlite:./data/platform.db}',
          driver: 'org.sqlite.JDBC',
          user: '',
          pass: '',
          ddl: 'update',
        };
      default:
        return {
          url: '${DB_URL:jdbc:h2:mem:platform;DB_CLOSE_DELAY=-1;MODE=PostgreSQL}',
          driver: 'org.h2.Driver',
          user: '${DB_USER:sa}',
          pass: '${DB_PASS:}',
          ddl: 'update',
        };
    }
  })();

  const actuatorExposure = options.includeObservability
    ? 'health,info,metrics,prometheus'
    : 'health,info,metrics';

  const observabilityYaml = options.includeObservability
    ? `  endpoint:
    health:
      probes:
        enabled: true
      show-details: when-authorized
  health:
    livenessstate:
      enabled: true
    readinessstate:
      enabled: true
  tracing:
    sampling:
      probability: \${OTEL_TRACING_SAMPLING_PROBABILITY:1.0}
  otlp:
    tracing:
      endpoint: \${OTEL_EXPORTER_OTLP_ENDPOINT:http://localhost:4318/v1/traces}
  metrics:
    tags:
      application: \${spring.application.name}`
    : `  endpoint:
    health:
      probes:
        enabled: true`;

  files.push(
    {
      path: 'app-runtime/src/main/resources/application.yml',
      content: `server:
  port: \${SERVER_PORT:8080}
  shutdown: graceful

spring:
  application:
    name: ${options.artifactId}
  lifecycle:
    timeout-per-shutdown-phase: 20s
  datasource:
    url: ${dbConfig.url}
    driver-class-name: ${dbConfig.driver}
    username: ${dbConfig.user}
    password: ${dbConfig.pass}
  jpa:
    hibernate:
      ddl-auto: ${dbConfig.ddl}
    open-in-view: false
  flyway:
    enabled: ${options.databaseDialect === 'postgresql' || options.databaseDialect === 'mssql'}

management:
  endpoints:
    web:
      exposure:
        include: ${actuatorExposure}
${observabilityYaml}

springdoc:
  swagger-ui:
    path: /swagger-ui.html
    operationsSorter: method

platform:
  http:
    connect-timeout-ms: \${PLATFORM_HTTP_CONNECT_TIMEOUT_MS:3000}
    read-timeout-ms: \${PLATFORM_HTTP_READ_TIMEOUT_MS:10000}
  validation:
    mode: \${PLATFORM_VALIDATION_MODE:${options.validationModeDefault}}
  external:
${externalHostYamlLines.length > 0 ? externalHostYamlLines.join('\n') : '    default:\n      base-url: http://localhost:8091'}
`,
      category: 'app-runtime',
      ownership: 'user-scaffold',
      language: 'yaml',
      description: 'Base Spring Boot application.yml configuration with Actuator probes & HTTP timeouts',
    },
    {
      path: 'app-runtime/src/main/resources/application-local.yml',
      content: `spring:
  datasource:
    url: jdbc:h2:mem:platform_local;DB_CLOSE_DELAY=-1;MODE=PostgreSQL
    driver-class-name: org.h2.Driver
    username: sa
    password: ""
  h2:
    console:
      enabled: true
      path: /h2-console
  jpa:
    hibernate:
      ddl-auto: update
  flyway:
    enabled: false

logging:
  level:
    ${bp}: DEBUG
`,
      category: 'app-runtime',
      ownership: 'user-scaffold',
      language: 'yaml',
      description: 'Local development Spring profile (in-memory H2 + H2 console)',
    },
    {
      path: 'app-runtime/src/main/resources/application-prod.yml',
      content: `spring:
  jpa:
    hibernate:
      ddl-auto: validate
  flyway:
    enabled: true
  h2:
    console:
      enabled: false

logging:${options.includeStructuredLogging ? `
  structured:
    format:
      console: ecs` : ''}
  level:
    root: INFO
    ${bp}: INFO
`,
      category: 'app-runtime',
      ownership: 'user-scaffold',
      language: 'yaml',
      description: 'Production Spring profile with Flyway validation and Spring Boot 3.4 structured logging',
    }
  );

  return files;
}
