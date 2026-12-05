import type { CodegenOptions, FeatureBlueprintIR, GeneratedFile } from '../../ir/types';

function pkgPath(basePackage: string): string {
  return basePackage.replace(/\./g, '/');
}

/**
 * Generates an optional standalone Spring Boot Mock Server (`mock-server-app/`)
 * that evaluates external host `_mocks/*.rules.yaml` with native SpringEL and supports
 * `/__mock/chaos` runtime fault injection for local & integration testing.
 */
export function emitMockServerFiles(
  blueprints: FeatureBlueprintIR[],
  options: CodegenOptions
): GeneratedFile[] {
  if (!options.includeMockServer) return [];

  const bp = options.basePackage;
  const p = pkgPath(bp);
  const javaRoot = `mock-server-app/src/main/java/${p}/mockserver`;
  const resRoot = `mock-server-app/src/main/resources`;
  const files: GeneratedFile[] = [];

  // Build consolidated mock catalog YAML from all features' external operations
  const routesCatalog: Array<{
    opId: string;
    method: string;
    path: string;
    rules: Array<{
      id: string;
      name: string;
      when: string;
      httpcode: number;
      delayMs: number;
      body: unknown;
    }>;
  }> = [];

  for (const b of blueprints) {
    for (const hg of b.externalHostGroups) {
      for (const op of hg.operations) {
        routesCatalog.push({
          opId: op.opId,
          method: op.method,
          path: op.fullPath,
          rules: op.rules.map((r) => ({
            id: r.id,
            name: r.name || r.id,
            when: r.when || 'true',
            httpcode: Number(r.httpcode ?? r.statusCode ?? r.status ?? 200),
            delayMs: Number(r.delayMs ?? 0),
            body: r.body ?? { returnCode: '0000', message: 'OK' },
          })),
        });
      }
    }
  }

  files.push(
    {
      path: `${resRoot}/mock-routes.json`,
      content: JSON.stringify(routesCatalog, null, 2) + '\n',
      category: 'mock-server',
      ownership: 'generated-managed',
      language: 'json',
      description: 'Compiled external mock rules catalog for standalone Mock Server',
    },
    {
      path: `${resRoot}/application.yml`,
      content: `server:
  port: \${MOCK_SERVER_PORT:8091}
spring:
  application:
    name: ${options.artifactId}-mock-server
`,
      category: 'mock-server',
      ownership: 'generated-managed',
      language: 'yaml',
      description: 'Standalone Mock Server configuration',
    },
    {
      path: `${javaRoot}/MockServerApplication.java`,
      content: `package ${bp}.mockserver;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class MockServerApplication {
    public static void main(String[] args) {
        SpringApplication.run(MockServerApplication.class, args);
    }
}
`,
      category: 'mock-server',
      ownership: 'generated-managed',
      language: 'java',
      description: 'Standalone Spring Boot Mock Server entry point',
    },
    {
      path: `${javaRoot}/SpelMockDispatcherController.java`,
      content: `package ${bp}.mockserver;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.expression.ExpressionParser;
import org.springframework.expression.spel.standard.SpelExpressionParser;
import org.springframework.expression.spel.support.StandardEvaluationContext;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.AntPathMatcher;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Dynamic SpEL-driven External Host Mock Server with live Chaos Engineering control API.
 */
@RestController
public class SpelMockDispatcherController {

    private final ObjectMapper objectMapper;
    private final ExpressionParser spel = new SpelExpressionParser();
    private final AntPathMatcher pathMatcher = new AntPathMatcher();
    private final List<Map<String, Object>> routes;
    private final Map<String, Map<String, Object>> chaosOverrides = new ConcurrentHashMap<>();

    public SpelMockDispatcherController(ObjectMapper objectMapper) throws Exception {
        this.objectMapper = objectMapper;
        try (InputStream is = new ClassPathResource("mock-routes.json").getInputStream()) {
            this.routes = objectMapper.readValue(is, new TypeReference<>() {});
        }
    }

    @GetMapping("/__mock/routes")
    public List<Map<String, Object>> listRoutes() {
        return routes;
    }

    @PostMapping("/__mock/chaos")
    public Map<String, Object> setChaos(@RequestBody Map<String, Object> override) {
        String key = String.valueOf(override.getOrDefault("key", "*"));
        chaosOverrides.put(key, new LinkedHashMap<>(override));
        return Map.of("status", "APPLIED", "key", key);
    }

    @DeleteMapping("/__mock/chaos")
    public Map<String, Object> clearChaos() {
        chaosOverrides.clear();
        return Map.of("status", "CLEARED");
    }

    @RequestMapping(value = "/**", produces = MediaType.APPLICATION_JSON_VALUE)
    @SuppressWarnings("unchecked")
    public ResponseEntity<Object> dispatch(
            HttpServletRequest request,
            @RequestBody(required = false) Map<String, Object> body
    ) throws Exception {
        String method = request.getMethod();
        String path = request.getRequestURI();
        Map<String, Object> payload = body == null ? Map.of() : body;

        for (Map<String, Object> route : routes) {
            String rMethod = String.valueOf(route.get("method"));
            String rPath = String.valueOf(route.get("path"));
            if (!rMethod.equalsIgnoreCase(method)) continue;
            if (!pathMatcher.match(rPath, path)) continue;

            String opId = String.valueOf(route.get("opId"));
            Map<String, Object> chaos = chaosOverrides.getOrDefault(opId, chaosOverrides.get("*"));
            if (chaos != null) {
                String mode = String.valueOf(chaos.getOrDefault("mode", "NORMAL"));
                if ("FORCE_HTTP".equals(mode)) {
                    int code = Integer.parseInt(String.valueOf(chaos.getOrDefault("httpCode", 504)));
                    Object cBody = chaos.getOrDefault("body", Map.of("errorCode", "CHAOS_HTTP", "message", "Chaos injected"));
                    return ResponseEntity.status(code).body(cBody);
                }
                if ("FORCE_DELAY".equals(mode)) {
                    long delay = Long.parseLong(String.valueOf(chaos.getOrDefault("delayMs", 300)));
                    Thread.sleep(Math.min(delay, 5000));
                }
            }

            Map<String, String> pathVars = pathMatcher.extractUriTemplateVariables(rPath, path);
            List<Map<String, Object>> rules = (List<Map<String, Object>>) route.getOrDefault("rules", List.of());
            for (Map<String, Object> rule : rules) {
                if (matchesWhen(String.valueOf(rule.getOrDefault("when", "true")), payload, pathVars)) {
                    int httpCode = Integer.parseInt(String.valueOf(rule.getOrDefault("httpcode", 200)));
                    long delayMs = Long.parseLong(String.valueOf(rule.getOrDefault("delayMs", 0)));
                    if (delayMs > 0) Thread.sleep(Math.min(delayMs, 5000));
                    return ResponseEntity.status(httpCode).body(rule.get("body"));
                }
            }
            return ResponseEntity.ok(Map.of("returnCode", "0000", "message", "DEFAULT_MOCK_OK"));
        }

        return ResponseEntity.status(404).body(Map.of("error", "No mock route matched " + method + " " + path));
    }

    private boolean matchesWhen(String whenExpr, Map<String, Object> payload, Map<String, String> pathVars) {
        if (whenExpr == null || whenExpr.isBlank() || "true".equalsIgnoreCase(whenExpr.trim())) {
            return true;
        }
        try {
            StandardEvaluationContext ctx = new StandardEvaluationContext(payload);
            ctx.setVariable("body", payload);
            ctx.setVariable("path", pathVars);
            ctx.setVariable("root", payload);
            Boolean val = spel.parseExpression(whenExpr).getValue(ctx, Boolean.class);
            return Boolean.TRUE.equals(val);
        } catch (Exception ignored) {
            return false;
        }
    }
}
`,
      category: 'mock-server',
      ownership: 'generated-managed',
      language: 'java',
      description: 'SpringEL mock rule dispatcher and chaos control REST controller',
    }
  );

  return files;
}
