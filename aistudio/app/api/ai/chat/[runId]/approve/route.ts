import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resolvePendingToolApproval } from '@/aistudio/lib/ai-service';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';

export const dynamic = 'force-dynamic';

const ApproveSchema = z.object({
  callId: z.string().min(1),
  approved: z.boolean(),
  note: z.string().optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  const auth = requireAuth(req, 'admin', { auditAction: 'ai.tool.approve' });
  if (!auth.ok) return auth.response;

  const { runId } = await context.params;
  const parsed = ApproveSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return apiError(400, 'INVALID_APPROVAL', '核准參數不正確');

  const ok = resolvePendingToolApproval(runId, parsed.data.callId, parsed.data.approved, parsed.data.note);
  recordAudit({
    actorRole: auth.role,
    clientIp: auth.clientIp,
    action: 'ai.tool.approve',
    target: `${runId}:${parsed.data.callId}`,
    status: ok ? 'ok' : 'error',
    meta: { approved: parsed.data.approved },
  });

  if (!ok) return apiError(404, 'APPROVAL_EXPIRED', '找不到等待核准的工具請求或已逾時');
  return NextResponse.json({ ok: true });
}
