'use client';

import React from 'react';
import type { GeneratedFile } from '@/lib/projectSim/codegen/ir/types';

type TokenKind =
  | 'plain'
  | 'keyword'
  | 'annotation'
  | 'string'
  | 'comment'
  | 'number'
  | 'type'
  | 'tag'
  | 'key';

interface Token {
  kind: TokenKind;
  text: string;
}

const TOKEN_CLASSES: Record<TokenKind, string> = {
  plain: 'text-slate-800 dark:text-slate-200',
  keyword: 'text-violet-700 dark:text-violet-400 font-medium',
  annotation: 'text-amber-700 dark:text-amber-400',
  string: 'text-emerald-700 dark:text-emerald-400',
  comment: 'text-slate-400 dark:text-slate-500 italic',
  number: 'text-sky-700 dark:text-sky-400',
  type: 'text-blue-700 dark:text-blue-300',
  tag: 'text-blue-700 dark:text-blue-400',
  key: 'text-sky-800 dark:text-sky-300',
};

const JAVA_KEYWORDS = new Set([
  'package', 'import', 'public', 'private', 'protected', 'class', 'interface', 'record', 'enum',
  'extends', 'implements', 'static', 'final', 'void', 'return', 'new', 'if', 'else', 'for',
  'while', 'try', 'catch', 'finally', 'throw', 'throws', 'switch', 'case', 'default', 'break',
  'continue', 'this', 'super', 'instanceof', 'boolean', 'int', 'long', 'double', 'float', 'var',
  'true', 'false', 'null',
]);

const SQL_KEYWORDS = new Set([
  'CREATE', 'TABLE', 'IF', 'NOT', 'EXISTS', 'INDEX', 'ON', 'PRIMARY', 'KEY', 'NULL', 'DEFAULT',
  'VARCHAR', 'INT', 'BIGINT', 'BOOLEAN', 'TEXT', 'TIMESTAMP', 'SELECT', 'FROM', 'WHERE', 'ORDER',
  'BY', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'AND', 'OR', 'AS', 'VIEW',
]);

function tokenizeJavaLine(line: string): Token[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('*/')) {
    return [{ kind: 'comment', text: line }];
  }

  const tokens: Token[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];

    // Inline comment
    if (ch === '/' && line[i + 1] === '/') {
      tokens.push({ kind: 'comment', text: line.slice(i) });
      break;
    }

    // String literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      tokens.push({ kind: 'string', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Annotation
    if (ch === '@' && /[A-Za-z_]/.test(line[i + 1] ?? '')) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_.]/.test(line[j])) j += 1;
      tokens.push({ kind: 'annotation', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Identifier / keyword / PascalCase type
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_]/.test(line[j])) j += 1;
      const word = line.slice(i, j);
      if (JAVA_KEYWORDS.has(word)) {
        tokens.push({ kind: 'keyword', text: word });
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        tokens.push({ kind: 'type', text: word });
      } else {
        tokens.push({ kind: 'plain', text: word });
      }
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[0-9._LlFf]/.test(line[j])) j += 1;
      tokens.push({ kind: 'number', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Punctuation / whitespace
    let j = i + 1;
    while (j < line.length && !/[A-Za-z0-9_@"'/]/.test(line[j])) j += 1;
    tokens.push({ kind: 'plain', text: line.slice(i, j) });
    i = j;
  }

  return tokens;
}

function tokenizeXmlLine(line: string): Token[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('<!--')) {
    return [{ kind: 'comment', text: line }];
  }
  const tokens: Token[] = [];
  const regex = /(<\/?[\w:.-]+|\/?>|[\w:.-]+(?==)|"[^"]*")/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ kind: 'plain', text: line.slice(lastIdx, match.index) });
    }
    const val = match[0];
    if (val.startsWith('<') || val === '>' || val === '/>') {
      tokens.push({ kind: 'tag', text: val });
    } else if (val.startsWith('"')) {
      tokens.push({ kind: 'string', text: val });
    } else {
      tokens.push({ kind: 'key', text: val });
    }
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < line.length) {
    tokens.push({ kind: 'plain', text: line.slice(lastIdx) });
  }
  return tokens;
}

function tokenizeYamlLine(line: string): Token[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('#')) {
    return [{ kind: 'comment', text: line }];
  }
  const keyMatch = line.match(/^(\s*-?\s*)([\w.-]+)(:)(.*)$/);
  if (!keyMatch) {
    return [{ kind: 'plain', text: line }];
  }
  const [, prefix, key, colon, rest] = keyMatch;
  const tokens: Token[] = [];
  if (prefix) tokens.push({ kind: 'plain', text: prefix });
  tokens.push({ kind: 'key', text: key });
  tokens.push({ kind: 'plain', text: colon });
  if (rest) {
    const tRest = rest.trim();
    if (tRest.startsWith('"') || tRest.startsWith("'")) {
      tokens.push({ kind: 'string', text: rest });
    } else if (/^(true|false|null|\d+(\.\d+)?)$/.test(tRest)) {
      tokens.push({ kind: 'number', text: rest });
    } else {
      tokens.push({ kind: 'plain', text: rest });
    }
  }
  return tokens;
}

function tokenizeJsonLine(line: string): Token[] {
  const tokens: Token[] = [];
  const regex = /("(?:\\.|[^"\\])*")(\s*:)?|(\btrue\b|\bfalse\b|\bnull\b|-?\d+(?:\.\d+)?)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ kind: 'plain', text: line.slice(lastIdx, match.index) });
    }
    if (match[1] && match[2]) {
      tokens.push({ kind: 'key', text: match[1] });
      tokens.push({ kind: 'plain', text: match[2] });
    } else if (match[1]) {
      tokens.push({ kind: 'string', text: match[1] });
    } else if (match[3]) {
      tokens.push({ kind: 'number', text: match[3] });
    }
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < line.length) {
    tokens.push({ kind: 'plain', text: line.slice(lastIdx) });
  }
  return tokens;
}

function tokenizeSqlLine(line: string): Token[] {
  if (line.trimStart().startsWith('--')) {
    return [{ kind: 'comment', text: line }];
  }
  const tokens: Token[] = [];
  const regex = /('[^']*'|\b[A-Za-z_][A-Za-z0-9_]*\b|\b\d+\b)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ kind: 'plain', text: line.slice(lastIdx, match.index) });
    }
    const val = match[0];
    if (val.startsWith("'")) {
      tokens.push({ kind: 'string', text: val });
    } else if (/^\d+$/.test(val)) {
      tokens.push({ kind: 'number', text: val });
    } else if (SQL_KEYWORDS.has(val.toUpperCase())) {
      tokens.push({ kind: 'keyword', text: val });
    } else {
      tokens.push({ kind: 'plain', text: val });
    }
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < line.length) {
    tokens.push({ kind: 'plain', text: line.slice(lastIdx) });
  }
  return tokens;
}

function tokenizeShellOrDockerLine(line: string, isDocker: boolean): Token[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('#')) {
    return [{ kind: 'comment', text: line }];
  }
  if (isDocker) {
    const m = line.match(/^(\s*)(FROM|WORKDIR|COPY|RUN|EXPOSE|ENTRYPOINT|CMD|USER|ENV|HEALTHCHECK|ARG)\b(.*)$/);
    if (m) {
      return [
        { kind: 'plain', text: m[1] },
        { kind: 'keyword', text: m[2] },
        { kind: 'plain', text: m[3] },
      ];
    }
  }
  return [{ kind: 'plain', text: line }];
}

function tokenizeLine(line: string, language: GeneratedFile['language']): Token[] {
  if (!line) return [{ kind: 'plain', text: '' }];
  switch (language) {
    case 'java':
    case 'csharp':
      return tokenizeJavaLine(line);
    case 'xml':
      return tokenizeXmlLine(line);
    case 'yaml':
      return tokenizeYamlLine(line);
    case 'json':
      return tokenizeJsonLine(line);
    case 'sql':
      return tokenizeSqlLine(line);
    case 'dockerfile':
      return tokenizeShellOrDockerLine(line, true);
    case 'shell':
      return tokenizeShellOrDockerLine(line, false);
    case 'markdown':
      if (line.startsWith('#')) return [{ kind: 'keyword', text: line }];
      if (line.trimStart().startsWith('```')) return [{ kind: 'comment', text: line }];
      return [{ kind: 'plain', text: line }];
    default:
      return [{ kind: 'plain', text: line }];
  }
}

export function renderHighlightedLine(
  line: string,
  language: GeneratedFile['language']
): React.ReactNode {
  const tokens = tokenizeLine(line, language);
  if (tokens.length === 1 && tokens[0].kind === 'plain') {
    return tokens[0].text;
  }
  return tokens.map((tok, idx) => (
    <span key={idx} className={TOKEN_CLASSES[tok.kind]}>
      {tok.text}
    </span>
  ));
}
