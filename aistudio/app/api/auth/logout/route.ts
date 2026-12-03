import { NextRequest, NextResponse } from 'next/server';
import {
  buildClearSessionCookieHeader,
  deleteSession,
  SESSION_COOKIE_NAME,
} from '@/aistudio/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const sid = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (sid) deleteSession(sid);
  const auth = req.headers.get('authorization');
  if (auth?.startsWith('Bearer ')) {
    deleteSession(auth.slice(7).trim());
  }
  const isHttps = req.headers.get('x-forwarded-proto') === 'https' || req.nextUrl.protocol === 'https:';
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', buildClearSessionCookieHeader(isHttps));
  return res;
}
