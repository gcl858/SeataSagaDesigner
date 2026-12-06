import {
  SpelTypeHandle,
  invokeStaticTypeMethod,
  readStaticTypeProperty,
  resolveAllowedSpelType,
} from '../saga/spelJavaTypes';
import type { SpelExplainNode, SpelRuleInspection, SpelSentinelVariant } from './types';

export interface SpelEvalVariables {
  path?: Record<string, unknown>;
  query?: Record<string, unknown>;
  headers?: Record<string, unknown>;
  body?: unknown;
  operationId?: string;
  method?: string;
  attempt?: number;
  uuid?: string;
  now?: string;
  extra?: Record<string, unknown>;
}

const BLOCKED_PROPS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

const MAX_EXPRESSION_LENGTH = 4096;
const MAX_AST_DEPTH = 64;
const MAX_EVAL_STEPS = 10_000;

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Normalize Seata StateLang shorthand expressions into valid SpringEL:
 * - `$.#root` / `$` -> `#root`
 * - `$.[field]` -> `#root['field']`
 * - `[field]` (standalone bracket key) -> `#root['field']`
 * Preserves string literals untouched.
 */
export function normalizeSeataSpel(raw: string): string {
  let expr = raw.trim();
  if (expr === '$.#root' || expr === '$') return '#root';
  if (expr.startsWith('$.')) {
    expr = expr.slice(2);
  }

  let out = '';
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < expr.length) {
        const c = expr[i];
        out += c;
        i += 1;
        if (c === '\\' && i < expr.length) {
          out += expr[i];
          i += 1;
          continue;
        }
        if (c === quote) {
          if (quote === "'" && expr[i] === "'") {
            out += expr[i];
            i += 1;
            continue;
          }
          break;
        }
      }
      continue;
    }

    // Handle embedded `$.#root` and `$.[field]` outside string literals
    if (ch === '$' && expr[i + 1] === '.') {
      if (expr.startsWith('$.#root', i) && !/[a-zA-Z0-9_$]/.test(expr[i + 7] ?? '')) {
        out += '#root';
        i += 7;
        continue;
      }
      if (expr[i + 2] === '[') {
        const closeIdx = expr.indexOf(']', i + 3);
        if (closeIdx > i + 3) {
          const inner = expr.slice(i + 3, closeIdx).trim();
          if (/^[a-zA-Z0-9_.-]+$/.test(inner)) {
            out += `#root['${inner}']`;
            i = closeIdx + 1;
            continue;
          }
        }
      }
    }

    if (ch === '[') {
      const trimmedOut = out.trimEnd();
      const prevNonSpace = trimmedOut.slice(-1);
      const isIndexer =
        prevNonSpace !== '' &&
        /[a-zA-Z0-9_$)\]'"]/.test(prevNonSpace) &&
        !/(?:\band|\bor|\bnot|\beq|\bne|\blt|\ble|\bgt|\bge|\bmatches)$/.test(trimmedOut);
      if (!isIndexer) {
        const closeIdx = expr.indexOf(']', i + 1);
        if (closeIdx > i + 1) {
          const inner = expr.slice(i + 1, closeIdx).trim();
          if (/^[a-zA-Z0-9_.-]+$/.test(inner)) {
            out += `#root['${inner}']`;
            i = closeIdx + 1;
            continue;
          }
        }
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

type TokenKind =
  | 'NUMBER'
  | 'STRING'
  | 'BOOL'
  | 'NULL'
  | 'IDENT'
  | 'VAR'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'LBRACKET'
  | 'RBRACKET'
  | 'LBRACE'
  | 'RBRACE'
  | 'DOT'
  | 'SAFE_DOT'
  | 'COMMA'
  | 'QUESTION'
  | 'COLON'
  | 'ELVIS'
  | 'EOF';

interface Token {
  kind: TokenKind;
  value: string;
  pos: number;
}

const KEYWORD_OPS: Record<string, string> = {
  and: '&&',
  or: '||',
  not: '!',
  eq: '==',
  ne: '!=',
  lt: '<',
  le: '<=',
  gt: '>',
  ge: '>=',
  matches: 'matches',
  instanceof: 'instanceof',
};

function tokenizeSpel(input: string): Token[] {
  if (input.length > MAX_EXPRESSION_LENGTH) {
    throw new Error(`SpEL expression exceeds maximum length (${MAX_EXPRESSION_LENGTH})`);
  }
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (input.startsWith('?.', i)) {
      tokens.push({ kind: 'SAFE_DOT', value: '?.', pos: i });
      i += 2;
      continue;
    }
    if (input.startsWith('?:', i)) {
      tokens.push({ kind: 'ELVIS', value: '?:', pos: i });
      i += 2;
      continue;
    }
    const two = input.slice(i, i + 2);
    if (two === '==' || two === '!=' || two === '>=' || two === '<=' || two === '&&' || two === '||') {
      tokens.push({ kind: 'OP', value: two, pos: i });
      i += 2;
      continue;
    }

    if (ch === '#') {
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9_$]/.test(input[j])) j += 1;
      if (j === i + 1) {
        throw new Error(`Unexpected '#' at position ${i}`);
      }
      tokens.push({ kind: 'VAR', value: input.slice(i + 1, j), pos: i });
      i = j;
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      let j = i + 1;
      let str = '';
      let closed = false;
      while (j < len) {
        const c = input[j];
        if (c === '\\' && j + 1 < len) {
          const next = input[j + 1];
          if (next === 'n') str += '\n';
          else if (next === 't') str += '\t';
          else if (next === 'r') str += '\r';
          else str += next;
          j += 2;
          continue;
        }
        if (c === quote) {
          if (quote === "'" && input[j + 1] === "'") {
            str += "'";
            j += 2;
            continue;
          }
          closed = true;
          j += 1;
          break;
        }
        str += c;
        j += 1;
      }
      if (!closed) {
        throw new Error(`Unterminated string literal at position ${i}`);
      }
      tokens.push({ kind: 'STRING', value: str, pos: i });
      i = j;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < len && /[0-9]/.test(input[j])) j += 1;
      if (input[j] === '.' && /[0-9]/.test(input[j + 1] ?? '')) {
        j += 1;
        while (j < len && /[0-9]/.test(input[j])) j += 1;
      }
      tokens.push({ kind: 'NUMBER', value: input.slice(i, j), pos: i });
      i = j;
      continue;
    }

    if (/[a-zA-Z_$]/.test(ch)) {
      let j = i;
      while (j < len && /[a-zA-Z0-9_$]/.test(input[j])) j += 1;
      const word = input.slice(i, j);
      const lower = word.toLowerCase();
      if (word === 'true' || word === 'false') {
        tokens.push({ kind: 'BOOL', value: word, pos: i });
      } else if (word === 'null') {
        tokens.push({ kind: 'NULL', value: word, pos: i });
      } else if (word === 'new') {
        throw new Error('Constructor expression (new ...) is disabled by SpEL security policy');
      } else if (lower in KEYWORD_OPS) {
        tokens.push({ kind: 'OP', value: KEYWORD_OPS[lower], pos: i });
      } else {
        tokens.push({ kind: 'IDENT', value: word, pos: i });
      }
      i = j;
      continue;
    }

    if (ch === '@') {
      throw new Error('Bean reference (@bean) is disabled by SpEL security policy');
    }

    if ('+-*/%<>!'.includes(ch)) {
      tokens.push({ kind: 'OP', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'LPAREN', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'RPAREN', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === '[') {
      tokens.push({ kind: 'LBRACKET', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === ']') {
      tokens.push({ kind: 'RBRACKET', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === '{') {
      tokens.push({ kind: 'LBRACE', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === '}') {
      tokens.push({ kind: 'RBRACE', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === '.') {
      tokens.push({ kind: 'DOT', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'COMMA', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === '?') {
      tokens.push({ kind: 'QUESTION', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === ':') {
      tokens.push({ kind: 'COLON', value: ch, pos: i });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected character '${ch}' at position ${i}`);
  }

  tokens.push({ kind: 'EOF', value: '', pos: len });
  return tokens;
}

export type SpelAstNode =
  | { type: 'Literal'; value: unknown; raw: string }
  | { type: 'Variable'; name: string; raw: string }
  | { type: 'Identifier'; name: string; raw: string }
  | { type: 'ListLiteral'; elements: SpelAstNode[]; raw: string }
  | { type: 'Unary'; op: string; argument: SpelAstNode; raw: string }
  | { type: 'Binary'; op: string; left: SpelAstNode; right: SpelAstNode; raw: string }
  | { type: 'Elvis'; left: SpelAstNode; right: SpelAstNode; raw: string }
  | { type: 'Ternary'; test: SpelAstNode; consequent: SpelAstNode; alternate: SpelAstNode; raw: string }
  | { type: 'Property'; object: SpelAstNode; property: string; safe: boolean; raw: string }
  | { type: 'Index'; object: SpelAstNode; index: SpelAstNode; raw: string }
  | { type: 'MethodCall'; object: SpelAstNode; method: string; args: SpelAstNode[]; safe: boolean; raw: string }
  | { type: 'TypeRef'; className: string; raw: string };

type AstNode = SpelAstNode;

export function parseSpelAst(raw: string): SpelAstNode {
  const normalized = normalizeSeataSpel(raw);
  const tokens = tokenizeSpel(normalized);
  return new SpelParser(tokens).parse();
}

class SpelParser {
  private tokens: Token[];
  private pos = 0;
  private depth = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private consume(): Token {
    const tok = this.peek();
    if (tok.kind !== 'EOF') this.pos += 1;
    return tok;
  }

  private expect(kind: TokenKind, expectedDesc?: string): Token {
    const tok = this.peek();
    if (tok.kind !== kind) {
      throw new Error(
        `Expected ${expectedDesc ?? kind} at position ${tok.pos}, got '${tok.value || tok.kind}'`
      );
    }
    return this.consume();
  }

  private enterDepth(): void {
    this.depth += 1;
    if (this.depth > MAX_AST_DEPTH) {
      throw new Error(`SpEL AST depth exceeds limit (${MAX_AST_DEPTH})`);
    }
  }

  private leaveDepth(): void {
    this.depth -= 1;
  }

  parse(): AstNode {
    const node = this.parseTernary();
    if (this.peek().kind !== 'EOF') {
      const tok = this.peek();
      throw new Error(`Unexpected token '${tok.value}' at position ${tok.pos}`);
    }
    return node;
  }

  private parseTernary(): AstNode {
    this.enterDepth();
    try {
      let node = this.parseElvis();
      if (this.peek().kind === 'QUESTION') {
        this.consume();
        const consequent = this.parseTernary();
        this.expect('COLON', "':'");
        const alternate = this.parseTernary();
        node = {
          type: 'Ternary',
          test: node,
          consequent,
          alternate,
          raw: `${node.raw} ? ${consequent.raw} : ${alternate.raw}`,
        };
      }
      return node;
    } finally {
      this.leaveDepth();
    }
  }

  private parseElvis(): AstNode {
    let node = this.parseOr();
    while (this.peek().kind === 'ELVIS') {
      this.consume();
      const right = this.parseOr();
      node = { type: 'Elvis', left: node, right, raw: `${node.raw} ?: ${right.raw}` };
    }
    return node;
  }

  private parseOr(): AstNode {
    let node = this.parseAnd();
    while (this.peek().kind === 'OP' && this.peek().value === '||') {
      this.consume();
      const right = this.parseAnd();
      node = { type: 'Binary', op: '||', left: node, right, raw: `${node.raw} || ${right.raw}` };
    }
    return node;
  }

  private parseAnd(): AstNode {
    let node = this.parseEquality();
    while (this.peek().kind === 'OP' && this.peek().value === '&&') {
      this.consume();
      const right = this.parseEquality();
      node = { type: 'Binary', op: '&&', left: node, right, raw: `${node.raw} && ${right.raw}` };
    }
    return node;
  }

  private parseEquality(): AstNode {
    let node = this.parseRelational();
    while (
      this.peek().kind === 'OP' &&
      (this.peek().value === '==' || this.peek().value === '!=')
    ) {
      const op = this.consume().value;
      const right = this.parseRelational();
      node = { type: 'Binary', op, left: node, right, raw: `${node.raw} ${op} ${right.raw}` };
    }
    return node;
  }

  private parseRelational(): AstNode {
    let node = this.parseAdditive();
    while (
      this.peek().kind === 'OP' &&
      (this.peek().value === '<' ||
        this.peek().value === '<=' ||
        this.peek().value === '>' ||
        this.peek().value === '>=' ||
        this.peek().value === 'matches' ||
        this.peek().value === 'instanceof')
    ) {
      const op = this.consume().value;
      const right = this.parseAdditive();
      node = { type: 'Binary', op, left: node, right, raw: `${node.raw} ${op} ${right.raw}` };
    }
    return node;
  }

  private parseAdditive(): AstNode {
    let node = this.parseMultiplicative();
    while (
      this.peek().kind === 'OP' &&
      (this.peek().value === '+' || this.peek().value === '-')
    ) {
      const op = this.consume().value;
      const right = this.parseMultiplicative();
      node = { type: 'Binary', op, left: node, right, raw: `${node.raw} ${op} ${right.raw}` };
    }
    return node;
  }

  private parseMultiplicative(): AstNode {
    let node = this.parseUnary();
    while (
      this.peek().kind === 'OP' &&
      (this.peek().value === '*' || this.peek().value === '/' || this.peek().value === '%')
    ) {
      const op = this.consume().value;
      const right = this.parseUnary();
      node = { type: 'Binary', op, left: node, right, raw: `${node.raw} ${op} ${right.raw}` };
    }
    return node;
  }

  private parseUnary(): AstNode {
    const tok = this.peek();
    if (tok.kind === 'OP' && (tok.value === '!' || tok.value === '-' || tok.value === '+')) {
      this.consume();
      const argument = this.parseUnary();
      return { type: 'Unary', op: tok.value, argument, raw: `${tok.value}${argument.raw}` };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): AstNode {
    let node = this.parsePrimary();
    while (true) {
      const tok = this.peek();
      if (tok.kind === 'DOT' || tok.kind === 'SAFE_DOT') {
        const safe = tok.kind === 'SAFE_DOT';
        this.consume();
        const propTok = this.expect('IDENT', 'property or method name');
        if (this.peek().kind === 'LPAREN') {
          this.consume();
          const args: AstNode[] = [];
          if (this.peek().kind !== 'RPAREN') {
            args.push(this.parseTernary());
            while (this.peek().kind === 'COMMA') {
              this.consume();
              args.push(this.parseTernary());
            }
          }
          this.expect('RPAREN', "')'");
          node = {
            type: 'MethodCall',
            object: node,
            method: propTok.value,
            args,
            safe,
            raw: `${node.raw}${safe ? '?.' : '.'}${propTok.value}(${args.map((a) => a.raw).join(', ')})`,
          };
        } else {
          node = {
            type: 'Property',
            object: node,
            property: propTok.value,
            safe,
            raw: `${node.raw}${safe ? '?.' : '.'}${propTok.value}`,
          };
        }
        continue;
      }

      if (tok.kind === 'LBRACKET') {
        this.consume();
        const index = this.parseTernary();
        this.expect('RBRACKET', "']'");
        node = {
          type: 'Index',
          object: node,
          index,
          raw: `${node.raw}[${index.raw}]`,
        };
        continue;
      }

      break;
    }
    return node;
  }

  private parsePrimary(): AstNode {
    const tok = this.peek();
    if (tok.kind === 'NUMBER') {
      this.consume();
      return { type: 'Literal', value: Number(tok.value), raw: tok.value };
    }
    if (tok.kind === 'STRING') {
      this.consume();
      return { type: 'Literal', value: tok.value, raw: `'${tok.value}'` };
    }
    if (tok.kind === 'BOOL') {
      this.consume();
      return { type: 'Literal', value: tok.value === 'true', raw: tok.value };
    }
    if (tok.kind === 'NULL') {
      this.consume();
      return { type: 'Literal', value: null, raw: 'null' };
    }
    if (tok.kind === 'VAR') {
      this.consume();
      return { type: 'Variable', name: tok.value, raw: `#${tok.value}` };
    }
    if (tok.kind === 'IDENT') {
      // Allowlisted SpEL Type reference: T(java.lang.String), T(java.lang.Integer), etc.
      if (tok.value === 'T' && this.peek(1).kind === 'LPAREN') {
        this.consume(); // 'T'
        this.consume(); // '('
        const parts: string[] = [];
        const firstSeg = this.expect('IDENT', 'qualified class name');
        parts.push(firstSeg.value);
        while (this.peek().kind === 'DOT') {
          this.consume();
          const seg = this.expect('IDENT', 'class name segment');
          parts.push(seg.value);
        }
        this.expect('RPAREN', "')'");
        const rawClassName = parts.join('.');
        const canonical = resolveAllowedSpelType(rawClassName);
        if (!canonical) {
          throw new Error(
            `Type reference T(${rawClassName}) is disabled by SpEL security policy at position ${tok.pos} (allowed pure utility types: String, Integer, Long, Short, Byte, Double, Float, Boolean, Math, BigDecimal, Objects, UUID, LocalDate, LocalDateTime, StringUtils)`
          );
        }
        return {
          type: 'TypeRef',
          className: canonical,
          raw: `T(${rawClassName})`,
        };
      }
      this.consume();
      return { type: 'Identifier', name: tok.value, raw: tok.value };
    }
    if (tok.kind === 'LPAREN') {
      this.consume();
      const expr = this.parseTernary();
      this.expect('RPAREN', "')'");
      return expr;
    }
    if (tok.kind === 'LBRACE') {
      // SpEL inline list literal: {'a', 'b', 'c'}
      this.consume();
      const elements: AstNode[] = [];
      if (this.peek().kind !== 'RBRACE') {
        elements.push(this.parseTernary());
        while (this.peek().kind === 'COMMA') {
          this.consume();
          elements.push(this.parseTernary());
        }
      }
      this.expect('RBRACE', "'}'");
      return {
        type: 'ListLiteral',
        elements,
        raw: `{${elements.map((e) => e.raw).join(', ')}}`,
      };
    }

    throw new Error(`Unexpected token '${tok.value || tok.kind}' at position ${tok.pos}`);
  }
}

interface EvalEnv {
  root: unknown;
  variables: Record<string, unknown>;
  steps: number;
  captureTrace: boolean;
}

function buildEvalEnv(root: unknown, vars?: SpelEvalVariables, captureTrace = false): EvalEnv {
  const lowerHeaders: Record<string, unknown> = {};
  if (vars?.headers) {
    for (const [k, v] of Object.entries(vars.headers)) {
      lowerHeaders[k.toLowerCase()] = v;
      lowerHeaders[k] = v;
    }
  }
  const safePath = vars?.path ?? {};
  const safeQuery = vars?.query ?? {};
  const operationId = vars?.operationId ?? '';
  const method = vars?.method ?? '';
  const attempt = vars?.attempt ?? 1;

  let effectiveRoot: unknown = root ?? {};
  if (
    effectiveRoot !== null &&
    typeof effectiveRoot === 'object' &&
    !Array.isArray(effectiveRoot) &&
    !(effectiveRoot instanceof Date)
  ) {
    effectiveRoot = {
      __headers: lowerHeaders,
      __path: safePath,
      __query: safeQuery,
      __method: method || 'GET',
      __operationId: operationId,
      __attempt: attempt,
      ...(effectiveRoot as Record<string, unknown>),
    };
  }

  const variables: Record<string, unknown> = {
    root: effectiveRoot,
    this: effectiveRoot,
    path: safePath,
    query: safeQuery,
    headers: lowerHeaders,
    body: vars?.body !== undefined ? vars.body : root,
    operationId,
    method,
    attempt,
    __attempt: attempt,
    uuid: vars?.uuid ?? generateUuid(),
    now: vars?.now ?? new Date().toISOString(),
    ...(vars?.extra ?? {}),
  };

  return {
    root: effectiveRoot,
    variables,
    steps: 0,
    captureTrace,
  };
}

function spelEquals(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || a === undefined) return b === null || b === undefined;
  if (b === null || b === undefined) return false;
  if (typeof a === 'number' && typeof b === 'string' && b.trim() !== '' && !Number.isNaN(Number(b))) {
    return a === Number(b);
  }
  if (typeof b === 'number' && typeof a === 'string' && a.trim() !== '' && !Number.isNaN(Number(a))) {
    return Number(a) === b;
  }
  return false;
}

function toTruthy(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (val === null || val === undefined) return false;
  if (typeof val === 'string') {
    const trimmed = val.trim().toLowerCase();
    if (trimmed === 'false' || trimmed === '') return false;
    return true;
  }
  return Boolean(val);
}

function safeReadProperty(obj: unknown, key: string): unknown {
  if (obj === null || obj === undefined) return undefined;
  if (BLOCKED_PROPS.has(key)) {
    throw new Error(`Access to blocked property '${key}' is forbidden`);
  }
  if (Array.isArray(obj)) {
    if (key === 'length' || key === 'size') return obj.length;
    const idx = Number(key);
    if (Number.isInteger(idx)) return obj[idx];
    return undefined;
  }
  if (typeof obj === 'string') {
    if (key === 'length') return obj.length;
    return undefined;
  }
  if (typeof obj === 'object') {
    const rec = obj as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(rec, key)) {
      return rec[key];
    }
    return undefined;
  }
  return undefined;
}

function invokeSafeMethod(target: unknown, method: string, args: unknown[]): unknown {
  if (BLOCKED_PROPS.has(method)) {
    throw new Error(`Method '${method}' is forbidden by SpEL security policy`);
  }
  if (target === null || target === undefined) {
    throw new Error(`Cannot invoke method '${method}' on null/undefined`);
  }

  // String methods
  if (typeof target === 'string') {
    switch (method) {
      case 'length':
        return target.length;
      case 'isEmpty':
        return target.length === 0;
      case 'isBlank':
        return target.trim().length === 0;
      case 'trim':
      case 'strip':
        return target.trim();
      case 'toUpperCase':
        return target.toUpperCase();
      case 'toLowerCase':
        return target.toLowerCase();
      case 'contains':
        return target.includes(String(args[0] ?? ''));
      case 'startsWith':
        return target.startsWith(String(args[0] ?? ''));
      case 'endsWith':
        return target.endsWith(String(args[0] ?? ''));
      case 'equals':
        return target === String(args[0] ?? '');
      case 'equalsIgnoreCase':
        return target.toLowerCase() === String(args[0] ?? '').toLowerCase();
      case 'matches':
        return new RegExp(`^(?:${String(args[0] ?? '')})$`).test(target);
      case 'substring':
        return args.length >= 2
          ? target.substring(Number(args[0]), Number(args[1]))
          : target.substring(Number(args[0]));
      case 'charAt':
        return target.charAt(Number(args[0]));
      case 'indexOf':
        return args.length >= 2
          ? target.indexOf(String(args[0] ?? ''), Number(args[1]))
          : target.indexOf(String(args[0] ?? ''));
      case 'lastIndexOf':
        return args.length >= 2
          ? target.lastIndexOf(String(args[0] ?? ''), Number(args[1]))
          : target.lastIndexOf(String(args[0] ?? ''));
      case 'replace':
        return target.replaceAll(String(args[0] ?? ''), String(args[1] ?? ''));
      case 'replaceAll':
        return target.replace(new RegExp(String(args[0] ?? ''), 'g'), String(args[1] ?? ''));
      case 'replaceFirst':
        return target.replace(new RegExp(String(args[0] ?? '')), String(args[1] ?? ''));
      case 'split':
        return target.split(new RegExp(String(args[0] ?? '')));
      case 'concat':
        return target + String(args[0] ?? '');
      case 'toString':
        return target;
      default:
        throw new Error(`Unsupported String method '${method}'`);
    }
  }

  // Number methods (Java Integer/Long/Double/BigDecimal interop)
  if (typeof target === 'number') {
    switch (method) {
      case 'intValue':
      case 'longValue':
        return Math.trunc(target);
      case 'doubleValue':
      case 'floatValue':
        return target;
      case 'equals':
        return spelEquals(target, args[0]);
      case 'toString':
        return String(target);
      default:
        throw new Error(`Unsupported Number method '${method}'`);
    }
  }

  // Array / List methods
  if (Array.isArray(target)) {
    switch (method) {
      case 'size':
      case 'length':
        return target.length;
      case 'isEmpty':
        return target.length === 0;
      case 'contains':
        return target.some((item) => spelEquals(item, args[0]));
      case 'get':
        return target[Number(args[0])];
      default:
        throw new Error(`Unsupported List method '${method}'`);
    }
  }

  // Plain object treated as Java Map
  if (typeof target === 'object') {
    const rec = target as Record<string, unknown>;
    switch (method) {
      case 'get':
        return safeReadProperty(rec, String(args[0] ?? ''));
      case 'containsKey':
        return Object.prototype.hasOwnProperty.call(rec, String(args[0] ?? ''));
      case 'isEmpty':
        return Object.keys(rec).length === 0;
      case 'size':
        return Object.keys(rec).length;
      case 'toString':
        return JSON.stringify(rec);
      default:
        throw new Error(`Unsupported Map method '${method}'`);
    }
  }

  if (method === 'toString') {
    return String(target);
  }
  throw new Error(`Unsupported method '${method}' on ${typeof target}`);
}

function evaluateNode(
  node: AstNode,
  env: EvalEnv
): { value: unknown; trace?: SpelExplainNode } {
  env.steps += 1;
  if (env.steps > MAX_EVAL_STEPS) {
    throw new Error(`SpEL evaluation step limit exceeded (${MAX_EVAL_STEPS})`);
  }

  const wrap = (value: unknown, children?: SpelExplainNode[]) => ({
    value,
    trace: env.captureTrace
      ? {
          expression: node.raw,
          nodeType: node.type,
          result: value,
          ...(children && children.length > 0 ? { children } : {}),
        }
      : undefined,
  });

  switch (node.type) {
    case 'Literal':
      return wrap(node.value);

    case 'Variable':
      return wrap(env.variables[node.name]);

    case 'Identifier':
      return wrap(safeReadProperty(env.root, node.name));

    case 'TypeRef':
      return wrap(new SpelTypeHandle(node.className));

    case 'ListLiteral': {
      const results = node.elements.map((el) => evaluateNode(el, env));
      return wrap(
        results.map((r) => r.value),
        results.map((r) => r.trace!).filter(Boolean)
      );
    }

    case 'Unary': {
      const arg = evaluateNode(node.argument, env);
      let val: unknown;
      if (node.op === '!') val = !toTruthy(arg.value);
      else if (node.op === '-') val = -Number(arg.value);
      else val = +Number(arg.value);
      return wrap(val, arg.trace ? [arg.trace] : undefined);
    }

    case 'Elvis': {
      const left = evaluateNode(node.left, env);
      if (left.value !== null && left.value !== undefined && left.value !== '') {
        return wrap(left.value, left.trace ? [left.trace] : undefined);
      }
      const right = evaluateNode(node.right, env);
      return wrap(
        right.value,
        [left.trace, right.trace].filter((t): t is SpelExplainNode => Boolean(t))
      );
    }

    case 'Ternary': {
      const test = evaluateNode(node.test, env);
      const branch = toTruthy(test.value)
        ? evaluateNode(node.consequent, env)
        : evaluateNode(node.alternate, env);
      return wrap(
        branch.value,
        [test.trace, branch.trace].filter((t): t is SpelExplainNode => Boolean(t))
      );
    }

    case 'Property': {
      const obj = evaluateNode(node.object, env);
      if (obj.value instanceof SpelTypeHandle) {
        return wrap(
          readStaticTypeProperty(obj.value.className, node.property),
          obj.trace ? [obj.trace] : undefined
        );
      }
      if (obj.value === null || obj.value === undefined) {
        if (node.safe) return wrap(null, obj.trace ? [obj.trace] : undefined);
        return wrap(undefined, obj.trace ? [obj.trace] : undefined);
      }
      return wrap(
        safeReadProperty(obj.value, node.property),
        obj.trace ? [obj.trace] : undefined
      );
    }

    case 'Index': {
      const obj = evaluateNode(node.object, env);
      const idx = evaluateNode(node.index, env);
      const children = [obj.trace, idx.trace].filter((t): t is SpelExplainNode => Boolean(t));
      if (obj.value === null || obj.value === undefined) {
        return wrap(undefined, children);
      }
      return wrap(safeReadProperty(obj.value, String(idx.value ?? '')), children);
    }

    case 'MethodCall': {
      const obj = evaluateNode(node.object, env);
      if (obj.value instanceof SpelTypeHandle) {
        const evalArgs = node.args.map((a) => evaluateNode(a, env));
        const val = invokeStaticTypeMethod(
          obj.value.className,
          node.method,
          evalArgs.map((a) => a.value)
        );
        const children = [obj.trace, ...evalArgs.map((a) => a.trace)].filter(
          (t): t is SpelExplainNode => Boolean(t)
        );
        return wrap(val, children);
      }
      if (obj.value === null || obj.value === undefined) {
        if (node.safe) return wrap(null, obj.trace ? [obj.trace] : undefined);
        throw new Error(
          `Cannot invoke '${node.method}()' on ${obj.value === null ? 'null' : 'undefined'} — target expression "${node.object.raw}" resolved to ${obj.value === null ? 'null' : 'undefined'}`
        );
      }
      const evalArgs = node.args.map((a) => evaluateNode(a, env));
      let val: unknown;
      try {
        val = invokeSafeMethod(
          obj.value,
          node.method,
          evalArgs.map((a) => a.value)
        );
      } catch (err) {
        const base = err instanceof Error ? err.message : String(err);
        const valPreview =
          typeof obj.value === 'string'
            ? `"${obj.value.length > 32 ? `${obj.value.slice(0, 32)}…` : obj.value}"`
            : String(obj.value);
        throw new Error(`${base} at "${node.raw}" (target value: ${valPreview})`);
      }
      const children = [obj.trace, ...evalArgs.map((a) => a.trace)].filter(
        (t): t is SpelExplainNode => Boolean(t)
      );
      return wrap(val, children);
    }

    case 'Binary': {
      if (node.op === '&&') {
        const left = evaluateNode(node.left, env);
        if (!toTruthy(left.value)) {
          return wrap(false, left.trace ? [left.trace] : undefined);
        }
        const right = evaluateNode(node.right, env);
        return wrap(
          toTruthy(right.value),
          [left.trace, right.trace].filter((t): t is SpelExplainNode => Boolean(t))
        );
      }
      if (node.op === '||') {
        const left = evaluateNode(node.left, env);
        if (toTruthy(left.value)) {
          return wrap(true, left.trace ? [left.trace] : undefined);
        }
        const right = evaluateNode(node.right, env);
        return wrap(
          toTruthy(right.value),
          [left.trace, right.trace].filter((t): t is SpelExplainNode => Boolean(t))
        );
      }

      const left = evaluateNode(node.left, env);
      const right = evaluateNode(node.right, env);
      const children = [left.trace, right.trace].filter((t): t is SpelExplainNode => Boolean(t));

      switch (node.op) {
        case '==':
          return wrap(spelEquals(left.value, right.value), children);
        case '!=':
          return wrap(!spelEquals(left.value, right.value), children);
        case '<':
          return wrap(Number(left.value) < Number(right.value), children);
        case '<=':
          return wrap(Number(left.value) <= Number(right.value), children);
        case '>':
          return wrap(Number(left.value) > Number(right.value), children);
        case '>=':
          return wrap(Number(left.value) >= Number(right.value), children);
        case '+':
          if (typeof left.value === 'string' || typeof right.value === 'string') {
            return wrap(
              `${left.value ?? ''}${right.value ?? ''}`,
              children
            );
          }
          return wrap(Number(left.value) + Number(right.value), children);
        case '-':
          return wrap(Number(left.value) - Number(right.value), children);
        case '*':
          return wrap(Number(left.value) * Number(right.value), children);
        case '/': {
          const denom = Number(right.value);
          if (denom === 0) throw new Error('Division by zero');
          return wrap(Number(left.value) / denom, children);
        }
        case '%': {
          const denom = Number(right.value);
          if (denom === 0) throw new Error('Modulo by zero');
          return wrap(Number(left.value) % denom, children);
        }
        case 'matches': {
          const pattern = String(right.value ?? '');
          const re = new RegExp(`^(?:${pattern})$`);
          return wrap(re.test(String(left.value ?? '')), children);
        }
        case 'instanceof': {
          const tName = String(right.value ?? '');
          if (tName === 'List' || tName === 'Array') {
            return wrap(Array.isArray(left.value), children);
          }
          if (tName === 'Map' || tName === 'Object') {
            return wrap(
              left.value !== null && typeof left.value === 'object' && !Array.isArray(left.value),
              children
            );
          }
          if (tName === 'String') return wrap(typeof left.value === 'string', children);
          if (tName === 'Number') return wrap(typeof left.value === 'number', children);
          return wrap(false, children);
        }
        default:
          throw new Error(`Unsupported binary operator '${node.op}'`);
      }
    }
  }
}

export function formatSpelErrorDetail(
  rawExpression: string,
  err: unknown
): { message: string; normalizedExpression?: string; position?: number } {
  const message = err instanceof Error ? err.message : String(err);
  const trimmed = rawExpression.trim();
  const normalized = normalizeSeataSpel(trimmed);
  const posMatch = /\bat position (\d+)\b/.exec(message);
  const position = posMatch ? Number(posMatch[1]) : undefined;
  return {
    message,
    ...(normalized && normalized !== trimmed ? { normalizedExpression: normalized } : {}),
    ...(position !== undefined && Number.isFinite(position) ? { position } : {}),
  };
}

export function evalSpel(
  expression: string,
  root: unknown,
  vars?: SpelEvalVariables
): unknown {
  const normalized = normalizeSeataSpel(expression);
  if (!normalized) return undefined;
  const tokens = tokenizeSpel(normalized);
  const ast = new SpelParser(tokens).parse();
  const env = buildEvalEnv(root, vars, false);
  return evaluateNode(ast, env).value;
}

export function evalSpelBoolean(
  expression: string,
  root: unknown,
  vars?: SpelEvalVariables
): boolean {
  return toTruthy(evalSpel(expression, root, vars));
}

export function explainSpel(
  expression: string,
  root: unknown,
  vars?: SpelEvalVariables
): { value: unknown; booleanValue: boolean; trace: SpelExplainNode; error?: string } {
  const normalized = normalizeSeataSpel(expression);
  try {
    const tokens = tokenizeSpel(normalized);
    const ast = new SpelParser(tokens).parse();
    const env = buildEvalEnv(root, vars, true);
    const res = evaluateNode(ast, env);
    return {
      value: res.value,
      booleanValue: toTruthy(res.value),
      trace: res.trace ?? {
        expression: normalized,
        nodeType: 'Literal',
        result: res.value,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      value: undefined,
      booleanValue: false,
      error: msg,
      trace: {
        expression: normalized,
        nodeType: 'Error',
        result: undefined,
        error: msg,
      },
    };
  }
}

/**
 * Recursively render `${...}` SpEL template expressions inside strings, arrays, and objects.
 * Supports whole-string `${expr}` preserving typed return value, and embedded `"prefix_${expr}"` string interpolation.
 */
export function renderSpelTemplate(
  template: unknown,
  root: unknown,
  vars?: SpelEvalVariables
): unknown {
  if (typeof template === 'string') {
    if (!template.includes('${')) return template;
    const trimmed = template.trim();
    const wholeMatch = /^\$\{([^}]+)\}$/.exec(trimmed);
    if (wholeMatch && template === trimmed) {
      try {
        const val = evalSpel(wholeMatch[1], root, vars);
        return val === undefined ? '' : val;
      } catch {
        return template;
      }
    }
    return template.replace(/\$\{([^}]+)\}/g, (_m, expr: string) => {
      try {
        const val = evalSpel(expr, root, vars);
        return val === undefined || val === null ? '' : String(val);
      } catch {
        return '';
      }
    });
  }
  if (Array.isArray(template)) {
    return template.map((item) => renderSpelTemplate(item, root, vars));
  }
  if (template !== null && typeof template === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(template as Record<string, unknown>)) {
      out[k] = renderSpelTemplate(v, root, vars);
    }
    return out;
  }
  return template;
}

type SentinelScope = 'body' | 'path' | 'query' | 'headers';

interface SentinelTarget {
  scope: SentinelScope;
  field: string;
}

function extractSentinelTarget(node: AstNode): SentinelTarget | null {
  const resolveScope = (varName: string): SentinelScope | null => {
    if (varName === 'root' || varName === 'body' || varName === 'this') return 'body';
    if (varName === 'path') return 'path';
    if (varName === 'query') return 'query';
    if (varName === 'headers') return 'headers';
    return null;
  };

  if (node.type === 'Index') {
    if (
      node.object.type === 'Variable' &&
      node.index.type === 'Literal' &&
      typeof node.index.value === 'string'
    ) {
      const scope = resolveScope(node.object.name);
      if (scope) return { scope, field: node.index.value };
    }
  }
  if (node.type === 'Property') {
    if (node.object.type === 'Variable') {
      const scope = resolveScope(node.object.name);
      if (scope) return { scope, field: node.property };
    }
  }
  if (node.type === 'Identifier') {
    return { scope: 'body', field: node.name };
  }
  return null;
}

function emptyVariant(): SpelSentinelVariant {
  return { body: {}, path: {}, query: {}, headers: {} };
}

function isVariantNonEmpty(v: SpelSentinelVariant): boolean {
  return (
    Object.keys(v.body).length > 0 ||
    Object.keys(v.path).length > 0 ||
    Object.keys(v.query).length > 0 ||
    Object.keys(v.headers).length > 0
  );
}

function mergeVariants(a: SpelSentinelVariant, b: SpelSentinelVariant): SpelSentinelVariant {
  return {
    body: { ...a.body, ...b.body },
    path: { ...a.path, ...b.path },
    query: { ...a.query, ...b.query },
    headers: { ...a.headers, ...b.headers },
  };
}

function assignSentinel(variant: SpelSentinelVariant, target: SentinelTarget, value: unknown): void {
  if (target.scope === 'body') {
    if (!(target.field in variant.body)) variant.body[target.field] = value;
  } else if (target.scope === 'path') {
    if (!(target.field in variant.path)) variant.path[target.field] = String(value ?? '');
  } else if (target.scope === 'query') {
    if (!(target.field in variant.query)) variant.query[target.field] = String(value ?? '');
  } else if (target.scope === 'headers') {
    if (!(target.field in variant.headers)) variant.headers[target.field] = String(value ?? '');
  }
}

function collectSentinelVariantsFromAst(node: AstNode): SpelSentinelVariant[] {
  if (node.type !== 'Binary') return [];
  if (node.op === '==') {
    const leftTarget = extractSentinelTarget(node.left);
    if (leftTarget && node.right.type === 'Literal') {
      const v = emptyVariant();
      assignSentinel(v, leftTarget, node.right.value);
      return [v];
    }
    const rightTarget = extractSentinelTarget(node.right);
    if (rightTarget && node.left.type === 'Literal') {
      const v = emptyVariant();
      assignSentinel(v, rightTarget, node.left.value);
      return [v];
    }
    return [];
  }
  if (node.op === '&&') {
    const left = collectSentinelVariantsFromAst(node.left);
    const right = collectSentinelVariantsFromAst(node.right);
    if (left.length === 0) return right;
    if (right.length === 0) return left;
    const combined: SpelSentinelVariant[] = [];
    for (const l of left) {
      for (const r of right) {
        combined.push(mergeVariants(l, r));
        if (combined.length >= 16) return combined;
      }
    }
    return combined;
  }
  if (node.op === '||') {
    const left = collectSentinelVariantsFromAst(node.left);
    const right = collectSentinelVariantsFromAst(node.right);
    return [...left, ...right].slice(0, 16);
  }
  return [];
}

/**
 * Validate a SpEL expression statically and extract equality sentinel hints across body, path, query, and headers.
 */
export function inspectSpelRule(rawExpr: string): SpelRuleInspection {
  const trimmed = String(rawExpr ?? '').trim();
  if (!trimmed) {
    return {
      valid: false,
      error: 'Empty SpEL expression',
      isAlwaysTrue: false,
      sentinels: {},
      sentinelVariants: [],
    };
  }
  try {
    const normalized = normalizeSeataSpel(trimmed);
    const tokens = tokenizeSpel(normalized);
    const ast = new SpelParser(tokens).parse();
    const isAlwaysTrue = ast.type === 'Literal' && ast.value === true;
    const rawVariants = isAlwaysTrue ? [] : collectSentinelVariantsFromAst(ast).filter(isVariantNonEmpty);
    const seen = new Set<string>();
    const sentinelVariants: SpelSentinelVariant[] = [];
    for (const v of rawVariants) {
      const key = JSON.stringify(v);
      if (!seen.has(key)) {
        seen.add(key);
        sentinelVariants.push(v);
      }
    }
    const first = sentinelVariants[0];
    const sentinels: Record<string, unknown> = first
      ? {
          ...first.body,
          ...Object.fromEntries(Object.entries(first.path).map(([k, val]) => [`path.${k}`, val])),
          ...Object.fromEntries(Object.entries(first.query).map(([k, val]) => [`query.${k}`, val])),
        }
      : {};
    return { valid: true, isAlwaysTrue, sentinels, sentinelVariants };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : String(err),
      isAlwaysTrue: false,
      sentinels: {},
      sentinelVariants: [],
    };
  }
}

/**
 * Match Seata `$Exception{java.lang.Throwable}` or exception class name against a thrown error.
 */
export function matchesSeataException(ruleKeyOrClass: string, error: Error | string): boolean {
  const errName = typeof error === 'string' ? error : error.name || 'Error';
  const errMsg = typeof error === 'string' ? error : error.message || '';
  const cleaned = ruleKeyOrClass
    .trim()
    .replace(/^\$Exception\{/, '')
    .replace(/\}$/, '')
    .trim();

  if (
    cleaned === 'java.lang.Throwable' ||
    cleaned === 'java.lang.Exception' ||
    cleaned === 'java.lang.RuntimeException' ||
    cleaned === 'Throwable' ||
    cleaned === 'Exception'
  ) {
    return true;
  }
  const shortName = cleaned.split('.').pop() || cleaned;
  return (
    errName === cleaned ||
    errName === shortName ||
    errName.toLowerCase().includes(shortName.toLowerCase()) ||
    errMsg.toLowerCase().includes(shortName.toLowerCase())
  );
}
