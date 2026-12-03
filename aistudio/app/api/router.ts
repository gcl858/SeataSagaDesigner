import { NextRequest } from 'next/server';
import { apiError } from '@/aistudio/lib/auth';

import * as aiChatAbortRoute from './ai/chat/[runId]/abort/route';
import * as aiChatApproveRoute from './ai/chat/[runId]/approve/route';
import * as aiChatRunStreamRoute from './ai/chat/[runId]/stream/route';
import * as aiChatStreamRoute from './ai/chat/stream/route';
import * as aiConversationsRoute from './ai/conversations/route';
import * as aiProfileModelsRoute from './ai/profiles/[id]/models/route';
import * as aiProfileTestRoute from './ai/profiles/[id]/test/route';
import * as aiProfilesRoute from './ai/profiles/route';
import * as aiRunsActiveRoute from './ai/runs/active/route';
import * as auditRoute from './audit/route';
import * as authLoginRoute from './auth/login/route';
import * as authLogoutRoute from './auth/logout/route';
import * as authTicketRoute from './auth/ticket/route';
import * as filesDeleteRoute from './files/delete/route';
import * as filesDownloadRoute from './files/download/route';
import * as filesGitDiffRoute from './files/git-diff/route';
import * as filesListRoute from './files/list/route';
import * as filesMkdirRoute from './files/mkdir/route';
import * as filesReadRoute from './files/read/route';
import * as filesRenameRoute from './files/rename/route';
import * as filesSearchRoute from './files/search/route';
import * as filesTouchRoute from './files/touch/route';
import * as filesTrashRoute from './files/trash/route';
import * as filesUploadRoute from './files/upload/route';
import * as filesWriteRoute from './files/write/route';
import * as logsSourcesRoute from './logs/sources/route';
import * as logsStreamRoute from './logs/stream/route';
import * as metaRoute from './meta/route';
import * as monitorEnvRoute from './monitor/env/route';
import * as monitorPortsRoute from './monitor/ports/route';
import * as monitorProcSignalRoute from './monitor/processes/[pid]/signal/route';
import * as monitorProcessesRoute from './monitor/processes/route';
import * as monitorSnapshotRoute from './monitor/snapshot/route';
import * as monitorStreamRoute from './monitor/stream/route';
import * as proberRequestRoute from './prober/request/route';
import * as runAbortRoute from './runs/[id]/abort/route';
import * as runLogRoute from './runs/[id]/log/route';
import * as runDetailRoute from './runs/[id]/route';
import * as runStdinRoute from './runs/[id]/stdin/route';
import * as runStreamRoute from './runs/[id]/stream/route';
import * as runsRoute from './runs/route';
import * as schedulesRoute from './schedules/route';
import * as serviceActionRoute from './services/[name]/[action]/route';
import * as snippetsRoute from './snippets/route';
import * as sqliteDbsRoute from './sqlite/dbs/route';
import * as sqliteQueryRoute from './sqlite/query/route';
import * as sqliteTablesRoute from './sqlite/tables/route';

export const dynamic = 'force-dynamic';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type RouteHandlerModule = Partial<Record<HttpMethod, (req: NextRequest) => Promise<Response>>>;

const STATIC_ROUTES: Record<string, RouteHandlerModule> = {
  meta: metaRoute,
  'auth/login': authLoginRoute,
  'auth/logout': authLogoutRoute,
  'auth/ticket': authTicketRoute,
  audit: auditRoute,
  'monitor/snapshot': monitorSnapshotRoute,
  'monitor/stream': monitorStreamRoute,
  'monitor/processes': monitorProcessesRoute,
  'monitor/ports': monitorPortsRoute,
  'monitor/env': monitorEnvRoute,
  runs: runsRoute,
  snippets: snippetsRoute,
  schedules: schedulesRoute,
  'files/list': filesListRoute,
  'files/read': filesReadRoute,
  'files/write': filesWriteRoute,
  'files/mkdir': filesMkdirRoute,
  'files/touch': filesTouchRoute,
  'files/rename': filesRenameRoute,
  'files/delete': filesDeleteRoute,
  'files/trash': filesTrashRoute,
  'files/search': filesSearchRoute,
  'files/git-diff': filesGitDiffRoute,
  'files/download': filesDownloadRoute,
  'files/upload': filesUploadRoute,
  'ai/profiles': aiProfilesRoute,
  'ai/conversations': aiConversationsRoute,
  'ai/chat/stream': aiChatStreamRoute,
  'ai/runs/active': aiRunsActiveRoute,
  'logs/sources': logsSourcesRoute,
  'logs/stream': logsStreamRoute,
  'sqlite/dbs': sqliteDbsRoute,
  'sqlite/tables': sqliteTablesRoute,
  'sqlite/query': sqliteQueryRoute,
  'prober/request': proberRequestRoute,
};

type RouteContext = { params: Promise<{ slug?: string[] }> };

async function dispatch(req: NextRequest, context: RouteContext): Promise<Response> {
  const { slug = [] } = await context.params;
  const method = req.method.toUpperCase() as HttpMethod;
  const routeKey = slug.join('/');

  const staticMod = STATIC_ROUTES[routeKey];
  if (staticMod) {
    const fn = staticMod[method];
    return fn ? fn(req) : apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
  }

  // Dynamic routes
  if (slug.length === 4 && slug[0] === 'monitor' && slug[1] === 'processes' && slug[3] === 'signal') {
    if (method !== 'POST') return apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
    return monitorProcSignalRoute.POST(req, { params: Promise.resolve({ pid: slug[2] }) });
  }

  if (slug.length === 3 && slug[0] === 'services') {
    if (method !== 'POST') return apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
    return serviceActionRoute.POST(req, { params: Promise.resolve({ name: slug[1], action: slug[2] }) });
  }

  if (slug.length === 2 && slug[0] === 'runs') {
    if (method !== 'GET') return apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
    return runDetailRoute.GET(req, { params: Promise.resolve({ id: slug[1] }) });
  }

  if (slug.length === 3 && slug[0] === 'runs') {
    const id = slug[1];
    const sub = slug[2];
    if (sub === 'stream') {
      if (method !== 'GET') return apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
      return runStreamRoute.GET(req, { params: Promise.resolve({ id }) });
    }
    if (sub === 'log') {
      if (method !== 'GET') return apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
      return runLogRoute.GET(req, { params: Promise.resolve({ id }) });
    }
    if (sub === 'stdin') {
      if (method !== 'POST') return apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
      return runStdinRoute.POST(req, { params: Promise.resolve({ id }) });
    }
    if (sub === 'abort') {
      if (method !== 'POST') return apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
      return runAbortRoute.POST(req, { params: Promise.resolve({ id }) });
    }
  }

  if (slug.length === 4 && slug[0] === 'ai' && slug[1] === 'profiles') {
    const id = slug[2];
    const sub = slug[3];
    if (sub === 'test') {
      if (method !== 'POST') return apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
      return aiProfileTestRoute.POST(req, { params: Promise.resolve({ id }) });
    }
    if (sub === 'models') {
      if (method !== 'POST') return apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
      return aiProfileModelsRoute.POST(req, { params: Promise.resolve({ id }) });
    }
  }

  if (slug.length === 4 && slug[0] === 'ai' && slug[1] === 'chat') {
    const runId = slug[2];
    const sub = slug[3];
    if (sub === 'stream') {
      if (method !== 'GET') return apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
      return aiChatRunStreamRoute.GET(req, { params: Promise.resolve({ runId }) });
    }
    if (sub === 'abort') {
      if (method !== 'POST') return apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
      return aiChatAbortRoute.POST(req, { params: Promise.resolve({ runId }) });
    }
    if (sub === 'approve') {
      if (method !== 'POST') return apiError(405, 'METHOD_NOT_ALLOWED', `不支援的 HTTP 方法：${method}`);
      return aiChatApproveRoute.POST(req, { params: Promise.resolve({ runId }) });
    }
  }

  return apiError(404, 'ROUTE_NOT_FOUND', `找不到 API 端點：/aistudio/api/${routeKey}`);
}

export async function GET(req: NextRequest, context: RouteContext) {
  return dispatch(req, context);
}

export async function POST(req: NextRequest, context: RouteContext) {
  return dispatch(req, context);
}

export async function PUT(req: NextRequest, context: RouteContext) {
  return dispatch(req, context);
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  return dispatch(req, context);
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  return dispatch(req, context);
}
