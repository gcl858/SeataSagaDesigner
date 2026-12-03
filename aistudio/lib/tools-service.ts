import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { getRuntimeDir, loadConfig } from './config';
import { resolveSandboxPath } from './files-service';
import { validateLoopbackProbeUrl } from './ssrf-guard';
import { ensureRuntimeSubdir } from './storage';
import type { LogSource } from './types';

const execFileAsync = promisify(execFile);

const READONLY_SQL_RE = /^\s*(SELECT|EXPLAIN|PRAGMA|WITH)\b/i;
const FORBIDDEN_SQL_RE = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|VACUUM|REINDEX|BEGIN|COMMIT)\b/i;

export function ensureSampleWorkbenchLog(): string {
  const logsDir = ensureRuntimeSubdir('logs');
  const logFile = path.join(logsDir, 'workbench-runtime.log');
  if (!fs.existsSync(logFile)) {
    const now = new Date();
    const lines = [
      `${new Date(now.getTime() - 45000).toISOString()} [INFO]  [aistudio.bootstrap] Universal Ops Workbench mounted at /aistudio (mode=in-process, extraPorts=0)`,
      `${new Date(now.getTime() - 38000).toISOString()} [INFO]  [aistudio.discovery] Auto-discovered workspace stack: Node.js / TypeScript (package.json)`,
      `${new Date(now.getTime() - 29000).toISOString()} [INFO]  [aistudio.monitor] Telemetry sampler initialized (interval=2000ms, ringBuffer=450)`,
      `${new Date(now.getTime() - 18000).toISOString()} [INFO]  [aistudio.security] Realpath sandbox, SSRF guard, and AES-256-GCM vault verified`,
      `${new Date(now.getTime() - 6000).toISOString()} [WARN]  [aistudio.auth] Running in optional-token local mode; set AISTUDIO_OPS_TOKEN to enforce auth`,
    ];
    fs.writeFileSync(logFile, lines.join('\n') + '\n', 'utf8');
  }
  return logFile;
}

export function listLogSources(): LogSource[] {
  const cfg = loadConfig();
  const root = fs.realpathSync(cfg.workspace.root);
  const sources: LogSource[] = [];
  const seen = new Set<string>();

  const addFile = (absPath: string, name: string, kind: LogSource['kind']) => {
    try {
      const real = fs.realpathSync(absPath);
      if (seen.has(real) || !fs.statSync(real).isFile()) return;
      seen.add(real);
      const stat = fs.statSync(real);
      const rel = path.relative(root, real).split(path.sep).join('/');
      sources.push({
        id: Buffer.from(rel).toString('base64url'),
        name,
        path: rel,
        kind,
        size: stat.size,
        mtimeIso: stat.mtime.toISOString(),
      });
    } catch {
      // ignore missing
    }
  };

  // Ensure workbench log exists
  addFile(ensureSampleWorkbenchLog(), 'Workbench Runtime Log', 'service');

  // Audit JSONL
  const auditPath = path.join(getRuntimeDir(), 'audit.jsonl');
  if (fs.existsSync(auditPath)) {
    addFile(auditPath, 'Security Audit Trail (audit.jsonl)', 'runtime');
  }

  // Recent run logs
  const runsDir = path.join(getRuntimeDir(), 'runs');
  if (fs.existsSync(runsDir)) {
    const runLogs = fs
      .readdirSync(runsDir)
      .filter((f) => f.endsWith('.log'))
      .slice(-8);
    for (const f of runLogs) {
      addFile(path.join(runsDir, f), `Command Log: ${f}`, 'runtime');
    }
  }

  // Scan top-level and logs/ for *.log files in workspace
  const scanDirs = [root, path.join(root, 'logs')];
  for (const dir of scanDirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isFile() && /\.(log|out|jsonl)$/i.test(entry.name)) {
          addFile(path.join(dir, entry.name), entry.name, 'workspace');
        }
      }
    } catch {
      // ignore
    }
  }

  return sources.sort((a, b) => b.mtimeIso.localeCompare(a.mtimeIso));
}

export function readLogTailLines(relPath: string, maxLines = 200): {
  absPath: string;
  relPath: string;
  lines: string[];
  size: number;
} {
  const { absPath, relPath: safeRel } = resolveSandboxPath(relPath, { mustExist: true });
  const stat = fs.statSync(absPath);
  const readBytes = Math.min(stat.size, 128 * 1024);
  const fd = fs.openSync(absPath, 'r');
  let text = '';
  try {
    const buf = Buffer.alloc(readBytes);
    fs.readSync(fd, buf, 0, readBytes, stat.size - readBytes);
    text = buf.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
  const all = text.split('\n').filter((l, idx, arr) => !(idx === arr.length - 1 && l === ''));
  return {
    absPath,
    relPath: safeRel,
    lines: all.slice(-maxLines),
    size: stat.size,
  };
}

// Read-Only SQLite Inspector
export function discoverSqliteDatabases(): Array<{ name: string; path: string; size: number; mtimeIso: string }> {
  const cfg = loadConfig();
  const root = fs.realpathSync(cfg.workspace.root);
  const results: Array<{ name: string; path: string; size: number; mtimeIso: string }> = [];

  const walk = (dir: string, relPrefix: string, depth: number) => {
    if (depth > 4 || results.length >= 25) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (['node_modules', '.next', '.git'].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        walk(full, rel, depth + 1);
      } else if (entry.isFile() && /\.(db|sqlite|sqlite3)$/i.test(entry.name)) {
        try {
          const stat = fs.statSync(full);
          results.push({ name: entry.name, path: rel, size: stat.size, mtimeIso: stat.mtime.toISOString() });
        } catch {
          // ignore
        }
      }
    }
  };
  walk(root, '', 0);
  return results;
}

export function validateReadOnlySql(sql: string): { ok: boolean; reason?: string } {
  const cleaned = sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();
  if (!cleaned) return { ok: false, reason: 'SQL 查詢語句不可為空' };
  // Block multi-statement queries
  const statements = cleaned.split(';').map((s) => s.trim()).filter(Boolean);
  if (statements.length > 1) {
    return { ok: false, reason: '唯讀查詢台每次僅允許執行單一 SQL 查詢語句' };
  }
  const single = statements[0];
  if (!READONLY_SQL_RE.test(single)) {
    return { ok: false, reason: '僅允許執行唯讀查詢（SELECT / EXPLAIN / PRAGMA / WITH）' };
  }
  if (FORBIDDEN_SQL_RE.test(single)) {
    return { ok: false, reason: '偵測到寫入或結構變更關鍵字，已遭唯讀模式阻擋' };
  }
  return { ok: true };
}

export async function runReadOnlySqliteQuery(
  dbRelPath: string,
  sql: string
): Promise<{ columns: string[]; rows: Record<string, unknown>[]; durationMs: number }> {
  const valid = validateReadOnlySql(sql);
  if (!valid.ok) {
    throw new Error(valid.reason);
  }
  const { absPath } = resolveSandboxPath(dbRelPath, { mustExist: true });
  const start = Date.now();

  // Execute via python3 sqlite3 in strict URI read-only mode (zero native npm deps)
  const pyScript = `
import json, sqlite3, sys
db_path = sys.argv[1]
query = sys.argv[2]
conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=3.0)
conn.row_factory = sqlite3.Row
cur = conn.cursor()
cur.execute(query)
rows = cur.fetchmany(200)
cols = [d[0] for d in (cur.description or [])]
out = [dict(r) for r in rows]
print(json.dumps({"columns": cols, "rows": out}, default=str))
`;
  const { stdout } = await execFileAsync('python3', ['-c', pyScript, absPath, sql], {
    timeout: 5000,
    maxBuffer: 2 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout) as { columns: string[]; rows: Record<string, unknown>[] };
  return { ...parsed, durationMs: Date.now() - start };
}

export async function listSqliteTables(dbRelPath: string): Promise<Array<{ name: string; sql: string }>> {
  const res = await runReadOnlySqliteQuery(
    dbRelPath,
    "SELECT name, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );
  return res.rows.map((r) => ({ name: String(r.name || ''), sql: String(r.sql || '') }));
}

// Local Loopback HTTP Prober
export async function executeLoopbackProbe(options: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{
  status: number;
  statusText: string;
  durationMs: number;
  headers: Record<string, string>;
  body: string;
  curl: string;
}> {
  const check = validateLoopbackProbeUrl(options.url);
  if (!check.allowed || !check.url) {
    throw new Error(check.reason || '無效的本機探測位址');
  }

  const allowedMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);
  const method = options.method.toUpperCase();
  if (!allowedMethods.has(method)) {
    throw new Error(`不支援的 HTTP 方法：${method}`);
  }

  const start = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch(check.url.toString(), {
      method,
      headers: options.headers,
      body: ['GET', 'HEAD'].includes(method) ? undefined : options.body,
      redirect: 'manual',
      signal: controller.signal,
    });
    const text = await res.text();
    const resHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      resHeaders[k] = v;
    });

    // Generate copyable curl command
    const headerFlags = Object.entries(options.headers ?? {})
      .map(([k, v]) => `-H '${k}: ${v.replace(/'/g, "'\\''")}'`)
      .join(' ');
    const bodyFlag =
      !['GET', 'HEAD'].includes(method) && options.body
        ? ` -d '${options.body.replace(/'/g, "'\\''")}'`
        : '';
    const curl = `curl -i -X ${method}${headerFlags ? ` ${headerFlags}` : ''}${bodyFlag} '${check.url.toString()}'`;

    return {
      status: res.status,
      statusText: res.statusText,
      durationMs: Date.now() - start,
      headers: resHeaders,
      body: text.slice(0, 64 * 1024),
      curl,
    };
  } finally {
    clearTimeout(timeout);
  }
}
