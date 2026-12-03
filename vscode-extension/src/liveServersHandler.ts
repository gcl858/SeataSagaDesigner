import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  getLiveServerManager,
  type PatchLiveServersPayload,
  type StartLiveServersPayload,
} from '../../lib/projectSim/server/liveServerManager';

const MAX_CONTROL_BODY_BYTES = 16 * 1024 * 1024; // 16 MB for full project folder bundles

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_CONTROL_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

export async function handleLiveServersRequest(
  req: IncomingMessage,
  res: ServerResponse,
  parsedUrl: URL,
  log?: (message: string) => void
): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Cache-Control': 'no-store',
    });
    res.end();
    return;
  }

  const manager = getLiveServerManager();

  if (method === 'GET' || method === 'HEAD') {
    const sinceRaw = parsedUrl.searchParams.get('sinceSeq');
    const sinceSeq =
      sinceRaw !== null && sinceRaw.trim() !== '' && !Number.isNaN(Number(sinceRaw))
        ? Number(sinceRaw)
        : undefined;
    const payload = JSON.stringify(manager.getStatus(sinceSeq));
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Content-Length': Buffer.byteLength(payload),
    });
    res.end(method === 'HEAD' ? undefined : payload);
    return;
  }

  if (method === 'POST') {
    try {
      const body = (await readJsonBody(req)) as StartLiveServersPayload;
      if (!body || !Array.isArray(body.files) || body.files.length === 0) {
        sendJson(res, 400, {
          error: 'INVALID_PAYLOAD',
          message: 'Missing project files array.',
        });
        return;
      }
      const status = await manager.start(body);
      log?.(
        `Project Simulator live servers started (${status.listeners
          .map((l) => `${l.role}:${l.port}[${l.status}]`)
          .join(', ')})`
      );
      sendJson(res, 200, status);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const code = message === 'PAYLOAD_TOO_LARGE' ? 413 : message === 'INVALID_JSON' ? 400 : 500;
      sendJson(res, code, { error: 'START_FAILED', message });
    }
    return;
  }

  if (method === 'PATCH') {
    try {
      const body = (await readJsonBody(req)) as PatchLiveServersPayload;
      const status = await manager.patch(body ?? {});
      sendJson(res, 200, status);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const code = message === 'PAYLOAD_TOO_LARGE' ? 413 : message === 'INVALID_JSON' ? 400 : 500;
      sendJson(res, code, { error: 'PATCH_FAILED', message });
    }
    return;
  }

  if (method === 'DELETE') {
    try {
      const status = await manager.stop();
      log?.('Project Simulator live servers stopped.');
      sendJson(res, 200, status);
    } catch (err) {
      sendJson(res, 500, {
        error: 'STOP_FAILED',
        message: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  sendJson(res, 405, {
    error: 'METHOD_NOT_ALLOWED',
    message: `Unsupported method: ${method}`,
  });
}

export async function stopProjectSimLiveServers(): Promise<void> {
  try {
    const manager = getLiveServerManager();
    await manager.stop();
  } catch {
    // Best-effort shutdown cleanup
  }
}
