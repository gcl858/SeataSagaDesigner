import type { CodegenOptions, FeatureBlueprintIR, GeneratedFile } from '../../ir/types';
import { escapeJavaString } from './javaExprEmitter';

export const FEATURE_MODULES_START = '<!-- @codegen:feature-modules:start -->';
export const FEATURE_MODULES_END = '<!-- @codegen:feature-modules:end -->';
export const FEATURE_DEPS_START = '<!-- @codegen:feature-dependencies:start -->';
export const FEATURE_DEPS_END = '<!-- @codegen:feature-dependencies:end -->';

function dbDependencyXml(dialect: CodegenOptions['databaseDialect']): string {
  switch (dialect) {
    case 'postgresql':
      return `        <dependency>
            <groupId>org.postgresql</groupId>
            <artifactId>postgresql</artifactId>
            <scope>runtime</scope>
        </dependency>
        <dependency>
            <groupId>com.h2database</groupId>
            <artifactId>h2</artifactId>
            <scope>runtime</scope>
        </dependency>`;
    case 'mssql':
      return `        <dependency>
            <groupId>com.microsoft.sqlserver</groupId>
            <artifactId>mssql-jdbc</artifactId>
            <scope>runtime</scope>
        </dependency>
        <dependency>
            <groupId>com.h2database</groupId>
            <artifactId>h2</artifactId>
            <scope>runtime</scope>
        </dependency>`;
    case 'sqlite':
      return `        <dependency>
            <groupId>org.xerial</groupId>
            <artifactId>sqlite-jdbc</artifactId>
            <version>3.47.1.0</version>
        </dependency>
        <dependency>
            <groupId>org.hibernate.orm</groupId>
            <artifactId>hibernate-community-dialects</artifactId>
        </dependency>
        <dependency>
            <groupId>com.h2database</groupId>
            <artifactId>h2</artifactId>
            <scope>test</scope>
        </dependency>`;
    default:
      return `        <dependency>
            <groupId>com.h2database</groupId>
            <artifactId>h2</artifactId>
            <scope>runtime</scope>
        </dependency>`;
  }
}

export function emitFeatureAutoConfigurationFiles(
  blueprint: FeatureBlueprintIR,
  options: CodegenOptions
): GeneratedFile[] {
  const bp = options.basePackage;
  const featurePkg = `${bp}.features.${blueprint.packageSegment}`;
  const javaPath = `features/${blueprint.moduleArtifactId}/src/main/java/${featurePkg.replace(/\./g, '/')}/${blueprint.pascalName}AutoConfiguration.java`;
  const importsPath = `features/${blueprint.moduleArtifactId}/src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`;

  const extDescriptorBeans: string[] = [];
  for (const hg of blueprint.externalHostGroups) {
    for (const op of hg.operations) {
      const beanMethod = `extOp_${op.opId.replace(/[^A-Za-z0-9_]/g, '_')}`;
      extDescriptorBeans.push(`    @Bean
    public ExternalOperationDescriptor ${beanMethod}(
            @Value("\${${hg.baseUrlProperty}:${hg.defaultBaseUrl}}") String baseUrl
    ) {
        return new ExternalOperationDescriptor(
                "${escapeJavaString(op.opId)}",
                "${escapeJavaString(hg.hostKey)}",
                "${escapeJavaString(op.method)}",
                baseUrl,
                "${escapeJavaString(op.fullPath)}"
        );
    }`);
    }
  }

  const reconBeans = blueprint.reconciliationProfiles.map(
    (rp, idx) => `    @Bean
    public ReconciliationProfileProvider ${blueprint.packageSegment}ReconProfile${idx}() {
        return new ReconciliationProfileProvider(
                "${escapeJavaString(blueprint.featureId)}",
                "${escapeJavaString(rp.workflowId)}",
                "${escapeJavaString(rp.businessKeyField)}",
                ${rp.cutoffToleranceDays},
                List.of(${rp.hosts.map((h) => `"${escapeJavaString(h.hostId)}"`).join(', ')})
        );
    }`
  );

  const autoConfigJava = `package ${featurePkg};

import ${bp}.spi.ExternalOperationDescriptor;
import ${bp}.spi.FeatureModuleDescriptor;
import ${bp}.spi.ReconciliationProfileProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.ComponentScan;

import java.util.List;

/**
 * Pluggable Spring Boot 3 AutoConfiguration for Feature "${blueprint.featureId}".
 * Drop this module into any compatible platform base project and register it in pom.xml —
 * zero edits to PlatformApplication or platform-core required.
 */
@AutoConfiguration
@ComponentScan(basePackages = "${featurePkg}")
public class ${blueprint.pascalName}AutoConfiguration {

    @Bean
    public FeatureModuleDescriptor ${blueprint.packageSegment}FeatureDescriptor() {
        return new FeatureModuleDescriptor(
                "${escapeJavaString(blueprint.featureId)}",
                "${escapeJavaString(blueprint.displayName)}",
                "${escapeJavaString(blueprint.version)}",
                "${escapeJavaString(blueprint.rootFlowId || blueprint.featureId)}",
                "${escapeJavaString(blueprint.businessKeyField)}",
                "${escapeJavaString(blueprint.businessKeyMode)}",
                List.of(${blueprint.alertStatuses.map((s) => `"${escapeJavaString(s)}"`).join(', ')})
        );
    }
${extDescriptorBeans.length > 0 ? '\n' + extDescriptorBeans.join('\n\n') + '\n' : ''}${reconBeans.length > 0 ? '\n' + reconBeans.join('\n\n') + '\n' : ''}}
`;

  const files: GeneratedFile[] = [
    {
      path: javaPath,
      content: autoConfigJava,
      category: 'feature-module',
      ownership: 'generated-managed',
      language: 'java',
      featureId: blueprint.featureId,
      description: `Spring Boot AutoConfiguration for ${blueprint.featureId}`,
    },
    {
      path: importsPath,
      content: `${featurePkg}.${blueprint.pascalName}AutoConfiguration\n`,
      category: 'feature-module',
      ownership: 'generated-managed',
      language: 'text',
      featureId: blueprint.featureId,
      description: 'Spring Boot 3 AutoConfiguration.imports registration',
    },
  ];

  // Preserve feature OpenAPI specs, mock rules, reconciliation profiles, and SQL views in classpath resources
  for (const spec of blueprint.preservedSpecFiles) {
    files.push({
      path: `features/${blueprint.moduleArtifactId}/src/main/resources/features/${blueprint.featureId}/${spec.relativePath}`,
      content: spec.content,
      category: 'feature-module',
      ownership: 'generated-managed',
      language: spec.relativePath.endsWith('.json') ? 'json' : 'yaml',
      featureId: blueprint.featureId,
      description: `Preserved feature contract resource (${spec.relativePath})`,
    });
  }

  for (const sql of blueprint.sqlResources) {
    const relSql = sql.sourcePath.replace(/^db\//i, '').replace(/^\/+/, '');
    files.push({
      path: `features/${blueprint.moduleArtifactId}/src/main/resources/db/feature/${blueprint.featureId}/${relSql}`,
      content: sql.content,
      category: 'feature-module',
      ownership: 'generated-managed',
      language: 'sql',
      featureId: blueprint.featureId,
      description: `Feature SQL resource (${sql.sourcePath})`,
    });
  }

  return files;
}

export function emitFeatureModulePom(
  blueprint: FeatureBlueprintIR,
  options: CodegenOptions
): GeneratedFile {
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>

    <parent>
        <groupId>${options.groupId}</groupId>
        <artifactId>${options.artifactId}-parent</artifactId>
        <version>${options.projectVersion}</version>
        <relativePath>../../pom.xml</relativePath>
    </parent>

    <artifactId>${blueprint.moduleArtifactId}</artifactId>
    <name>Feature :: ${blueprint.displayName}</name>

    <dependencies>
        <dependency>
            <groupId>${options.groupId}</groupId>
            <artifactId>platform-spi</artifactId>
            <version>\${project.version}</version>
        </dependency>
        <dependency>
            <groupId>${options.groupId}</groupId>
            <artifactId>platform-core</artifactId>
            <version>\${project.version}</version>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-web</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-validation</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springdoc</groupId>
            <artifactId>springdoc-openapi-starter-webmvc-ui</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-test</artifactId>
            <scope>test</scope>
        </dependency>
        <dependency>
            <groupId>com.h2database</groupId>
            <artifactId>h2</artifactId>
            <scope>test</scope>
        </dependency>
        <dependency>
            <groupId>com.tngtech.archunit</groupId>
            <artifactId>archunit-junit5</artifactId>
            <scope>test</scope>
        </dependency>
    </dependencies>
</project>
`;

  return {
    path: `features/${blueprint.moduleArtifactId}/pom.xml`,
    content,
    category: 'feature-module',
    ownership: 'generated-managed',
    language: 'xml',
    featureId: blueprint.featureId,
    description: `Maven POM for pluggable feature module ${blueprint.moduleArtifactId}`,
  };
}

export function emitPlatformPomsAndRootBuild(
  blueprints: FeatureBlueprintIR[],
  options: CodegenOptions
): GeneratedFile[] {
  const files: GeneratedFile[] = [];

  const featureModuleLines = blueprints
    .map((b) => `        <module>features/${b.moduleArtifactId}</module>`)
    .join('\n');

  const featureDepLines = blueprints
    .map(
      (b) => `        <dependency>
            <groupId>${options.groupId}</groupId>
            <artifactId>${b.moduleArtifactId}</artifactId>
            <version>\${project.version}</version>
        </dependency>`
    )
    .join('\n');

  // 1. Root Parent pom.xml
  files.push({
    path: 'pom.xml',
    content: `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>

    <parent>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-parent</artifactId>
        <version>${options.springBootVersion}</version>
        <relativePath/>
    </parent>

    <groupId>${options.groupId}</groupId>
    <artifactId>${options.artifactId}-parent</artifactId>
    <version>${options.projectVersion}</version>
    <packaging>pom</packaging>
    <name>${options.artifactId} :: Multi-Module Pure Java Platform</name>

    <properties>
        <java.version>${options.javaVersion}</java.version>
        <maven.compiler.source>${options.javaVersion}</maven.compiler.source>
        <maven.compiler.target>${options.javaVersion}</maven.compiler.target>
        <springdoc.version>2.8.3</springdoc.version>
        <archunit.version>1.3.0</archunit.version>
    </properties>

    <modules>
        <module>platform-spi</module>
        <module>platform-core</module>
        ${FEATURE_MODULES_START}
${featureModuleLines}
        ${FEATURE_MODULES_END}
        <module>app-runtime</module>${options.includeMockServer ? '\n        <module>mock-server-app</module>' : ''}
    </modules>

    <dependencyManagement>
        <dependencies>
            <dependency>
                <groupId>org.springdoc</groupId>
                <artifactId>springdoc-openapi-starter-webmvc-ui</artifactId>
                <version>\${springdoc.version}</version>
            </dependency>
            <dependency>
                <groupId>com.tngtech.archunit</groupId>
                <artifactId>archunit-junit5</artifactId>
                <version>\${archunit.version}</version>
                <scope>test</scope>
            </dependency>
        </dependencies>
    </dependencyManagement>
</project>
`,
    category: 'root-build',
    ownership: 'merge-marker-managed',
    language: 'xml',
    description: 'Parent multi-module Maven POM with deterministic feature-module markers',
  });

  // 2. platform-spi/pom.xml
  files.push({
    path: 'platform-spi/pom.xml',
    content: `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>

    <parent>
        <groupId>${options.groupId}</groupId>
        <artifactId>${options.artifactId}-parent</artifactId>
        <version>${options.projectVersion}</version>
    </parent>

    <artifactId>platform-spi</artifactId>
    <name>Platform :: SPI Contracts</name>

    <dependencies>
        <dependency>
            <groupId>com.fasterxml.jackson.core</groupId>
            <artifactId>jackson-databind</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springframework</groupId>
            <artifactId>spring-web</artifactId>
        </dependency>
    </dependencies>
</project>
`,
    category: 'platform-spi',
    ownership: 'generated-managed',
    language: 'xml',
    description: 'Maven POM for platform-spi',
  });

  // 3. platform-core/pom.xml
  files.push({
    path: 'platform-core/pom.xml',
    content: `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>

    <parent>
        <groupId>${options.groupId}</groupId>
        <artifactId>${options.artifactId}-parent</artifactId>
        <version>${options.projectVersion}</version>
    </parent>

    <artifactId>platform-core</artifactId>
    <name>Platform :: Core Runtime</name>

    <dependencies>
        <dependency>
            <groupId>${options.groupId}</groupId>
            <artifactId>platform-spi</artifactId>
            <version>\${project.version}</version>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-web</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-data-jpa</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-validation</artifactId>
        </dependency>
        <dependency>
            <groupId>org.flywaydb</groupId>
            <artifactId>flyway-core</artifactId>
        </dependency>
    </dependencies>
</project>
`,
    category: 'platform-core',
    ownership: 'generated-managed',
    language: 'xml',
    description: 'Maven POM for platform-core',
  });

  // 4. app-runtime/pom.xml
  files.push({
    path: 'app-runtime/pom.xml',
    content: `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>

    <parent>
        <groupId>${options.groupId}</groupId>
        <artifactId>${options.artifactId}-parent</artifactId>
        <version>${options.projectVersion}</version>
    </parent>

    <artifactId>app-runtime</artifactId>
    <name>Platform :: Runtime Assembly</name>

    <dependencies>
        <dependency>
            <groupId>${options.groupId}</groupId>
            <artifactId>platform-core</artifactId>
            <version>\${project.version}</version>
        </dependency>
        ${FEATURE_DEPS_START}
${featureDepLines}
        ${FEATURE_DEPS_END}
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-actuator</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springdoc</groupId>
            <artifactId>springdoc-openapi-starter-webmvc-ui</artifactId>
        </dependency>
${dbDependencyXml(options.databaseDialect)}
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-test</artifactId>
            <scope>test</scope>
        </dependency>
    </dependencies>

    <build>
        <plugins>
            <plugin>
                <groupId>org.springframework.boot</groupId>
                <artifactId>spring-boot-maven-plugin</artifactId>
            </plugin>
        </plugins>
    </build>
</project>
`,
    category: 'app-runtime',
    ownership: 'merge-marker-managed',
    language: 'xml',
    description: 'Runtime assembly Maven POM with deterministic feature-dependency markers',
  });

  // 5. Optional mock-server-app/pom.xml
  if (options.includeMockServer) {
    files.push({
      path: 'mock-server-app/pom.xml',
      content: `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>

    <parent>
        <groupId>${options.groupId}</groupId>
        <artifactId>${options.artifactId}-parent</artifactId>
        <version>${options.projectVersion}</version>
    </parent>

    <artifactId>mock-server-app</artifactId>
    <name>Platform :: External Host Mock Server</name>

    <dependencies>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-web</artifactId>
        </dependency>
    </dependencies>

    <build>
        <plugins>
            <plugin>
                <groupId>org.springframework.boot</groupId>
                <artifactId>spring-boot-maven-plugin</artifactId>
            </plugin>
        </plugins>
    </build>
</project>
`,
      category: 'mock-server',
      ownership: 'generated-managed',
      language: 'xml',
      description: 'Maven POM for standalone SpEL Mock Server',
    });
  }

  return files;
}

export function emitDevOpsAndDocsFiles(
  blueprints: FeatureBlueprintIR[],
  options: CodegenOptions
): GeneratedFile[] {
  const files: GeneratedFile[] = [];

  if (options.includeDocker) {
    files.push(
      {
        path: 'Dockerfile',
        content: `FROM maven:3.9-eclipse-temurin-${options.javaVersion} AS builder
WORKDIR /workspace
COPY . .
RUN mvn -B -DskipTests clean package

FROM eclipse-temurin:${options.javaVersion}-jre
WORKDIR /app
COPY --from=builder /workspace/app-runtime/target/app-runtime-*.jar app.jar
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
`,
        category: 'devops',
        ownership: 'user-scaffold',
        language: 'dockerfile',
        description: 'Multi-stage Docker image build for app-runtime',
      },
      {
        path: 'docker-compose.yml',
        content: `services:
  platform-app:
    build: .
    ports:
      - "8080:8080"
    environment:
      SPRING_PROFILES_ACTIVE: local${options.includeMockServer ? `
    depends_on:
      - mock-server

  mock-server:
    image: maven:3.9-eclipse-temurin-${options.javaVersion}
    working_dir: /workspace
    volumes:
      - .:/workspace
    command: mvn -pl mock-server-app spring-boot:run
    ports:
      - "8091:8091"` : ''}
`,
        category: 'devops',
        ownership: 'user-scaffold',
        language: 'yaml',
        description: 'Docker Compose stack for local testing',
      }
    );
  }

  // Feature registration scripts (POSIX Bash + PowerShell)
  files.push(
    {
      path: 'scripts/register-feature.sh',
      content: `#!/usr/bin/env bash
set -euo pipefail

# Register a pluggable Feature module under features/feature-<id> into pom.xml and app-runtime/pom.xml
if [ "$#" -lt 1 ]; then
  echo "Usage: ./scripts/register-feature.sh <feature-module-artifact-id>"
  exit 1
fi

MODULE_ID="$1"
if [ ! -f "features/\${MODULE_ID}/pom.xml" ]; then
  echo "Error: features/\${MODULE_ID}/pom.xml not found."
  exit 1
fi

if ! grep -q "<module>features/\${MODULE_ID}</module>" pom.xml; then
  perl -0777 -i -pe "s|(<!-- @codegen:feature-modules:end -->)|        <module>features/\${MODULE_ID}</module>\\n        \\$1|" pom.xml
  echo "Registered module features/\${MODULE_ID} in pom.xml"
fi

if ! grep -q "<artifactId>\${MODULE_ID}</artifactId>" app-runtime/pom.xml; then
  DEP="        <dependency>\\n            <groupId>${options.groupId}</groupId>\\n            <artifactId>\${MODULE_ID}</artifactId>\\n            <version>\\\${project.version}</version>\\n        </dependency>\\n"
  perl -0777 -i -pe "s|(<!-- @codegen:feature-dependencies:end -->)|\${DEP}        \\$1|" app-runtime/pom.xml
  echo "Registered dependency \${MODULE_ID} in app-runtime/pom.xml"
fi

echo "Done! Run: mvn test-compile"
`,
      category: 'devops',
      ownership: 'generated-managed',
      language: 'shell',
      description: 'Shell script to register a newly dropped Feature module into the Base project',
    },
    {
      path: 'scripts/register-feature.ps1',
      content: `param(
    [Parameter(Mandatory=$true)]
    [string]$ModuleId
)

$ErrorActionPreference = "Stop"
$featurePom = Join-Path "features" (Join-Path $ModuleId "pom.xml")
if (-not (Test-Path $featurePom)) {
    Write-Error "Feature POM not found: $featurePom"
    exit 1
}

$rootPom = Get-Content "pom.xml" -Raw
if ($rootPom -notmatch "<module>features/$ModuleId</module>") {
    $rootPom = $rootPom -replace "(<!-- @codegen:feature-modules:end -->)", "        <module>features/$ModuleId</module>\`r\`n        \$1"
    Set-Content "pom.xml" $rootPom -NoNewline
    Write-Host "Registered module features/$ModuleId in pom.xml"
}

$appPom = Get-Content "app-runtime/pom.xml" -Raw
if ($appPom -notmatch "<artifactId>$ModuleId</artifactId>") {
    $dep = @"
        <dependency>
            <groupId>${options.groupId}</groupId>
            <artifactId>$ModuleId</artifactId>
            <version>\`\${project.version}</version>
        </dependency>
"@
    $appPom = $appPom -replace "(<!-- @codegen:feature-dependencies:end -->)", "$dep\`r\`n        \$1"
    Set-Content "app-runtime/pom.xml" $appPom -NoNewline
    Write-Host "Registered dependency $ModuleId in app-runtime/pom.xml"
}

Write-Host "Done! Run: mvn test-compile"
`,
      category: 'devops',
      ownership: 'generated-managed',
      language: 'shell',
      description: 'PowerShell script to register a Feature module into the Base project',
    }
  );

  // Generated README.md with architecture, quickstart, and cURL examples
  const featureRows = blueprints
    .map((b) => `| \`${b.featureId}\` | \`features/${b.moduleArtifactId}\` | \`${b.rootFlowId || b.featureId}\` | ${b.entryEndpoints.length} | ${b.scenarios.length} |`)
    .join('\n');

  const curlExamples = blueprints
    .flatMap((b) =>
      b.entryEndpoints.slice(0, 2).map((ep) => {
        const samplePath = ep.fullPath.replace(/\{[^}]+\}/g, '4111111111111111');
        return ep.method === 'GET'
          ? `curl -i "http://localhost:8080${samplePath}"`
          : `curl -i -X ${ep.method} "http://localhost:8080${samplePath}" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(b.scenarioDefaults.basePayload ?? { sequenceNumber: 'SEQ202601010001' })}'`;
      })
    )
    .join('\n\n');

  files.push({
    path: 'README.md',
    content: `# ${options.artifactId} (Pure Java Spring Boot Platform)

Generated as a **pure Java ${options.javaVersion} + Spring Boot ${options.springBootVersion}** multi-module project with **zero state-machine runtime dependencies**.

## Architecture (Platform Base + Pluggable Features)

- \`platform-spi/\`: Pure SPI contracts (\`FeatureOrchestrator\`, \`BusinessRuleValidator\`, \`CompensationScope\`, \`ExternalApiClient\`, \`EntryApiGateway\`, \`SensitiveDataMasker\`).
- \`platform-core/\`: Shared runtime engine (Entry API Gateway with Pre-Flight & Idempotency, LIFO \`DefaultCompensationScope\`, \`RetryExecutor\`, JPA audit & business locks, Four-Eyes \`AdminAuditController\`, Flyway schema).
- \`features/feature-*/\`: Self-contained pluggable Feature modules registered automatically via \`AutoConfiguration.imports\`.
- \`app-runtime/\`: Thin Spring Boot assembly app (\`PlatformApplication\`) requiring zero code edits when adding new features.${options.includeMockServer ? '\n- `mock-server-app/`: Optional standalone SpringEL External Host Mock Server (`http://localhost:8091`) with `/__mock/chaos` fault injection.' : ''}

## Included Features

| Feature ID | Maven Module | Root Orchestrator | Entry APIs | E2E Scenarios |
| --- | --- | --- | ---: | ---: |
${featureRows || '| *(Platform Base Only)* | — | — | 0 | 0 |'}

## Quick Start

\`\`\`bash
# 1. Compile and run all JUnit 5 + ArchUnit tests
mvn test

# 2. Start the application with local H2 profile
mvn -pl app-runtime spring-boot:run -Dspring-boot.run.profiles=local
\`\`\`
${options.includeMockServer ? `
### Start External Host Mock Server (separate terminal)
\`\`\`bash
mvn -pl mock-server-app spring-boot:run
\`\`\`
` : ''}
## Adding a New Feature Later

1. Export the new Feature in **Feature Module Only** mode.
2. Unzip into \`features/feature-<new-id>/\`.
3. Register it automatically:
   \`\`\`bash
   ./scripts/register-feature.sh feature-<new-id>
   \`\`\`
4. Rebuild and run: \`mvn test\`.

## API Quick Verification

- Swagger UI: \`http://localhost:8080/swagger-ui.html\`
- Admin Features: \`http://localhost:8080/api/admin/features\`
- Four-Eyes Cases: \`http://localhost:8080/api/admin/cases\`

\`\`\`bash
${curlExamples || 'curl -i http://localhost:8080/actuator/health'}
\`\`\`
`,
    category: 'docs',
    ownership: 'user-scaffold',
    language: 'markdown',
    description: 'Complete architecture, quickstart, feature registration, and API verification guide',
  });

  return files;
}
