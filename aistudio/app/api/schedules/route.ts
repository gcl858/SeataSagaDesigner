import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { deleteSchedule, listSchedules, upsertSchedule } from '@/aistudio/lib/runner-service';

export const dynamic = 'force-dynamic';

const ScheduleSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  command: z.string().min(1),
  intervalSec: z.number().int().min(15).max(86400),
  enabled: z.boolean(),
});

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;
  return NextResponse.json({ schedules: listSchedules() });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'admin', { auditAction: 'schedule.upsert' });
  if (!auth.ok) return auth.response;
  const parsed = ScheduleSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return apiError(400, 'INVALID_SCHEDULE', '排程參數不完整');

  const task = upsertSchedule(parsed.data);
  recordAudit({
    actorRole: auth.role,
    clientIp: auth.clientIp,
    action: 'schedule.upsert',
    target: task.name,
    status: 'ok',
    meta: { intervalSec: task.intervalSec, enabled: task.enabled },
  });
  return NextResponse.json({ schedule: task });
}

export async function PUT(req: NextRequest) {
  return POST(req);
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuth(req, 'admin', { auditAction: 'schedule.delete' });
  if (!auth.ok) return auth.response;
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return apiError(400, 'MISSING_ID', '缺少排程 ID');
  const ok = deleteSchedule(id);
  if (!ok) return apiError(404, 'NOT_FOUND', '找不到排程項目');
  return NextResponse.json({ ok: true });
}
