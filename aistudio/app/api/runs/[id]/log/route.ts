import fs from 'node:fs';
import { NextRequest } from 'next/server';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { getRunLogFilePath } from '@/aistudio/lib/runner-service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireAuth(req, 'viewer', { allowTicket: true });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const logPath = getRunLogFilePath(id);
  if (!logPath) {
    return apiError(404, 'LOG_NOT_FOUND', '找不到此任務的完整輸出日誌檔');
  }

  const content = fs.readFileSync(logPath);
  const safeName = id.replace(/[^a-zA-Z0-9_-]/g, '');
  return new Response(content, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': `attachment; filename="${safeName}.log"`,
    },
  });
}
