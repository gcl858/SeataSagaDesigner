import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { writeRunStdin } from '@/aistudio/lib/runner-service';

export const dynamic = 'force-dynamic';

const StdinSchema = z.object({
  input: z.string(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireAuth(req, 'operator', { auditAction: 'cmd.stdin' });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: z.infer<typeof StdinSchema>;
  try {
    body = StdinSchema.parse(await req.json());
  } catch {
    return apiError(400, 'INVALID_INPUT', '無效的標準輸入內容');
  }

  const res = writeRunStdin(id, body.input);
  if (!res.ok) {
    return apiError(400, 'STDIN_FAILED', res.reason || '無法寫入標準輸入');
  }
  return NextResponse.json({ ok: true });
}
