import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { SagaGraph } from '../../saga/types';
import { matchLiveRoute, planLiveServerListeners } from '../liveServerPlanner';
import { ProjectSimulatorSession } from '../projectSession';
import { generateUuid } from '../spelEngine';
import type {
  ChaosOverride,
  EntryExecutionResponse,
  LiveListenerStatus,
  LiveServerStatusSnapshot,
  MockRule,
  PlannedPortListener,
  ProjectSimConfig,
  VirtualProjectFile,
} from '../types';

const BIND_HOST = '127.0.0.1';
const MAX_REQUEST_BODY_BYTES = 2 * 1024 * 1024; // 2 MB guard

export interface StartLiveServersPayload {
  projectId: string;
  sourceLabel?: string;
  files: VirtualProjectFile[];
  config?: Partial<ProjectSimConfig>;
  rulesByOp?: Record<string, MockRule[]>;
  chaosOverrides?: ChaosOverride[];
  designerSyncEnabled?: boolean;
  designerGraphs?: Record<string, SagaGraph>;
  portOverrides?: Record<number, number>;
}

export interface PatchLiveServersPayload {
  config?: Partial<ProjectSimConfig>;
  rulesByOp?: Record<string, MockRule[]>;
  chaosOverrides?: ChaosOverride[];
  designerSyncEnabled?: boolean;
  designerGraphs?: Record<string, SagaGraph>;
  action?: 'reset-state' | 'recover-forward' | 'recover-compensate';
  instanceId?: string;
}

interface ActiveListenerHandle {
  plan: PlannedPortListener;
  server: http.Server | null;
  status: LiveListenerStatus;
}

function setCorsHeaders(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Correlation-Id, X-Idempotency-Mode, X-Business-Key, X-Mock-Scenario, X-Mock-Delay-Ms, X-Tenant-Id'
  );
  res.setHeader(
    'Access-Control-Expose-Headers',
    'X-Correlation-Id, X-Final-Http-Code, X-Idempotent-Replay, X-Mock-Override'
  );
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  extraHeaders?: Record<string, string>
): void {
  setCorsHeaders(res);
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      if (v !== undefined) res.setHeader(k, v);
    }
  }
  if (statusCode === 204 && (body === '' || body === null || body === undefined)) {
    res.writeHead(204);
    res.end();
    return;
  }
  const serialized = typeof body === 'string' ? body : JSON.stringify(body ?? {});
  res.setHeader(
    'Content-Type',
    typeof body === 'string' && !serialized.startsWith('{') && !serialized.startsWith('[')
      ? 'text/plain; charset=utf-8'
      : 'application/json; charset=utf-8'
  );
  res.writeHead(statusCode);
  res.end(serialized);
}

function readRawBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_REQUEST_BODY_BYTES) {
        reject(new Error(`Request payload exceeds ${MAX_REQUEST_BODY_BYTES} bytes limit`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function flattenHeaders(raw: IncomingMessage['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (Array.isArray(v)) out[k] = v.join(', ');
    else if (typeof v === 'string') out[k] = v;
  }
  return out;
}

function closeServerImmediately(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    try {
      server.close(() => resolve());
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    } catch {
      resolve();
    }
  });
}

/**
 * Manages real `node:http` listeners bound strictly to the ports and paths declared
 * in a loaded project's OpenAPI `specs/internal` and `specs/external` definitions.
 * Server-only: NEVER import this file from client components.
 */
export class ProjectLiveServerManager {
  private sessionId: string | null = null;
  private projectId: string | null = null;
  private startedAt: string | null = null;
  private session: ProjectSimulatorSession | null = null;
  private handles: ActiveListenerHandle[] = [];
  private requestCount = 0;
  private syncSeq = 0;
  private latestEntryExecution: EntryExecutionResponse | undefined;
  private entryExecutionLog: Array<{ seq: number; execution: EntryExecutionResponse }> = [];
  private cleanupRegistered = false;

  constructor() {
    this.registerProcessCleanup();
  }

  private registerProcessCleanup(): void {
    if (this.cleanupRegistered || typeof process === 'undefined' || !process.once) return;
    this.cleanupRegistered = true;
    const shutdown = () => {
      void this.stop();
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  }

  isRunning(): boolean {
    return this.handles.some((h) => h.status.status === 'LISTENING');
  }

  getStatus(sinceSyncSeq?: number): LiveServerStatusSnapshot {
    const running = this.isRunning();
    const shouldIncludeDelta =
      Boolean(this.session) &&
      (sinceSyncSeq === undefined || this.syncSeq > sinceSyncSeq);

    const deltaExecutions =
      sinceSyncSeq === undefined
        ? this.entryExecutionLog.map((item) => item.execution)
        : this.entryExecutionLog
            .filter((item) => item.seq > sinceSyncSeq)
            .map((item) => item.execution);

    return {
      supported: true,
      running,
      sessionId: this.sessionId,
      projectId: this.projectId,
      startedAt: this.startedAt,
      requestCount: this.requestCount,
      syncSeq: this.syncSeq,
      listeners: this.handles.map((h) => ({ ...h.status })),
      ...(shouldIncludeDelta && this.session
        ? {
            delta: {
              syncSeq: this.syncSeq,
              trafficLogs: this.session.mockServer.getLogs(),
              stateSnapshot: this.session.stateStore.exportSnapshot(),
              latestEntryExecution: this.latestEntryExecution,
              entryExecutions: deltaExecutions,
            },
          }
        : {}),
    };
  }

  async start(payload: StartLiveServersPayload): Promise<LiveServerStatusSnapshot> {
    await this.stop();

    const session = new ProjectSimulatorSession(payload.files, {
      sourceLabel: payload.sourceLabel || payload.projectId,
      initialConfig: payload.config,
    });
    if (payload.rulesByOp) {
      session.mockServer.importEditableRulesMap(payload.rulesByOp);
    }
    if (Array.isArray(payload.chaosOverrides)) {
      for (const ch of payload.chaosOverrides) {
        session.mockServer.setChaosOverride(ch);
      }
    }
    if (payload.designerGraphs) {
      session.setDesignerSync(Boolean(payload.designerSyncEnabled), payload.designerGraphs);
    }

    const plans = planLiveServerListeners(
      session.getEffectiveEntryOps(),
      session.mockServer.getExternalOps(),
      payload.portOverrides
    );

    this.session = session;
    this.sessionId = `live_${generateUuid().slice(0, 8)}`;
    this.projectId = payload.projectId || session.bundle.feature.id;
    this.startedAt = new Date().toISOString();
    this.requestCount = 0;
    this.syncSeq = 1;
    this.latestEntryExecution = undefined;
    this.entryExecutionLog = [];
    this.handles = [];

    for (const plan of plans) {
      const handle = await this.bindListener(plan);
      this.handles.push(handle);
    }

    return this.getStatus();
  }

  async patch(payload: PatchLiveServersPayload): Promise<LiveServerStatusSnapshot> {
    if (!this.session) {
      return this.getStatus();
    }
    if (payload.config) {
      this.session.updateConfig(payload.config);
    }
    if (payload.rulesByOp) {
      this.session.mockServer.importEditableRulesMap(payload.rulesByOp);
    }
    if (Array.isArray(payload.chaosOverrides)) {
      this.session.mockServer.clearAllChaosOverrides();
      for (const ch of payload.chaosOverrides) {
        this.session.mockServer.setChaosOverride(ch);
      }
    }
    if (payload.designerGraphs !== undefined) {
      this.session.setDesignerSync(Boolean(payload.designerSyncEnabled), payload.designerGraphs);
    }

    if (payload.action === 'reset-state') {
      this.session.resetSessionState();
      this.latestEntryExecution = undefined;
      this.entryExecutionLog = [];
      this.requestCount = 0;
      this.syncSeq += 1;
    } else if (payload.action === 'recover-forward' && payload.instanceId) {
      await this.session.recoverInstance(payload.instanceId, 'forward');
      this.syncSeq += 1;
    } else if (payload.action === 'recover-compensate' && payload.instanceId) {
      await this.session.recoverInstance(payload.instanceId, 'compensate');
      this.syncSeq += 1;
    }

    return this.getStatus();
  }

  async stop(): Promise<LiveServerStatusSnapshot> {
    const toClose = this.handles
      .map((h) => h.server)
      .filter((s): s is http.Server => Boolean(s));

    await Promise.all(toClose.map((s) => closeServerImmediately(s)));

    this.handles = [];
    this.session = null;
    this.sessionId = null;
    this.projectId = null;
    this.startedAt = null;
    this.latestEntryExecution = undefined;
    this.entryExecutionLog = [];
    this.requestCount = 0;
    this.syncSeq += 1;

    return this.getStatus();
  }

  private bindListener(plan: PlannedPortListener): Promise<ActiveListenerHandle> {
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        void this.handleHttpRequest(plan, req, res);
      });

      const baseStatus: LiveListenerStatus = {
        specPort: plan.specPort,
        port: plan.port,
        host: BIND_HOST,
        url: `http://localhost:${plan.port}`,
        role: plan.role,
        status: 'STOPPED',
        sourceServerUrls: plan.sourceServerUrls,
        routeCount: plan.routes.length,
        routes: plan.routes,
      };

      const onError = (err: NodeJS.ErrnoException) => {
        const isAddrInUse = err.code === 'EADDRINUSE';
        resolve({
          plan,
          server: null,
          status: {
            ...baseStatus,
            status: isAddrInUse ? 'PORT_IN_USE' : 'ERROR',
            error: isAddrInUse
              ? `Port ${plan.port} is already in use (EADDRINUSE)`
              : err.message || String(err),
          },
        });
      };

      server.once('error', onError);
      server.listen(plan.port, BIND_HOST, () => {
        server.off('error', onError);
        const addr = server.address();
        const boundPort =
          addr && typeof addr === 'object' && typeof addr.port === 'number'
            ? addr.port
            : plan.port;
        resolve({
          plan: { ...plan, port: boundPort },
          server,
          status: {
            ...baseStatus,
            port: boundPort,
            url: `http://localhost:${boundPort}`,
            status: 'LISTENING',
          },
        });
      });
    });
  }

  private async handleHttpRequest(
    plan: PlannedPortListener,
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> {
    const method = (req.method || 'GET').toUpperCase();
    if (method === 'OPTIONS') {
      setCorsHeaders(res);
      res.writeHead(204);
      res.end();
      return;
    }

    const urlObj = new URL(req.url || '/', `http://localhost:${plan.port}`);
    const pathname = urlObj.pathname;

    // Built-in diagnostics route for instant `curl http://localhost:<port>/__sim/routes`
    if (method === 'GET' && pathname === '/__sim/routes') {
      sendJson(res, 200, {
        projectId: this.projectId,
        port: plan.port,
        role: plan.role,
        routes: plan.routes.map((r) => ({
          kind: r.kind,
          method: r.method,
          path: r.fullPath,
          opId: r.opId,
          workflowId: r.workflowId,
        })),
      });
      return;
    }

    if (!this.session) {
      sendJson(res, 503, { error: 'LIVE_SIMULATOR_NOT_READY', message: 'Simulator session is not active.' });
      return;
    }

    const matched = matchLiveRoute(method, pathname, plan.routes);
    if (matched.status === 'NOT_FOUND') {
      sendJson(res, 404, {
        error: 'ROUTE_NOT_FOUND',
        message: `No OpenAPI route matched ${method} ${pathname} on port ${plan.port}`,
        availableRoutes: plan.routes.map((r) => `${r.method} ${r.fullPath}`),
      });
      return;
    }
    if (matched.status === 'METHOD_NOT_ALLOWED') {
      sendJson(
        res,
        405,
        {
          error: 'METHOD_NOT_ALLOWED',
          message: `Method ${method} is not allowed for ${pathname}`,
          allowedMethods: matched.allowedMethods,
        },
        { Allow: matched.allowedMethods.join(', ') }
      );
      return;
    }

    let rawBodyText = '';
    try {
      rawBodyText = await readRawBody(req);
    } catch (err) {
      sendJson(res, 413, {
        error: 'PAYLOAD_TOO_LARGE',
        message: err instanceof Error ? err.message : 'Request body too large',
      });
      return;
    }

    const headers = flattenHeaders(req.headers);
    const queryParams: Record<string, string> = {};
    urlObj.searchParams.forEach((v, k) => {
      queryParams[k] = v;
    });

    let parsedBody: unknown = undefined;
    if (rawBodyText.trim().length > 0) {
      const ct = (headers['content-type'] ?? '').toLowerCase();
      if (ct.includes('application/x-www-form-urlencoded')) {
        const formObj: Record<string, string> = {};
        new URLSearchParams(rawBodyText).forEach((v, k) => {
          formObj[k] = v;
        });
        parsedBody = formObj;
      } else {
        try {
          parsedBody = JSON.parse(rawBodyText);
        } catch {
          parsedBody = undefined;
        }
      }
    }

    this.requestCount += 1;

    try {
      if (matched.route.kind === 'entry') {
        const entryOp = this.session
          .getEffectiveEntryOps()
          .find((o) => o.opId === matched.route.opId);
        if (!entryOp) {
          sendJson(res, 500, { error: 'ENTRY_OP_MISSING', opId: matched.route.opId });
          return;
        }
        const execRes = await this.session.executeEntry({
          op: entryOp,
          pathParams: matched.pathParams,
          queryParams,
          headers,
          body: parsedBody,
          rawBodyText: method === 'GET' || method === 'HEAD' ? undefined : rawBodyText,
          origin: 'live-server',
        });
        this.latestEntryExecution = execRes;
        this.syncSeq += 1;
        this.entryExecutionLog.push({ seq: this.syncSeq, execution: execRes });
        if (this.entryExecutionLog.length > 150) {
          this.entryExecutionLog.splice(0, this.entryExecutionLog.length - 150);
        }
        sendJson(res, execRes.httpStatus, execRes.responseBody, execRes.responseHeaders);
        return;
      }

      // Host External Mock API
      const hostBody: Record<string, unknown> =
        parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)
          ? (parsedBody as Record<string, unknown>)
          : {};
      const mockRes = await this.session.mockServer.execute(matched.route.refKey, {
        method,
        path: `${pathname}${urlObj.search}`,
        body: hostBody,
        pathParams: matched.pathParams,
        queryParams,
        headers,
        origin: 'mock-tester',
      });
      this.syncSeq += 1;
      sendJson(res, mockRes.status, mockRes.body, mockRes.headers);
    } catch (err) {
      this.syncSeq += 1;
      sendJson(res, 500, {
        error: 'LIVE_SIMULATOR_ERROR',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

declare global {
  var __seataProjectSimLiveManager: ProjectLiveServerManager | undefined;
}

export function getLiveServerManager(): ProjectLiveServerManager {
  if (!globalThis.__seataProjectSimLiveManager) {
    globalThis.__seataProjectSimLiveManager = new ProjectLiveServerManager();
  }
  return globalThis.__seataProjectSimLiveManager;
}
