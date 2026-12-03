import { NextRequest, NextResponse } from 'next/server';
import { issueShortTicket, requireAuth } from '@/aistudio/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, 'viewer', { auditAction: 'auth.ticket' });
  if (!auth.ok) return auth.response;
  const ticket = issueShortTicket(auth.role, 'download');
  return NextResponse.json({
    ticket: ticket.token,
    expiresAt: new Date(ticket.expiresAt).toISOString(),
  });
}
