import type { LoadedOpenApiOperation } from '../../types';
import type { DataFieldIR, DataModelIR, EndpointParamIR, FieldConstraintIR } from './types';

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function toPascalCase(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim();
  if (!cleaned) return 'GeneratedModel';
  return cleaned
    .split(/\s+/)
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
    .join('');
}

export function toCamelCase(raw: string): string {
  const pascal = toPascalCase(raw);
  if (!pascal) return 'value';
  return pascal[0].toLowerCase() + pascal.slice(1);
}

export function toSafeJavaIdentifier(raw: string, fallback = 'field'): string {
  const JAVA_KEYWORDS = new Set([
    'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class',
    'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final',
    'finally', 'float', 'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int',
    'interface', 'long', 'native', 'new', 'package', 'private', 'protected', 'public',
    'return', 'short', 'static', 'strictfp', 'super', 'switch', 'synchronized', 'this',
    'throw', 'throws', 'transient', 'try', 'void', 'volatile', 'while', 'record', 'var',
  ]);
  let id = String(raw || '').replace(/[^A-Za-z0-9_$]/g, '_');
  if (!id) id = fallback;
  if (/^[0-9]/.test(id)) id = `_${id}`;
  if (JAVA_KEYWORDS.has(id)) id = `${id}Value`;
  return id;
}

export function resolveOpenApiRef(
  spec: Record<string, unknown>,
  node: unknown,
  depth = 0
): Record<string, unknown> | null {
  if (!isRecord(node) || depth > 12) return null;
  if (typeof node.$ref === 'string' && node.$ref.startsWith('#/')) {
    const parts = node.$ref.slice(2).split('/');
    let cur: unknown = spec;
    for (const seg of parts) {
      if (!isRecord(cur)) return null;
      cur = cur[seg.replace(/~1/g, '/').replace(/~0/g, '~')];
    }
    if (isRecord(cur)) {
      return resolveOpenApiRef(spec, cur, depth + 1);
    }
    return null;
  }
  return node;
}

export function extractRefName(node: unknown): string | undefined {
  if (!isRecord(node) || typeof node.$ref !== 'string') return undefined;
  const parts = node.$ref.split('/');
  return parts[parts.length - 1];
}

function mapSchemaTypeToKind(schema: Record<string, unknown>): DataFieldIR['kind'] {
  const t = typeof schema.type === 'string' ? schema.type : undefined;
  const format = typeof schema.format === 'string' ? schema.format : undefined;
  if (t === 'string') return 'string';
  if (t === 'boolean') return 'boolean';
  if (t === 'integer') return format === 'int64' ? 'long' : 'integer';
  if (t === 'number') return 'decimal';
  if (t === 'array') return 'array';
  if (t === 'object' || isRecord(schema.properties)) return 'object';
  return 'any';
}

function mergeAllOfSchema(
  spec: Record<string, unknown>,
  rawSchema: Record<string, unknown>,
  depth = 0
): {
  merged: Record<string, unknown>;
  extendsModel?: string;
} {
  if (depth > 8) return { merged: rawSchema };
  const resolved = resolveOpenApiRef(spec, rawSchema, depth) ?? rawSchema;
  if (!Array.isArray(resolved.allOf)) {
    return { merged: resolved };
  }
  const properties: Record<string, unknown> = {};
  const requiredSet = new Set<string>();
  let extendsModel: string | undefined;
  let description = typeof resolved.description === 'string' ? resolved.description : undefined;

  for (const branch of resolved.allOf) {
    if (!extendsModel) {
      const refName = extractRefName(branch);
      if (refName) extendsModel = toPascalCase(refName);
    }
    const sub = mergeAllOfSchema(spec, isRecord(branch) ? branch : {}, depth + 1);
    if (isRecord(sub.merged.properties)) {
      Object.assign(properties, sub.merged.properties);
    }
    if (Array.isArray(sub.merged.required)) {
      for (const r of sub.merged.required) requiredSet.add(String(r));
    }
    if (!description && typeof sub.merged.description === 'string') {
      description = sub.merged.description;
    }
  }
  if (isRecord(resolved.properties)) {
    Object.assign(properties, resolved.properties);
  }
  if (Array.isArray(resolved.required)) {
    for (const r of resolved.required) requiredSet.add(String(r));
  }

  return {
    merged: {
      ...resolved,
      type: 'object',
      description,
      properties,
      required: Array.from(requiredSet),
    },
    extendsModel,
  };
}

export function extractOperationParams(op: LoadedOpenApiOperation): {
  pathParams: EndpointParamIR[];
  queryParams: EndpointParamIR[];
  headerParams: EndpointParamIR[];
} {
  const pathParams: EndpointParamIR[] = [];
  const queryParams: EndpointParamIR[] = [];
  const headerParams: EndpointParamIR[] = [];
  const seen = new Set<string>();

  const pathLevelParams = Array.isArray(op.parameters) ? op.parameters : [];
  const opLevelParams = Array.isArray(op.operation?.parameters)
    ? (op.operation.parameters as Record<string, unknown>[])
    : [];

  for (const rawParam of [...pathLevelParams, ...opLevelParams]) {
    const param = resolveOpenApiRef(op.spec, rawParam);
    if (!param || typeof param.name !== 'string') continue;
    const loc = param.in;
    if (loc !== 'path' && loc !== 'query' && loc !== 'header') continue;
    const dedupeKey = `${loc}:${param.name}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const schema = resolveOpenApiRef(op.spec, param.schema) ?? {};
    const item: EndpointParamIR = {
      name: param.name,
      in: loc,
      required: loc === 'path' ? true : Boolean(param.required),
      kind: mapSchemaTypeToKind(schema),
      description: typeof param.description === 'string' ? param.description : undefined,
      example:
        param.example !== undefined
          ? String(param.example)
          : schema.example !== undefined
            ? String(schema.example)
            : undefined,
      pattern: typeof schema.pattern === 'string' ? schema.pattern : undefined,
      minLength: typeof schema.minLength === 'number' ? schema.minLength : undefined,
      maxLength: typeof schema.maxLength === 'number' ? schema.maxLength : undefined,
    };

    if (loc === 'path') pathParams.push(item);
    else if (loc === 'query') queryParams.push(item);
    else headerParams.push(item);
  }

  // Ensure any `{param}` placeholder in op.basePath / op.path is represented
  const placeholderMatches = `${op.basePath || ''}${op.path || ''}`.matchAll(/\{([^}]+)\}/g);
  for (const m of placeholderMatches) {
    const pName = m[1].trim();
    if (!pName || seen.has(`path:${pName}`)) continue;
    seen.add(`path:${pName}`);
    pathParams.push({
      name: pName,
      in: 'path',
      required: true,
      kind: 'string',
    });
  }

  return { pathParams, queryParams, headerParams };
}

export function extractModelsFromSpecs(
  ops: LoadedOpenApiOperation[]
): {
  models: DataModelIR[];
  opRequestModels: Map<string, string>;
  opResponseModels: Map<string, string>;
} {
  const modelsByName = new Map<string, DataModelIR>();
  const opRequestModels = new Map<string, string>();
  const opResponseModels = new Map<string, string>();

  const registerModel = (
    nameHint: string,
    spec: Record<string, unknown>,
    rawSchema: Record<string, unknown>,
    sourceSpecFile: string,
    schemaName: string
  ): string | undefined => {
    const { merged, extendsModel } = mergeAllOfSchema(spec, rawSchema);
    const props = isRecord(merged.properties) ? merged.properties : null;
    if (!props || Object.keys(props).length === 0) return undefined;

    const modelName = toPascalCase(nameHint);
    if (modelsByName.has(modelName)) return modelName;

    const requiredSet = new Set<string>(
      Array.isArray(merged.required) ? merged.required.map(String) : []
    );

    const fields: DataFieldIR[] = [];
    for (const [jsonName, propRaw] of Object.entries(props)) {
      const propResolved = resolveOpenApiRef(spec, propRaw) ?? (isRecord(propRaw) ? propRaw : {});
      const { merged: propMerged } = mergeAllOfSchema(spec, propResolved);
      const kind = mapSchemaTypeToKind(propMerged);
      let itemKind: DataFieldIR['kind'] | undefined;
      let refModelName: string | undefined;

      if (kind === 'object' && isRecord(propMerged.properties)) {
        const nestedName = extractRefName(propRaw) ?? `${modelName}${toPascalCase(jsonName)}`;
        refModelName = registerModel(nestedName, spec, propMerged, sourceSpecFile, nestedName);
      } else if (kind === 'array' && isRecord(propMerged.items)) {
        const itemsResolved = resolveOpenApiRef(spec, propMerged.items) ?? propMerged.items;
        itemKind = mapSchemaTypeToKind(itemsResolved);
        if (itemKind === 'object' && isRecord(itemsResolved.properties)) {
          const itemName = extractRefName(propMerged.items) ?? `${modelName}${toPascalCase(jsonName)}Item`;
          refModelName = registerModel(itemName, spec, itemsResolved, sourceSpecFile, itemName);
        }
      }

      const constraints: FieldConstraintIR = {
        required: requiredSet.has(jsonName),
        nullable: Boolean(propMerged.nullable),
        pattern: typeof propMerged.pattern === 'string' ? propMerged.pattern : undefined,
        minLength: typeof propMerged.minLength === 'number' ? propMerged.minLength : undefined,
        maxLength: typeof propMerged.maxLength === 'number' ? propMerged.maxLength : undefined,
        minimum: typeof propMerged.minimum === 'number' ? propMerged.minimum : undefined,
        maximum: typeof propMerged.maximum === 'number' ? propMerged.maximum : undefined,
        enumValues: Array.isArray(propMerged.enum) ? propMerged.enum.map(String) : undefined,
      };

      fields.push({
        name: toSafeJavaIdentifier(jsonName),
        jsonName,
        kind,
        itemKind,
        refModelName,
        description: typeof propMerged.description === 'string' ? propMerged.description : undefined,
        example: propMerged.example,
        constraints,
      });
    }

    modelsByName.set(modelName, {
      name: modelName,
      sourceSpecFile,
      schemaName,
      description: typeof merged.description === 'string' ? merged.description : undefined,
      fields,
      extendsModel,
    });
    return modelName;
  };

  // 1. Register named schemas from components.schemas in each distinct spec
  const processedSpecs = new Set<string>();
  for (const op of ops) {
    if (!op.spec || processedSpecs.has(op.specFile)) continue;
    processedSpecs.add(op.specFile);
    const components = isRecord(op.spec.components) ? op.spec.components : null;
    const schemas = components && isRecord(components.schemas) ? components.schemas : null;
    if (!schemas) continue;
    for (const [schemaName, rawSchema] of Object.entries(schemas)) {
      if (!isRecord(rawSchema)) continue;
      registerModel(schemaName, op.spec, rawSchema, op.specFile, schemaName);
    }
  }

  // 2. Link each operation's requestBody and 200/201/202 response schema
  for (const op of ops) {
    const opKey = `${op.specFile}#${op.opId}`;
    const reqBody = resolveOpenApiRef(op.spec, op.operation?.requestBody);
    const reqContent = reqBody && isRecord(reqBody.content) ? reqBody.content : null;
    const reqJson = reqContent && isRecord(reqContent['application/json'])
      ? (reqContent['application/json'] as Record<string, unknown>)
      : null;
    if (reqJson && isRecord(reqJson.schema)) {
      const refName = extractRefName(reqJson.schema);
      const modelName = registerModel(
        refName ?? `${toPascalCase(op.opId)}Request`,
        op.spec,
        reqJson.schema,
        op.specFile,
        refName ?? `${op.opId}Request`
      );
      if (modelName) opRequestModels.set(opKey, modelName);
    }

    const responses = isRecord(op.operation?.responses) ? op.operation.responses : null;
    if (responses) {
      const okResp =
        resolveOpenApiRef(op.spec, responses['200']) ??
        resolveOpenApiRef(op.spec, responses['201']) ??
        resolveOpenApiRef(op.spec, responses['202']);
      const respContent = okResp && isRecord(okResp.content) ? okResp.content : null;
      const respJson = respContent && isRecord(respContent['application/json'])
        ? (respContent['application/json'] as Record<string, unknown>)
        : null;
      if (respJson && isRecord(respJson.schema)) {
        const refName = extractRefName(respJson.schema);
        const modelName = registerModel(
          refName ?? `${toPascalCase(op.opId)}Response`,
          op.spec,
          respJson.schema,
          op.specFile,
          refName ?? `${op.opId}Response`
        );
        if (modelName) opResponseModels.set(opKey, modelName);
      }
    }
  }

  return {
    models: Array.from(modelsByName.values()),
    opRequestModels,
    opResponseModels,
  };
}
