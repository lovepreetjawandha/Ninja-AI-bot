import type { OllamaChatMessage, OllamaModelInfo, OllamaSettings } from './types';

export interface ModelPreset {
  id: string;
  name: string;
  speed: string;
  badge: string;
  category: 'groq' | 'local' | 'other';
}

export const RECOMMENDED_MEETING_MODELS: ModelPreset[] = [
  {
    id: 'qwen/qwen3.8-27b',
    name: 'qwen/qwen3.8-27b',
    speed: '95ms TTFT · 212ms Total (~709 tok/s)',
    badge: '⚡ Ultra-Fast · Live Meetings',
    category: 'groq',
  },
  {
    id: 'openai/gpt-oss-20b',
    name: 'openai/gpt-oss-20b',
    speed: '651ms TTFT · 707ms Total (~1,339 tok/s)',
    badge: '🚀 High Throughput',
    category: 'groq',
  },
  {
    id: 'openai/gpt-oss-120b',
    name: 'openai/gpt-oss-120b',
    speed: '892ms TTFT · 1.02s Total (~597 tok/s)',
    badge: '🧠 Deep Reasoning & Code',
    category: 'groq',
  },
  {
    id: 'llama-3.3-70b-versatile',
    name: 'llama-3.3-70b-versatile',
    speed: '~280 tokens/sec',
    badge: 'Groq Cloud 70B',
    category: 'groq',
  },
  {
    id: 'llama-3.1-8b-instant',
    name: 'llama-3.1-8b-instant',
    speed: '~600 tokens/sec',
    badge: 'Groq Cloud 8B Instant',
    category: 'groq',
  },
  {
    id: 'qwen2.5:7b',
    name: 'qwen2.5:7b',
    speed: 'Hardware dependent',
    badge: 'Local Ollama 7B',
    category: 'local',
  },
  {
    id: 'llama3.2',
    name: 'llama3.2',
    speed: 'Hardware dependent',
    badge: 'Local Ollama 3B',
    category: 'local',
  },
];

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

export function isOpenAiCompatible(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('api.groq.com') ||
    lower.includes('openrouter.ai') ||
    lower.includes('api.cerebras.ai') ||
    lower.includes('together.xyz') ||
    lower.includes('api.deepseek.com') ||
    lower.includes('api.openai.com') ||
    lower.endsWith('/v1') ||
    lower.includes('/v1/')
  );
}

export function buildOllamaHeaders(
  settings: Pick<OllamaSettings, 'mode' | 'cloudApiKey' | 'cloudBaseUrl'>,
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'NinjaAI/1.0 (Windows NT 10.0; Win64; x64)',
  };
  const key = settings.cloudApiKey?.replace(/[\r\n]/g, '').trim();
  if (settings.mode === 'cloud' && key && key.length > 0) {
    headers.Authorization = `Bearer ${key}`;
  }
  if (settings.cloudBaseUrl && settings.cloudBaseUrl.toLowerCase().includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://ninja-ai.local';
    headers['X-Title'] = 'Ninja AI';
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

interface RawOpenAiModelsResponse {
  data?: Array<{
    id?: string;
    name?: string;
    created?: number;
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
    if (isOpenAiCompatible(baseUrl)) {
      const endpoint = baseUrl.endsWith('/v1') || baseUrl.includes('/v1/')
        ? `${baseUrl}/models`
        : `${baseUrl}/v1/models`;

      const response = await fetchImpl(endpoint, {
        method: 'GET',
        headers: buildOllamaHeaders(settings),
        signal: combinedSignal,
      });

      if (!response.ok) {
        const body = await response.text().catch((err) => `[unreadable body: ${String(err)}]`);
        throw new Error(`Models query failed (${response.status}): ${body || response.statusText}`);
      }

      const data = (await response.json()) as RawOpenAiModelsResponse;
      const list = Array.isArray(data.data) ? data.data : [];
      return list
        .map((item) => ({
          name: item.id ?? item.name ?? '',
          modifiedAt: item.created ? new Date(item.created * 1000).toISOString() : undefined,
        }))
        .filter((item) => item.name.length > 0);
    }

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

interface RawOpenAiChatChunk {
  choices?: Array<{
    delta?: {
      content?: string;
      reasoning_content?: string;
      reasoning?: string;
    };
    finish_reason?: string | null;
  }>;
  error?: {
    message?: string;
  };
}

export async function streamOllamaChat(params: StreamOllamaChatParams): Promise<StreamOllamaChatResult> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const startedAt = Date.now();
  const baseUrl = resolveOllamaBaseUrl(params.settings);
  const useOpenAi = isOpenAiCompatible(baseUrl);

  let response: Response;
  if (useOpenAi) {
    const endpoint = baseUrl.endsWith('/v1') || baseUrl.includes('/v1/')
      ? `${baseUrl}/chat/completions`
      : `${baseUrl}/v1/chat/completions`;

    const openAiMessages = params.messages.map((m) => {
      if (m.images && m.images.length > 0) {
        return {
          role: m.role,
          content: [
            { type: 'text', text: m.content || '' },
            ...m.images.map((img) => ({
              type: 'image_url',
              image_url: {
                url: img.startsWith('data:') ? img : `data:image/png;base64,${img}`,
              },
            })),
          ],
        };
      }
      return {
        role: m.role,
        content: m.content,
      };
    });

    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: buildOllamaHeaders(params.settings),
      body: JSON.stringify({
        model: params.model,
        messages: openAiMessages,
        stream: true,
        temperature: params.settings.temperature,
      }),
      signal: params.signal,
    });
  } else {
    response = await fetchImpl(`${baseUrl}/api/chat`, {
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
  }

  if (!response.ok) {
    const errText = await response.text().catch((err) => `[unreadable body: ${String(err)}]`);
    throw new Error(`Chat completion failed (${response.status}): ${errText || response.statusText}`);
  }

  if (!response.body) {
    throw new Error('Response stream was empty.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let thinking = '';

  const processLine = (line: string) => {
    let trimmed = line.trim();
    if (!trimmed) return;

    if (useOpenAi) {
      if (trimmed.startsWith('data: ')) {
        trimmed = trimmed.slice(6).trim();
      }
      if (trimmed === '[DONE]') {
        return;
      }
      let parsed: RawOpenAiChatChunk;
      try {
        parsed = JSON.parse(trimmed) as RawOpenAiChatChunk;
      } catch {
        params.onMalformedLine?.(trimmed);
        return;
      }
      if (parsed.error?.message) {
        throw new Error(`API error: ${parsed.error.message}`);
      }
      const delta = parsed.choices?.[0]?.delta;
      const contentDelta = delta?.content ?? '';
      const thinkingDelta = delta?.reasoning_content ?? delta?.reasoning ?? '';
      if (contentDelta || thinkingDelta) {
        content += contentDelta;
        thinking += thinkingDelta;
        params.onDelta({
          ...(contentDelta ? { content: contentDelta } : {}),
          ...(thinkingDelta ? { thinking: thinkingDelta } : {}),
        });
      }
      return;
    }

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
