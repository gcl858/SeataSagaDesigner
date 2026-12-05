import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface LocalToolchainCapabilities {
  available: boolean;
  javaVersion: string | null;
  mavenVersion: string | null;
  reason?: string;
}

export interface LocalVerifyRequestFile {
  path: string;
  content: string;
}

export interface LocalVerifyResult {
  ok: boolean;
  goal: 'test-compile' | 'test';
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
  error?: string;
}

const MAX_FILES = 400;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const VERIFY_TIMEOUT_MS = 90_000;
const ALLOWED_GOALS = new Set(['test-compile', 'test']);

async function runToolVersion(cmd: string, args: string[]): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: 5_000,
      shell: false,
      maxBuffer: 256 * 1024,
    });
    const combined = `${stdout}\n${stderr}`.trim();
    const firstLine = combined.split(/\r?\n/).find((l) => l.trim().length > 0);
    return firstLine ? firstLine.trim() : null;
  } catch {
    return null;
  }
}

export async function probeLocalToolchain(): Promise<LocalToolchainCapabilities> {
  const [javaVersion, mavenVersion] = await Promise.all([
    runToolVersion('java', ['-version']),
    runToolVersion('mvn', ['-version']),
  ]);

  if (!javaVersion || !mavenVersion) {
    return {
      available: false,
      javaVersion,
      mavenVersion,
      reason: !javaVersion && !mavenVersion
        ? 'JDK and Maven are not installed in this runtime environment.'
        : !javaVersion
          ? 'JDK (java) is not installed in this runtime environment.'
          : 'Maven (mvn) is not installed in this runtime environment.',
    };
  }

  return {
    available: true,
    javaVersion,
    mavenVersion,
  };
}

function assertSafeRelativePath(relPath: string): string {
  if (!relPath || typeof relPath !== 'string') {
    throw new Error('Invalid empty file path');
  }
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (
    normalized.includes('..') ||
    normalized.includes('\0') ||
    path.isAbsolute(normalized) ||
    /^[A-Za-z]:/.test(normalized)
  ) {
    throw new Error(`Rejected unsafe relative path: ${relPath}`);
  }
  return normalized;
}

export async function runSandboxedMavenVerify(
  files: LocalVerifyRequestFile[],
  goal: 'test-compile' | 'test' = 'test-compile'
): Promise<LocalVerifyResult> {
  const startedAt = Date.now();
  if (!ALLOWED_GOALS.has(goal)) {
    return {
      ok: false,
      goal: 'test-compile',
      exitCode: -1,
      durationMs: 0,
      stdout: '',
      stderr: '',
      error: 'Unsupported verification goal.',
    };
  }

  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) {
    return {
      ok: false,
      goal,
      exitCode: -1,
      durationMs: 0,
      stdout: '',
      stderr: '',
      error: `File count must be between 1 and ${MAX_FILES}.`,
    };
  }

  let totalBytes = 0;
  for (const f of files) {
    if (typeof f?.path !== 'string' || typeof f?.content !== 'string') {
      return {
        ok: false,
        goal,
        exitCode: -1,
        durationMs: 0,
        stdout: '',
        stderr: '',
        error: 'Malformed file payload.',
      };
    }
    totalBytes += Buffer.byteLength(f.content, 'utf8');
    if (totalBytes > MAX_TOTAL_BYTES) {
      return {
        ok: false,
        goal,
        exitCode: -1,
        durationMs: 0,
        stdout: '',
        stderr: '',
        error: 'Generated project exceeds maximum verification size limit.',
      };
    }
  }

  const probe = await probeLocalToolchain();
  if (!probe.available) {
    return {
      ok: false,
      goal,
      exitCode: -1,
      durationMs: Date.now() - startedAt,
      stdout: '',
      stderr: '',
      error: probe.reason || 'Local Java/Maven toolchain unavailable.',
    };
  }

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'codegen-verify-'));
  const resolvedRoot = path.resolve(tmpRoot);

  try {
    for (const f of files) {
      const safeRel = assertSafeRelativePath(f.path);
      const targetPath = path.resolve(resolvedRoot, safeRel);
      if (!targetPath.startsWith(resolvedRoot + path.sep)) {
        throw new Error(`Path escapes sandbox: ${f.path}`);
      }
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, f.content, 'utf8');
    }

    const args = ['-B', '--no-transfer-progress', goal];
    try {
      const { stdout, stderr } = await execFileAsync('mvn', args, {
        cwd: resolvedRoot,
        timeout: VERIFY_TIMEOUT_MS,
        shell: false,
        maxBuffer: 4 * 1024 * 1024,
      });
      return {
        ok: true,
        goal,
        exitCode: 0,
        durationMs: Date.now() - startedAt,
        stdout: stdout.slice(-20_000),
        stderr: stderr.slice(-10_000),
      };
    } catch (err: unknown) {
      const execErr = err as { code?: number; stdout?: string; stderr?: string; message?: string };
      return {
        ok: false,
        goal,
        exitCode: typeof execErr.code === 'number' ? execErr.code : 1,
        durationMs: Date.now() - startedAt,
        stdout: String(execErr.stdout ?? '').slice(-20_000),
        stderr: String(execErr.stderr ?? execErr.message ?? '').slice(-10_000),
        error: 'Maven build exited with errors.',
      };
    }
  } finally {
    await fs.rm(resolvedRoot, { recursive: true, force: true }).catch(() => undefined);
  }
}
