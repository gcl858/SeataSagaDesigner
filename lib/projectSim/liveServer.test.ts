import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  expandOpenApiServerUrl,
  matchLiveRoute,
  planLiveServerListeners,
} from './liveServerPlanner';
import { ProjectSimulatorSession } from './projectSession';
import { ProjectLiveServerManager } from './server/liveServerManager';
import type { LiveRouteSpec, VirtualProjectFile } from './types';

function readDirRecursive(dir: string, baseDir = dir): VirtualProjectFile[] {
  const out: VirtualProjectFile[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...readDirRecursive(full, baseDir));
    } else if (entry.isFile()) {
      out.push({
        path: path.relative(baseDir, full).replace(/\\/g, '/'),
        content: fs.readFileSync(full, 'utf8'),
      });
    }
  }
  return out;
}

const OMNI_DIR = path.join(process.cwd(), 'examples', 'features', 'omni-cash-transaction');

function localHttpRequest(
  port: number,
  reqPath: string,
  options?: { method?: string; headers?: Record<string, string>; body?: string }
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  // Ensure loopback requests bypass any ambient HTTP_PROXY in sandboxed CI/container environments
  const prevNoProxy = process.env.NO_PROXY;
  const prevNoProxyLower = process.env.no_proxy;
  if (!prevNoProxy?.includes('127.0.0.1')) {
    process.env.NO_PROXY = prevNoProxy ? `${prevNoProxy},127.0.0.1,localhost` : '127.0.0.1,localhost';
  }
  if (!prevNoProxyLower?.includes('127.0.0.1')) {
    process.env.no_proxy = prevNoProxyLower
      ? `${prevNoProxyLower},127.0.0.1,localhost`
      : '127.0.0.1,localhost';
  }

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method: options?.method ?? 'GET',
        headers: options?.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        );
      }
    );
    req.on('error', reject);
    if (options?.body) req.write(options.body);
    req.end();
  });
}

describe('Live HTTP Server Planner & Route Matcher', () => {
  it('expands OpenAPI 3.0 servers[].variables defaults', () => {
    const expanded = expandOpenApiServerUrl({
      url: 'http://localhost:{port}/{env}',
      variables: {
        port: { default: '9090' },
        env: { default: 'v2' },
      },
    });
    expect(expanded).toBe('http://localhost:9090/v2');
  });

  it('plans omni-cash-transaction onto :8080 (Entry) and :8091 (Host) and respects portOverrides', () => {
    const files = readDirRecursive(OMNI_DIR);
    const session = new ProjectSimulatorSession(files, { sourceLabel: 'omni-cash-transaction' });

    const defaultPlan = planLiveServerListeners(
      session.getEffectiveEntryOps(),
      session.mockServer.getExternalOps()
    );
    expect(defaultPlan.length).toBe(2);
    expect(defaultPlan[0].role).toBe('entry');
    expect(defaultPlan[0].specPort).toBe(8080);
    expect(defaultPlan[0].port).toBe(8080);
    expect(defaultPlan[1].role).toBe('host');
    expect(defaultPlan[1].specPort).toBe(8091);
    expect(defaultPlan[1].port).toBe(8091);

    const overriddenPlan = planLiveServerListeners(
      session.getEffectiveEntryOps(),
      session.mockServer.getExternalOps(),
      { 8080: 18080, 8091: 18091 }
    );
    expect(overriddenPlan[0].port).toBe(18080);
    expect(overriddenPlan[1].port).toBe(18091);
  });

  it('prefers static segments over {param} templates and returns 405 / 404 accurately', () => {
    const routes: LiveRouteSpec[] = [
      {
        id: '1',
        kind: 'entry',
        opId: 'getById',
        refKey: 'getById',
        method: 'GET',
        fullPath: '/api/v1/orders/{orderId}',
        rawPath: '/orders/{orderId}',
        basePath: '/api/v1',
        specFile: 'orders.yaml',
      },
      {
        id: '2',
        kind: 'entry',
        opId: 'getLatest',
        refKey: 'getLatest',
        method: 'GET',
        fullPath: '/api/v1/orders/latest',
        rawPath: '/orders/latest',
        basePath: '/api/v1',
        specFile: 'orders.yaml',
      },
    ];

    const staticHit = matchLiveRoute('GET', '/api/v1/orders/latest', routes);
    expect(staticHit.status).toBe('MATCHED');
    if (staticHit.status === 'MATCHED') {
      expect(staticHit.route.opId).toBe('getLatest');
    }

    const paramHit = matchLiveRoute('GET', '/api/v1/orders/ORD%20123', routes);
    expect(paramHit.status).toBe('MATCHED');
    if (paramHit.status === 'MATCHED') {
      expect(paramHit.route.opId).toBe('getById');
      expect(paramHit.pathParams.orderId).toBe('ORD 123');
    }

    const wrongMethod = matchLiveRoute('DELETE', '/api/v1/orders/latest', routes);
    expect(wrongMethod.status).toBe('METHOD_NOT_ALLOWED');
    if (wrongMethod.status === 'METHOD_NOT_ALLOWED') {
      expect(wrongMethod.allowedMethods).toEqual(['GET']);
    }

    const missing = matchLiveRoute('GET', '/api/v1/unknown', routes);
    expect(missing.status).toBe('NOT_FOUND');
  });
});

describe('ProjectLiveServerManager Real HTTP E2E', () => {
  it('binds real HTTP ports for omni-cash-transaction Entry + Host APIs, handles curl/fetch calls, live PATCH chaos, and delta sync', async () => {
    const files = readDirRecursive(OMNI_DIR);
    const manager = new ProjectLiveServerManager();
    const entryPort = 18880;
    const hostPort = 18891;

    try {
      const started = await manager.start({
        projectId: 'omni-cash-transaction',
        files,
        portOverrides: { 8080: entryPort, 8091: hostPort },
      });

      expect(started.running).toBe(true);
      expect(started.listeners.length).toBe(2);
      expect(started.listeners.every((l) => l.status === 'LISTENING')).toBe(true);

      // 1. Diagnostics endpoint /__sim/routes
      const routesRes = await localHttpRequest(entryPort, '/__sim/routes');
      expect(routesRes.status).toBe(200);
      const routesJson = JSON.parse(routesRes.body) as { routes: Array<{ opId: string }> };
      expect(routesJson.routes.some((r) => r.opId === 'executeOmniRepayment')).toBe(true);

      // 2. Real HTTP POST to Entry API -> Full Seata Saga Execution
      const seq = 'LIVEHTTP00000001';
      const payload = {
        partyId: 'A123456789',
        branchCode: '070',
        transactionDate: '20260805',
        transactionDateTime: '15061655',
        postingDayType: 'A',
        postingDate: '20260805',
        paymentSourceCode: '2500P',
        operationType: 'A',
        amount: '0000010000',
        sequenceNumber: seq,
        originalSequenceNumber: null,
      };
      const execRes = await localHttpRequest(
        entryPort,
        '/Omni/5234567890123456/Repayment/Execute',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      expect(execRes.status).toBe(200);
      const execBody = JSON.parse(execRes.body) as Record<string, unknown>;
      expect(execBody.finalStatus).toBe('SUCCESS');

      // 3. Duplicate businessKey returns 409 via real HTTP
      const dupRes = await localHttpRequest(
        entryPort,
        '/Omni/5234567890123456/Repayment/Execute',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      expect(dupRes.status).toBe(409);

      // 4. Real HTTP GET Query API (exact path from specs/internal/omni_repayment_api.yaml)
      const queryRes = await localHttpRequest(
        entryPort,
        `/Omni/5234567890123456/Repayment/${seq}`
      );
      expect(queryRes.status).toBe(200);
      const queryBody = JSON.parse(queryRes.body) as Record<string, unknown>;
      expect(queryBody.found).toBe(true);
      expect(queryBody.finalStatus).toBe('SUCCESS');

      // 5. Direct Host Mock API call hitting SpringEL sentinel rule (amount=0000000001 -> E0024)
      const hostRes = await localHttpRequest(
        hostPort,
        '/CoreAccount/5234567890123456/CashDeposit/Execute',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, amount: '0000000001' }),
        }
      );
      expect(hostRes.status).toBe(200);
      const hostBody = JSON.parse(hostRes.body) as {
        status: number;
        errors?: Array<{ error_code: string }>;
      };
      expect(hostBody.status).toBe(1);
      expect(hostBody.errors?.[0]?.error_code).toBe('E0024');

      // 6. Hot PATCH Chaos Override (no restart needed!)
      await manager.patch({
        chaosOverrides: [{ key: 'executeCoreCashDeposit', mode: 'FORCE_HTTP', httpCode: 503 }],
      });
      const chaosRes = await localHttpRequest(
        hostPort,
        '/CoreAccount/5234567890123456/CashDeposit/Execute',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      expect(chaosRes.status).toBe(503);

      // 7. Delta sync into a browser ProjectSimulatorSession
      const snap = manager.getStatus(0);
      expect(snap.delta).toBeDefined();
      const browserSession = new ProjectSimulatorSession(files);
      const addedLogs = browserSession.mockServer.mergeExternalTrafficLogs(snap.delta!.trafficLogs);
      const mergedState = browserSession.stateStore.mergeSnapshot(snap.delta!.stateSnapshot);
      expect(addedLogs).toBeGreaterThanOrEqual(4);
      expect(mergedState).toBe(true);
      expect(browserSession.stateStore.listRootInstances().some((i) => i.businessKey === seq)).toBe(
        true
      );
    } finally {
      const stopped = await manager.stop();
      expect(stopped.running).toBe(false);
    }
  });

  it('gracefully reports PORT_IN_USE without crashing when a port is already occupied', async () => {
    const blocker = http.createServer((_req, res) => res.end('busy'));
    const blockedPort = await new Promise<number>((resolve) => {
      blocker.listen(0, '127.0.0.1', () => {
        const addr = blocker.address();
        resolve(typeof addr === 'object' && addr ? addr.port : 19999);
      });
    });

    const manager = new ProjectLiveServerManager();
    try {
      const files = readDirRecursive(OMNI_DIR);
      const snap = await manager.start({
        projectId: 'omni-cash-transaction',
        files,
        portOverrides: { 8080: blockedPort, 8091: 18899 },
      });
      const entryListener = snap.listeners.find((l) => l.specPort === 8080);
      const hostListener = snap.listeners.find((l) => l.specPort === 8091);
      expect(entryListener?.status).toBe('PORT_IN_USE');
      expect(hostListener?.status).toBe('LISTENING');
    } finally {
      await manager.stop();
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  });
});
