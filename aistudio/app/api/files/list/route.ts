import { NextRequest, NextResponse } from 'next/server';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { listDirectory, SandboxError } from '@/aistudio/lib/files-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;

  const relPath = req.nextUrl.searchParams.get('path') || '';
  const showHidden = req.nextUrl.searchParams.get('hidden') !== '0';
  const showIgnored = req.nextUrl.searchParams.get('ignored') !== '0';

  try {
    const result = await listDirectory(relPath, { showHidden, showIgnored });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof SandboxError) {
      return apiError(err.status, err.code, err.message, err.details);
    }
    return apiError(500, 'LIST_FAILED', err instanceof Error ? err.message : '無法讀取目錄');
  }
}
