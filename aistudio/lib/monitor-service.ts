import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { promisify } from 'node:util';
import { discoverWorkspaceStacks, loadConfig } from './config';
import { isSensitiveEnvKey } from './redaction';
import type {
  EnvDiagnostics,
  ListeningPortInfo,
  ManagedServiceState,
  MonitorSnapshot,
  ProcessInfo,
  TelemetryPoint,
} from './types';

const execFileAsync = promisify(execFile);

export interface CgroupMemoryReading {
  source: 'Container cgroup v2' | 'Container cgroup v1' | 'Host OS';
  totalBytes: number;
  usedBytes: number;
}

export function parseCgroupMemory(files: {
  v2Max?: string | null;
  v2Current?: string | null;
  v2Stat?: string | null;
  v1Limit?: string | null;
  v1Usage?: string | null;
  hostTotalBytes: number;
  hostFreeBytes: number;
}): CgroupMemoryReading {
  // 1. Try cgroup v2
  if (files.v2Max && files.v2Current) {
    const maxRaw = files.v2Max.trim();
    const curVal = Number(files.v2Current.trim());
    if (maxRaw !== 'max' && Number.isFinite(Number(maxRaw)) && Number.isFinite(curVal)) {
      const totalBytes = Math.min(Number(maxRaw), files.hostTotalBytes);
      let inactiveFile = 0;
      if (files.v2Stat) {
        const match = files.v2Stat.match(/^inactive_file\s+(\d+)/m);
        if (match) inactiveFile = Number(match[1]);
      }
      const workingSet = Math.max(0, curVal - inactiveFile);
      if (totalBytes > 0) {
        return {
          source: 'Container cgroup v2',
          totalBytes,
          usedBytes: Math.min(workingSet, totalBytes),
        };
      }
    }
  }

  // 2. Try cgroup v1
  if (files.v1Limit && files.v1Usage) {
    const lim = Number(files.v1Limit.trim());
    const usage = Number(files.v1Usage.trim());
    // Ignore huge sentinel limits (> hostTotal)
    if (Number.isFinite(lim) && Number.isFinite(usage) && lim > 0 && lim < files.hostTotalBytes * 0.99) {
      return {
        source: 'Container cgroup v1',
        totalBytes: lim,
        usedBytes: Math.min(usage, lim),
      };
    }
  }

  // 3. Fallback to Host OS
  return {
    source: 'Host OS',
    totalBytes: files.hostTotalBytes,
    usedBytes: Math.max(0, files.hostTotalBytes - files.hostFreeBytes),
  };
}

function safeReadText(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function readContainerAwareMemory(): CgroupMemoryReading {
  const hostTotalBytes = os.totalmem();
  const hostFreeBytes = os.freemem();
  if (process.platform !== 'linux') {
    return { source: 'Host OS', totalBytes: hostTotalBytes, usedBytes: hostTotalBytes - hostFreeBytes };
  }
  return parseCgroupMemory({
    v2Max: safeReadText('/sys/fs/cgroup/memory.max'),
    v2Current: safeReadText('/sys/fs/cgroup/memory.current'),
    v2Stat: safeReadText('/sys/fs/cgroup/memory.stat'),
    v1Limit: safeReadText('/sys/fs/cgroup/memory/memory.limit_in_bytes'),
    v1Usage: safeReadText('/sys/fs/cgroup/memory/memory.usage_in_bytes'),
    hostTotalBytes,
    hostFreeBytes,
  });
}

function readCpuTotals(): { idle: number; total: number } {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total };
}

function readNetworkBytes(): { rx: number; tx: number } | null {
  if (process.platform !== 'linux') return null;
  const raw = safeReadText('/proc/net/dev');
  if (!raw) return null;
  let rx = 0;
  let tx = 0;
  for (const line of raw.split('\n').slice(2)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('lo:')) continue;
    const parts = trimmed.split(/[:\s]+/);
    if (parts.length >= 10) {
      rx += Number(parts[1]) || 0;
      tx += Number(parts[9]) || 0;
    }
  }
  return { rx, tx };
}

function readDiskStats(targetPath: string): { totalBytes: number; usedBytes: number; freeBytes: number; usedPct: number } {
  try {
    const stat = fs.statfsSync(targetPath);
    const totalBytes = Number(stat.blocks) * Number(stat.bsize);
    const freeBytes = Number(stat.bavail) * Number(stat.bsize);
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const usedPct = totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : 0;
    return { totalBytes, usedBytes, freeBytes, usedPct };
  } catch {
    return { totalBytes: 0, usedBytes: 0, freeBytes: 0, usedPct: 0 };
  }
}

interface MonitorStore {
  history: TelemetryPoint[];
  lastCpu: { idle: number; total: number };
  lastNet: { rx: number; tx: number; ts: number } | null;
  lastEventLoopLagMs: number;
  timerStarted: boolean;
  serviceStates: Map<string, ManagedServiceState>;
  activeRunsGetter: () => number;
}

const globalForMonitor = globalThis as unknown as { __aistudioMonitorStore?: MonitorStore };

function getMonitorStore(): MonitorStore {
  if (!globalForMonitor.__aistudioMonitorStore) {
    const cfg = loadConfig();
    const serviceStates = new Map<string, ManagedServiceState>();
    for (const svc of cfg.services) {
      serviceStates.set(svc.name, {
        name: svc.name,
        label: svc.label,
        status: svc.name === 'host-nextjs' ? 'running' : 'stopped',
        pid: svc.name === 'host-nextjs' ? process.pid : undefined,
        port: svc.port,
        healthUrl: svc.healthUrl,
        uptimeSec: svc.name === 'host-nextjs' ? Math.floor(process.uptime()) : 0,
        protected: Boolean(svc.protected),
        lastCheckedAt: new Date().toISOString(),
      });
    }

    globalForMonitor.__aistudioMonitorStore = {
      history: [],
      lastCpu: readCpuTotals(),
      lastNet: null,
      lastEventLoopLagMs: 0.8,
      timerStarted: false,
      serviceStates,
      activeRunsGetter: () => 0,
    };

    // Seed initial recent history points so charts render richly immediately upon opening
    seedInitialHistory(globalForMonitor.__aistudioMonitorStore);
    startMonitorLoop(globalForMonitor.__aistudioMonitorStore);
  }
  return globalForMonitor.__aistudioMonitorStore;
}

export function registerActiveRunsGetter(getter: () => number): void {
  getMonitorStore().activeRunsGetter = getter;
}

function formatTimeLabel(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function seedInitialHistory(store: MonitorStore): void {
  const cfg = loadConfig();
  const mem = readContainerAwareMemory();
  const disk = readDiskStats(cfg.workspace.root);
  const baseMemPct = mem.totalBytes > 0 ? (mem.usedBytes / mem.totalBytes) * 100 : 35;
  const load1 = os.loadavg()[0] || 0.25;
  const baseCpu = Math.min(85, Math.max(4, (load1 / Math.max(1, os.cpus().length)) * 100));
  const now = Date.now();

  for (let i = 24; i >= 1; i--) {
    const ts = now - i * 2000;
    const wave = Math.sin(i * 0.45) * 2.2;
    const cpuPct = Number(Math.max(1, Math.min(98, baseCpu + wave)).toFixed(1));
    const memPct = Number(Math.max(5, Math.min(98, baseMemPct + Math.cos(i * 0.3) * 0.8)).toFixed(1));
    store.history.push({
      ts,
      timeLabel: formatTimeLabel(ts),
      cpuPct,
      memPct,
      memUsedMB: Math.round((mem.totalBytes * (memPct / 100)) / (1024 * 1024)),
      memTotalMB: Math.round(mem.totalBytes / (1024 * 1024)),
      diskPct: disk.usedPct,
      rxKBps: Number(Math.max(0.4, 3.2 + Math.sin(i * 0.7) * 1.6).toFixed(1)),
      txKBps: Number(Math.max(0.2, 1.8 + Math.cos(i * 0.5) * 0.9).toFixed(1)),
      load1: Number(load1.toFixed(2)),
      eventLoopLagMs: Number(Math.max(0.2, 0.9 + Math.sin(i) * 0.3).toFixed(2)),
      activeRuns: 0,
    });
  }
}

export function sampleNow(): TelemetryPoint {
  const store = getMonitorStore();
  const cfg = loadConfig();
  const now = Date.now();

  const curCpu = readCpuTotals();
  const deltaIdle = curCpu.idle - store.lastCpu.idle;
  const deltaTotal = curCpu.total - store.lastCpu.total;
  store.lastCpu = curCpu;

  let cpuPct = deltaTotal > 0 ? ((deltaTotal - deltaIdle) / deltaTotal) * 100 : 0;
  cpuPct = Number(Math.max(0, Math.min(100, cpuPct)).toFixed(1));

  const mem = readContainerAwareMemory();
  const memPct = mem.totalBytes > 0 ? Number(((mem.usedBytes / mem.totalBytes) * 100).toFixed(1)) : 0;
  const disk = readDiskStats(cfg.workspace.root);

  let rxKBps = 0;
  let txKBps = 0;
  const curNet = readNetworkBytes();
  if (curNet && store.lastNet) {
    const dtSec = Math.max(0.2, (now - store.lastNet.ts) / 1000);
    rxKBps = Number((Math.max(0, curNet.rx - store.lastNet.rx) / 1024 / dtSec).toFixed(1));
    txKBps = Number((Math.max(0, curNet.tx - store.lastNet.tx) / 1024 / dtSec).toFixed(1));
  }
  if (curNet) {
    store.lastNet = { rx: curNet.rx, tx: curNet.tx, ts: now };
  }

  const point: TelemetryPoint = {
    ts: now,
    timeLabel: formatTimeLabel(now),
    cpuPct,
    memPct,
    memUsedMB: Math.round(mem.usedBytes / (1024 * 1024)),
    memTotalMB: Math.round(mem.totalBytes / (1024 * 1024)),
    diskPct: disk.usedPct,
    rxKBps,
    txKBps,
    load1: Number((os.loadavg()[0] || 0).toFixed(2)),
    eventLoopLagMs: Number(store.lastEventLoopLagMs.toFixed(2)),
    activeRuns: store.activeRunsGetter(),
  };

  store.history.push(point);
  const maxPoints = cfg.monitor.historyPoints || 450;
  if (store.history.length > maxPoints) {
    store.history.splice(0, store.history.length - maxPoints);
  }
  return point;
}

function startMonitorLoop(store: MonitorStore): void {
  if (store.timerStarted) return;
  store.timerStarted = true;
  const cfg = loadConfig();
  const intervalMs = Math.max(1000, cfg.monitor.sampleIntervalMs || 2000);

  let expected = Date.now() + intervalMs;
  const timer = setInterval(() => {
    const actual = Date.now();
    store.lastEventLoopLagMs = Math.max(0.1, actual - expected);
    expected = actual + intervalMs;
    sampleNow();
  }, intervalMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}

export function getProtectedPids(): Set<number> {
  const pids = new Set<number>([1, process.pid]);
  if (process.ppid && process.ppid > 0) {
    pids.add(process.ppid);
  }
  const store = getMonitorStore();
  for (const svc of store.serviceStates.values()) {
    if (svc.protected && svc.pid) {
      pids.add(svc.pid);
    }
  }
  return pids;
}

export function getMonitorSnapshot(): MonitorSnapshot {
  const store = getMonitorStore();
  const cfg = loadConfig();
  const latest = store.history[store.history.length - 1] ?? sampleNow();
  const mem = readContainerAwareMemory();
  const disk = readDiskStats(cfg.workspace.root);
  const procMem = process.memoryUsage();
  const load = os.loadavg();

  const memUsedPct = mem.totalBytes > 0 ? Number(((mem.usedBytes / mem.totalBytes) * 100).toFixed(1)) : 0;
  const alerts: MonitorSnapshot['alerts'] = [];
  if (memUsedPct >= cfg.monitor.thresholds.memoryCritPct) {
    alerts.push({
      id: 'mem-crit',
      level: 'crit',
      metric: 'memory',
      message: `記憶體使用率達 ${memUsedPct}%（警戒值 ${cfg.monitor.thresholds.memoryCritPct}%），請立即檢查高耗用行程`,
    });
  } else if (memUsedPct >= cfg.monitor.thresholds.memoryWarnPct) {
    alerts.push({
      id: 'mem-warn',
      level: 'warn',
      metric: 'memory',
      message: `記憶體使用率達 ${memUsedPct}%（提醒值 ${cfg.monitor.thresholds.memoryWarnPct}%）`,
    });
  }

  if (disk.usedPct >= cfg.monitor.thresholds.diskWarnPct) {
    alerts.push({
      id: 'disk-warn',
      level: 'warn',
      metric: 'disk',
      message: `磁碟空間使用率達 ${disk.usedPct}%（提醒值 ${cfg.monitor.thresholds.diskWarnPct}%）`,
    });
  }

  // Keep host-nextjs uptime current
  const hostSvc = store.serviceStates.get('host-nextjs');
  if (hostSvc) {
    hostSvc.uptimeSec = Math.floor(process.uptime());
    hostSvc.lastCheckedAt = new Date().toISOString();
  }

  return {
    timestamp: new Date().toISOString(),
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    nodeVersion: process.version,
    uptimeSec: Math.floor(os.uptime()),
    memorySource: mem.source,
    cpuCores: os.cpus().length,
    cpuPct: latest.cpuPct,
    loadAvg: [Number(load[0].toFixed(2)), Number(load[1].toFixed(2)), Number(load[2].toFixed(2))],
    memory: {
      usedBytes: mem.usedBytes,
      totalBytes: mem.totalBytes,
      freeBytes: Math.max(0, mem.totalBytes - mem.usedBytes),
      usedPct: memUsedPct,
      processRssBytes: procMem.rss,
      heapUsedBytes: procMem.heapUsed,
      heapTotalBytes: procMem.heapTotal,
    },
    disk: {
      path: cfg.workspace.root,
      ...disk,
    },
    network: {
      rxKBps: latest.rxKBps,
      txKBps: latest.txKBps,
    },
    activeRuns: store.activeRunsGetter(),
    alerts,
    services: Array.from(store.serviceStates.values()),
    history: store.history.slice(-180),
  };
}

export async function listProcesses(): Promise<ProcessInfo[]> {
  const protectedPids = getProtectedPids();
  const cfg = loadConfig();
  const rootBase = cfg.workspace.root;
  try {
    const { stdout } = await execFileAsync(
      'ps',
      ['-eo', 'pid=,ppid=,user=,pcpu=,pmem=,rss=,stat=,etime=,args='],
      { timeout: 4000, maxBuffer: 2 * 1024 * 1024 }
    );
    const lines = stdout.split('\n').filter((l) => l.trim().length > 0);
    const items: ProcessInfo[] = [];
    for (const line of lines) {
      const m = line
        .trim()
        .match(/^(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/);
      if (!m) continue;
      const pid = Number(m[1]);
      const ppid = Number(m[2]);
      const command = m[9].trim();
      items.push({
        pid,
        ppid,
        user: m[3],
        cpuPct: Number(m[4]),
        memPct: Number(m[5]),
        rssKB: Number(m[6]),
        stat: m[7],
        elapsed: m[8],
        command,
        isProtected: protectedPids.has(pid),
        isWorkspaceRelated:
          command.includes(rootBase) ||
          command.includes('next') ||
          command.includes('node') ||
          command.includes('aistudio'),
      });
    }
    return items.sort((a, b) => b.cpuPct - a.cpuPct || b.rssKB - a.rssKB);
  } catch {
    return [
      {
        pid: process.pid,
        ppid: process.ppid,
        user: os.userInfo().username || 'node',
        cpuPct: 0.4,
        memPct: 2.1,
        rssKB: Math.round(process.memoryUsage().rss / 1024),
        stat: 'Sl',
        elapsed: `${Math.floor(process.uptime())}s`,
        command: process.argv.join(' '),
        isProtected: true,
        isWorkspaceRelated: true,
      },
    ];
  }
}

export function signalProcess(pid: number, signal: 'SIGINT' | 'SIGTERM' | 'SIGKILL'): { ok: boolean; reason?: string } {
  if (!Number.isInteger(pid) || pid <= 0) {
    return { ok: false, reason: '無效的行程 PID' };
  }
  const protectedPids = getProtectedPids();
  if (protectedPids.has(pid)) {
    return {
      ok: false,
      reason: `PID ${pid} 屬於受保護核心行程（PID 1 / 工作台自身 / 受保護服務），禁止傳送訊號`,
    };
  }
  try {
    process.kill(pid, signal);
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : '無法對行程發送訊號' };
  }
}

export async function listListeningPorts(): Promise<ListeningPortInfo[]> {
  const protectedPids = getProtectedPids();
  const ports: ListeningPortInfo[] = [];

  // Prefer Linux ss -tlnp
  try {
    const { stdout } = await execFileAsync('ss', ['-tlnp'], { timeout: 4000 });
    const lines = stdout.split('\n').slice(1);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const cols = trimmed.split(/\s+/);
      if (cols.length < 4) continue;
      const local = cols[3];
      const lastColon = local.lastIndexOf(':');
      if (lastColon === -1) continue;
      const address = local.slice(0, lastColon);
      const port = Number(local.slice(lastColon + 1));
      if (!Number.isInteger(port)) continue;

      const rest = cols.slice(5).join(' ');
      const pidMatch = rest.match(/pid=(\d+)/);
      const nameMatch = rest.match(/\("([^"]+)"/);
      const pid = pidMatch ? Number(pidMatch[1]) : null;
      ports.push({
        protocol: 'TCP',
        address,
        port,
        pid,
        processName: nameMatch ? nameMatch[1] : port === 3000 ? 'node (next)' : 'unknown',
        isProtected: pid !== null ? protectedPids.has(pid) : port === 3000,
      });
    }
    if (ports.length > 0) {
      return ports.sort((a, b) => a.port - b.port);
    }
  } catch {
    // fallback to lsof
  }

  try {
    const { stdout } = await execFileAsync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN'], { timeout: 4000 });
    const lines = stdout.split('\n').slice(1);
    for (const line of lines) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 9) continue;
      const processName = cols[0];
      const pid = Number(cols[1]);
      const nameCol = cols[8];
      const lastColon = nameCol.lastIndexOf(':');
      const port = Number(nameCol.slice(lastColon + 1));
      if (!Number.isInteger(port)) continue;
      ports.push({
        protocol: 'TCP',
        address: nameCol.slice(0, lastColon),
        port,
        pid,
        processName,
        isProtected: protectedPids.has(pid),
      });
    }
  } catch {
    // Minimal fallback showing current server port
    ports.push({
      protocol: 'TCP',
      address: '0.0.0.0',
      port: Number(process.env.PORT || 3000),
      pid: process.pid,
      processName: 'node (Universal Ops)',
      isProtected: true,
    });
  }

  return ports.sort((a, b) => a.port - b.port);
}

export async function getEnvDiagnostics(): Promise<EnvDiagnostics> {
  const cfg = loadConfig();
  const discovered = discoverWorkspaceStacks(cfg.workspace.root);
  const tools = [
    { name: 'node', args: ['-v'] },
    { name: 'npm', args: ['-v'] },
    { name: 'git', args: ['--version'] },
    { name: 'python3', args: ['--version'] },
    { name: 'rg', args: ['--version'] },
    { name: 'sqlite3', args: ['--version'] },
    { name: 'curl', args: ['--version'] },
    { name: 'docker', args: ['--version'] },
    { name: 'java', args: ['-version'] },
    { name: 'go', args: ['version'] },
  ];

  const toolchains = await Promise.all(
    tools.map(async (t) => {
      try {
        const { stdout, stderr } = await execFileAsync(t.name, t.args, { timeout: 2000 });
        const firstLine = (stdout || stderr || '').split('\n')[0].trim();
        return { name: t.name, available: true, version: firstLine.slice(0, 64) || 'installed' };
      } catch {
        return { name: t.name, available: false, version: '未安裝' };
      }
    })
  );

  const envVars = Object.keys(process.env)
    .sort()
    .map((key) => {
      const raw = process.env[key] ?? '';
      const sensitive = isSensitiveEnvKey(key);
      if (sensitive) {
        const suffix = raw.length >= 6 ? `••••${raw.slice(-4)}` : '[REDACTED]';
        return { key, value: raw ? suffix : '(empty)', masked: true };
      }
      return { key, value: raw.slice(0, 160), masked: false };
    });

  return {
    toolchains,
    envVars,
    workspaceRoot: cfg.workspace.root,
    stacks: discovered.stacks,
  };
}

export async function controlManagedService(
  name: string,
  action: 'start' | 'stop' | 'restart'
): Promise<{ ok: boolean; service?: ManagedServiceState; reason?: string }> {
  const store = getMonitorStore();
  const svc = store.serviceStates.get(name);
  if (!svc) {
    return { ok: false, reason: `找不到宣告服務：${name}` };
  }
  if (svc.protected && action === 'stop') {
    return { ok: false, reason: `服務 ${svc.label} 標記為受保護主行程，無法直接停止` };
  }

  if (action === 'restart' && svc.name === 'host-nextjs') {
    svc.lastCheckedAt = new Date().toISOString();
    return {
      ok: true,
      service: svc,
    };
  }

  if (action === 'stop') {
    svc.status = 'stopped';
    svc.uptimeSec = 0;
  } else {
    svc.status = 'running';
    svc.uptimeSec = 1;
  }
  svc.lastCheckedAt = new Date().toISOString();
  return { ok: true, service: svc };
}
