export type OllamaMode = 'local' | 'cloud';

export interface OllamaSettings {
  mode: OllamaMode;
  localBaseUrl: string;
  cloudBaseUrl: string;
  cloudApiKey: string;
  chatModel: string;
  visionModel: string;
  temperature: number;
  systemPrompt: string;
  responseLanguage: string;
}

export interface SttSettings {
  pythonPath: string;
  whisperModel: string;
  language: string;
  captureMic: boolean;
  captureSystem: boolean;
  micDeviceId: string | null;
  systemDeviceId: string | null;
  vadThreshold: number;
}

export interface SessionBehaviorSettings {
  autoAnswer: boolean;
  autoAnswerCooldownMs: number;
  chatMode: 'copilot' | 'chat';
}

export interface WindowSettings {
  opacity: number;
  contentProtection: boolean;
  hideDashboardFromScreenCapture: boolean;
  hideFromTaskbar: boolean;
  minimizeToTray: boolean;
  alwaysOnTop: boolean;
  mousePassthrough: boolean;
}

export type ShortcutAction =
  | 'answer'
  | 'screenshot'
  | 'toggleAudio'
  | 'toggleSystemAudio'
  | 'toggleChatMode'
  | 'toggleOverlay'
  | 'minimizeOverlay'
  | 'toggleDashboard'
  | 'prevAnswer'
  | 'nextAnswer'
  | 'focusInput';

export type ShortcutMap = Record<ShortcutAction, string>;

export interface AppSettings {
  ollama: OllamaSettings;
  stt: SttSettings;
  session: SessionBehaviorSettings;
  window: WindowSettings;
  shortcuts: ShortcutMap;
}

export type ContextDocKind = 'resume' | 'role' | 'notes';

export interface ContextDocument {
  id: string;
  title: string;
  kind: ContextDocKind;
  content: string;
  enabled: boolean;
  updatedAt: number;
}

export type AudioChannel = 'mic' | 'system';

export interface TranscriptEntry {
  id: string;
  channel: AudioChannel;
  text: string;
  timestampMs: number;
  isFinal: boolean;
}

export interface QATurn {
  id: string;
  question: string;
  answer: string;
  thinking?: string;
  model: string;
  mode: OllamaMode;
  screenshotDataUrl?: string;
  images?: string[];
  createdAt: number;
  durationMs?: number;
  status: 'streaming' | 'done' | 'error' | 'aborted';
  errorMessage?: string;
  autoTriggered?: boolean;
}

export interface SessionReport {
  markdown: string;
  generatedAt: number;
  model: string;
  mode: OllamaMode;
}

export interface SessionRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  transcripts: TranscriptEntry[];
  turns: QATurn[];
  report?: SessionReport;
}

export interface PersistedStore {
  version: number;
  settings: AppSettings;
  documents: ContextDocument[];
  sessions: SessionRecord[];
  activeSessionId: string | null;
}

export interface OllamaModelInfo {
  name: string;
  size?: number;
  modifiedAt?: string;
  family?: string;
  parameterSize?: string;
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: string[];
}

export interface OllamaStreamEvent {
  type: 'chunk' | 'done' | 'error' | 'status';
  requestId: string;
  contentDelta?: string;
  thinkingDelta?: string;
  error?: string;
  statusMessage?: string;
  retryInfo?: {
    attempt: number;
    maxRetries: number;
    delayMs: number;
  };
  durationMs?: number;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
  kind: AudioChannel;
  isDefault?: boolean;
}

export interface AudioLevelEvent {
  mic: number;
  system: number;
  micSpeaking: boolean;
  systemSpeaking: boolean;
}

export interface SttEnvironmentStatus {
  pythonExecutable: string;
  pythonVersion: string | null;
  fasterWhisperAvailable: boolean;
  audioBackend: 'pyaudiowpatch' | 'soundcard' | 'none';
  devices: AudioDeviceInfo[];
  whisperCacheDir?: string;
  error?: string;
}

export interface StoragePathsInfo {
  dataDir: string;
  storeFile: string;
  logsDir: string;
  whisperCacheDir: string;
  ollamaModelsDir: string;
  venvPythonPath: string;
}

export type SidecarEvent =
  | { type: 'ready'; backend: string; model: string }
  | { type: 'status'; state: 'idle' | 'loading' | 'listening' | 'testing' | 'stopped'; detail?: string }
  | { type: 'devices'; devices: AudioDeviceInfo[] }
  | { type: 'level'; mic: number; system: number; micSpeaking: boolean; systemSpeaking: boolean }
  | { type: 'transcript'; channel: AudioChannel; text: string; timestampMs: number; isFinal: boolean }
  | { type: 'error'; message: string };

export type SidecarCommand =
  | {
      type: 'start';
      model: string;
      language: string;
      captureMic: boolean;
      captureSystem: boolean;
      micDeviceId: string | null;
      systemDeviceId: string | null;
      vadThreshold: number;
      cacheDir?: string;
      cloudApiKey?: string;
      cloudBaseUrl?: string;
    }
  | {
      type: 'test_audio';
      captureMic: boolean;
      captureSystem: boolean;
      micDeviceId: string | null;
      systemDeviceId: string | null;
      vadThreshold: number;
    }
  | { type: 'stop' }
  | { type: 'list_devices' }
  | { type: 'update_channels'; captureMic: boolean; captureSystem: boolean }
  | { type: 'shutdown' };
