import { NextRequest, NextResponse } from 'next/server';
import {
  probeLocalToolchain,
  runSandboxedMavenVerify,
  type LocalVerifyRequestFile,
} from '@/lib/projectSim/codegen/server/localVerifyRunner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isSameOriginOrLocal(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const host = req.headers.get('host');
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === host;
  } catch {
    return false;
  }
}

export async function GET() {
  const capabilities = await probeLocalToolchain();
  return NextResponse.json(capabilities, { status: 200 });
}

export async function POST(req: NextRequest) {
  if (!isSameOriginOrLocal(req)) {
    return NextResponse.json(
      { ok: false, error: 'Cross-origin verification requests are not allowed.' },
      { status: 403 }
    );
  }

  let body: { files?: LocalVerifyRequestFile[]; goal?: string };
  try {
    body = (await req.json()) as { files?: LocalVerifyRequestFile[]; goal?: string };
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const goal = body.goal === 'test' ? 'test' : 'test-compile';
  const result = await runSandboxedMavenVerify(body.files ?? [], goal);
  return NextResponse.json(result, { status: result.ok ? 200 : 200 });
}
