import { toPascalCase, toSafeJavaIdentifier } from '../../ir/schemaAnalyzer';
import type {
  CodegenOptions,
  EntryEndpointIR,
  FeatureBlueprintIR,
  GeneratedFile,
} from '../../ir/types';
import { escapeJavaString } from './javaExprEmitter';

function findEndpoint(
  blueprint: FeatureBlueprintIR,
  opId?: string,
  preferQuery = false
): EntryEndpointIR | undefined {
  if (opId) {
    const exact = blueprint.entryEndpoints.find((e) => e.opId === opId);
    if (exact) return exact;
  }
  if (preferQuery) {
    return blueprint.entryEndpoints.find((e) => e.isQueryEndpoint);
  }
  return blueprint.entryEndpoints.find((e) => !e.isQueryEndpoint) ?? blueprint.entryEndpoints[0];
}

function resolvePathTemplate(
  fullPath: string,
  pathParams: Record<string, string>
): string {
  let out = fullPath;
  for (const [k, v] of Object.entries(pathParams)) {
    out = out.replace(new RegExp(`\\{${k}\\}`, 'gi'), v);
  }
  // Replace any remaining placeholders with safe defaults
  return out.replace(/\{[^}]+\}/g, 'TEST_PARAM');
}

export function emitFeatureTestFiles(
  blueprint: FeatureBlueprintIR,
  options: CodegenOptions
): GeneratedFile[] {
  const files: GeneratedFile[] = [];
  const bp = options.basePackage;
  const featurePkg = `${bp}.features.${blueprint.packageSegment}`;
  const testBase = `features/${blueprint.moduleArtifactId}/src/test/java/${featurePkg.replace(/\./g, '/')}`;

  // 1. ArchUnit module isolation test (enforces Base + Feature separation and zero Seata dependencies)
  if (options.includeArchUnitTests) {
    files.push({
      path: `${testBase}/${blueprint.pascalName}ArchitectureTest.java`,
      content: `package ${featurePkg};

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.lang.ArchRule;
import org.junit.jupiter.api.Test;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

/**
 * Verifies strict Platform Base + Feature Module architecture boundaries:
 * 1. Zero dependency on Seata Saga state-machine engine.
 * 2. Feature modules depend only on platform-spi / platform-core public runtime, never on other features.
 */
class ${blueprint.pascalName}ArchitectureTest {

    @Test
    void featureModuleMustNotDependOnStateMachineEngine() {
        JavaClasses classes = new ClassFileImporter().importPackages("${featurePkg}");
        ArchRule rule = noClasses()
                .should().dependOnClassesThat()
                .resideInAnyPackage("io.seata..", "org.apache.seata..")
                .allowEmptyShould(true);
        rule.check(classes);
    }

    @Test
    void featureModuleMustNotDependOnOtherFeatureModules() {
        JavaClasses classes = new ClassFileImporter().importPackages("${featurePkg}");
        ArchRule rule = noClasses()
                .should().dependOnClassesThat()
                .resideOutsideOfPackages(
                        "${featurePkg}..",
                        "${bp}.spi..",
                        "${bp}.core..",
                        "java..",
                        "jakarta..",
                        "org.springframework..",
                        "org.slf4j..",
                        "com.fasterxml..",
                        "io.swagger.."
                )
                .allowEmptyShould(true);
        rule.check(classes);
    }
}
`,
      category: 'tests',
      ownership: 'generated-managed',
      language: 'java',
      featureId: blueprint.featureId,
      description: 'ArchUnit test enforcing pure Java & feature isolation boundaries',
    });
  }

  // 2. Scenario E2E Test Suite (JUnit 5 + MockMvc + In-Process ExternalApiClient Stub)
  if (options.includeScenarioTests) {
    const testClassName = `${blueprint.pascalName}ScenarioE2ETest`;
    const basePayloadJson = JSON.stringify(blueprint.scenarioDefaults.basePayload ?? {});
    const defaultPathParams = blueprint.scenarioDefaults.pathParams ?? {};

    const testMethods: string[] = [];

    if (blueprint.scenarios.length === 0) {
      const ep = findEndpoint(blueprint, undefined, false);
      const path = resolvePathTemplate(ep?.fullPath || '/api/v1/execute', defaultPathParams);
      testMethods.push(`    @Test
    @DisplayName("Smoke test: entry endpoint responds cleanly")
    void smokeTestEntryEndpoint() throws Exception {
        mockMvc.perform(post("${escapeJavaString(path)}")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("${escapeJavaString(basePayloadJson)}"))
                .andExpect(status().is2xxSuccessful());
    }`);
    } else {
      blueprint.scenarios.forEach((sc, idx) => {
        const methodName = toSafeJavaIdentifier(
          `scenario_${toPascalCase(sc.id || `Case${idx + 1}`)}`,
          `scenario${idx + 1}`
        );
        const stepLines: string[] = [];
        const varsMap: Record<string, string> = {};
        if (sc.vars) {
          for (const [vk, vv] of Object.entries(sc.vars)) {
            const resolved = String(vv).replace(
              /\{\{seq(?::([^}]+))?\}\}/g,
              (_, prefix) => `${prefix || 'SEQ'}20260101${String(idx + 1).padStart(4, '0')}`
            );
            varsMap[vk] = resolved;
          }
        }

        const expand = (val: unknown): unknown => {
          if (typeof val === 'string') {
            let s = val;
            for (const [vk, vv] of Object.entries(varsMap)) {
              s = s.replace(new RegExp(`\\{\\{${vk}\\}\\}`, 'g'), vv);
            }
            s = s.replace(
              /\{\{seq(?::([^}]+))?\}\}/g,
              (_, prefix) => `${prefix || 'SEQ'}20260101${String(idx + 1).padStart(4, '0')}`
            );
            return s;
          }
          if (Array.isArray(val)) return val.map(expand);
          if (val && typeof val === 'object') {
            const out: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
              out[k] = expand(v);
            }
            return out;
          }
          return val;
        };

        stepLines.push('        mockExternalApi.resetChaos();');

        sc.steps.forEach((step, sIdx) => {
          if (step.type === 'chaos') {
            const targetKey = step.targetOpId || step.chaos?.key || '*';
            const mode = step.chaos?.mode || 'NORMAL';
            const code = step.chaos?.httpCode ?? 504;
            stepLines.push(
              `        // Step ${sIdx + 1}: chaos override on ${targetKey} (${mode})`,
              `        mockExternalApi.setChaos("${escapeJavaString(targetKey)}", "${escapeJavaString(mode)}", ${code});`
            );
            return;
          }

          if (step.type === 'admin_four_eyes') {
            const bk = String(expand(step.businessKey || ''));
            stepLines.push(
              `        // Step ${sIdx + 1}: Four-eyes exception case approval for ${bk}`,
              `        mockMvc.perform(get("/api/admin/cases")).andExpect(status().isOk());`
            );
            return;
          }

          const isQuery = step.type === 'query';
          const ep = findEndpoint(
            blueprint,
            step.operationId ||
              (isQuery
                ? blueprint.scenarioDefaults.queryOperationId
                : blueprint.scenarioDefaults.entryOperationId),
            isQuery
          );
          const mergedPathParams: Record<string, string> = {
            ...defaultPathParams,
            ...(expand(step.pathParams ?? {}) as Record<string, string>),
          };
          const resolvedPath = resolvePathTemplate(
            step.path || ep?.fullPath || '/api/v1/execute',
            mergedPathParams
          );
          const httpMethod = (step.method || ep?.method || (isQuery ? 'GET' : 'POST')).toLowerCase();
          const mergedPayload = isQuery
            ? undefined
            : {
                ...(blueprint.scenarioDefaults.basePayload ?? {}),
                ...(expand(step.payload ?? {}) as Record<string, unknown>),
              };

          const mvcCall =
            httpMethod === 'get'
              ? `get("${escapeJavaString(resolvedPath)}")`
              : `${httpMethod}("${escapeJavaString(resolvedPath)}").contentType(MediaType.APPLICATION_JSON).content("${escapeJavaString(JSON.stringify(mergedPayload ?? {}))}")`;

          stepLines.push(`        // Step ${sIdx + 1}: ${step.id} (${httpMethod.toUpperCase()} ${resolvedPath})`);
          stepLines.push(`        MvcResult stepResult${sIdx} = mockMvc.perform(${mvcCall})`);

          if (step.expect?.httpStatus) {
            stepLines.push(`                .andExpect(status().is(${step.expect.httpStatus}))`);
          } else if (step.expect?.httpStatusIn && step.expect.httpStatusIn.length > 0) {
            const expectedCodes = step.expect.httpStatusIn.join(', ');
            stepLines.push(
              `                .andExpect(r -> assertTrue(List.of(${expectedCodes}).contains(r.getResponse().getStatus()), "Unexpected HTTP status: " + r.getResponse().getStatus()))`
            );
          }

          if (step.expect?.headers) {
            for (const [hk, hv] of Object.entries(step.expect.headers)) {
              if (hv && hv !== '*') {
                stepLines.push(
                  `                .andExpect(header().string("${escapeJavaString(hk)}", "${escapeJavaString(String(expand(hv)))}"))`
                );
              } else {
                stepLines.push(
                  `                .andExpect(header().exists("${escapeJavaString(hk)}"))`
                );
              }
            }
          }

          stepLines.push('                .andReturn();');
          stepLines.push(`        assertNotNull(stepResult${sIdx}.getResponse().getContentAsString());`);
        });

        testMethods.push(`    @Test
    @DisplayName("${escapeJavaString(`${sc.id}: ${sc.name}`)}")
    void ${methodName}() throws Exception {
${stepLines.join('\n')}
    }`);
      });
    }

    files.push({
      path: `${testBase}/${testClassName}.java`,
      content: `package ${featurePkg};

import ${bp}.core.PlatformCoreAutoConfiguration;
import ${bp}.spi.ExternalApiClient;
import ${bp}.spi.NormalizedHostResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Generated E2E scenario test suite from tests/scenarios.yaml (${blueprint.scenarios.length} scenario(s)).
 * Boots the pure Java Spring Boot feature module + platform-core against H2 with an in-process external host stub.
 */
@SpringBootTest(
        classes = ${testClassName}.TestApp.class,
        properties = {
                "spring.datasource.url=jdbc:h2:mem:test_${blueprint.packageSegment};DB_CLOSE_DELAY=-1;MODE=PostgreSQL",
                "spring.datasource.driver-class-name=org.h2.Driver",
                "spring.datasource.username=sa",
                "spring.datasource.password=",
                "spring.jpa.hibernate.ddl-auto=create-drop",
                "spring.flyway.enabled=false"
        }
)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ${testClassName} {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InMemoryStubExternalApiClient mockExternalApi;

${testMethods.join('\n\n')}

    @SpringBootApplication
    @Import({PlatformCoreAutoConfiguration.class, ${blueprint.pascalName}AutoConfiguration.class})
    static class TestApp {
        @Bean
        @Primary
        InMemoryStubExternalApiClient inMemoryStubExternalApiClient() {
            return new InMemoryStubExternalApiClient();
        }
    }

    static class InMemoryStubExternalApiClient implements ExternalApiClient {
        private final Map<String, String> chaosModes = new ConcurrentHashMap<>();
        private final Map<String, Integer> chaosHttpCodes = new ConcurrentHashMap<>();

        void setChaos(String key, String mode, int httpCode) {
            chaosModes.put(key, mode);
            chaosHttpCodes.put(key, httpCode);
        }

        void resetChaos() {
            chaosModes.clear();
            chaosHttpCodes.clear();
        }

        @Override
        public NormalizedHostResponse invokeOperation(String opId, Map<String, Object> payload) {
            return resolveResponse(opId, payload);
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
            @SuppressWarnings("unchecked")
            Map<String, Object> payload = body instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of();
            return resolveResponse(pathTemplate, payload);
        }

        private NormalizedHostResponse resolveResponse(String key, Map<String, Object> payload) {
            String mode = chaosModes.getOrDefault(key, chaosModes.getOrDefault("*", "NORMAL"));
            if ("FORCE_HTTP".equals(mode)) {
                int code = chaosHttpCodes.getOrDefault(key, chaosHttpCodes.getOrDefault("*", 504));
                String st = (code == 408 || code >= 502) ? "UN" : "FA";
                return new NormalizedHostResponse(code, st, "CHAOS_HTTP", "Injected chaos HTTP " + code, Map.of());
            }
            Map<String, Object> okBody = new LinkedHashMap<>();
            okBody.put("returnCode", "0000");
            okBody.put("returnMessage", "OK");
            okBody.put("status", "SU");
            return new NormalizedHostResponse(200, "SU", null, "OK", okBody);
        }
    }
}
`,
      category: 'tests',
      ownership: 'generated-managed',
      language: 'java',
      featureId: blueprint.featureId,
      description: `JUnit 5 + MockMvc E2E test suite (${blueprint.scenarios.length} scenarios)`,
    });
  }

  return files;
}
