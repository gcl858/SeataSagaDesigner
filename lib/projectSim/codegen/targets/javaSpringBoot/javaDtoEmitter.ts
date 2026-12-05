import type {
  CodegenOptions,
  DataFieldIR,
  DataModelIR,
  FeatureBlueprintIR,
  GeneratedFile,
} from '../../ir/types';
import { escapeJavaString } from './javaExprEmitter';

function mapJavaFieldType(field: DataFieldIR): string {
  switch (field.kind) {
    case 'string':
      return 'String';
    case 'integer':
      return 'Integer';
    case 'long':
      return 'Long';
    case 'decimal':
      return 'BigDecimal';
    case 'boolean':
      return 'Boolean';
    case 'object':
      return field.refModelName ? field.refModelName : 'Map<String, Object>';
    case 'array': {
      if (field.refModelName) return `List<${field.refModelName}>`;
      if (field.itemKind === 'string') return 'List<String>';
      if (field.itemKind === 'integer') return 'List<Integer>';
      if (field.itemKind === 'boolean') return 'List<Boolean>';
      return 'List<Object>';
    }
    default:
      return 'Object';
  }
}

export function emitFeatureDtoFiles(
  blueprint: FeatureBlueprintIR,
  options: CodegenOptions
): GeneratedFile[] {
  const bp = options.basePackage;
  const featurePkg = `${bp}.features.${blueprint.packageSegment}`;
  const javaBase = `features/${blueprint.moduleArtifactId}/src/main/java/${featurePkg.replace(/\./g, '/')}/dto`;
  const files: GeneratedFile[] = [];

  for (const model of blueprint.models) {
    files.push(emitSingleDtoRecord(model, featurePkg, javaBase, blueprint.featureId));
  }
  return files;
}

function emitSingleDtoRecord(
  model: DataModelIR,
  featurePkg: string,
  javaBase: string,
  featureId: string
): GeneratedFile {
  const imports = new Set<string>([
    'com.fasterxml.jackson.annotation.JsonIgnoreProperties',
    'com.fasterxml.jackson.annotation.JsonInclude',
    'com.fasterxml.jackson.annotation.JsonProperty',
  ]);

  const fieldBlocks: string[] = [];

  for (const f of model.fields) {
    const javaType = mapJavaFieldType(f);
    if (javaType === 'BigDecimal') imports.add('java.math.BigDecimal');
    if (javaType.startsWith('List<')) imports.add('java.util.List');
    if (javaType.startsWith('Map<')) imports.add('java.util.Map');

    const annotations: string[] = [];
    if (f.jsonName !== f.name) {
      annotations.push(`@JsonProperty("${escapeJavaString(f.jsonName)}")`);
    }
    if (f.constraints.required && !f.constraints.nullable) {
      if (f.kind === 'string') {
        imports.add('jakarta.validation.constraints.NotBlank');
        annotations.push('@NotBlank');
      } else {
        imports.add('jakarta.validation.constraints.NotNull');
        annotations.push('@NotNull');
      }
    }
    if (f.kind === 'string' && f.constraints.pattern) {
      imports.add('jakarta.validation.constraints.Pattern');
      annotations.push(`@Pattern(regexp = "${escapeJavaString(f.constraints.pattern)}")`);
    }
    if (
      f.kind === 'string' &&
      (f.constraints.minLength !== undefined || f.constraints.maxLength !== undefined)
    ) {
      imports.add('jakarta.validation.constraints.Size');
      const parts: string[] = [];
      if (f.constraints.minLength !== undefined) parts.push(`min = ${f.constraints.minLength}`);
      if (f.constraints.maxLength !== undefined) parts.push(`max = ${f.constraints.maxLength}`);
      annotations.push(`@Size(${parts.join(', ')})`);
    }

    const annPrefix = annotations.length > 0 ? annotations.map((a) => `        ${a}`).join('\n') + '\n' : '';
    fieldBlocks.push(`${annPrefix}        ${javaType} ${f.name}`);
  }

  const sortedImports = Array.from(imports).sort().map((i) => `import ${i};`).join('\n');
  const javadoc = model.description
    ? `/**\n * ${model.description.replace(/\*\//g, '* /')}\n * Source: ${model.sourceSpecFile}\n */`
    : `/**\n * Generated DTO record from ${model.sourceSpecFile}.\n */`;

  const content = `package ${featurePkg}.dto;

${sortedImports}

${javadoc}
@JsonIgnoreProperties(ignoreUnknown = true)
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ${model.name}(
${fieldBlocks.join(',\n')}
) {}
`;

  return {
    path: `${javaBase}/${model.name}.java`,
    content,
    category: 'feature-module',
    ownership: 'generated-managed',
    language: 'java',
    featureId,
    description: `Typed Java record DTO for ${model.schemaName}`,
  };
}
