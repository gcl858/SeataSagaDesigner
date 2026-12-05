import { parseSpelToExprIR } from './spelToIr';
import type { ExprIR, ScriptStmtIR, TranspiledScriptIR } from './types';

function splitTopLevel(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let quote: string | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && i + 1 < input.length) {
        cur += input[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(') paren += 1;
    else if (ch === ')') paren -= 1;
    else if (ch === '[') bracket += 1;
    else if (ch === ']') bracket -= 1;
    else if (ch === '{') brace += 1;
    else if (ch === '}') brace -= 1;

    if (paren === 0 && bracket === 0 && brace === 0 && input.startsWith(delimiter, i)) {
      parts.push(cur.trim());
      cur = '';
      i += delimiter.length - 1;
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function findTopLevelChar(input: string, target: string): number {
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let quote: string | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') paren += 1;
    else if (ch === ')') paren -= 1;
    else if (ch === '[') bracket += 1;
    else if (ch === ']') bracket -= 1;
    else if (ch === '{') brace += 1;
    else if (ch === '}') brace -= 1;
    else if (paren === 0 && bracket === 0 && brace === 0 && input.startsWith(target, i)) {
      return i;
    }
  }
  return -1;
}

function rewriteLocalVarRefs(expr: ExprIR, localVars: Set<string>): ExprIR {
  switch (expr.kind) {
    case 'context-get':
      if (localVars.has(expr.key)) {
        return { kind: 'var-ref', name: expr.key };
      }
      if (expr.key === 'ctx') {
        return { kind: 'context-root' };
      }
      return expr;
    case 'property':
      return { ...expr, target: rewriteLocalVarRefs(expr.target, localVars) };
    case 'index':
      return {
        ...expr,
        target: rewriteLocalVarRefs(expr.target, localVars),
        index: rewriteLocalVarRefs(expr.index, localVars),
      };
    case 'list':
      return { ...expr, elements: expr.elements.map((e) => rewriteLocalVarRefs(e, localVars)) };
    case 'map':
      return {
        ...expr,
        entries: expr.entries.map((entry) => ({
          key: entry.key,
          value: rewriteLocalVarRefs(entry.value, localVars),
        })),
      };
    case 'unary':
      return { ...expr, operand: rewriteLocalVarRefs(expr.operand, localVars) };
    case 'binary':
      return {
        ...expr,
        left: rewriteLocalVarRefs(expr.left, localVars),
        right: rewriteLocalVarRefs(expr.right, localVars),
      };
    case 'elvis':
      return {
        ...expr,
        primary: rewriteLocalVarRefs(expr.primary, localVars),
        fallback: rewriteLocalVarRefs(expr.fallback, localVars),
      };
    case 'ternary':
      return {
        ...expr,
        condition: rewriteLocalVarRefs(expr.condition, localVars),
        whenTrue: rewriteLocalVarRefs(expr.whenTrue, localVars),
        whenFalse: rewriteLocalVarRefs(expr.whenFalse, localVars),
      };
    case 'instanceof':
      return { ...expr, target: rewriteLocalVarRefs(expr.target, localVars) };
    case 'method-call':
      return {
        ...expr,
        target: rewriteLocalVarRefs(expr.target, localVars),
        args: expr.args.map((a) => rewriteLocalVarRefs(a, localVars)),
      };
    default:
      return expr;
  }
}

function parseGroovyExpr(raw: string, localVars: Set<string>, warnings: string[]): ExprIR {
  const trimmed = raw.trim().replace(/;$/, '').trim();
  if (!trimmed) {
    return { kind: 'literal', valueType: 'null', value: null };
  }

  // Handle Groovy map literal `[ key: value, ... ]`
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const inner = trimmed.slice(1, -1).trim();
    if (inner === ':') {
      return { kind: 'map', entries: [] };
    }
    const items = splitTopLevel(inner, ',');
    const isMap = items.length > 0 && items.every((item) => findTopLevelChar(item, ':') > 0);
    if (isMap) {
      const entries = items.map((item) => {
        const colonIdx = findTopLevelChar(item, ':');
        const rawKey = item.slice(0, colonIdx).trim().replace(/^['"]|['"]$/g, '');
        const rawVal = item.slice(colonIdx + 1).trim();
        return {
          key: rawKey,
          value: parseGroovyExpr(rawVal, localVars, warnings),
        };
      });
      return { kind: 'map', entries };
    }
  }

  // Handle `&&` / `||` compound expressions that may contain `instanceof`
  const andParts = splitTopLevel(trimmed, '&&');
  if (andParts.length > 1) {
    return andParts
      .map((p) => parseGroovyExpr(p, localVars, warnings))
      .reduce((left, right): ExprIR => ({ kind: 'binary', op: '&&', left, right }));
  }

  const orParts = splitTopLevel(trimmed, '||');
  if (orParts.length > 1) {
    return orParts
      .map((p) => parseGroovyExpr(p, localVars, warnings))
      .reduce((left, right): ExprIR => ({ kind: 'binary', op: '||', left, right }));
  }

  // Handle `x instanceof Type`
  const instanceofMatch = trimmed.match(/^(.+?)\s+instanceof\s+([A-Za-z_][A-Za-z0-9_.]*)$/);
  if (instanceofMatch) {
    return {
      kind: 'instanceof',
      target: parseGroovyExpr(instanceofMatch[1], localVars, warnings),
      typeName: instanceofMatch[2],
    };
  }

  // Handle Groovy `?:` Elvis operator at top level
  const elvisIdx = findTopLevelChar(trimmed, '?:');
  if (elvisIdx > 0) {
    return {
      kind: 'elvis',
      primary: parseGroovyExpr(trimmed.slice(0, elvisIdx), localVars, warnings),
      fallback: parseGroovyExpr(trimmed.slice(elvisIdx + 2), localVars, warnings),
    };
  }

  // Handle ternary `cond ? a : b`
  const qIdx = findTopLevelChar(trimmed, '?');
  if (qIdx > 0 && trimmed[qIdx + 1] !== '.' && trimmed[qIdx + 1] !== ':') {
    const rest = trimmed.slice(qIdx + 1);
    const colonIdx = findTopLevelChar(rest, ':');
    if (colonIdx > 0) {
      return {
        kind: 'ternary',
        condition: parseGroovyExpr(trimmed.slice(0, qIdx), localVars, warnings),
        whenTrue: parseGroovyExpr(rest.slice(0, colonIdx), localVars, warnings),
        whenFalse: parseGroovyExpr(rest.slice(colonIdx + 1), localVars, warnings),
      };
    }
  }

  // Handle Groovy cast `expr as int | long | String | boolean | double`
  const asCastMatch = trimmed.match(
    /^(.+?)\s+as\s+(?:int|long|double|boolean|String|Integer|Long|Double|Boolean)$/
  );
  if (asCastMatch) {
    return parseGroovyExpr(asCastMatch[1], localVars, warnings);
  }

  // Handle `(expr)` parenthesized wrapper
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    let depth = 0;
    let wrapsEntire = true;
    for (let i = 0; i < trimmed.length - 1; i++) {
      if (trimmed[i] === '(') depth += 1;
      else if (trimmed[i] === ')') depth -= 1;
      if (depth === 0) {
        wrapsEntire = false;
        break;
      }
    }
    if (wrapsEntire) {
      return parseGroovyExpr(trimmed.slice(1, -1), localVars, warnings);
    }
  }

  // Delegate standard expressions to our SpEL parser (which handles literals, comparisons,
  // unary `!`, safe navigation `?.`, method calls `.isEmpty()`, indexing, etc.)
  const parsed = parseSpelToExprIR(trimmed);
  if (parsed.kind === 'raw-fallback') {
    warnings.push(`Could not parse Groovy expression cleanly: ${trimmed}`);
  }
  return rewriteLocalVarRefs(parsed, localVars);
}

interface LineBlock {
  statements: ScriptStmtIR[];
  nextIdx: number;
}

/**
 * Joins multi-line bracketed expressions (such as multi-line Groovy map literals `[ ... ]`)
 * into single logical statements while preserving block structure (`if (...) { ... }`).
 */
function preprocessGroovyLines(source: string): string[] {
  const rawLines = source.replace(/\r\n/g, '\n').split('\n');
  const logical: string[] = [];
  let buffer = '';
  let bracketDepth = 0;
  let parenDepth = 0;

  const updateDepths = (line: string) => {
    let quote: string | null = null;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quote) {
        if (ch === '\\') i += 1;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === '/' && line[i + 1] === '/') break;
      if (ch === '[') bracketDepth += 1;
      else if (ch === ']') bracketDepth -= 1;
      else if (ch === '(') parenDepth += 1;
      else if (ch === ')') parenDepth -= 1;
    }
  };

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    // Strip inline // comments unless inside quotes
    if (trimmed.startsWith('//')) {
      if (!buffer) logical.push(trimmed);
      continue;
    }

    if (buffer) {
      buffer += ' ' + trimmed;
    } else {
      buffer = trimmed;
    }
    updateDepths(trimmed);

    if (bracketDepth <= 0 && parenDepth <= 0) {
      bracketDepth = 0;
      parenDepth = 0;
      logical.push(buffer);
      buffer = '';
    }
  }
  if (buffer) logical.push(buffer);
  return logical;
}

function parseBlock(
  lines: string[],
  startIdx: number,
  localVars: Set<string>,
  warnings: string[]
): LineBlock {
  const statements: ScriptStmtIR[] = [];
  let i = startIdx;

  while (i < lines.length) {
    const line = lines[i].trim();

    if (line === '}') {
      return { statements, nextIdx: i + 1 };
    }
    if (line.startsWith('} else')) {
      return { statements, nextIdx: i };
    }

    if (line.startsWith('//')) {
      statements.push({ kind: 'comment', text: line.slice(2).trim() });
      i += 1;
      continue;
    }

    // `if (cond) {`
    const ifMatch = line.match(/^if\s*\((.+)\)\s*\{$/);
    if (ifMatch) {
      const condition = parseGroovyExpr(ifMatch[1], localVars, warnings);
      const thenBlock = parseBlock(lines, i + 1, new Set(localVars), warnings);
      i = thenBlock.nextIdx;

      let elseBranch: ScriptStmtIR[] | undefined;
      if (i < lines.length) {
        const nextLine = lines[i].trim();
        const elseIfMatch = nextLine.match(/^\}\s*else\s+if\s*\((.+)\)\s*\{$/);
        const elseMatch = nextLine.match(/^\}\s*else\s*\{$/);
        if (elseIfMatch) {
          // Rewrite `} else if (c) {` as synthetic `if (c) {` in elseBranch
          const syntheticLines = [...lines];
          syntheticLines[i] = `if (${elseIfMatch[1]}) {`;
          const nested = parseBlock(syntheticLines, i, new Set(localVars), warnings);
          elseBranch = nested.statements;
          i = nested.nextIdx;
        } else if (elseMatch) {
          const eb = parseBlock(lines, i + 1, new Set(localVars), warnings);
          elseBranch = eb.statements;
          i = eb.nextIdx;
        }
      }

      statements.push({ kind: 'if', condition, thenBranch: thenBlock.statements, elseBranch });
      continue;
    }

    // `return expr`
    const returnMatch = line.match(/^return(?:\s+(.+?))?;?$/);
    if (returnMatch) {
      statements.push({
        kind: 'return',
        value: returnMatch[1] ? parseGroovyExpr(returnMatch[1], localVars, warnings) : undefined,
      });
      i += 1;
      continue;
    }

    // Variable declaration: `(def|int|long|String|boolean|double|Object|Map|List) name = expr`
    const declMatch = line.match(
      /^(def|int|long|String|boolean|double|Object|Map(?:<[^>]+>)?|List(?:<[^>]+>)?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?);?$/
    );
    if (declMatch) {
      const [, declaredType, name, rhs] = declMatch;
      const initializer = parseGroovyExpr(rhs, localVars, warnings);
      localVars.add(name);
      statements.push({ kind: 'var-decl', declaredType, name, initializer });
      i += 1;
      continue;
    }

    // `mapVar.remove(key)`
    const removeMatch = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\.remove\((.+)\);?$/);
    if (removeMatch) {
      statements.push({
        kind: 'map-remove',
        mapVar: removeMatch[1],
        key: parseGroovyExpr(removeMatch[2], localVars, warnings),
      });
      i += 1;
      continue;
    }

    // `mapVar.put(key, val)`
    const putMatch = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\.put\((.+)\);?$/);
    if (putMatch) {
      const args = splitTopLevel(putMatch[2], ',');
      if (args.length === 2) {
        statements.push({
          kind: 'map-put',
          mapVar: putMatch[1],
          key: parseGroovyExpr(args[0], localVars, warnings),
          value: parseGroovyExpr(args[1], localVars, warnings),
        });
        i += 1;
        continue;
      }
    }

    // Assignment: `name = expr`
    const assignMatch = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?);?$/);
    if (assignMatch) {
      const [, target, rhs] = assignMatch;
      statements.push({
        kind: 'assign',
        target,
        value: parseGroovyExpr(rhs, localVars, warnings),
      });
      i += 1;
      continue;
    }

    // General expression statement
    const expr = parseGroovyExpr(line, localVars, warnings);
    statements.push({ kind: 'expr-stmt', expr });
    i += 1;
  }

  return { statements, nextIdx: i };
}

/**
 * Deterministic Groovy ScriptTask parser for common Seata Saga response assembly scripts.
 * Parses variable declarations, Elvis/ternary, `if / else if / else`, `instanceof`,
 * Groovy map literals (`[k: v]`), `map.remove(...)`, `map.put(...)`, and `return`.
 */
export function parseGroovyScriptToIR(
  scriptContent: string,
  language = 'groovy'
): TranspiledScriptIR {
  const warnings: string[] = [];
  const rawSource = String(scriptContent || '');

  if (!rawSource.trim()) {
    return {
      language,
      rawSource,
      statements: [],
      confidence: 'exact',
      warnings,
    };
  }

  const lines = preprocessGroovyLines(rawSource);
  const localVars = new Set<string>();
  const { statements } = parseBlock(lines, 0, localVars, warnings);

  const hasRawFallback = (stmts: ScriptStmtIR[]): boolean => {
    const checkExpr = (e?: ExprIR): boolean => {
      if (!e) return false;
      if (e.kind === 'raw-fallback') return true;
      switch (e.kind) {
        case 'property':
        case 'instanceof':
          return checkExpr(e.target);
        case 'index':
          return checkExpr(e.target) || checkExpr(e.index);
        case 'list':
          return e.elements.some(checkExpr);
        case 'map':
          return e.entries.some((en) => checkExpr(en.value));
        case 'unary':
          return checkExpr(e.operand);
        case 'binary':
          return checkExpr(e.left) || checkExpr(e.right);
        case 'elvis':
          return checkExpr(e.primary) || checkExpr(e.fallback);
        case 'ternary':
          return checkExpr(e.condition) || checkExpr(e.whenTrue) || checkExpr(e.whenFalse);
        case 'method-call':
          return checkExpr(e.target) || e.args.some(checkExpr);
        default:
          return false;
      }
    };
    return stmts.some((s) => {
      switch (s.kind) {
        case 'var-decl':
          return checkExpr(s.initializer);
        case 'assign':
          return checkExpr(s.value);
        case 'if':
          return checkExpr(s.condition) || hasRawFallback(s.thenBranch) || (s.elseBranch ? hasRawFallback(s.elseBranch) : false);
        case 'map-put':
          return checkExpr(s.key) || checkExpr(s.value);
        case 'map-remove':
          return checkExpr(s.key);
        case 'return':
          return checkExpr(s.value);
        case 'expr-stmt':
          return checkExpr(s.expr);
        default:
          return false;
      }
    });
  };

  const fallbackFound = hasRawFallback(statements);
  const confidence: TranspiledScriptIR['confidence'] =
    warnings.length === 0 && !fallbackFound
      ? 'exact'
      : statements.length > 0
        ? 'partial'
        : 'manual-review';

  return {
    language,
    rawSource,
    statements,
    confidence,
    warnings,
  };
}
