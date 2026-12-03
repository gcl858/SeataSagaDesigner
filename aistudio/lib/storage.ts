import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getRuntimeDir } from './config';

const globalForVault = globalThis as unknown as { __aistudioEphemeralVaultKey?: Buffer };

function getEphemeralFallbackKey(): Buffer {
  if (!globalForVault.__aistudioEphemeralVaultKey) {
    globalForVault.__aistudioEphemeralVaultKey = crypto.randomBytes(32);
  }
  return globalForVault.__aistudioEphemeralVaultKey;
}

export function isVaultKeyPersistent(): boolean {
  return Boolean(process.env.AISTUDIO_VAULT_KEY?.trim());
}

function deriveVaultKey(): Buffer {
  const secret = process.env.AISTUDIO_VAULT_KEY;
  if (secret && secret.trim().length > 0) {
    return crypto.createHash('sha256').update(secret.trim()).digest();
  }
  return getEphemeralFallbackKey();
}

export function ensureRuntimeSubdir(...segments: string[]): string {
  const dir = path.join(getRuntimeDir(), ...segments);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function writeFileAtomic(targetPath: string, content: string | Buffer, mode?: number): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${targetPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmpPath, content, mode ? { mode } : undefined);
  fs.renameSync(tmpPath, targetPath);
  if (mode) {
    try {
      fs.chmodSync(targetPath, mode);
    } catch {
      // ignore chmod failures on non-POSIX filesystems
    }
  }
}

export function readJsonFile<T>(targetPath: string, fallback: T): T {
  try {
    if (!fs.existsSync(targetPath)) return fallback;
    const raw = fs.readFileSync(targetPath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJsonAtomic(targetPath: string, data: unknown, mode?: number): void {
  writeFileAtomic(targetPath, JSON.stringify(data, null, 2) + '\n', mode);
}

export function appendJsonl(targetPath: string, record: unknown, maxBytes = 5 * 1024 * 1024): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  try {
    if (fs.existsSync(targetPath)) {
      const stat = fs.statSync(targetPath);
      if (stat.size >= maxBytes) {
        const rotated = `${targetPath}.1`;
        fs.renameSync(targetPath, rotated);
      }
    }
  } catch {
    // ignore rotation race
  }
  fs.appendFileSync(targetPath, JSON.stringify(record) + '\n', 'utf8');
}

export function readJsonlTail<T>(targetPath: string, limit = 200): T[] {
  if (!fs.existsSync(targetPath)) return [];
  try {
    const raw = fs.readFileSync(targetPath, 'utf8');
    const lines = raw.split('\n').filter((line) => line.trim().length > 0);
    const slice = lines.slice(-limit);
    const items: T[] = [];
    for (const line of slice) {
      try {
        items.push(JSON.parse(line) as T);
      } catch {
        // skip corrupted line
      }
    }
    return items;
  } catch {
    return [];
  }
}

interface EncryptedEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  data: string;
}

export function encryptString(plaintext: string): EncryptedEnvelope {
  const key = deriveVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
}

export function decryptString(envelope: EncryptedEnvelope): string | null {
  try {
    const key = deriveVaultKey();
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const data = Buffer.from(envelope.data, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export interface VaultReadResult<T> {
  exists: boolean;
  decrypted: boolean;
  data: T;
}

export function readEncryptedVaultDetailed<T>(filename: string, fallback: T): VaultReadResult<T> {
  const fullPath = path.join(getRuntimeDir(), filename);
  if (!fs.existsSync(fullPath)) {
    return { exists: false, decrypted: false, data: fallback };
  }
  try {
    const envelope = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as EncryptedEnvelope;
    if (envelope.v !== 1 || envelope.alg !== 'aes-256-gcm') {
      return { exists: true, decrypted: false, data: fallback };
    }
    const plain = decryptString(envelope);
    if (!plain) {
      return { exists: true, decrypted: false, data: fallback };
    }
    return { exists: true, decrypted: true, data: JSON.parse(plain) as T };
  } catch {
    return { exists: true, decrypted: false, data: fallback };
  }
}

export function readEncryptedVault<T>(filename: string, fallback: T): T {
  return readEncryptedVaultDetailed(filename, fallback).data;
}

export function writeEncryptedVault(filename: string, payload: unknown): void {
  const fullPath = path.join(getRuntimeDir(), filename);
  const envelope = encryptString(JSON.stringify(payload));
  writeJsonAtomic(fullPath, envelope, 0o600);
}
