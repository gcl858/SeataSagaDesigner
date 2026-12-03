import { NextRequest, NextResponse } from 'next/server';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { searchWorkspace } from '@/aistudio/lib/files-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;

  const query = req.nextUrl.searchParams.get('q') || '';
  const mode = req.nextUrl.searchParams.get('mode') === 'grep' ? 'grep' : 'name';
  const includeIgnored = req.nextUrl.searchParams.get('ignored') === '1';
  const glob = req.nextUrl.searchParams.get('glob') || undefined;

  if (!query.trim()) {
    return NextResponse.json({ matches: [] });
  }

  try {
    const matches = await searchWorkspace({ query, mode, includeIgnored, glob });
    return NextResponse.json({ matches });
  } catch (err) {
    return apiError(500, 'SEARCH_FAILED', err instanceof Error ? err.message : '搜尋失敗');
  }
}
