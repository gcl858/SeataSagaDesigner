import { NextRequest, NextResponse } from 'next/server';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { controlManagedService } from '@/aistudio/lib/monitor-service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ name: string; action: string }> }
) {
  const auth = requireAuth(req, 'operator', { auditAction: 'svc.control' });
  if (!auth.ok) return auth.response;

  const { name, action } = await context.params;
  if (!['start', 'stop', 'restart'].includes(action)) {
    return apiError(400, 'INVALID_ACTION', '僅支援 start / stop / restart 操作');
  }

  const res = await controlManagedService(name, action as 'start' | 'stop' | 'restart');
  recordAudit({
    actorRole: auth.role,
    clientIp: auth.clientIp,
    action: `svc.${action}`,
    target: name,
    status: res.ok ? 'ok' : 'denied',
    meta: { reason: res.reason },
  });

  if (!res.ok) {
    return apiError(403, 'SERVICE_CONTROL_DENIED', res.reason || '無法控制服務');
  }

  return NextResponse.json({ ok: true, service: res.service });
}
