import { SagaEdge, SagaGraph, SagaNode, SeataEdgeType } from './types';
import { START_NODE_ID } from './serializer';

export interface SourceRange {
  startLine: number; // 1-indexed inclusive
  endLine: number; // 1-indexed inclusive
  label: string;
}

export type SourceLocateTarget =
  | { kind: 'node'; nodeId: string; nodeName: string }
  | {
      kind: 'edge';
      edgeId: string;
      source: string;
      target: string;
      edgeType: SeataEdgeType;
      expression?: string;
    };

export type SourcePaneKind = 'logic' | 'layout' | 'combined';

export type SourceCursorResolution =
  | {
      kind: 'node';
      nodeId: string;
      nodeName: string;
      range: SourceRange;
    }
  | {
      kind: 'edge';
      edgeId: string;
      source: string;
      target: string;
      edgeType: SeataEdgeType;
      range: SourceRange;
    }
  | {
      kind: 'unapplied';
      stateName: string;
      range: SourceRange;
    };

interface StateBlock {
  name: string;
  startLine: number; // 1-indexed inclusive
  endLine: number; // 1-indexed inclusive
  indent: number;
}

interface ParsedArrayItem {
  section: 'Choices' | 'Catch';
  index: number;
  startLine: number; // 1-indexed inclusive
  endLine: number; // 1-indexed inclusive
  nextTarget?: string;
  nextLine?: number;
  expression?: string;
  exceptions: string[];
}

interface StateEdgeHints {
  directNext?: { target: string; line: number };
  compensate?: { target: string; line: number };
  defaultBranch?: { target: string; line: number };
  items: ParsedArrayItem[];
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getIndent(line: string): number {
  const match = line.match(/^(\s*)/);
  return match ? match[1].length : 0;
}

function stripQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function stripYamlInlineComment(raw: string): string {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inDouble) {
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (ch === '#' && !inSingle && !inDouble) {
      if (i === 0 || /\s/.test(raw[i - 1])) {
        return raw.slice(0, i).trim();
      }
    }
  }
  return raw.trim();
}

function parseYamlKeyValue(line: string): { key: string; value: string } | null {
  const cleaned = stripYamlInlineComment(line);
  const trimmed = cleaned.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;

  // Allow optional list prefix "- "
  const content = trimmed.startsWith('- ') ? trimmed.slice(2).trim() : trimmed;
  const match = content.match(
    /^(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^']*)'|([A-Za-z0-9_.\-$]+))\s*:\s*(.*)$/
  );
  if (!match) return null;
  const key = match[1] ?? match[2] ?? match[3] ?? '';
  const value = stripQuotes(match[4] ?? '');
  return { key, value };
}

function countBracesOutsideStrings(line: string): number {
  let delta = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '{') delta += 1;
      else if (ch === '}') delta -= 1;
    }
  }
  return delta;
}

function countBracketsOutsideStrings(line: string): number {
  let delta = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '[') delta += 1;
      else if (ch === ']') delta -= 1;
    }
  }
  return delta;
}

function parseJsonStringProperty(
  line: string
): { key: string; value: string } | null {
  const match = line.match(
    /^\s*"([^"\\]*(?:\\.[^"\\]*)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/
  );
  if (!match) return null;
  return {
    key: match[1],
    value: match[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\'),
  };
}

/**
 * Converts a 0-based character offset in a textarea/document into a 1-indexed line number.
 */
export function getLineNumberAtOffset(
  sourceText: string,
  offset: number
): number {
  if (!sourceText || offset <= 0) return 1;
  const clamped = Math.min(offset, sourceText.length);
  let line = 1;
  for (let i = 0; i < clamped; i += 1) {
    if (sourceText.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

function listJsonStateBlocks(lines: string[]): StateBlock[] {
  let statesLineIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*"States"\s*:\s*\{/.test(lines[i])) {
      statesLineIdx = i;
      break;
    }
  }
  if (statesLineIdx === -1) return [];

  const blocks: StateBlock[] = [];
  let depth = 0;

  for (let i = statesLineIdx; i < lines.length; i += 1) {
    const line = lines[i];
    if (i > statesLineIdx && depth === 1) {
      const keyMatch = line.match(/^\s*"([^"\\]*(?:\\.[^"\\]*)*)"\s*:\s*\{/);
      if (keyMatch) {
        const stateName = keyMatch[1];
        let blockDepth = countBracesOutsideStrings(line);
        let endIdx = i;
        for (let j = i + 1; j < lines.length && blockDepth > 0; j += 1) {
          blockDepth += countBracesOutsideStrings(lines[j]);
          endIdx = j;
        }
        blocks.push({
          name: stateName,
          startLine: i + 1,
          endLine: endIdx + 1,
          indent: getIndent(line),
        });
        i = endIdx;
        continue;
      }
    }
    depth += countBracesOutsideStrings(line);
    if (i > statesLineIdx && depth <= 0) break;
  }

  return blocks;
}

function listYamlStateBlocks(lines: string[]): StateBlock[] {
  let statesIdx = -1;
  let statesIndent = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*States\s*:\s*(#.*)?$/.test(lines[i])) {
      statesIdx = i;
      statesIndent = getIndent(lines[i]);
      break;
    }
  }
  if (statesIdx === -1) return [];

  const blocks: StateBlock[] = [];
  let stateIndent = -1;

  for (let i = statesIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = getIndent(line);
    if (indent <= statesIndent) break;

    if (stateIndent === -1) {
      stateIndent = indent;
    }

    if (indent === stateIndent) {
      const keyMatch = stripYamlInlineComment(line).match(
        /^\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^']*)'|([^:\s#][^:]*?))\s*:\s*(?:\{.*\})?$/
      );
      if (!keyMatch) continue;
      const stateName = (keyMatch[1] ?? keyMatch[2] ?? keyMatch[3] ?? '').trim();
      if (!stateName) continue;

      let endIdx = i;
      for (let j = i + 1; j < lines.length; j += 1) {
        const nextLine = lines[j];
        const nextTrimmed = nextLine.trim();
        if (!nextTrimmed) continue;
        const nextIndent = getIndent(nextLine);
        if (nextTrimmed.startsWith('#')) {
          if (nextIndent <= stateIndent) break;
          endIdx = j;
          continue;
        }
        if (nextIndent <= stateIndent) break;
        endIdx = j;
      }

      blocks.push({
        name: stateName,
        startLine: i + 1,
        endLine: endIdx + 1,
        indent: stateIndent,
      });
      i = endIdx;
    }
  }

  return blocks;
}

function findJsonStateBlock(lines: string[], stateName: string): SourceRange | null {
  const found = listJsonStateBlocks(lines).find((b) => b.name === stateName);
  if (!found) return null;
  return { startLine: found.startLine, endLine: found.endLine, label: found.name };
}

function findYamlStateBlock(lines: string[], stateName: string): SourceRange | null {
  const found = listYamlStateBlocks(lines).find((b) => b.name === stateName);
  if (!found) return null;
  return { startLine: found.startLine, endLine: found.endLine, label: found.name };
}

function parseJsonStateEdgeHints(
  lines: string[],
  startLine: number,
  endLine: number
): StateEdgeHints {
  const hints: StateEdgeHints = { items: [] };
  let braceDepth = 0; // 1 = direct inside state object
  let activeSection: 'Choices' | 'Catch' | null = null;
  let sectionBracketDepth = 0;
  let currentItem: ParsedArrayItem | null = null;
  let currentItemStartBraceDepth = 0;
  let inExceptionsArray = false;
  let exceptionsBracketDepth = 0;
  const sectionCounts: Record<'Choices' | 'Catch', number> = {
    Choices: 0,
    Catch: 0,
  };

  for (let lineNum = startLine; lineNum <= endLine && lineNum <= lines.length; lineNum += 1) {
    const line = lines[lineNum - 1];
    const depthBefore = braceDepth;

    // Detect direct properties on the state object (braceDepth === 1, outside Choices/Catch)
    if (depthBefore === 1 && !activeSection) {
      const prop = parseJsonStringProperty(line);
      if (prop) {
        if (prop.key === 'CompensateState') {
          hints.compensate = { target: prop.value, line: lineNum };
        } else if (prop.key === 'Default') {
          hints.defaultBranch = { target: prop.value, line: lineNum };
        } else if (prop.key === 'Next') {
          hints.directNext = { target: prop.value, line: lineNum };
        }
      } else if (/^\s*"Choices"\s*:\s*\[/.test(line)) {
        activeSection = 'Choices';
        sectionBracketDepth = countBracketsOutsideStrings(line);
      } else if (/^\s*"Catch"\s*:\s*\[/.test(line)) {
        activeSection = 'Catch';
        sectionBracketDepth = countBracketsOutsideStrings(line);
      }
      braceDepth += countBracesOutsideStrings(line);
      if (activeSection && sectionBracketDepth <= 0) {
        activeSection = null;
      }
      continue;
    }

    if (activeSection) {
      // Starting a new item object inside Choices/Catch array
      if (!currentItem && /^\s*\{/.test(line)) {
        const idx = sectionCounts[activeSection];
        sectionCounts[activeSection] += 1;
        currentItem = {
          section: activeSection,
          index: idx,
          startLine: lineNum,
          endLine: lineNum,
          exceptions: [],
        };
        currentItemStartBraceDepth = depthBefore;
      }

      if (currentItem) {
        currentItem.endLine = lineNum;
        const prop = parseJsonStringProperty(line);
        if (prop) {
          if (prop.key === 'Next') {
            currentItem.nextTarget = prop.value;
            currentItem.nextLine = lineNum;
          } else if (prop.key === 'Expression') {
            currentItem.expression = prop.value;
          }
        }

        if (activeSection === 'Catch') {
          if (/^\s*"Exceptions"\s*:\s*\[/.test(line)) {
            inExceptionsArray = true;
            exceptionsBracketDepth = countBracketsOutsideStrings(line);
            const inlineMatches = line.match(/"([^"]+)"/g);
            if (inlineMatches && inlineMatches.length > 1) {
              inlineMatches.slice(1).forEach((m) => {
                currentItem?.exceptions.push(stripQuotes(m));
              });
            }
            if (exceptionsBracketDepth <= 0) {
              inExceptionsArray = false;
            }
          } else if (inExceptionsArray) {
            const exMatch = line.match(/^\s*"([^"]+)"/);
            if (exMatch) {
              currentItem.exceptions.push(exMatch[1]);
            }
            exceptionsBracketDepth += countBracketsOutsideStrings(line);
            if (exceptionsBracketDepth <= 0) {
              inExceptionsArray = false;
            }
          }
        }
      }

      braceDepth += countBracesOutsideStrings(line);
      sectionBracketDepth += countBracketsOutsideStrings(line);

      if (currentItem && braceDepth <= currentItemStartBraceDepth) {
        hints.items.push(currentItem);
        currentItem = null;
        inExceptionsArray = false;
      }

      if (sectionBracketDepth <= 0) {
        if (currentItem) {
          hints.items.push(currentItem);
          currentItem = null;
        }
        activeSection = null;
        inExceptionsArray = false;
      }
      continue;
    }

    braceDepth += countBracesOutsideStrings(line);
  }

  if (currentItem) {
    hints.items.push(currentItem);
  }

  return hints;
}

function parseYamlStateEdgeHints(
  lines: string[],
  startLine: number,
  endLine: number,
  stateIndent: number
): StateEdgeHints {
  const hints: StateEdgeHints = { items: [] };
  let propIndent = -1;
  let activeSection: 'Choices' | 'Catch' | null = null;
  let sectionIndent = -1;
  let itemIndent = -1;
  let currentItem: ParsedArrayItem | null = null;
  let inExceptions = false;
  let exceptionsIndent = -1;
  const sectionCounts: Record<'Choices' | 'Catch', number> = {
    Choices: 0,
    Catch: 0,
  };

  const flushCurrentItem = () => {
    if (currentItem) {
      hints.items.push(currentItem);
      currentItem = null;
      inExceptions = false;
      exceptionsIndent = -1;
    }
  };

  for (let lineNum = startLine + 1; lineNum <= endLine && lineNum <= lines.length; lineNum += 1) {
    const line = lines[lineNum - 1];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = getIndent(line);
    if (indent <= stateIndent) break;

    if (propIndent === -1) {
      propIndent = indent;
    }

    // Leaving Choices/Catch section when returning to direct state property indent
    if (activeSection && indent <= sectionIndent) {
      flushCurrentItem();
      activeSection = null;
      sectionIndent = -1;
      itemIndent = -1;
    }

    if (indent === propIndent && !trimmed.startsWith('-')) {
      const kv = parseYamlKeyValue(line);
      if (!kv) continue;
      if (kv.key === 'CompensateState' && kv.value) {
        hints.compensate = { target: kv.value, line: lineNum };
      } else if (kv.key === 'Default' && kv.value) {
        hints.defaultBranch = { target: kv.value, line: lineNum };
      } else if (kv.key === 'Next' && kv.value) {
        hints.directNext = { target: kv.value, line: lineNum };
      } else if (kv.key === 'Choices') {
        activeSection = 'Choices';
        sectionIndent = indent;
        itemIndent = -1;
      } else if (kv.key === 'Catch') {
        activeSection = 'Catch';
        sectionIndent = indent;
        itemIndent = -1;
      }
      continue;
    }

    if (activeSection) {
      const isListDash = trimmed.startsWith('- ') || trimmed === '-';
      if (isListDash && (itemIndent === -1 || indent === itemIndent)) {
        flushCurrentItem();
        itemIndent = indent;
        const idx = sectionCounts[activeSection];
        sectionCounts[activeSection] += 1;
        currentItem = {
          section: activeSection,
          index: idx,
          startLine: lineNum,
          endLine: lineNum,
          exceptions: [],
        };
        const kv = parseYamlKeyValue(line);
        if (kv) {
          if (kv.key === 'Next' && kv.value) {
            currentItem.nextTarget = kv.value;
            currentItem.nextLine = lineNum;
          } else if (kv.key === 'Expression') {
            currentItem.expression = kv.value;
          } else if (kv.key === 'Exceptions') {
            inExceptions = true;
            exceptionsIndent = indent + 2;
            // Support inline array e.g. Exceptions: [java.lang.Throwable]
            const inlineArr = kv.value.match(/^\[(.*)\]$/);
            if (inlineArr) {
              inlineArr[1]
                .split(',')
                .map((s) => stripQuotes(s))
                .filter(Boolean)
                .forEach((ex) => currentItem?.exceptions.push(ex));
              inExceptions = false;
            }
          }
        }
        continue;
      }

      if (currentItem) {
        currentItem.endLine = lineNum;
        if (inExceptions) {
          if (indent > exceptionsIndent && trimmed.startsWith('-')) {
            const val = stripQuotes(
              stripYamlInlineComment(trimmed.replace(/^-\s*/, ''))
            );
            if (val) currentItem.exceptions.push(val);
            continue;
          }
          if (indent <= exceptionsIndent) {
            inExceptions = false;
          }
        }

        const kv = parseYamlKeyValue(line);
        if (kv) {
          if (kv.key === 'Next' && kv.value) {
            currentItem.nextTarget = kv.value;
            currentItem.nextLine = lineNum;
          } else if (kv.key === 'Expression') {
            currentItem.expression = kv.value;
          } else if (kv.key === 'Exceptions') {
            inExceptions = true;
            exceptionsIndent = indent;
            const inlineArr = kv.value.match(/^\[(.*)\]$/);
            if (inlineArr) {
              inlineArr[1]
                .split(',')
                .map((s) => stripQuotes(s))
                .filter(Boolean)
                .forEach((ex) => currentItem?.exceptions.push(ex));
              inExceptions = false;
            }
          }
        }
      }
    }
  }

  flushCurrentItem();
  return hints;
}

function findLineInRange(
  lines: string[],
  startLine: number,
  endLine: number,
  pattern: RegExp,
  label: string
): SourceRange | null {
  for (let i = startLine - 1; i < endLine && i < lines.length; i += 1) {
    if (pattern.test(lines[i])) {
      return { startLine: i + 1, endLine: i + 1, label };
    }
  }
  return null;
}

function findStartStateLine(
  lines: string[],
  format: 'json' | 'yaml'
): SourceRange | null {
  const regex =
    format === 'json' ? /^\s*"StartState"\s*:/ : /^\s*StartState\s*:/;
  return findLineInRange(lines, 1, lines.length, regex, 'StartState');
}

export function locateSelectionInSource(
  sourceText: string,
  format: 'json' | 'yaml',
  target: SourceLocateTarget
): SourceRange | null {
  if (!sourceText) return null;
  const lines = sourceText.split('\n');

  if (target.kind === 'node') {
    if (target.nodeId === START_NODE_ID || target.nodeName === 'Start') {
      return findStartStateLine(lines, format);
    }
    return format === 'json'
      ? findJsonStateBlock(lines, target.nodeName)
      : findYamlStateBlock(lines, target.nodeName);
  }

  // Edge target
  if (target.source === START_NODE_ID) {
    return findStartStateLine(lines, format);
  }

  const stateBlocks =
    format === 'json'
      ? listJsonStateBlocks(lines)
      : listYamlStateBlocks(lines);
  const stateBlock = stateBlocks.find((b) => b.name === target.source);
  if (!stateBlock) return null;

  const block: SourceRange = {
    startLine: stateBlock.startLine,
    endLine: stateBlock.endLine,
    label: stateBlock.name,
  };

  const hints =
    format === 'json'
      ? parseJsonStateEdgeHints(lines, stateBlock.startLine, stateBlock.endLine)
      : parseYamlStateEdgeHints(
          lines,
          stateBlock.startLine,
          stateBlock.endLine,
          stateBlock.indent
        );

  const edgeLabel = `${target.source} → ${target.target}`;

  if (target.edgeType === 'Compensation') {
    if (hints.compensate && hints.compensate.target === target.target) {
      return {
        startLine: hints.compensate.line,
        endLine: hints.compensate.line,
        label: edgeLabel,
      };
    }
    return block;
  }

  if (target.edgeType === 'Default') {
    if (hints.defaultBranch && hints.defaultBranch.target === target.target) {
      return {
        startLine: hints.defaultBranch.line,
        endLine: hints.defaultBranch.line,
        label: edgeLabel,
      };
    }
    return block;
  }

  if (target.edgeType === 'Transition') {
    if (hints.directNext && hints.directNext.target === target.target) {
      return {
        startLine: hints.directNext.line,
        endLine: hints.directNext.line,
        label: edgeLabel,
      };
    }
    const targetEsc = escapeRegExp(target.target);
    const rx =
      format === 'json'
        ? new RegExp(`"Next"\\s*:\\s*"${targetEsc}"`)
        : new RegExp(`Next\\s*:\\s*['"]?${targetEsc}['"]?`);
    return (
      findLineInRange(lines, block.startLine, block.endLine, rx, edgeLabel) ??
      block
    );
  }

  if (target.edgeType === 'Choice') {
    const choiceItems = hints.items.filter((it) => it.section === 'Choices');
    const exactMatch =
      (target.expression
        ? choiceItems.find(
            (it) =>
              it.nextTarget === target.target &&
              it.expression === target.expression
          )
        : undefined) ??
      choiceItems.find((it) => it.nextTarget === target.target);

    if (exactMatch) {
      return {
        startLine: exactMatch.startLine,
        endLine: exactMatch.endLine,
        label: edgeLabel,
      };
    }
    return block;
  }

  if (target.edgeType === 'Catch') {
    const catchItems = hints.items.filter((it) => it.section === 'Catch');
    const matched = catchItems.find((it) => it.nextTarget === target.target);
    if (matched) {
      return {
        startLine: matched.startLine,
        endLine: matched.endLine,
        label: edgeLabel,
      };
    }
    return block;
  }

  return block;
}

function findJsonTopKeyBlock(lines: string[], keyName: string): SourceRange | null {
  const keyRegex = new RegExp(`^\\s*"${escapeRegExp(keyName)}"\\s*:\\s*\\{`);
  for (let i = 0; i < lines.length; i += 1) {
    if (keyRegex.test(lines[i])) {
      let depth = countBracesOutsideStrings(lines[i]);
      let endIdx = i;
      for (let j = i + 1; j < lines.length && depth > 0; j += 1) {
        depth += countBracesOutsideStrings(lines[j]);
        endIdx = j;
      }
      return {
        startLine: i + 1,
        endLine: endIdx + 1,
        label: keyName,
      };
    }
  }
  return null;
}

function findYamlTopKeyBlock(lines: string[], keyName: string): SourceRange | null {
  const escaped = escapeRegExp(keyName);
  const keyRegex = new RegExp(
    `^\\s*(?:${escaped}|"${escaped}"|'${escaped}')\\s*:\\s*(#.*)?$`
  );
  for (let i = 0; i < lines.length; i += 1) {
    if (keyRegex.test(lines[i])) {
      const keyIndent = getIndent(lines[i]);
      let endIdx = i;
      for (let j = i + 1; j < lines.length; j += 1) {
        const trimmed = lines[j].trim();
        if (!trimmed) continue;
        const indent = getIndent(lines[j]);
        if (trimmed.startsWith('#')) {
          if (indent <= keyIndent) break;
          endIdx = j;
          continue;
        }
        if (indent <= keyIndent) break;
        endIdx = j;
      }
      return {
        startLine: i + 1,
        endLine: endIdx + 1,
        label: keyName,
      };
    }
  }
  return null;
}

/**
 * Locates the corresponding bounds or edge sourceAnchor block inside a standalone
 * Layout Sidecar file (`*.layout.json` / `*.layout.yaml`).
 */
export function locateSelectionInLayoutSource(
  layoutSourceText: string,
  format: 'json' | 'yaml',
  target: SourceLocateTarget
): SourceRange | null {
  if (!layoutSourceText) return null;
  const lines = layoutSourceText.split('\n');

  if (target.kind === 'node') {
    if (target.nodeId === START_NODE_ID || target.nodeName === 'Start') {
      return format === 'json'
        ? findJsonTopKeyBlock(lines, 'Start')
        : findYamlTopKeyBlock(lines, 'Start');
    }
    return format === 'json'
      ? findJsonStateBlock(lines, target.nodeName)
      : findYamlStateBlock(lines, target.nodeName);
  }

  // Edge target: highlight pinned edge anchor inside source state if present, else source state bounds
  if (target.source === START_NODE_ID) {
    return format === 'json'
      ? findJsonTopKeyBlock(lines, 'Start')
      : findYamlTopKeyBlock(lines, 'Start');
  }

  const block =
    format === 'json'
      ? findJsonStateBlock(lines, target.source)
      : findYamlStateBlock(lines, target.source);
  if (!block) return null;

  const targetEsc = escapeRegExp(target.target);
  const edgeLabel = `${target.source} → ${target.target}`;
  const rx =
    format === 'json'
      ? new RegExp(`"${targetEsc}"\\s*:`)
      : new RegExp(`^\\s*(?:${targetEsc}|"${targetEsc}"|'${targetEsc}')\\s*:`);

  return (
    findLineInRange(lines, block.startLine, block.endLine, rx, edgeLabel) ??
    block
  );
}

interface LayoutEdgeEntry {
  targetName: string;
  startLine: number;
  endLine: number;
}

function listLayoutEdgeEntriesInState(
  lines: string[],
  format: 'json' | 'yaml',
  stateBlock: StateBlock
): LayoutEdgeEntry[] {
  const entries: LayoutEdgeEntry[] = [];

  if (format === 'json') {
    let edgesStartIdx = -1;
    for (let i = stateBlock.startLine - 1; i < stateBlock.endLine && i < lines.length; i += 1) {
      if (/^\s*"edges"\s*:\s*\{/.test(lines[i])) {
        edgesStartIdx = i;
        break;
      }
    }
    if (edgesStartIdx === -1) return [];

    let depth = 0;
    for (let i = edgesStartIdx; i < stateBlock.endLine && i < lines.length; i += 1) {
      const line = lines[i];
      if (i > edgesStartIdx && depth === 1) {
        const keyMatch = line.match(/^\s*"([^"\\]*(?:\\.[^"\\]*)*)"\s*:\s*\{/);
        if (keyMatch) {
          const targetName = keyMatch[1];
          let entryDepth = countBracesOutsideStrings(line);
          let endIdx = i;
          for (let j = i + 1; j < stateBlock.endLine && entryDepth > 0; j += 1) {
            entryDepth += countBracesOutsideStrings(lines[j]);
            endIdx = j;
          }
          entries.push({
            targetName,
            startLine: i + 1,
            endLine: endIdx + 1,
          });
          i = endIdx;
          continue;
        }
      }
      depth += countBracesOutsideStrings(line);
      if (i > edgesStartIdx && depth <= 0) break;
    }
    return entries;
  }

  // YAML layout sidecar edges section
  let edgesIdx = -1;
  let edgesIndent = -1;
  for (let i = stateBlock.startLine; i < stateBlock.endLine && i < lines.length; i += 1) {
    if (/^\s*edges\s*:\s*(#.*)?$/.test(lines[i])) {
      edgesIdx = i;
      edgesIndent = getIndent(lines[i]);
      break;
    }
  }
  if (edgesIdx === -1) return [];

  let entryIndent = -1;
  for (let i = edgesIdx + 1; i < stateBlock.endLine && i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = getIndent(line);
    if (indent <= edgesIndent) break;

    if (entryIndent === -1) entryIndent = indent;
    if (indent === entryIndent) {
      const keyMatch = stripYamlInlineComment(line).match(
        /^\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^']*)'|([^:\s#][^:]*?))\s*:\s*$/
      );
      if (!keyMatch) continue;
      const targetName = (keyMatch[1] ?? keyMatch[2] ?? keyMatch[3] ?? '').trim();
      if (!targetName) continue;
      let endIdx = i;
      for (let j = i + 1; j < stateBlock.endLine && j < lines.length; j += 1) {
        const nextTrimmed = lines[j].trim();
        if (!nextTrimmed || nextTrimmed.startsWith('#')) continue;
        if (getIndent(lines[j]) <= entryIndent) break;
        endIdx = j;
      }
      entries.push({
        targetName,
        startLine: i + 1,
        endLine: endIdx + 1,
      });
      i = endIdx;
    }
  }

  return entries;
}

function findMatchingNode(
  nodes: SagaNode[],
  stateName: string
): SagaNode | undefined {
  return nodes.find((n) => n.name === stateName || n.id === stateName);
}

function findMatchingEdge(
  edges: SagaEdge[],
  source: string,
  edgeType: SeataEdgeType,
  target?: string,
  expression?: string,
  itemIndex?: number,
  exceptions?: string[]
): SagaEdge | undefined {
  const sameSourceAndType = edges.filter(
    (e) => e.source === source && e.type === edgeType
  );
  if (sameSourceAndType.length === 0) return undefined;

  if (edgeType === 'Choice') {
    if (target && expression !== undefined) {
      const exact = sameSourceAndType.find(
        (e) => e.target === target && (e.expression ?? '') === expression
      );
      if (exact) return exact;
    }
    if (target) {
      const byTarget = sameSourceAndType.find((e) => e.target === target);
      if (byTarget) return byTarget;
    }
    if (itemIndex !== undefined && sameSourceAndType[itemIndex]) {
      return sameSourceAndType[itemIndex];
    }
    return undefined;
  }

  if (edgeType === 'Catch') {
    if (target && exceptions && exceptions.length > 0) {
      const exactByExceptions = sameSourceAndType.find(
        (e) =>
          e.target === target &&
          Array.isArray(e.exceptions) &&
          exceptions.some((ex) => e.exceptions?.includes(ex))
      );
      if (exactByExceptions) return exactByExceptions;
    }
    if (target) {
      const byTarget = sameSourceAndType.find((e) => e.target === target);
      if (byTarget) return byTarget;
    }
    if (itemIndex !== undefined && sameSourceAndType[itemIndex]) {
      return sameSourceAndType[itemIndex];
    }
    return undefined;
  }

  if (target) {
    return sameSourceAndType.find((e) => e.target === target);
  }
  return sameSourceAndType[0];
}

/**
 * Reverse locator: resolves a 1-indexed cursor line in the JSON/YAML editor
 * (logic, combined, or layout sidecar) back to the corresponding SagaNode or SagaEdge.
 */
export function resolveSourceCursorToSelection(
  sourceText: string,
  format: 'json' | 'yaml',
  paneKind: SourcePaneKind,
  lineNumber: number,
  graph: Pick<SagaGraph, 'nodes' | 'edges'>
): SourceCursorResolution | null {
  if (!sourceText || lineNumber < 1) return null;
  const lines = sourceText.split('\n');
  if (lineNumber > lines.length) return null;

  // 1. Standalone Layout Sidecar (`*.layout.json` / `*.layout.yaml`)
  if (paneKind === 'layout') {
    const startBlock =
      format === 'json'
        ? findJsonTopKeyBlock(lines, 'Start')
        : findYamlTopKeyBlock(lines, 'Start');
    if (
      startBlock &&
      lineNumber >= startBlock.startLine &&
      lineNumber <= startBlock.endLine
    ) {
      const startNode = graph.nodes.find(
        (n) => n.id === START_NODE_ID || n.type === 'StartState'
      );
      if (startNode) {
        return {
          kind: 'node',
          nodeId: startNode.id,
          nodeName: startNode.name,
          range: startBlock,
        };
      }
    }

    const blocks =
      format === 'json'
        ? listJsonStateBlocks(lines)
        : listYamlStateBlocks(lines);
    const activeBlock = blocks.find(
      (b) => lineNumber >= b.startLine && lineNumber <= b.endLine
    );
    if (!activeBlock) return null;

    // Check if cursor is on a pinned edge anchor entry under `edges:`
    const layoutEdges = listLayoutEdgeEntriesInState(lines, format, activeBlock);
    const matchedLayoutEdge = layoutEdges.find(
      (e) => lineNumber >= e.startLine && lineNumber <= e.endLine
    );
    if (matchedLayoutEdge) {
      const edge =
        graph.edges.find(
          (e) =>
            e.source === activeBlock.name &&
            e.target === matchedLayoutEdge.targetName &&
            e.type === 'Catch'
        ) ??
        graph.edges.find(
          (e) =>
            e.source === activeBlock.name &&
            e.target === matchedLayoutEdge.targetName
        );
      if (edge) {
        return {
          kind: 'edge',
          edgeId: edge.id,
          source: edge.source,
          target: edge.target,
          edgeType: edge.type,
          range: {
            startLine: matchedLayoutEdge.startLine,
            endLine: matchedLayoutEdge.endLine,
            label: `${edge.source} → ${edge.target}`,
          },
        };
      }
    }

    const node = findMatchingNode(graph.nodes, activeBlock.name);
    const range: SourceRange = {
      startLine: activeBlock.startLine,
      endLine: activeBlock.endLine,
      label: activeBlock.name,
    };
    if (!node) {
      return { kind: 'unapplied', stateName: activeBlock.name, range };
    }
    return {
      kind: 'node',
      nodeId: node.id,
      nodeName: node.name,
      range,
    };
  }

  // 2. Logic or Combined State Machine Definition
  const startLineRange = findStartStateLine(lines, format);
  if (
    startLineRange &&
    lineNumber >= startLineRange.startLine &&
    lineNumber <= startLineRange.endLine
  ) {
    const startNode = graph.nodes.find(
      (n) => n.id === START_NODE_ID || n.type === 'StartState'
    );
    if (startNode) {
      return {
        kind: 'node',
        nodeId: startNode.id,
        nodeName: startNode.name,
        range: startLineRange,
      };
    }
  }

  const blocks =
    format === 'json'
      ? listJsonStateBlocks(lines)
      : listYamlStateBlocks(lines);
  const activeBlock = blocks.find(
    (b) => lineNumber >= b.startLine && lineNumber <= b.endLine
  );
  if (!activeBlock) return null;

  const stateRange: SourceRange = {
    startLine: activeBlock.startLine,
    endLine: activeBlock.endLine,
    label: activeBlock.name,
  };

  const stateNode = findMatchingNode(graph.nodes, activeBlock.name);
  if (!stateNode) {
    return {
      kind: 'unapplied',
      stateName: activeBlock.name,
      range: stateRange,
    };
  }

  // Fine-grained edge resolution inside the state block
  const hints =
    format === 'json'
      ? parseJsonStateEdgeHints(
          lines,
          activeBlock.startLine,
          activeBlock.endLine
        )
      : parseYamlStateEdgeHints(
          lines,
          activeBlock.startLine,
          activeBlock.endLine,
          activeBlock.indent
        );

  if (hints.compensate && hints.compensate.line === lineNumber) {
    const edge = findMatchingEdge(
      graph.edges,
      stateNode.id,
      'Compensation',
      hints.compensate.target
    );
    if (edge) {
      return {
        kind: 'edge',
        edgeId: edge.id,
        source: edge.source,
        target: edge.target,
        edgeType: edge.type,
        range: {
          startLine: lineNumber,
          endLine: lineNumber,
          label: `${edge.source} → ${edge.target}`,
        },
      };
    }
  }

  if (hints.defaultBranch && hints.defaultBranch.line === lineNumber) {
    const edge = findMatchingEdge(
      graph.edges,
      stateNode.id,
      'Default',
      hints.defaultBranch.target
    );
    if (edge) {
      return {
        kind: 'edge',
        edgeId: edge.id,
        source: edge.source,
        target: edge.target,
        edgeType: edge.type,
        range: {
          startLine: lineNumber,
          endLine: lineNumber,
          label: `${edge.source} → ${edge.target}`,
        },
      };
    }
  }

  if (hints.directNext && hints.directNext.line === lineNumber) {
    const edge = findMatchingEdge(
      graph.edges,
      stateNode.id,
      'Transition',
      hints.directNext.target
    );
    if (edge) {
      return {
        kind: 'edge',
        edgeId: edge.id,
        source: edge.source,
        target: edge.target,
        edgeType: edge.type,
        range: {
          startLine: lineNumber,
          endLine: lineNumber,
          label: `${edge.source} → ${edge.target}`,
        },
      };
    }
  }

  const matchedItem = hints.items.find(
    (it) => lineNumber >= it.startLine && lineNumber <= it.endLine
  );
  if (matchedItem) {
    const edgeType: SeataEdgeType =
      matchedItem.section === 'Choices' ? 'Choice' : 'Catch';
    const edge = findMatchingEdge(
      graph.edges,
      stateNode.id,
      edgeType,
      matchedItem.nextTarget,
      matchedItem.expression,
      matchedItem.index,
      matchedItem.exceptions
    );
    if (edge) {
      return {
        kind: 'edge',
        edgeId: edge.id,
        source: edge.source,
        target: edge.target,
        edgeType: edge.type,
        range: {
          startLine: matchedItem.startLine,
          endLine: matchedItem.endLine,
          label: `${edge.source} → ${edge.target}`,
        },
      };
    }
  }

  // Default: resolve to the enclosing state node
  return {
    kind: 'node',
    nodeId: stateNode.id,
    nodeName: stateNode.name,
    range: stateRange,
  };
}

export interface ViewportBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Computes whether and where the canvas viewport should pan to bring a target
 * bounding box comfortably into view.
 * - If `forceCenter` is false and the target already fits inside the padded safe area,
 *   returns `shouldPan: false` so the camera stays rock-steady.
 * - Otherwise centers the target smoothly inside the viewport.
 */
export function computeSmartPanForBounds(params: {
  bounds: ViewportBounds;
  viewportWidth: number;
  viewportHeight: number;
  currentPan: { x: number; y: number };
  zoom: number;
  forceCenter?: boolean;
  padding?: number;
}): { shouldPan: boolean; targetPan: { x: number; y: number } } {
  const {
    bounds,
    viewportWidth,
    viewportHeight,
    currentPan,
    zoom,
    forceCenter = false,
    padding = 72,
  } = params;

  if (viewportWidth <= 0 || viewportHeight <= 0 || zoom <= 0) {
    return { shouldPan: false, targetPan: currentPan };
  }

  const safePadX = Math.min(padding, Math.round(viewportWidth * 0.18));
  const safePadY = Math.min(padding, Math.round(viewportHeight * 0.18));

  const screenLeft = bounds.minX * zoom + currentPan.x;
  const screenRight = bounds.maxX * zoom + currentPan.x;
  const screenTop = bounds.minY * zoom + currentPan.y;
  const screenBottom = bounds.maxY * zoom + currentPan.y;

  const isComfortablyVisible =
    screenLeft >= safePadX &&
    screenRight <= viewportWidth - safePadX &&
    screenTop >= safePadY &&
    screenBottom <= viewportHeight - safePadY;

  if (!forceCenter && isComfortablyVisible) {
    return { shouldPan: false, targetPan: currentPan };
  }

  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const targetPan = {
    x: Math.round(viewportWidth / 2 - centerX * zoom),
    y: Math.round(viewportHeight / 2 - centerY * zoom),
  };

  if (Math.hypot(targetPan.x - currentPan.x, targetPan.y - currentPan.y) < 4) {
    return { shouldPan: false, targetPan: currentPan };
  }

  return { shouldPan: true, targetPan };
}
