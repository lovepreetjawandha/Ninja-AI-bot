import type { OllamaChatMessage, OllamaModelInfo, OllamaSettings } from './types';

export function resolveOllamaBaseUrl(
  settings: Pick<OllamaSettings, 'mode' | 'localBaseUrl' | 'cloudBaseUrl'>,
): string {
  const raw = (settings.mode === 'cloud' ? settings.cloudBaseUrl : settings.localBaseUrl).trim();
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid Ollama URL "${raw}". Must be a valid http:// or https:// URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported Ollama URL protocol "${parsed.protocol}". Only http:// or https:// is allowed.`);
  }
  return raw.replace(/\/+$/, '');
}

export function buildOllamaHeaders(
  settings: Pick<OllamaSettings, 'mode' | 'cloudApiKey'>,
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (settings.mode === 'cloud' && settings.cloudApiKey.trim().length > 0) {
    headers.Authorization = `Bearer ${settings.cloudApiKey.trim()}`;
  }
  return headers;
}

interface RawOllamaTagResponse {
  models?: Array<{
    name?: string;
    model?: string;
    size?: number;
    modified_at?: string;
    details?: {
      family?: string;
      parameter_size?: string;
    };
  }>;
}

export async function listOllamaModels(
  settings: Pick<OllamaSettings, 'mode' | 'localBaseUrl' | 'cloudBaseUrl' | 'cloudApiKey'>,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
  timeoutMs: number = 15000,
): Promise<OllamaModelInfo[]> {
  const baseUrl = resolveOllamaBaseUrl(settings);
  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(), timeoutMs);

  const combinedSignal =
    signal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([signal, timeoutController.signal])
      : signal ?? timeoutController.signal;

  try {
    const response = await fetchImpl(`${baseUrl}/api/tags`, {
      method: 'GET',
      headers: buildOllamaHeaders(settings),
      signal: combinedSignal,
    });

    if (!response.ok) {
      const body = await response.text().catch((err) => `[unreadable body: ${String(err)}]`);
      throw new Error(`Ollama /api/tags failed (${response.status}): ${body || response.statusText}`);
    }

    const data = (await response.json()) as RawOllamaTagResponse;
    const list = Array.isArray(data.models) ? data.models : [];

    return list
      .map((item) => ({
        name: item.name ?? item.model ?? '',
        size: item.size,
        modifiedAt: item.modified_at,
        family: item.details?.family,
        parameterSize: item.details?.parameter_size,
      }))
      .filter((item) => item.name.length > 0);
  } finally {
    clearTimeout(timer);
  }
}

export interface StreamOllamaChatParams {
  settings: Pick<OllamaSettings, 'mode' | 'localBaseUrl' | 'cloudBaseUrl' | 'cloudApiKey' | 'temperature'>;
  model: string;
  messages: OllamaChatMessage[];
  onDelta: (delta: { content?: string; thinking?: string }) => void;
  onMalformedLine?: (line: string) => void;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface StreamOllamaChatResult {
  content: string;
  thinking: string;
  durationMs: number;
}

interface RawOllamaChatChunk {
  message?: {
    role?: string;
    content?: string;
    thinking?: string;
  };
  done?: boolean;
  error?: string;
}

export async function streamOllamaChat(params: StreamOllamaChatParams): Promise<StreamOllamaChatResult> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const startedAt = Date.now();
  const baseUrl = resolveOllamaBaseUrl(params.settings);

  const response = await fetchImpl(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: buildOllamaHeaders(params.settings),
    body: JSON.stringify({
      model: params.model,
      messages: params.messages,
      stream: true,
      options: {
        temperature: params.settings.temperature,
      },
    }),
    signal: params.signal,
  });

  if (!response.ok) {
    const errText = await response.text().catch((err) => `[unreadable body: ${String(err)}]`);
    throw new Error(`Ollama /api/chat failed (${response.status}): ${errText || response.statusText}`);
  }

  if (!response.body) {
    throw new Error('Ollama response stream was empty.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let thinking = '';

  const processLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: RawOllamaChatChunk;
    try {
      parsed = JSON.parse(trimmed) as RawOllamaChatChunk;
    } catch {
      params.onMalformedLine?.(trimmed);
      return;
    }
    if (parsed.error) {
      throw new Error(`Ollama error: ${parsed.error}`);
    }
    const contentDelta = parsed.message?.content ?? '';
    const thinkingDelta = parsed.message?.thinking ?? '';
    if (contentDelta || thinkingDelta) {
      content += contentDelta;
      thinking += thinkingDelta;
      params.onDelta({
        ...(contentDelta ? { content: contentDelta } : {}),
        ...(thinkingDelta ? { thinking: thinkingDelta } : {}),
      });
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      processLine(line);
      newlineIndex = buffer.indexOf('\n');
    }
  }

  if (buffer.trim().length > 0) {
    processLine(buffer);
  }

  return {
    content,
    thinking,
    durationMs: Date.now() - startedAt,
  };
}
