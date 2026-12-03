import { NextRequest } from 'next/server';
import { z } from 'zod';
import { startBackgroundAiChat, subscribeToAiRun } from '@/aistudio/lib/ai-service';
import { apiError, requireAuth } from '@/aistudio/lib/auth';

export const dynamic = 'force-dynamic';

const ChatRequestSchema = z.object({
  conversationId: z.string().min(1),
  prompt: z.string().min(1, '訊息內容不可為空'),
  profileId: z.string().optional(),
  toolMode: z.enum(['chat_only', 'read_only', 'supervised_agent']).optional(),
  redactionEnabled: z.boolean().optional(),
  sessionApiKey: z.string().optional(),
  systemPromptOverride: z.string().optional(),
  attachments: z
    .array(
      z.object({
        id: z.string(),
        kind: z.enum(['file', 'run', 'log', 'monitor']),
        title: z.string(),
        subtitle: z.string().optional(),
        content: z.string(),
        path: z.string().optional(),
      })
    )
    .optional(),
});

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'viewer', { auditAction: 'ai.chat' });
  if (!auth.ok) return auth.response;

  const parsed = ChatRequestSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return apiError(400, 'INVALID_CHAT_REQUEST', '請輸入有效的對話訊息');
  }

  // Launch AI run detached from this HTTP connection so navigating away or closing the tab will NOT abort it
  const run = startBackgroundAiChat({
    ...parsed.data,
    role: auth.role,
  });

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

      unsubscribe = subscribeToAiRun(run.runId, emit);
      if (finished || !unsubscribe) {
        cleanup();
        try {
          controller.close();
        } catch {
          // already closed
        }
        return;
      }

      // Send periodic SSE comments so proxies & browsers keep the stream open during multi-minute reasoning
      heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': keepalive\n\n'));
        } catch {
          cleanup();
        }
      }, 15_000);

      // Client disconnect only unsubscribes this viewer; background run keeps executing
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
