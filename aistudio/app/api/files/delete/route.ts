import { NextRequest, NextResponse } from 'next/server';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { deleteWorkspaceEntry, SandboxError } from '@/aistudio/lib/files-service';

export const dynamic = 'force-dynamic';

export async function DELETE(req: NextRequest) {
  const auth = requireAuth(req, 'admin', { auditAction: 'file.delete' });
  if (!auth.ok) return auth.response;

  const relPath = req.nextUrl.searchParams.get('path') || '';
  const permanent = req.nextUrl.searchParams.get('permanent') === 'true';

  if (!relPath) return apiError(400, 'MISSING_PATH', '請指定要刪除的路徑');

  try {
    const res = deleteWorkspaceEntry(relPath, permanent);
    recordAudit({
      actorRole: auth.role,
      clientIp: auth.clientIp,
      action: permanent ? 'file.delete_permanent' : 'file.trash',
      target: res.deleted,
      status: 'ok',
    });
    return NextResponse.json(res);
  } catch (err) {
    if (err instanceof SandboxError) return apiError(err.status, err.code, err.message);
    return apiError(500, 'DELETE_FAILED', err instanceof Error ? err.message : '刪除失敗');
  }
}
