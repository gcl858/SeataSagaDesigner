import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { getRunnerOverview, startCommandRun } from '@/aistudio/lib/runner-service';

export const dynamic = 'force-dynamic';

const RunPostSchema = z.object({
  command: z.string().min(1, '指令不可為空'),
  displayLabel: z.string().optional(),
  cwd: z.string().optional(),
  env: z.record(z.string(), z.string()).optional(),
  timeoutMs: z.number().int().min(5000).max(1800000).optional(),
  params: z.record(z.string(), z.string()).optional(),
  confirmed: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;
  return NextResponse.json(getRunnerOverview());
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'operator', { auditAction: 'cmd.exec' });
  if (!auth.ok) return auth.response;

  let body: z.infer<typeof RunPostSchema>;
  try {
    body = RunPostSchema.parse(await req.json());
  } catch {
    return apiError(400, 'INVALID_REQUEST', '指令參數格式不正確');
  }

  const res = startCommandRun({
    ...body,
    role: auth.role,
  });

  recordAudit({
    actorRole: auth.role,
    clientIp: auth.clientIp,
    action: 'cmd.exec',
    target: body.command,
    status: res.ok ? 'ok' : 'denied',
    meta: {
      runId: res.record?.id,
      cwd: body.cwd,
      reason: res.reason,
      confirmed: Boolean(body.confirmed),
    },
  });

  if (!res.ok) {
    const status = res.code === 'CONFIRMATION_REQUIRED' ? 428 : res.code === 'MAX_CONCURRENCY' ? 429 : 403;
    return apiError(status, res.code || 'COMMAND_REJECTED', res.reason || '指令遭拒絕', {
      requiresConfirmation: Boolean(res.requiresConfirmation),
    });
  }

  return NextResponse.json({ run: res.record }, { status: 201 });
}
