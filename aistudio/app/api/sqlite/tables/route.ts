import { NextRequest, NextResponse } from 'next/server';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { listSqliteTables } from '@/aistudio/lib/tools-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;

  const dbPath = req.nextUrl.searchParams.get('path') || '';
  if (!dbPath) return apiError(400, 'MISSING_DB', '缺少資料庫路徑');

  try {
    const tables = await listSqliteTables(dbPath);
    return NextResponse.json({ tables });
  } catch (err) {
    return apiError(400, 'SQLITE_ERROR', err instanceof Error ? err.message : '無法讀取資料表結構');
  }
}
