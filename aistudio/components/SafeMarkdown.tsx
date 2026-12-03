'use client';

import React, { useState } from 'react';
import { Check, Copy, FileCode2, Terminal } from 'lucide-react';
import { parseInlineTokens, parseMarkdownBlocks } from '@/aistudio/lib/markdown';

interface SafeMarkdownProps {
  content: string;
  onPrefillCommand?: (cmd: string) => void;
  onOpenFilePath?: (path: string, line?: number) => void;
}

const SHELL_LANGS = new Set(['bash', 'sh', 'shell', 'zsh', 'console']);

export function SafeMarkdown({ content, onPrefillCommand, onOpenFilePath }: SafeMarkdownProps) {
  const blocks = parseMarkdownBlocks(content);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const handleCopy = async (code: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1600);
    } catch {
      // ignore clipboard error in restricted contexts
    }
  };

  const renderInline = (text: string) => {
    const tokens = parseInlineTokens(text);
    return tokens.map((tok, idx) => {
      if (tok.type === 'bold') {
        return (
          <strong key={idx} className="font-semibold text-slate-900 dark:text-slate-100">
            {tok.text}
          </strong>
        );
      }
      if (tok.type === 'code') {
        // Detect workspace file reference like "aistudio/lib/auth.ts:42"
        const fileMatch = tok.text.match(/^([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]+)(?::(\d+))?$/);
        if (fileMatch && onOpenFilePath && tok.text.includes('/')) {
          return (
            <button
              key={idx}
              type="button"
              onClick={() => onOpenFilePath(fileMatch[1], fileMatch[2] ? Number(fileMatch[2]) : undefined)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[12px] bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25 transition-colors cursor-pointer"
              title="在檔案管理器開啟此檔案"
            >
              <FileCode2 className="w-3 h-3 shrink-0" />
              {tok.text}
            </button>
          );
        }
        return (
          <code
            key={idx}
            className="rounded px-1.5 py-0.5 font-mono text-[12px] bg-slate-100 text-slate-800 dark:bg-slate-800/90 dark:text-slate-200"
          >
            {tok.text}
          </code>
        );
      }
      if (tok.type === 'link') {
        return (
          <a
            key={idx}
            href={tok.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 dark:text-blue-400 underline underline-offset-2 hover:text-blue-700 dark:hover:text-blue-300"
          >
            {tok.label}
          </a>
        );
      }
      return <React.Fragment key={idx}>{tok.text}</React.Fragment>;
    });
  };

  return (
    <div className="space-y-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300 break-words">
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          const sizes: Record<number, string> = {
            1: 'text-base font-bold text-slate-900 dark:text-slate-100',
            2: 'text-[15px] font-semibold text-slate-900 dark:text-slate-100',
            3: 'text-sm font-semibold text-slate-900 dark:text-slate-100',
            4: 'text-xs font-semibold text-slate-800 dark:text-slate-200',
          };
          return (
            <div key={idx} className={sizes[block.level] || sizes[3]}>
              {renderInline(block.text)}
            </div>
          );
        }

        if (block.type === 'hr') {
          return <hr key={idx} className="border-slate-200 dark:border-slate-800" />;
        }

        if (block.type === 'blockquote') {
          return (
            <blockquote
              key={idx}
              className="rounded-md bg-slate-100/80 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs text-slate-600 dark:text-slate-400"
            >
              {renderInline(block.text)}
            </blockquote>
          );
        }

        if (block.type === 'list') {
          const ListTag = block.ordered ? 'ol' : 'ul';
          return (
            <ListTag
              key={idx}
              className={`space-y-1 pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'} marker:text-slate-400`}
            >
              {block.items.map((item, i) => (
                <li key={i}>{renderInline(item)}</li>
              ))}
            </ListTag>
          );
        }

        if (block.type === 'code') {
          const isShell = SHELL_LANGS.has(block.language);
          const runnableCmd = block.code
            .split('\n')
            .filter((l) => l.trim() && !l.trim().startsWith('#'))
            .join(' && ');

          return (
            <div
              key={idx}
              className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-950 text-slate-100"
            >
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-900 border-b border-slate-800 text-xs text-slate-400">
                <span className="font-mono">{block.language || 'text'}</span>
                <div className="flex items-center gap-1.5">
                  {isShell && onPrefillCommand && runnableCmd && (
                    <button
                      type="button"
                      onClick={() => onPrefillCommand(runnableCmd)}
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-blue-300 hover:bg-blue-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Terminal className="w-3 h-3" />
                      填入指令台
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleCopy(block.code, idx)}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedIdx === idx ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    {copiedIdx === idx ? '已複製' : '複製'}
                  </button>
                </div>
              </div>
              <pre className="p-3 overflow-x-auto font-mono text-xs leading-5 text-slate-100">
                <code>{block.code}</code>
              </pre>
            </div>
          );
        }

        return (
          <p key={idx} className="whitespace-pre-wrap">
            {renderInline(block.text)}
          </p>
        );
      })}
    </div>
  );
}
