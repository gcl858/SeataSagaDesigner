import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/aistudio/lib/auth';
import { getEnvDiagnostics } from '@/aistudio/lib/monitor-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'operator');
  if (!auth.ok) return auth.response;
  const diagnostics = await getEnvDiagnostics();
  return NextResponse.json(diagnostics);
}
