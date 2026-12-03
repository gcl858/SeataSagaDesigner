export interface RedactionResult {
  redactedText: string;
  count: number;
  categories: string[];
}

interface RedactionRule {
  category: string;
  pattern: RegExp;
  replace: (match: string, ...groups: string[]) => string;
}

const RULES: RedactionRule[] = [
  {
    category: 'OpenAI / Anthropic Key',
    pattern: /\b(sk-(?:proj-|ant-api\d+-)?[A-Za-z0-9_-]{20,})\b/g,
    replace: () => '[REDACTED_API_KEY]',
  },
  {
    category: 'Google API Key',
    pattern: /\b(AIza[0-9A-Za-z_-]{30,})\b/g,
    replace: () => '[REDACTED_GOOGLE_KEY]',
  },
  {
    category: 'GitHub Token',
    pattern: /\b(gh[pousr]_[A-Za-z0-9]{24,})\b/g,
    replace: () => '[REDACTED_GITHUB_TOKEN]',
  },
  {
    category: 'AWS Access Key',
    pattern: /\b((?:AKIA|ASIA)[0-9A-Z]{16})\b/g,
    replace: () => '[REDACTED_AWS_KEY]',
  },
  {
    category: 'JWT Token',
    pattern: /\b(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g,
    replace: () => '[REDACTED_JWT]',
  },
  {
    category: 'Bearer Credential',
    pattern: /(Authorization\s*[:=]\s*Bearer\s+)([A-Za-z0-9._~+/=-]{12,})/gi,
    replace: (_, prefix) => `${prefix}[REDACTED_BEARER]`,
  },
  {
    category: 'Database URI Password',
    pattern: /((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^:\s/]+:)([^@\s]+)(@)/gi,
    replace: (_, prefix, _secret, suffix) => `${prefix}[REDACTED_PASS]${suffix}`,
  },
  {
    category: 'Private Key Block',
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => '[REDACTED_PRIVATE_KEY_BLOCK]',
  },
  {
    category: 'Sensitive Assignment',
    pattern:
      /(\b(?:PASSWORD|PASSWD|PWD|SECRET|API_KEY|ACCESS_TOKEN|AUTH_TOKEN|PRIVATE_KEY|CLIENT_SECRET)\s*[:=]\s*["']?)([^\s"'`,;}{]{6,})(["']?)/gi,
    replace: (_, prefix, value, suffix) => {
      if (value.startsWith('[REDACTED')) return `${prefix}${value}${suffix}`;
      return `${prefix}[REDACTED_SECRET]${suffix}`;
    },
  },
];

export function redactSensitiveText(input: string): RedactionResult {
  if (!input) return { redactedText: '', count: 0, categories: [] };
  let output = input;
  let totalCount = 0;
  const hitCategories = new Set<string>();

  for (const rule of RULES) {
    output = output.replace(rule.pattern, (...args) => {
      totalCount += 1;
      hitCategories.add(rule.category);
      return rule.replace(args[0] as string, ...(args.slice(1) as string[]));
    });
  }

  return {
    redactedText: output,
    count: totalCount,
    categories: Array.from(hitCategories),
  };
}

export function maskSecretValue(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 8) return '••••••••';
  return `${secret.slice(0, 3)}••••••${secret.slice(-4)}`;
}

const SENSITIVE_ENV_KEY_RE =
  /(KEY|SECRET|TOKEN|PASS|PWD|CREDENTIAL|AUTH|PRIVATE|DSN|URI|COOKIE|CERT)/i;

export function isSensitiveEnvKey(key: string): boolean {
  return SENSITIVE_ENV_KEY_RE.test(key);
}
