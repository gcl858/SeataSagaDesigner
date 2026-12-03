import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/aistudio/lib/auth';
import { listListeningPorts } from '@/aistudio/lib/monitor-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;
  const ports = await listListeningPorts();
  return NextResponse.json({ ports });
}
