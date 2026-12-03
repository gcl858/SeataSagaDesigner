import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  deleteAiProfile,
  getAiVaultStatus,
  listAiProfiles,
  saveAiProfile,
  SYSTEM_PROMPT_PRESETS,
} from '@/aistudio/lib/ai-service';
import { recordAudit } from '@/aistudio/lib/audit';
import { apiError, requireAuth } from '@/aistudio/lib/auth';

export const dynamic = 'force-dynamic';

const ProfileSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  provider: z.enum(['local-analyzer', 'openai-compatible', 'gemini', 'anthropic']),
  baseUrl: z.string().min(1),
  apiKey: z.string().optional(),
  clearApiKey: z.boolean().optional(),
  apiKeyMode: z.enum(['vault', 'session']).default('vault'),
  model: z.string().min(1),
  extraHeaders: z.record(z.string(), z.string()).optional(),
  params: z
    .object({
      temperature: z.number().min(0).max(2).optional(),
      maxTokens: z.number().int().min(64).max(128000).optional(),
      topP: z.number().min(0).max(1).optional(),
      timeoutMs: z.union([z.literal(0), z.number().int().min(5000).max(3600000)]).optional(),
      systemPrompt: z.string().optional(),
    })
    .optional(),
  isDefault: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;
  return NextResponse.json({
    profiles: listAiProfiles(),
    systemPresets: SYSTEM_PROMPT_PRESETS,
    vaultPersistent: getAiVaultStatus().persistent,
  });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'admin', { auditAction: 'ai.profile.update' });
  if (!auth.ok) return auth.response;

  const parsed = ProfileSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return apiError(400, 'INVALID_PROFILE', 'AI 連線設定檔欄位不完整或格式有誤');
  }

  const saved = saveAiProfile(parsed.data);
  recordAudit({
    actorRole: auth.role,
    clientIp: auth.clientIp,
    action: 'ai.profile.update',
    target: saved.name,
    status: 'ok',
    meta: { provider: saved.provider, baseUrl: saved.baseUrl, model: saved.model, apiKeyMode: saved.apiKeyMode },
  });
  return NextResponse.json({ profile: saved }, { status: 201 });
}

export async function PUT(req: NextRequest) {
  return POST(req);
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuth(req, 'admin', { auditAction: 'ai.profile.delete' });
  if (!auth.ok) return auth.response;

  const id = req.nextUrl.searchParams.get('id');
  if (!id) return apiError(400, 'MISSING_ID', '缺少設定檔 ID');
  const ok = deleteAiProfile(id);
  if (!ok) return apiError(400, 'DELETE_DENIED', '無法刪除此設定檔（內建分析引擎不可刪除）');
  return NextResponse.json({ ok: true });
}
