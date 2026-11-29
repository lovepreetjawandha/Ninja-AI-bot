import { DEFAULT_GROQ_VISION_MODEL, isGroqNonVisionModel } from './ollama';
import { DEFAULT_SHORTCUTS } from './shortcuts';
import type {
  AppSettings,
  ContextDocKind,
  ContextDocument,
  PersistedStore,
  SessionRecord,
} from './types';

export const DEFAULT_SYSTEM_PROMPT = [
  'You are Ninja AI, a concise, accurate real-time desktop assistant.',
  'Lead with the direct answer first, then bullet key trade-offs, complexity, or code when relevant.',
  'Keep explanations sharp and easy to scan in a compact overlay window.',
].join(' ');

export function createDefaultSettings(): AppSettings {
  return {
    ollama: {
      mode: 'local',
      localBaseUrl: 'http://127.0.0.1:11434',
      cloudBaseUrl: 'https://ollama.com',
      cloudApiKey: '',
      chatModel: 'llama3.2',
      visionModel: 'qwen2.5vl',
      temperature: 0.3,
      systemPrompt: DEFAULT_SYSTEM_PROMPT,
      responseLanguage: 'English',
    },
    stt: {
      pythonPath: 'D:\\Ninja AI\\data\\venv\\Scripts\\python.exe',
      whisperModel: 'base.en',
      language: 'en',
      captureMic: true,
      captureSystem: true,
      micDeviceId: null,
      systemDeviceId: null,
      vadThreshold: 0.015,
    },
    session: {
      autoAnswer: false,
      autoAnswerCooldownMs: 9000,
      chatMode: 'copilot',
    },
    window: {
      opacity: 0.94,
      contentProtection: true,
      hideDashboardFromScreenCapture: false,
      hideFromTaskbar: true,
      minimizeToTray: true,
      alwaysOnTop: true,
      mousePassthrough: false,
    },
    shortcuts: { ...DEFAULT_SHORTCUTS },
  };
}

export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function createSession(title?: string): SessionRecord {
  const now = Date.now();
  return {
    id: createId('sess'),
    title:
      title?.trim() ||
      `Session ${new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
    createdAt: now,
    updatedAt: now,
    transcripts: [],
    turns: [],
  };
}

export function createDefaultStore(): PersistedStore {
  const initialSession = createSession('Workspace Session');
  return {
    version: 2,
    settings: createDefaultSettings(),
    documents: [],
    sessions: [initialSession],
    activeSessionId: initialSession.id,
  };
}

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

export const GROQ_OPENAI_BASE_URL = 'https://api.groq.com/openai/v1';

export function hydrateStore(
  raw: unknown,
  env: Record<string, string | undefined> = {},
): PersistedStore {
  const defaults = createDefaultStore();
  if (!raw || typeof raw !== 'object') {
    return applyEnvApiKeyFallback(defaults, env);
  }

  const parsed = raw as DeepPartial<PersistedStore>;
  const rawSettings = parsed.settings ?? {};

  const settings: AppSettings = {
    ollama: {
      ...defaults.settings.ollama,
      ...(rawSettings.ollama ?? {}),
    },
    stt: {
      ...defaults.settings.stt,
      ...(rawSettings.stt ?? {}),
    },
    session: {
      ...defaults.settings.session,
      ...(rawSettings.session ?? {}),
    },
    window: {
      ...defaults.settings.window,
      ...(rawSettings.window ?? {}),
    },
    shortcuts: {
      ...defaults.settings.shortcuts,
      ...(rawSettings.shortcuts ?? {}),
    },
  };

  const documents = Array.isArray(parsed.documents)
    ? (parsed.documents.filter((d): d is ContextDocument =>
        Boolean(d && typeof d.id === 'string'),
      ) as ContextDocument[])
    : [];

  const sessions =
    Array.isArray(parsed.sessions) && parsed.sessions.length > 0
      ? (parsed.sessions.filter((s): s is SessionRecord =>
          Boolean(s && typeof s.id === 'string'),
        ) as SessionRecord[])
      : defaults.sessions;

  const activeSessionId =
    typeof parsed.activeSessionId === 'string' && sessions.some((s) => s.id === parsed.activeSessionId)
      ? parsed.activeSessionId
      : sessions[0]?.id ?? null;

  return applyEnvApiKeyFallback(
    {
      version: 2,
      settings,
      documents,
      sessions,
      activeSessionId,
    },
    env,
  );
}

function applyEnvApiKeyFallback(
  store: PersistedStore,
  env: Record<string, string | undefined>,
): PersistedStore {
  let ollama = { ...store.settings.ollama };
  let changed = false;

  const groqKey = env.GROQ_API_KEY?.replace(/[\r\n]/g, '').trim();
  if (groqKey && ollama.cloudApiKey.trim().length === 0) {
    ollama.cloudApiKey = groqKey;
    changed = true;
    const isDefaultOllamaCloudUrl = ollama.cloudBaseUrl.replace(/\/+$/, '') === 'https://ollama.com';
    if (groqKey.startsWith('gsk_') && isDefaultOllamaCloudUrl) {
      ollama.mode = 'cloud';
      ollama.cloudBaseUrl = GROQ_OPENAI_BASE_URL;
      if (ollama.chatModel === 'llama3.2') {
        ollama.chatModel = 'qwen/qwen3.8-27b';
      }
      if (ollama.visionModel === 'qwen2.5vl') {
        ollama.visionModel = DEFAULT_GROQ_VISION_MODEL;
      }
    }
  }

  // Ensure Groq Cloud never stays stuck on a text-only or retired Groq vision model
  if (
    ollama.mode === 'cloud' &&
    ollama.cloudBaseUrl.toLowerCase().includes('groq.com') &&
    isGroqNonVisionModel(ollama.visionModel)
  ) {
    ollama.visionModel = DEFAULT_GROQ_VISION_MODEL;
    changed = true;
  }

  if (!changed) {
    return store;
  }

  return {
    ...store,
    settings: {
      ...store.settings,
      ollama,
    },
  };
}

export interface UpsertDocumentInput {
  id?: string;
  title: string;
  kind: ContextDocKind;
  content: string;
  enabled: boolean;
}

export function upsertDocument(store: PersistedStore, input: UpsertDocumentInput): PersistedStore {
  const now = Date.now();
  if (input.id) {
    const exists = store.documents.some((d) => d.id === input.id);
    if (exists) {
      return {
        ...store,
        documents: store.documents.map((doc) =>
          doc.id === input.id
            ? {
                ...doc,
                title: input.title.trim() || doc.title,
                kind: input.kind,
                content: input.content,
                enabled: input.enabled,
                updatedAt: now,
              }
            : doc,
        ),
      };
    }
  }

  const newDoc: ContextDocument = {
    id: input.id ?? createId('doc'),
    title: input.title.trim() || 'Untitled Context',
    kind: input.kind,
    content: input.content,
    enabled: input.enabled,
    updatedAt: now,
  };

  return {
    ...store,
    documents: [newDoc, ...store.documents],
  };
}

export function exportSessionMarkdown(session: SessionRecord): string {
  const lines: string[] = [
    `# ${session.title}`,
    '',
    `Created: ${new Date(session.createdAt).toISOString()}`,
    '',
  ];

  if (session.report?.markdown) {
    lines.push('## Session Insights Report', '', session.report.markdown, '');
  }

  if (session.transcripts.length > 0) {
    lines.push('## Live Transcript', '');
    for (const entry of session.transcripts) {
      const speaker = entry.channel === 'system' ? 'System' : 'You';
      const time = new Date(entry.timestampMs).toLocaleTimeString();
      lines.push(`- [${time}] **${speaker}**: ${entry.text}`);
    }
    lines.push('');
  }

  if (session.turns.length > 0) {
    lines.push('## Q&A History', '');
    for (const turn of session.turns) {
      lines.push(`### Q: ${turn.question || '(Auto-context / Screenshot)'}`);
      lines.push(`*Model: ${turn.model} (${turn.mode})*`, '');
      lines.push(turn.answer || turn.errorMessage || '_No response_');
      lines.push('');
    }
  }

  return lines.join('\n');
}
