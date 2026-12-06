import type { ExprIR } from '../../ir/types';

export function escapeJavaString(raw: string): string {
  return String(raw)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

export interface JavaExprEmitOptions {
  /** Expression referring to current root/context map, e.g. `ctx.asMap()` or `stepResult` */
  rootVar: string;
  /** Optional local variables in scope (e.g. from Groovy ScriptTask declarations) */
  localVars?: Set<string>;
}

/**
 * Emits pure Java code (using `ExprOps` for null-safe comparisons and map lookups)
 * from language-agnostic `ExprIR`.
 */
export function emitJavaExpr(expr: ExprIR, opts: JavaExprEmitOptions): string {
  const root = opts.rootVar;

  switch (expr.kind) {
    case 'literal': {
      if (expr.valueType === 'null') return 'null';
      if (expr.valueType === 'boolean') return expr.value ? 'true' : 'false';
      if (expr.valueType === 'number') return String(expr.value);
      return `"${escapeJavaString(String(expr.value ?? ''))}"`;
    }

    case 'context-root':
      return root;

    case 'context-get': {
      if (opts.localVars?.has(expr.key)) {
        return expr.key;
      }
      return `ExprOps.prop(${root}, "${escapeJavaString(expr.key)}")`;
    }

    case 'var-ref': {
      if (expr.name === 'root') return root;
      if (opts.localVars?.has(expr.name)) return expr.name;
      return `ExprOps.prop(${root}, "${escapeJavaString(expr.name)}")`;
    }

    case 'property': {
      const target = emitJavaExpr(expr.target, opts);
      return `ExprOps.prop(${target}, "${escapeJavaString(expr.property)}")`;
    }

    case 'index': {
      const target = emitJavaExpr(expr.target, opts);
      const index = emitJavaExpr(expr.index, opts);
      return `ExprOps.index(${target}, ${index})`;
    }

    case 'list': {
      const items = expr.elements.map((e) => emitJavaExpr(e, opts));
      return `ExprOps.listOf(${items.join(', ')})`;
    }

    case 'map': {
      if (expr.entries.length === 0) {
        return 'new LinkedHashMap<String, Object>()';
      }
      const pairs = expr.entries.flatMap((entry) => [
        `"${escapeJavaString(entry.key)}"`,
        emitJavaExpr(entry.value, opts),
      ]);
      return `ExprOps.mapOf(${pairs.join(', ')})`;
    }

    case 'unary': {
      const operand = emitJavaExpr(expr.operand, opts);
      if (expr.op === '!') {
        return `!ExprOps.toBool(${operand})`;
      }
      if (expr.op === '-') {
        return `(-ExprOps.toInt(${operand}, 0))`;
      }
      return operand;
    }

    case 'binary': {
      const left = emitJavaExpr(expr.left, opts);
      const right = emitJavaExpr(expr.right, opts);
      switch (expr.op) {
        case '==':
          return `ExprOps.eq(${left}, ${right})`;
        case '!=':
          return `ExprOps.neq(${left}, ${right})`;
        case '>':
          return `ExprOps.gt(${left}, ${right})`;
        case '>=':
          return `ExprOps.gte(${left}, ${right})`;
        case '<':
          return `ExprOps.lt(${left}, ${right})`;
        case '<=':
          return `ExprOps.lte(${left}, ${right})`;
        case '&&':
          return `(ExprOps.toBool(${left}) && ExprOps.toBool(${right}))`;
        case '||':
          return `(ExprOps.toBool(${left}) || ExprOps.toBool(${right}))`;
        case 'matches':
          return `ExprOps.matches(${left}, ${right})`;
        case '+':
          return `(ExprOps.str(${left}) + ExprOps.str(${right}))`;
        case '-':
          return `(ExprOps.toInt(${left}, 0) - ExprOps.toInt(${right}, 0))`;
        case '*':
          return `(ExprOps.toInt(${left}, 0) * ExprOps.toInt(${right}, 0))`;
        case '/':
          return `(ExprOps.toInt(${left}, 0) / Math.max(1, ExprOps.toInt(${right}, 1)))`;
        case '%':
          return `(ExprOps.toInt(${left}, 0) % Math.max(1, ExprOps.toInt(${right}, 1)))`;
      }
    }

    case 'elvis': {
      const primary = emitJavaExpr(expr.primary, opts);
      const fallback = emitJavaExpr(expr.fallback, opts);
      return `ExprOps.elvis(${primary}, ${fallback})`;
    }

    case 'ternary': {
      const cond = emitJavaCondition(expr.condition, opts);
      const whenTrue = emitJavaExpr(expr.whenTrue, opts);
      const whenFalse = emitJavaExpr(expr.whenFalse, opts);
      return `(${cond} ? ${whenTrue} : ${whenFalse})`;
    }

    case 'instanceof': {
      const target = emitJavaExpr(expr.target, opts);
      const javaType =
        expr.typeName === 'List'
          ? 'java.util.List<?>'
          : expr.typeName === 'Map'
            ? 'java.util.Map<?, ?>'
            : expr.typeName;
      return `(${target} instanceof ${javaType})`;
    }

    case 'type-ref':
      return expr.className;

    case 'method-call': {
      if (expr.target.kind === 'type-ref') {
        const cls = expr.target.className;
        const args = expr.args.map((a) => emitJavaExpr(a, opts));
        if (cls === 'java.lang.String' && expr.method === 'format' && args.length >= 1) {
          return `String.format(ExprOps.str(${args[0]})${args.length > 1 ? `, ${args.slice(1).join(', ')}` : ''})`;
        }
        if (cls === 'java.lang.String' && expr.method === 'valueOf' && args.length === 1) {
          return `String.valueOf(${args[0]})`;
        }
        if (cls === 'java.lang.Integer' && expr.method === 'parseInt' && args.length >= 1) {
          return `Integer.parseInt(ExprOps.str(${args[0]}))`;
        }
        if (cls === 'java.lang.Long' && expr.method === 'parseLong' && args.length >= 1) {
          return `Long.parseLong(ExprOps.str(${args[0]}))`;
        }
        if (cls === 'java.lang.Double' && expr.method === 'parseDouble' && args.length >= 1) {
          return `Double.parseDouble(ExprOps.str(${args[0]}))`;
        }
        return `${cls}.${expr.method}(${args.join(', ')})`;
      }
      const target = emitJavaExpr(expr.target, opts);
      const args = expr.args.map((a) => emitJavaExpr(a, opts));
      if (expr.method === 'get' && args.length === 1) {
        return `ExprOps.index(${target}, ${args[0]})`;
      }
      if (expr.method === 'isEmpty' && args.length === 0) {
        return `ExprOps.isEmpty(${target})`;
      }
      if (expr.method === 'contains' && args.length === 1) {
        return `ExprOps.str(${target}).contains(ExprOps.str(${args[0]}))`;
      }
      if (expr.method === 'startsWith' && args.length === 1) {
        return `ExprOps.str(${target}).startsWith(ExprOps.str(${args[0]}))`;
      }
      if (expr.method === 'endsWith' && args.length === 1) {
        return `ExprOps.str(${target}).endsWith(ExprOps.str(${args[0]}))`;
      }
      if (expr.method === 'substring' && args.length === 1) {
        return `ExprOps.str(${target}).substring(ExprOps.toInt(${args[0]}, 0))`;
      }
      if (expr.method === 'substring' && args.length === 2) {
        return `ExprOps.str(${target}).substring(ExprOps.toInt(${args[0]}, 0), ExprOps.toInt(${args[1]}, 0))`;
      }
      if (expr.method === 'toString' && args.length === 0) {
        return `ExprOps.str(${target})`;
      }
      if (expr.method === 'trim' && args.length === 0) {
        return `ExprOps.str(${target}).trim()`;
      }
      return `/* method ${expr.method} */ ExprOps.prop(${target}, "${escapeJavaString(expr.method)}")`;
    }

    case 'raw-fallback':
      return `null /* TODO(review expression): ${expr.sourceExpr.replace(/\*\//g, '* /')} */`;
  }
}

/**
 * Emits a Java boolean expression suitable for `if (...)`.
 */
export function emitJavaCondition(expr: ExprIR, opts: JavaExprEmitOptions): string {
  if (expr.kind === 'literal' && expr.valueType === 'boolean') {
    return expr.value ? 'true' : 'false';
  }
  if (
    expr.kind === 'binary' &&
    ['==', '!=', '>', '>=', '<', '<=', '&&', '||', 'matches'].includes(expr.op)
  ) {
    return emitJavaExpr(expr, opts);
  }
  if (expr.kind === 'unary' && expr.op === '!') {
    return emitJavaExpr(expr, opts);
  }
  if (expr.kind === 'instanceof') {
    return emitJavaExpr(expr, opts);
  }
  return `ExprOps.toBool(${emitJavaExpr(expr, opts)})`;
}
