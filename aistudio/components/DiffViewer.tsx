'use client';

import type { DiffLine } from '@/aistudio/lib/types';

interface DiffViewerProps {
  lines: DiffLine[];
  emptyMessage?: string;
}

export function DiffViewer({ lines, emptyMessage = '檔案內容與基準完全一致，無任何差異。' }: DiffViewerProps) {
  const hasChanges = lines.some((l) => l.type !== 'context');

  if (!lines.length || !hasChanges) {
    return (
      <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 font-mono">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto font-mono text-xs leading-5">
      <table className="w-full border-collapse">
        <tbody>
          {lines.map((line, idx) => {
            const bg =
              line.type === 'add'
                ? 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-200'
                : line.type === 'remove'
                  ? 'bg-red-500/12 text-red-800 dark:text-red-200'
                  : 'text-slate-700 dark:text-slate-300';
            const prefix = line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' ';

            return (
              <tr key={idx} className={bg}>
                <td className="w-10 select-none text-right pr-2 pl-2 text-[11px] text-slate-400 dark:text-slate-500 tabular-nums border-r border-slate-200/70 dark:border-slate-800/80">
                  {line.oldLineNo ?? ''}
                </td>
                <td className="w-10 select-none text-right pr-2 pl-2 text-[11px] text-slate-400 dark:text-slate-500 tabular-nums border-r border-slate-200/70 dark:border-slate-800/80">
                  {line.newLineNo ?? ''}
                </td>
                <td className="w-5 select-none text-center font-semibold">
                  {prefix}
                </td>
                <td className="pr-3 whitespace-pre">{line.text}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
