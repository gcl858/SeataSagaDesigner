import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { isProtectedWritePath, resolveSandboxPath, SandboxError } from '@/aistudio/lib/files-service';
import { writeFileAtomic } from '@/aistudio/lib/storage';

export const dynamic = 'force-dynamic';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB per file

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'admin', { auditAction: 'file.upload' });
  if (!auth.ok) return auth.response;

  try {
    const formData = await req.formData();
    const targetDir = String(formData.get('dir') || '');
    const files = formData.getAll('files');
    if (!files.length) {
      return apiError(400, 'NO_FILES', '未選取任何上傳檔案');
    }

    const uploaded: Array<{ name: string; path: string; size: number }> = [];
    for (const item of files) {
      if (!(item instanceof File)) continue;
      if (item.size > MAX_UPLOAD_BYTES) {
        return apiError(413, 'FILE_TOO_LARGE', `檔案 ${item.name} 超過上限 20 MB`);
      }
      const cleanName = path.basename(item.name);
      const targetRel = targetDir ? `${targetDir}/${cleanName}` : cleanName;
      const resolved = resolveSandboxPath(targetRel);
      if (isProtectedWritePath(resolved.relPath)) {
        return apiError(403, 'PROTECTED_PATH', `禁止上傳至受保護路徑：${resolved.relPath}`);
      }
      const buf = Buffer.from(await item.arrayBuffer());
      writeFileAtomic(resolved.absPath, buf);
      uploaded.push({ name: cleanName, path: resolved.relPath, size: buf.length });
    }

    recordAudit({
      actorRole: auth.role,
      clientIp: auth.clientIp,
      action: 'file.upload',
      target: targetDir || '/',
      status: 'ok',
      meta: { count: uploaded.length },
    });

    return NextResponse.json({ uploaded }, { status: 201 });
  } catch (err) {
    if (err instanceof SandboxError) return apiError(err.status, err.code, err.message);
    return apiError(500, 'UPLOAD_FAILED', err instanceof Error ? err.message : '檔案上傳失敗');
  }
}
