import { describe, expect, it } from 'vitest';
import { parseDotEnv, upsertDotEnvKey } from '../env';
import {
  createDefaultStore,
  createSession,
  exportSessionMarkdown,
  hydrateStore,
  upsertDocument,
} from '../storage';

describe('storage helpers', () => {
  it('hydrates partial or legacy JSON safely with defaults', () => {
    const hydrated = hydrateStore({
      settings: {
        ollama: {
          mode: 'cloud',
          chatModel: 'qwen3:32b',
        },
      },
    });

    expect(hydrated.settings.ollama.mode).toBe('cloud');
    expect(hydrated.settings.ollama.chatModel).toBe('qwen3:32b');
    expect(hydrated.settings.ollama.localBaseUrl).toBe('http://127.0.0.1:11434');
    expect(hydrated.settings.ollama.cloudBaseUrl).toBe('https://ollama.com');
    expect(hydrated.settings.shortcuts.answer).toBe('CommandOrControl+Enter');
  });

  it('upserts and updates documents immutably', () => {
    const store = createDefaultStore();
    const added = upsertDocument(store, {
      title: 'Backend Resume',
      kind: 'resume',
      content: 'Go, Rust, Postgres',
      enabled: true,
    });

    expect(added.documents).toHaveLength(1);
    expect(store.documents).toHaveLength(0);

    const updated = upsertDocument(added, {
      id: added.documents[0].id,
      title: 'Backend Resume v2',
      kind: 'resume',
      content: 'Go, Rust, Postgres, Kafka',
      enabled: false,
    });

    expect(updated.documents).toHaveLength(1);
    expect(updated.documents[0].title).toBe('Backend Resume v2');
    expect(updated.documents[0].enabled).toBe(false);
  });

  it('exports a session with transcripts and Q&A turns to clean Markdown', () => {
    const session = createSession('Architecture Review');
    session.transcripts.push({
      id: 't1',
      channel: 'system',
      text: 'Walk through caching strategy.',
      timestampMs: 1700000000000,
      isFinal: true,
    });
    session.turns.push({
      id: 'q1',
      question: 'Caching strategy?',
      answer: 'Use read-through Redis with jittered TTL.',
      model: 'llama3.2',
      mode: 'local',
      createdAt: 1700000005000,
      status: 'done',
    });

    const md = exportSessionMarkdown(session);
    expect(md).toContain('# Architecture Review');
    expect(md).toContain('**System**: Walk through caching strategy.');
    expect(md).toContain('### Q: Caching strategy?');
    expect(md).toContain('Use read-through Redis with jittered TTL.');
  });

  it('hydrates empty cloudApiKey from GROQ_API_KEY env and aligns Groq endpoint when unconfigured', () => {
    const hydrated = hydrateStore(
      {
        settings: {
          ollama: {
            mode: 'cloud',
            cloudBaseUrl: 'https://ollama.com',
            cloudApiKey: '',
            chatModel: 'qwen/qwen3.8-27b',
          },
        },
      },
      { GROQ_API_KEY: 'gsk_env_fallback_123456' },
    );

    expect(hydrated.settings.ollama.mode).toBe('cloud');
    expect(hydrated.settings.ollama.cloudApiKey).toBe('gsk_env_fallback_123456');
    expect(hydrated.settings.ollama.cloudBaseUrl).toBe('https://api.groq.com/openai/v1');
  });

  it('preserves explicit stored cloudApiKey over GROQ_API_KEY env fallback', () => {
    const hydrated = hydrateStore(
      {
        settings: {
          ollama: {
            mode: 'cloud',
            cloudBaseUrl: 'https://openrouter.ai/api/v1',
            cloudApiKey: 'sk-or-v1-explicit-key',
          },
        },
      },
      { GROQ_API_KEY: 'gsk_env_fallback_123456' },
    );

    expect(hydrated.settings.ollama.cloudApiKey).toBe('sk-or-v1-explicit-key');
    expect(hydrated.settings.ollama.cloudBaseUrl).toBe('https://openrouter.ai/api/v1');
  });

  it('parses and upserts .env keys cleanly without dropping existing entries', () => {
    const raw = '# comment\nOTHER_KEY="abc"\nGROQ_API_KEY=old_key\n';
    expect(parseDotEnv(raw)).toEqual({
      OTHER_KEY: 'abc',
      GROQ_API_KEY: 'old_key',
    });

    const updated = upsertDotEnvKey(raw, 'GROQ_API_KEY', 'gsk_new_key');
    expect(parseDotEnv(updated)).toEqual({
      OTHER_KEY: 'abc',
      GROQ_API_KEY: 'gsk_new_key',
    });

    const appended = upsertDotEnvKey('FOO=bar\n', 'GROQ_API_KEY', 'gsk_added');
    expect(parseDotEnv(appended)).toEqual({
      FOO: 'bar',
      GROQ_API_KEY: 'gsk_added',
    });
  });

  it('migrates text-only openai/gpt-oss-20b visionModel on Groq Cloud to qwen/qwen3.8-27b', () => {
    const hydrated = hydrateStore({
      settings: {
        ollama: {
          mode: 'cloud',
          cloudBaseUrl: 'https://api.groq.com/openai/v1',
          cloudApiKey: 'gsk_test123',
          chatModel: 'qwen/qwen3.8-27b',
          visionModel: 'openai/gpt-oss-20b',
        },
      },
    });

    expect(hydrated.settings.ollama.visionModel).toBe('qwen/qwen3.8-27b');
  });
});
