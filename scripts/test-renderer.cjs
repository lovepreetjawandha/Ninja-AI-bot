const { app, BrowserWindow } = require('electron');
const path = require('path');

app.whenReady().then(() => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'dist', 'preload', 'index.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.webContents.on('console-message', (_e, level, msg, line, src) => {
    console.log('[RENDERER CONSOLE]', level, msg, src, line);
  });

  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.log('[FAIL LOAD]', code, desc, url);
  });

  win.webContents.on('did-finish-load', () => {
    console.log('[FINISH LOAD]');
    setTimeout(async () => {
      try {
        const html = await win.webContents.executeJavaScript('document.getElementById("root")?.innerHTML || ""');
        console.log('Root HTML length:', html.length);
        console.log('Root HTML preview:', html.slice(0, 200));
      } catch (err) {
        console.error('JS eval error:', err);
      }
      app.quit();
    }, 1500);
  });

  win.loadFile(path.join(__dirname, '..', 'dist', 'renderer', 'index.html'), { query: { window: 'overlay' } });
});
