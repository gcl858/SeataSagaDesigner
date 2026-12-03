import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { createWorkspaceFile, SandboxError } from '@/aistudio/lib/files-service';

export const dynamic = 'force-dynamic';

const TouchSchema = z.object({
  path: z.string().min(1),
  content: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'admin', { auditAction: 'file.touch' });
  if (!auth.ok) return auth.response;

  const parsed = TouchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return apiError(400, 'INVALID_PATH', '請輸入有效的檔案路徑');

  try {
    const res = createWorkspaceFile(parsed.data.path, parsed.data.content ?? '');
    recordAudit({
      actorRole: auth.role,
      clientIp: auth.clientIp,
      action: 'file.touch',
      target: res.path,
      status: 'ok',
    });
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    if (err instanceof SandboxError) return apiError(err.status, err.code, err.message);
    return apiError(500, 'TOUCH_FAILED', err instanceof Error ? err.message : '建立檔案失敗');
  }
}
