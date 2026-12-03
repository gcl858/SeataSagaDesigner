import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { renameWorkspaceEntry, SandboxError } from '@/aistudio/lib/files-service';

export const dynamic = 'force-dynamic';

const RenameSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
});

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'admin', { auditAction: 'file.rename' });
  if (!auth.ok) return auth.response;

  const parsed = RenameSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return apiError(400, 'INVALID_BODY', '請提供來源與目標路徑');

  try {
    const res = renameWorkspaceEntry(parsed.data.from, parsed.data.to);
    recordAudit({
      actorRole: auth.role,
      clientIp: auth.clientIp,
      action: 'file.rename',
      target: `${res.from} -> ${res.to}`,
      status: 'ok',
    });
    return NextResponse.json(res);
  } catch (err) {
    if (err instanceof SandboxError) return apiError(err.status, err.code, err.message);
    return apiError(500, 'RENAME_FAILED', err instanceof Error ? err.message : '更名或移動失敗');
  }
}
