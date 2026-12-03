import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { recordAudit } from './audit';
import { loadConfig } from './config';
import type { ApiErrorPayload, Role } from './types';

const ROLE_WEIGHT: Record<Role, number> = {
  viewer: 1,
  operator: 2,
  admin: 3,
};

export const SESSION_COOKIE_NAME = 'aistudio_sid';

interface SessionRecord {
  id: string;
  role: Role;
  createdAt: number;
  expiresAt: number;
}

interface TicketRecord {
  token: string;
  role: Role;
  purpose: string;
  expiresAt: number;
}

interface AuthStore {
  sessions: Map<string, SessionRecord>;
  tickets: Map<string, TicketRecord>;
  loginAttempts: Map<string, { count: number; resetAt: number }>;
  claimedAdminHash: string | null;
}

const globalForAuth = globalThis as unknown as { __aistudioAuthStore?: AuthStore };

function getAuthStore(): AuthStore {
  if (!globalForAuth.__aistudioAuthStore) {
    globalForAuth.__aistudioAuthStore = {
      sessions: new Map(),
      tickets: new Map(),
      loginAttempts: new Map(),
      claimedAdminHash: null,
    };
  }
  return globalForAuth.__aistudioAuthStore;
}

export function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare against dummy buffer to keep constant-time behavior
    const dummy = Buffer.alloc(bufA.length);
    crypto.timingSafeEqual(bufA, dummy);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashPasscode(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyHashedPasscode(secret: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derivedHex = crypto.scryptSync(secret, salt, 32).toString('hex');
  return timingSafeCompare(derivedHex, expectedHex);
}

export function isAuthEnforced(): boolean {
  const store = getAuthStore();
  return Boolean(
    process.env.AISTUDIO_OPS_TOKEN?.trim() ||
      process.env.AISTUDIO_OPERATOR_TOKEN?.trim() ||
      process.env.AISTUDIO_VIEWER_TOKEN?.trim() ||
      store.claimedAdminHash
  );
}

export function canClaimInitialLock(): boolean {
  const store = getAuthStore();
  return !process.env.AISTUDIO_OPS_TOKEN?.trim() && !store.claimedAdminHash;
}

export function claimInitialAdminToken(secret: string): boolean {
  const store = getAuthStore();
  if (!canClaimInitialLock()) return false;
  if (!secret || secret.trim().length < 6) return false;
  store.claimedAdminHash = hashPasscode(secret.trim());
  return true;
}

export function resolveRoleForToken(candidate: string): Role | null {
  const trimmed = candidate.trim();
  if (!trimmed) return null;

  const adminToken = process.env.AISTUDIO_OPS_TOKEN?.trim();
  if (adminToken && timingSafeCompare(trimmed, adminToken)) return 'admin';

  const operatorToken = process.env.AISTUDIO_OPERATOR_TOKEN?.trim();
  if (operatorToken && timingSafeCompare(trimmed, operatorToken)) return 'operator';

  const viewerToken = process.env.AISTUDIO_VIEWER_TOKEN?.trim();
  if (viewerToken && timingSafeCompare(trimmed, viewerToken)) return 'viewer';

  const store = getAuthStore();
  if (store.claimedAdminHash && verifyHashedPasscode(trimmed, store.claimedAdminHash)) {
    return 'admin';
  }

  return null;
}

export function createSession(role: Role): SessionRecord {
  const store = getAuthStore();
  const id = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  const record: SessionRecord = {
    id,
    role,
    createdAt: now,
    expiresAt: now + 12 * 60 * 60 * 1000, // 12 hours
  };
  store.sessions.set(id, record);
  return record;
}

export function deleteSession(id: string): void {
  getAuthStore().sessions.delete(id);
}

export function issueShortTicket(role: Role, purpose = 'download'): TicketRecord {
  const store = getAuthStore();
  const now = Date.now();
  // Prune expired
  for (const [k, v] of store.tickets.entries()) {
    if (v.expiresAt < now) store.tickets.delete(k);
  }
  const token = crypto.randomBytes(24).toString('base64url');
  const ticket: TicketRecord = {
    token,
    role,
    purpose,
    expiresAt: now + 30_000, // 30s single-use
  };
  store.tickets.set(token, ticket);
  return ticket;
}

export function consumeShortTicket(token: string): TicketRecord | null {
  const store = getAuthStore();
  const rec = store.tickets.get(token);
  if (!rec) return null;
  store.tickets.delete(token); // strictly single-use
  if (rec.expiresAt < Date.now()) return null;
  return rec;
}

export function checkLoginRateLimit(clientIp: string): { allowed: boolean; retryAfterSec?: number } {
  const store = getAuthStore();
  const now = Date.now();
  const entry = store.loginAttempts.get(clientIp);
  if (!entry || entry.resetAt < now) {
    store.loginAttempts.set(clientIp, { count: 1, resetAt: now + 5 * 60_000 });
    return { allowed: true };
  }
  entry.count += 1;
  if (entry.count > 12) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') || '127.0.0.1';
}

export function apiError(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>
): NextResponse<ApiErrorPayload> {
  const requestId = `req_${crypto.randomBytes(4).toString('hex')}`;
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(details ? { details } : {}),
        requestId,
      },
    },
    { status }
  );
}

export function verifySameOriginAndCsrf(req: NextRequest): { ok: boolean; reason?: string } {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return { ok: true };
  }

  // Require either same-origin Origin header or explicit anti-CSRF header
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  const customHeader = req.headers.get('x-aistudio-requested-with');

  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return { ok: false, reason: `跨站請求已遭阻擋 (Origin ${originHost} 與 Host ${host} 不符)` };
      }
    } catch {
      return { ok: false, reason: '無效的 Origin 標頭' };
    }
  } else if (!customHeader && !req.headers.get('authorization')) {
    // Allow same-origin requests without Origin (e.g. direct server tests) when header present, or gracefully verify
    const secFetchSite = req.headers.get('sec-fetch-site');
    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      return { ok: false, reason: '偵測到非同源 Sec-Fetch-Site 請求' };
    }
  }

  return { ok: true };
}

export function resolveRequestRole(req: NextRequest, allowTicket = false): {
  authenticated: boolean;
  role: Role | null;
  enforced: boolean;
} {
  const enforced = isAuthEnforced();
  const store = getAuthStore();

  // 1. Check Authorization: Bearer
  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const raw = authHeader.slice(7).trim();
    const roleFromToken = resolveRoleForToken(raw);
    if (roleFromToken) return { authenticated: true, role: roleFromToken, enforced };
    const sess = store.sessions.get(raw);
    if (sess && sess.expiresAt > Date.now()) {
      return { authenticated: true, role: sess.role, enforced };
    }
  }

  // 2. Check HttpOnly Session Cookie
  const sid = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (sid) {
    const sess = store.sessions.get(sid);
    if (sess && sess.expiresAt > Date.now()) {
      return { authenticated: true, role: sess.role, enforced };
    }
  }

  // 3. Optional 30s single-use ticket (only for download / raw endpoints)
  if (allowTicket) {
    const ticket = req.nextUrl.searchParams.get('ticket');
    if (ticket) {
      const consumed = consumeShortTicket(ticket);
      if (consumed) return { authenticated: true, role: consumed.role, enforced };
    }
  }

  // 4. Unenforced local dev mode defaults to admin when no token configured
  if (!enforced) {
    return { authenticated: true, role: 'admin', enforced: false };
  }

  return { authenticated: false, role: null, enforced: true };
}

export function requireAuth(
  req: NextRequest,
  minRole: Role,
  options?: { allowTicket?: boolean; auditAction?: string }
): { ok: true; role: Role; clientIp: string } | { ok: false; response: NextResponse } {
  const clientIp = getClientIp(req);
  const csrf = verifySameOriginAndCsrf(req);
  if (!csrf.ok) {
    recordAudit({
      actorRole: 'viewer',
      clientIp,
      action: options?.auditAction || 'security.csrf_block',
      target: req.nextUrl.pathname,
      status: 'denied',
      meta: { reason: csrf.reason },
    });
    return { ok: false, response: apiError(403, 'CSRF_BLOCKED', csrf.reason || '跨站請求被拒絕') };
  }

  const resolved = resolveRequestRole(req, options?.allowTicket);
  if (!resolved.authenticated || !resolved.role) {
    return {
      ok: false,
      response: apiError(401, 'UNAUTHORIZED', '請先驗證工作台存取權杖後再執行此操作'),
    };
  }

  if (ROLE_WEIGHT[resolved.role] < ROLE_WEIGHT[minRole]) {
    recordAudit({
      actorRole: resolved.role,
      clientIp,
      action: options?.auditAction || 'security.rbac_denied',
      target: req.nextUrl.pathname,
      status: 'denied',
      meta: { requiredRole: minRole },
    });
    return {
      ok: false,
      response: apiError(
        403,
        'FORBIDDEN_ROLE',
        `權限不足：此操作需要 ${minRole} 角色，您目前為 ${resolved.role}`
      ),
    };
  }

  return { ok: true, role: resolved.role, clientIp };
}

export function buildSessionCookieHeader(sessionId: string, isHttps: boolean): string {
  const cfg = loadConfig();
  const basePath = cfg.server.basePath || '/aistudio';
  const parts = [
    `${SESSION_COOKIE_NAME}=${sessionId}`,
    `Path=${basePath}`,
    'HttpOnly',
    'Max-Age=43200',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Strict');
  }
  return parts.join('; ');
}

export function buildClearSessionCookieHeader(isHttps: boolean): string {
  const cfg = loadConfig();
  const basePath = cfg.server.basePath || '/aistudio';
  const parts = [`${SESSION_COOKIE_NAME}=`, `Path=${basePath}`, 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Strict');
  }
  return parts.join('; ');
}
