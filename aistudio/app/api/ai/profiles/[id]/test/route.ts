import { NextRequest, NextResponse } from 'next/server';
import { testAiProfileConnection } from '@/aistudio/lib/ai-service';
import { requireAuth } from '@/aistudio/lib/auth';
import type { AiProviderType } from '@/aistudio/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireAuth(req, 'operator');
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    provider?: AiProviderType;
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    extraHeaders?: Record<string, string>;
  };

  const result = await testAiProfileConnection({
    profileId: id === 'draft' ? undefined : id,
    ...body,
  });
  return NextResponse.json(result);
}
