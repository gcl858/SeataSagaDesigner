import { ChoiceClauseEvaluation } from './types';
import {
  SpelTypeHandle,
  invokeStaticTypeMethod,
  readStaticTypeProperty,
  resolveAllowedSpelType,
} from './spelJavaTypes';

type TokenKind =
  | 'NUMBER'
  | 'STRING'
  | 'IDENT'
  | 'BRACKET_VAR'
  | 'DOLLAR_ROOT'
  | 'HASH_ROOT'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'LBRACKET'
  | 'RBRACKET'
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

const MULTI_CHAR_OPS = ['==', '!=', '>=', '<=', '&&', '||'] as const;
const SINGLE_CHAR_OPS = new Set(['>', '<', '!', '+', '-', '*', '/', '%']);

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];

    // Whitespace
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // $.#root
    if (input.startsWith('$.#root', i)) {
      tokens.push({ kind: 'DOLLAR_ROOT', value: '$.#root', pos: i });
      i += 7;
      continue;
    }

    // $.[varName]
    if (input.startsWith('$.[', i)) {
      const closeIdx = input.indexOf(']', i + 3);
      if (closeIdx !== -1) {
        const inner = input.slice(i + 3, closeIdx).trim();
        tokens.push({ kind: 'BRACKET_VAR', value: `$.[${inner}]`, pos: i });
        i = closeIdx + 1;
        continue;
      }
    }

    // $.T(...) or $.(...) / $.!... — Seata SpEL expression prefix before type ref or expression
    if (
      input.startsWith('$.', i) &&
      (input.startsWith('$.T(', i) ||
        input[i + 2] === '(' ||
        input[i + 2] === '!' ||
        input[i + 2] === "'" ||
        input[i + 2] === '"')
    ) {
      i += 2;
      continue;
    }

    // $.varName
    if (input.startsWith('$.', i) && /[a-zA-Z_$]/.test(input[i + 2] ?? '')) {
      let j = i + 2;
      while (j < len && /[a-zA-Z0-9_$]/.test(input[j])) j += 1;
      const ident = input.slice(i + 2, j);
      tokens.push({ kind: 'BRACKET_VAR', value: `$.${ident}`, pos: i });
      i = j;
      continue;
    }

    // #root
    if (input.startsWith('#root', i) && !/[a-zA-Z0-9_$]/.test(input[i + 5] ?? '')) {
      tokens.push({ kind: 'HASH_ROOT', value: '#root', pos: i });
      i += 5;
      continue;
    }

    // Safe navigation ?.
    if (input.startsWith('?.', i)) {
      tokens.push({ kind: 'SAFE_DOT', value: '?.', pos: i });
      i += 2;
      continue;
    }

    // Elvis ?:
    if (input.startsWith('?:', i)) {
      tokens.push({ kind: 'ELVIS', value: '?:', pos: i });
      i += 2;
      continue;
    }

    // Multi-char operators
    let matchedMulti = false;
    for (const op of MULTI_CHAR_OPS) {
      if (input.startsWith(op, i)) {
        tokens.push({ kind: 'OP', value: op, pos: i });
        i += op.length;
        matchedMulti = true;
        break;
      }
    }
    if (matchedMulti) continue;

    // Seata bracket variable [varName] when NOT immediately following a value (otherwise it's subscript like #root['status'])
    if (ch === '[') {
      const prev = tokens[tokens.length - 1];
      const isSubscript =
        prev &&
        (prev.kind === 'IDENT' ||
          prev.kind === 'BRACKET_VAR' ||
          prev.kind === 'DOLLAR_ROOT' ||
          prev.kind === 'HASH_ROOT' ||
          prev.kind === 'RPAREN' ||
          prev.kind === 'RBRACKET');

      if (!isSubscript) {
        const closeIdx = input.indexOf(']', i + 1);
        if (closeIdx !== -1) {
          const inner = input.slice(i + 1, closeIdx).trim();
          if (/^[a-zA-Z0-9_.-]+$/.test(inner)) {
            tokens.push({ kind: 'BRACKET_VAR', value: `[${inner}]`, pos: i });
            i = closeIdx + 1;
            continue;
          }
        }
      }
      tokens.push({ kind: 'LBRACKET', value: '[', pos: i });
      i += 1;
      continue;
    }

    if (ch === ']') {
      tokens.push({ kind: 'RBRACKET', value: ']', pos: i });
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ kind: 'LPAREN', value: '(', pos: i });
      i += 1;
      continue;
    }

    if (ch === ')') {
      tokens.push({ kind: 'RPAREN', value: ')', pos: i });
      i += 1;
      continue;
    }

    if (ch === '.') {
      tokens.push({ kind: 'DOT', value: '.', pos: i });
      i += 1;
      continue;
    }

    if (ch === ',') {
      tokens.push({ kind: 'COMMA', value: ',', pos: i });
      i += 1;
      continue;
    }

    if (ch === '?') {
      tokens.push({ kind: 'QUESTION', value: '?', pos: i });
      i += 1;
      continue;
    }

    if (ch === ':') {
      tokens.push({ kind: 'COLON', value: ':', pos: i });
      i += 1;
      continue;
    }

    // String literals ('...' or "...")
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let j = i + 1;
      let str = '';
      while (j < len && input[j] !== quote) {
        if (input[j] === '\\' && j + 1 < len) {
          const next = input[j + 1];
          if (next === 'n') str += '\n';
          else if (next === 't') str += '\t';
          else str += next;
          j += 2;
        } else {
          str += input[j];
          j += 1;
        }
      }
      tokens.push({ kind: 'STRING', value: str, pos: i });
      i = j < len ? j + 1 : len;
      continue;
    }

    // Numeric literals (including leading minus only when unary is handled in parser)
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

    // Single-char operators
    if (SINGLE_CHAR_OPS.has(ch)) {
      tokens.push({ kind: 'OP', value: ch, pos: i });
      i += 1;
      continue;
    }

    // Identifiers & keywords (true, false, null, instanceof, as, and, or, not)
    if (/[a-zA-Z_$]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9_$]/.test(input[j])) j += 1;
      tokens.push({ kind: 'IDENT', value: input.slice(i, j), pos: i });
      i = j;
      continue;
    }

    // Skip any unrecognized symbol safely
    i += 1;
  }

  tokens.push({ kind: 'EOF', value: '', pos: len });
  return tokens;
}

function getPropertySafe(target: unknown, key: unknown): unknown {
  if (target === null || target === undefined) return undefined;
  if (Array.isArray(target) && typeof key === 'number') {
    return target[key];
  }
  if (typeof target === 'object') {
    return (target as Record<string, unknown>)[String(key)];
  }
  return undefined;
}

function isGroovyTruthy(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return false;
  if (value === '' || value === 0 || Number.isNaN(value)) return false;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function isLooseEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if ((left === null || left === undefined) && (right === null || right === undefined)) {
    return true;
  }
  if (left === null || left === undefined || right === null || right === undefined) {
    return false;
  }
  if (typeof left === 'number' && typeof right === 'string' && right.trim() !== '') {
    return left === Number(right);
  }
  if (typeof right === 'number' && typeof left === 'string' && left.trim() !== '') {
    return Number(left) === right;
  }
  if (typeof left === 'boolean' && typeof right === 'string') {
    return String(left) === right;
  }
  if (typeof right === 'boolean' && typeof left === 'string') {
    return left === String(right);
  }
  return false;
}

export interface SpelEvalOptions {
  /** If true, `$.[key]` resolves against `rootValue` first before `context` (used in Seata Output mappings). */
  preferRootForDollar?: boolean;
}

export interface SpelEvalResult {
  value: unknown;
  booleanValue: boolean;
  resolvedOperands: Array<{ token: string; value: unknown }>;
  clauses: ChoiceClauseEvaluation[];
}

class SpelParser {
  private tokens: Token[];
  private idx = 0;
  private context: Record<string, unknown>;
  private rootValue: unknown;
  private preferRootForDollar: boolean;
  private operands: Array<{ token: string; value: unknown }> = [];
  private seenOperandTokens = new Set<string>();

  constructor(
    tokens: Token[],
    context: Record<string, unknown>,
    rootValue: unknown,
    options?: SpelEvalOptions
  ) {
    this.tokens = tokens;
    this.context = context;
    this.rootValue = rootValue;
    this.preferRootForDollar = options?.preferRootForDollar ?? false;
  }

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.idx + offset, this.tokens.length - 1)];
  }

  private consume(): Token {
    const t = this.peek();
    if (this.idx < this.tokens.length - 1) this.idx += 1;
    return t;
  }

  private recordOperand(label: string, value: unknown) {
    const clean = label.trim();
    if (!clean || this.seenOperandTokens.has(clean)) return;
    this.seenOperandTokens.add(clean);
    this.operands.push({ token: clean, value });
  }

  public getOperands(): Array<{ token: string; value: unknown }> {
    return this.operands;
  }

  public parseExpression(): unknown {
    return this.parseTernaryOrElvis();
  }

  private parseTernaryOrElvis(): unknown {
    let val = this.parseOr();
    while (true) {
      if (this.peek().kind === 'ELVIS') {
        this.consume();
        const fallback = this.parseTernaryOrElvis();
        // Groovy/SpEL Elvis: fallback if null, undefined, false, or empty string (note: 0 is falsy in Groovy Elvis ONLY when used on int? Actually in Seata `status: "$.[status] ?: 1"`, if status is 0, Seata/SpEL Elvis checks null/empty, NOT numeric 0! Preserve 0!)
        const isEmptyForElvis =
          val === null || val === undefined || val === '' || val === false;
        val = isEmptyForElvis ? fallback : val;
      } else if (this.peek().kind === 'QUESTION') {
        this.consume();
        const whenTrue = this.parseTernaryOrElvis();
        if (this.peek().kind === 'COLON') {
          this.consume();
        }
        const whenFalse = this.parseTernaryOrElvis();
        val = isGroovyTruthy(val) ? whenTrue : whenFalse;
      } else {
        break;
      }
    }
    return val;
  }

  private parseOr(): unknown {
    let left = this.parseAnd();
    while (
      (this.peek().kind === 'OP' && this.peek().value === '||') ||
      (this.peek().kind === 'IDENT' && this.peek().value.toLowerCase() === 'or')
    ) {
      this.consume();
      const right = this.parseAnd();
      left = Boolean(isGroovyTruthy(left) || isGroovyTruthy(right));
    }
    return left;
  }

  private parseAnd(): unknown {
    let left = this.parseEquality();
    while (
      (this.peek().kind === 'OP' && this.peek().value === '&&') ||
      (this.peek().kind === 'IDENT' && this.peek().value.toLowerCase() === 'and')
    ) {
      this.consume();
      const right = this.parseEquality();
      left = Boolean(isGroovyTruthy(left) && isGroovyTruthy(right));
    }
    return left;
  }

  private parseEquality(): unknown {
    let left = this.parseRelational();
    while (
      this.peek().kind === 'OP' &&
      (this.peek().value === '==' || this.peek().value === '!=')
    ) {
      const op = this.consume().value;
      const right = this.parseRelational();
      left = op === '==' ? isLooseEqual(left, right) : !isLooseEqual(left, right);
    }
    return left;
  }

  private parseRelational(): unknown {
    let left = this.parseAdditive();
    while (true) {
      const tok = this.peek();
      if (
        tok.kind === 'OP' &&
        (tok.value === '>=' ||
          tok.value === '<=' ||
          tok.value === '>' ||
          tok.value === '<')
      ) {
        this.consume();
        const right = this.parseAdditive();
        const ln = Number(left);
        const rn = Number(right);
        if (tok.value === '>=') left = ln >= rn;
        else if (tok.value === '<=') left = ln <= rn;
        else if (tok.value === '>') left = ln > rn;
        else left = ln < rn;
      } else if (tok.kind === 'IDENT' && tok.value === 'instanceof') {
        this.consume();
        const typeTok = this.consume();
        const typeName = typeTok.value.toLowerCase();
        if (typeName === 'list' || typeName === 'arraylist' || typeName === 'collection') {
          left = Array.isArray(left);
        } else if (typeName === 'map' || typeName === 'hashmap') {
          left =
            left !== null && typeof left === 'object' && !Array.isArray(left);
        } else if (typeName === 'string') {
          left = typeof left === 'string';
        } else if (typeName === 'number' || typeName === 'integer' || typeName === 'int') {
          left = typeof left === 'number';
        } else {
          left = false;
        }
      } else {
        break;
      }
    }
    return left;
  }

  private parseAdditive(): unknown {
    let left = this.parseMultiplicative();
    while (
      this.peek().kind === 'OP' &&
      (this.peek().value === '+' || this.peek().value === '-')
    ) {
      const op = this.consume().value;
      const right = this.parseMultiplicative();
      if (op === '+') {
        if (typeof left === 'string' || typeof right === 'string') {
          left = `${left ?? ''}${right ?? ''}`;
        } else {
          left = Number(left) + Number(right);
        }
      } else {
        left = Number(left) - Number(right);
      }
    }
    return left;
  }

  private parseMultiplicative(): unknown {
    let left = this.parseCast();
    while (
      this.peek().kind === 'OP' &&
      (this.peek().value === '*' || this.peek().value === '/' || this.peek().value === '%')
    ) {
      const op = this.consume().value;
      const right = this.parseCast();
      if (op === '*') left = Number(left) * Number(right);
      else if (op === '/') left = Number(left) / Number(right);
      else left = Number(left) % Number(right);
    }
    return left;
  }

  private parseCast(): unknown {
    let val = this.parseUnary();
    while (this.peek().kind === 'IDENT' && this.peek().value === 'as') {
      this.consume();
      const targetType = this.consume().value.toLowerCase();
      if (targetType === 'int' || targetType === 'integer' || targetType === 'long') {
        val = Math.trunc(Number(val));
      } else if (targetType === 'double' || targetType === 'float' || targetType === 'bigdecimal') {
        val = Number(val);
      } else if (targetType === 'string') {
        val = val === null || val === undefined ? '' : String(val);
      } else if (targetType === 'boolean') {
        val = isGroovyTruthy(val);
      }
    }
    return val;
  }

  private parseUnary(): unknown {
    const tok = this.peek();
    if (
      (tok.kind === 'OP' && tok.value === '!') ||
      (tok.kind === 'IDENT' && tok.value.toLowerCase() === 'not')
    ) {
      this.consume();
      return !isGroovyTruthy(this.parseUnary());
    }
    if (tok.kind === 'OP' && tok.value === '-') {
      this.consume();
      return -Number(this.parseUnary());
    }
    return this.parsePostfix();
  }

  private parsePostfix(): unknown {
    const primary = this.parsePrimary();
    let val = primary.value;
    let label = primary.label;
    let isTracked = primary.tracked;

    while (true) {
      const tok = this.peek();
      if (tok.kind === 'DOT' || tok.kind === 'SAFE_DOT') {
        const safe = tok.kind === 'SAFE_DOT';
        this.consume();
        const propTok = this.consume();
        const propName = propTok.value;

        // Method call: .get('k'), ?.get('k'), .isEmpty(), .size(), .contains(...)
        if (this.peek().kind === 'LPAREN') {
          this.consume(); // (
          const args: unknown[] = [];
          const argLabels: string[] = [];
          while (this.peek().kind !== 'RPAREN' && this.peek().kind !== 'EOF') {
            const argTok = this.peek();
            const argVal = this.parseExpression();
            args.push(argVal);
            argLabels.push(
              typeof argVal === 'string'
                ? `'${argVal}'`
                : argTok.kind === 'STRING'
                  ? `'${argTok.value}'`
                  : String(argVal)
            );
            if (this.peek().kind === 'COMMA') {
              this.consume();
            } else {
              break;
            }
          }
          if (this.peek().kind === 'RPAREN') this.consume();

          label += `${safe ? '?.' : '.'}${propName}(${argLabels.join(', ')})`;

          if (val instanceof SpelTypeHandle) {
            try {
              val = invokeStaticTypeMethod(val.className, propName, args);
            } catch {
              val = undefined;
            }
          } else if (val === null || val === undefined) {
            val = undefined;
          } else if (propName === 'get' && args.length >= 1) {
            val = getPropertySafe(val, args[0]);
          } else if (propName === 'isEmpty') {
            if (Array.isArray(val) || typeof val === 'string') {
              val = val.length === 0;
            } else if (typeof val === 'object') {
              val = Object.keys(val as Record<string, unknown>).length === 0;
            } else {
              val = true;
            }
          } else if (propName === 'isBlank' && typeof val === 'string') {
            val = val.trim().length === 0;
          } else if (propName === 'size' || propName === 'length') {
            if (Array.isArray(val) || typeof val === 'string') {
              val = val.length;
            } else if (typeof val === 'object') {
              val = Object.keys(val as Record<string, unknown>).length;
            } else {
              val = 0;
            }
          } else if (propName === 'contains' && args.length >= 1) {
            if (Array.isArray(val)) val = val.includes(args[0]);
            else if (typeof val === 'string') val = val.includes(String(args[0]));
            else val = false;
          } else if (propName === 'containsKey' && args.length >= 1) {
            val =
              typeof val === 'object' &&
              Object.prototype.hasOwnProperty.call(val, String(args[0]));
          } else if (propName === 'substring' && typeof val === 'string') {
            val =
              args.length >= 2
                ? val.substring(Number(args[0]), Number(args[1]))
                : val.substring(Number(args[0]));
          } else if (propName === 'toUpperCase' && typeof val === 'string') {
            val = val.toUpperCase();
          } else if (propName === 'toLowerCase' && typeof val === 'string') {
            val = val.toLowerCase();
          } else if (propName === 'startsWith' && typeof val === 'string') {
            val = val.startsWith(String(args[0] ?? ''));
          } else if (propName === 'endsWith' && typeof val === 'string') {
            val = val.endsWith(String(args[0] ?? ''));
          } else if (propName === 'equals' && typeof val === 'string') {
            val = val === String(args[0] ?? '');
          } else if (propName === 'equalsIgnoreCase' && typeof val === 'string') {
            val = val.toLowerCase() === String(args[0] ?? '').toLowerCase();
          } else if (propName === 'replace' && typeof val === 'string') {
            val = val.replaceAll(String(args[0] ?? ''), String(args[1] ?? ''));
          } else if (propName === 'charAt' && typeof val === 'string') {
            val = val.charAt(Number(args[0]));
          } else if (propName === 'indexOf' && typeof val === 'string') {
            val =
              args.length >= 2
                ? val.indexOf(String(args[0] ?? ''), Number(args[1]))
                : val.indexOf(String(args[0] ?? ''));
          } else if (propName === 'lastIndexOf' && typeof val === 'string') {
            val =
              args.length >= 2
                ? val.lastIndexOf(String(args[0] ?? ''), Number(args[1]))
                : val.lastIndexOf(String(args[0] ?? ''));
          } else if (propName === 'concat' && typeof val === 'string') {
            val = val + String(args[0] ?? '');
          } else if (propName === 'toString') {
            val = String(val);
          } else if ((propName === 'trim' || propName === 'strip') && typeof val === 'string') {
            val = val.trim();
          } else {
            val = undefined;
          }
        } else {
          label += `${safe ? '?.' : '.'}${propName}`;
          if (val instanceof SpelTypeHandle) {
            try {
              val = readStaticTypeProperty(val.className, propName);
            } catch {
              val = undefined;
            }
          } else {
            val = getPropertySafe(val, propName);
          }
        }
        isTracked = true;
      } else if (tok.kind === 'LBRACKET') {
        this.consume(); // [
        const keyVal = this.parseExpression();
        if (this.peek().kind === 'RBRACKET') this.consume();
        label += `[${typeof keyVal === 'string' ? `'${keyVal}'` : String(keyVal)}]`;
        val = getPropertySafe(val, keyVal);
        isTracked = true;
      } else {
        break;
      }
    }

    if (isTracked && label) {
      this.recordOperand(label, val);
    }

    return val;
  }

  private lookupKey(name: string, fromDollar: boolean): unknown {
    if (
      fromDollar &&
      this.preferRootForDollar &&
      this.rootValue !== null &&
      this.rootValue !== undefined &&
      typeof this.rootValue === 'object' &&
      !Array.isArray(this.rootValue)
    ) {
      const rootObj = this.rootValue as Record<string, unknown>;
      if (name in rootObj) {
        return rootObj[name];
      }
    }
    if (name in this.context) {
      return this.context[name];
    }
    if (
      this.rootValue !== null &&
      this.rootValue !== undefined &&
      typeof this.rootValue === 'object' &&
      !Array.isArray(this.rootValue) &&
      name in (this.rootValue as Record<string, unknown>)
    ) {
      return (this.rootValue as Record<string, unknown>)[name];
    }
    return undefined;
  }

  private parsePrimary(): { value: unknown; label: string; tracked: boolean } {
    const tok = this.peek();

    if (tok.kind === 'LPAREN') {
      this.consume();
      const val = this.parseExpression();
      if (this.peek().kind === 'RPAREN') this.consume();
      return { value: val, label: '', tracked: false };
    }

    if (tok.kind === 'DOLLAR_ROOT') {
      this.consume();
      const val = this.rootValue !== undefined ? this.rootValue : this.context;
      return { value: val, label: '$.#root', tracked: true };
    }

    if (tok.kind === 'HASH_ROOT') {
      this.consume();
      const val = this.rootValue !== undefined ? this.rootValue : this.context;
      return { value: val, label: '#root', tracked: true };
    }

    if (tok.kind === 'BRACKET_VAR') {
      this.consume();
      const raw = tok.value;
      const fromDollar = raw.startsWith('$.');
      let key = raw;
      if (raw.startsWith('$.[') && raw.endsWith(']')) {
        key = raw.slice(3, -1);
      } else if (raw.startsWith('$.')) {
        key = raw.slice(2);
      } else if (raw.startsWith('[') && raw.endsWith(']')) {
        key = raw.slice(1, -1);
      }
      const val = this.lookupKey(key, fromDollar);
      return { value: val, label: raw, tracked: true };
    }

    if (tok.kind === 'NUMBER') {
      this.consume();
      return { value: Number(tok.value), label: tok.value, tracked: false };
    }

    if (tok.kind === 'STRING') {
      this.consume();
      return { value: tok.value, label: `'${tok.value}'`, tracked: false };
    }

    if (tok.kind === 'IDENT') {
      if (tok.value === 'T' && this.peek(1).kind === 'LPAREN') {
        this.consume(); // 'T'
        this.consume(); // '('
        const parts: string[] = [];
        if (this.peek().kind === 'IDENT') {
          parts.push(this.consume().value);
          while (this.peek().kind === 'DOT') {
            this.consume();
            if (this.peek().kind === 'IDENT') {
              parts.push(this.consume().value);
            }
          }
        }
        if (this.peek().kind === 'RPAREN') this.consume();
        const rawClassName = parts.join('.');
        const canonical = resolveAllowedSpelType(rawClassName);
        return {
          value: canonical ? new SpelTypeHandle(canonical) : undefined,
          label: `T(${rawClassName})`,
          tracked: false,
        };
      }
      this.consume();
      if (tok.value === 'true') return { value: true, label: 'true', tracked: false };
      if (tok.value === 'false') return { value: false, label: 'false', tracked: false };
      if (tok.value === 'null') return { value: null, label: 'null', tracked: false };
      const val = this.lookupKey(tok.value, false);
      return { value: val, label: tok.value, tracked: true };
    }

    return { value: undefined, label: '', tracked: false };
  }
}

/**
 * Splits a top-level compound boolean expression into human-inspectable atomic clauses
 * so the debugger can show which exact sub-conditions evaluated to true or false.
 */
function splitAtomicClauses(expr: string): string[] {
  const results: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let current = '';

  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < expr.length) {
        current += expr[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') {
      depth += 1;
      current += ch;
      continue;
    }
    if (ch === ')') {
      depth = Math.max(0, depth - 1);
      current += ch;
      continue;
    }
    if (
      depth === 0 &&
      (expr.startsWith('&&', i) || expr.startsWith('||', i))
    ) {
      const piece = current.trim();
      if (piece) results.push(piece);
      current = '';
      i += 1;
      continue;
    }
    current += ch;
  }
  const tail = current.trim();
  if (tail) results.push(tail);

  // Recursively unwrap parenthesized compound sub-clauses (e.g. "([a] == null || [b] == '')")
  const expanded: string[] = [];
  for (const part of results) {
    const unwrapped = stripOuterParens(part);
    if (unwrapped !== part && (unwrapped.includes('&&') || unwrapped.includes('||'))) {
      expanded.push(...splitAtomicClauses(unwrapped));
    } else {
      expanded.push(part);
    }
  }
  return expanded;
}

function stripOuterParens(s: string): string {
  const trimmed = s.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) return trimmed;
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0 && i < trimmed.length - 1) {
        return trimmed; // Outer parens do not wrap the whole expression
      }
    }
  }
  return trimmed.slice(1, -1).trim();
}

export function evaluateSpelExpression(
  expression: string,
  context: Record<string, unknown>,
  rootValue?: unknown,
  options?: SpelEvalOptions
): SpelEvalResult {
  const clean = expression.trim();
  if (!clean) {
    return {
      value: false,
      booleanValue: false,
      resolvedOperands: [],
      clauses: [],
    };
  }

  const tokens = tokenize(clean);
  const parser = new SpelParser(tokens, context, rootValue, options);
  const value = parser.parseExpression();
  const booleanValue = isGroovyTruthy(value);
  const resolvedOperands = parser.getOperands();

  const clauseExprs = splitAtomicClauses(clean);
  const clauses: ChoiceClauseEvaluation[] = clauseExprs.map((clauseExpr) => {
    const cTokens = tokenize(clauseExpr);
    const cParser = new SpelParser(cTokens, context, rootValue, options);
    const cVal = cParser.parseExpression();
    return {
      expression: clauseExpr,
      result: isGroovyTruthy(cVal),
      resolvedOperands: cParser.getOperands(),
    };
  });

  return {
    value,
    booleanValue,
    resolvedOperands,
    clauses,
  };
}

/**
 * Resolves a Seata Input/Output template value (strings with `$.#root`, `$.[key]`, Elvis `?:`,
 * or nested arrays/objects) into a concrete runtime value.
 */
export function resolveSeataTemplateValue(
  template: unknown,
  context: Record<string, unknown>,
  rootValue?: unknown,
  options?: SpelEvalOptions
): unknown {
  if (typeof template === 'string') {
    const trimmed = template.trim();
    if (trimmed === '$.#root' || trimmed === '#root') {
      return rootValue !== undefined ? deepCloneValue(rootValue) : deepCloneValue(context);
    }
    if (
      trimmed.startsWith('$.') ||
      trimmed.startsWith('#root') ||
      /^\[[a-zA-Z0-9_.-]+\]/.test(trimmed)
    ) {
      return deepCloneValue(
        evaluateSpelExpression(trimmed, context, rootValue, options).value
      );
    }
    return template;
  }

  if (Array.isArray(template)) {
    return template.map((item) =>
      resolveSeataTemplateValue(item, context, rootValue, options)
    );
  }

  if (template && typeof template === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(template as Record<string, unknown>)) {
      out[k] = resolveSeataTemplateValue(v, context, rootValue, options);
    }
    return out;
  }

  return template;
}

/**
 * Evaluates a Seata Status matrix key (e.g. `"#root['status'] == 0"`,
 * `"#root['errorType'] == 'TRANSPORT' || #root['errorType'] == 'HTTP_5XX'"`,
 * or `"$Exception{java.lang.Throwable}"`).
 */
export function evaluateStatusRuleKey(
  ruleKey: string,
  rootValue: unknown,
  context: Record<string, unknown>,
  thrownExceptionClass?: string
): boolean {
  const trimmed = ruleKey.trim();
  const exMatch = trimmed.match(/^\$Exception\{([^}]+)\}$/);
  if (exMatch) {
    if (!thrownExceptionClass) return false;
    const expected = exMatch[1].trim();
    return (
      thrownExceptionClass === expected ||
      expected === 'java.lang.Throwable' ||
      expected === 'java.lang.Exception'
    );
  }
  if (thrownExceptionClass) {
    // Non-$Exception rules don't match when an exception was thrown
    return false;
  }
  return evaluateSpelExpression(trimmed, context, rootValue).booleanValue;
}

export function deepCloneValue<T>(val: T): T {
  if (val === null || val === undefined || typeof val !== 'object') {
    return val;
  }
  try {
    return structuredClone(val);
  } catch {
    try {
      return JSON.parse(JSON.stringify(val)) as T;
    } catch {
      return val;
    }
  }
}

/**
 * Safe Groovy-subset evaluator for Seata ScriptTask definitions (zero eval / zero Function).
 * Supports:
 * - Single expression scripts (e.g. `totalAmount <= 50000`, `return true`)
 * - Multi-line scripts with `int`/`String`/`def`/`boolean` declarations, assignments,
 *   `if / else if / else` blocks, map literals `[k: v, nested: [...]]`, `.remove('k')`,
 *   Elvis `?:`, ternary `? :`, `instanceof List`, and `return expr`.
 */
export function evaluateGroovyScriptSafe(
  scriptContent: string,
  initialVars: Record<string, unknown>
): { ok: boolean; value: unknown; error?: string } {
  const cleaned = stripGroovyComments(scriptContent).trim();
  if (!cleaned) {
    return { ok: true, value: true };
  }

  const scope: Record<string, unknown> = deepCloneValue(initialVars);

  // Fast path: single-line expression without control blocks or assignments
  if (
    !cleaned.includes('\n') &&
    !/\b(if|def|int|String|boolean|long|double)\b/.test(cleaned) &&
    !cleaned.includes('{') &&
    !/[^=!<>]=[^=]/.test(cleaned)
  ) {
    const exprOnly = cleaned.replace(/^return\s+/, '').trim();
    const res = evaluateSpelExpression(exprOnly, scope, scope);
    return { ok: true, value: res.value };
  }

  try {
    const stmts = parseGroovyStatements(cleaned);
    const execRes = executeGroovyBlock(stmts, scope);
    return { ok: true, value: execRes.hasReturn ? execRes.returnValue : true };
  } catch (err) {
    return {
      ok: false,
      value: true,
      error: err instanceof Error ? err.message : 'Script evaluation error',
    };
  }
}

function stripGroovyComments(src: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;

  while (i < src.length) {
    const ch = src[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < src.length) {
        out += src[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (src.startsWith('//', i)) {
      while (i < src.length && src[i] !== '\n') i += 1;
      continue;
    }
    if (src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

type GroovyStmt =
  | {
      kind: 'if';
      branches: Array<{ condition: string | null; body: GroovyStmt[] }>;
    }
  | { kind: 'return'; expr: string }
  | { kind: 'assign'; name: string; expr: string }
  | { kind: 'call'; target: string; method: string; argsExpr: string }
  | { kind: 'expr'; expr: string };

function findMatchingDelim(
  src: string,
  openIdx: number,
  openCh: string,
  closeCh: string
): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIdx; i < src.length; i += 1) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === openCh) depth += 1;
    else if (ch === closeCh) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseGroovyStatements(src: string): GroovyStmt[] {
  const stmts: GroovyStmt[] = [];
  let i = 0;
  const len = src.length;

  const skipWs = () => {
    while (i < len && (/\s/.test(src[i]) || src[i] === ';')) i += 1;
  };

  while (i < len) {
    skipWs();
    if (i >= len) break;

    // if (...) { ... } else if (...) { ... } else { ... }
    if (src.startsWith('if', i) && !/[a-zA-Z0-9_$]/.test(src[i + 2] ?? '')) {
      const branches: Array<{ condition: string | null; body: GroovyStmt[] }> = [];
      let parsingBranch = true;

      while (parsingBranch) {
        skipWs();
        if (src.startsWith('if', i) && !/[a-zA-Z0-9_$]/.test(src[i + 2] ?? '')) {
          i += 2;
          skipWs();
          if (src[i] !== '(') break;
          const closeParen = findMatchingDelim(src, i, '(', ')');
          if (closeParen === -1) break;
          const cond = src.slice(i + 1, closeParen).trim();
          i = closeParen + 1;
          skipWs();
          if (src[i] !== '{') break;
          const closeBrace = findMatchingDelim(src, i, '{', '}');
          if (closeBrace === -1) break;
          const bodySrc = src.slice(i + 1, closeBrace);
          branches.push({ condition: cond, body: parseGroovyStatements(bodySrc) });
          i = closeBrace + 1;
        } else {
          break;
        }

        const saved = i;
        skipWs();
        if (src.startsWith('else', i) && !/[a-zA-Z0-9_$]/.test(src[i + 4] ?? '')) {
          i += 4;
          skipWs();
          if (src.startsWith('if', i) && !/[a-zA-Z0-9_$]/.test(src[i + 2] ?? '')) {
            continue;
          }
          if (src[i] === '{') {
            const closeBrace = findMatchingDelim(src, i, '{', '}');
            if (closeBrace !== -1) {
              const bodySrc = src.slice(i + 1, closeBrace);
              branches.push({ condition: null, body: parseGroovyStatements(bodySrc) });
              i = closeBrace + 1;
            }
          }
          parsingBranch = false;
        } else {
          i = saved;
          parsingBranch = false;
        }
      }

      stmts.push({ kind: 'if', branches });
      continue;
    }

    // Read single statement up to newline/semicolon at bracket/paren depth 0
    const start = i;
    let parenDepth = 0;
    let bracketDepth = 0;
    let braceDepth = 0;
    let quote: string | null = null;

    while (i < len) {
      const ch = src[i];
      if (quote) {
        if (ch === '\\') {
          i += 2;
          continue;
        }
        if (ch === quote) quote = null;
        i += 1;
        continue;
      }
      if (ch === "'" || ch === '"') {
        quote = ch;
        i += 1;
        continue;
      }
      if (ch === '(') parenDepth += 1;
      else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
      else if (ch === '[') bracketDepth += 1;
      else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      else if (ch === '{') braceDepth += 1;
      else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
      else if (
        (ch === '\n' || ch === ';') &&
        parenDepth === 0 &&
        bracketDepth === 0 &&
        braceDepth === 0
      ) {
        break;
      }
      i += 1;
    }

    const rawStmt = src.slice(start, i).trim();
    if (!rawStmt) continue;

    if (rawStmt.startsWith('return ') || rawStmt === 'return') {
      stmts.push({ kind: 'return', expr: rawStmt.slice(6).trim() });
      continue;
    }

    // Declaration or assignment: (def|int|String|boolean|long|double|Map|List)? name = expr
    const assignMatch = rawStmt.match(
      /^(?:(?:def|int|Integer|String|boolean|Boolean|long|double|BigDecimal|Map|List)\s+)?([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*([\s\S]+)$/
    );
    if (assignMatch && !assignMatch[2].startsWith('=')) {
      stmts.push({
        kind: 'assign',
        name: assignMatch[1],
        expr: assignMatch[2].trim(),
      });
      continue;
    }

    // Method call statement: resp.remove('message')
    const callMatch = rawStmt.match(
      /^([a-zA-Z_$][a-zA-Z0-9_$]*)\.([a-zA-Z_$][a-zA-Z0-9_$]*)\(([\s\S]*)\)$/
    );
    if (callMatch) {
      stmts.push({
        kind: 'call',
        target: callMatch[1],
        method: callMatch[2],
        argsExpr: callMatch[3].trim(),
      });
      continue;
    }

    stmts.push({ kind: 'expr', expr: rawStmt });
  }

  return stmts;
}

function splitTopLevelCommas(src: string): string[] {
  const parts: string[] = [];
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let quote: string | null = null;
  let current = '';

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < src.length) {
        current += src[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '[') bracketDepth += 1;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === '{') braceDepth += 1;
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    else if (
      ch === ',' &&
      parenDepth === 0 &&
      bracketDepth === 0 &&
      braceDepth === 0
    ) {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function findTopLevelColon(entry: string): number {
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote: string | null = null;
  for (let i = 0; i < entry.length; i += 1) {
    const ch = entry[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '[') bracketDepth += 1;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === ':' && parenDepth === 0 && bracketDepth === 0) {
      // Ignore ?: Elvis
      if (entry[i - 1] === '?') continue;
      return i;
    }
  }
  return -1;
}

function evaluateGroovyExpr(expr: string, scope: Record<string, unknown>): unknown {
  const trimmed = expr.trim();
  if (!trimmed) return undefined;

  // Map or List literal: [...]
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const close = findMatchingDelim(trimmed, 0, '[', ']');
    if (close === trimmed.length - 1) {
      const inner = trimmed.slice(1, -1).trim();
      if (inner === ':') return {};
      if (inner === '') return [];
      const entries = splitTopLevelCommas(inner);
      const isMap = entries.some((e) => findTopLevelColon(e) !== -1);
      if (isMap) {
        const obj: Record<string, unknown> = {};
        for (const entry of entries) {
          const colonIdx = findTopLevelColon(entry);
          if (colonIdx === -1) continue;
          let rawKey = entry.slice(0, colonIdx).trim();
          if (
            (rawKey.startsWith("'") && rawKey.endsWith("'")) ||
            (rawKey.startsWith('"') && rawKey.endsWith('"'))
          ) {
            rawKey = rawKey.slice(1, -1);
          }
          const valExpr = entry.slice(colonIdx + 1).trim();
          obj[rawKey] = evaluateGroovyExpr(valExpr, scope);
        }
        return obj;
      }
      return entries.map((item) => evaluateGroovyExpr(item, scope));
    }
  }

  return evaluateSpelExpression(trimmed, scope, scope).value;
}

function executeGroovyBlock(
  stmts: GroovyStmt[],
  scope: Record<string, unknown>
): { hasReturn: boolean; returnValue: unknown } {
  let lastVal: unknown = undefined;

  for (const stmt of stmts) {
    if (stmt.kind === 'return') {
      return {
        hasReturn: true,
        returnValue: evaluateGroovyExpr(stmt.expr, scope),
      };
    }

    if (stmt.kind === 'assign') {
      const val = evaluateGroovyExpr(stmt.expr, scope);
      scope[stmt.name] = val;
      lastVal = val;
      continue;
    }

    if (stmt.kind === 'call') {
      const target = scope[stmt.target];
      const args = stmt.argsExpr
        ? splitTopLevelCommas(stmt.argsExpr).map((a) => evaluateGroovyExpr(a, scope))
        : [];
      if (target && typeof target === 'object' && !Array.isArray(target)) {
        const map = target as Record<string, unknown>;
        if (stmt.method === 'remove' && args.length >= 1) {
          delete map[String(args[0])];
        } else if (stmt.method === 'put' && args.length >= 2) {
          map[String(args[0])] = args[1];
        }
      }
      continue;
    }

    if (stmt.kind === 'if') {
      for (const branch of stmt.branches) {
        const matches =
          branch.condition === null
            ? true
            : evaluateSpelExpression(branch.condition, scope, scope).booleanValue;
        if (matches) {
          const inner = executeGroovyBlock(branch.body, scope);
          if (inner.hasReturn) return inner;
          break;
        }
      }
      continue;
    }

    if (stmt.kind === 'expr') {
      lastVal = evaluateGroovyExpr(stmt.expr, scope);
    }
  }

  return { hasReturn: false, returnValue: lastVal };
}
