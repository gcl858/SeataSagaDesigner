import { NextRequest, NextResponse } from 'next/server';
import {
  getLiveServerManager,
  type PatchLiveServersPayload,
  type StartLiveServersPayload,
} from '@/lib/projectSim/server/liveServerManager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function jsonNoStore(payload: unknown, status = 200): NextResponse {
  return NextResponse.json(payload, {
    status,
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}

export async function GET(request: NextRequest) {
  const manager = getLiveServerManager();
  const sinceRaw = request.nextUrl.searchParams.get('sinceSeq');
  const sinceSeq =
    sinceRaw !== null && sinceRaw.trim() !== '' && !Number.isNaN(Number(sinceRaw))
      ? Number(sinceRaw)
      : undefined;
  return jsonNoStore(manager.getStatus(sinceSeq));
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as StartLiveServersPayload;
    if (!body || !Array.isArray(body.files) || body.files.length === 0) {
      return jsonNoStore(
        { error: 'INVALID_PAYLOAD', message: 'Missing project files array.' },
        400
      );
    }
    const manager = getLiveServerManager();
    const status = await manager.start(body);
    return jsonNoStore(status);
  } catch (err) {
    return jsonNoStore(
      {
        error: 'START_FAILED',
        message: err instanceof Error ? err.message : String(err),
      },
      500
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = (await request.json()) as PatchLiveServersPayload;
    const manager = getLiveServerManager();
    const status = await manager.patch(body ?? {});
    return jsonNoStore(status);
  } catch (err) {
    return jsonNoStore(
      {
        error: 'PATCH_FAILED',
        message: err instanceof Error ? err.message : String(err),
      },
      500
    );
  }
}

export async function DELETE() {
  const manager = getLiveServerManager();
  const status = await manager.stop();
  return jsonNoStore(status);
}
