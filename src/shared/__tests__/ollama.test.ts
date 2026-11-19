import { describe, expect, it, vi } from 'vitest';
import {
  buildOllamaHeaders,
  isOpenAiCompatible,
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

describe('ollama and openai-compatible client', () => {
  it('resolves local vs cloud base URLs cleanly without trailing slashes', () => {
    expect(resolveOllamaBaseUrl(baseSettings)).toBe('http://127.0.0.1:11434');
    expect(resolveOllamaBaseUrl({ ...baseSettings, mode: 'cloud' })).toBe('https://ollama.com');
  });

  it('detects OpenAI-compatible providers like Groq, OpenRouter, Cerebras, or /v1 endpoints', () => {
    expect(isOpenAiCompatible('https://api.groq.com/openai/v1')).toBe(true);
    expect(isOpenAiCompatible('https://openrouter.ai/api/v1')).toBe(true);
    expect(isOpenAiCompatible('https://api.cerebras.ai/v1')).toBe(true);
    expect(isOpenAiCompatible('http://127.0.0.1:8000/v1')).toBe(true);
    expect(isOpenAiCompatible('https://ollama.com')).toBe(false);
    expect(isOpenAiCompatible('http://127.0.0.1:11434')).toBe(false);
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
      'User-Agent': 'NinjaAI/1.0 (Windows NT 10.0; Win64; x64)',
    });
    expect(buildOllamaHeaders({ ...baseSettings, mode: 'cloud' })).toEqual({
      'Content-Type': 'application/json',
      'User-Agent': 'NinjaAI/1.0 (Windows NT 10.0; Win64; x64)',
      Authorization: 'Bearer test-cloud-key-123',
    });

    // Strips dangerous CRLF characters from API key to prevent header injection
    expect(buildOllamaHeaders({ ...baseSettings, mode: 'cloud', cloudApiKey: "test-key\r\nmalicious: header" })).toEqual({
      'Content-Type': 'application/json',
      'User-Agent': 'NinjaAI/1.0 (Windows NT 10.0; Win64; x64)',
      Authorization: 'Bearer test-keymalicious: header',
    });
  });

  it('lists models from /api/tags and maps metadata for native Ollama', async () => {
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

  it('lists models from OpenAI-compatible endpoint like Groq or OpenRouter', async () => {
    const groqSettings: OllamaSettings = {
      ...baseSettings,
      mode: 'cloud',
      cloudBaseUrl: 'https://api.groq.com/openai/v1',
      cloudApiKey: 'gsk_test123',
    };

    const mockFetch = vi.fn(async (url: string) => {
      expect(url).toBe('https://api.groq.com/openai/v1/models');
      return new Response(
        JSON.stringify({
          data: [
            { id: 'llama-3.3-70b-versatile', created: 1700000000 },
            { id: 'llama-3.1-8b-instant', created: 1700000000 },
          ],
        }),
        { status: 200 },
      );
    });

    const models = await listOllamaModels(groqSettings, mockFetch as unknown as typeof fetch);
    expect(models).toHaveLength(2);
    expect(models[0].name).toBe('llama-3.3-70b-versatile');
    expect(models[1].name).toBe('llama-3.1-8b-instant');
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

  it('streams SSE chat chunks from OpenAI-compatible provider like Groq/Cerebras', async () => {
    const sseBody = makeNdjsonStream([
      'data: {"choices":[{"delta":{"reasoning_content":"think step"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"Groq "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"Fast!"}}]}\n\n',
      'data: [DONE]\n\n',
    ]);

    const mockFetch = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
      const parsed = JSON.parse(String(init?.body));
      expect(parsed.model).toBe('llama-3.3-70b-versatile');
      expect(parsed.stream).toBe(true);
      return new Response(sseBody, { status: 200 });
    });

    const contentChunks: string[] = [];
    const thinkingChunks: string[] = [];

    const result = await streamOllamaChat({
      settings: {
        ...baseSettings,
        mode: 'cloud',
        cloudBaseUrl: 'https://api.groq.com/openai/v1',
        cloudApiKey: 'gsk_test123',
      },
      model: 'llama-3.3-70b-versatile',
      messages: [{ role: 'user', content: 'hello' }],
      onDelta: ({ content, thinking }) => {
        if (content) contentChunks.push(content);
        if (thinking) thinkingChunks.push(thinking);
      },
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(thinkingChunks.join('')).toBe('think step');
    expect(contentChunks.join('')).toBe('Groq Fast!');
    expect(result.content).toBe('Groq Fast!');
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
