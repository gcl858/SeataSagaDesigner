import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, requireAuth } from '@/aistudio/lib/auth';
import { deleteSnippet, listSnippets, saveSnippet } from '@/aistudio/lib/runner-service';

export const dynamic = 'force-dynamic';

const SnippetSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  category: z.string().default('custom'),
  command: z.string().min(1),
  description: z.string().optional(),
  tags: z.array(z.string()).default([]),
  isPipeline: z.boolean().optional(),
  steps: z
    .array(
      z.object({
        label: z.string(),
        command: z.string(),
        stopOnError: z.boolean().optional(),
      })
    )
    .optional(),
});

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, 'viewer');
  if (!auth.ok) return auth.response;
  return NextResponse.json({ snippets: listSnippets() });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'operator');
  if (!auth.ok) return auth.response;
  const parsed = SnippetSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return apiError(400, 'INVALID_SNIPPET', '範本欄位不完整');
  return NextResponse.json({ snippet: saveSnippet(parsed.data) }, { status: 201 });
}

export async function PUT(req: NextRequest) {
  return POST(req);
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuth(req, 'operator');
  if (!auth.ok) return auth.response;
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return apiError(400, 'MISSING_ID', '缺少範本 ID');
  const ok = deleteSnippet(id);
  if (!ok) return apiError(404, 'NOT_FOUND', '找不到指定範本');
  return NextResponse.json({ ok: true });
}
