import { NextRequest } from 'next/server';
import { getActiveAiRun, subscribeToAiRun } from '@/aistudio/lib/ai-service';
import { apiError, requireAuth } from '@/aistudio/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;

  const { runId } = await context.params;
  const run = getActiveAiRun(runId);
  if (!run) {
    return apiError(404, 'AI_RUN_NOT_FOUND', `找不到進行中或近期完成的 AI 任務：${runId}`);
  }

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let closed = false;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (heartbeat) {
      clearInterval(heartbeat);
      heartbeat = null;
    }
    unsubscribe?.();
    unsubscribe = null;
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let finished = false;
      const emit = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          cleanup();
        }
        if (event === 'done' || event === 'error') {
          finished = true;
          cleanup();
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      };

      unsubscribe = subscribeToAiRun(runId, emit);
      if (finished || !unsubscribe) {
        cleanup();
        try {
          controller.close();
        } catch {
          // already closed
        }
        return;
      }

      heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': keepalive\n\n'));
        } catch {
          cleanup();
        }
      }, 15_000);

      req.signal.addEventListener('abort', cleanup, { once: true });
    },
    cancel() {
      cleanup();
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
