import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  AI_LAYOUT_TIMEOUT_SECONDS,
  AI_LAYOUT_UPSTREAM_TIMEOUT_MS,
  AiLayoutNodePosition,
  AiLayoutPlan,
  applyAiLayoutToGraph,
  buildAiLayoutPrompts,
  computeLayoutMetrics,
  extractAiLayoutJsonFromText,
  resolveMiniMaxBaseUrl,
  resolveMiniMaxModel,
  validateAiLayoutRequest,
} from '../../lib/saga/aiLayout';

export interface AiLayoutConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

interface RawAiLayoutResponse {
  positions?: Array<{
    id?: string;
    x?: number;
    y?: number;
    lane?: string;
  }>;
  summary?: string;
  rationale?: string[];
  suggestions?: string[];
}

interface MiniMaxChatCompletionResponse {
  model?: string;
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  error?: {
    message?: string;
  };
  base_resp?: {
    status_code?: number;
    status_msg?: string;
  };
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function getSafeHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'api.minimax.io';
  }
}

function readJsonBody(req: IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf-8');
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

export async function handleAiLayoutRequest(
  req: IncomingMessage,
  res: ServerResponse,
  getConfig: () => AiLayoutConfig
): Promise<void> {
  const cfg = getConfig();
  const apiKey = (cfg.apiKey || process.env.MINIMAX_API_KEY || '').trim();
  const apiKeyConfigured = Boolean(apiKey && apiKey !== 'YOUR_MINIMAX_API_KEY');
  const baseUrl = resolveMiniMaxBaseUrl(cfg.baseUrl || process.env.MINIMAX_BASE_URL);
  const baseUrlHost = getSafeHost(baseUrl);
  const defaultModel = resolveMiniMaxModel(undefined, cfg.model || process.env.MINIMAX_MODEL);

  if (req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      endpoint: '/api/saga/ai-layout',
      runtime: 'vscode-extension-local-server',
      provider: 'minimax',
      apiKeyConfigured,
      defaultModel,
      baseUrlHost,
      timeoutSeconds: AI_LAYOUT_TIMEOUT_SECONDS,
    });
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed' });
    return;
  }

  const requestStartedAt = Date.now();
  let body: unknown;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    const code = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE'
      ? 'PAYLOAD_TOO_LARGE'
      : 'INVALID_JSON';
    sendJson(res, code === 'PAYLOAD_TOO_LARGE' ? 413 : 400, {
      ok: false,
      code,
      error: code === 'PAYLOAD_TOO_LARGE'
        ? 'Request body exceeds 2 MB limit.'
        : 'Request body must be valid JSON.',
    });
    return;
  }

  const validated = validateAiLayoutRequest(body);
  if (!validated.ok) {
    sendJson(res, 400, {
      ok: false,
      code: 'VALIDATION_ERROR',
      error: validated.error,
    });
    return;
  }

  const { graph, style, customPrompt, locale, model: requestedModel } = validated.data;
  const model = resolveMiniMaxModel(requestedModel, cfg.model || process.env.MINIMAX_MODEL);

  if (!apiKeyConfigured) {
    sendJson(res, 503, {
      ok: false,
      code: 'MISSING_MINIMAX_API_KEY',
      error:
        locale === 'zh-TW'
          ? '尚未設定 MiniMax API Key。請於 VS Code 設定「seataSaga.aiLayout.apiKey」或環境變數 MINIMAX_API_KEY，或直接使用內建本機自動排版。'
          : 'MiniMax API key is not configured. Set "seataSaga.aiLayout.apiKey" in VS Code Settings or MINIMAX_API_KEY, or use built-in local Auto Layout.',
      details: { provider: 'minimax', model, baseUrlHost },
    });
    return;
  }

  const { systemInstruction, userPrompt } = buildAiLayoutPrompts(
    graph,
    style,
    customPrompt,
    locale
  );

  const controller = new AbortController();
  const onClose = () => controller.abort();
  req.on('close', onClose);
  const timer = setTimeout(() => controller.abort(), AI_LAYOUT_UPSTREAM_TIMEOUT_MS);

  try {
    const requestBody: Record<string, unknown> = {
      model,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.2,
      max_completion_tokens: 4096,
    };
    if (model === 'MiniMax-M3.1-Flash') {
      requestBody.reasoning_effort = 'low';
    }

    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    const rawText = await upstream.text();
    let payload: MiniMaxChatCompletionResponse | null = null;
    try {
      payload = JSON.parse(rawText) as MiniMaxChatCompletionResponse;
    } catch {
      payload = null;
    }

    if (!upstream.ok) {
      const msg =
        payload?.error?.message ||
        payload?.base_resp?.status_msg ||
        rawText.slice(0, 200);
      sendJson(res, upstream.status >= 500 ? 502 : upstream.status, {
        ok: false,
        code: upstream.status === 401 || upstream.status === 403 ? 'MINIMAX_AUTH_ERROR' : 'MINIMAX_UPSTREAM_ERROR',
        error:
          locale === 'zh-TW'
            ? `MiniMax AI 排版請求失敗（HTTP ${upstream.status}）：${msg}`
            : `MiniMax AI layout request failed (HTTP ${upstream.status}): ${msg}`,
        details: { provider: 'minimax', model, baseUrlHost, upstreamStatus: upstream.status },
      });
      return;
    }

    const content = payload?.choices?.[0]?.message?.content?.trim() ?? '';
    const parsedObj = content ? extractAiLayoutJsonFromText(content) : null;
    if (!parsedObj) {
      sendJson(res, 502, {
        ok: false,
        code: 'PARSE_ERROR',
        error:
          locale === 'zh-TW'
            ? 'MiniMax 回傳的內容無法解析為有效 JSON 座標格式，請重新產生。'
            : 'Failed to parse MiniMax output as valid layout JSON. Please regenerate.',
      });
      return;
    }

    const parsed = parsedObj as RawAiLayoutResponse;
    const validNodeIds = new Set(graph.nodes.map((n) => n.id));
    const sanitizedPositions: AiLayoutNodePosition[] = Array.isArray(parsed.positions)
      ? parsed.positions
          .filter(
            (p): p is { id: string; x: number; y: number; lane?: string } =>
              Boolean(p) &&
              typeof p.id === 'string' &&
              validNodeIds.has(p.id) &&
              typeof p.x === 'number' &&
              Number.isFinite(p.x) &&
              typeof p.y === 'number' &&
              Number.isFinite(p.y)
          )
          .map((p) => ({
            id: p.id,
            x: p.x,
            y: p.y,
            lane: typeof p.lane === 'string' ? p.lane.slice(0, 40) : undefined,
          }))
      : [];

    if (sanitizedPositions.length === 0) {
      sendJson(res, 502, {
        ok: false,
        code: 'INVALID_POSITIONS',
        error:
          locale === 'zh-TW'
            ? 'MiniMax 回傳的節點座標清單為空或與目前狀態機節點不相符，請重新嘗試。'
            : 'MiniMax did not return valid coordinates matching this state machine.',
      });
      return;
    }

    const metricsBefore = computeLayoutMetrics(graph);
    const resolvedGraph = applyAiLayoutToGraph(graph, sanitizedPositions, {
      style,
      resolveOverlaps: true,
    });
    const metricsAfter = computeLayoutMetrics(resolvedGraph);
    const laneById = new Map(sanitizedPositions.map((p) => [p.id, p.lane]));

    const plan: AiLayoutPlan = {
      style,
      positions: resolvedGraph.nodes.map((n) => ({
        id: n.id,
        x: n.x,
        y: n.y,
        lane: laneById.get(n.id),
      })),
      summary:
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim().slice(0, 400)
          : locale === 'zh-TW'
            ? '已完成 MiniMax 語意分析與無重疊拓樸優化排版。'
            : 'Completed MiniMax semantic layout with collision-free spacing.',
      rationale: Array.isArray(parsed.rationale)
        ? parsed.rationale
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim().slice(0, 240))
            .slice(0, 5)
        : [],
      suggestions: Array.isArray(parsed.suggestions)
        ? parsed.suggestions
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim().slice(0, 240))
            .slice(0, 4)
        : [],
      model: payload?.model || model,
    };

    sendJson(res, 200, {
      ok: true,
      provider: 'minimax',
      model: payload?.model || model,
      plan,
      metricsBefore,
      metricsAfter,
      durationMs: Math.max(0, Date.now() - requestStartedAt),
    });
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    sendJson(res, isAbort ? 504 : 502, {
      ok: false,
      code: isAbort ? 'MINIMAX_TIMEOUT' : 'MINIMAX_NETWORK_ERROR',
      error: isAbort
        ? locale === 'zh-TW'
          ? `呼叫 MiniMax API 逾時（超過 ${AI_LAYOUT_TIMEOUT_SECONDS} 秒）。`
          : `MiniMax API request timed out (exceeded ${AI_LAYOUT_TIMEOUT_SECONDS}s).`
        : locale === 'zh-TW'
          ? `無法連線至 MiniMax API：${err instanceof Error ? err.message : '網路錯誤'}`
          : `Unable to reach MiniMax API: ${err instanceof Error ? err.message : 'Network error'}`,
      details: { provider: 'minimax', model, baseUrlHost },
    });
  } finally {
    clearTimeout(timer);
    req.off('close', onClose);
  }
}
