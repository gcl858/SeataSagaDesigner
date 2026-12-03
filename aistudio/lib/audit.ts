import crypto from 'node:crypto';
import path from 'node:path';
import { getRuntimeDir } from './config';
import { redactSensitiveText } from './redaction';
import { appendJsonl, readJsonlTail } from './storage';
import type { AuditEntry, Role } from './types';

function getAuditFilePath(): string {
  return path.join(getRuntimeDir(), 'audit.jsonl');
}

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (typeof value === 'string') {
      out[key] = redactSensitiveText(value).redactedText.slice(0, 500);
    } else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      out[key] = value;
    } else {
      out[key] = redactSensitiveText(JSON.stringify(value)).redactedText.slice(0, 500);
    }
  }
  return out;
}

export function recordAudit(entry: {
  actorRole: Role;
  clientIp: string;
  action: string;
  target: string;
  status: 'ok' | 'denied' | 'error';
  meta?: Record<string, unknown>;
}): AuditEntry {
  const full: AuditEntry = {
    eventId: `aud_${crypto.randomBytes(6).toString('hex')}`,
    timestamp: new Date().toISOString(),
    actorRole: entry.actorRole,
    clientIp: entry.clientIp || '127.0.0.1',
    action: entry.action,
    target: redactSensitiveText(entry.target).redactedText.slice(0, 300),
    status: entry.status,
    meta: sanitizeMeta(entry.meta),
  };
  try {
    appendJsonl(getAuditFilePath(), full);
  } catch {
    // avoid crashing operational flows if audit write fails
  }
  return full;
}

export function queryAuditLog(options?: {
  limit?: number;
  action?: string;
  query?: string;
}): AuditEntry[] {
  const limit = Math.min(Math.max(options?.limit ?? 100, 1), 500);
  const all = readJsonlTail<AuditEntry>(getAuditFilePath(), 600).reverse();
  return all
    .filter((item) => {
      if (options?.action && options.action !== 'all' && !item.action.startsWith(options.action)) {
        return false;
      }
      if (options?.query) {
        const q = options.query.toLowerCase();
        const hay = `${item.action} ${item.target} ${item.actorRole} ${JSON.stringify(item.meta ?? {})}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .slice(0, limit);
}
