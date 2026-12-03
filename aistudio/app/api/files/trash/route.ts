import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { listTrashItems, purgeTrash, restoreTrashItem, SandboxError } from '@/aistudio/lib/files-service';

export const dynamic = 'force-dynamic';

const RestoreSchema = z.object({ id: z.string().min(1) });

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;
  return NextResponse.json({ items: listTrashItems() });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'admin', { auditAction: 'file.trash_restore' });
  if (!auth.ok) return auth.response;

  const parsed = RestoreSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return apiError(400, 'INVALID_ID', '請提供要還原的回收桶項目 ID');

  try {
    const res = restoreTrashItem(parsed.data.id);
    recordAudit({
      actorRole: auth.role,
      clientIp: auth.clientIp,
      action: 'file.trash_restore',
      target: res.restoredPath,
      status: 'ok',
    });
    return NextResponse.json(res);
  } catch (err) {
    if (err instanceof SandboxError) return apiError(err.status, err.code, err.message);
    return apiError(500, 'RESTORE_FAILED', err instanceof Error ? err.message : '還原失敗');
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuth(req, 'admin', { auditAction: 'file.trash_purge' });
  if (!auth.ok) return auth.response;

  const id = req.nextUrl.searchParams.get('id') || undefined;
  const res = purgeTrash(id);
  recordAudit({
    actorRole: auth.role,
    clientIp: auth.clientIp,
    action: 'file.trash_purge',
    target: id || 'all',
    status: 'ok',
    meta: { removed: res.removed },
  });
  return NextResponse.json(res);
}
