import { toCamelCase, toSafeJavaIdentifier } from '../../ir/schemaAnalyzer';
import type {
  CodegenOptions,
  EntryEndpointIR,
  FeatureBlueprintIR,
  GeneratedFile,
} from '../../ir/types';
import { escapeJavaString } from './javaExprEmitter';

function springMappingAnnotation(method: string, path: string): string {
  const escaped = escapeJavaString(path);
  switch (method.toUpperCase()) {
    case 'GET':
      return `@GetMapping("${escaped}")`;
    case 'POST':
      return `@PostMapping("${escaped}")`;
    case 'PUT':
      return `@PutMapping("${escaped}")`;
    case 'PATCH':
      return `@PatchMapping("${escaped}")`;
    case 'DELETE':
      return `@DeleteMapping("${escaped}")`;
    default:
      return `@RequestMapping(value = "${escaped}", method = RequestMethod.POST)`;
  }
}

export function emitFeatureControllerFile(
  blueprint: FeatureBlueprintIR,
  options: CodegenOptions
): GeneratedFile {
  const bp = options.basePackage;
  const featurePkg = `${bp}.features.${blueprint.packageSegment}`;
  const className = `${blueprint.pascalName}Controller`;
  const javaPath = `features/${blueprint.moduleArtifactId}/src/main/java/${featurePkg.replace(/\./g, '/')}/web/${className}.java`;

  const methodBlocks: string[] = [];

  for (const ep of blueprint.entryEndpoints) {
    methodBlocks.push(emitEndpointMethod(ep, blueprint));
  }

  const content = `package ${featurePkg}.web;

import ${bp}.spi.EntryApiGateway;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * REST entry controller for feature "${blueprint.featureId}".
 * Delegates correlation, pre-flight business rules, idempotency, and orchestrator execution
 * to the shared platform EntryApiGateway.
 */
@RestController
@Tag(name = "${escapeJavaString(blueprint.displayName)}", description = "Feature ${escapeJavaString(blueprint.featureId)} entry APIs")
public class ${className} {

    private final EntryApiGateway entryApiGateway;

    public ${className}(EntryApiGateway entryApiGateway) {
        this.entryApiGateway = entryApiGateway;
    }

${methodBlocks.join('\n\n')}
}
`;

  return {
    path: javaPath,
    content,
    category: 'feature-module',
    ownership: 'generated-managed',
    language: 'java',
    featureId: blueprint.featureId,
    description: `REST entry controller for ${blueprint.featureId}`,
  };
}

function emitEndpointMethod(ep: EntryEndpointIR, blueprint: FeatureBlueprintIR): string {
  const methodName = toSafeJavaIdentifier(toCamelCase(ep.opId), 'handleRequest');
  const workflowId = ep.workflowId || blueprint.rootFlowId || blueprint.featureId;
  const bkField = ep.businessKeyField || blueprint.businessKeyField || 'sequenceNumber';
  const bkMode = ep.businessKeyMode || blueprint.businessKeyMode || 'unique';

  const params: string[] = [];
  for (const p of ep.pathParams) {
    const varName = toSafeJavaIdentifier(p.name, 'pathParam');
    params.push(`@PathVariable("${escapeJavaString(p.name)}") String ${varName}`);
  }
  for (const q of ep.queryParams) {
    const varName = toSafeJavaIdentifier(q.name, 'queryParam');
    params.push(
      `@RequestParam(value = "${escapeJavaString(q.name)}", required = ${q.required ? 'true' : 'false'}) String ${varName}`
    );
  }
  if (!ep.isQueryEndpoint && ep.method !== 'GET' && ep.method !== 'DELETE') {
    params.push(`@RequestBody(required = false) Map<String, Object> body`);
  }
  params.push(`@RequestHeader Map<String, String> headers`);

  const summary = ep.summary || `${ep.method} ${ep.fullPath}`;

  if (ep.isQueryEndpoint) {
    const bkParamName =
      ep.businessKeyParam ||
      ep.pathParams[ep.pathParams.length - 1]?.name ||
      ep.queryParams[0]?.name ||
      bkField;
    const bkVar = toSafeJavaIdentifier(bkParamName, 'businessKey');
    const bkExpr =
      ep.pathParams.some((p) => p.name === bkParamName) || ep.queryParams.some((q) => q.name === bkParamName)
        ? bkVar
        : `""`;

    return `    @Operation(summary = "${escapeJavaString(summary)}")
    ${springMappingAnnotation(ep.method, ep.fullPath)}
    public ResponseEntity<Map<String, Object>> ${methodName}(
            ${params.join(',\n            ')}
    ) {
        return entryApiGateway.queryByBusinessKey(
                "${escapeJavaString(workflowId)}",
                ${bkExpr},
                headers
        );
    }`;
  }

  const mergeLines: string[] = [
    '        Map<String, Object> payload = new LinkedHashMap<>();',
  ];
  if (ep.method !== 'GET' && ep.method !== 'DELETE') {
    mergeLines.push('        if (body != null) {', '            payload.putAll(body);', '        }');
  }
  for (const p of ep.pathParams) {
    const varName = toSafeJavaIdentifier(p.name, 'pathParam');
    mergeLines.push(`        payload.put("${escapeJavaString(p.name)}", ${varName});`);
  }
  for (const q of ep.queryParams) {
    const varName = toSafeJavaIdentifier(q.name, 'queryParam');
    mergeLines.push(`        if (${varName} != null) payload.put("${escapeJavaString(q.name)}", ${varName});`);
  }

  return `    @Operation(summary = "${escapeJavaString(summary)}")
    ${springMappingAnnotation(ep.method, ep.fullPath)}
    public ResponseEntity<Map<String, Object>> ${methodName}(
            ${params.join(',\n            ')}
    ) {
${mergeLines.join('\n')}
        return entryApiGateway.executeWorkflow(
                "${escapeJavaString(workflowId)}",
                "${escapeJavaString(bkField)}",
                "${escapeJavaString(bkMode)}",
                payload,
                headers
        );
    }`;
}
