import { NextRequest, NextResponse } from 'next/server';
import { listActiveAiRuns } from '@/aistudio/lib/ai-service';
import { requireAuth } from '@/aistudio/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;

  const conversationId = req.nextUrl.searchParams.get('conversationId') || undefined;
  return NextResponse.json({
    runs: listActiveAiRuns(conversationId),
  });
}
