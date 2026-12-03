import { NextRequest, NextResponse } from 'next/server';
import { abortAiStream } from '@/aistudio/lib/ai-service';
import { requireAuth } from '@/aistudio/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;
  const { runId } = await context.params;
  const ok = abortAiStream(runId);
  return NextResponse.json({ ok });
}
