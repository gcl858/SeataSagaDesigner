import fs from 'node:fs';
import { NextRequest } from 'next/server';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { SandboxError } from '@/aistudio/lib/files-service';
import { readLogTailLines } from '@/aistudio/lib/tools-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;

  const relPath = req.nextUrl.searchParams.get('path') || '';
  if (!relPath) return apiError(400, 'MISSING_PATH', '缺少日誌檔案路徑');

  let initial: ReturnType<typeof readLogTailLines>;
  try {
    initial = readLogTailLines(relPath, 250);
  } catch (err) {
    if (err instanceof SandboxError) return apiError(err.status, err.code, err.message);
    return apiError(404, 'LOG_UNAVAILABLE', err instanceof Error ? err.message : '無法開啟日誌檔');
  }

  const encoder = new TextEncoder();
  let cursor = initial.size;
  let timer: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          // closed
        }
      };

      send('init', { path: initial.relPath, lines: initial.lines, size: initial.size });

      timer = setInterval(() => {
        try {
          if (!fs.existsSync(initial.absPath)) return;
          const stat = fs.statSync(initial.absPath);
          if (stat.size < cursor) {
            // File rotated/truncated
            cursor = 0;
          }
          if (stat.size > cursor) {
            const deltaLen = Math.min(stat.size - cursor, 64 * 1024);
            const fd = fs.openSync(initial.absPath, 'r');
            try {
              const buf = Buffer.alloc(deltaLen);
              fs.readSync(fd, buf, 0, deltaLen, cursor);
              cursor += deltaLen;
              const newLines = buf
                .toString('utf8')
                .split('\n')
                .filter((l) => l.length > 0);
              if (newLines.length > 0) {
                send('lines', { lines: newLines, size: stat.size });
              }
            } finally {
              fs.closeSync(fd);
            }
          } else {
            controller.enqueue(encoder.encode(': ping\n\n'));
          }
        } catch {
          // ignore transient fs read error
        }
      }, 1200);

      req.signal.addEventListener('abort', () => {
        if (timer) clearInterval(timer);
        try {
          controller.close();
        } catch {
          // closed
        }
      });
    },
    cancel() {
      if (timer) clearInterval(timer);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
