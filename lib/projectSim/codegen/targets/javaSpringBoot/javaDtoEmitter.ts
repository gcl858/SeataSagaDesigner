import type {
  CodegenOptions,
  DataFieldIR,
  DataModelIR,
  DtoStyle,
  FeatureBlueprintIR,
  GeneratedFile,
} from '../../ir/types';
import { toPascalCase } from '../../ir/schemaAnalyzer';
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
  const dtoStyle: DtoStyle = options.dtoStyle ?? 'record';

  for (const model of blueprint.models) {
    files.push(
      dtoStyle === 'pojo-builder'
        ? emitSingleDtoPojoBuilder(model, featurePkg, javaBase, blueprint.featureId)
        : emitSingleDtoRecord(model, featurePkg, javaBase, blueprint.featureId)
    );
  }
  return files;
}

function collectFieldAnnotationsAndImports(
  f: DataFieldIR,
  javaType: string,
  imports: Set<string>
): string[] {
  if (javaType === 'BigDecimal') imports.add('java.math.BigDecimal');
  if (javaType.startsWith('List<')) imports.add('java.util.List');
  if (javaType.startsWith('Map<')) imports.add('java.util.Map');

  const annotations: string[] = [];

  if (f.jsonName !== f.name) {
    imports.add('com.fasterxml.jackson.annotation.JsonProperty');
    annotations.push(`@JsonProperty("${escapeJavaString(f.jsonName)}")`);
  }

  // OpenAPI @Schema metadata
  const schemaAttrs: string[] = [];
  if (f.description) {
    schemaAttrs.push(`description = "${escapeJavaString(f.description)}"`);
  }
  if (f.example !== undefined && f.example !== null && typeof f.example !== 'object') {
    schemaAttrs.push(`example = "${escapeJavaString(String(f.example))}"`);
  }
  if (f.constraints.required && !f.constraints.nullable) {
    schemaAttrs.push('requiredMode = Schema.RequiredMode.REQUIRED');
  }
  if (f.constraints.enumValues && f.constraints.enumValues.length > 0) {
    const allowed = f.constraints.enumValues
      .map((v) => `"${escapeJavaString(v)}"`)
      .join(', ');
    schemaAttrs.push(`allowableValues = {${allowed}}`);
  }
  if (schemaAttrs.length > 0) {
    imports.add('io.swagger.v3.oas.annotations.media.Schema');
    annotations.push(`@Schema(${schemaAttrs.join(', ')})`);
  }

  // Cascading @Valid for nested DTO objects or Lists of DTOs
  if (f.refModelName) {
    imports.add('jakarta.validation.Valid');
    annotations.push('@Valid');
  }

  // Required constraints
  if (f.constraints.required && !f.constraints.nullable) {
    if (f.kind === 'string') {
      imports.add('jakarta.validation.constraints.NotBlank');
      annotations.push('@NotBlank');
    } else {
      imports.add('jakarta.validation.constraints.NotNull');
      annotations.push('@NotNull');
    }
  }

  // String pattern & length constraints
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

  // Numeric bounds (@Min/@Max for integer/long, @DecimalMin/@DecimalMax for BigDecimal)
  if (f.kind === 'integer' || f.kind === 'long') {
    if (f.constraints.minimum !== undefined && Number.isFinite(f.constraints.minimum)) {
      imports.add('jakarta.validation.constraints.Min');
      annotations.push(`@Min(${Math.trunc(f.constraints.minimum)}L)`);
    }
    if (f.constraints.maximum !== undefined && Number.isFinite(f.constraints.maximum)) {
      imports.add('jakarta.validation.constraints.Max');
      annotations.push(`@Max(${Math.trunc(f.constraints.maximum)}L)`);
    }
  } else if (f.kind === 'decimal') {
    if (f.constraints.minimum !== undefined && Number.isFinite(f.constraints.minimum)) {
      imports.add('jakarta.validation.constraints.DecimalMin');
      annotations.push(`@DecimalMin("${f.constraints.minimum}")`);
    }
    if (f.constraints.maximum !== undefined && Number.isFinite(f.constraints.maximum)) {
      imports.add('jakarta.validation.constraints.DecimalMax');
      annotations.push(`@DecimalMax("${f.constraints.maximum}")`);
    }
  }

  return annotations;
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
    'io.swagger.v3.oas.annotations.media.Schema',
  ]);

  const fieldBlocks: string[] = [];

  for (const f of model.fields) {
    const javaType = mapJavaFieldType(f);
    const annotations = collectFieldAnnotationsAndImports(f, javaType, imports);
    const annPrefix =
      annotations.length > 0 ? annotations.map((a) => `        ${a}`).join('\n') + '\n' : '';
    fieldBlocks.push(`${annPrefix}        ${javaType} ${f.name}`);
  }

  const sortedImports = Array.from(imports).sort().map((i) => `import ${i};`).join('\n');
  const javadoc = model.description
    ? `/**\n * ${model.description.replace(/\*\//g, '* /')}\n * Source: ${model.sourceSpecFile}\n */`
    : `/**\n * Generated immutable Java record DTO from ${model.sourceSpecFile}.\n */`;

  const schemaDesc = model.description
    ? `description = "${escapeJavaString(model.description)}"`
    : `description = "DTO model ${escapeJavaString(model.schemaName)}"`;

  const content = `package ${featurePkg}.dto;

${sortedImports}

${javadoc}
@Schema(name = "${escapeJavaString(model.name)}", ${schemaDesc})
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
    description: `Immutable Java record DTO for ${model.schemaName}`,
  };
}

function emitSingleDtoPojoBuilder(
  model: DataModelIR,
  featurePkg: string,
  javaBase: string,
  featureId: string
): GeneratedFile {
  const imports = new Set<string>([
    'com.fasterxml.jackson.annotation.JsonIgnoreProperties',
    'com.fasterxml.jackson.annotation.JsonInclude',
    'io.swagger.v3.oas.annotations.media.Schema',
    'java.util.Objects',
  ]);

  const fieldDecls: string[] = [];
  const accessors: string[] = [];
  const builderFields: string[] = [];
  const builderMethods: string[] = [];
  const builderAssigns: string[] = [];
  const equalsChecks: string[] = [];
  const hashFields: string[] = [];

  for (const f of model.fields) {
    const javaType = mapJavaFieldType(f);
    const annotations = collectFieldAnnotationsAndImports(f, javaType, imports);
    const annPrefix =
      annotations.length > 0 ? annotations.map((a) => `    ${a}`).join('\n') + '\n' : '';
    fieldDecls.push(`${annPrefix}    private ${javaType} ${f.name};`);

    const cap = toPascalCase(f.name);
    const getterPrefix = javaType === 'Boolean' ? 'get' : 'get';
    accessors.push(
      `    public ${javaType} ${getterPrefix}${cap}() {\n        return this.${f.name};\n    }\n\n` +
        `    public void set${cap}(${javaType} ${f.name}) {\n        this.${f.name} = ${f.name};\n    }`
    );

    builderFields.push(`        private ${javaType} ${f.name};`);
    builderMethods.push(
      `        public Builder ${f.name}(${javaType} ${f.name}) {\n            this.${f.name} = ${f.name};\n            return this;\n        }`
    );
    builderAssigns.push(`        dto.${f.name} = this.${f.name};`);
    equalsChecks.push(`Objects.equals(${f.name}, other.${f.name})`);
    hashFields.push(f.name);
  }

  const sortedImports = Array.from(imports).sort().map((i) => `import ${i};`).join('\n');
  const javadoc = model.description
    ? `/**\n * ${model.description.replace(/\*\//g, '* /')}\n * Source: ${model.sourceSpecFile}\n */`
    : `/**\n * Generated POJO + Builder DTO from ${model.sourceSpecFile}.\n */`;

  const schemaDesc = model.description
    ? `description = "${escapeJavaString(model.description)}"`
    : `description = "DTO model ${escapeJavaString(model.schemaName)}"`;

  const equalsExpr = equalsChecks.length > 0 ? equalsChecks.join('\n                && ') : 'true';
  const hashExpr = hashFields.length > 0 ? `Objects.hash(${hashFields.join(', ')})` : '0';

  const content = `package ${featurePkg}.dto;

${sortedImports}

${javadoc}
@Schema(name = "${escapeJavaString(model.name)}", ${schemaDesc})
@JsonIgnoreProperties(ignoreUnknown = true)
@JsonInclude(JsonInclude.Include.NON_NULL)
public class ${model.name} {

${fieldDecls.join('\n\n')}

    public ${model.name}() {
    }

${accessors.join('\n\n')}

    public static Builder builder() {
        return new Builder();
    }

    public static final class Builder {
${builderFields.join('\n')}

${builderMethods.join('\n\n')}

        public ${model.name} build() {
            ${model.name} dto = new ${model.name}();
${builderAssigns.join('\n')}
            return dto;
        }
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof ${model.name} other)) return false;
        return ${equalsExpr};
    }

    @Override
    public int hashCode() {
        return ${hashExpr};
    }
}
`;

  return {
    path: `${javaBase}/${model.name}.java`,
    content,
    category: 'feature-module',
    ownership: 'generated-managed',
    language: 'java',
    featureId,
    description: `Mutable POJO + Builder DTO for ${model.schemaName}`,
  };
}
