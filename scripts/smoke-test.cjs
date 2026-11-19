const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

const mockStore = {
  version: 2,
  settings: {
    ollama: {
      mode: 'local',
      localBaseUrl: 'http://127.0.0.1:11434',
      cloudBaseUrl: 'https://api.groq.com/openai/v1',
      cloudApiKey: '',
      chatModel: 'llama-3.3-70b-versatile',
      visionModel: 'llama-3.2-11b-vision-preview',
      temperature: 0.3,
      systemPrompt: 'Be concise.',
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
      contentProtection: false,
      hideDashboardFromScreenCapture: false,
      hideFromTaskbar: true,
      alwaysOnTop: true,
      mousePassthrough: false,
    },
    shortcuts: {
      answer: 'CommandOrControl+Enter',
      screenshot: 'CommandOrControl+Shift+S',
      toggleAudio: 'CommandOrControl+Shift+A',
      toggleSystemAudio: 'CommandOrControl+Shift+M',
      toggleChatMode: 'CommandOrControl+Shift+C',
      toggleOverlay: 'CommandOrControl+\\',
      minimizeOverlay: 'CommandOrControl+H',
      toggleDashboard: 'CommandOrControl+Shift+D',
      prevAnswer: 'CommandOrControl+Left',
      nextAnswer: 'CommandOrControl+Right',
      focusInput: 'CommandOrControl+Shift+I',
    },
  },
  documents: [],
  sessions: [
    {
      id: 'sess_1',
      title: 'Smoke Test Session',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      transcripts: [],
      turns: [],
    },
  ],
  activeSessionId: 'sess_1',
};

ipcMain.handle('store:get', () => mockStore);
ipcMain.handle('system:get-storage-paths', () => ({
  dataDir: 'D:\\Ninja AI\\data',
  storeFile: 'D:\\Ninja AI\\data\\ninja-ai-store.json',
  logsDir: 'D:\\Ninja AI\\data\\logs',
  whisperCacheDir: 'D:\\Ninja AI\\data\\whisper-cache',
  ollamaModelsDir: 'D:\\Ninja AI\\data\\ollama-models',
  venvPythonPath: 'D:\\Ninja AI\\data\\venv\\Scripts\\python.exe',
}));
ipcMain.handle('screen:get-snip-background', () => null);

app.on('window-all-closed', (e) => {
  e.preventDefault();
});

app.whenReady().then(async () => {
  const routes = ['overlay', 'dashboard', 'snip'];
  let passCount = 0;

  for (const route of routes) {
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: path.join(__dirname, '..', 'dist', 'preload', 'index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    let hasError = false;
    win.webContents.on('console-message', (_e, level, msg, line, src) => {
      if (level >= 3) {
        console.error(`[CONSOLE ERROR in ${route}]`, msg, src, line);
        hasError = true;
      }
    });

    await win.loadFile(path.join(__dirname, '..', 'dist', 'renderer', 'index.html'), {
      query: { window: route },
    });

    await new Promise((r) => setTimeout(r, 600));

    const html = await win.webContents.executeJavaScript('document.getElementById("root")?.innerHTML || ""');
    if (!html || html.length < 50 || hasError) {
      console.error(`FAILED mounting route: ${route} (HTML length: ${html?.length})`);
      process.exit(1);
    }

    console.log(`PASS: Route [${route}] mounted successfully (DOM length: ${html.length} chars).`);
    passCount++;
    win.destroy();
  }

  console.log(`ALL ${passCount} ROUTES VERIFIED CLEANLY WITH FULL SANDBOXING.`);
  app.quit();
});
