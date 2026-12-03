import dns from 'node:dns/promises';
import net from 'node:net';

export interface SsrfCheckResult {
  allowed: boolean;
  reason?: string;
  normalizedUrl?: string;
  resolvedAddresses?: string[];
}

const BLOCKED_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
  '169.254.169.254',
  'fd00:ec2::254',
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let acc = 0;
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    acc = (acc << 8) | n;
  }
  return acc >>> 0;
}

function inCidr4(ip: string, base: string, maskBits: number): boolean {
  const ipNum = ipv4ToInt(ip);
  const baseNum = ipv4ToInt(base);
  if (ipNum === null || baseNum === null) return false;
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ipNum & mask) === (baseNum & mask);
}

export function classifyIpAddress(rawIp: string): 'metadata' | 'link-local' | 'loopback' | 'private' | 'public' {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, '');

  // Handle IPv4-mapped IPv6 ::ffff:169.254.169.254
  if (ip.startsWith('::ffff:')) {
    const v4 = ip.slice(7);
    if (net.isIPv4(v4)) {
      return classifyIpAddress(v4);
    }
  }

  if (net.isIPv4(ip)) {
    if (ip === '169.254.169.254' || ip === '169.254.170.2' || ip === '100.100.100.200') {
      return 'metadata';
    }
    if (inCidr4(ip, '169.254.0.0', 16)) return 'link-local';
    if (inCidr4(ip, '127.0.0.0', 8) || ip === '0.0.0.0') return 'loopback';
    if (
      inCidr4(ip, '10.0.0.0', 8) ||
      inCidr4(ip, '172.16.0.0', 12) ||
      inCidr4(ip, '192.168.0.0', 16) ||
      inCidr4(ip, '100.64.0.0', 10)
    ) {
      return 'private';
    }
    return 'public';
  }

  if (net.isIPv6(ip)) {
    if (ip === 'fd00:ec2::254') return 'metadata';
    if (ip === '::1' || ip === '::') return 'loopback';
    if (ip.startsWith('fe80:') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return 'link-local';
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) return 'private';
    return 'public';
  }

  return 'public';
}

export async function validateOutboundUrl(
  rawUrl: string,
  options: { allowLocalAndPrivate: boolean; skipDnsLookup?: boolean }
): Promise<SsrfCheckResult> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { allowed: false, reason: '無效的 URL 格式' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: `不允許的通訊協定：${parsed.protocol}（僅允許 http / https）` };
  }

  if (parsed.username || parsed.password) {
    return { allowed: false, reason: '禁止在 URL 中嵌入帳號或密碼憑證' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { allowed: false, reason: '缺少目標主機名稱' };
  }

  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.metadata.google.internal')) {
    return { allowed: false, reason: '已永久封鎖雲端 Metadata 端點存取（SSRF 防護）' };
  }

  const checkIp = (ip: string): string | null => {
    const kind = classifyIpAddress(ip);
    if (kind === 'metadata' || kind === 'link-local') {
      return `已永久封鎖 Link-Local / 雲端 Metadata 位址 (${ip})`;
    }
    if ((kind === 'loopback' || kind === 'private') && !options.allowLocalAndPrivate) {
      return `本機或內網位址 (${ip}) 已被目前安全策略停用`;
    }
    return null;
  };

  if (net.isIP(hostname)) {
    const err = checkIp(hostname);
    if (err) return { allowed: false, reason: err };
    return { allowed: true, normalizedUrl: parsed.toString(), resolvedAddresses: [hostname] };
  }

  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    if (!options.allowLocalAndPrivate) {
      return { allowed: false, reason: '本機位址 (localhost) 已被目前安全策略停用' };
    }
    return { allowed: true, normalizedUrl: parsed.toString(), resolvedAddresses: ['127.0.0.1'] };
  }

  if (options.skipDnsLookup) {
    return { allowed: true, normalizedUrl: parsed.toString() };
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    const addresses = records.map((r) => r.address);
    for (const addr of addresses) {
      const err = checkIp(addr);
      if (err) return { allowed: false, reason: err };
    }
    return { allowed: true, normalizedUrl: parsed.toString(), resolvedAddresses: addresses };
  } catch {
    return { allowed: false, reason: `無法解析目標網域：${hostname}` };
  }
}

export function validateLoopbackProbeUrl(rawUrl: string): { allowed: boolean; reason?: string; url?: URL } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { allowed: false, reason: '無效的探測 URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: '僅允許 http 或 https 協定' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
    return {
      allowed: false,
      reason: '本地 API 探測器僅限存取本機迴環位址 (127.0.0.1 / localhost)，以防止 SSRF',
    };
  }
  return { allowed: true, url: parsed };
}
