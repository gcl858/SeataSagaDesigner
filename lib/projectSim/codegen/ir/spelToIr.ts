import { parseSpelAst, type SpelAstNode } from '../../spelEngine';
import type { ExprIR } from './types';

const ALLOWED_BINARY_OPS = new Set([
  '==', '!=', '>', '>=', '<', '<=', '&&', '||', '+', '-', '*', '/', '%', 'matches',
]);

function convertSpelAstNode(node: SpelAstNode): ExprIR {
  switch (node.type) {
    case 'Literal': {
      if (node.value === null || node.value === undefined) {
        return { kind: 'literal', valueType: 'null', value: null };
      }
      if (typeof node.value === 'boolean') {
        return { kind: 'literal', valueType: 'boolean', value: node.value };
      }
      if (typeof node.value === 'number') {
        return { kind: 'literal', valueType: 'number', value: node.value };
      }
      return { kind: 'literal', valueType: 'string', value: String(node.value) };
    }

    case 'Variable': {
      if (node.name === 'root') {
        return { kind: 'context-root' };
      }
      return { kind: 'var-ref', name: node.name };
    }

    case 'Identifier': {
      if (node.name === 'root') {
        return { kind: 'context-root' };
      }
      return { kind: 'context-get', key: node.name };
    }

    case 'ListLiteral': {
      return {
        kind: 'list',
        elements: node.elements.map(convertSpelAstNode),
      };
    }

    case 'Unary': {
      const op = node.op === '!' || node.op === '-' || node.op === '+' ? node.op : '!';
      return {
        kind: 'unary',
        op,
        operand: convertSpelAstNode(node.argument),
      };
    }

    case 'Binary': {
      const op = ALLOWED_BINARY_OPS.has(node.op)
        ? (node.op as Extract<ExprIR, { kind: 'binary' }>['op'])
        : '==';
      return {
        kind: 'binary',
        op,
        left: convertSpelAstNode(node.left),
        right: convertSpelAstNode(node.right),
      };
    }

    case 'Elvis': {
      return {
        kind: 'elvis',
        primary: convertSpelAstNode(node.left),
        fallback: convertSpelAstNode(node.right),
      };
    }

    case 'Ternary': {
      return {
        kind: 'ternary',
        condition: convertSpelAstNode(node.test),
        whenTrue: convertSpelAstNode(node.consequent),
        whenFalse: convertSpelAstNode(node.alternate),
      };
    }

    case 'Property': {
      // Collapse `contextRoot.key` directly into `context-get`
      const obj = convertSpelAstNode(node.object);
      if (obj.kind === 'context-root') {
        return { kind: 'context-get', key: node.property };
      }
      return {
        kind: 'property',
        target: obj,
        property: node.property,
        nullSafe: node.safe,
      };
    }

    case 'Index': {
      const obj = convertSpelAstNode(node.object);
      const idx = convertSpelAstNode(node.index);
      if (obj.kind === 'context-root' && idx.kind === 'literal' && idx.valueType === 'string') {
        return { kind: 'context-get', key: String(idx.value) };
      }
      return {
        kind: 'index',
        target: obj,
        index: idx,
      };
    }

    case 'MethodCall': {
      const obj = convertSpelAstNode(node.object);
      const args = node.args.map(convertSpelAstNode);
      // Normalize `contextRoot.get('key')` into `context-get`
      if (
        obj.kind === 'context-root' &&
        node.method === 'get' &&
        args.length === 1 &&
        args[0].kind === 'literal' &&
        args[0].valueType === 'string'
      ) {
        return { kind: 'context-get', key: String(args[0].value) };
      }
      return {
        kind: 'method-call',
        target: obj,
        method: node.method,
        args,
        nullSafe: node.safe,
      };
    }

    case 'TypeRef': {
      return {
        kind: 'type-ref',
        className: node.className,
      };
    }
  }
}

/**
 * Parses a Seata / Spring SpEL expression string (e.g. `$.[opType]`, `#root?.get('x') == 'SU'`,
 * `[finalStatus] == 'SUCCESS'`, `$.#root`) into language-agnostic `ExprIR`.
 */
export function parseSpelToExprIR(raw: string): ExprIR {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) {
    return { kind: 'literal', valueType: 'null', value: null };
  }

  // Pure Seata root reference: `$.#root` or `#root`
  if (trimmed === '$.#root' || trimmed === '#root') {
    return { kind: 'context-root' };
  }

  // Seata shorthand: `$.[foo]` -> context-get('foo')
  const directBracket = trimmed.match(/^\$\.\[([A-Za-z0-9_.-]+)\]$/);
  if (directBracket) {
    return { kind: 'context-get', key: directBracket[1] };
  }

  // Seata dotted shorthand: `$.foo.bar`
  const directDot = trimmed.match(/^\$\.([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)$/);
  if (directDot) {
    const parts = directDot[1].split('.');
    let cur: ExprIR = { kind: 'context-get', key: parts[0] };
    for (let i = 1; i < parts.length; i++) {
      cur = { kind: 'property', target: cur, property: parts[i], nullSafe: true };
    }
    return cur;
  }

  try {
    // Strip leading `$.` if expression continues with a full SpEL expression (e.g. `$.#root.get('a')`)
    const prepared = trimmed.startsWith('$.') ? trimmed.slice(2) : trimmed;
    const ast = parseSpelAst(prepared);
    return convertSpelAstNode(ast);
  } catch (err) {
    return {
      kind: 'raw-fallback',
      sourceExpr: trimmed,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Converts an arbitrary Seata YAML Input/Output value (string with optional `$.` SpEL,
 * number, boolean, null, array, or nested map containing `$.` expressions) into `ExprIR`.
 */
export function seataValueToExprIR(value: unknown): ExprIR {
  if (value === null || value === undefined) {
    return { kind: 'literal', valueType: 'null', value: null };
  }
  if (typeof value === 'boolean') {
    return { kind: 'literal', valueType: 'boolean', value };
  }
  if (typeof value === 'number') {
    return { kind: 'literal', valueType: 'number', value };
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('$.')) {
      return parseSpelToExprIR(trimmed);
    }
    return { kind: 'literal', valueType: 'string', value };
  }
  if (Array.isArray(value)) {
    return {
      kind: 'list',
      elements: value.map(seataValueToExprIR),
    };
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).map(([k, v]) => ({
      key: k,
      value: seataValueToExprIR(v),
    }));
    return { kind: 'map', entries };
  }
  return { kind: 'literal', valueType: 'string', value: String(value) };
}
