import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { abortCommandRun } from '@/aistudio/lib/runner-service';

export const dynamic = 'force-dynamic';

const AbortSchema = z.object({
  signal: z.enum(['SIGINT', 'SIGTERM', 'SIGKILL']).default('SIGTERM'),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireAuth(req, 'operator', { auditAction: 'cmd.abort' });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const body = AbortSchema.safeParse(await req.json().catch(() => ({})));
  const signal = body.success ? body.data.signal : 'SIGTERM';

  const res = abortCommandRun(id, signal);
  recordAudit({
    actorRole: auth.role,
    clientIp: auth.clientIp,
    action: 'cmd.abort',
    target: id,
    status: res.ok ? 'ok' : 'error',
    meta: { signal },
  });

  if (!res.ok) {
    return apiError(404, 'ABORT_FAILED', res.reason || '無法中止任務');
  }
  return NextResponse.json({ ok: true });
}
