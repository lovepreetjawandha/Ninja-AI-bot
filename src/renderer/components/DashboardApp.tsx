import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  HardDrive,
  History,
  Keyboard,
  Loader2,
  LogOut,
  Mic,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { formatAcceleratorForDisplay, SHORTCUT_LABELS } from '../../shared/shortcuts';
import type {
  ContextDocKind,
  ContextDocument,
  OllamaMode,
  OllamaModelInfo,
  QATurn,
  ShortcutAction,
  StoragePathsInfo,
  SttEnvironmentStatus,
} from '../../shared/types';
import { getActiveSession, useAppStore } from '../store/useAppStore';
import { MarkdownView } from './MarkdownView';

type TabKey = 'models' | 'context' | 'audio' | 'sessions' | 'shortcuts';

const WHISPER_MODELS = ['tiny.en', 'base.en', 'small.en', 'distil-small.en', 'base', 'small', 'medium'];
const RESPONSE_LANGUAGES = ['English', 'Auto', 'Hindi', 'Punjabi', 'Spanish', 'Chinese', 'French', 'German'];

function keyEventToAccelerator(e: KeyboardEvent): string | null {
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push('CommandOrControl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (mods.length === 0) return null;

  const ignore = new Set(['Control', 'Shift', 'Alt', 'Meta']);
  if (ignore.has(e.key)) return null;

  let key = e.key;
  if (key === ' ') key = 'Space';
  else if (key === 'ArrowUp') key = 'Up';
  else if (key === 'ArrowDown') key = 'Down';
  else if (key === 'ArrowLeft') key = 'Left';
  else if (key === 'ArrowRight') key = 'Right';
  else if (key.length === 1) key = key.toUpperCase();

  return [...mods, key].join('+');
}

export const DashboardApp: React.FC = () => {
  const {
    store,
    sttState,
    sttError,
    audioLevel,
    hydrate,
    setStore,
    setSttStatus,
    setSttError,
    setAudioLevel,
  } = useAppStore();

  const [tab, setTab] = useState<TabKey>('models');
  const [models, setModels] = useState<OllamaModelInfo[]>([]);
  const [connStatus, setConnStatus] = useState<{ ok?: boolean; text: string } | null>(null);
  const [testingConn, setTestingConn] = useState(false);
  const [showKey, setShowKey] = useState(false);

  // Context docs filter + editor + drag state
  const [docFilter, setDocFilter] = useState<'all' | ContextDocKind>('all');
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [editingDoc, setEditingDoc] = useState<{
    id?: string;
    title: string;
    kind: ContextDocKind;
    content: string;
    enabled: boolean;
  } | null>(null);

  // STT environment diagnostics
  const [sttEnv, setSttEnv] = useState<SttEnvironmentStatus | null>(null);
  const [checkingEnv, setCheckingEnv] = useState(false);
  const [installingDeps, setInstallingDeps] = useState(false);
  const [installLog, setInstallLog] = useState<string | null>(null);

  // Session insights generation
  const [generatingReport, setGeneratingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  // Shortcut rebinding & D: drive paths
  const [recordingShortcut, setRecordingShortcut] = useState<ShortcutAction | null>(null);
  const [shortcutFeedback, setShortcutFeedback] = useState<string | null>(null);
  const [storagePaths, setStoragePaths] = useState<StoragePathsInfo | null>(null);
  const [diagExportedPath, setDiagExportedPath] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
    void window.ninjaApi.system.getStoragePaths().then(setStoragePaths);
    const unsubs = [
      window.ninjaApi.store.onChanged((next) => setStore(next)),
      window.ninjaApi.stt.onStatus(({ state, detail }) => setSttStatus(state, detail)),
      window.ninjaApi.stt.onLevel((lvl) => setAudioLevel(lvl)),
      window.ninjaApi.stt.onError((msg) => setSttError(msg)),
    ];
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [hydrate, setAudioLevel, setStore, setSttError, setSttStatus]);

  useEffect(() => {
    if (tab === 'audio' && !sttEnv) {
      void runEnvCheck();
    }
  }, [tab, sttEnv]);

  useEffect(() => {
    if (!recordingShortcut) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingShortcut(null);
        return;
      }
      const accel = keyEventToAccelerator(e);
      if (!accel) return;
      void window.ninjaApi.store.updateShortcut(recordingShortcut, accel).then((res) => {
        if (!res.ok && res.error) {
          setShortcutFeedback(res.error);
        } else {
          setShortcutFeedback(null);
        }
        setRecordingShortcut(null);
      });
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingShortcut]);

  const runEnvCheck = async () => {
    setCheckingEnv(true);
    try {
      const res = await window.ninjaApi.stt.checkEnvironment();
      setSttEnv(res);
    } finally {
      setCheckingEnv(false);
    }
  };

  const handleInstallPythonDeps = async () => {
    setInstallingDeps(true);
    setInstallLog('Installing faster-whisper and PyAudioWPatch onto D: drive...');
    try {
      const res = await window.ninjaApi.stt.installDependencies();
      setInstallLog(res.output);
      await runEnvCheck();
    } finally {
      setInstallingDeps(false);
    }
  };

  const handleTestAndLoadModels = async () => {
    setTestingConn(true);
    setConnStatus(null);
    try {
      const res = await window.ninjaApi.ollama.testConnection();
      if (res.ok) {
        const fetched = await window.ninjaApi.ollama.listModels();
        setModels(fetched);
        setConnStatus({
          ok: true,
          text: `Connected (${fetched.length} ${fetched.length === 1 ? 'model' : 'models'} available)`,
        });
      } else {
        setConnStatus({ ok: false, text: res.error || 'Connection failed' });
      }
    } catch (err) {
      setConnStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setTestingConn(false);
    }
  };

  const processContextFiles = async (files: File[]) => {
    if (!files || files.length === 0) return;
    setUploadingDoc(true);
    setUploadError(null);

    for (const file of files) {
      let kind: ContextDocKind = docFilter === 'all' ? 'resume' : docFilter;
      const lower = file.name.toLowerCase();
      if (
        lower.includes('resume') ||
        lower.includes('cv') ||
        lower.includes('profile') ||
        lower.includes('bio') ||
        lower.includes('experience')
      ) {
        kind = 'resume';
      } else if (
        lower.includes('job') ||
        lower.includes('jd') ||
        lower.includes('spec') ||
        lower.includes('role') ||
        lower.includes('position') ||
        lower.includes('hiring') ||
        lower.includes('req')
      ) {
        kind = 'role';
      }

      const filePath =
        (typeof window.ninjaApi?.getPathForFile === 'function' ? window.ninjaApi.getPathForFile(file) : '') ||
        (file as any).path ||
        '';

      let success = false;
      let lastErrorMessage = '';

      // 1. First attempt: Direct filesystem path via Electron webUtils
      if (filePath) {
        try {
          await window.ninjaApi.store.importDocumentPath({ filePath, kind });
          success = true;
        } catch (pathErr) {
          lastErrorMessage = pathErr instanceof Error ? pathErr.message : String(pathErr);
          console.warn('Direct path import failed, trying buffer:', pathErr);
        }
      }

      // 2. Second attempt: ArrayBuffer / Uint8Array import
      if (!success) {
        try {
          const arrayBuf = await file.arrayBuffer();
          await window.ninjaApi.store.importDocumentBuffer({
            name: file.name,
            buffer: new Uint8Array(arrayBuf),
            filePath: filePath || undefined,
            kind,
          });
          success = true;
        } catch (bufErr) {
          lastErrorMessage = bufErr instanceof Error ? bufErr.message : String(bufErr);
          console.warn('Buffer import failed, trying plain text:', bufErr);
        }
      }

      // 3. Third attempt: Plain text extraction for text/markdown
      if (!success) {
        try {
          const content = await file.text();
          if (content && content.trim().length > 0 && !content.includes('\u0000')) {
            const title = file.name.replace(/\.[^.]+$/, '');
            await window.ninjaApi.store.upsertDocument({
              title,
              kind,
              content: content.trim(),
              enabled: true,
            });
            success = true;
          }
        } catch (textErr) {
          lastErrorMessage = textErr instanceof Error ? textErr.message : String(textErr);
          console.error('All import methods failed for', file.name, textErr);
        }
      }

      if (success) {
        setUploadError(null);
      } else {
        const cleanMsg = lastErrorMessage
          ? lastErrorMessage
              .replace(/^Error:\s*/i, '')
              .replace(/^Error invoking remote method '[^']+':\s*/i, '')
              .trim()
          : '';
        setUploadError(
          cleanMsg
            ? `Could not extract text from "${file.name}": ${cleanMsg}`
            : `Could not extract text from "${file.name}". Please ensure it is a valid PDF, Word document (.docx/.doc), RTF, or plain text file.`,
        );
      }
    }

    setUploadingDoc(false);
  };

  const handleDropContextFiles = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingFiles(false);
    const files = Array.from(e.dataTransfer.files);
    await processContextFiles(files);
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) {
      await processContextFiles(files);
      e.target.value = '';
    }
  };

  const handleGenerateReport = async (sessionId: string) => {
    setGeneratingReport(true);
    setReportError(null);
    try {
      await window.ninjaApi.ollama.generateSessionReport(sessionId);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : String(err));
    } finally {
      setGeneratingReport(false);
    }
  };

  if (!store) {
    return (
      <div className="flex h-screen w-screen items-center justify-center rounded-xl border border-white/12 bg-[#111214]/98 text-sm text-zinc-400">
        Loading workspace...
      </div>
    );
  }

  const { ollama, stt, session: sessionBehavior, window: winSettings, shortcuts } = store.settings;
  const activeSession = getActiveSession(store);
  const platform = window.ninjaApi.platform;

  const handleRetryTurn = async (turn: QATurn) => {
    if (!activeSession) return;
    try {
      await window.ninjaApi.ollama.ask({
        sessionId: activeSession.id,
        question: turn.question,
        screenshotDataUrl: turn.screenshotDataUrl,
        images: turn.images,
        useVisionModel: Boolean((turn.images && turn.images.length > 0) || turn.screenshotDataUrl),
      });
    } catch (err) {
      console.error('Retry failed:', err);
    }
  };

  const updateOllama = (patch: Partial<typeof ollama>) => {
    void window.ninjaApi.store.updateSettings({
      ollama: { ...ollama, ...patch },
    });
  };

  const updateStt = (patch: Partial<typeof stt>) => {
    void window.ninjaApi.store.updateSettings({
      stt: { ...stt, ...patch },
    });
  };

  const updateSessionBehavior = (patch: Partial<typeof sessionBehavior>) => {
    void window.ninjaApi.store.updateSettings({
      session: { ...sessionBehavior, ...patch },
    });
  };

  const updateWindow = (patch: Partial<typeof winSettings>) => {
    void window.ninjaApi.store.updateSettings({
      window: { ...winSettings, ...patch },
    });
  };

  const navItems: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
    { key: 'models', label: 'Ollama & models', icon: <Cpu className="h-4 w-4" strokeWidth={1.6} /> },
    { key: 'context', label: 'Context & docs', icon: <FileText className="h-4 w-4" strokeWidth={1.6} /> },
    { key: 'audio', label: 'Audio & Whisper', icon: <Mic className="h-4 w-4" strokeWidth={1.6} /> },
    { key: 'sessions', label: 'Sessions & insights', icon: <History className="h-4 w-4" strokeWidth={1.6} /> },
    { key: 'shortcuts', label: 'Shortcuts, HUD & D:', icon: <Keyboard className="h-4 w-4" strokeWidth={1.6} /> },
  ];

  const micDevices = sttEnv?.devices.filter((d) => d.kind === 'mic') ?? [];
  const systemDevices = sttEnv?.devices.filter((d) => d.kind === 'system') ?? [];
  const filteredDocs =
    docFilter === 'all' ? store.documents : store.documents.filter((d) => d.kind === docFilter);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden rounded-xl border border-white/12 bg-[#111214]/98 text-zinc-100 select-none">
      {/* Frameless Draggable Titlebar */}
      <header className="app-drag flex h-9 shrink-0 items-center justify-between border-b border-white/8 bg-[#131417]/98 px-3.5">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          <span className="text-xs font-medium tracking-tight text-zinc-200">Ninja AI — Workspace</span>
          <span className="font-mono text-[10px] text-zinc-500">D: local</span>
        </div>
        <div className="app-no-drag flex items-center gap-1">
          <button
            type="button"
            onClick={() => void window.ninjaApi.window.openDashboard()}
            title="Hide Dashboard (Ctrl+Shift+D)"
            className="flex h-6 w-6 items-center justify-center rounded text-zinc-400 hover:bg-white/8 hover:text-zinc-100 transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
      {/* Sidebar */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-white/8 bg-[#131417] p-4">
        <div className="mb-6 flex items-center justify-between px-2">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <span className="text-sm font-medium tracking-tight text-zinc-100">Ninja AI</span>
          </div>
          <span className="font-mono text-[11px] text-zinc-500">D: local</span>
        </div>

        <nav className="flex-1 space-y-1">
          {navItems.map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors ${
                  active
                    ? 'bg-white/[0.07] text-zinc-100 border border-white/10'
                    : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200 border border-transparent'
                }`}
              >
                <span className={active ? 'text-zinc-100' : 'text-zinc-500'}>{item.icon}</span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-4 space-y-2 border-t border-white/8 pt-4">
          <button
            type="button"
            onClick={() => void window.ninjaApi.window.toggleOverlay()}
            className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#18191d] text-xs font-medium text-zinc-200 hover:bg-[#202228] transition-colors"
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>Toggle overlay HUD</span>
          </button>
          <button
            type="button"
            onClick={() => void window.ninjaApi.app.quit()}
            className="flex h-8 w-full items-center justify-center gap-2 rounded-lg border border-red-500/20 bg-red-500/10 text-xs font-medium text-red-300 hover:bg-red-500/20 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Quit Ninja AI</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-4xl space-y-6">
          {/* MODELS TAB */}
          {tab === 'models' && (
            <>
              <div className="flex items-start justify-between">
                <div>
                  <h1 className="text-lg font-medium text-zinc-100">Ollama & models</h1>
                  <p className="mt-1 text-xs text-zinc-400">
                    Switch seamlessly between Local Ollama and Ollama Cloud API. Configure Auto-Answer, response language, and vision models.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={testingConn}
                  onClick={() => void handleTestAndLoadModels()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-100 px-3 text-xs font-medium text-zinc-950 hover:bg-white disabled:opacity-60 transition-colors"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingConn ? 'animate-spin' : ''}`} />
                  <span>Test & load models</span>
                </button>
              </div>

              {connStatus && (
                <div
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                    connStatus.ok
                      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
                      : 'border-red-500/25 bg-red-500/10 text-red-200'
                  }`}
                >
                  {connStatus.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
                  <span className="select-text">{connStatus.text}</span>
                </div>
              )}

              <section className="rounded-xl border border-white/8 bg-[#17181c] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-2">Provider mode</label>
                    <div className="inline-flex rounded-lg border border-white/10 bg-[#111214] p-1">
                      {(
                        [
                          { id: 'local', label: 'Local Ollama', icon: <Cpu className="h-3.5 w-3.5" /> },
                          { id: 'cloud', label: 'Ollama Cloud', icon: <Cloud className="h-3.5 w-3.5" /> },
                        ] as Array<{ id: OllamaMode; label: string; icon: React.ReactNode }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateOllama({ mode: opt.id })}
                          className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                            ollama.mode === opt.id
                              ? 'bg-white/10 text-zinc-100'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {opt.icon}
                          <span>{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-2">Response language</label>
                    <select
                      value={ollama.responseLanguage}
                      onChange={(e) => updateOllama({ responseLanguage: e.target.value })}
                      className="h-10 rounded-lg border border-white/10 bg-[#111214] px-3 text-xs text-zinc-100 outline-none"
                    >
                      {RESPONSE_LANGUAGES.map((lang) => (
                        <option key={lang} value={lang}>
                          {lang}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {ollama.mode === 'local' ? (
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">Local Ollama URL</label>
                    <input
                      type="text"
                      value={ollama.localBaseUrl}
                      onChange={(e) => updateOllama({ localBaseUrl: e.target.value })}
                      placeholder="http://127.0.0.1:11434"
                      className="h-9 w-full rounded-lg border border-white/10 bg-[#111214] px-3 font-mono text-xs text-zinc-100 outline-none focus:border-white/25"
                    />
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-medium text-zinc-400">Quick Cloud Presets:</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateOllama({
                            cloudBaseUrl: 'https://api.groq.com/openai/v1',
                            chatModel: 'qwen/qwen3.8-27b',
                            visionModel: 'openai/gpt-oss-20b',
                          })
                        }
                        className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20"
                      >
                        ⚡ Groq (Fastest 95ms · ~709 tok/s)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateOllama({
                            cloudBaseUrl: 'https://openrouter.ai/api/v1',
                            chatModel: 'meta-llama/llama-3.3-70b-instruct:free',
                            visionModel: 'google/gemini-2.0-flash-exp:free',
                          })
                        }
                        className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:bg-cyan-500/20"
                      >
                        🌐 OpenRouter (Free Tier)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateOllama({
                            cloudBaseUrl: 'https://api.cerebras.ai/v1',
                            chatModel: 'llama3.1-8b',
                            visionModel: 'llama3.1-8b',
                          })
                        }
                        className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                      >
                        🚀 Cerebras (Free · ~1,800 tok/s)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateOllama({
                            cloudBaseUrl: 'https://ollama.com',
                            chatModel: 'deepseek-v4.1-flash',
                            visionModel: 'gemma4:31b',
                          })
                        }
                        className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:bg-white/10"
                      >
                        🦙 Ollama Cloud
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div>
                        <label className="block text-xs text-zinc-400 mb-1.5">Cloud Base URL (Ollama or OpenAI-Compatible)</label>
                        <input
                          type="text"
                          value={ollama.cloudBaseUrl}
                          onChange={(e) => updateOllama({ cloudBaseUrl: e.target.value })}
                          placeholder="https://api.groq.com/openai/v1 or https://ollama.com"
                          className="h-9 w-full rounded-lg border border-white/10 bg-[#111214] px-3 font-mono text-xs text-zinc-100 outline-none focus:border-white/25"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-zinc-400 mb-1.5">Cloud API Key</label>
                        <div className="relative">
                          <input
                            type={showKey ? 'text' : 'password'}
                            value={ollama.cloudApiKey}
                            onChange={(e) => updateOllama({ cloudApiKey: e.target.value })}
                            placeholder="gsk_..., sk-or-..., or Ollama key"
                            className="h-9 w-full rounded-lg border border-white/10 bg-[#111214] pl-3 pr-9 font-mono text-xs text-zinc-100 outline-none focus:border-white/25"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey((v) => !v)}
                            className="absolute right-2.5 top-2 text-zinc-500 hover:text-zinc-200"
                          >
                            {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-zinc-300">Chat model</label>
                      <span className="text-[11px] text-emerald-400 font-mono">
                        Active: {ollama.chatModel}
                      </span>
                    </div>

                    <div>
                      <select
                        value={ollama.chatModel}
                        onChange={(e) => updateOllama({ chatModel: e.target.value })}
                        className="h-10 w-full rounded-lg border border-white/12 bg-[#17181c] px-3 font-mono text-xs text-zinc-100 outline-none hover:border-white/25 focus:border-emerald-500/50 cursor-default truncate"
                      >
                        <optgroup label="⚡ Groq Ultra-Fast (Live Meetings & Speed Tiers)">
                          <option value="qwen/qwen3.8-27b">
                            ⚡ qwen/qwen3.8-27b — 95ms TTFT · 212ms Total · 709 tok/s (Fastest)
                          </option>
                          <option value="openai/gpt-oss-20b">
                            🚀 openai/gpt-oss-20b — 651ms TTFT · 707ms Total · 1,339 tok/s (High Speed)
                          </option>
                          <option value="openai/gpt-oss-120b">
                            🧠 openai/gpt-oss-120b — 892ms TTFT · 1.02s Total (Deep Reasoning)
                          </option>
                        </optgroup>
                        <optgroup label="Popular Cloud & Local Models">
                          <option value="llama-3.3-70b-versatile">llama-3.3-70b-versatile (Groq Cloud)</option>
                          <option value="llama-3.1-8b-instant">llama-3.1-8b-instant (Groq Cloud Instant)</option>
                          <option value="qwen2.5:7b">qwen2.5:7b (Local Ollama 7B)</option>
                          <option value="llama3.2">llama3.2 (Local Ollama 3B)</option>
                        </optgroup>
                        {models.length > 0 && (
                          <optgroup label="Detected On Your Endpoint">
                            {models
                              .filter(
                                (m) =>
                                  ![
                                    'qwen/qwen3.8-27b',
                                    'openai/gpt-oss-20b',
                                    'openai/gpt-oss-120b',
                                    'llama-3.3-70b-versatile',
                                    'llama-3.1-8b-instant',
                                    'qwen2.5:7b',
                                    'llama3.2',
                                  ].includes(m.name),
                              )
                              .map((m) => (
                                <option key={m.name} value={m.name}>
                                  {m.name}
                                </option>
                              ))}
                          </optgroup>
                        )}
                        {!['qwen/qwen3.8-27b', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen2.5:7b', 'llama3.2', ...models.map((m) => m.name)].includes(ollama.chatModel) && (
                          <optgroup label="Custom Configured">
                            <option value={ollama.chatModel}>{ollama.chatModel}</option>
                          </optgroup>
                        )}
                      </select>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-zinc-500 shrink-0">Custom model:</span>
                      <input
                        list="ollama-models-datalist"
                        value={ollama.chatModel}
                        onChange={(e) => updateOllama({ chatModel: e.target.value })}
                        placeholder="e.g. qwen/qwen3.8-27b or custom model"
                        className="h-7 w-full rounded border border-white/10 bg-[#111214] px-2 font-mono text-[11px] text-zinc-300 outline-none focus:border-white/25"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-zinc-300">Vision model (for screenshots)</label>
                      <span className="text-[11px] text-cyan-400 font-mono">
                        Active: {ollama.visionModel}
                      </span>
                    </div>

                    <div>
                      <select
                        value={ollama.visionModel}
                        onChange={(e) => updateOllama({ visionModel: e.target.value })}
                        className="h-10 w-full rounded-lg border border-white/12 bg-[#17181c] px-3 font-mono text-xs text-zinc-100 outline-none hover:border-white/25 focus:border-cyan-500/50 cursor-default truncate"
                      >
                        <option value="openai/gpt-oss-20b">openai/gpt-oss-20b (Groq Multi-modal/Vision)</option>
                        <option value="qwen2.5vl">qwen2.5vl (Local Ollama Vision)</option>
                        <option value="llama-3.2-11b-vision-preview">llama-3.2-11b-vision-preview (Groq)</option>
                        <option value="gemma4:31b">gemma4:31b (Ollama Cloud)</option>
                        {!['openai/gpt-oss-20b', 'qwen2.5vl', 'llama-3.2-11b-vision-preview', 'gemma4:31b'].includes(ollama.visionModel) && (
                          <option value={ollama.visionModel}>{ollama.visionModel} (Custom)</option>
                        )}
                      </select>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-zinc-500 shrink-0">Custom vision:</span>
                      <input
                        list="ollama-models-datalist"
                        value={ollama.visionModel}
                        onChange={(e) => updateOllama({ visionModel: e.target.value })}
                        placeholder="e.g. qwen2.5vl, llama-3.2-11b-vision-preview"
                        className="h-7 w-full rounded border border-white/10 bg-[#111214] px-2 font-mono text-[11px] text-zinc-300 outline-none focus:border-white/25"
                      />
                    </div>
                  </div>
                </div>

                <datalist id="ollama-models-datalist">
                  {models.map((m) => (
                    <option key={m.name} value={m.name} />
                  ))}
                </datalist>

                <div className="grid grid-cols-1 gap-4 border-t border-white/8 pt-4 md:grid-cols-2">
                  <div className="flex items-center justify-between rounded-lg border border-white/8 bg-[#111214] px-3 py-2.5">
                    <div>
                      <div className="text-xs font-medium text-zinc-200">Auto-Answer mode</div>
                      <div className="text-[11px] text-zinc-500">
                        Automatically answer new System audio questions.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateSessionBehavior({ autoAnswer: !sessionBehavior.autoAnswer })}
                      className={`h-7 rounded-md px-2.5 text-xs ${
                        sessionBehavior.autoAnswer
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                          : 'bg-white/5 text-zinc-400 border border-white/10'
                      }`}
                    >
                      {sessionBehavior.autoAnswer ? 'On' : 'Off'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-white/8 bg-[#111214] px-3 py-2.5">
                    <div>
                      <div className="text-xs font-medium text-zinc-200">Overlay view mode</div>
                      <div className="text-[11px] text-zinc-500">
                        Paginated Q&A card or multi-turn chat thread.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateSessionBehavior({
                          chatMode: sessionBehavior.chatMode === 'copilot' ? 'chat' : 'copilot',
                        })
                      }
                      className="h-7 rounded-md border border-white/10 bg-white/5 px-2.5 text-xs text-zinc-200 hover:bg-white/10"
                    >
                      {sessionBehavior.chatMode === 'copilot' ? 'Copilot card' : 'Chat thread'}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs text-zinc-400">Temperature</label>
                    <span className="font-mono text-xs text-zinc-300 tabular-nums">
                      {ollama.temperature.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1.2}
                    step={0.05}
                    value={ollama.temperature}
                    onChange={(e) => updateOllama({ temperature: Number(e.target.value) })}
                    className="w-full accent-zinc-200"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">System prompt</label>
                  <textarea
                    rows={4}
                    value={ollama.systemPrompt}
                    onChange={(e) => updateOllama({ systemPrompt: e.target.value })}
                    className="w-full rounded-lg border border-white/10 bg-[#111214] p-3 text-xs leading-relaxed text-zinc-100 outline-none focus:border-white/25 select-text"
                  />
                </div>
              </section>
            </>
          )}

          {/* CONTEXT & DOCS TAB */}
          {tab === 'context' && (
            <>
              <div className="flex items-start justify-between">
                <div>
                  <h1 className="text-lg font-medium text-zinc-100">Resumes, positions & docs</h1>
                  <p className="mt-1 text-xs text-zinc-400">
                    Drop .md or .txt files below or create entries. Active items inject directly into your Ollama context.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void window.ninjaApi.store.importDocumentFile(
                        docFilter === 'all' ? 'notes' : docFilter,
                      )
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#17181c] px-3 text-xs text-zinc-200 hover:bg-[#202228] transition-colors"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Import file</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingDoc({
                        title: '',
                        kind: docFilter === 'all' ? 'resume' : docFilter,
                        content: '',
                        enabled: true,
                      })
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-100 px-3 text-xs font-medium text-zinc-950 hover:bg-white transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New entry</span>
                  </button>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="inline-flex rounded-lg border border-white/10 bg-[#17181c] p-1">
                {(
                  [
                    { id: 'all', label: `All (${store.documents.length})` },
                    { id: 'resume', label: 'Resumes' },
                    { id: 'role', label: 'Positions' },
                    { id: 'notes', label: 'Documents' },
                  ] as Array<{ id: 'all' | ContextDocKind; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDocFilter(item.id)}
                    className={`h-7 rounded-md px-3 text-xs transition-colors ${
                      docFilter === item.id
                        ? 'bg-white/10 text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Drag and Drop Zone */}
              <div
                onDragEnter={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDraggingFiles(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDraggingFiles(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                  setDraggingFiles(false);
                }}
                onDrop={(e) => void handleDropContextFiles(e)}
                onClick={() => {
                  if (fileInputRef.current) {
                    fileInputRef.current.click();
                  } else {
                    void window.ninjaApi.store.importDocumentFile(
                      docFilter === 'all' ? 'resume' : docFilter,
                    );
                  }
                }}
                className={`relative rounded-xl border border-dashed px-4 py-6 text-center transition-all cursor-default select-none ${
                  draggingFiles
                    ? 'border-emerald-400 bg-emerald-500/[0.12] text-emerald-200 ring-2 ring-emerald-500/30'
                    : 'border-white/12 bg-[#141518] text-zinc-400 hover:border-white/25 hover:bg-[#18191d]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.doc,.rtf,.txt,.md,.markdown,.json"
                  className="hidden"
                  onChange={(e) => void handleFileInputChange(e)}
                />
                <div className="flex flex-col items-center justify-center gap-1.5 pointer-events-none">
                  {uploadingDoc ? (
                    <div className="flex items-center gap-2 text-emerald-400">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span className="text-xs font-medium">Extracting text & adding to context...</span>
                    </div>
                  ) : (
                    <>
                      <Upload className="h-4 w-4 text-zinc-400" />
                      <div className="text-xs font-medium text-zinc-200">
                        Drop your resume, position/job description, or reference docs here, or click to browse
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        Supports <span className="text-zinc-300 font-mono">.pdf</span>,{' '}
                        <span className="text-zinc-300 font-mono">.docx</span>,{' '}
                        <span className="text-zinc-300 font-mono">.doc</span>,{' '}
                        <span className="text-zinc-300 font-mono">.rtf</span>,{' '}
                        <span className="text-zinc-300 font-mono">.txt</span>, and{' '}
                        <span className="text-zinc-300 font-mono">.md</span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {uploadError && (
                <div className="flex items-center justify-between rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  <span>{uploadError}</span>
                  <button
                    type="button"
                    onClick={() => setUploadError(null)}
                    className="ml-2 font-medium text-red-400 hover:text-white"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {editingDoc && (
                <section className="rounded-xl border border-white/12 bg-[#17181c] p-5 space-y-3">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <input
                      type="text"
                      value={editingDoc.title}
                      onChange={(e) => setEditingDoc({ ...editingDoc, title: e.target.value })}
                      placeholder="Title (e.g. Staff Engineer Resume)"
                      className="h-9 md:col-span-2 rounded-lg border border-white/10 bg-[#111214] px-3 text-xs text-zinc-100 outline-none focus:border-white/25"
                    />
                    <select
                      value={editingDoc.kind}
                      onChange={(e) =>
                        setEditingDoc({ ...editingDoc, kind: e.target.value as ContextDocKind })
                      }
                      className="h-9 rounded-lg border border-white/10 bg-[#111214] px-3 text-xs text-zinc-100 outline-none"
                    >
                      <option value="resume">Resume / Profile</option>
                      <option value="role">Target Position / Job Spec</option>
                      <option value="notes">Reference Document</option>
                    </select>
                  </div>

                  <textarea
                    rows={8}
                    value={editingDoc.content}
                    onChange={(e) => setEditingDoc({ ...editingDoc, content: e.target.value })}
                    placeholder="Paste plain text or Markdown context..."
                    className="w-full rounded-lg border border-white/10 bg-[#111214] p-3 font-mono text-xs leading-relaxed text-zinc-100 outline-none focus:border-white/25 select-text"
                  />

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingDoc(null)}
                      className="h-8 rounded-lg border border-white/10 px-3 text-xs text-zinc-300 hover:bg-white/5"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await window.ninjaApi.store.upsertDocument(editingDoc);
                        setEditingDoc(null);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-100 px-3 text-xs font-medium text-zinc-950 hover:bg-white"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>Save document</span>
                    </button>
                  </div>
                </section>
              )}

              <div className="space-y-2.5">
                {filteredDocs.length === 0 ? (
                  <div className="rounded-xl border border-white/8 bg-[#17181c] p-8 text-center text-xs text-zinc-500">
                    No entries in this category yet.
                  </div>
                ) : (
                  filteredDocs.map((doc: ContextDocument) => (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between rounded-xl border border-white/8 bg-[#17181c] px-4 py-3"
                    >
                      <div className="min-w-0 pr-4">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-zinc-100">{doc.title}</span>
                          <span className="rounded border border-white/8 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                            {doc.kind}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs text-zinc-500">{doc.content.slice(0, 140)}</p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void window.ninjaApi.store.upsertDocument({
                              id: doc.id,
                              title: doc.title,
                              kind: doc.kind,
                              content: doc.content,
                              enabled: !doc.enabled,
                            })
                          }
                          className={`h-7 rounded-md px-2.5 text-xs transition-colors ${
                            doc.enabled
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                              : 'bg-white/5 text-zinc-400 border border-white/10'
                          }`}
                        >
                          {doc.enabled ? 'Active' : 'Off'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDoc(doc)}
                          className="h-7 rounded-md border border-white/10 px-2.5 text-xs text-zinc-300 hover:bg-white/5"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.ninjaApi.store.deleteDocument(doc.id)}
                          className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 hover:bg-red-500/10 hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {/* AUDIO & WHISPER TAB */}
          {tab === 'audio' && (
            <>
              <div className="flex items-start justify-between">
                <div>
                  <h1 className="text-lg font-medium text-zinc-100">Local audio & Whisper STT</h1>
                  <p className="mt-1 text-xs text-zinc-400">
                    Offline dual-channel transcription via D: drive Python faster-whisper + Windows WASAPI loopback.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={checkingEnv}
                    onClick={() => void runEnvCheck()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#17181c] px-3 text-xs text-zinc-200 hover:bg-[#202228]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${checkingEnv ? 'animate-spin' : ''}`} />
                    <span>Recheck</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (sttState === 'testing') {
                        void window.ninjaApi.stt.stop();
                      } else {
                        setSttError(null);
                        void window.ninjaApi.stt.startTest();
                      }
                    }}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs transition-colors ${
                      sttState === 'testing'
                        ? 'border-amber-500/30 bg-amber-500/15 text-amber-200'
                        : 'border-white/10 bg-[#17181c] text-zinc-200 hover:bg-[#202228]'
                    }`}
                  >
                    <Activity className="h-3.5 w-3.5" />
                    <span>{sttState === 'testing' ? 'Stop test' : 'Test audio'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (sttState === 'listening' || sttState === 'loading') {
                        void window.ninjaApi.stt.stop();
                      } else {
                        setSttError(null);
                        void window.ninjaApi.stt.start();
                      }
                    }}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors ${
                      sttState === 'listening' || sttState === 'loading'
                        ? 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-200'
                        : 'bg-zinc-100 text-zinc-950 hover:bg-white'
                    }`}
                  >
                    <Mic className="h-3.5 w-3.5" />
                    <span>
                      {sttState === 'listening'
                        ? 'Stop listening'
                        : sttState === 'loading'
                          ? 'Loading model...'
                          : 'Start live capture'}
                    </span>
                  </button>
                </div>
              </div>

              <section className="rounded-xl border border-white/8 bg-[#17181c] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-medium text-zinc-100">Python sidecar readiness (D: drive)</h2>
                  {sttEnv && (!sttEnv.fasterWhisperAvailable || sttEnv.audioBackend === 'none') && (
                    <button
                      type="button"
                      disabled={installingDeps}
                      onClick={() => void handleInstallPythonDeps()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-100 px-3 text-xs font-medium text-zinc-950 hover:bg-white disabled:opacity-60"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{installingDeps ? 'Installing...' : 'Install STT packages'}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
                  <div className="rounded-lg border border-white/8 bg-[#111214] p-3">
                    <div className="text-zinc-500">Python runtime</div>
                    <div className="mt-1 font-mono text-zinc-200">
                      {sttEnv?.pythonVersion ? `Python ${sttEnv.pythonVersion}` : 'Checking...'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/8 bg-[#111214] p-3">
                    <div className="text-zinc-500">faster-whisper</div>
                    <div
                      className={`mt-1 font-mono ${
                        sttEnv?.fasterWhisperAvailable ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {sttEnv?.fasterWhisperAvailable ? 'Installed' : 'Not installed'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/8 bg-[#111214] p-3">
                    <div className="text-zinc-500">Loopback audio backend</div>
                    <div
                      className={`mt-1 font-mono ${
                        sttEnv && sttEnv.audioBackend !== 'none' ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {sttEnv?.audioBackend ?? 'Checking...'}
                    </div>
                  </div>
                </div>

                {sttEnv?.whisperCacheDir && (
                  <div className="font-mono text-[11px] text-zinc-500">
                    Whisper cache: {sttEnv.whisperCacheDir}
                  </div>
                )}

                {(sttError || sttEnv?.error) && (
                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200 select-text">
                    {sttError || sttEnv?.error}
                  </div>
                )}

                {installLog && (
                  <pre className="max-h-36 overflow-y-auto rounded-lg border border-white/8 bg-[#0d0e11] p-3 font-mono text-[11px] text-zinc-400 select-text">
                    {installLog}
                  </pre>
                )}

                {/* Live level meters */}
                <div className="grid grid-cols-2 gap-4 pt-1">
                  <div>
                    <div className="flex justify-between text-xs text-zinc-400 mb-1">
                      <span>System loopback level</span>
                      <span className="font-mono tabular-nums">{Math.round(audioLevel.system * 100)}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-white/8">
                      <div
                        className="h-full bg-emerald-400 transition-[width] duration-75"
                        style={{ width: `${Math.round(audioLevel.system * 100)}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-xs text-zinc-400 mb-1">
                      <span>Microphone level</span>
                      <span className="font-mono tabular-nums">{Math.round(audioLevel.mic * 100)}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-white/8">
                      <div
                        className="h-full bg-zinc-200 transition-[width] duration-75"
                        style={{ width: `${Math.round(audioLevel.mic * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </section>

              <section className="rounded-xl border border-white/8 bg-[#17181c] p-5 space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">Whisper model</label>
                    <select
                      value={stt.whisperModel}
                      onChange={(e) => updateStt({ whisperModel: e.target.value })}
                      className="h-9 w-full rounded-lg border border-white/10 bg-[#111214] px-3 font-mono text-xs text-zinc-100 outline-none"
                    >
                      {WHISPER_MODELS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">Whisper transcription language</label>
                    <input
                      type="text"
                      value={stt.language}
                      onChange={(e) => updateStt({ language: e.target.value })}
                      placeholder="en or auto"
                      className="h-9 w-full rounded-lg border border-white/10 bg-[#111214] px-3 font-mono text-xs text-zinc-100 outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">Microphone input</label>
                    <select
                      value={stt.micDeviceId ?? ''}
                      onChange={(e) => updateStt({ micDeviceId: e.target.value || null })}
                      className="h-9 w-full rounded-lg border border-white/10 bg-[#111214] px-3 text-xs text-zinc-100 outline-none"
                    >
                      <option value="">System default microphone</option>
                      {micDevices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">System audio loopback</label>
                    <select
                      value={stt.systemDeviceId ?? ''}
                      onChange={(e) => updateStt({ systemDeviceId: e.target.value || null })}
                      className="h-9 w-full rounded-lg border border-white/10 bg-[#111214] px-3 text-xs text-zinc-100 outline-none"
                    >
                      <option value="">Default speaker loopback</option>
                      {systemDevices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Python executable path</label>
                  <input
                    type="text"
                    value={stt.pythonPath}
                    onChange={(e) => updateStt({ pythonPath: e.target.value })}
                    placeholder="D:\Ninja AI\data\venv\Scripts\python.exe"
                    className="h-9 w-full rounded-lg border border-white/10 bg-[#111214] px-3 font-mono text-xs text-zinc-100 outline-none"
                  />
                </div>
              </section>
            </>
          )}

          {/* SESSIONS & INSIGHTS TAB */}
          {tab === 'sessions' && (
            <>
              <div className="flex items-start justify-between">
                <div>
                  <h1 className="text-lg font-medium text-zinc-100">Sessions & insights</h1>
                  <p className="mt-1 text-xs text-zinc-400">
                    Review past transcripts and Q&A turns, generate AI session insight reports, or export to Markdown on D: drive.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void window.ninjaApi.store.createSession()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-100 px-3 text-xs font-medium text-zinc-950 hover:bg-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New session</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                <div className="space-y-2">
                  {store.sessions.map((sess) => {
                    const isActive = sess.id === activeSession?.id;
                    return (
                      <div
                        key={sess.id}
                        onClick={() => void window.ninjaApi.store.selectSession(sess.id)}
                        className={`cursor-default rounded-xl border p-3 transition-colors ${
                          isActive
                            ? 'border-white/15 bg-[#1b1d22]'
                            : 'border-white/8 bg-[#17181c] hover:border-white/12'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-medium text-zinc-100">{sess.title}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void window.ninjaApi.store.deleteSession(sess.id);
                            }}
                            className="text-zinc-500 hover:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="mt-1 flex items-center gap-3 font-mono text-[11px] text-zinc-500 tabular-nums">
                          <span>{sess.turns.length} Q&A</span>
                          <span>{sess.transcripts.length} lines</span>
                          {sess.report && <span className="text-emerald-400">Report</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="md:col-span-2 rounded-xl border border-white/8 bg-[#17181c] p-5 space-y-4">
                  {activeSession ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
                        <div>
                          <h2 className="text-sm font-medium text-zinc-100">{activeSession.title}</h2>
                          <p className="text-[11px] text-zinc-500">
                            {new Date(activeSession.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={generatingReport}
                            onClick={() => void handleGenerateReport(activeSession.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-100 px-3 text-xs font-medium text-zinc-950 hover:bg-white disabled:opacity-60"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>{generatingReport ? 'Generating...' : 'Generate insights'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void window.ninjaApi.store.exportSessionMarkdown(activeSession.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#111214] px-3 text-xs text-zinc-200 hover:bg-white/5"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                            <span>Export MD</span>
                          </button>
                        </div>
                      </div>

                      {reportError && (
                        <div className="rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-200">
                          {reportError}
                        </div>
                      )}

                      {activeSession.report && (
                        <div className="rounded-lg border border-emerald-500/20 bg-[#111214] p-4 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-emerald-300">Session insights report</span>
                            <span className="font-mono text-[11px] text-zinc-500">
                              {activeSession.report.model} · {activeSession.report.mode}
                            </span>
                          </div>
                          <MarkdownView content={activeSession.report.markdown} />
                        </div>
                      )}

                      {activeSession.turns.length === 0 && activeSession.transcripts.length === 0 ? (
                        <p className="text-xs text-zinc-500">
                          This session has no turns or transcript entries yet.
                        </p>
                      ) : (
                        <div className="space-y-4">
                          {activeSession.turns.map((turn) => (
                            <div
                              key={turn.id}
                              className="rounded-lg border border-white/8 bg-[#111214] p-3.5 space-y-2"
                            >
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium text-zinc-200">
                                  {turn.question || 'Auto-context / Screen capture'}
                                </span>
                                <span className="font-mono text-[11px] text-zinc-500">
                                  {turn.model} · {turn.mode}
                                </span>
                              </div>
                              {((turn.images && turn.images.length > 0) || turn.screenshotDataUrl) && (
                                <div className="flex flex-wrap gap-2 pt-1">
                                  {(turn.images && turn.images.length > 0
                                    ? turn.images
                                    : [turn.screenshotDataUrl!]
                                  ).map((imgUrl, imgIdx) => (
                                    <div key={imgIdx} className="relative group">
                                      <img
                                        src={imgUrl}
                                        alt={`Turn context #${imgIdx + 1}`}
                                        className="h-16 w-auto max-w-[120px] rounded border border-white/10 object-cover bg-black/40"
                                      />
                                      <span className="absolute bottom-1 left-1 rounded bg-black/80 px-1 text-[9px] font-mono text-zinc-300">
                                        #{imgIdx + 1}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                              {turn.status === 'error' ? (
                                <div className="rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-200">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="space-y-1 flex-1 min-w-0">
                                      <div className="font-medium text-red-300">Request Failed</div>
                                      <div className="text-[11.5px] leading-relaxed text-red-200/90 whitespace-pre-wrap select-text">
                                        {turn.errorMessage || 'Model request failed.'}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => void handleRetryTurn(turn)}
                                      className="shrink-0 flex items-center gap-1.5 rounded-md border border-red-400/40 bg-red-500/20 px-2.5 py-1 text-[11px] font-medium text-red-100 hover:bg-red-500/35 transition-colors cursor-default"
                                    >
                                      <RotateCcw className="h-3 w-3" />
                                      <span>Retry</span>
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <MarkdownView content={turn.answer || turn.errorMessage || ''} thinking={turn.thinking} />
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              </div>
            </>
          )}

          {/* SHORTCUTS, HUD & D: STORAGE TAB */}
          {tab === 'shortcuts' && (
            <>
              <div className="flex items-start justify-between">
                <div>
                  <h1 className="text-lg font-medium text-zinc-100">Shortcuts, HUD & D: drive storage</h1>
                  <p className="mt-1 text-xs text-zinc-400">
                    Click any shortcut keycap to rebind it. All app data, caches, logs, and models stay on D: drive.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void window.ninjaApi.store.resetShortcuts()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#17181c] px-3 text-xs text-zinc-200 hover:bg-[#202228]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset shortcuts</span>
                </button>
              </div>

              <section className="rounded-xl border border-white/8 bg-[#17181c] p-5 space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs text-zinc-300">Overlay opacity</label>
                    <span className="font-mono text-xs text-zinc-300 tabular-nums">
                      {Math.round(winSettings.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.45}
                    max={1}
                    step={0.01}
                    value={winSettings.opacity}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      updateWindow({ opacity: val });
                      void window.ninjaApi.window.setOverlayOpacity(val);
                    }}
                    className="w-full accent-zinc-200"
                  />
                </div>

                {[
                  {
                    label: 'Keep overlay always on top',
                    desc: 'Floats above other desktop windows.',
                    active: winSettings.alwaysOnTop,
                    onClick: () => updateWindow({ alwaysOnTop: !winSettings.alwaysOnTop }),
                  },
                  {
                    label: 'Overlay screen-share privacy protection',
                    desc: 'Excludes the overlay HUD from OS screen capture.',
                    active: winSettings.contentProtection,
                    onClick: () => {
                      const next = !winSettings.contentProtection;
                      updateWindow({ contentProtection: next });
                      void window.ninjaApi.window.setContentProtection(next);
                    },
                  },
                  {
                    label: 'Dashboard screen-share privacy protection',
                    desc: 'Excludes the Dashboard from OS screen capture (transparent on Windows 10 2004+/11; older Windows builds may mask it black).',
                    active: Boolean(winSettings.hideDashboardFromScreenCapture),
                    onClick: () => {
                      const next = !winSettings.hideDashboardFromScreenCapture;
                      updateWindow({ hideDashboardFromScreenCapture: next });
                      void window.ninjaApi.window.setDashboardContentProtection(next);
                    },
                  },
                  {
                    label: 'Hide app icon from taskbar',
                    desc: 'Keeps Ninja AI completely invisible from the Windows taskbar.',
                    active: winSettings.hideFromTaskbar,
                    onClick: () => {
                      const next = !winSettings.hideFromTaskbar;
                      updateWindow({ hideFromTaskbar: next });
                      void window.ninjaApi.window.setHideFromTaskbar(next);
                    },
                  },
                  {
                    label: 'Overlay click-through passthrough',
                    desc: 'Lets mouse clicks pass directly through the floating HUD.',
                    active: winSettings.mousePassthrough,
                    onClick: () => {
                      const next = !winSettings.mousePassthrough;
                      updateWindow({ mousePassthrough: next });
                      void window.ninjaApi.window.setIgnoreMouseEvents(next);
                    },
                  },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between border-t border-white/8 pt-3">
                    <div>
                      <div className="text-xs font-medium text-zinc-200">{row.label}</div>
                      <div className="text-[11px] text-zinc-500">{row.desc}</div>
                    </div>
                    <button
                      type="button"
                      onClick={row.onClick}
                      className={`h-7 rounded-md px-3 text-xs ${
                        row.active
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                          : 'bg-white/5 text-zinc-400 border border-white/10'
                      }`}
                    >
                      {row.active ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>
                ))}
              </section>

              {shortcutFeedback && (
                <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200">
                  {shortcutFeedback}
                </div>
              )}

              <section className="rounded-xl border border-white/8 bg-[#17181c] divide-y divide-white/8">
                {(Object.keys(shortcuts) as ShortcutAction[]).map((action) => {
                  const isRecording = recordingShortcut === action;
                  return (
                    <div key={action} className="flex items-center justify-between px-4 py-2.5 text-xs">
                      <span className="text-zinc-300">{SHORTCUT_LABELS[action]}</span>
                      <button
                        type="button"
                        onClick={() => setRecordingShortcut(isRecording ? null : action)}
                        className={`rounded-md px-2 py-1 transition-colors ${
                          isRecording
                            ? 'border border-amber-400/50 bg-amber-500/15 text-amber-200 font-mono text-[11px]'
                            : 'hover:bg-white/5'
                        }`}
                      >
                        {isRecording ? (
                          'Press key combo... (Esc cancels)'
                        ) : (
                          <kbd className="kbd-cap">
                            {formatAcceleratorForDisplay(shortcuts[action], platform)}
                          </kbd>
                        )}
                      </button>
                    </div>
                  );
                })}
                <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                  <span className="text-zinc-300">Nudge overlay position</span>
                  <kbd className="kbd-cap">Ctrl+Shift+Arrows</kbd>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                  <span className="text-zinc-300">In-cropper: Confirm & attach crop</span>
                  <kbd className="kbd-cap">Enter</kbd>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                  <span className="text-zinc-300">In-cropper: Cancel & close</span>
                  <kbd className="kbd-cap">Esc</kbd>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                  <span className="text-zinc-300">Prompt composer: Multi-line break</span>
                  <kbd className="kbd-cap">Shift+Enter</kbd>
                </div>
              </section>

              {/* D: Drive Storage & Diagnostics Card */}
              {storagePaths && (
                <section className="rounded-xl border border-white/8 bg-[#17181c] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <HardDrive className="h-4 w-4 text-zinc-400" />
                      <h2 className="text-sm font-medium text-zinc-100">D: drive storage & diagnostics</h2>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void window.ninjaApi.system.openDataDirectory()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#111214] px-3 text-xs text-zinc-200 hover:bg-white/5"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>Open folder</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const p = await window.ninjaApi.system.exportDiagnostics();
                          if (p) setDiagExportedPath(p);
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#111214] px-3 text-xs text-zinc-200 hover:bg-white/5"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Export diagnostics</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 rounded-lg border border-white/8 bg-[#111214] p-3 font-mono text-[11px] text-zinc-400 select-text">
                    <div>Data root: {storagePaths.dataDir}</div>
                    <div>Store JSON: {storagePaths.storeFile}</div>
                    <div>Whisper cache: {storagePaths.whisperCacheDir}</div>
                    <div>Ollama models: {storagePaths.ollamaModelsDir}</div>
                    <div>Logs dir: {storagePaths.logsDir}</div>
                  </div>

                  {diagExportedPath && (
                    <div className="text-xs text-emerald-300">
                      Diagnostics exported (API keys redacted): {diagExportedPath}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </main>
      </div>
    </div>
  );
};
