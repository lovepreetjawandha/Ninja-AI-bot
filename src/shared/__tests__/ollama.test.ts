import { describe, expect, it, vi } from 'vitest';
import {
  buildOllamaHeaders,
  listOllamaModels,
  resolveOllamaBaseUrl,
  streamOllamaChat,
} from '../ollama';
import type { OllamaSettings } from '../types';

const baseSettings: OllamaSettings = {
  mode: 'local',
  localBaseUrl: 'http://127.0.0.1:11434/',
  cloudBaseUrl: 'https://ollama.com/',
  cloudApiKey: 'test-cloud-key-123',
  chatModel: 'llama3.2',
  visionModel: 'qwen2.5vl',
  temperature: 0.3,
  systemPrompt: 'Be concise.',
  responseLanguage: 'English',
};

function makeNdjsonStream(lines: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const line of lines) {
        controller.enqueue(encoder.encode(line));
      }
      controller.close();
    },
  });
}

describe('ollama client', () => {
  it('resolves local vs cloud base URLs cleanly without trailing slashes', () => {
    expect(resolveOllamaBaseUrl(baseSettings)).toBe('http://127.0.0.1:11434');
    expect(resolveOllamaBaseUrl({ ...baseSettings, mode: 'cloud' })).toBe('https://ollama.com');
  });

  it('rejects non-http(s) URLs to prevent unsafe protocol usage', () => {
    expect(() =>
      resolveOllamaBaseUrl({ ...baseSettings, localBaseUrl: 'file:///etc/passwd' }),
    ).toThrow(/http:\/\/ or https:\/\//i);
    expect(() =>
      resolveOllamaBaseUrl({ ...baseSettings, localBaseUrl: 'javascript:alert(1)' }),
    ).toThrow(/http:\/\/ or https:\/\//i);
  });

  it('attaches Authorization bearer header only in cloud mode when key is set', () => {
    expect(buildOllamaHeaders(baseSettings)).toEqual({
      'Content-Type': 'application/json',
    });
    expect(buildOllamaHeaders({ ...baseSettings, mode: 'cloud' })).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer test-cloud-key-123',
    });
  });

  it('lists models from /api/tags and maps metadata', async () => {
    const mockFetch = vi.fn(async (url: string) => {
      expect(url).toBe('http://127.0.0.1:11434/api/tags');
      return new Response(
        JSON.stringify({
          models: [
            {
              name: 'qwen2.5:7b',
              size: 4700000000,
              modified_at: '2026-01-01T00:00:00Z',
              details: { family: 'qwen2', parameter_size: '7B' },
            },
          ],
        }),
        { status: 200 },
      );
    });

    const models = await listOllamaModels(baseSettings, mockFetch as unknown as typeof fetch);
    expect(models).toEqual([
      {
        name: 'qwen2.5:7b',
        size: 4700000000,
        modifiedAt: '2026-01-01T00:00:00Z',
        family: 'qwen2',
        parameterSize: '7B',
      },
    ]);
  });

  it('streams NDJSON chat chunks including partial line splits and thinking tokens', async () => {
    const body = makeNdjsonStream([
      '{"message":{"role":"assistant","thinking":"plan"},"done":false}\n{"message":{"role":"assistant","content":"Hel',
      'lo "},"done":false}\n{"message":{"role":"assistant","content":"world"},"done":true}\n',
    ]);

    const mockFetch = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('https://ollama.com/api/chat');
      const parsed = JSON.parse(String(init?.body));
      expect(parsed.model).toBe('qwen2.5vl');
      expect(parsed.stream).toBe(true);
      expect(parsed.messages[0].images).toEqual(['base64imgdata']);
      return new Response(body, { status: 200 });
    });

    const contentChunks: string[] = [];
    const thinkingChunks: string[] = [];

    const result = await streamOllamaChat({
      settings: { ...baseSettings, mode: 'cloud' },
      model: 'qwen2.5vl',
      messages: [{ role: 'user', content: 'Describe screen', images: ['base64imgdata'] }],
      onDelta: ({ content, thinking }) => {
        if (content) contentChunks.push(content);
        if (thinking) thinkingChunks.push(thinking);
      },
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(thinkingChunks.join('')).toBe('plan');
    expect(contentChunks.join('')).toBe('Hello world');
    expect(result.content).toBe('Hello world');
    expect(result.thinking).toBe('plan');
  });

  it('surfaces descriptive error messages on non-2xx responses', async () => {
    const mockFetch = vi.fn(async () => new Response('{"error":"model not found"}', { status: 404 }));

    await expect(
      streamOllamaChat({
        settings: baseSettings,
        model: 'missing-model',
        messages: [{ role: 'user', content: 'hi' }],
        onDelta: () => {},
        fetchImpl: mockFetch as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/404.*model not found/i);
  });
});
