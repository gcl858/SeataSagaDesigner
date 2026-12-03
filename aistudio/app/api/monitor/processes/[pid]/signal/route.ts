import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { signalProcess } from '@/aistudio/lib/monitor-service';

export const dynamic = 'force-dynamic';

const SignalSchema = z.object({
  signal: z.enum(['SIGINT', 'SIGTERM', 'SIGKILL']).default('SIGTERM'),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ pid: string }> }
) {
  const auth = requireAuth(req, 'admin', { auditAction: 'proc.kill' });
  if (!auth.ok) return auth.response;

  const { pid: rawPid } = await context.params;
  const pid = Number(rawPid);
  if (!Number.isInteger(pid) || pid <= 0) {
    return apiError(400, 'INVALID_PID', '無效的行程 PID');
  }

  let parsed: z.infer<typeof SignalSchema>;
  try {
    parsed = SignalSchema.parse(await req.json().catch(() => ({})));
  } catch {
    return apiError(400, 'INVALID_SIGNAL', '僅支援 SIGINT / SIGTERM / SIGKILL');
  }

  const res = signalProcess(pid, parsed.signal);
  recordAudit({
    actorRole: auth.role,
    clientIp: auth.clientIp,
    action: 'proc.kill',
    target: `pid:${pid}`,
    status: res.ok ? 'ok' : 'denied',
    meta: { signal: parsed.signal, reason: res.reason },
  });

  if (!res.ok) {
    return apiError(403, 'PROTECTED_PROCESS', res.reason || '無法終止該行程');
  }

  return NextResponse.json({ ok: true, pid, signal: parsed.signal });
}
