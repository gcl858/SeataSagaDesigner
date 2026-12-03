import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { runReadOnlySqliteQuery } from '@/aistudio/lib/tools-service';

export const dynamic = 'force-dynamic';

const QuerySchema = z.object({
  path: z.string().min(1),
  sql: z.string().min(1),
});

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;

  const parsed = QuerySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return apiError(400, 'INVALID_QUERY', '請提供資料庫路徑與 SQL 語句');

  try {
    const result = await runReadOnlySqliteQuery(parsed.data.path, parsed.data.sql);
    return NextResponse.json(result);
  } catch (err) {
    return apiError(400, 'SQL_REJECTED', err instanceof Error ? err.message : 'SQL 查詢失敗');
  }
}
