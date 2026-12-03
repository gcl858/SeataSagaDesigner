import { NextRequest } from 'next/server';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { getRunDetails, subscribeRunStream } from '@/aistudio/lib/runner-service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const details = getRunDetails(id);
  if (!details) {
    return apiError(404, 'RUN_NOT_FOUND', `找不到執行任務：${id}`);
  }

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          // stream closed
        }
      };

      // Replay existing buffered chunks immediately
      send('init', { record: details.record, chunks: details.chunks });

      if (details.record.status !== 'running') {
        send('done', { record: details.record });
        controller.close();
        return;
      }

      unsubscribe = subscribeRunStream(id, (evt) => {
        send(evt.type, evt.data);
        if (evt.type === 'done') {
          if (heartbeat) clearInterval(heartbeat);
          try {
            controller.close();
          } catch {
            // closed
          }
        }
      });

      if (!unsubscribe) {
        const latest = getRunDetails(id);
        send('done', { record: latest?.record ?? details.record });
        controller.close();
        return;
      }

      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          // closed
        }
      }, 15000);

      req.signal.addEventListener('abort', () => {
        if (heartbeat) clearInterval(heartbeat);
        unsubscribe?.();
      });
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat);
      unsubscribe?.();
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
