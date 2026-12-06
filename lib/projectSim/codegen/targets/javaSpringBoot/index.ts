import { buildCodegenManifest } from '../../manifest';
import type {
  CodegenOptions,
  CodegenTargetPlugin,
  FeatureBlueprintIR,
  FlowNodeCodeLocation,
  GeneratedFile,
  GeneratedFileCategory,
  GeneratedProjectTree,
} from '../../ir/types';
import {
  emitDevOpsAndDocsFiles,
  emitFeatureAutoConfigurationFiles,
  emitFeatureModulePom,
  emitPlatformPomsAndRootBuild,
} from './buildFilesEmitter';
import { emitFeatureExternalClients } from './javaClientEmitter';
import { emitFeatureControllerFile } from './javaControllerEmitter';
import { emitFeatureDtoFiles } from './javaDtoEmitter';
import { emitFeatureFlowFilesWithLocations } from './javaFlowEmitter';
import { emitFeatureTestFiles } from './javaScenarioTestEmitter';
import { emitFeatureCustomServices } from './javaServiceAdapter';
import { emitMockServerFiles } from './mockServerTemplates';
import {
  emitAppRuntimeFiles,
  emitPlatformCoreFiles,
  emitPlatformSpiFiles,
} from './platformBaseTemplates';

function emitSingleFeatureFiles(
  blueprint: FeatureBlueprintIR,
  options: CodegenOptions
): { files: GeneratedFile[]; nodeLocations: FlowNodeCodeLocation[] } {
  const flowEmitted = emitFeatureFlowFilesWithLocations(blueprint, options);
  return {
    files: [
      emitFeatureModulePom(blueprint, options),
      ...emitFeatureAutoConfigurationFiles(blueprint, options),
      ...emitFeatureDtoFiles(blueprint, options),
      ...emitFeatureExternalClients(blueprint, options),
      emitFeatureControllerFile(blueprint, options),
      ...flowEmitted.files,
      ...emitFeatureCustomServices(blueprint, options),
      ...emitFeatureTestFiles(blueprint, options),
    ],
    nodeLocations: flowEmitted.nodeLocations,
  };
}

function computeTreeStats(files: GeneratedFile[]): GeneratedProjectTree['stats'] {
  const byCategory: Record<GeneratedFileCategory, number> = {
    'root-build': 0,
    'platform-spi': 0,
    'platform-core': 0,
    'feature-module': 0,
    'app-runtime': 0,
    'mock-server': 0,
    tests: 0,
    devops: 0,
    docs: 0,
  };
  let totalLines = 0;
  let javaFiles = 0;
  let testFiles = 0;

  for (const f of files) {
    byCategory[f.category] = (byCategory[f.category] ?? 0) + 1;
    totalLines += f.content.split('\n').length;
    if (f.language === 'java') javaFiles += 1;
    if (f.category === 'tests') testFiles += 1;
  }

  return {
    totalFiles: files.length,
    totalLines,
    javaFiles,
    testFiles,
    byCategory,
  };
}

export const JavaSpringBootTargetPlugin: CodegenTargetPlugin = {
  id: 'java-spring-boot',
  info: {
    id: 'java-spring-boot',
    labelZh: 'Java Spring Boot 3.4（純 Java，無狀態機）',
    labelEn: 'Java Spring Boot 3.4 (Pure Java, Zero State Machine)',
    status: 'ready',
    stackSummary:
      'Java 21 / 17 · Spring Boot 3.4 · Maven Wrapper · JPA · RestClient · OpenAPI · Micrometer/OTel · JUnit 5 · ArchUnit',
    architectureMapping: [
      {
        concept: 'Platform Base',
        implementation: 'platform-spi + platform-core + app-runtime (Maven multi-module + ./mvnw)',
      },
      {
        concept: 'Pluggable Feature',
        implementation: 'features/feature-<id> + Spring Boot AutoConfiguration.imports',
      },
      {
        concept: 'Orchestration',
        implementation: 'Pure Java @Service orchestrators, structured control flow & MDC tracing',
      },
      {
        concept: 'Compensation',
        implementation: 'DefaultCompensationScope LIFO stack (zero Seata Saga engine)',
      },
      {
        concept: 'External Hosts',
        implementation: 'Typed RestClient clients (configurable timeouts) + optional SpEL Mock Server',
      },
      {
        concept: 'Observability & CI',
        implementation: 'Actuator K8s Probes + Prometheus/OTel + Grouped OpenAPI + ECS Logs + GitHub CI',
      },
      {
        concept: 'Testing',
        implementation: 'JUnit 5 + MockMvc E2E scenarios + ArchUnit boundary checks',
      },
    ],
  },

  emit(blueprints: FeatureBlueprintIR[], options: CodegenOptions): GeneratedProjectTree {
    const mode = options.packageMode;
    const activeBlueprints = mode === 'platform-base-only' ? [] : blueprints;
    const files: GeneratedFile[] = [];
    const nodeLocations: FlowNodeCodeLocation[] = [];

    if (mode === 'feature-module-only') {
      // Emit only feature module(s) + feature registration snippet README
      for (const b of activeBlueprints) {
        const res = emitSingleFeatureFiles(b, options);
        files.push(...res.files);
        nodeLocations.push(...res.nodeLocations);
      }
      const primary = activeBlueprints[0];
      if (primary) {
        files.push({
          path: `features/${primary.moduleArtifactId}/INTEGRATION.md`,
          content: `# Integrating \`${primary.moduleArtifactId}\` into Existing Platform Base

1. Copy \`features/${primary.moduleArtifactId}/\` into your platform base repository under \`features/\`.
2. Run \`./scripts/register-feature.sh ${primary.moduleArtifactId}\` (or PowerShell \`./scripts/register-feature.ps1 ${primary.moduleArtifactId}\`).
3. Verify compilation & tests:
   \`\`\`bash
   ./mvnw -pl features/${primary.moduleArtifactId} test
   \`\`\`
`,
          category: 'docs',
          ownership: 'generated-managed',
          language: 'markdown',
          featureId: primary.featureId,
          description: 'Feature module drop-in integration guide',
        });
      }
    } else {
      // full-project | platform-base-only | multi-feature-workspace
      files.push(...emitPlatformPomsAndRootBuild(activeBlueprints, options));
      files.push(...emitPlatformSpiFiles(options));
      files.push(...emitPlatformCoreFiles(options));
      for (const b of activeBlueprints) {
        const res = emitSingleFeatureFiles(b, options);
        files.push(...res.files);
        nodeLocations.push(...res.nodeLocations);
      }
      files.push(...emitAppRuntimeFiles(activeBlueprints, options));
      files.push(...emitMockServerFiles(activeBlueprints, options));
      files.push(...emitDevOpsAndDocsFiles(activeBlueprints, options));
    }

    // Sort deterministically by path for clean diffs and reproducible builds
    files.sort((a, b) => a.path.localeCompare(b.path));

    const manifest = buildCodegenManifest(files, activeBlueprints, options);
    files.push({
      path: '.codegen-manifest.json',
      content: JSON.stringify(manifest, null, 2) + '\n',
      category: 'root-build',
      ownership: 'merge-marker-managed',
      language: 'json',
      description: 'Deterministic SHA-256 ownership manifest (supports multi-feature incremental merge)',
    });

    const rootFolderName =
      mode === 'feature-module-only' && activeBlueprints[0]
        ? activeBlueprints[0].moduleArtifactId
        : mode === 'platform-base-only'
          ? `${options.artifactId}-base`
          : activeBlueprints.length === 1
            ? `${activeBlueprints[0].featureId}-springboot`
            : `${options.artifactId}-workspace`;

    return {
      target: 'java-spring-boot',
      packageMode: mode,
      rootFolderName,
      featureIds: activeBlueprints.map((b) => b.featureId),
      generatedAt: new Date().toISOString(),
      options,
      files,
      manifest,
      nodeLocations,
      stats: computeTreeStats(files),
    };
  },
};
