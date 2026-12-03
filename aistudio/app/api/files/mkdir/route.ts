import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { createWorkspaceDir, SandboxError } from '@/aistudio/lib/files-service';

export const dynamic = 'force-dynamic';

const MkdirSchema = z.object({ path: z.string().min(1) });

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'admin', { auditAction: 'file.mkdir' });
  if (!auth.ok) return auth.response;

  const parsed = MkdirSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return apiError(400, 'INVALID_PATH', '請輸入有效的目錄路徑');

  try {
    const res = createWorkspaceDir(parsed.data.path);
    recordAudit({
      actorRole: auth.role,
      clientIp: auth.clientIp,
      action: 'file.mkdir',
      target: res.path,
      status: 'ok',
    });
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    if (err instanceof SandboxError) return apiError(err.status, err.code, err.message);
    return apiError(500, 'MKDIR_FAILED', err instanceof Error ? err.message : '建立目錄失敗');
  }
}
