import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/aistudio/lib/auth';
import { listLogSources } from '@/aistudio/lib/tools-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;
  return NextResponse.json({ sources: listLogSources() });
}
