import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAudit } from '@/aistudio/lib/audit';
import {
  apiError,
  buildSessionCookieHeader,
  canClaimInitialLock,
  checkLoginRateLimit,
  claimInitialAdminToken,
  createSession,
  getClientIp,
  resolveRoleForToken,
} from '@/aistudio/lib/auth';

export const dynamic = 'force-dynamic';

const LoginSchema = z.object({
  token: z.string().min(1, '請輸入存取權杖'),
  claimLock: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const clientIp = getClientIp(req);
  const limit = checkLoginRateLimit(clientIp);
  if (!limit.allowed) {
    return apiError(429, 'RATE_LIMITED', `登入嘗試過於頻繁，請於 ${limit.retryAfterSec} 秒後再試`);
  }

  let body: z.infer<typeof LoginSchema>;
  try {
    body = LoginSchema.parse(await req.json());
  } catch {
    return apiError(400, 'INVALID_BODY', '請提供有效的權杖欄位');
  }

  // Optional first-run admin lock claim when AISTUDIO_OPS_TOKEN is unset
  if (body.claimLock && canClaimInitialLock()) {
    if (body.token.trim().length < 6) {
      return apiError(400, 'WEAK_TOKEN', '管理員權杖長度至少需 6 個字元');
    }
    const ok = claimInitialAdminToken(body.token);
    if (!ok) {
      return apiError(409, 'ALREADY_CLAIMED', '工作台認證已啟用');
    }
    const session = createSession('admin');
    recordAudit({
      actorRole: 'admin',
      clientIp,
      action: 'auth.claim_lock',
      target: '/aistudio',
      status: 'ok',
    });
    const isHttps = req.headers.get('x-forwarded-proto') === 'https' || req.nextUrl.protocol === 'https:';
    const res = NextResponse.json({ authenticated: true, role: 'admin', sessionToken: session.id });
    res.headers.set('Set-Cookie', buildSessionCookieHeader(session.id, isHttps));
    return res;
  }

  const role = resolveRoleForToken(body.token);
  if (!role) {
    recordAudit({
      actorRole: 'viewer',
      clientIp,
      action: 'auth.login',
      target: '/aistudio',
      status: 'denied',
    });
    return apiError(401, 'INVALID_TOKEN', '權杖無效或已過期');
  }

  const session = createSession(role);
  recordAudit({
    actorRole: role,
    clientIp,
    action: 'auth.login',
    target: '/aistudio',
    status: 'ok',
  });

  const isHttps = req.headers.get('x-forwarded-proto') === 'https' || req.nextUrl.protocol === 'https:';
  const res = NextResponse.json({ authenticated: true, role, sessionToken: session.id });
  res.headers.set('Set-Cookie', buildSessionCookieHeader(session.id, isHttps));
  return res;
}
