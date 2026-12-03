import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config';
import { getProtectedPids, registerActiveRunsGetter } from './monitor-service';
import { appendJsonl, ensureRuntimeSubdir, readJsonFile, readJsonlTail, writeJsonAtomic } from './storage';
import type {
  CommandPolicy,
  CommandRunRecord,
  CommandSnippet,
  Role,
  RunSummary,
  ScheduledTask,
} from './types';

const MEM_OUTPUT_LIMIT_BYTES = 1024 * 1024; // 1 MB in-memory before spilling to disk

export interface CommandEvaluation {
  allowed: boolean;
  riskLevel: 'safe' | 'elevated' | 'blocked';
  reason?: string;
  requiresConfirmation?: boolean;
}

const FATAL_COMMAND_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|-rf|-fr)\s+(\/|\/*\s*$|\/\*|\.\.\/)/i, reason: '偵測到破壞性根目錄刪除指令 (rm -rf /)' },
  { re: /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/, reason: '偵測到 Fork Bomb 資源耗盡攻擊指令' },
  { re: /\bmkfs(\.[a-z0-9]+)?\b/i, reason: '禁止格式化檔案系統 (mkfs)' },
  { re: /\bdd\s+[^\n]*\bof=\/dev\/(sd|nvme|hd|xvd|vd|disk)/i, reason: '禁止直接覆寫實體磁碟裝置 (dd of=/dev/...)' },
  { re: />\s*\/dev\/(sd|nvme|hd|xvd|vd)/i, reason: '禁止重導向寫入磁碟裝置' },
  { re: /\b(shutdown|reboot|halt|poweroff)\b/i, reason: '禁止從網頁終端執行系統關機或重啟指令' },
];

const HIGH_RISK_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\brm\s+-[a-zA-Z]*r/i, reason: '包含遞迴刪除 (rm -r)' },
  { re: /\bgit\s+reset\s+--hard\b/i, reason: '將捨棄未提交變更 (git reset --hard)' },
  { re: /\bgit\s+clean\s+-[a-zA-Z]*f/i, reason: '將永久清除未追蹤檔案 (git clean -f)' },
  { re: /\bchmod\s+-R\b/i, reason: '包含遞迴權限變更 (chmod -R)' },
  { re: /\bkill\s+-9\b|\bkillall\b|\bpkill\b/i, reason: '包含強制終止行程指令' },
  { re: /\bdrop\s+(table|database)\b/i, reason: '包含資料庫破壞性操作' },
];

const READONLY_ALLOWED_PREFIXES = [
  'ls',
  'pwd',
  'echo',
  'cat',
  'head',
  'tail',
  'wc',
  'du',
  'df',
  'ps',
  'ss',
  'uname',
  'hostname',
  'date',
  'whoami',
  'id',
  'env',
  'node -v',
  'npm -v',
  'git status',
  'git log',
  'git diff',
  'git branch',
  'rg ',
  'grep ',
  'find ',
];

export function evaluateCommandSafety(
  command: string,
  policy: CommandPolicy,
  protectedPids: Set<number> = new Set([1, process.pid])
): CommandEvaluation {
  const trimmed = command.trim();
  if (!trimmed) {
    return { allowed: false, riskLevel: 'blocked', reason: '指令內容不可為空' };
  }

  // Always check protected PIDs in explicit kill commands
  const killMatches = trimmed.matchAll(/\bkill\s+(?:-[A-Z0-9]+\s+)?(\d+)/gi);
  for (const m of killMatches) {
    const pid = Number(m[1]);
    if (protectedPids.has(pid)) {
      return {
        allowed: false,
        riskLevel: 'blocked',
        reason: `禁止終止受保護行程 PID ${pid}`,
      };
    }
  }

  if (policy !== 'unrestricted') {
    for (const rule of FATAL_COMMAND_PATTERNS) {
      if (rule.re.test(trimmed)) {
        return { allowed: false, riskLevel: 'blocked', reason: rule.reason };
      }
    }
  }

  if (policy === 'readonly') {
    const hasShellMeta = /[;&|`$<>]/.test(trimmed);
    const allowedPrefix = READONLY_ALLOWED_PREFIXES.some(
      (p) => trimmed === p.trim() || trimmed.startsWith(p.endsWith(' ') ? p : `${p} `)
    );
    if (hasShellMeta || !allowedPrefix) {
      return {
        allowed: false,
        riskLevel: 'blocked',
        reason: '目前為 readonly 安全策略，僅允許執行唯讀診斷指令',
      };
    }
    return { allowed: true, riskLevel: 'safe' };
  }

  if (policy === 'standard') {
    for (const rule of HIGH_RISK_PATTERNS) {
      if (rule.re.test(trimmed)) {
        return {
          allowed: true,
          riskLevel: 'elevated',
          requiresConfirmation: true,
          reason: rule.reason,
        };
      }
    }
  }

  return { allowed: true, riskLevel: 'safe' };
}

export interface TemplateVariable {
  name: string;
  defaultValue: string;
}

export function extractTemplateVariables(template: string): TemplateVariable[] {
  const seen = new Map<string, string>();
  const re = /\{\{([A-Z0-9_]+)(?::([^}]*))?\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(template)) !== null) {
    const name = match[1];
    const defVal = match[2] ?? '';
    if (!seen.has(name)) {
      seen.set(name, defVal);
    }
  }
  return Array.from(seen.entries()).map(([name, defaultValue]) => ({ name, defaultValue }));
}

export function expandTemplateCommand(template: string, params: Record<string, string> = {}): string {
  return template.replace(/\{\{([A-Z0-9_]+)(?::([^}]*))?\}\}/g, (_, name: string, defVal?: string) => {
    const provided = params[name];
    if (provided !== undefined && provided !== '') {
      return provided;
    }
    return defVal ?? '';
  });
}

export function parseRunOutputSummary(output: string, exitCode: number | null): RunSummary {
  const clean = output.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');

  // 1. Node test runner / TAP
  const nodePass = clean.match(/ℹ\s*pass\s+(\d+)/i);
  const nodeFail = clean.match(/ℹ\s*fail\s+(\d+)/i);
  if (nodePass || nodeFail) {
    const passed = Number(nodePass?.[1] ?? 0);
    const failed = Number(nodeFail?.[1] ?? 0);
    return {
      parser: 'node-test-parser',
      status: failed === 0 && exitCode === 0 ? 'pass' : 'fail',
      passed,
      failed,
      highlights: [`通過 ${passed} 項測試`, ...(failed > 0 ? [`失敗 ${failed} 項測試`] : [])],
    };
  }

  // 2. Maven
  if (/BUILD SUCCESS|BUILD FAILURE/.test(clean)) {
    const ok = /BUILD SUCCESS/.test(clean);
    const runMatch = clean.match(/Tests run:\s*(\d+),\s*Failures:\s*(\d+),\s*Errors:\s*(\d+),\s*Skipped:\s*(\d+)/);
    const total = runMatch ? Number(runMatch[1]) : 0;
    const failed = runMatch ? Number(runMatch[2]) + Number(runMatch[3]) : 0;
    const skipped = runMatch ? Number(runMatch[4]) : 0;
    return {
      parser: 'maven-parser',
      status: ok ? 'pass' : 'fail',
      passed: Math.max(0, total - failed - skipped),
      failed,
      skipped,
      highlights: [ok ? 'Maven BUILD SUCCESS' : 'Maven BUILD FAILURE'],
    };
  }

  // 3. Pytest
  const pyMatch = clean.match(/(\d+)\s+passed(?:,\s*(\d+)\s+failed)?(?:,\s*(\d+)\s+skipped)?/i);
  if (pyMatch) {
    const passed = Number(pyMatch[1] ?? 0);
    const failed = Number(pyMatch[2] ?? 0);
    const skipped = Number(pyMatch[3] ?? 0);
    return {
      parser: 'pytest-parser',
      status: failed === 0 && exitCode === 0 ? 'pass' : 'fail',
      passed,
      failed,
      skipped,
      highlights: [`Pytest: ${passed} passed, ${failed} failed`],
    };
  }

  // 4. Go test
  const goPasses = (clean.match(/^ok\s+\S+/gm) || []).length;
  const goFails = (clean.match(/^FAIL\s+\S+/gm) || []).length;
  if (goPasses > 0 || goFails > 0) {
    return {
      parser: 'go-test-parser',
      status: goFails === 0 && exitCode === 0 ? 'pass' : 'fail',
      passed: goPasses,
      failed: goFails,
      highlights: [`Go packages: ${goPasses} ok, ${goFails} FAIL`],
    };
  }

  // 5. Generic markers
  const errorLines = clean
    .split('\n')
    .filter((l) => /\b(ERROR|FAIL|FATAL|Exception)\b/i.test(l))
    .slice(0, 3)
    .map((l) => l.trim().slice(0, 120));

  return {
    parser: 'generic-marker-parser',
    status: exitCode === 0 ? 'pass' : exitCode === null ? 'info' : 'fail',
    highlights:
      errorLines.length > 0
        ? errorLines
        : [exitCode === 0 ? '指令已順利完成 (exit 0)' : `指令結束代碼 ${exitCode ?? 'N/A'}`],
  };
}

interface ActiveRunContext {
  record: CommandRunRecord;
  child: ChildProcess;
  chunks: Array<{ ts: number; stream: 'stdout' | 'stderr' | 'system'; text: string }>;
  listeners: Set<(evt: { type: string; data: unknown }) => void>;
  spillStream?: fs.WriteStream;
  timeoutHandle?: ReturnType<typeof setTimeout>;
}

interface RunnerStore {
  active: Map<string, ActiveRunContext>;
  recentCache: Map<string, { record: CommandRunRecord; chunks: ActiveRunContext['chunks'] }>;
  schedules: Map<string, ScheduledTask>;
  scheduleTimers: Map<string, ReturnType<typeof setInterval>>;
  currentCwd: string;
}

const globalForRunner = globalThis as unknown as { __aistudioRunnerStore?: RunnerStore };

function getRunsDir(): string {
  return ensureRuntimeSubdir('runs');
}

function getRunsIndexPath(): string {
  return path.join(getRunsDir(), 'index.jsonl');
}

function getSnippetsPath(): string {
  return path.join(ensureRuntimeSubdir(), 'snippets.json');
}

function getSchedulesPath(): string {
  return path.join(ensureRuntimeSubdir(), 'schedules.json');
}

function getRunnerStore(): RunnerStore {
  if (!globalForRunner.__aistudioRunnerStore) {
    const cfg = loadConfig();
    const store: RunnerStore = {
      active: new Map(),
      recentCache: new Map(),
      schedules: new Map(),
      scheduleTimers: new Map(),
      currentCwd: cfg.workspace.root,
    };

    // Seed default snippets if empty
    const snippetsPath = getSnippetsPath();
    if (!fs.existsSync(snippetsPath)) {
      const defaultSnippets: CommandSnippet[] = [
        {
          id: 'snip-health-pipeline',
          name: '完整健康與品質檢查 Pipeline',
          category: 'pipeline',
          command: 'npm run lint && npx --yes tsx --test aistudio/lib/*.test.ts',
          description: '依序執行程式碼靜態檢查與核心安全單元測試',
          tags: ['quality', 'pipeline'],
          isPipeline: true,
          steps: [
            { label: 'Step 1: ESLint 檢查', command: 'npm run lint', stopOnError: true },
            { label: 'Step 2: 安全與邏輯單元測試', command: 'npx --yes tsx --test aistudio/lib/*.test.ts', stopOnError: true },
          ],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'snip-find-large-files',
          name: '掃描大型檔案（參數化範本）',
          category: 'diagnostics',
          command: 'find {{TARGET_DIR:.}} -maxdepth {{DEPTH:3}} -type f -not -path "*/node_modules/*" -not -path "*/.next/*" -exec ls -lh {} + 2>/dev/null | sort -k5 -hr | head -n {{TOP:10}}',
          description: '找出指定目錄下體積最大的檔案清單',
          tags: ['disk', 'template'],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'snip-port-check',
          name: '本地服務端點探測',
          category: 'network',
          command: 'curl -sS -w "\\nHTTP %{http_code} · %{time_total}s\\n" http://127.0.0.1:{{PORT:3000}}{{PATH:/aistudio/api/meta}} | head -c 600',
          description: '快速確認本機端點回應狀態與延遲',
          tags: ['http', 'template'],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ];
      writeJsonAtomic(snippetsPath, defaultSnippets);
    }

    // Load schedules
    const savedSchedules = readJsonFile<ScheduledTask[]>(getSchedulesPath(), [
      {
        id: 'sched-workspace-check',
        name: '工作區磁碟與 Node 狀態巡檢',
        command: 'echo "[巡檢 $(date +%H:%M:%S)]" && df -h . | tail -n 1 && node -v',
        intervalSec: 300,
        enabled: false,
      },
    ]);
    for (const s of savedSchedules) {
      store.schedules.set(s.id, s);
      if (s.enabled) {
        armScheduleTimer(store, s);
      }
    }

    globalForRunner.__aistudioRunnerStore = store;
    registerActiveRunsGetter(() => store.active.size);
  }
  return globalForRunner.__aistudioRunnerStore;
}

function armScheduleTimer(store: RunnerStore, task: ScheduledTask): void {
  const existing = store.scheduleTimers.get(task.id);
  if (existing) clearInterval(existing);
  if (!task.enabled) return;

  const ms = Math.max(15, task.intervalSec) * 1000;
  task.nextRunAt = new Date(Date.now() + ms).toISOString();
  const timer = setInterval(() => {
    const current = store.schedules.get(task.id);
    if (!current || !current.enabled) return;
    current.lastRunAt = new Date().toISOString();
    current.nextRunAt = new Date(Date.now() + ms).toISOString();
    const started = startCommandRun({
      command: current.command,
      displayLabel: `[排程] ${current.name}`,
      role: 'admin',
      confirmed: true,
    });
    if (started.ok && started.record) {
      current.lastRunId = started.record.id;
      current.lastStatus = 'running';
    }
    persistSchedules(store);
  }, ms);

  if (typeof timer.unref === 'function') timer.unref();
  store.scheduleTimers.set(task.id, timer);
}

function persistSchedules(store: RunnerStore): void {
  writeJsonAtomic(getSchedulesPath(), Array.from(store.schedules.values()));
}

export function getRunnerOverview(): {
  currentCwd: string;
  policy: CommandPolicy;
  presets: ReturnType<typeof loadConfig>['runner']['presets'];
  activeRuns: CommandRunRecord[];
  history: CommandRunRecord[];
} {
  const store = getRunnerStore();
  const cfg = loadConfig();
  const activeRuns = Array.from(store.active.values()).map((a) => a.record);
  const persisted = readJsonlTail<CommandRunRecord>(getRunsIndexPath(), 120).reverse();

  // Merge without duplicating active runs
  const activeIds = new Set(activeRuns.map((r) => r.id));
  const history = [...activeRuns, ...persisted.filter((r) => !activeIds.has(r.id))].slice(0, 100);

  return {
    currentCwd: store.currentCwd,
    policy: cfg.security.commandPolicy,
    presets: cfg.runner.presets,
    activeRuns,
    history,
  };
}

export function startCommandRun(options: {
  command: string;
  displayLabel?: string;
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  params?: Record<string, string>;
  confirmed?: boolean;
  role: Role;
}): {
  ok: boolean;
  record?: CommandRunRecord;
  requiresConfirmation?: boolean;
  reason?: string;
  code?: string;
} {
  const store = getRunnerStore();
  const cfg = loadConfig();

  if (store.active.size >= cfg.runner.maxConcurrentRuns) {
    return {
      ok: false,
      code: 'MAX_CONCURRENCY',
      reason: `已達最大同時執行上限 (${cfg.runner.maxConcurrentRuns})，請待現有任務完成或先中止`,
    };
  }

  const expandedCommand = expandTemplateCommand(options.command, options.params);
  const evaluation = evaluateCommandSafety(expandedCommand, cfg.security.commandPolicy, getProtectedPids());

  if (!evaluation.allowed) {
    return {
      ok: false,
      code: 'COMMAND_BLOCKED',
      reason: evaluation.reason || '指令違反安全策略',
    };
  }

  if (evaluation.requiresConfirmation && !options.confirmed) {
    return {
      ok: false,
      code: 'CONFIRMATION_REQUIRED',
      requiresConfirmation: true,
      reason: `高風險指令需二次確認：${evaluation.reason}`,
    };
  }

  // Validate CWD stays inside workspace root
  const rootReal = fs.realpathSync(cfg.workspace.root);
  const requestedCwd = options.cwd ? path.resolve(rootReal, options.cwd) : store.currentCwd;
  let safeCwd = rootReal;
  try {
    const resolvedCwd = fs.realpathSync(requestedCwd);
    if (resolvedCwd === rootReal || resolvedCwd.startsWith(rootReal + path.sep)) {
      safeCwd = resolvedCwd;
    }
  } catch {
    safeCwd = rootReal;
  }

  const runId = `run_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const sentinel = `__AISTUDIO_CWD_${crypto.randomBytes(6).toString('hex')}__`;
  const wrappedCmd = `${expandedCommand}\n__aistudio_ec=$?\nprintf "\\n${sentinel}%s${sentinel}\\n" "$PWD"\nexit $__aistudio_ec`;

  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? cfg.runner.defaultTimeoutMs, 5000), 30 * 60_000);
  const startedMs = Date.now();

  const mergedEnv: NodeJS.ProcessEnv = {
    ...process.env,
    FORCE_COLOR: '1',
    TERM: 'xterm-256color',
    ...(options.env ?? {}),
  };

  const child = spawn('bash', ['-c', wrappedCmd], {
    cwd: safeCwd,
    env: mergedEnv,
    detached: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const record: CommandRunRecord = {
    id: runId,
    command: expandedCommand,
    displayLabel: options.displayLabel,
    cwd: safeCwd,
    status: 'running',
    exitCode: null,
    startedAt: new Date(startedMs).toISOString(),
    durationMs: 0,
    pid: child.pid,
    outputPreview: '',
    totalBytes: 0,
    spilledToDisk: false,
    riskLevel: evaluation.riskLevel,
    triggeredBy: options.role,
  };

  const ctx: ActiveRunContext = {
    record,
    child,
    chunks: [],
    listeners: new Set(),
  };

  store.active.set(runId, ctx);

  const emit = (type: string, data: unknown) => {
    for (const listener of ctx.listeners) {
      try {
        listener({ type, data });
      } catch {
        // ignore broken listener
      }
    }
  };

  let sentinelCarry = '';

  const handleStreamChunk = (stream: 'stdout' | 'stderr', buf: Buffer) => {
    let text = buf.toString('utf8');
    if (stream === 'stdout') {
      const combined = sentinelCarry + text;
      const startIdx = combined.indexOf(sentinel);
      if (startIdx !== -1) {
        const endIdx = combined.indexOf(sentinel, startIdx + sentinel.length);
        if (endIdx !== -1) {
          const capturedCwd = combined.slice(startIdx + sentinel.length, endIdx).trim();
          if (capturedCwd) {
            record.cwdAfter = capturedCwd;
            // Persist CWD if inside workspace
            try {
              const realAfter = fs.realpathSync(capturedCwd);
              if (realAfter === rootReal || realAfter.startsWith(rootReal + path.sep)) {
                store.currentCwd = realAfter;
              }
            } catch {
              // ignore deleted cwd
            }
          }
          text = combined.slice(0, startIdx) + combined.slice(endIdx + sentinel.length);
          sentinelCarry = '';
        } else {
          // Wait for closing sentinel in next chunk
          sentinelCarry = combined.slice(startIdx);
          text = combined.slice(0, startIdx);
        }
      } else {
        // Keep trailing partial prefix if matches start of sentinel
        sentinelCarry = '';
        text = combined;
      }
    }

    if (!text) return;

    const bytes = Buffer.byteLength(text, 'utf8');
    record.totalBytes += bytes;

    // Spill to disk if exceeding 1 MB to prevent Node OOM
    if (record.totalBytes > MEM_OUTPUT_LIMIT_BYTES) {
      if (!record.spilledToDisk) {
        record.spilledToDisk = true;
        const logFile = path.join(getRunsDir(), `${runId}.log`);
        record.logFile = logFile;
        ctx.spillStream = fs.createWriteStream(logFile, { flags: 'a' });
        for (const prev of ctx.chunks) {
          ctx.spillStream.write(prev.text);
        }
      }
      ctx.spillStream?.write(text);
      // Keep sliding tail in memory
      if (ctx.chunks.length > 400) {
        ctx.chunks.splice(0, 200);
      }
    }

    const chunkItem = { ts: Date.now(), stream, text };
    ctx.chunks.push(chunkItem);
    record.outputPreview = (record.outputPreview + text).slice(-16000);
    record.durationMs = Date.now() - startedMs;

    emit('chunk', chunkItem);
  };

  child.stdout?.on('data', (chunk: Buffer) => handleStreamChunk('stdout', chunk));
  child.stderr?.on('data', (chunk: Buffer) => handleStreamChunk('stderr', chunk));

  ctx.timeoutHandle = setTimeout(() => {
    record.status = 'timeout';
    killProcessGroup(child.pid, 'SIGKILL');
    handleStreamChunk('stderr', Buffer.from(`\n[AI Studio Runner] 指令執行逾時 (${Math.round(timeoutMs / 1000)}s)，已自動終止行程群組。\n`));
  }, timeoutMs);

  child.on('close', (code, signal) => {
    if (ctx.timeoutHandle) clearTimeout(ctx.timeoutHandle);
    ctx.spillStream?.end();

    record.exitCode = code;
    record.signal = signal;
    record.finishedAt = new Date().toISOString();
    record.durationMs = Date.now() - startedMs;

    if (record.status === 'running') {
      record.status = code === 0 ? 'completed' : 'failed';
    }
    record.summary = parseRunOutputSummary(record.outputPreview, code);

    // Save full output to log file if not already spilled so reload can read full output
    if (!record.logFile) {
      const logFile = path.join(getRunsDir(), `${runId}.log`);
      record.logFile = logFile;
      try {
        fs.writeFileSync(logFile, ctx.chunks.map((c) => c.text).join(''), 'utf8');
      } catch {
        // ignore
      }
    }

    store.active.delete(runId);
    store.recentCache.set(runId, { record, chunks: ctx.chunks });
    if (store.recentCache.size > 40) {
      const oldestKey = store.recentCache.keys().next().value;
      if (oldestKey) store.recentCache.delete(oldestKey);
    }

    appendJsonl(getRunsIndexPath(), record);
    emit('done', { record });
    ctx.listeners.clear();
  });

  child.on('error', (err) => {
    handleStreamChunk('stderr', Buffer.from(`\n[Runner Error] ${err.message}\n`));
  });

  return { ok: true, record };
}

function killProcessGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (!pid) return;
  try {
    // Negative PID kills the entire detached process group (no orphan children)
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // already exited
    }
  }
}

export function abortCommandRun(
  runId: string,
  signal: 'SIGINT' | 'SIGTERM' | 'SIGKILL' = 'SIGTERM'
): { ok: boolean; reason?: string } {
  const store = getRunnerStore();
  const ctx = store.active.get(runId);
  if (!ctx) {
    return { ok: false, reason: '找不到正在執行中的任務' };
  }
  ctx.record.status = 'aborted';
  killProcessGroup(ctx.child.pid, signal);
  return { ok: true };
}

export function writeRunStdin(runId: string, input: string): { ok: boolean; reason?: string } {
  const store = getRunnerStore();
  const ctx = store.active.get(runId);
  if (!ctx || !ctx.child.stdin || !ctx.child.stdin.writable) {
    return { ok: false, reason: '目標指令目前未在執行或標準輸入已關閉' };
  }
  ctx.child.stdin.write(input);
  const echo = { ts: Date.now(), stream: 'system' as const, text: `> [stdin] ${input}` };
  ctx.chunks.push(echo);
  for (const l of ctx.listeners) l({ type: 'chunk', data: echo });
  return { ok: true };
}

export function getRunDetails(runId: string): {
  record: CommandRunRecord;
  chunks: Array<{ ts: number; stream: 'stdout' | 'stderr' | 'system'; text: string }>;
} | null {
  const store = getRunnerStore();
  const active = store.active.get(runId);
  if (active) return { record: active.record, chunks: active.chunks };

  const cached = store.recentCache.get(runId);
  if (cached) return cached;

  const history = readJsonlTail<CommandRunRecord>(getRunsIndexPath(), 200);
  const found = history.find((r) => r.id === runId);
  if (!found) return null;

  let text = found.outputPreview;
  if (found.logFile && fs.existsSync(found.logFile)) {
    try {
      const stat = fs.statSync(found.logFile);
      if (stat.size <= 256 * 1024) {
        text = fs.readFileSync(found.logFile, 'utf8');
      } else {
        const fd = fs.openSync(found.logFile, 'r');
        const buf = Buffer.alloc(128 * 1024);
        const bytesRead = fs.readSync(fd, buf, 0, buf.length, stat.size - buf.length);
        fs.closeSync(fd);
        text = `[輸出過大 (${Math.round(stat.size / 1024)} KB)，以下顯示最後 128 KB，可下載完整日誌]\n` +
          buf.subarray(0, bytesRead).toString('utf8');
      }
    } catch {
      // fallback to preview
    }
  }

  return {
    record: found,
    chunks: [{ ts: Date.parse(found.startedAt) || Date.now(), stream: 'stdout', text }],
  };
}

export function getRunLogFilePath(runId: string): string | null {
  const safeId = runId.replace(/[^a-zA-Z0-9_-]/g, '');
  const candidate = path.join(getRunsDir(), `${safeId}.log`);
  return fs.existsSync(candidate) ? candidate : null;
}

export function subscribeRunStream(
  runId: string,
  listener: (evt: { type: string; data: unknown }) => void
): (() => void) | null {
  const store = getRunnerStore();
  const active = store.active.get(runId);
  if (!active) return null;
  active.listeners.add(listener);
  return () => {
    active.listeners.delete(listener);
  };
}

// Snippets CRUD
export function listSnippets(): CommandSnippet[] {
  getRunnerStore();
  return readJsonFile<CommandSnippet[]>(getSnippetsPath(), []);
}

export function saveSnippet(snippet: Omit<CommandSnippet, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): CommandSnippet {
  const list = listSnippets();
  const now = new Date().toISOString();
  if (snippet.id) {
    const idx = list.findIndex((s) => s.id === snippet.id);
    if (idx !== -1) {
      const updated: CommandSnippet = { ...list[idx], ...snippet, id: snippet.id, updatedAt: now };
      list[idx] = updated;
      writeJsonAtomic(getSnippetsPath(), list);
      return updated;
    }
  }
  const created: CommandSnippet = {
    ...snippet,
    id: `snip_${crypto.randomBytes(4).toString('hex')}`,
    tags: snippet.tags ?? [],
    createdAt: now,
    updatedAt: now,
  };
  list.unshift(created);
  writeJsonAtomic(getSnippetsPath(), list);
  return created;
}

export function deleteSnippet(id: string): boolean {
  const list = listSnippets();
  const next = list.filter((s) => s.id !== id);
  if (next.length === list.length) return false;
  writeJsonAtomic(getSnippetsPath(), next);
  return true;
}

// Schedules CRUD
export function listSchedules(): ScheduledTask[] {
  return Array.from(getRunnerStore().schedules.values());
}

export function upsertSchedule(input: Omit<ScheduledTask, 'id'> & { id?: string }): ScheduledTask {
  const store = getRunnerStore();
  const id = input.id || `sched_${crypto.randomBytes(4).toString('hex')}`;
  const existing = store.schedules.get(id);
  const task: ScheduledTask = {
    ...(existing ?? {}),
    ...input,
    id,
    intervalSec: Math.max(15, Number(input.intervalSec) || 60),
  };
  store.schedules.set(id, task);
  armScheduleTimer(store, task);
  persistSchedules(store);
  return task;
}

export function deleteSchedule(id: string): boolean {
  const store = getRunnerStore();
  const timer = store.scheduleTimers.get(id);
  if (timer) {
    clearInterval(timer);
    store.scheduleTimers.delete(id);
  }
  const deleted = store.schedules.delete(id);
  if (deleted) persistSchedules(store);
  return deleted;
}
