import { ChildProcessWithoutNullStreams, execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { formatSidecarCommand, parseSidecarLine } from '../shared/sttProtocol';
import type {
  SidecarCommand,
  SidecarEvent,
  StoragePathsInfo,
  SttEnvironmentStatus,
  SttSettings,
} from '../shared/types';
import type { DiagnosticLogger } from './logger';

export function formatSidecarExitError(code: number | null): string | null {
  if (code === null || code === 0) return null;
  if (code === 3221225477 || code === 3221226356) {
    return `Local Whisper crashed (exit ${code}). Update Microsoft VC++ 2015-2022 Redistributable (x64 >= 14.40) for offline Whisper, or set a Groq API key in Dashboard -> Ollama & models.`;
  }
  return `Audio sidecar exited unexpectedly (code ${code}). Check Dashboard -> Audio & Whisper.`;
}

export class SttSidecarManager {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuffer = '';
  private listeners = new Set<(event: SidecarEvent) => void>();
  private running = false;
  private storagePaths: StoragePathsInfo;
  private logger?: DiagnosticLogger;

  constructor(storagePaths: StoragePathsInfo, logger?: DiagnosticLogger) {
    this.storagePaths = storagePaths;
    this.logger = logger;
  }

  resolveScriptPath(): string {
    const candidates = [
      path.resolve(__dirname, '..', '..', 'python', 'stt_sidecar.py'),
      path.join(app.getAppPath(), 'python', 'stt_sidecar.py'),
      path.join(process.cwd(), 'python', 'stt_sidecar.py'),
      path.join(process.resourcesPath ?? '', 'python', 'stt_sidecar.py'),
    ];
    for (const candidate of candidates) {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return candidates[0];
  }

  resolveRequirementsPath(): string {
    return path.join(path.dirname(this.resolveScriptPath()), 'requirements.txt');
  }

  resolvePythonExecutable(configured: string): string {
    const trimmed = configured.trim();
    if (trimmed && trimmed !== 'python' && fs.existsSync(trimmed)) {
      return trimmed;
    }
    if (fs.existsSync(this.storagePaths.venvPythonPath)) {
      return this.storagePaths.venvPythonPath;
    }
    if (process.platform === 'win32' && fs.existsSync('D:\\python.exe')) {
      return 'D:\\python.exe';
    }
    return trimmed || 'python';
  }

  private sidecarEnv(): NodeJS.ProcessEnv {
    const pipCache = path.join(this.storagePaths.dataDir, 'pip-cache');
    const tmpDir = path.join(this.storagePaths.dataDir, 'tmp');
    fs.mkdirSync(pipCache, { recursive: true });
    fs.mkdirSync(tmpDir, { recursive: true });
    return {
      ...process.env,
      HF_HOME: this.storagePaths.whisperCacheDir,
      HUGGINGFACE_HUB_CACHE: this.storagePaths.whisperCacheDir,
      NINJA_WHISPER_CACHE: this.storagePaths.whisperCacheDir,
      PIP_CACHE_DIR: pipCache,
      TEMP: tmpDir,
      TMP: tmpDir,
    };
  }

  onEvent(listener: (event: SidecarEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: SidecarEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  async checkEnvironment(pythonPath: string): Promise<SttEnvironmentStatus> {
    const exe = this.resolvePythonExecutable(pythonPath);
    const script = this.resolveScriptPath();
    return new Promise((resolve) => {
      execFile(exe, [script, '--check'], { timeout: 15000, env: this.sidecarEnv() }, (err, stdout, stderr) => {
        if (err) {
          const message = (stderr || err.message || 'Python check failed').trim();
          this.logger?.warn('SttSidecar', `Environment check failed: ${message}`);
          resolve({
            pythonExecutable: exe,
            pythonVersion: null,
            fasterWhisperAvailable: false,
            audioBackend: 'none',
            devices: [],
            whisperCacheDir: this.storagePaths.whisperCacheDir,
            error: message,
          });
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim()) as SttEnvironmentStatus;
          resolve(parsed);
        } catch (parseErr) {
          this.logger?.error('SttSidecar', `Malformed --check JSON: ${String(parseErr)}`);
          resolve({
            pythonExecutable: exe,
            pythonVersion: null,
            fasterWhisperAvailable: false,
            audioBackend: 'none',
            devices: [],
            whisperCacheDir: this.storagePaths.whisperCacheDir,
            error: `Unexpected diagnostic output: ${stdout.slice(0, 200)}`,
          });
        }
      });
    });
  }

  async installDependencies(pythonPath: string): Promise<{ ok: boolean; output: string }> {
    const exe = this.resolvePythonExecutable(pythonPath);
    const reqPath = this.resolveRequirementsPath();
    this.logger?.info('SttSidecar', `Installing Python STT dependencies via ${exe}`);
    return new Promise((resolve) => {
      execFile(
        exe,
        ['-m', 'pip', 'install', '-r', reqPath],
        { timeout: 300000, maxBuffer: 4 * 1024 * 1024, env: this.sidecarEnv() },
        (err, stdout, stderr) => {
          const output = [stdout, stderr].filter(Boolean).join('\n').trim();
          if (err) {
            this.logger?.error('SttSidecar', `pip install failed: ${output || err.message}`);
            resolve({ ok: false, output: output || err.message });
          } else {
            this.logger?.info('SttSidecar', 'pip install completed cleanly');
            resolve({ ok: true, output: output || 'Installed Python audio & faster-whisper dependencies.' });
          }
        },
      );
    });
  }

  private ensureProcess(pythonPath: string): void {
    if (this.proc && !this.proc.killed) return;
    const exe = this.resolvePythonExecutable(pythonPath);
    const script = this.resolveScriptPath();
    this.stdoutBuffer = '';

    this.logger?.info('SttSidecar', `Spawning sidecar: ${exe} ${script}`);
    const child = spawn(exe, ['-u', script], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: this.sidecarEnv(),
    });

    child.stdout.on('data', (chunk: Buffer) => {
      this.stdoutBuffer += chunk.toString('utf-8');
      let nl = this.stdoutBuffer.indexOf('\n');
      while (nl !== -1) {
        const line = this.stdoutBuffer.slice(0, nl);
        this.stdoutBuffer = this.stdoutBuffer.slice(nl + 1);
        const evt = parseSidecarLine(line);
        if (evt) {
          if (evt.type === 'status') {
            this.running =
              evt.state === 'listening' || evt.state === 'loading' || evt.state === 'testing';
          }
          if (evt.type === 'error') {
            this.logger?.error('SttSidecar', evt.message);
          }
          this.emit(evt);
        } else if (line.trim().length > 0) {
          this.logger?.warn('SttSidecar', `Non-protocol stdout line: ${line.slice(0, 200)}`);
        }
        nl = this.stdoutBuffer.indexOf('\n');
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf-8').trim();
      if (msg) {
        this.logger?.warn('SttSidecarStderr', msg.slice(0, 500));
      }
    });

    child.on('exit', (code) => {
      this.proc = null;
      this.running = false;
      this.logger?.info('SttSidecar', `Exited with code ${String(code)}`);
      const exitError = formatSidecarExitError(code);
      if (exitError) {
        this.emit({ type: 'error', message: exitError });
      }
      this.emit({ type: 'status', state: 'stopped', detail: code ? `Exited (${code})` : undefined });
    });

    child.on('error', (err) => {
      this.proc = null;
      this.running = false;
      this.logger?.error('SttSidecar', `Spawn error: ${err.message}`);
      this.emit({ type: 'error', message: `Failed to start Python sidecar: ${err.message}` });
      this.emit({ type: 'status', state: 'stopped' });
    });

    this.proc = child;
  }

  sendCommand(command: SidecarCommand): void {
    if (!this.proc || this.proc.killed) return;
    this.proc.stdin.write(formatSidecarCommand(command));
  }

  start(settings: SttSettings, cloud?: { cloudApiKey?: string; cloudBaseUrl?: string }): void {
    this.ensureProcess(settings.pythonPath);
    this.sendCommand({
      type: 'start',
      model: settings.whisperModel,
      language: settings.language,
      captureMic: settings.captureMic,
      captureSystem: settings.captureSystem,
      micDeviceId: settings.micDeviceId,
      systemDeviceId: settings.systemDeviceId,
      vadThreshold: settings.vadThreshold,
      cacheDir: this.storagePaths.whisperCacheDir,
      cloudApiKey: cloud?.cloudApiKey,
      cloudBaseUrl: cloud?.cloudBaseUrl,
    });
  }

  startAudioTest(settings: SttSettings): void {
    this.ensureProcess(settings.pythonPath);
    this.sendCommand({
      type: 'test_audio',
      captureMic: settings.captureMic,
      captureSystem: settings.captureSystem,
      micDeviceId: settings.micDeviceId,
      systemDeviceId: settings.systemDeviceId,
      vadThreshold: settings.vadThreshold,
    });
  }

  stop(): void {
    if (!this.proc) return;
    this.sendCommand({ type: 'stop' });
    this.running = false;
  }

  updateChannels(captureMic: boolean, captureSystem: boolean): void {
    if (!this.proc) return;
    this.sendCommand({ type: 'update_channels', captureMic, captureSystem });
  }

  isRunning(): boolean {
    return this.running;
  }

  shutdown(): void {
    if (!this.proc) return;
    try {
      this.sendCommand({ type: 'shutdown' });
    } catch (err) {
      this.logger?.warn('SttSidecar', `Shutdown signal error: ${String(err)}`);
    }
    const target = this.proc;
    this.proc = null;
    this.running = false;
    setTimeout(() => {
      if (!target.killed) {
        target.kill();
      }
    }, 800);
  }
}
