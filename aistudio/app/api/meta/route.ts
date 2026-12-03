import { NextRequest, NextResponse } from 'next/server';
import { canClaimInitialLock, isAuthEnforced, resolveRequestRole } from '@/aistudio/lib/auth';
import { discoverWorkspaceStacks, loadConfig } from '@/aistudio/lib/config';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const cfg = loadConfig();
  const auth = resolveRequestRole(req);
  const discovered = discoverWorkspaceStacks(cfg.workspace.root);

  return NextResponse.json({
    projectName: cfg.projectName,
    mode: cfg.mode,
    basePath: cfg.server.basePath,
    authEnforced: isAuthEnforced(),
    canClaimLock: canClaimInitialLock(),
    authenticated: auth.authenticated,
    role: auth.role,
    security: {
      commandPolicy: cfg.security.commandPolicy,
      filesMode: cfg.security.filesMode,
      allowLocalAiEndpoints: cfg.security.allowLocalAiEndpoints,
      enablePty: cfg.security.enablePty,
    },
    workspace: {
      quickJumps: cfg.workspace.quickJumps,
      stacks: discovered.stacks,
    },
  });
}
