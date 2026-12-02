import type {
  LoadedOpenApiOperation,
  OpenApiFieldDescriptor,
  OpenApiValidationResult,
  ValidationErrorItem,
} from './types';

export function resolveRef(spec: unknown, schema: unknown, depth = 0): any {
  if (!schema || typeof schema !== 'object' || depth > 12) return schema;
  const rec = schema as Record<string, unknown>;
  if (typeof rec.$ref === 'string' && rec.$ref.startsWith('#/')) {
    const parts = rec.$ref.slice(2).split('/');
    let cur: any = spec;
    for (const part of parts) {
      const decoded = part.replace(/~1/g, '/').replace(/~0/g, '~');
      if (cur && typeof cur === 'object' && decoded in cur) {
        cur = cur[decoded];
      } else {
        return schema;
      }
    }
    return resolveRef(spec, cur, depth + 1);
  }
  return schema;
}

/**
 * Resolve `$ref` and recursively flatten `allOf` composed schemas into a single merged schema.
 */
export function flattenSchema(spec: unknown, rawSchema: unknown, depth = 0): any {
  if (!rawSchema || typeof rawSchema !== 'object' || depth > 12) return rawSchema;
  const resolved = resolveRef(spec, rawSchema, depth);
  if (!resolved || typeof resolved !== 'object') return resolved;
  if (!Array.isArray(resolved.allOf) || resolved.allOf.length === 0) {
    return resolved;
  }

  const mergedProps: Record<string, any> = {};
  const mergedRequired = new Set<string>();
  const base: Record<string, any> = { ...resolved };
  delete base.allOf;

  for (const subRaw of resolved.allOf) {
    const sub = flattenSchema(spec, subRaw, depth + 1);
    if (!sub || typeof sub !== 'object') continue;
    if (sub.properties && typeof sub.properties === 'object') {
      Object.assign(mergedProps, sub.properties);
    }
    if (Array.isArray(sub.required)) {
      for (const r of sub.required) mergedRequired.add(String(r));
    }
    for (const [k, v] of Object.entries(sub)) {
      if (k === 'properties' || k === 'required') continue;
      if (base[k] === undefined) base[k] = v;
    }
  }

  if (resolved.properties && typeof resolved.properties === 'object') {
    Object.assign(mergedProps, resolved.properties);
  }
  if (Array.isArray(resolved.required)) {
    for (const r of resolved.required) mergedRequired.add(String(r));
  }

  if (Object.keys(mergedProps).length > 0) {
    base.properties = mergedProps;
    if (!base.type) base.type = 'object';
  }
  if (mergedRequired.size > 0) {
    base.required = [...mergedRequired];
  }
  return base;
}

function validateValueAgainstSchema(
  spec: unknown,
  rawSchema: unknown,
  value: unknown,
  fieldPath: string,
  errors: ValidationErrorItem[],
  coerceStringParam = false
): void {
  const schema = flattenSchema(spec, rawSchema);
  if (!schema || typeof schema !== 'object') return;

  if (value === null || value === undefined) {
    if (schema.nullable === true) return;
    return;
  }

  const type = schema.type;
  if (type === 'string') {
    if (typeof value !== 'string') {
      errors.push({
        field: fieldPath,
        error_code: 'TYPE_MISMATCH',
        message: `Field '${fieldPath}' must be a string`,
      });
      return;
    }
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      errors.push({
        field: fieldPath,
        error_code: 'MIN_LENGTH',
        message: `Field '${fieldPath}' length (${value.length}) < minLength (${schema.minLength})`,
      });
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      errors.push({
        field: fieldPath,
        error_code: 'MAX_LENGTH',
        message: `Field '${fieldPath}' length (${value.length}) > maxLength (${schema.maxLength})`,
      });
    }
    if (typeof schema.pattern === 'string') {
      try {
        const anchored =
          schema.pattern.startsWith('^') && schema.pattern.endsWith('$')
            ? schema.pattern
            : `^(?:${schema.pattern})$`;
        const re = new RegExp(anchored);
        if (!re.test(value)) {
          errors.push({
            field: fieldPath,
            error_code: 'PATTERN_MISMATCH',
            message: `Field '${fieldPath}' value '${value}' does not match pattern '${schema.pattern}'`,
          });
        }
      } catch {
        // Ignore invalid regex in spec
      }
    }
    if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
      errors.push({
        field: fieldPath,
        error_code: 'ENUM_MISMATCH',
        message: `Field '${fieldPath}' must be one of [${schema.enum.join(', ')}]`,
      });
    }
  } else if (type === 'integer' || type === 'number') {
    const num = typeof value === 'number' ? value : Number(value);
    if (typeof value === 'boolean' || Number.isNaN(num)) {
      errors.push({
        field: fieldPath,
        error_code: 'TYPE_MISMATCH',
        message: `Field '${fieldPath}' must be a ${type}`,
      });
      return;
    }
    if (type === 'integer' && !Number.isInteger(num)) {
      errors.push({
        field: fieldPath,
        error_code: 'TYPE_MISMATCH',
        message: `Field '${fieldPath}' must be an integer`,
      });
    }
    if (typeof schema.minimum === 'number') {
      const violated =
        schema.exclusiveMinimum === true ? num <= schema.minimum : num < schema.minimum;
      if (violated) {
        errors.push({
          field: fieldPath,
          error_code: 'MINIMUM',
          message: `Field '${fieldPath}' (${num}) violates minimum (${schema.minimum})`,
        });
      }
    }
    if (typeof schema.maximum === 'number') {
      const violated =
        schema.exclusiveMaximum === true ? num >= schema.maximum : num > schema.maximum;
      if (violated) {
        errors.push({
          field: fieldPath,
          error_code: 'MAXIMUM',
          message: `Field '${fieldPath}' (${num}) violates maximum (${schema.maximum})`,
        });
      }
    }
    if (
      Array.isArray(schema.enum) &&
      !schema.enum.includes(num) &&
      !schema.enum.includes(value)
    ) {
      errors.push({
        field: fieldPath,
        error_code: 'ENUM_MISMATCH',
        message: `Field '${fieldPath}' must be one of [${schema.enum.join(', ')}]`,
      });
    }
  } else if (type === 'boolean') {
    const isCoercibleBool =
      coerceStringParam &&
      typeof value === 'string' &&
      (value.toLowerCase() === 'true' || value.toLowerCase() === 'false');
    if (typeof value !== 'boolean' && !isCoercibleBool) {
      errors.push({
        field: fieldPath,
        error_code: 'TYPE_MISMATCH',
        message: `Field '${fieldPath}' must be a boolean`,
      });
    }
  } else if (type === 'array') {
    if (!Array.isArray(value)) {
      errors.push({
        field: fieldPath,
        error_code: 'TYPE_MISMATCH',
        message: `Field '${fieldPath}' must be an array`,
      });
      return;
    }
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      errors.push({
        field: fieldPath,
        error_code: 'MIN_ITEMS',
        message: `Field '${fieldPath}' length (${value.length}) < minItems (${schema.minItems})`,
      });
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      errors.push({
        field: fieldPath,
        error_code: 'MAX_ITEMS',
        message: `Field '${fieldPath}' length (${value.length}) > maxItems (${schema.maxItems})`,
      });
    }
    if (schema.items) {
      value.forEach((item, idx) => {
        validateValueAgainstSchema(spec, schema.items, item, `${fieldPath}[${idx}]`, errors);
      });
    }
  } else if (Array.isArray(schema.oneOf) || Array.isArray(schema.anyOf)) {
    const branches: any[] = Array.isArray(schema.oneOf) ? schema.oneOf : schema.anyOf;
    let matchCount = 0;
    for (const branch of branches) {
      const branchErrors: ValidationErrorItem[] = [];
      validateValueAgainstSchema(spec, branch, value, fieldPath, branchErrors);
      if (branchErrors.length === 0) matchCount += 1;
    }
    if (Array.isArray(schema.oneOf) && matchCount !== 1) {
      errors.push({
        field: fieldPath,
        error_code: 'ONEOF_MISMATCH',
        message: `Field '${fieldPath}' must match exactly one schema in oneOf (matched ${matchCount})`,
      });
    } else if (Array.isArray(schema.anyOf) && matchCount === 0) {
      errors.push({
        field: fieldPath,
        error_code: 'ANYOF_MISMATCH',
        message: `Field '${fieldPath}' did not match any schema in anyOf`,
      });
    }
  } else if (type === 'object' || schema.properties) {
    if (typeof value !== 'object' || Array.isArray(value)) {
      errors.push({
        field: fieldPath,
        error_code: 'TYPE_MISMATCH',
        message: `Field '${fieldPath}' must be an object`,
      });
      return;
    }
    const obj = value as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        const v = obj[reqKey];
        const propSchema = schema.properties?.[reqKey]
          ? flattenSchema(spec, schema.properties[reqKey])
          : undefined;
        const isEmptyStr = typeof v === 'string' && v === '';
        const isNullAndNotNullable = v === null && propSchema?.nullable !== true;
        if (v === undefined || isEmptyStr || isNullAndNotNullable) {
          errors.push({
            field: fieldPath ? `${fieldPath}.${reqKey}` : reqKey,
            error_code: 'REQUIRED_FIELD',
            message: `Required field '${reqKey}' is missing or empty`,
          });
        }
      }
    }
    if (schema.properties && typeof schema.properties === 'object') {
      for (const [propKey, propSchema] of Object.entries<any>(schema.properties)) {
        if (obj[propKey] !== undefined && obj[propKey] !== null) {
          const nextPath = fieldPath ? `${fieldPath}.${propKey}` : propKey;
          validateValueAgainstSchema(spec, propSchema, obj[propKey], nextPath, errors);
        } else if (obj[propKey] === null) {
          const flatProp = flattenSchema(spec, propSchema);
          if (flatProp && flatProp.nullable !== true && !schema.required?.includes(propKey)) {
            errors.push({
              field: fieldPath ? `${fieldPath}.${propKey}` : propKey,
              error_code: 'TYPE_MISMATCH',
              message: `Field '${fieldPath ? `${fieldPath}.${propKey}` : propKey}' cannot be null`,
            });
          }
        }
      }
    }
  }
}

export function validateOpenApiRequest(
  spec: unknown,
  operation: any,
  payload: Record<string, unknown>,
  pathParams?: Record<string, unknown>,
  queryParams?: Record<string, unknown>
): OpenApiValidationResult {
  const errors: ValidationErrorItem[] = [];
  if (!operation || typeof operation !== 'object') {
    return { isValid: true, errors };
  }

  // 1. Validate Path & Query Parameters
  const params = Array.isArray(operation.parameters) ? operation.parameters : [];
  for (const rawParam of params) {
    const param = resolveRef(spec, rawParam);
    if (!param || !param.name) continue;
    const source =
      param.in === 'path'
        ? (pathParams?.[param.name] ?? payload?.[param.name])
        : param.in === 'query'
          ? (queryParams?.[param.name] ?? payload?.[param.name])
          : undefined;
    if (param.required && (source === undefined || source === null || source === '')) {
      errors.push({
        field: param.name,
        error_code: 'REQUIRED_PARAMETER',
        message: `Required ${param.in} parameter '${param.name}' is missing`,
      });
      continue;
    }
    if (source !== undefined && source !== null && param.schema) {
      validateValueAgainstSchema(spec, param.schema, source, param.name, errors, true);
    }
  }

  // 2. Validate RequestBody JSON Schema
  const reqBody = operation.requestBody;
  if (reqBody?.required === true && (payload === null || payload === undefined)) {
    errors.push({
      field: 'body',
      error_code: 'REQUIRED_BODY',
      message: 'Required requestBody is missing',
    });
    return { isValid: false, errors };
  }

  const media =
    reqBody?.content?.['application/json'] ??
    reqBody?.content?.['*/*'] ??
    (reqBody?.content ? Object.values(reqBody.content)[0] : undefined);
  const bodySchema = media?.schema;
  if (bodySchema && payload !== undefined && payload !== null) {
    validateValueAgainstSchema(spec, bodySchema, payload, '', errors);
  }

  return { isValid: errors.length === 0, errors };
}

export function synthesizeFromSchema(spec: unknown, rawSchema: unknown, depth = 0): unknown {
  if (!rawSchema || typeof rawSchema !== 'object' || depth > 8) return null;
  const schema = flattenSchema(spec, rawSchema, depth);
  if (!schema || typeof schema !== 'object') return null;

  if (schema.example !== undefined) return structuredClone(schema.example);
  if (schema.default !== undefined) return structuredClone(schema.default);
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];

  const type = schema.type ?? (schema.properties ? 'object' : undefined);
  if (type === 'object' || schema.properties) {
    const out: Record<string, unknown> = {};
    for (const [k, propRaw] of Object.entries<any>(schema.properties ?? {})) {
      const prop = flattenSchema(spec, propRaw, depth + 1);
      if (prop?.nullable === true && !schema.required?.includes(k)) {
        out[k] = null;
      } else {
        out[k] = synthesizeFromSchema(spec, prop, depth + 1);
      }
    }
    return out;
  }
  if (type === 'array') {
    return schema.items ? [synthesizeFromSchema(spec, schema.items, depth + 1)] : [];
  }
  if (type === 'integer') return typeof schema.minimum === 'number' ? schema.minimum : 0;
  if (type === 'number') return typeof schema.minimum === 'number' ? schema.minimum : 0;
  if (type === 'boolean') return true;
  if (type === 'string') {
    if (schema.format === 'date') return '2026-08-05';
    if (schema.format === 'date-time') return '2026-08-05T12:00:00Z';
    if (schema.format === 'uuid') return '00000000-0000-4000-8000-000000000001';
    if (schema.format === 'email') return 'user@example.com';
    if (typeof schema.pattern === 'string') {
      const fixedDigits = /^\^?(?:\\d|\[0-9\])\{(\d+)\}\$?$/.exec(schema.pattern);
      if (fixedDigits) {
        const len = Math.max(1, Math.min(32, Number(fixedDigits[1])));
        return '1'.padStart(len, '0');
      }
    }
    if (typeof schema.minLength === 'number' && schema.minLength > 0) {
      const base = 'sample_001';
      if (schema.minLength <= base.length) {
        return typeof schema.maxLength === 'number'
          ? base.slice(0, Math.max(schema.minLength, schema.maxLength))
          : base;
      }
      return 'SAMPLE'.padEnd(schema.minLength, '0');
    }
    return 'sample';
  }
  return null;
}

/**
 * Build a ready-to-send request example (pathParams, queryParams, body) from an OpenAPI Operation.
 */
export function buildOperationSampleRequest(op: LoadedOpenApiOperation): {
  pathParams: Record<string, string>;
  queryParams: Record<string, string>;
  body: Record<string, unknown>;
} {
  const pathParams: Record<string, string> = {};
  const queryParams: Record<string, string> = {};

  for (const rawParam of op.parameters ?? []) {
    const p = resolveRef(op.spec, rawParam);
    if (!p?.name) continue;
    const pSchema = flattenSchema(op.spec, p.schema);
    const synthesized = pSchema ? synthesizeFromSchema(op.spec, pSchema) : undefined;
    const val =
      p.example ??
      pSchema?.example ??
      pSchema?.default ??
      (Array.isArray(pSchema?.enum) ? pSchema.enum[0] : undefined) ??
      (synthesized !== null && synthesized !== undefined && synthesized !== 'sample'
        ? synthesized
        : 'sample_001');
    if (p.in === 'path') {
      pathParams[p.name] = String(val);
    } else if (p.in === 'query') {
      queryParams[p.name] = String(val);
    }
  }

  let body: Record<string, unknown> = {};
  const reqBody = (op.operation as any)?.requestBody;
  const media =
    reqBody?.content?.['application/json'] ??
    reqBody?.content?.['*/*'] ??
    (reqBody?.content ? Object.values(reqBody.content)[0] : undefined);
  if (media) {
    if (media.example && typeof media.example === 'object') {
      body = structuredClone(media.example);
    } else if (media.examples && typeof media.examples === 'object') {
      const firstEx = Object.values<any>(media.examples)[0];
      if (firstEx?.value && typeof firstEx.value === 'object') {
        body = structuredClone(firstEx.value);
      }
    } else if (media.schema) {
      const synth = synthesizeFromSchema(op.spec, media.schema);
      if (synth && typeof synth === 'object' && !Array.isArray(synth)) {
        body = synth as Record<string, unknown>;
      }
    }
  }

  return { pathParams, queryParams, body };
}

/**
 * Extract structured field descriptors from an OpenAPI Operation for automatic Request Form rendering.
 */
export function extractOperationFieldDescriptors(
  op: LoadedOpenApiOperation
): OpenApiFieldDescriptor[] {
  const fields: OpenApiFieldDescriptor[] = [];

  for (const rawParam of op.parameters ?? []) {
    const p = resolveRef(op.spec, rawParam);
    if (!p?.name) continue;
    const pIn = p.in === 'path' || p.in === 'query' || p.in === 'header' ? p.in : 'query';
    const pSchema = flattenSchema(op.spec, p.schema) ?? {};
    fields.push({
      name: p.name,
      in: pIn,
      type: String(pSchema.type ?? 'string'),
      required: Boolean(p.required),
      nullable: Boolean(pSchema.nullable),
      description: p.description ?? pSchema.description,
      example: p.example ?? pSchema.example ?? pSchema.default,
      enum: Array.isArray(pSchema.enum) ? pSchema.enum : undefined,
      pattern: typeof pSchema.pattern === 'string' ? pSchema.pattern : undefined,
      minLength: typeof pSchema.minLength === 'number' ? pSchema.minLength : undefined,
      maxLength: typeof pSchema.maxLength === 'number' ? pSchema.maxLength : undefined,
    });
  }

  const reqBody = (op.operation as any)?.requestBody;
  const media =
    reqBody?.content?.['application/json'] ??
    reqBody?.content?.['*/*'] ??
    (reqBody?.content ? Object.values(reqBody.content)[0] : undefined);
  if (media?.schema) {
    const flat = flattenSchema(op.spec, media.schema);
    const reqSet = new Set<string>(Array.isArray(flat?.required) ? flat.required : []);
    for (const [propName, propRaw] of Object.entries<any>(flat?.properties ?? {})) {
      const prop = flattenSchema(op.spec, propRaw) ?? {};
      fields.push({
        name: propName,
        in: 'body',
        type: String(prop.type ?? 'string'),
        required: reqSet.has(propName),
        nullable: Boolean(prop.nullable),
        description: prop.description,
        example: prop.example ?? prop.default,
        enum: Array.isArray(prop.enum) ? prop.enum : undefined,
        pattern: typeof prop.pattern === 'string' ? prop.pattern : undefined,
        minLength: typeof prop.minLength === 'number' ? prop.minLength : undefined,
        maxLength: typeof prop.maxLength === 'number' ? prop.maxLength : undefined,
        minimum: typeof prop.minimum === 'number' ? prop.minimum : undefined,
        maximum: typeof prop.maximum === 'number' ? prop.maximum : undefined,
      });
    }
  }

  return fields;
}

export function validateOpenApiRefs(spec: unknown): string[] {
  const missing: string[] = [];
  const visit = (node: unknown, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 20) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    const rec = node as Record<string, unknown>;
    if (typeof rec.$ref === 'string' && rec.$ref.startsWith('#/')) {
      const resolved = resolveRef(spec, rec);
      if (resolved === rec) {
        missing.push(rec.$ref);
      }
      return;
    }
    for (const val of Object.values(rec)) {
      visit(val, depth + 1);
    }
  };
  visit(spec);
  return [...new Set(missing)];
}
