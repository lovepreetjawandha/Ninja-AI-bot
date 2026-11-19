import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  EyeOff,
  Image as ImageIcon,
  LayoutDashboard,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Paperclip,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatAcceleratorForDisplay } from '../../shared/shortcuts';
import { getActiveSession, getResolvedTurn, useAppStore } from '../store/useAppStore';
import { MarkdownView } from './MarkdownView';

export const OverlayApp: React.FC = () => {
  const {
    store,
    sttState,
    sttError,
    audioLevel,
    activeRequestId,
    streamBuffers,
    selectedTurnIndex,
    attachedImages,
    minimized,
    hydrate,
    setStore,
    setSttStatus,
    setSttError,
    setAudioLevel,
    addAttachedImage,
    removeAttachedImage,
    clearAttachedImages,
    setMinimized,
    setSelectedTurnIndex,
    handleStreamEvent,
    setActiveRequestId,
  } = useAppStore();

  const [prompt, setPrompt] = useState('');
  const [showTranscript, setShowTranscript] = useState(true);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  const handleHeaderMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, input, textarea, a, .app-no-drag')) return;
    dragStartRef.current = { x: e.screenX, y: e.screenY };
  };

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!dragStartRef.current) return;
      const dx = e.screenX - dragStartRef.current.x;
      const dy = e.screenY - dragStartRef.current.y;
      dragStartRef.current = { x: e.screenX, y: e.screenY };
      void window.ninjaApi.window.moveOverlayBy(dx, dy);
    };
    const onMouseUp = () => {
      dragStartRef.current = null;
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  const session = getActiveSession(store);
  const turns = session?.turns ?? [];
  const resolvedIndex =
    turns.length === 0
      ? -1
      : selectedTurnIndex === null
        ? turns.length - 1
        : Math.max(0, Math.min(turns.length - 1, selectedTurnIndex));
  const currentTurn = resolvedIndex >= 0 ? getResolvedTurn(turns[resolvedIndex], streamBuffers) : null;

  const isListening = sttState === 'listening' || sttState === 'loading';
  const sessionBehavior = store?.settings.session;
  const winSettings = store?.settings.window;
  const chatMode = sessionBehavior?.chatMode ?? 'copilot';
  const autoAnswer = sessionBehavior?.autoAnswer ?? false;

  const triggerAsk = useCallback(
    async (customQuestion?: string, customScreenshot?: string | null) => {
      const currentState = useAppStore.getState();
      const activeSess = getActiveSession(currentState.store);
      if (!activeSess) return;

      const q = (customQuestion ?? prompt).trim();
      const allImgs =
        customScreenshot !== undefined
          ? customScreenshot
            ? [customScreenshot]
            : []
          : currentState.attachedImages.length > 0
            ? currentState.attachedImages
            : currentState.pendingScreenshot
              ? [currentState.pendingScreenshot]
              : [];

      setPrompt('');
      clearAttachedImages();
      setSelectedTurnIndex(null);

      try {
        const result = await window.ninjaApi.ollama.ask({
          sessionId: activeSess.id,
          question: q,
          screenshotDataUrl: allImgs[0],
          images: allImgs,
          useVisionModel: allImgs.length > 0,
        });
        setActiveRequestId(result.requestId);
      } catch (err) {
        setSttError(err instanceof Error ? err.message : String(err));
      }
    },
    [prompt, setActiveRequestId, clearAttachedImages, setSelectedTurnIndex, setSttError],
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            addAttachedImage(reader.result);
          }
        };
        reader.readAsDataURL(file);
      }
    }
    e.target.value = '';
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (!file) continue;
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            addAttachedImage(reader.result);
          }
        };
        reader.readAsDataURL(file);
      }
    }
  };

  useEffect(() => {
    void hydrate();
    const unsubs = [
      window.ninjaApi.store.onChanged((next) => setStore(next)),
      window.ninjaApi.ollama.onStream((evt) => handleStreamEvent(evt)),
      window.ninjaApi.stt.onStatus(({ state, detail }) => setSttStatus(state, detail)),
      window.ninjaApi.stt.onLevel((lvl) => setAudioLevel(lvl)),
      window.ninjaApi.stt.onError((msg) => setSttError(msg)),
      window.ninjaApi.screen.onCaptured((dataUrl) => {
        addAttachedImage(dataUrl);
        inputRef.current?.focus();
      }),
      window.ninjaApi.window.onCommand((cmd) => {
        if (cmd === 'answer') {
          void triggerAsk();
        } else if (cmd === 'prevAnswer') {
          const st = useAppStore.getState();
          const s = getActiveSession(st.store);
          const count = s?.turns.length ?? 0;
          if (count > 0) {
            const cur = st.selectedTurnIndex === null ? count - 1 : st.selectedTurnIndex;
            setSelectedTurnIndex(Math.max(0, cur - 1));
          }
        } else if (cmd === 'nextAnswer') {
          const st = useAppStore.getState();
          const s = getActiveSession(st.store);
          const count = s?.turns.length ?? 0;
          if (count > 0) {
            const cur = st.selectedTurnIndex === null ? count - 1 : st.selectedTurnIndex;
            const next = Math.min(count - 1, cur + 1);
            setSelectedTurnIndex(next === count - 1 ? null : next);
          }
        } else if (cmd === 'focusInput') {
          inputRef.current?.focus();
        } else if (cmd === 'minimized') {
          setMinimized(true);
        } else if (cmd === 'restored') {
          setMinimized(false);
        }
      }),
    ];
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [
    handleStreamEvent,
    hydrate,
    setAudioLevel,
    setMinimized,
    setSelectedTurnIndex,
    setStore,
    setSttError,
    setSttStatus,
    triggerAsk,
  ]);

  useEffect(() => {
    if (showTranscript) {
      transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [session?.transcripts.length, showTranscript]);

  useEffect(() => {
    if (chatMode === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [turns.length, chatMode, activeRequestId]);

  const handleToggleAudio = () => {
    if (isListening) {
      void window.ninjaApi.stt.stop();
    } else {
      setSttError(null);
      void window.ninjaApi.stt.start();
    }
  };

  const handleToggleAutoAnswer = () => {
    if (!store) return;
    void window.ninjaApi.store.updateSettings({
      session: { ...store.settings.session, autoAnswer: !autoAnswer },
    });
  };

  const handleToggleChatMode = () => {
    if (!store) return;
    void window.ninjaApi.store.updateSettings({
      session: {
        ...store.settings.session,
        chatMode: chatMode === 'copilot' ? 'chat' : 'copilot',
      },
    });
  };

  const handleModelChange = (newModel: string) => {
    if (!store) return;
    void window.ninjaApi.store.updateSettings({
      ollama: { ...store.settings.ollama, chatModel: newModel },
    });
  };

  const handleAbort = () => {
    if (activeRequestId) {
      void window.ninjaApi.ollama.abort(activeRequestId);
    }
  };

  const platform = window.ninjaApi.platform;
  const shortcuts = store?.settings.shortcuts;
  const ollama = store?.settings.ollama;
  const stt = store?.settings.stt;

  const handleHeaderMouseEnter = () => {
    if (winSettings?.mousePassthrough) {
      void window.ninjaApi.window.setIgnoreMouseEvents(false);
    }
  };

  const handleHeaderMouseLeave = () => {
    if (winSettings?.mousePassthrough && !dragStartRef.current) {
      void window.ninjaApi.window.setIgnoreMouseEvents(true);
    }
  };

  if (minimized) {
    return (
      <div
        onMouseDown={handleHeaderMouseDown}
        onMouseEnter={handleHeaderMouseEnter}
        onMouseLeave={handleHeaderMouseLeave}
        className="flex h-full w-full cursor-grab active:cursor-grabbing select-none items-center justify-between rounded-xl border border-white/12 bg-[#111214]/95 px-3 text-zinc-100"
      >
        <div className="flex items-center gap-2.5">
          <span
            className={`h-2 w-2 rounded-full ${
              isListening
                ? 'bg-emerald-400'
                : activeRequestId
                  ? 'bg-amber-400'
                  : 'bg-zinc-500'
            }`}
          />
          <span className="text-xs font-medium tracking-tight text-zinc-100">Ninja AI</span>
          {autoAnswer && (
            <span className="rounded border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300">
              Auto
            </span>
          )}
          {isListening && (
            <div className="flex items-center gap-1">
              <div className="h-1.5 w-8 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-emerald-400 transition-[width] duration-75"
                  style={{ width: `${Math.round(audioLevel.system * 100)}%` }}
                />
              </div>
              <div className="h-1.5 w-8 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-zinc-200 transition-[width] duration-75"
                  style={{ width: `${Math.round(audioLevel.mic * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="app-no-drag flex items-center gap-1">
          <button
            type="button"
            onClick={() => void triggerAsk()}
            className="rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-medium text-zinc-950 hover:bg-white transition-colors"
            title="Answer now"
          >
            Answer
          </button>
          <button
            type="button"
            onClick={() => void window.ninjaApi.window.setOverlayMinimized(false)}
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/8 hover:text-zinc-100 transition-colors"
            title="Expand overlay"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      onMouseEnter={handleHeaderMouseEnter}
      onMouseLeave={handleHeaderMouseLeave}
      className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#111214]/95 text-zinc-100"
    >
      {/* Draggable Title & Telemetry Header */}
      <header
        onMouseDown={handleHeaderMouseDown}
        className="flex h-11 shrink-0 cursor-grab active:cursor-grabbing select-none items-center justify-between border-b border-white/8 px-3"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              sttState === 'listening'
                ? 'bg-emerald-400'
                : sttState === 'loading' || activeRequestId
                  ? 'bg-amber-400'
                  : 'bg-zinc-600'
            }`}
          />
          <span className="text-[13px] font-medium text-zinc-100 shrink-0">Ninja AI</span>
          {ollama && (
            <div className="app-no-drag relative flex items-center min-w-0">
              <select
                value={ollama.chatModel}
                onChange={(e) => handleModelChange(e.target.value)}
                className="h-6 rounded border border-white/10 bg-[#17181c] px-2 py-0 font-mono text-[11px] text-zinc-200 outline-none hover:border-white/25 focus:border-emerald-500/50 cursor-pointer max-w-[210px] truncate transition-colors"
                title={`Active Chat Model: ${ollama.chatModel} · Click to switch model in real-time`}
              >
                <optgroup label="⚡ Groq Ultra-Fast (Live Meetings)">
                  <option value="qwen/qwen3.8-27b">⚡ qwen/qwen3.8-27b (95ms · Fastest)</option>
                  <option value="openai/gpt-oss-20b">🚀 openai/gpt-oss-20b (651ms · High Speed)</option>
                  <option value="openai/gpt-oss-120b">🧠 openai/gpt-oss-120b (892ms · Deep)</option>
                </optgroup>
                <optgroup label="Cloud & Local Models">
                  <option value="llama-3.3-70b-versatile">llama-3.3-70b-versatile</option>
                  <option value="llama-3.1-8b-instant">llama-3.1-8b-instant</option>
                  <option value="qwen2.5:7b">qwen2.5:7b (Local)</option>
                  <option value="llama3.2">llama3.2 (Local)</option>
                </optgroup>
                {!['qwen/qwen3.8-27b', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen2.5:7b', 'llama3.2'].includes(ollama.chatModel) && (
                  <optgroup label="Custom Configured">
                    <option value={ollama.chatModel}>{ollama.chatModel}</option>
                  </optgroup>
                )}
              </select>
            </div>
          )}
        </div>

        <div className="app-no-drag flex items-center gap-1">
          <button
            type="button"
            onClick={handleToggleAutoAnswer}
            className={`flex h-7 items-center gap-1 rounded-md px-2 text-[11px] transition-colors ${
              autoAnswer
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                : 'text-zinc-400 hover:bg-white/8 hover:text-zinc-100'
            }`}
            title="Auto-answer new System audio questions"
          >
            <Sparkles className="h-3 w-3" />
            <span>Auto</span>
          </button>

          <button
            type="button"
            onClick={handleToggleChatMode}
            className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
              chatMode === 'chat'
                ? 'bg-white/10 text-zinc-100'
                : 'text-zinc-400 hover:bg-white/8 hover:text-zinc-100'
            }`}
            title={`Switch to ${chatMode === 'copilot' ? 'Chat thread' : 'Copilot card'} mode (${shortcuts ? formatAcceleratorForDisplay(shortcuts.toggleChatMode, platform) : 'Ctrl+Shift+C'})`}
          >
            <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.6} />
          </button>

          <button
            type="button"
            onClick={() => void window.ninjaApi.screen.openSnip()}
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/8 hover:text-zinc-100 transition-colors"
            title={`Capture screen (${shortcuts ? formatAcceleratorForDisplay(shortcuts.screenshot, platform) : 'Ctrl+Shift+S'})`}
          >
            <Camera className="h-4 w-4" strokeWidth={1.6} />
          </button>

          <button
            type="button"
            onClick={handleToggleAudio}
            className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-xs transition-colors ${
              isListening
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                : 'text-zinc-400 hover:bg-white/8 hover:text-zinc-100'
            }`}
            title="Start or stop dual-channel audio transcription (System + Mic)"
          >
            {isListening ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
            <span>{sttState === 'loading' ? 'Loading' : isListening ? 'Live' : 'Audio'}</span>
          </button>

          <button
            type="button"
            onClick={() => void window.ninjaApi.window.openDashboard()}
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/8 hover:text-zinc-100 transition-colors"
            title="Open workspace dashboard"
          >
            <LayoutDashboard className="h-4 w-4" strokeWidth={1.6} />
          </button>

          <button
            type="button"
            onClick={() => void window.ninjaApi.window.setOverlayMinimized(true)}
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/8 hover:text-zinc-100 transition-colors"
            title="Minimize to pill"
          >
            <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.6} />
          </button>

          <button
            type="button"
            onClick={() => void window.ninjaApi.window.toggleOverlay()}
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/8 hover:text-zinc-100 transition-colors"
            title="Hide overlay"
          >
            <EyeOff className="h-3.5 w-3.5" strokeWidth={1.6} />
          </button>
        </div>
      </header>

      {/* Dual-channel Audio Telemetry & Live Transcript Drawer */}
      <section className="shrink-0 border-b border-white/8 bg-[#141518] px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void window.ninjaApi.stt.toggleChannel('system')}
              className="flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors"
              title="Toggle system loopback audio"
            >
              {stt?.captureSystem ? (
                <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-zinc-600" />
              )}
              <span>System</span>
              <span className="h-1.5 w-12 overflow-hidden rounded-full bg-white/8">
                <span
                  className="block h-full bg-emerald-400 transition-[width] duration-75"
                  style={{ width: `${Math.round(audioLevel.system * 100)}%` }}
                />
              </span>
            </button>

            <button
              type="button"
              onClick={() => void window.ninjaApi.stt.toggleChannel('mic')}
              className="flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors"
              title="Toggle microphone"
            >
              {stt?.captureMic ? (
                <Mic className="h-3.5 w-3.5 text-zinc-200" />
              ) : (
                <MicOff className="h-3.5 w-3.5 text-zinc-600" />
              )}
              <span>Mic</span>
              <span className="h-1.5 w-12 overflow-hidden rounded-full bg-white/8">
                <span
                  className="block h-full bg-zinc-200 transition-[width] duration-75"
                  style={{ width: `${Math.round(audioLevel.mic * 100)}%` }}
                />
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {session && session.transcripts.length > 0 && (
              <button
                type="button"
                onClick={() => void window.ninjaApi.store.clearSessionTranscripts(session.id)}
                className="flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors"
                title="Clear transcript"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowTranscript((v) => !v)}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors tabular-nums"
            >
              Transcript ({session?.transcripts.length ?? 0})
            </button>
          </div>
        </div>

        {sttError && (
          <div className="mt-2 flex items-center justify-between rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            <span className="truncate">{sttError}</span>
            <button
              type="button"
              onClick={() => void window.ninjaApi.window.openDashboard()}
              className="ml-2 shrink-0 underline hover:text-white"
            >
              Setup
            </button>
          </div>
        )}

        {showTranscript && session && session.transcripts.length > 0 && (
          <div className="mt-2 max-h-28 space-y-1 overflow-y-auto pr-1 text-xs leading-relaxed">
            {session.transcripts.slice(-12).map((entry) => (
              <div key={entry.id} className="flex gap-2 select-text">
                <span
                  className={`shrink-0 font-mono text-[10px] uppercase mt-0.5 ${
                    entry.channel === 'system' ? 'text-emerald-400' : 'text-zinc-400'
                  }`}
                >
                  {entry.channel === 'system' ? 'SYS' : 'YOU'}
                </span>
                <span className="text-zinc-300">{entry.text}</span>
              </div>
            ))}
            <div ref={transcriptEndRef} />
          </div>
        )}
      </section>

      {/* Main Answer Stream Area — Copilot Single-Card OR Multi-Turn Chat Thread */}
      <main className="flex-1 overflow-y-auto px-4 py-3.5">
        {turns.length > 0 ? (
          chatMode === 'chat' ? (
            <div className="space-y-4">
              {turns.map((rawTurn) => {
                const t = getResolvedTurn(rawTurn, streamBuffers);
                return (
                  <div key={t.id} className="space-y-2 border-b border-white/8 pb-3 last:border-b-0">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-200">
                        {t.question ||
                          (t.screenshotDataUrl
                            ? 'Screen analysis'
                            : t.autoTriggered
                              ? 'Auto-answer (live transcript)'
                              : 'Live transcript answer')}
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                        {t.model}
                        {t.durationMs !== undefined ? ` · ${(t.durationMs / 1000).toFixed(1)}s` : ''}
                      </span>
                    </div>
                    {((t.images && t.images.length > 0) || t.screenshotDataUrl) && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {(t.images && t.images.length > 0 ? t.images : [t.screenshotDataUrl!]).map(
                          (imgUrl, imgIdx) => (
                            <div key={imgIdx} className="relative group">
                              <img
                                src={imgUrl}
                                alt={`Captured context #${imgIdx + 1}`}
                                className="h-20 w-auto max-w-[140px] rounded-lg border border-white/10 object-cover bg-black/40"
                              />
                              <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1 py-0.5 text-[9px] font-mono text-zinc-300">
                                #{imgIdx + 1}
                              </span>
                            </div>
                          ),
                        )}
                      </div>
                    )}
                    {t.status === 'error' ? (
                      <div className="rounded-lg border border-red-500/25 bg-red-500/10 p-2.5 text-xs text-red-200 select-text">
                        {t.errorMessage || 'Model request failed.'}
                      </div>
                    ) : t.answer || t.thinking ? (
                      <MarkdownView content={t.answer} thinking={t.thinking} />
                    ) : (
                      <div className="text-xs text-zinc-500">Streaming via {t.model}...</div>
                    )}
                  </div>
                );
              })}
              <div ref={chatEndRef} />
            </div>
          ) : currentTurn ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-white/8 pb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="truncate text-xs font-medium text-zinc-300">
                    {currentTurn.question ||
                      (currentTurn.screenshotDataUrl
                        ? 'Screen analysis'
                        : currentTurn.autoTriggered
                          ? 'Auto-answer (live transcript)'
                          : 'Live transcript answer')}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {currentTurn.durationMs !== undefined && (
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                      {(currentTurn.durationMs / 1000).toFixed(1)}s
                    </span>
                  )}
                  <div className="flex items-center gap-0.5 rounded-md border border-white/8 bg-[#17181c] px-1 py-0.5">
                    <button
                      type="button"
                      disabled={resolvedIndex <= 0}
                      onClick={() => setSelectedTurnIndex(Math.max(0, resolvedIndex - 1))}
                      className="p-0.5 text-zinc-400 hover:text-zinc-100 disabled:opacity-30"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="px-1 font-mono text-[11px] text-zinc-400 tabular-nums">
                      {resolvedIndex + 1}/{turns.length}
                    </span>
                    <button
                      type="button"
                      disabled={resolvedIndex >= turns.length - 1}
                      onClick={() => {
                        const next = Math.min(turns.length - 1, resolvedIndex + 1);
                        setSelectedTurnIndex(next === turns.length - 1 ? null : next);
                      }}
                      className="p-0.5 text-zinc-400 hover:text-zinc-100 disabled:opacity-30"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {((currentTurn.images && currentTurn.images.length > 0) || currentTurn.screenshotDataUrl) && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {(currentTurn.images && currentTurn.images.length > 0
                    ? currentTurn.images
                    : [currentTurn.screenshotDataUrl!]
                  ).map((imgUrl, imgIdx) => (
                    <div key={imgIdx} className="relative group">
                      <img
                        src={imgUrl}
                        alt={`Captured context #${imgIdx + 1}`}
                        className="h-24 w-auto max-w-[180px] rounded-lg border border-white/10 object-cover bg-black/40"
                      />
                      <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1 py-0.5 text-[9px] font-mono text-zinc-300">
                        #{imgIdx + 1}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {currentTurn.status === 'error' ? (
                <div className="rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-200 select-text">
                  {currentTurn.errorMessage || 'Model request failed.'}
                </div>
              ) : currentTurn.answer || currentTurn.thinking ? (
                <MarkdownView content={currentTurn.answer} thinking={currentTurn.thinking} />
              ) : (
                <div className="text-xs text-zinc-500">Generating response via {currentTurn.model}...</div>
              )}
            </div>
          ) : null
        ) : (
          <div className="flex h-full flex-col justify-center gap-4 px-2">
            <div>
              <h1 className="text-sm font-medium text-zinc-100">Ready for local or cloud Ollama</h1>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Type a question below, capture any screen region for vision analysis, or start live audio to transcribe both system audio and your microphone offline on D: drive.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center justify-between rounded-lg border border-white/8 bg-[#17181c] px-2.5 py-2">
                <span className="text-zinc-300">Answer</span>
                <kbd className="kbd-cap">
                  {shortcuts ? formatAcceleratorForDisplay(shortcuts.answer, platform) : 'Ctrl+Enter'}
                </kbd>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-white/8 bg-[#17181c] px-2.5 py-2">
                <span className="text-zinc-300">Screen snip</span>
                <kbd className="kbd-cap">
                  {shortcuts ? formatAcceleratorForDisplay(shortcuts.screenshot, platform) : 'Ctrl+Shift+S'}
                </kbd>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-white/8 bg-[#17181c] px-2.5 py-2">
                <span className="text-zinc-300">Live audio</span>
                <kbd className="kbd-cap">
                  {shortcuts ? formatAcceleratorForDisplay(shortcuts.toggleAudio, platform) : 'Ctrl+Shift+A'}
                </kbd>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-white/8 bg-[#17181c] px-2.5 py-2">
                <span className="text-zinc-300">Chat / Copilot</span>
                <kbd className="kbd-cap">
                  {shortcuts ? formatAcceleratorForDisplay(shortcuts.toggleChatMode, platform) : 'Ctrl+Shift+C'}
                </kbd>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Prompt Composer Footer */}
      <footer className="shrink-0 border-t border-white/8 bg-[#141518] p-3">
        {/* Hidden file input for uploading images */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handleFileInputChange}
          className="hidden"
        />

        {attachedImages.length > 0 && (
          <div className="mb-2 rounded-lg border border-white/10 bg-[#17181c] p-2 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span className="font-medium text-zinc-300 flex items-center gap-1.5">
                <ImageIcon className="h-3.5 w-3.5 text-blue-400" />
                {attachedImages.length} image{attachedImages.length > 1 ? 's' : ''} attached · Routed to {ollama?.visionModel || 'vision model'}
              </span>
              <button
                type="button"
                onClick={clearAttachedImages}
                className="text-[10px] text-zinc-500 hover:text-red-400 transition-colors"
              >
                Clear all
              </button>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto py-1">
              {attachedImages.map((img, idx) => (
                <div key={idx} className="relative group shrink-0">
                  <img
                    src={img}
                    alt={`Attachment #${idx + 1}`}
                    className="h-12 w-16 rounded border border-white/15 object-cover bg-black/40"
                  />
                  <span className="absolute bottom-1 left-1 rounded bg-black/80 px-1 text-[9px] font-mono text-zinc-200">
                    #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeAttachedImage(idx)}
                    title="Remove image"
                    className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-white opacity-80 group-hover:opacity-100 hover:scale-110 transition-all shadow"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-end gap-1.5">
          <div className="flex items-center gap-1 mb-0.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Attach images (supports multiple) or paste with Ctrl+V"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#17181c] text-zinc-400 hover:border-white/25 hover:text-zinc-100 transition-colors"
            >
              <Paperclip className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void window.ninjaApi.screen.openSnip()}
              title="Snip screen area (Ctrl+Shift+S) - snip multiple times to add more"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#17181c] text-zinc-400 hover:border-white/25 hover:text-zinc-100 transition-colors"
            >
              <Camera className="h-3.5 w-3.5" />
            </button>
          </div>

          <textarea
            ref={inputRef}
            rows={1}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void triggerAsk();
              }
            }}
            placeholder={
              attachedImages.length > 0
                ? `Ask about image ${attachedImages.map((_, i) => `#${i + 1}`).join(', ')}... (or press Enter to analyze)`
                : chatMode === 'chat'
                  ? 'Continue conversation thread, paste image (Ctrl+V)...'
                  : 'Ask anything, paste image (Ctrl+V), or press Ctrl+Enter to answer'
            }
            className="max-h-24 min-h-[36px] flex-1 resize-none rounded-lg border border-white/10 bg-[#17181c] px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-white/25"
          />

          {activeRequestId ? (
            <button
              type="button"
              onClick={handleAbort}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/15 px-3 text-xs font-medium text-red-200 hover:bg-red-500/25 transition-colors"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void triggerAsk()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-100 px-3 text-xs font-medium text-zinc-950 hover:bg-white transition-colors"
            >
              <span>Answer</span>
              <CornerDownLeft className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </footer>
    </div>
  );
};
