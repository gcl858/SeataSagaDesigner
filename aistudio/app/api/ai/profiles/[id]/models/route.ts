import { NextRequest, NextResponse } from 'next/server';
import { listProfileModels } from '@/aistudio/lib/ai-service';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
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
    extraHeaders?: Record<string, string>;
  };

  try {
    const models = await listProfileModels({
      profileId: id === 'draft' ? undefined : id,
      ...body,
    });
    return NextResponse.json({ models });
  } catch (err) {
    return apiError(400, 'FETCH_MODELS_FAILED', err instanceof Error ? err.message : '無法拉取模型清單');
  }
}
