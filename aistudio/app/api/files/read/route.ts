import { NextRequest, NextResponse } from 'next/server';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { readWorkspaceFile, SandboxError } from '@/aistudio/lib/files-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;

  const relPath = req.nextUrl.searchParams.get('path') || '';
  const offset = Number(req.nextUrl.searchParams.get('offset') || 0);
  const length = req.nextUrl.searchParams.get('length') ? Number(req.nextUrl.searchParams.get('length')) : undefined;

  try {
    const file = await readWorkspaceFile(relPath, { offset, length });
    return NextResponse.json(file);
  } catch (err) {
    if (err instanceof SandboxError) {
      return apiError(err.status, err.code, err.message, err.details);
    }
    return apiError(500, 'READ_FAILED', err instanceof Error ? err.message : '無法讀取檔案');
  }
}
