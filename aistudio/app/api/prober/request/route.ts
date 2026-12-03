import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { executeLoopbackProbe } from '@/aistudio/lib/tools-service';

export const dynamic = 'force-dynamic';

const ProbeSchema = z.object({
  method: z.string().default('GET'),
  url: z.string().min(1),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'operator', { auditAction: 'prober.request' });
  if (!auth.ok) return auth.response;

  const parsed = ProbeSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return apiError(400, 'INVALID_PROBE', '請提供有效的本地端點 URL');

  try {
    const result = await executeLoopbackProbe(parsed.data);
    recordAudit({
      actorRole: auth.role,
      clientIp: auth.clientIp,
      action: 'prober.request',
      target: `${parsed.data.method} ${parsed.data.url}`,
      status: 'ok',
      meta: { status: result.status, durationMs: result.durationMs },
    });
    return NextResponse.json(result);
  } catch (err) {
    return apiError(400, 'PROBE_FAILED', err instanceof Error ? err.message : '本機探測失敗');
  }
}
