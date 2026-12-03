import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createConversation,
  deleteConversation,
  listConversations,
  updateConversation,
} from '@/aistudio/lib/ai-service';
import { apiError, requireAuth } from '@/aistudio/lib/auth';

export const dynamic = 'force-dynamic';

const CreateConvSchema = z.object({
  title: z.string().optional(),
  profileId: z.string().optional(),
  toolMode: z.enum(['chat_only', 'read_only', 'supervised_agent']).optional(),
});

const PatchConvSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  pinned: z.boolean().optional(),
  profileId: z.string().optional(),
  toolMode: z.enum(['chat_only', 'read_only', 'supervised_agent']).optional(),
  systemPresetId: z.string().optional(),
});

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;
  let conversations = listConversations();
  if (conversations.length === 0) {
    conversations = [createConversation({ title: '系統健康與快速診斷' })];
  }
  return NextResponse.json({ conversations });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;
  const parsed = CreateConvSchema.safeParse(await req.json().catch(() => ({})));
  const conv = createConversation(parsed.success ? parsed.data : undefined);
  return NextResponse.json({ conversation: conv }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;
  const parsed = PatchConvSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return apiError(400, 'INVALID_PATCH', '對話更新欄位不正確');
  const { id, ...patch } = parsed.data;
  const updated = updateConversation(id, patch);
  if (!updated) return apiError(404, 'NOT_FOUND', '找不到指定對話');
  return NextResponse.json({ conversation: updated });
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return apiError(400, 'MISSING_ID', '缺少對話 ID');
  deleteConversation(id);
  return NextResponse.json({ ok: true });
}
