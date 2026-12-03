export type Role = 'viewer' | 'operator' | 'admin';

export type AttachMode = 'in-process' | 'uds-attach' | 'front-proxy' | 'standalone';

export type CommandPolicy = 'readonly' | 'standard' | 'unrestricted';

export type FilesMode = 'rw' | 'ro';

export type AiProviderType = 'local-analyzer' | 'openai-compatible' | 'gemini' | 'anthropic';

export type AiToolMode = 'chat_only' | 'read_only' | 'supervised_agent';

export type AiKeyMode = 'vault' | 'session';

export interface CommandPreset {
  id: string;
  label: string;
  category: 'quick' | 'discovered' | 'project' | 'custom';
  command: string;
  description?: string;
  cwd?: string;
  source?: string;
  tags?: string[];
}

export interface ManagedServiceConfig {
  name: string;
  label: string;
  command: string;
  cwd?: string;
  env?: Record<string, string>;
  dependsOn?: string[];
  healthUrl?: string;
  port?: number;
  protected?: boolean;
}

export interface ManagedServiceState {
  name: string;
  label: string;
  status: 'running' | 'stopped' | 'degraded' | 'starting';
  pid?: number;
  port?: number;
  healthUrl?: string;
  uptimeSec: number;
  protected: boolean;
  lastCheckedAt: string;
  logPath?: string;
}

export interface AiStudioConfig {
  projectName: string;
  mode: AttachMode;
  server: {
    basePath: string;
    legacyAliases: string[];
    trustProxy: boolean;
  };
  security: {
    authMode: 'optional-token' | 'required-token';
    commandPolicy: CommandPolicy;
    filesMode: FilesMode;
    allowLocalAiEndpoints: boolean;
    enablePty: boolean;
  };
  workspace: {
    root: string;
    extraAllowedRoots: string[];
    protectedWritePaths: string[];
    quickJumps: string[];
  };
  monitor: {
    sampleIntervalMs: number;
    historyPoints: number;
    thresholds: {
      memoryWarnPct: number;
      memoryCritPct: number;
      diskWarnPct: number;
    };
  };
  runner: {
    defaultTimeoutMs: number;
    maxConcurrentRuns: number;
    autoDiscoverScripts: boolean;
    presets: CommandPreset[];
  };
  ai: {
    defaultRedaction: boolean;
    maxContextBytes: number;
    enableToolCalling: boolean;
    toolApprovalPolicy: 'write-and-exec' | 'all' | 'none';
  };
  services: ManagedServiceConfig[];
}

export interface DiscoveredStack {
  id: string;
  name: string;
  indicatorFile: string;
  scriptsCount: number;
}

export interface TelemetryPoint {
  ts: number;
  timeLabel: string;
  cpuPct: number;
  memPct: number;
  memUsedMB: number;
  memTotalMB: number;
  diskPct: number;
  rxKBps: number;
  txKBps: number;
  load1: number;
  eventLoopLagMs: number;
  activeRuns: number;
}

export interface MonitorSnapshot {
  timestamp: string;
  hostname: string;
  platform: string;
  arch: string;
  nodeVersion: string;
  uptimeSec: number;
  memorySource: 'Container cgroup v2' | 'Container cgroup v1' | 'Host OS';
  cpuCores: number;
  cpuPct: number;
  loadAvg: [number, number, number];
  memory: {
    usedBytes: number;
    totalBytes: number;
    freeBytes: number;
    usedPct: number;
    processRssBytes: number;
    heapUsedBytes: number;
    heapTotalBytes: number;
  };
  disk: {
    path: string;
    usedBytes: number;
    totalBytes: number;
    freeBytes: number;
    usedPct: number;
  };
  network: {
    rxKBps: number;
    txKBps: number;
  };
  activeRuns: number;
  alerts: Array<{
    id: string;
    level: 'warn' | 'crit';
    metric: 'memory' | 'disk' | 'service';
    message: string;
  }>;
  services: ManagedServiceState[];
  history: TelemetryPoint[];
}

export interface ProcessInfo {
  pid: number;
  ppid: number;
  user: string;
  cpuPct: number;
  memPct: number;
  rssKB: number;
  stat: string;
  elapsed: string;
  command: string;
  isProtected: boolean;
  isWorkspaceRelated: boolean;
}

export interface ListeningPortInfo {
  protocol: string;
  address: string;
  port: number;
  pid: number | null;
  processName: string;
  isProtected: boolean;
}

export interface EnvDiagnostics {
  toolchains: Array<{
    name: string;
    available: boolean;
    version: string;
  }>;
  envVars: Array<{
    key: string;
    value: string;
    masked: boolean;
  }>;
  workspaceRoot: string;
  stacks: DiscoveredStack[];
}

export interface RunSummary {
  parser: string;
  status: 'pass' | 'fail' | 'info';
  passed?: number;
  failed?: number;
  skipped?: number;
  highlights: string[];
}

export interface CommandRunRecord {
  id: string;
  command: string;
  displayLabel?: string;
  cwd: string;
  cwdAfter?: string;
  status: 'running' | 'completed' | 'failed' | 'aborted' | 'timeout';
  exitCode: number | null;
  signal?: string | null;
  startedAt: string;
  finishedAt?: string;
  durationMs: number;
  pid?: number;
  outputPreview: string;
  totalBytes: number;
  spilledToDisk: boolean;
  logFile?: string;
  summary?: RunSummary;
  riskLevel: 'safe' | 'elevated' | 'blocked';
  triggeredBy: Role;
}

export interface CommandSnippet {
  id: string;
  name: string;
  category: string;
  command: string;
  description?: string;
  tags: string[];
  isPipeline?: boolean;
  steps?: Array<{ label: string; command: string; stopOnError?: boolean }>;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduledTask {
  id: string;
  name: string;
  command: string;
  intervalSec: number;
  enabled: boolean;
  lastRunAt?: string;
  lastStatus?: 'completed' | 'failed' | 'running';
  nextRunAt?: string;
  lastRunId?: string;
}

export interface WorkspaceEntry {
  name: string;
  path: string;
  type: 'file' | 'directory' | 'symlink';
  size: number;
  mtimeIso: string;
  mode: string;
  gitStatus?: 'M' | 'A' | '?' | 'D' | 'R';
  isHidden: boolean;
  isIgnored: boolean;
  isProtected: boolean;
  extension: string;
}

export interface FileReadResult {
  path: string;
  name: string;
  size: number;
  mtimeIso: string;
  etag: string;
  isBinary: boolean;
  isTruncated: boolean;
  isSensitive: boolean;
  isProtected: boolean;
  lineEnding: 'LF' | 'CRLF' | 'MIXED';
  totalLines: number;
  offset: number;
  chunkSize: number;
  content: string;
  hexPreview?: string;
  mimeType: string;
  archiveEntries?: Array<{ name: string; size: number }>;
  sha256?: string;
}

export interface TrashItem {
  id: string;
  originalPath: string;
  name: string;
  type: 'file' | 'directory';
  size: number;
  deletedAt: string;
}

export interface SearchMatch {
  path: string;
  line?: number;
  column?: number;
  preview?: string;
}

export interface AiProfile {
  id: string;
  name: string;
  provider: AiProviderType;
  baseUrl: string;
  apiKeyMasked: string;
  hasApiKey: boolean;
  needsKeyReentry?: boolean;
  apiKeyMode: AiKeyMode;
  model: string;
  extraHeaders: Record<string, string>;
  params: {
    temperature: number;
    maxTokens: number;
    topP: number;
    timeoutMs: number;
    systemPrompt: string;
  };
  isDefault?: boolean;
  updatedAt: string;
}

export interface AiContextAttachment {
  id: string;
  kind: 'file' | 'run' | 'log' | 'monitor';
  title: string;
  subtitle?: string;
  content: string;
  path?: string;
  redactedCount?: number;
}

export interface AiToolCallRecord {
  callId: string;
  name: string;
  args: Record<string, unknown>;
  requiresApproval: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'completed' | 'failed';
  summary?: string;
  output?: string;
}

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  reasoning?: string;
  attachments?: AiContextAttachment[];
  toolCalls?: AiToolCallRecord[];
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  model?: string;
  durationMs?: number;
  redactedCount?: number;
  createdAt: string;
}

export interface AiConversation {
  id: string;
  title: string;
  pinned: boolean;
  profileId: string;
  toolMode: AiToolMode;
  systemPresetId?: string;
  messages: AiMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface AuditEntry {
  eventId: string;
  timestamp: string;
  actorRole: Role;
  clientIp: string;
  action: string;
  target: string;
  status: 'ok' | 'denied' | 'error';
  meta?: Record<string, unknown>;
}

export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  oldLineNo: number | null;
  newLineNo: number | null;
  text: string;
}

export interface LogSource {
  id: string;
  name: string;
  path: string;
  kind: 'service' | 'workspace' | 'runtime';
  size: number;
  mtimeIso: string;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    requestId: string;
  };
}
