import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  session,
  shell,
  Tray,
} from 'electron';
import { shouldTriggerAutoAnswer } from '../shared/autoAnswer';
import { accumulateTranscript } from '../shared/transcriptAccumulator';
import { redactSecretsFromText, sanitizeSettingsForExport } from '../shared/diagnostics';
import { parseDotEnv, upsertDotEnvKey } from '../shared/env';
import { listOllamaModels, resolveVisionModel, streamOllamaChat } from '../shared/ollama';
import { buildChatMessages, buildSessionReportMessages } from '../shared/promptBuilder';
import { DEFAULT_SHORTCUTS, isValidAccelerator } from '../shared/shortcuts';
import {
  createId,
  createSession,
  exportSessionMarkdown,
  upsertDocument,
} from '../shared/storage';
import type {
  AppSettings,
  ContextDocKind,
  OllamaSettings,
  OllamaStreamEvent,
  PersistedStore,
  QATurn,
  SessionReport,
  ShortcutAction,
  StoragePathsInfo,
  TranscriptEntry,
} from '../shared/types';
import { DiagnosticLogger } from './logger';
import { resolveStoragePaths } from './paths';
import { parseDocumentBuffer, parseDocumentFile } from './docParser';
import { capturePrimaryDisplayPng, cropDataUrl, type CropRect } from './screenshot';
import { SttSidecarManager } from './sidecar';
import { LocalStoreManager } from './store';

// Set legitimate application identity for Windows Task Manager and shell integration
app.name = 'Ninja AI';
app.setName('Ninja AI');
if (process.platform === 'win32') {
  app.setAppUserModelId('com.ninjaai.desktop');
}

// Resolve all app storage onto D:\Ninja AI\data (or NINJA_DATA_DIR) BEFORE app ready
const appRoot = app.isPackaged
  ? path.dirname(process.execPath)
  : path.resolve(__dirname, '..', '..');
const envFilePath = path.join(appRoot, '.env');

function loadDotEnvIntoProcess(): void {
  try {
    if (!fs.existsSync(envFilePath)) return;
    const parsed = parseDotEnv(fs.readFileSync(envFilePath, 'utf-8'));
    for (const [k, v] of Object.entries(parsed)) {
      if (!process.env[k] && v.length > 0) {
        process.env[k] = v;
      }
    }
  } catch {
    // non-fatal if .env is unreadable
  }
}

function persistGroqApiKeyToDotEnv(apiKey: string): void {
  const clean = apiKey.replace(/[\r\n]/g, '').trim();
  if (!clean) return;
  try {
    const existing = fs.existsSync(envFilePath) ? fs.readFileSync(envFilePath, 'utf-8') : '';
    const updated = upsertDotEnvKey(existing, 'GROQ_API_KEY', clean);
    fs.writeFileSync(envFilePath, updated, 'utf-8');
    process.env.GROQ_API_KEY = clean;
  } catch (err) {
    logger?.warn('Env', `Failed to persist GROQ_API_KEY to .env: ${String(err)}`);
  }
}

loadDotEnvIntoProcess();
const storagePaths: StoragePathsInfo = resolveStoragePaths(appRoot);
const electronUserDataDir = path.join(storagePaths.dataDir, 'electron-userdata');
fs.mkdirSync(electronUserDataDir, { recursive: true });
app.setPath('userData', electronUserDataDir);

const logger = new DiagnosticLogger(storagePaths.logsDir);

const DEV_SERVER_URL = process.env.NINJA_DEV_URL;
const isDev = Boolean(DEV_SERVER_URL);

let overlayWin: BrowserWindow | null = null;
let dashboardWin: BrowserWindow | null = null;
let snipWin: BrowserWindow | null = null;
let hiddenOwnerWin: BrowserWindow | null = null;
let tray: Tray | null = null;
let isAppQuitting = false;

function getHiddenOwner(): BrowserWindow {
  if (!hiddenOwnerWin || hiddenOwnerWin.isDestroyed()) {
    hiddenOwnerWin = new BrowserWindow({
      show: false,
      width: 0,
      height: 0,
      skipTaskbar: true,
      frame: false,
    });
  }
  return hiddenOwnerWin;
}

let pendingSnipBackground: string | null = null;
let savedExpandedBounds: Electron.Rectangle | null = null;
let isOverlayMinimized = false;
let lastAutoAnswerAt = 0;
let lastAutoAnsweredTranscriptId: string | null = null;
let lastAutoAnsweredText: string | null = null;
let autoAnswerDebounceTimer: NodeJS.Timeout | null = null;
let lastSystemSpeechTimestamp = 0;

function scheduleAutoAnswerEvaluation(): void {
  if (!storeManager) return;
  const state = storeManager.getState();
  if (!state.settings.session.autoAnswer) return;

  if (autoAnswerDebounceTimer) {
    clearTimeout(autoAnswerDebounceTimer);
    autoAnswerDebounceTimer = null;
  }

  const minSilenceMs = 1500;
  const checkDelayMs = 1600;

  autoAnswerDebounceTimer = setTimeout(() => {
    autoAnswerDebounceTimer = null;
    const curState = storeManager.getState();
    if (!curState.settings.session.autoAnswer) return;

    // If an active stream is currently generating tokens, do not interrupt;
    // when the active stream completes, its .then/.catch handler calls scheduleAutoAnswerEvaluation()
    if (activeStreams.size > 0) return;

    const activeId = curState.activeSessionId ?? curState.sessions[0]?.id;
    const curSession = curState.sessions.find((s) => s.id === activeId);
    if (!curSession || curSession.transcripts.length === 0) return;

    const now = Date.now();
    const silenceMs = now - lastSystemSpeechTimestamp;

    // If the speaker is still speaking or silence interval has not elapsed, reschedule to recheck
    if (silenceMs < minSilenceMs) {
      const waitRemaining = Math.max(400, minSilenceMs - silenceMs + 100);
      autoAnswerDebounceTimer = setTimeout(() => scheduleAutoAnswerEvaluation(), waitRemaining);
      return;
    }

    const sysTranscripts = curSession.transcripts.filter((t) => t.channel === 'system');
    if (sysTranscripts.length === 0) return;
    const latestSys = sysTranscripts[sysTranscripts.length - 1];

    const shouldAuto = shouldTriggerAutoAnswer({
      enabled: curState.settings.session.autoAnswer,
      isStreaming: activeStreams.size > 0,
      entry: latestSys,
      lastAutoTriggeredAt: lastAutoAnswerAt,
      cooldownMs: Math.min(curState.settings.session.autoAnswerCooldownMs || 2500, 2500),
      recentSpeakerSilenceMs: silenceMs,
      minSilenceMs,
      nowMs: now,
      lastAnsweredTranscriptId: lastAutoAnsweredTranscriptId,
      lastAnsweredText: lastAutoAnsweredText,
    });

    if (shouldAuto) {
      lastAutoAnswerAt = now;
      lastAutoAnsweredTranscriptId = latestSys.id;
      lastAutoAnsweredText = latestSys.text.trim();
      logger.info('AutoAnswer', `Triggering auto-answer for question: "${latestSys.text.slice(0, 100)}"`);
      executeOllamaAsk({
        sessionId: activeId,
        question: latestSys.text.trim(),
        autoTriggered: true,
      });
    }
  }, checkDelayMs);
}

const activeStreams = new Map<string, AbortController>();
let storeManager: LocalStoreManager;
const sidecar = new SttSidecarManager(storagePaths, logger);

function getPreloadPath(): string {
  return path.join(__dirname, '..', 'preload', 'index.cjs');
}

function getAppIcon(): Electron.NativeImage {
  const iconPath = path.join(__dirname, '..', '..', 'assets', 'icon.png');
  if (fs.existsSync(iconPath)) {
    return nativeImage.createFromPath(iconPath);
  }
  const rootAsset = path.join(process.cwd(), 'assets', 'icon.png');
  if (fs.existsSync(rootAsset)) {
    return nativeImage.createFromPath(rootAsset);
  }
  const iconSvg =
    'data:image/svg+xml;base64,' +
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#18191d"/><path d="M4 12V4l8 8V4" stroke="#f4f4f5" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
    ).toString('base64');
  return nativeImage.createFromDataURL(iconSvg);
}

function loadWindowRoute(win: BrowserWindow, route: 'overlay' | 'dashboard' | 'snip'): void {
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    logger.error('Window', `Failed to load ${route} (${errorCode}): ${errorDescription} at ${validatedURL}`);
  });
  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    logger.info('Renderer', `[${route}:${level}] ${message} (${sourceId}:${line})`);
  });

  if (isDev && DEV_SERVER_URL) {
    win.loadURL(`${DEV_SERVER_URL}/?window=${route}`);
  } else {
    const htmlPath = path.join(__dirname, '..', 'renderer', 'index.html');
    win.loadFile(htmlPath, { query: { window: route } });
  }
}

function broadcast(channel: string, payload: unknown): void {
  for (const win of [overlayWin, dashboardWin]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

function createOverlayWindow(): BrowserWindow {
  if (overlayWin && !overlayWin.isDestroyed()) {
    if (overlayWin.isMinimized()) overlayWin.restore();
    overlayWin.show();
    overlayWin.focus();
    return overlayWin;
  }

  const display = screen.getPrimaryDisplay();
  const width = Math.min(560, Math.max(380, display.workArea.width - 48));
  const height = Math.min(650, Math.max(480, display.workArea.height - 48));
  const x = Math.round(display.workArea.x + display.workArea.width - width - 24);
  const y = Math.round(display.workArea.y + 24);
  const winSettings = storeManager.getState().settings.window;

  overlayWin = new BrowserWindow({
    parent: getHiddenOwner(),
    x,
    y,
    width,
    height,
    minWidth: 320,
    minHeight: 48,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: winSettings.alwaysOnTop,
    skipTaskbar: true,
    resizable: true,
    hasShadow: true,
    icon: getAppIcon(),
    title: 'Ninja AI Overlay',
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  overlayWin.setOpacity(Math.max(0.35, Math.min(1, winSettings.opacity)));
  overlayWin.setContentProtection(winSettings.contentProtection !== false);
  overlayWin.setSkipTaskbar(true);
  if (winSettings.alwaysOnTop) {
    overlayWin.setAlwaysOnTop(true, 'floating');
  }
  overlayWin.setIgnoreMouseEvents(false);

  loadWindowRoute(overlayWin, 'overlay');

  overlayWin.once('ready-to-show', () => {
    logger.info('Window', 'Overlay ready-to-show triggered, showing window');
    overlayWin?.setSkipTaskbar(true);
    overlayWin?.show();
    overlayWin?.focus();
  });
  setTimeout(() => {
    if (overlayWin && !overlayWin.isDestroyed() && !overlayWin.isVisible()) {
      logger.info('Window', 'Fallback: showing overlay window');
      overlayWin.setSkipTaskbar(true);
      overlayWin.show();
      overlayWin.focus();
    }
  }, 1000);

  overlayWin.on('close', (e: Electron.Event) => {
    if (!isAppQuitting) {
      e.preventDefault();
      overlayWin?.hide();
    }
  });

  overlayWin.on('closed', () => {
    overlayWin = null;
  });

  return overlayWin;
}

function createDashboardWindow(): BrowserWindow {
  if (dashboardWin && !dashboardWin.isDestroyed()) {
    if (dashboardWin.isMinimized()) dashboardWin.restore();
    dashboardWin.setSkipTaskbar(true);
    dashboardWin.show();
    dashboardWin.focus();
    return dashboardWin;
  }

  const display = screen.getPrimaryDisplay();
  const width = Math.min(1140, Math.max(880, display.workArea.width - 60));
  const height = Math.min(740, Math.max(540, display.workArea.height - 60));

  dashboardWin = new BrowserWindow({
    parent: getHiddenOwner(),
    width,
    height,
    minWidth: 880,
    minHeight: 540,
    center: true,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: true,
    resizable: true,
    autoHideMenuBar: true,
    show: false,
    skipTaskbar: true,
    icon: getAppIcon(),
    title: 'Ninja AI — Workspace',
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  // Honor the user's "Dashboard screen-share privacy protection" setting.
  // On Windows 10 2004+ (build 19041+) and Windows 11, Electron's setContentProtection(true)
  // uses WDA_EXCLUDEFROMCAPTURE to hide the window transparently during screen shares.
  const winSettings = storeManager.getState().settings.window;
  applyDashboardContentProtection(Boolean(winSettings.hideDashboardFromScreenCapture));
  dashboardWin.setSkipTaskbar(true);
  loadWindowRoute(dashboardWin, 'dashboard');

  dashboardWin.once('ready-to-show', () => {
    logger.info('Window', 'Dashboard ready-to-show triggered, showing window');
    dashboardWin?.setSkipTaskbar(true);
    dashboardWin?.show();
    dashboardWin?.focus();
  });

  setTimeout(() => {
    if (dashboardWin && !dashboardWin.isDestroyed() && !dashboardWin.isVisible()) {
      logger.info('Window', 'Fallback: showing dashboard window');
      dashboardWin.setSkipTaskbar(true);
      dashboardWin.show();
      dashboardWin.focus();
    }
  }, 1200);

  dashboardWin.on('minimize', () => {
    dashboardWin?.hide();
  });

  // When closing with X button, hide instead of destroying window so React state persists
  dashboardWin.on('close', (e: Electron.Event) => {
    if (!isAppQuitting) {
      e.preventDefault();
      dashboardWin?.hide();
    }
  });

  dashboardWin.on('closed', () => {
    dashboardWin = null;
  });

  return dashboardWin;
}

function applyDashboardContentProtection(enabled: boolean): void {
  if (dashboardWin && !dashboardWin.isDestroyed()) {
    dashboardWin.setContentProtection(enabled);
    // Use layered alpha composition (< 1 opacity) when protected so Windows DWM
    // excludes the window transparently like the overlay instead of painting a black box.
    dashboardWin.setOpacity(enabled ? 0.99 : 1);
  }
}

function toggleDashboardVisibility(): void {
  if (!dashboardWin || dashboardWin.isDestroyed()) {
    createDashboardWindow();
    return;
  }
  if (dashboardWin.isVisible()) {
    dashboardWin.hide();
  } else {
    if (dashboardWin.isMinimized()) dashboardWin.restore();
    dashboardWin.setSkipTaskbar(true);
    dashboardWin.show();
    dashboardWin.focus();
  }
}

function setupTray(): void {
  if (tray && !tray.isDestroyed()) return;
  try {
    tray = new Tray(getAppIcon());
    tray.setToolTip('Ninja AI');
    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show / Hide Overlay (Ctrl+\\)',
        click: () => toggleOverlayVisibility(),
      },
      {
        label: 'Open Workspace Dashboard (Ctrl+Shift+D)',
        click: () => toggleDashboardVisibility(),
      },
      { type: 'separator' },
      {
        label: 'Capture Screen Region (Ctrl+Shift+S)',
        click: () => void openRegionSnip(),
      },
      {
        label: 'Toggle Audio Listening (Ctrl+Shift+A)',
        click: () => {
          const state = storeManager.getState();
          sidecar.start(state.settings.stt, {
            cloudApiKey: state.settings.ollama.cloudApiKey,
            cloudBaseUrl: state.settings.ollama.cloudBaseUrl,
          });
        },
      },
      { type: 'separator' },
      {
        label: 'Quit Ninja AI',
        click: () => {
          isAppQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(contextMenu);
    tray.on('click', () => {
      if (!overlayWin || overlayWin.isDestroyed()) {
        createOverlayWindow();
        return;
      }
      if (!overlayWin.isVisible()) {
        overlayWin.show();
        if (isOverlayMinimized) setOverlayMinimizedState(false);
        overlayWin.focus();
      } else {
        overlayWin.focus();
      }
    });
    tray.on('double-click', () => {
      toggleDashboardVisibility();
    });
  } catch (err) {
    logger.error('Tray', `Failed to initialize system tray: ${String(err)}`);
  }
}

async function openRegionSnip(): Promise<void> {
  if (snipWin && !snipWin.isDestroyed()) {
    snipWin.focus();
    return;
  }

  const wasOverlayVisible = Boolean(overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible());
  const wasDashboardVisible = Boolean(dashboardWin && !dashboardWin.isDestroyed() && dashboardWin.isVisible());
  if (wasOverlayVisible && overlayWin) {
    overlayWin.hide();
  }
  if (wasDashboardVisible && dashboardWin) {
    dashboardWin.hide();
  }
  if (wasOverlayVisible || wasDashboardVisible) {
    await new Promise((r) => setTimeout(r, 120));
  }

  let capture: { dataUrl: string; width: number; height: number };
  try {
    capture = await capturePrimaryDisplayPng();
    pendingSnipBackground = capture.dataUrl;
  } catch (err) {
    logger.error('ScreenCapture', `Failed to capture primary display: ${String(err)}`);
    if (wasOverlayVisible && overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.show();
    }
    if (wasDashboardVisible && dashboardWin && !dashboardWin.isDestroyed()) {
      dashboardWin.show();
    }
    throw err;
  }



  // Restore overlay immediately — NO full-screen window is placed over the desktop!
  // This guarantees Google Meet screen sharing never freezes, and meeting participants
  // never see any selection rectangles, darkened screens, or dimension pills.
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.show();
    if (isOverlayMinimized) setOverlayMinimizedState(false);
    overlayWin.focus();
    overlayWin.webContents.send('screen:open-cropper', capture.dataUrl);
  }
  if (wasDashboardVisible && dashboardWin && !dashboardWin.isDestroyed()) {
    dashboardWin.show();
  }
}

function toggleOverlayVisibility(): void {
  if (!overlayWin || overlayWin.isDestroyed()) {
    createOverlayWindow();
    return;
  }
  if (overlayWin.isVisible()) {
    overlayWin.hide();
  } else {
    overlayWin.show();
    overlayWin.focus();
    const hideTaskbar = storeManager.getState().settings.window.hideFromTaskbar !== false;
    if (hideTaskbar) {
      overlayWin.setSkipTaskbar(true);
    }
  }
}

function setOverlayMinimizedState(minimized: boolean): void {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  if (minimized === isOverlayMinimized) return;

  if (minimized) {
    savedExpandedBounds = overlayWin.getBounds();
    isOverlayMinimized = true;
    overlayWin.setBounds({
      x: savedExpandedBounds.x + Math.max(0, savedExpandedBounds.width - 360),
      y: savedExpandedBounds.y,
      width: 360,
      height: 52,
    });
  } else {
    isOverlayMinimized = false;
    const current = overlayWin.getBounds();
    const targetW = savedExpandedBounds?.width ?? 560;
    const targetH = savedExpandedBounds?.height ?? 650;
    overlayWin.setBounds({
      x: Math.max(0, current.x - Math.max(0, targetW - current.width)),
      y: current.y,
      width: targetW,
      height: targetH,
    });
  }
  overlayWin.webContents.send('window:command', minimized ? 'minimized' : 'restored');
}

function nudgeOverlay(dx: number, dy: number): void {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  const b = overlayWin.getBounds();
  overlayWin.setPosition(b.x + dx, b.y + dy);
}

function executeOllamaAsk(payload: {
  sessionId: string;
  question: string;
  screenshotDataUrl?: string;
  images?: string[];
  useVisionModel?: boolean;
  autoTriggered?: boolean;
}): { requestId: string; turn: QATurn } {
  const state = storeManager.getState();
  const session = state.sessions.find((s) => s.id === payload.sessionId) ?? state.sessions[0];
  const ollamaSettings = state.settings.ollama;

  // Prevent multiple unnecessary or duplicate simultaneous API requests
  if (payload.autoTriggered && activeStreams.size > 0) {
    logger.info('Ollama', 'Skipping auto-triggered request: an active stream is already processing');
    const existingTurn = session?.turns[session.turns.length - 1];
    return { requestId: existingTurn?.id ?? 'in-flight', turn: existingTurn ?? ({} as QATurn) };
  }

  // If a manual prompt arrives while a stream is in flight, cleanly abort prior stream to prevent token limit exhaustion
  if (activeStreams.size > 0) {
    logger.info('Ollama', `Aborting ${activeStreams.size} prior in-flight stream(s) in favor of new prompt`);
    for (const [priorId, priorCtrl] of activeStreams.entries()) {
      priorCtrl.abort();
      activeStreams.delete(priorId);
    }
  }

  // Mark latest system transcript as answered if user manually triggers an answer
  if (!payload.autoTriggered && session) {
    const sysTranscripts = session.transcripts.filter((t) => t.channel === 'system');
    if (sysTranscripts.length > 0) {
      const latestSys = sysTranscripts[sysTranscripts.length - 1];
      lastAutoAnsweredTranscriptId = latestSys.id;
      lastAutoAnsweredText = latestSys.text.trim();
    }
  }

  const allImages: string[] = [];
  if (Array.isArray(payload.images)) {
    for (const img of payload.images) {
      if (img && typeof img === 'string') allImages.push(img);
    }
  }
  if (payload.screenshotDataUrl && !allImages.includes(payload.screenshotDataUrl)) {
    allImages.push(payload.screenshotDataUrl);
  }

  const hasImages = allImages.length > 0;
  const model =
    hasImages || payload.useVisionModel
      ? resolveVisionModel(ollamaSettings)
      : ollamaSettings.chatModel;

  const requestId = createId('req');
  const turn: QATurn = {
    id: requestId,
    question: payload.question.trim(),
    answer: '',
    thinking: '',
    model,
    mode: ollamaSettings.mode,
    screenshotDataUrl: allImages[0],
    images: allImages,
    createdAt: Date.now(),
    status: 'streaming',
    autoTriggered: payload.autoTriggered,
  };

  storeManager.update((cur) => ({
    ...cur,
    sessions: cur.sessions.map((s) =>
      s.id === session.id ? { ...s, updatedAt: Date.now(), turns: [...s.turns, turn] } : s,
    ),
  }));

  const messages = buildChatMessages({
    systemPrompt: ollamaSettings.systemPrompt,
    responseLanguage: ollamaSettings.responseLanguage,
    documents: state.documents,
    transcripts: session.transcripts,
    question: payload.question,
    screenshotDataUrl: allImages[0],
    images: allImages,
    previousTurns: session.turns,
    chatMode: state.settings.session.chatMode,
  });

  const controller = new AbortController();
  activeStreams.set(requestId, controller);

  logger.info(
    'Ollama',
    `Starting stream ${requestId} (${ollamaSettings.mode}/${model}, auto=${Boolean(payload.autoTriggered)})`,
  );

  void streamOllamaChat({
    settings: ollamaSettings,
    model,
    messages,
    signal: controller.signal,
    maxRetries: 3,
    onRetry: ({ attempt, maxRetries, delayMs, message }) => {
      logger.warn('Ollama', `[Rate Limit 429] Stream ${requestId}: ${message}`);
      storeManager.update((cur) => ({
        ...cur,
        sessions: cur.sessions.map((s) =>
          s.id === session.id
            ? {
                ...s,
                updatedAt: Date.now(),
                turns: s.turns.map((t) =>
                  t.id === requestId
                    ? {
                        ...t,
                        status: 'streaming',
                        errorMessage: message,
                      }
                    : t,
                ),
              }
            : s,
        ),
      }));
      broadcast('ollama:stream', {
        type: 'status',
        requestId,
        statusMessage: message,
        retryInfo: { attempt, maxRetries, delayMs },
      });
    },
    onMalformedLine: (line) => {
      logger.warn('OllamaStream', `Malformed NDJSON line ignored: ${line.slice(0, 160)}`);
    },
    onDelta: ({ content, thinking }) => {
      const event: OllamaStreamEvent = {
        type: 'chunk',
        requestId,
        contentDelta: content,
        thinkingDelta: thinking,
      };
      broadcast('ollama:stream', event);
    },
  })
    .then((res) => {
      activeStreams.delete(requestId);
      storeManager.update((cur) => ({
        ...cur,
        sessions: cur.sessions.map((s) =>
          s.id === session.id
            ? {
                ...s,
                updatedAt: Date.now(),
                turns: s.turns.map((t) =>
                  t.id === requestId
                    ? {
                        ...t,
                        answer: res.content,
                        thinking: res.thinking || undefined,
                        durationMs: res.durationMs,
                        status: 'done',
                      }
                    : t,
                ),
              }
            : s,
        ),
      }));
      broadcast('ollama:stream', {
        type: 'done',
        requestId,
        durationMs: res.durationMs,
      } satisfies OllamaStreamEvent);
      logger.info('Ollama', `Completed stream ${requestId} in ${res.durationMs}ms`);
      scheduleAutoAnswerEvaluation();
    })
    .catch((err) => {
      activeStreams.delete(requestId);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const errMessage = isAbort
        ? 'Generation stopped.'
        : err instanceof Error
          ? err.message
          : String(err);

      logger.error('Ollama', `Stream ${requestId} ${isAbort ? 'aborted' : 'failed'}: ${errMessage}`);
      storeManager.update((cur) => ({
        ...cur,
        sessions: cur.sessions.map((s) =>
          s.id === session.id
            ? {
                ...s,
                updatedAt: Date.now(),
                turns: s.turns.map((t) =>
                  t.id === requestId
                    ? {
                        ...t,
                        status: isAbort ? 'aborted' : 'error',
                        errorMessage: isAbort ? undefined : errMessage,
                      }
                    : t,
                ),
              }
            : s,
        ),
      }));
      broadcast('ollama:stream', {
        type: 'error',
        requestId,
        error: errMessage,
      } satisfies OllamaStreamEvent);
      scheduleAutoAnswerEvaluation();
    });

  return { requestId, turn };
}

function registerGlobalShortcuts(): void {
  globalShortcut.unregisterAll();
  const shortcuts = storeManager.getState().settings.shortcuts;

  const tryRegister = (accelerator: string, label: string, handler: () => void) => {
    if (!isValidAccelerator(accelerator)) return;
    try {
      const ok = globalShortcut.register(accelerator, handler);
      if (!ok) {
        logger.warn('Shortcuts', `Could not bind "${accelerator}" for ${label} (in use by another app)`);
      }
    } catch (err) {
      logger.warn('Shortcuts', `Failed registering "${accelerator}" for ${label}: ${String(err)}`);
    }
  };

  tryRegister(shortcuts.answer, 'answer', () => {
    if (overlayWin && !overlayWin.isDestroyed()) {
      if (!overlayWin.isVisible()) overlayWin.show();
      overlayWin.webContents.send('window:command', 'answer');
    }
  });

  tryRegister(shortcuts.screenshot, 'screenshot', () => {
    void openRegionSnip().catch((err) => logger.error('Shortcuts', `Snip failed: ${String(err)}`));
  });

  tryRegister(shortcuts.toggleAudio, 'toggleAudio', () => {
    if (sidecar.isRunning()) {
      sidecar.stop();
    } else {
      const state = storeManager.getState();
      sidecar.start(state.settings.stt, {
        cloudApiKey: state.settings.ollama.cloudApiKey,
        cloudBaseUrl: state.settings.ollama.cloudBaseUrl,
      });
    }
  });

  tryRegister(shortcuts.toggleSystemAudio, 'toggleSystemAudio', () => {
    const next = storeManager.update((state) => ({
      ...state,
      settings: {
        ...state.settings,
        stt: {
          ...state.settings.stt,
          captureSystem: !state.settings.stt.captureSystem,
        },
      },
    }));
    sidecar.updateChannels(next.settings.stt.captureMic, next.settings.stt.captureSystem);
  });

  tryRegister(shortcuts.toggleChatMode, 'toggleChatMode', () => {
    storeManager.update((state) => ({
      ...state,
      settings: {
        ...state.settings,
        session: {
          ...state.settings.session,
          chatMode: state.settings.session.chatMode === 'copilot' ? 'chat' : 'copilot',
        },
      },
    }));
  });

  tryRegister(shortcuts.toggleOverlay, 'toggleOverlay', () => toggleOverlayVisibility());

  tryRegister(shortcuts.minimizeOverlay, 'minimizeOverlay', () => {
    if (overlayWin && !overlayWin.isDestroyed()) {
      if (!overlayWin.isVisible()) overlayWin.show();
      setOverlayMinimizedState(!isOverlayMinimized);
    }
  });

  tryRegister(shortcuts.toggleDashboard, 'toggleDashboard', () => {
    toggleDashboardVisibility();
  });

  tryRegister(shortcuts.prevAnswer, 'prevAnswer', () => {
    overlayWin?.webContents.send('window:command', 'prevAnswer');
  });

  tryRegister(shortcuts.nextAnswer, 'nextAnswer', () => {
    overlayWin?.webContents.send('window:command', 'nextAnswer');
  });

  tryRegister(shortcuts.focusInput, 'focusInput', () => {
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.show();
      overlayWin.focus();
      if (isOverlayMinimized) setOverlayMinimizedState(false);
      overlayWin.webContents.send('window:command', 'focusInput');
    }
  });

  tryRegister('CommandOrControl+Shift+Up', 'nudgeUp', () => nudgeOverlay(0, -40));
  tryRegister('CommandOrControl+Shift+Down', 'nudgeDown', () => nudgeOverlay(0, 40));
  tryRegister('CommandOrControl+Shift+Left', 'nudgeLeft', () => nudgeOverlay(-40, 0));
  tryRegister('CommandOrControl+Shift+Right', 'nudgeRight', () => nudgeOverlay(40, 0));
}

function wireSidecarEvents(): void {
  sidecar.onEvent((evt) => {
    if (evt.type === 'status') {
      broadcast('stt:status', { state: evt.state, detail: evt.detail });
    } else if (evt.type === 'level') {
      if (evt.systemSpeaking) {
        lastSystemSpeechTimestamp = Date.now();
      }
      if (evt.micSpeaking && autoAnswerDebounceTimer) {
        clearTimeout(autoAnswerDebounceTimer);
        autoAnswerDebounceTimer = null;
      }
      broadcast('stt:level', {
        mic: evt.mic,
        system: evt.system,
        micSpeaking: evt.micSpeaking,
        systemSpeaking: evt.systemSpeaking,
      });
    } else if (evt.type === 'devices') {
      broadcast('stt:devices', evt.devices);
    } else if (evt.type === 'error') {
      broadcast('stt:error', evt.message);
    } else if (evt.type === 'transcript') {
      const entry: TranscriptEntry = {
        id: createId('tr'),
        channel: evt.channel,
        text: evt.text,
        timestampMs: evt.timestampMs,
        isFinal: evt.isFinal,
      };

      let activeEntry: TranscriptEntry = entry;
      storeManager.update((state) => {
        const activeId = state.activeSessionId ?? state.sessions[0]?.id;
        return {
          ...state,
          sessions: state.sessions.map((s) => {
            if (s.id !== activeId) return s;
            const res = accumulateTranscript(s.transcripts, entry);
            activeEntry = res.activeEntry;
            return {
              ...s,
              updatedAt: Date.now(),
              transcripts: res.transcripts,
            };
          }),
        };
      });
      broadcast('stt:transcript', activeEntry);

      // Intelligent Auto-Answer: triggers seamlessly for 1st, 2nd, 3rd and subsequent questions
      if (evt.channel === 'system') {
        lastSystemSpeechTimestamp = Date.now();
        scheduleAutoAnswerEvaluation();
      } else if (evt.channel === 'mic') {
        // If candidate speaks on microphone, pause auto-answer so we never interrupt them
        if (autoAnswerDebounceTimer) {
          clearTimeout(autoAnswerDebounceTimer);
          autoAnswerDebounceTimer = null;
        }
      }
    }
  });
}

function registerIpcHandlers(): void {
  // System & D: Drive Storage diagnostics
  ipcMain.handle('system:get-storage-paths', () => storagePaths);

  ipcMain.handle('system:open-data-dir', async () => {
    await shell.openPath(storagePaths.dataDir);
  });

  ipcMain.handle('system:export-diagnostics', async () => {
    const parentWin = dashboardWin && !dashboardWin.isDestroyed() ? dashboardWin : (overlayWin && !overlayWin.isDestroyed() ? overlayWin : null);
    const dialogOpts = {
      defaultPath: path.join(storagePaths.logsDir, `ninja-ai-diagnostics-${Date.now()}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    };
    const saveRes = parentWin
      ? await dialog.showSaveDialog(parentWin, dialogOpts)
      : await dialog.showSaveDialog(dialogOpts);
    if (saveRes.canceled || !saveRes.filePath) return null;

    const bundle = {
      exportedAt: new Date().toISOString(),
      platform: process.platform,
      electronVersion: process.versions.electron,
      nodeVersion: process.versions.node,
      storagePaths,
      settings: sanitizeSettingsForExport(storeManager.getState().settings),
      recentLogs: logger.getRecentLines().map(redactSecretsFromText),
    };
    fs.writeFileSync(saveRes.filePath, JSON.stringify(bundle, null, 2), 'utf-8');
    return saveRes.filePath;
  });

  ipcMain.handle('store:get', () => storeManager.getState());

  ipcMain.handle('store:update-settings', (_evt, patch: Partial<AppSettings>) => {
    const next = storeManager.update((state) => ({
      ...state,
      settings: {
        ollama: { ...state.settings.ollama, ...(patch.ollama ?? {}) },
        stt: { ...state.settings.stt, ...(patch.stt ?? {}) },
        session: { ...state.settings.session, ...(patch.session ?? {}) },
        window: { ...state.settings.window, ...(patch.window ?? {}) },
        shortcuts: { ...state.settings.shortcuts, ...(patch.shortcuts ?? {}) },
      },
    }));

    if (patch.window) {
      if (overlayWin && !overlayWin.isDestroyed()) {
        overlayWin.setOpacity(Math.max(0.35, Math.min(1, next.settings.window.opacity)));
        overlayWin.setContentProtection(next.settings.window.contentProtection !== false);
        overlayWin.setAlwaysOnTop(next.settings.window.alwaysOnTop, 'floating');
        overlayWin.setSkipTaskbar(next.settings.window.hideFromTaskbar !== false);
        overlayWin.setIgnoreMouseEvents(next.settings.window.mousePassthrough, { forward: true });
      }
      if (dashboardWin && !dashboardWin.isDestroyed()) {
        applyDashboardContentProtection(Boolean(next.settings.window.hideDashboardFromScreenCapture));
        dashboardWin.setSkipTaskbar(true);
      }
    }
    if (patch.ollama?.cloudApiKey !== undefined) {
      const nextKey = next.settings.ollama.cloudApiKey.trim();
      const isGroq =
        nextKey.startsWith('gsk_') ||
        next.settings.ollama.cloudBaseUrl.toLowerCase().includes('groq.com');
      if (isGroq && nextKey.length > 0) {
        persistGroqApiKeyToDotEnv(nextKey);
      }
    }
    if (patch.shortcuts) {
      registerGlobalShortcuts();
    }
    if (patch.stt) {
      sidecar.updateChannels(next.settings.stt.captureMic, next.settings.stt.captureSystem);
    }
    return next;
  });

  ipcMain.handle('store:reset-shortcuts', () => {
    const next = storeManager.update((state) => ({
      ...state,
      settings: {
        ...state.settings,
        shortcuts: { ...DEFAULT_SHORTCUTS },
      },
    }));
    registerGlobalShortcuts();
    return next;
  });

  ipcMain.handle('store:update-shortcut', (_evt, action: ShortcutAction, accelerator: string) => {
    if (!isValidAccelerator(accelerator)) {
      return {
        ok: false,
        store: storeManager.getState(),
        error: `Invalid shortcut "${accelerator}". Include at least one modifier (Ctrl/Alt/Shift) + key.`,
      };
    }
    const next = storeManager.update((state) => ({
      ...state,
      settings: {
        ...state.settings,
        shortcuts: {
          ...state.settings.shortcuts,
          [action]: accelerator,
        },
      },
    }));
    registerGlobalShortcuts();
    return { ok: true, store: next };
  });

  ipcMain.handle(
    'store:upsert-document',
    (
      _evt,
      doc: { id?: string; title: string; kind: ContextDocKind; content: string; enabled: boolean },
    ) => storeManager.update((state) => upsertDocument(state, doc)),
  );

  ipcMain.handle('store:delete-document', (_evt, id: string) =>
    storeManager.update((state) => ({
      ...state,
      documents: state.documents.filter((d) => d.id !== id),
    })),
  );

  ipcMain.handle('store:import-document-file', async (_evt, kind: ContextDocKind) => {
    const parentWin = dashboardWin && !dashboardWin.isDestroyed() ? dashboardWin : null;
    const dialogOpts = {
      properties: ['openFile'] as ('openFile')[],
      filters: [
        {
          name: 'Resumes & Documents (*.pdf, *.docx, *.doc, *.rtf, *.txt, *.md)',
          extensions: ['pdf', 'docx', 'doc', 'rtf', 'txt', 'md', 'markdown', 'json'],
        },
      ],
    };
    const result = parentWin
      ? await dialog.showOpenDialog(parentWin, dialogOpts)
      : await dialog.showOpenDialog(dialogOpts);
    if (result.canceled || result.filePaths.length === 0) return null;
    const filePath = result.filePaths[0];
    const pythonPath = storeManager.getState().settings.stt.pythonPath;
    try {
      const { text, title } = await parseDocumentFile(filePath, pythonPath);
      return storeManager.update((state) =>
        upsertDocument(state, { title, kind, content: text, enabled: true }),
      );
    } catch (err) {
      logger.error('DocParser', `Failed to parse document ${filePath}: ${String(err)}`);
      throw err;
    }
  });

  ipcMain.handle(
    'store:import-document-path',
    async (
      _evt,
      payload: { filePath: string; kind: ContextDocKind },
    ) => {
      if (!payload || !payload.filePath) {
        throw new Error('Invalid document path payload');
      }
      const resolvedPath = path.resolve(payload.filePath);
      if (!fs.existsSync(resolvedPath)) {
        throw new Error(`File does not exist on disk: ${payload.filePath}`);
      }
      const pythonPath = storeManager.getState().settings.stt.pythonPath;
      try {
        const { text, title } = await parseDocumentFile(resolvedPath, pythonPath);
        return storeManager.update((state) =>
          upsertDocument(state, { title, kind: payload.kind, content: text, enabled: true }),
        );
      } catch (err) {
        logger.error('DocParser', `Failed to parse document path ${resolvedPath}: ${String(err)}`);
        throw err;
      }
    },
  );

  ipcMain.handle(
    'store:import-document-buffer',
    async (
      _evt,
      payload: {
        name: string;
        buffer?: Uint8Array | ArrayBuffer | any;
        base64?: string;
        filePath?: string;
        kind: ContextDocKind;
      },
    ) => {
      if (!payload || !payload.name) {
        throw new Error('Invalid document buffer payload');
      }

      const pythonPath = storeManager.getState().settings.stt.pythonPath;

      // Fast-path: if a valid local filePath is present, parse directly from disk
      if (payload.filePath && fs.existsSync(payload.filePath)) {
        try {
          const { text, title } = await parseDocumentFile(payload.filePath, pythonPath);
          return storeManager.update((state) =>
            upsertDocument(state, { title, kind: payload.kind, content: text, enabled: true }),
          );
        } catch (pathErr) {
          logger.warn('DocParser', `Direct file parse failed for ${payload.filePath}, falling back to buffer: ${String(pathErr)}`);
        }
      }

      let buf: Buffer;
      if (payload.base64 && typeof payload.base64 === 'string') {
        buf = Buffer.from(payload.base64, 'base64');
      } else if (payload.buffer) {
        if (Buffer.isBuffer(payload.buffer)) {
          buf = payload.buffer;
        } else if (payload.buffer instanceof Uint8Array) {
          buf = Buffer.from(payload.buffer.buffer, payload.buffer.byteOffset, payload.buffer.byteLength);
        } else if (payload.buffer instanceof ArrayBuffer) {
          buf = Buffer.from(payload.buffer);
        } else if ((payload.buffer as any)?.buffer instanceof ArrayBuffer) {
          buf = Buffer.from((payload.buffer as any).buffer);
        } else if (Array.isArray((payload.buffer as any)?.data)) {
          buf = Buffer.from((payload.buffer as any).data);
        } else {
          buf = Buffer.from(payload.buffer as any);
        }
      } else {
        throw new Error('No valid buffer or file path provided');
      }

      if (buf.length > 25 * 1024 * 1024) {
        throw new Error('File exceeds maximum allowed size (25MB)');
      }

      const safeName = path.basename(payload.name).replace(/[^a-zA-Z0-9._\- ]/g, '_');
      try {
        const { text, title } = await parseDocumentBuffer(buf, safeName, pythonPath);
        return storeManager.update((state) =>
          upsertDocument(state, { title, kind: payload.kind, content: text, enabled: true }),
        );
      } catch (err) {
        logger.error('DocParser', `Failed to parse dropped file ${safeName}: ${String(err)}`);
        throw err;
      }
    },
  );

  ipcMain.handle('store:create-session', (_evt, title?: string) => {
    const session = createSession(title);
    return storeManager.update((state) => ({
      ...state,
      sessions: [session, ...state.sessions],
      activeSessionId: session.id,
    }));
  });

  ipcMain.handle('store:select-session', (_evt, sessionId: string) =>
    storeManager.update((state) => ({
      ...state,
      activeSessionId: state.sessions.some((s) => s.id === sessionId)
        ? sessionId
        : state.activeSessionId,
    })),
  );

  ipcMain.handle('store:delete-session', (_evt, sessionId: string) =>
    storeManager.update((state) => {
      const remaining = state.sessions.filter((s) => s.id !== sessionId);
      const sessions = remaining.length > 0 ? remaining : [createSession('Workspace Session')];
      const activeSessionId =
        state.activeSessionId === sessionId ? sessions[0].id : state.activeSessionId;
      return { ...state, sessions, activeSessionId };
    }),
  );

  ipcMain.handle('store:clear-transcripts', (_evt, sessionId: string) =>
    storeManager.update((state) => ({
      ...state,
      sessions: state.sessions.map((s) =>
        s.id === sessionId ? { ...s, transcripts: [], updatedAt: Date.now() } : s,
      ),
    })),
  );

  ipcMain.handle('store:export-markdown', async (_evt, sessionId: string) => {
    const session = storeManager.getState().sessions.find((s) => s.id === sessionId);
    if (!session) return null;
    const markdown = exportSessionMarkdown(session);
    const parentWin = dashboardWin && !dashboardWin.isDestroyed() ? dashboardWin : null;
    const dialogOpts = {
      defaultPath: path.join(
        storagePaths.dataDir,
        `${session.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.md`,
      ),
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    };
    const saveRes = parentWin
      ? await dialog.showSaveDialog(parentWin, dialogOpts)
      : await dialog.showSaveDialog(dialogOpts);
    if (saveRes.canceled || !saveRes.filePath) return null;
    fs.writeFileSync(saveRes.filePath, markdown, 'utf-8');
    return saveRes.filePath;
  });

  // Ollama handlers
  ipcMain.handle('ollama:list-models', async (_evt, override?: Partial<OllamaSettings>) => {
    const settings = { ...storeManager.getState().settings.ollama, ...(override ?? {}) };
    return listOllamaModels(settings);
  });

  ipcMain.handle('ollama:test-connection', async (_evt, override?: Partial<OllamaSettings>) => {
    const settings = { ...storeManager.getState().settings.ollama, ...(override ?? {}) };
    try {
      const models = await listOllamaModels(settings);
      return { ok: true, modelCount: models.length };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn('Ollama', `Connection test failed: ${msg}`);
      return { ok: false, modelCount: 0, error: msg };
    }
  });

  ipcMain.handle('ollama:ask', async (_evt, payload) => executeOllamaAsk(payload));

  ipcMain.handle('ollama:generate-report', async (_evt, sessionId: string) => {
    const state = storeManager.getState();
    const session = state.sessions.find((s) => s.id === sessionId);
    if (!session) {
      throw new Error('Session not found.');
    }
    const ollamaSettings = state.settings.ollama;
    const messages = buildSessionReportMessages(session, state.documents);
    const result = await streamOllamaChat({
      settings: ollamaSettings,
      model: ollamaSettings.chatModel,
      messages,
      onDelta: () => {},
    });

    const report: SessionReport = {
      markdown: result.content.trim() || 'No summary generated.',
      generatedAt: Date.now(),
      model: ollamaSettings.chatModel,
      mode: ollamaSettings.mode,
    };

    storeManager.update((cur) => ({
      ...cur,
      sessions: cur.sessions.map((s) =>
        s.id === sessionId ? { ...s, report, updatedAt: Date.now() } : s,
      ),
    }));

    return report;
  });

  ipcMain.handle('ollama:abort', (_evt, requestId: string) => {
    const controller = activeStreams.get(requestId);
    if (controller) {
      controller.abort();
      activeStreams.delete(requestId);
    }
  });

  // Screenshot / snip handlers
  ipcMain.handle('screen:capture-full', async () => {
    const wasVisible = Boolean(overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible());
    if (wasVisible && overlayWin) {
      overlayWin.hide();
      await new Promise((r) => setTimeout(r, 100));
    }
    try {
      const cap = await capturePrimaryDisplayPng();
      return cap.dataUrl;
    } finally {
      if (wasVisible && overlayWin && !overlayWin.isDestroyed()) {
        overlayWin.show();
      }
    }
  });

  ipcMain.handle('screen:open-snip', async () => {
    await openRegionSnip();
  });

  ipcMain.handle('screen:get-snip-background', () => pendingSnipBackground);

  ipcMain.handle('screen:complete-snip', (_evt, bounds: CropRect | null) => {
    const bg = pendingSnipBackground;
    pendingSnipBackground = null;
    if (snipWin && !snipWin.isDestroyed()) {
      snipWin.close();
    }
    if (!bg) return;
    const output = bounds ? cropDataUrl(bg, bounds) : bg;
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.show();
      if (isOverlayMinimized) setOverlayMinimizedState(false);
      overlayWin.webContents.send('screen:captured', output);
    }
  });

  ipcMain.handle('screen:crop-data-url', (_evt, dataUrl: string, bounds: CropRect) => {
    return cropDataUrl(dataUrl, bounds);
  });

  ipcMain.handle('screen:cancel-snip', () => {
    pendingSnipBackground = null;
    if (snipWin && !snipWin.isDestroyed()) {
      snipWin.close();
    }
  });

  // STT Sidecar handlers
  ipcMain.handle('stt:check-env', () =>
    sidecar.checkEnvironment(storeManager.getState().settings.stt.pythonPath),
  );

  ipcMain.handle('stt:install-deps', () =>
    sidecar.installDependencies(storeManager.getState().settings.stt.pythonPath),
  );

  ipcMain.handle('stt:start', () => {
    const state = storeManager.getState();
    sidecar.start(state.settings.stt, {
      cloudApiKey: state.settings.ollama.cloudApiKey,
      cloudBaseUrl: state.settings.ollama.cloudBaseUrl,
    });
  });

  ipcMain.handle('stt:start-test', () => {
    sidecar.startAudioTest(storeManager.getState().settings.stt);
  });

  ipcMain.handle('stt:stop', () => {
    sidecar.stop();
  });

  ipcMain.handle('stt:toggle-channel', (_evt, channel: 'mic' | 'system') => {
    const next = storeManager.update((state) => ({
      ...state,
      settings: {
        ...state.settings,
        stt: {
          ...state.settings.stt,
          captureMic: channel === 'mic' ? !state.settings.stt.captureMic : state.settings.stt.captureMic,
          captureSystem:
            channel === 'system' ? !state.settings.stt.captureSystem : state.settings.stt.captureSystem,
        },
      },
    }));
    sidecar.updateChannels(next.settings.stt.captureMic, next.settings.stt.captureSystem);
    return next;
  });

  ipcMain.handle('app:quit', () => {
    isAppQuitting = true;
    app.quit();
  });

  // Window handlers
  ipcMain.handle('window:open-dashboard', () => {
    toggleDashboardVisibility();
  });

  ipcMain.handle('window:toggle-overlay', () => {
    toggleOverlayVisibility();
  });

  ipcMain.handle('window:set-overlay-minimized', (_evt, minimized: boolean) => {
    setOverlayMinimizedState(minimized);
  });

  ipcMain.handle('window:set-overlay-opacity', (_evt, opacity: number) => {
    const clamped = Math.max(0.35, Math.min(1, opacity));
    storeManager.update((state) => ({
      ...state,
      settings: { ...state.settings, window: { ...state.settings.window, opacity: clamped } },
    }));
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.setOpacity(clamped);
    }
  });

  ipcMain.handle('window:set-content-protection', (_evt, enabled: boolean) => {
    storeManager.update((state) => ({
      ...state,
      settings: {
        ...state.settings,
        window: { ...state.settings.window, contentProtection: enabled },
      },
    }));
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setContentProtection(enabled);
  });

  ipcMain.handle('window:set-dashboard-content-protection', (_evt, enabled: boolean) => {
    storeManager.update((state) => ({
      ...state,
      settings: {
        ...state.settings,
        window: { ...state.settings.window, hideDashboardFromScreenCapture: enabled },
      },
    }));
    applyDashboardContentProtection(Boolean(enabled));
  });

  ipcMain.handle('window:set-hide-from-taskbar', (_evt, hidden: boolean) => {
    storeManager.update((state) => ({
      ...state,
      settings: {
        ...state.settings,
        window: { ...state.settings.window, hideFromTaskbar: hidden },
      },
    }));
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setSkipTaskbar(hidden);
    if (dashboardWin && !dashboardWin.isDestroyed()) dashboardWin.setSkipTaskbar(hidden);
  });

  ipcMain.handle('window:set-minimize-to-tray', (_evt, enabled: boolean) => {
    storeManager.update((state) => ({
      ...state,
      settings: {
        ...state.settings,
        window: { ...state.settings.window, minimizeToTray: enabled },
      },
    }));
  });

  ipcMain.handle('window:set-mouse-passthrough', (_evt, enabled: boolean) => {
    storeManager.update((state) => ({
      ...state,
      settings: {
        ...state.settings,
        window: { ...state.settings.window, mousePassthrough: enabled },
      },
    }));
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.setIgnoreMouseEvents(enabled, { forward: true });
    }
  });

  ipcMain.handle('window:set-ignore-mouse', (_evt, ignore: boolean) => {
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.setIgnoreMouseEvents(ignore, { forward: true });
    }
  });

  ipcMain.handle('window:move-overlay-by', (_evt, dx: number, dy: number) => {
    if (overlayWin && !overlayWin.isDestroyed()) {
      const [curX, curY] = overlayWin.getPosition();
      overlayWin.setPosition(Math.round(curX + dx), Math.round(curY + dy));
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.exit(0);
} else {
  app.on('second-instance', () => {
    logger.info('App', 'Second instance launch detected, bringing windows to foreground');
    if (dashboardWin && !dashboardWin.isDestroyed()) {
      if (dashboardWin.isMinimized()) dashboardWin.restore();
      dashboardWin.show();
      dashboardWin.focus();
    } else {
      createDashboardWindow();
    }
    if (overlayWin && !overlayWin.isDestroyed()) {
      if (overlayWin.isMinimized()) overlayWin.restore();
      if (isOverlayMinimized) setOverlayMinimizedState(false);
      overlayWin.show();
      overlayWin.focus();
    } else {
      createOverlayWindow();
    }
  });

  app.whenReady().then(() => {
    logger.info('App', `Ninja AI starting (dataDir=${storagePaths.dataDir})`);
    storeManager = new LocalStoreManager(storagePaths.storeFile, logger);
    storeManager.subscribe((next: PersistedStore) => broadcast('store:changed', next));

    // Restrict unsolicited permissions (geolocation, camera, web media, notifications, etc.)
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });

    // Harden web contents against unauthorized window opens, navigation, and webview attachment
    app.on('web-contents-created', (_event, contents) => {
      contents.setWindowOpenHandler(({ url }) => {
        try {
          const parsed = new URL(url);
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            void shell.openExternal(url);
          }
        } catch {
          // ignore malformed URLs
        }
        return { action: 'deny' };
      });
      contents.on('will-navigate', (event, navigationUrl) => {
        if (DEV_SERVER_URL && navigationUrl.startsWith(DEV_SERVER_URL)) {
          return;
        }
        const appHtmlUrl = 'file://' + path.join(__dirname, '..', 'renderer', 'index.html').replace(/\\/g, '/');
        if (navigationUrl === appHtmlUrl || navigationUrl.startsWith(appHtmlUrl + '?')) {
          return;
        }
        event.preventDefault();
        try {
          const parsed = new URL(navigationUrl);
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            void shell.openExternal(navigationUrl);
          }
        } catch {
          // ignore malformed URLs
        }
      });
      contents.on('will-attach-webview', (event) => {
        event.preventDefault();
      });
    });

    registerIpcHandlers();
    wireSidecarEvents();
    setupTray();
    createOverlayWindow();
    registerGlobalShortcuts();
  });

  app.on('before-quit', () => {
    isAppQuitting = true;
  });

  app.on('will-quit', () => {
    logger.info('App', 'Ninja AI shutting down');
    globalShortcut.unregisterAll();
    if (tray && !tray.isDestroyed()) {
      tray.destroy();
      tray = null;
    }
    if (hiddenOwnerWin && !hiddenOwnerWin.isDestroyed()) {
      hiddenOwnerWin.destroy();
      hiddenOwnerWin = null;
    }
    sidecar.shutdown();
    for (const ctrl of activeStreams.values()) {
      ctrl.abort();
    }
    activeStreams.clear();
  });

  app.on('window-all-closed', () => {
    // Keep application running as background daemon in system tray.
    // Hotkeys, whisper STT audio capture, and auto-answer remain fully active.
    // Intentionally do not call app.quit() so Ninja AI stays resident in system tray.
  });
}
