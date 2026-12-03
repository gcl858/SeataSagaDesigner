import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { SandboxError, writeWorkspaceFile } from '@/aistudio/lib/files-service';

export const dynamic = 'force-dynamic';

const WriteSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
  expectedEtag: z.string().optional(),
  force: z.boolean().optional(),
});

export async function PUT(req: NextRequest) {
  const auth = requireAuth(req, 'admin', { auditAction: 'file.write' });
  if (!auth.ok) return auth.response;

  const parsed = WriteSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return apiError(400, 'INVALID_BODY', '寫入檔案參數不正確');
  }

  try {
    const res = writeWorkspaceFile(parsed.data);
    if (!res.ok) {
      return apiError(409, 'FILE_CONFLICT', '檔案在開啟後已被外部修改，請先比對差異再儲存', {
        currentEtag: res.currentEtag,
        mtimeIso: res.mtimeIso,
        serverContent: res.serverContent,
        diff: res.diff,
      });
    }

    recordAudit({
      actorRole: auth.role,
      clientIp: auth.clientIp,
      action: 'file.write',
      target: parsed.data.path,
      status: 'ok',
      meta: { size: res.size, force: Boolean(parsed.data.force) },
    });

    return NextResponse.json(res);
  } catch (err) {
    recordAudit({
      actorRole: auth.role,
      clientIp: auth.clientIp,
      action: 'file.write',
      target: parsed.data.path,
      status: 'denied',
      meta: { reason: err instanceof Error ? err.message : 'error' },
    });
    if (err instanceof SandboxError) {
      return apiError(err.status, err.code, err.message, err.details);
    }
    return apiError(500, 'WRITE_FAILED', err instanceof Error ? err.message : '儲存檔案失敗');
  }
}
