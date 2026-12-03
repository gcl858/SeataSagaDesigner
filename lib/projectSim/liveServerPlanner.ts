import type {
  LiveListenerRole,
  LiveRouteSpec,
  LoadedOpenApiOperation,
  PlannedPortListener,
} from './types';

export const DEFAULT_LIVE_ENTRY_PORT = 8080;
export const DEFAULT_LIVE_HOST_PORT = 8091;

export interface ParsedServerTarget {
  rawUrl: string;
  port: number;
  basePath: string;
  isExplicitPort: boolean;
}

/**
 * Expand OpenAPI 3.0 `servers[].variables` defaults (e.g. `http://localhost:{port}/{basePath}`).
 */
export function expandOpenApiServerUrl(serverEntry: unknown): string {
  if (!serverEntry || typeof serverEntry !== 'object') return '';
  const rec = serverEntry as {
    url?: unknown;
    variables?: Record<string, { default?: unknown }>;
  };
  let url = typeof rec.url === 'string' ? rec.url.trim() : '';
  if (!url) return '';
  if (rec.variables && typeof rec.variables === 'object') {
    url = url.replace(/\{([^}]+)\}/g, (match, varName: string) => {
      const def = rec.variables?.[varName]?.default;
      return def !== undefined && def !== null ? String(def) : match;
    });
  }
  return url;
}

/**
 * Parse an OpenAPI operation's `servers[0].url` (or fallback default port for entry/host).
 * Preserves any server pathname as `basePath` (e.g. `http://localhost:8080/api/v1` -> port 8080, basePath `/api/v1`).
 */
export function parseOperationServerTarget(
  op: LoadedOpenApiOperation,
  fallbackPort: number
): ParsedServerTarget {
  const opServers = (op.operation as Record<string, unknown> | undefined)?.servers;
  const specServers = (op.spec as Record<string, unknown> | undefined)?.servers;
  const firstServer =
    (Array.isArray(opServers) && opServers[0]) ||
    (Array.isArray(specServers) && specServers[0]) ||
    undefined;

  const rawUrl = expandOpenApiServerUrl(firstServer);
  if (!rawUrl) {
    return {
      rawUrl: `http://localhost:${fallbackPort}`,
      port: fallbackPort,
      basePath: normalizeBasePath(op.basePath || ''),
      isExplicitPort: false,
    };
  }

  // Relative server URL (e.g. `/api/v1`)
  if (rawUrl.startsWith('/')) {
    return {
      rawUrl,
      port: fallbackPort,
      basePath: normalizeBasePath(rawUrl),
      isExplicitPort: false,
    };
  }

  try {
    const parsed = new URL(rawUrl);
    const basePath = normalizeBasePath(parsed.pathname);
    if (parsed.port) {
      const p = Number(parsed.port);
      if (Number.isInteger(p) && p >= 1 && p <= 65535) {
        return { rawUrl, port: p, basePath, isExplicitPort: true };
      }
    }
    // External HTTPS/HTTP domain without explicit port (e.g. https://partner.example.com)
    // -> bind to local fallback port so local curl/Postman can still reach it without sudo (:80/:443).
    const isLocalHost =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '0.0.0.0' ||
      parsed.hostname === '::1';
    if (isLocalHost) {
      return {
        rawUrl,
        port: fallbackPort,
        basePath,
        isExplicitPort: false,
      };
    }
    return { rawUrl, port: fallbackPort, basePath, isExplicitPort: false };
  } catch {
    return {
      rawUrl,
      port: fallbackPort,
      basePath: normalizeBasePath(op.basePath || ''),
      isExplicitPort: false,
    };
  }
}

export function normalizeBasePath(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed || trimmed === '/') return '';
  const withLead = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLead.replace(/\/+$/, '');
}

export function joinOpenApiPath(basePath: string, opPath: string): string {
  const b = normalizeBasePath(basePath);
  const p = opPath.startsWith('/') ? opPath : `/${opPath}`;
  if (!b) return p.replace(/\/+/g, '/');
  if (p === b || p.startsWith(`${b}/`)) return p.replace(/\/+/g, '/');
  return `${b}${p}`.replace(/\/+/g, '/');
}

/**
 * Group all Entry (`internalOps`) and Host Mock (`externalOps`) operations into port listeners
 * strictly derived from each operation's OpenAPI `servers[0].url` + optional user `portOverrides`.
 */
export function planLiveServerListeners(
  entryOps: LoadedOpenApiOperation[],
  externalOps: LoadedOpenApiOperation[],
  portOverrides?: Record<number, number>
): PlannedPortListener[] {
  const buckets = new Map<
    number,
    {
      specPort: number;
      port: number;
      sourceServerUrls: Set<string>;
      hasEntry: boolean;
      hasHost: boolean;
      routes: LiveRouteSpec[];
    }
  >();

  const resolvePort = (specPort: number): number => {
    const overridden = portOverrides?.[specPort];
    if (
      typeof overridden === 'number' &&
      Number.isInteger(overridden) &&
      overridden >= 1 &&
      overridden <= 65535
    ) {
      return overridden;
    }
    return specPort;
  };

  const addOp = (op: LoadedOpenApiOperation, kind: 'entry' | 'host') => {
    const fallbackPort = kind === 'entry' ? DEFAULT_LIVE_ENTRY_PORT : DEFAULT_LIVE_HOST_PORT;
    const target = parseOperationServerTarget(op, fallbackPort);
    const effectivePort = resolvePort(target.port);

    let bucket = buckets.get(effectivePort);
    if (!bucket) {
      bucket = {
        specPort: target.port,
        port: effectivePort,
        sourceServerUrls: new Set<string>(),
        hasEntry: false,
        hasHost: false,
        routes: [],
      };
      buckets.set(effectivePort, bucket);
    }
    if (target.rawUrl) bucket.sourceServerUrls.add(target.rawUrl);
    if (kind === 'entry') bucket.hasEntry = true;
    else bucket.hasHost = true;

    const fullPath = joinOpenApiPath(target.basePath, op.path);
    const refKey = kind === 'host' ? `${op.specFile}#${op.opId}` : op.opId;
    bucket.routes.push({
      id: `${kind}:${op.method.toUpperCase()}:${fullPath}:${refKey}`,
      kind,
      opId: op.opId,
      refKey,
      method: op.method.toUpperCase(),
      fullPath,
      rawPath: op.path,
      basePath: target.basePath,
      specFile: op.specFile,
      specTitle: op.specTitle,
      workflowId: op.workflowId,
      queryMode: op.queryMode,
      summary: op.summary,
    });
  };

  for (const op of entryOps) addOp(op, 'entry');
  for (const op of externalOps) addOp(op, 'host');

  const result: PlannedPortListener[] = [];
  for (const bucket of buckets.values()) {
    const role: LiveListenerRole =
      bucket.hasEntry && bucket.hasHost ? 'mixed' : bucket.hasEntry ? 'entry' : 'host';
    result.push({
      specPort: bucket.specPort,
      port: bucket.port,
      sourceServerUrls: [...bucket.sourceServerUrls],
      role,
      routes: bucket.routes,
    });
  }

  // Sort Entry listeners first, then Mixed, then Host, then by port ascending
  const rank: Record<LiveListenerRole, number> = { entry: 0, mixed: 1, host: 2 };
  result.sort((a, b) => rank[a.role] - rank[b.role] || a.port - b.port);
  return result;
}

function splitPathSegments(p: string): string[] {
  const cleaned = p.replace(/\/+$/, '').replace(/^\/+/, '');
  return cleaned ? cleaned.split('/') : [];
}

function scoreRouteSpecificity(routePath: string): number {
  const segs = splitPathSegments(routePath);
  let score = segs.length * 10;
  for (const seg of segs) {
    if (seg.startsWith('{') && seg.endsWith('}')) {
      score += 1;
    } else {
      score += 100;
    }
  }
  return score;
}

export type LiveRouteMatchResult =
  | {
      status: 'MATCHED';
      route: LiveRouteSpec;
      pathParams: Record<string, string>;
    }
  | {
      status: 'METHOD_NOT_ALLOWED';
      allowedMethods: string[];
    }
  | {
      status: 'NOT_FOUND';
    };

/**
 * Match an incoming HTTP method + pathname against OpenAPI routes on a listener.
 * Static path segments take precedence over `{param}` template segments.
 */
export function matchLiveRoute(
  method: string,
  pathname: string,
  routes: LiveRouteSpec[]
): LiveRouteMatchResult {
  const upperMethod = method.toUpperCase();
  const reqSegs = splitPathSegments(pathname);

  const candidates: Array<{
    route: LiveRouteSpec;
    pathParams: Record<string, string>;
    specificity: number;
  }> = [];

  for (const route of routes) {
    const tmplSegs = splitPathSegments(route.fullPath);
    if (tmplSegs.length !== reqSegs.length) continue;

    const pathParams: Record<string, string> = {};
    let matched = true;
    for (let i = 0; i < tmplSegs.length; i += 1) {
      const tmpl = tmplSegs[i];
      const actual = reqSegs[i];
      if (tmpl.startsWith('{') && tmpl.endsWith('}')) {
        const paramName = tmpl.slice(1, -1).trim();
        try {
          pathParams[paramName] = decodeURIComponent(actual);
        } catch {
          pathParams[paramName] = actual;
        }
      } else if (tmpl !== actual) {
        matched = false;
        break;
      }
    }

    if (matched) {
      candidates.push({
        route,
        pathParams,
        specificity: scoreRouteSpecificity(route.fullPath),
      });
    }
  }

  if (candidates.length === 0) {
    return { status: 'NOT_FOUND' };
  }

  // Sort by highest static specificity first
  candidates.sort((a, b) => b.specificity - a.specificity);

  const exactMethod = candidates.find((c) => c.route.method === upperMethod);
  if (exactMethod) {
    return {
      status: 'MATCHED',
      route: exactMethod.route,
      pathParams: exactMethod.pathParams,
    };
  }

  const allowedMethods = [...new Set(candidates.map((c) => c.route.method))];
  return { status: 'METHOD_NOT_ALLOWED', allowedMethods };
}
