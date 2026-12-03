import http, { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { AiLayoutConfig, handleAiLayoutRequest } from './aiLayoutHandler';
import { handleLiveServersRequest, stopProjectSimLiveServers } from './liveServersHandler';

export type ServerStatus = 'stopped' | 'starting' | 'running' | 'error';

export interface ServerStateSnapshot {
  status: ServerStatus;
  host: string;
  port: number | null;
  requestedPort: number;
  usedFallbackPort: boolean;
  url: string | null;
  startedAt: number | null;
  lastError: string | null;
}

export interface LocalDesignerServerOptions {
  webRoot: string;
  getAiLayoutConfig?: () => AiLayoutConfig;
  log?: (message: string) => void;
  onStateChange?: (state: ServerStateSnapshot) => void;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.yaml': 'application/yaml; charset=utf-8',
  '.yml': 'application/yaml; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const MAX_FALLBACK_OFFSET = 20;

export function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

export function resolveSafeStaticFile(webRoot: string, rawPathname: string): string | null {
  const resolvedRoot = path.resolve(webRoot);
  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }

  // Strip null bytes and normalize separators
  if (decodedPathname.includes('\0')) {
    return null;
  }

  // Normalize POSIX-style URL path relative to webRoot
  const relative = decodedPathname.replace(/^\/+/, '');
  const candidate = path.resolve(resolvedRoot, relative);

  // Strict path traversal guard
  if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
    return null;
  }

  const tryFiles: string[] = [];
  if (relative === '') {
    tryFiles.push(path.join(resolvedRoot, 'index.html'));
  } else {
    tryFiles.push(candidate);
    tryFiles.push(path.join(candidate, 'index.html'));
    if (!path.extname(candidate)) {
      tryFiles.push(`${candidate}.html`);
    }
  }

  for (const file of tryFiles) {
    if (file !== resolvedRoot && !file.startsWith(resolvedRoot + path.sep)) {
      continue;
    }
    try {
      const stat = fs.statSync(file);
      if (stat.isFile()) {
        return file;
      }
    } catch {
      // Try next candidate
    }
  }

  return null;
}

export class LocalDesignerServer {
  private readonly webRoot: string;
  private readonly getAiLayoutConfig: () => AiLayoutConfig;
  private readonly log: (message: string) => void;
  private readonly onStateChange?: (state: ServerStateSnapshot) => void;

  private server: Server | null = null;
  private activeSockets = new Set<Socket>();
  private startPromise: Promise<ServerStateSnapshot> | null = null;

  private state: ServerStateSnapshot = {
    status: 'stopped',
    host: '127.0.0.1',
    port: null,
    requestedPort: 18090,
    usedFallbackPort: false,
    url: null,
    startedAt: null,
    lastError: null,
  };

  constructor(options: LocalDesignerServerOptions) {
    this.webRoot = path.resolve(options.webRoot);
    this.getAiLayoutConfig = options.getAiLayoutConfig ?? (() => ({}));
    this.log = options.log ?? (() => {});
    this.onStateChange = options.onStateChange;
  }

  getState(): ServerStateSnapshot {
    return { ...this.state };
  }

  isRunning(): boolean {
    return this.state.status === 'running' && this.server !== null;
  }

  private updateState(partial: Partial<ServerStateSnapshot>): ServerStateSnapshot {
    this.state = { ...this.state, ...partial };
    this.onStateChange?.(this.getState());
    return this.getState();
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = (req.method || 'GET').toUpperCase();
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    const pathname = parsedUrl.pathname;

    // Health endpoint for diagnostics
    if (pathname === '/api/health' && (method === 'GET' || method === 'HEAD')) {
      const payload = JSON.stringify({
        ok: true,
        status: this.state.status,
        port: this.state.port,
        startedAt: this.state.startedAt,
      });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(payload),
      });
      if (method === 'HEAD') {
        res.end();
      } else {
        res.end(payload);
      }
      return;
    }

    // Native MiniMax AI Layout endpoint
    if (pathname === '/api/saga/ai-layout' || pathname === '/api/saga/ai-layout/') {
      await handleAiLayoutRequest(req, res, this.getAiLayoutConfig);
      return;
    }

    // Native Project Simulator Live Local HTTP Servers control endpoint
    if (
      pathname === '/api/project-sim/live-servers' ||
      pathname === '/api/project-sim/live-servers/'
    ) {
      await handleLiveServersRequest(req, res, parsedUrl, this.log);
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    const staticFile = resolveSafeStaticFile(this.webRoot, pathname);
    if (!staticFile) {
      const notFoundHtml = path.join(this.webRoot, '404.html');
      if (fs.existsSync(notFoundHtml)) {
        const html = fs.readFileSync(notFoundHtml);
        res.writeHead(404, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Length': html.length,
        });
        res.end(method === 'HEAD' ? undefined : html);
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    try {
      const stat = fs.statSync(staticFile);
      const mimeType = getMimeType(staticFile);
      const isImmutableAsset = pathname.startsWith('/_next/static/');
      res.writeHead(200, {
        'Content-Type': mimeType,
        'Content-Length': stat.size,
        'Cache-Control': isImmutableAsset
          ? 'public, max-age=31536000, immutable'
          : 'no-store, no-cache, must-revalidate',
        'X-Content-Type-Options': 'nosniff',
      });
      if (method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(staticFile);
      stream.on('error', (err) => {
        this.log(`Static stream error (${staticFile}): ${err.message}`);
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        res.end('Internal Server Error');
      });
      stream.pipe(res);
    } catch (err) {
      this.log(`Static read error (${staticFile}): ${err instanceof Error ? err.message : String(err)}`);
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
    }
  }

  private tryListen(host: string, port: number): Promise<Server> {
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        void this.handleRequest(req, res).catch((err) => {
          this.log(`Unhandled request error: ${err instanceof Error ? err.message : String(err)}`);
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          }
          res.end('Internal Server Error');
        });
      });

      const onError = (err: NodeJS.ErrnoException) => {
        srv.removeAllListeners();
        reject(err);
      };

      srv.once('error', onError);
      srv.listen(port, host, () => {
        srv.off('error', onError);
        resolve(srv);
      });
    });
  }

  async start(options?: { host?: string; port?: number }): Promise<ServerStateSnapshot> {
    if (this.isRunning()) {
      return this.getState();
    }
    if (this.startPromise) {
      return this.startPromise;
    }

    const host = (options?.host || '127.0.0.1').trim() || '127.0.0.1';
    const requestedPort =
      typeof options?.port === 'number' && Number.isInteger(options.port) && options.port >= 0 && options.port <= 65535
        ? options.port
        : 18090;

    this.startPromise = (async () => {
      this.updateState({
        status: 'starting',
        host,
        requestedPort,
        lastError: null,
      });

      if (!fs.existsSync(path.join(this.webRoot, 'index.html'))) {
        const msg = `Bundled website assets not found at ${this.webRoot}. Rebuild the .vsix with "npm run build:vsix".`;
        this.log(msg);
        this.updateState({
          status: 'error',
          port: null,
          url: null,
          startedAt: null,
          lastError: msg,
        });
        throw new Error(msg);
      }

      const candidatePorts: number[] =
        requestedPort === 0
          ? [0]
          : [
              ...Array.from({ length: MAX_FALLBACK_OFFSET + 1 }, (_, i) => requestedPort + i).filter(
                (p) => p <= 65535
              ),
              0,
            ];

      let boundServer: Server | null = null;
      let lastErr: Error | null = null;

      for (const candidatePort of candidatePorts) {
        try {
          boundServer = await this.tryListen(host, candidatePort);
          break;
        } catch (err) {
          const errno = err as NodeJS.ErrnoException;
          lastErr = errno;
          if (errno.code === 'EADDRINUSE' && candidatePort !== 0) {
            this.log(`Port ${candidatePort} is already in use, trying next port...`);
            continue;
          }
          break;
        }
      }

      if (!boundServer) {
        const msg = lastErr
          ? `Failed to start local server on ${host}:${requestedPort}: ${lastErr.message}`
          : `Failed to start local server on ${host}:${requestedPort}`;
        this.log(msg);
        this.updateState({
          status: 'error',
          port: null,
          url: null,
          startedAt: null,
          lastError: msg,
        });
        throw new Error(msg);
      }

      this.server = boundServer;
      boundServer.on('connection', (socket: Socket) => {
        this.activeSockets.add(socket);
        socket.once('close', () => {
          this.activeSockets.delete(socket);
        });
      });

      boundServer.on('error', (err) => {
        this.log(`Local server runtime error: ${err.message}`);
      });

      const address = boundServer.address() as AddressInfo | null;
      const actualPort = address?.port ?? requestedPort;
      const usedFallbackPort = requestedPort !== 0 && actualPort !== requestedPort;
      const url = `http://${host}:${actualPort}`;

      this.log(
        usedFallbackPort
          ? `Server started at ${url} (fallback from occupied port ${requestedPort}).`
          : `Server started at ${url}.`
      );

      return this.updateState({
        status: 'running',
        host,
        port: actualPort,
        requestedPort,
        usedFallbackPort,
        url,
        startedAt: Date.now(),
        lastError: null,
      });
    })();

    try {
      return await this.startPromise;
    } finally {
      this.startPromise = null;
    }
  }

  async stop(): Promise<ServerStateSnapshot> {
    if (this.startPromise) {
      try {
        await this.startPromise;
      } catch {
        // Ignore start failure while stopping
      }
    }

    // Ensure any active Project Simulator live HTTP listeners are also released cleanly.
    await stopProjectSimLiveServers();

    const srv = this.server;
    this.server = null;

    if (!srv) {
      return this.updateState({
        status: 'stopped',
        port: null,
        url: null,
        usedFallbackPort: false,
        startedAt: null,
        lastError: null,
      });
    }

    // Immediately terminate keep-alive sockets so port release never stalls.
    for (const socket of this.activeSockets) {
      socket.destroy();
    }
    this.activeSockets.clear();

    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });

    this.log('Local server stopped.');
    return this.updateState({
      status: 'stopped',
      port: null,
      url: null,
      usedFallbackPort: false,
      startedAt: null,
      lastError: null,
    });
  }

  async restart(options?: { host?: string; port?: number }): Promise<ServerStateSnapshot> {
    await this.stop();
    return this.start(options);
  }
}
