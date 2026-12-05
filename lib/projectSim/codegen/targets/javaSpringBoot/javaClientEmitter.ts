import { toCamelCase, toSafeJavaIdentifier } from '../../ir/schemaAnalyzer';
import type {
  CodegenOptions,
  ExternalHostGroupIR,
  FeatureBlueprintIR,
  GeneratedFile,
} from '../../ir/types';
import { escapeJavaString } from './javaExprEmitter';

export function emitFeatureExternalClients(
  blueprint: FeatureBlueprintIR,
  options: CodegenOptions
): GeneratedFile[] {
  const bp = options.basePackage;
  const featurePkg = `${bp}.features.${blueprint.packageSegment}`;
  const javaBase = `features/${blueprint.moduleArtifactId}/src/main/java/${featurePkg.replace(/\./g, '/')}/client`;
  const files: GeneratedFile[] = [];

  for (const group of blueprint.externalHostGroups) {
    files.push(emitHostClient(group, bp, featurePkg, javaBase, blueprint.featureId));
  }

  return files;
}

function emitHostClient(
  group: ExternalHostGroupIR,
  bp: string,
  featurePkg: string,
  javaBase: string,
  featureId: string
): GeneratedFile {
  const methods: string[] = [];

  for (const op of group.operations) {
    const methodName = toSafeJavaIdentifier(toCamelCase(op.opId), 'callOperation');
    const pathParamLines = op.pathParams.map(
      (p) =>
        `        if (payload != null && payload.get("${escapeJavaString(p.name)}") != null) {\n` +
        `            pathParams.put("${escapeJavaString(p.name)}", String.valueOf(payload.get("${escapeJavaString(p.name)}")));\n` +
        `        }`
    );

    methods.push(`    /**
     * ${op.method} ${op.fullPath} (opId: ${op.opId})
     */
    public NormalizedHostResponse ${methodName}(Map<String, Object> payload) {
        Map<String, String> pathParams = new LinkedHashMap<>();
${pathParamLines.length > 0 ? pathParamLines.join('\n') : '        // No path parameters'}
        return externalApiClient.invokeHttp(
                "${escapeJavaString(op.method)}",
                baseUrl,
                "${escapeJavaString(op.fullPath)}",
                pathParams,
                Map.of(),
                Map.of(),
                payload
        );
    }`);
  }

  const content = `package ${featurePkg}.client;

import ${bp}.spi.ExternalApiClient;
import ${bp}.spi.NormalizedHostResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Typed external host HTTP client generated from ${group.specFile}.
 */
@Component
public class ${group.clientClassName} {

    private final ExternalApiClient externalApiClient;
    private final String baseUrl;

    public ${group.clientClassName}(
            ExternalApiClient externalApiClient,
            @Value("\${${group.baseUrlProperty}:${group.defaultBaseUrl}}") String baseUrl
    ) {
        this.externalApiClient = externalApiClient;
        this.baseUrl = baseUrl;
    }

${methods.join('\n\n')}
}
`;

  return {
    path: `${javaBase}/${group.clientClassName}.java`,
    content,
    category: 'feature-module',
    ownership: 'generated-managed',
    language: 'java',
    featureId,
    description: `Typed external host client for ${group.specTitle}`,
  };
}
