import { NextRequest, NextResponse } from 'next/server';
import { queryAuditLog } from '@/aistudio/lib/audit';
import { requireAuth } from '@/aistudio/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'admin');
  if (!auth.ok) return auth.response;

  const limit = Number(req.nextUrl.searchParams.get('limit') || 100);
  const action = req.nextUrl.searchParams.get('action') || undefined;
  const query = req.nextUrl.searchParams.get('query') || undefined;

  return NextResponse.json({
    entries: queryAuditLog({ limit, action, query }),
  });
}
