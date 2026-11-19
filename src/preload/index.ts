import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AppSettings,
  AudioDeviceInfo,
  AudioLevelEvent,
  ContextDocKind,
  OllamaModelInfo,
  OllamaSettings,
  OllamaStreamEvent,
  PersistedStore,
  QATurn,
  SessionReport,
  ShortcutAction,
  StoragePathsInfo,
  SttEnvironmentStatus,
  TranscriptEntry,
} from '../shared/types';

export interface AskRequestPayload {
  sessionId: string;
  question: string;
  screenshotDataUrl?: string;
  images?: string[];
  useVisionModel?: boolean;
  autoTriggered?: boolean;
}

export interface AskStartResult {
  requestId: string;
  turn: QATurn;
}

export interface SnipCropBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  devicePixelRatio: number;
}

export interface NinjaApi {
  platform: string;
  getPathForFile: (file: File) => string;
  system: {
    getStoragePaths: () => Promise<StoragePathsInfo>;
    openDataDirectory: () => Promise<void>;
    exportDiagnostics: () => Promise<string | null>;
  };
  store: {
    get: () => Promise<PersistedStore>;
    updateSettings: (patch: Partial<AppSettings>) => Promise<PersistedStore>;
    resetShortcuts: () => Promise<PersistedStore>;
    updateShortcut: (action: ShortcutAction, accelerator: string) => Promise<{ ok: boolean; store: PersistedStore; error?: string }>;
    upsertDocument: (doc: {
      id?: string;
      title: string;
      kind: ContextDocKind;
      content: string;
      enabled: boolean;
    }) => Promise<PersistedStore>;
    deleteDocument: (id: string) => Promise<PersistedStore>;
    importDocumentFile: (kind: ContextDocKind) => Promise<PersistedStore | null>;
    importDocumentPath: (payload: { filePath: string; kind: ContextDocKind }) => Promise<PersistedStore>;
    importDocumentBuffer: (payload: {
      name: string;
      buffer?: Uint8Array;
      base64?: string;
      filePath?: string;
      kind: ContextDocKind;
    }) => Promise<PersistedStore>;
    createSession: (title?: string) => Promise<PersistedStore>;
    selectSession: (sessionId: string) => Promise<PersistedStore>;
    deleteSession: (sessionId: string) => Promise<PersistedStore>;
    clearSessionTranscripts: (sessionId: string) => Promise<PersistedStore>;
    exportSessionMarkdown: (sessionId: string) => Promise<string | null>;
    onChanged: (cb: (store: PersistedStore) => void) => () => void;
  };
  ollama: {
    listModels: (override?: Partial<OllamaSettings>) => Promise<OllamaModelInfo[]>;
    testConnection: (override?: Partial<OllamaSettings>) => Promise<{ ok: boolean; modelCount: number; error?: string }>;
    ask: (payload: AskRequestPayload) => Promise<AskStartResult>;
    generateSessionReport: (sessionId: string) => Promise<SessionReport>;
    abort: (requestId: string) => Promise<void>;
    onStream: (cb: (event: OllamaStreamEvent) => void) => () => void;
  };
  app: {
    quit: () => Promise<void>;
  };
  screen: {
    captureFull: () => Promise<string>;
    openSnip: () => Promise<void>;
    getSnipBackground: () => Promise<string | null>;
    completeSnip: (bounds: SnipCropBounds | null) => Promise<void>;
    cancelSnip: () => Promise<void>;
    cropDataUrl: (dataUrl: string, bounds: SnipCropBounds) => Promise<string>;
    onCaptured: (cb: (dataUrl: string) => void) => () => void;
    onOpenCropper: (cb: (dataUrl: string) => void) => () => void;
  };
  stt: {
    checkEnvironment: () => Promise<SttEnvironmentStatus>;
    installDependencies: () => Promise<{ ok: boolean; output: string }>;
    start: () => Promise<void>;
    startTest: () => Promise<void>;
    stop: () => Promise<void>;
    toggleChannel: (channel: 'mic' | 'system') => Promise<PersistedStore>;
    onStatus: (cb: (status: { state: string; detail?: string }) => void) => () => void;
    onLevel: (cb: (level: AudioLevelEvent) => void) => () => void;
    onTranscript: (cb: (entry: TranscriptEntry) => void) => () => void;
    onError: (cb: (message: string) => void) => () => void;
    onDevices: (cb: (devices: AudioDeviceInfo[]) => void) => () => void;
  };
  window: {
    openDashboard: () => Promise<void>;
    toggleOverlay: () => Promise<void>;
    setOverlayMinimized: (minimized: boolean) => Promise<void>;
    setOverlayOpacity: (opacity: number) => Promise<void>;
    setContentProtection: (enabled: boolean) => Promise<void>;
    setDashboardContentProtection: (enabled: boolean) => Promise<void>;
    setHideFromTaskbar: (hidden: boolean) => Promise<void>;
    setMinimizeToTray: (enabled: boolean) => Promise<void>;
    setIgnoreMouseEvents: (ignore: boolean) => Promise<void>;
    setMousePassthrough: (enabled: boolean) => Promise<void>;
    moveOverlayBy: (dx: number, dy: number) => Promise<void>;
    onCommand: (cb: (command: string) => void) => () => void;
  };
}

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: NinjaApi = {
  platform: process.platform,
  getPathForFile: (file: File) => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        return webUtils.getPathForFile(file);
      }
    } catch {
      // Fall through to file.path or empty string
    }
    return (file as any).path || '';
  },
  system: {
    getStoragePaths: () => ipcRenderer.invoke('system:get-storage-paths'),
    openDataDirectory: () => ipcRenderer.invoke('system:open-data-dir'),
    exportDiagnostics: () => ipcRenderer.invoke('system:export-diagnostics'),
  },
  store: {
    get: () => ipcRenderer.invoke('store:get'),
    updateSettings: (patch) => ipcRenderer.invoke('store:update-settings', patch),
    resetShortcuts: () => ipcRenderer.invoke('store:reset-shortcuts'),
    updateShortcut: (action, accelerator) =>
      ipcRenderer.invoke('store:update-shortcut', action, accelerator),
    upsertDocument: (doc) => ipcRenderer.invoke('store:upsert-document', doc),
    deleteDocument: (id) => ipcRenderer.invoke('store:delete-document', id),
    importDocumentFile: (kind) => ipcRenderer.invoke('store:import-document-file', kind),
    importDocumentPath: (payload) =>
      ipcRenderer.invoke('store:import-document-path', payload),
    importDocumentBuffer: (payload) =>
      ipcRenderer.invoke('store:import-document-buffer', payload),
    createSession: (title) => ipcRenderer.invoke('store:create-session', title),
    selectSession: (sessionId) => ipcRenderer.invoke('store:select-session', sessionId),
    deleteSession: (sessionId) => ipcRenderer.invoke('store:delete-session', sessionId),
    clearSessionTranscripts: (sessionId) => ipcRenderer.invoke('store:clear-transcripts', sessionId),
    exportSessionMarkdown: (sessionId) => ipcRenderer.invoke('store:export-markdown', sessionId),
    onChanged: (cb) => subscribe('store:changed', cb),
  },
  ollama: {
    listModels: (override) => ipcRenderer.invoke('ollama:list-models', override),
    testConnection: (override) => ipcRenderer.invoke('ollama:test-connection', override),
    ask: (payload) => ipcRenderer.invoke('ollama:ask', payload),
    generateSessionReport: (sessionId) => ipcRenderer.invoke('ollama:generate-report', sessionId),
    abort: (requestId) => ipcRenderer.invoke('ollama:abort', requestId),
    onStream: (cb) => subscribe('ollama:stream', cb),
  },
  app: {
    quit: () => ipcRenderer.invoke('app:quit'),
  },
  screen: {
    captureFull: () => ipcRenderer.invoke('screen:capture-full'),
    openSnip: () => ipcRenderer.invoke('screen:open-snip'),
    getSnipBackground: () => ipcRenderer.invoke('screen:get-snip-background'),
    completeSnip: (bounds) => ipcRenderer.invoke('screen:complete-snip', bounds),
    cancelSnip: () => ipcRenderer.invoke('screen:cancel-snip'),
    cropDataUrl: (dataUrl, bounds) => ipcRenderer.invoke('screen:crop-data-url', dataUrl, bounds),
    onCaptured: (cb) => subscribe('screen:captured', cb),
    onOpenCropper: (cb) => subscribe('screen:open-cropper', cb),
  },
  stt: {
    checkEnvironment: () => ipcRenderer.invoke('stt:check-env'),
    installDependencies: () => ipcRenderer.invoke('stt:install-deps'),
    start: () => ipcRenderer.invoke('stt:start'),
    startTest: () => ipcRenderer.invoke('stt:start-test'),
    stop: () => ipcRenderer.invoke('stt:stop'),
    toggleChannel: (channel) => ipcRenderer.invoke('stt:toggle-channel', channel),
    onStatus: (cb) => subscribe('stt:status', cb),
    onLevel: (cb) => subscribe('stt:level', cb),
    onTranscript: (cb) => subscribe('stt:transcript', cb),
    onError: (cb) => subscribe('stt:error', cb),
    onDevices: (cb) => subscribe('stt:devices', cb),
  },
  window: {
    openDashboard: () => ipcRenderer.invoke('window:open-dashboard'),
    toggleOverlay: () => ipcRenderer.invoke('window:toggle-overlay'),
    setOverlayMinimized: (minimized) => ipcRenderer.invoke('window:set-overlay-minimized', minimized),
    setOverlayOpacity: (opacity) => ipcRenderer.invoke('window:set-overlay-opacity', opacity),
    setContentProtection: (enabled) => ipcRenderer.invoke('window:set-content-protection', enabled),
    setDashboardContentProtection: (enabled) =>
      ipcRenderer.invoke('window:set-dashboard-content-protection', enabled),
    setHideFromTaskbar: (hidden) => ipcRenderer.invoke('window:set-hide-from-taskbar', hidden),
    setMinimizeToTray: (enabled) => ipcRenderer.invoke('window:set-minimize-to-tray', enabled),
    setIgnoreMouseEvents: (ignore) => ipcRenderer.invoke('window:set-ignore-mouse', ignore),
    setMousePassthrough: (enabled) => ipcRenderer.invoke('window:set-mouse-passthrough', enabled),
    moveOverlayBy: (dx, dy) => ipcRenderer.invoke('window:move-overlay-by', dx, dy),
    onCommand: (cb) => subscribe('window:command', cb),
  },
};

contextBridge.exposeInMainWorld('ninjaApi', api);
