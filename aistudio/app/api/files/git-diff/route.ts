import { NextRequest, NextResponse } from 'next/server';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { getFileGitInfo, SandboxError } from '@/aistudio/lib/files-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;

  const relPath = req.nextUrl.searchParams.get('path') || '';
  if (!relPath) return apiError(400, 'MISSING_PATH', '缺少檔案路徑');

  try {
    const info = await getFileGitInfo(relPath);
    return NextResponse.json(info);
  } catch (err) {
    if (err instanceof SandboxError) return apiError(err.status, err.code, err.message);
    return apiError(500, 'GIT_DIFF_FAILED', err instanceof Error ? err.message : '無法取得 Git 差異');
  }
}
