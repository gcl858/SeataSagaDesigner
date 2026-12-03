import { NextRequest, NextResponse } from 'next/server';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { getRunDetails } from '@/aistudio/lib/runner-service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const details = getRunDetails(id);
  if (!details) {
    return apiError(404, 'RUN_NOT_FOUND', `找不到執行任務：${id}`);
  }
  return NextResponse.json(details);
}
