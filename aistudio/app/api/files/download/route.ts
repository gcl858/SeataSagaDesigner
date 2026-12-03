import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { resolveSandboxPath, SandboxError } from '@/aistudio/lib/files-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer', { allowTicket: true });
  if (!auth.ok) return auth.response;

  const relPath = req.nextUrl.searchParams.get('path') || '';
  if (!relPath) return apiError(400, 'MISSING_PATH', '缺少檔案路徑');

  try {
    const { absPath } = resolveSandboxPath(relPath, { mustExist: true });
    const stat = fs.statSync(absPath);
    if (!stat.isFile()) {
      return apiError(400, 'NOT_FILE', '僅支援下載檔案');
    }
    const filename = path.basename(absPath).replace(/["\r\n]/g, '_');
    const data = fs.readFileSync(absPath);
    const isSvg = filename.toLowerCase().endsWith('.svg');

    const headers: Record<string, string> = {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': String(data.length),
    };
    if (isSvg) {
      headers['Content-Security-Policy'] = 'sandbox';
    }
    return new Response(data, { headers });
  } catch (err) {
    if (err instanceof SandboxError) return apiError(err.status, err.code, err.message);
    return apiError(500, 'DOWNLOAD_FAILED', err instanceof Error ? err.message : '下載檔案失敗');
  }
}
