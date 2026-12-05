import { toSafeJavaIdentifier } from '../../ir/schemaAnalyzer';
import type {
  CodegenOptions,
  CustomServiceIR,
  FeatureBlueprintIR,
  GeneratedFile,
} from '../../ir/types';
import { escapeJavaString } from './javaExprEmitter';

/**
 * Adapts existing feature `services/*.java` classes to the generated platform SPI package,
 * and emits compilable skeletons (`user-scaffold`) for `.mock.js`-only or missing custom beans.
 */
export function emitFeatureCustomServices(
  blueprint: FeatureBlueprintIR,
  options: CodegenOptions
): GeneratedFile[] {
  const bp = options.basePackage;
  const featurePkg = `${bp}.features.${blueprint.packageSegment}`;
  const javaBase = `features/${blueprint.moduleArtifactId}/src/main/java/${featurePkg.replace(/\./g, '/')}/service`;
  const files: GeneratedFile[] = [];

  for (const svc of blueprint.customServices) {
    if (svc.kind === 'java-source' && svc.sourceContent) {
      files.push(adaptExistingJavaService(svc, bp, featurePkg, javaBase, blueprint.featureId));
    } else {
      files.push(emitCustomServiceSkeleton(svc, featurePkg, javaBase, blueprint.featureId));
    }
  }

  return files;
}

function adaptExistingJavaService(
  svc: CustomServiceIR,
  bp: string,
  featurePkg: string,
  javaBase: string,
  featureId: string
): GeneratedFile {
  let code = svc.sourceContent || '';

  // 1. Rewrite package declaration to feature service package
  if (/^\s*package\s+[^;]+;/m.test(code)) {
    code = code.replace(/^\s*package\s+[^;]+;/m, `package ${featurePkg}.service;`);
  } else {
    code = `package ${featurePkg}.service;\n\n${code}`;
  }

  // 2. Rewrite legacy platform SPI imports to generated platform-spi package
  code = code
    .replace(
      /import\s+com\.example\.platform\.common\.SensitiveDataMasker\s*;/g,
      `import ${bp}.spi.SensitiveDataMasker;`
    )
    .replace(
      /import\s+com\.example\.transfer\.workflow\.BusinessRuleValidator\s*;/g,
      `import ${bp}.spi.BusinessRuleValidator;`
    )
    .replace(
      /import\s+com\.example\.transfer\.workflow\.OpenApiSchemaValidator\.ValidationError\s*;/g,
      `import ${bp}.spi.ValidationError;`
    );

  return {
    path: `${javaBase}/${svc.className}.java`,
    content: code,
    category: 'feature-module',
    ownership: 'user-scaffold',
    language: 'java',
    featureId,
    description: `Adapted feature Java service from ${svc.sourceFile}`,
  };
}

function emitCustomServiceSkeleton(
  svc: CustomServiceIR,
  featurePkg: string,
  javaBase: string,
  featureId: string
): GeneratedFile {
  const methods = svc.methods.length > 0 ? svc.methods : ['execute'];
  const methodBlocks = methods.map((m) => {
    const safeName = toSafeJavaIdentifier(m, 'execute');
    return `    /**
     * TODO: Implement production logic for ${svc.beanName}.${m}().
     */
    public Map<String, Object> ${safeName}(Object... args) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("valid", true);
        result.put("status", "SU");
        result.put("message", "Stub response from ${escapeJavaString(svc.className)}.${escapeJavaString(safeName)}");
        return result;
    }`;
  });

  const originNote =
    svc.kind === 'mock-js-only'
      ? `Originally backed by simulator plugin ${svc.sourceFile}; implement production Java logic here.`
      : `Referenced by orchestration flow without a Java implementation; replace this stub with production logic.`;

  const content = `package ${featurePkg}.service;

import org.springframework.stereotype.Component;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Generated service skeleton for bean "${escapeJavaString(svc.beanName)}".
 * ${originNote}
 */
@Component("${escapeJavaString(svc.beanName)}")
public class ${svc.className} {

${methodBlocks.join('\n\n')}
}
`;

  return {
    path: `${javaBase}/${svc.className}.java`,
    content,
    category: 'feature-module',
    ownership: 'user-scaffold',
    language: 'java',
    featureId,
    description: `Compilable Java service skeleton for ${svc.beanName}`,
  };
}
