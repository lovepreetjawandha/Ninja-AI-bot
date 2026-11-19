import { create } from 'zustand';
import type {
  AudioLevelEvent,
  OllamaStreamEvent,
  PersistedStore,
  QATurn,
  SessionRecord,
} from '../../shared/types';

interface StreamBuffer {
  content: string;
  thinking: string;
  statusMessage?: string;
}

interface AppUIState {
  store: PersistedStore | null;
  loading: boolean;
  sttState: 'idle' | 'loading' | 'listening' | 'testing' | 'stopped';
  sttDetail: string;
  sttError: string | null;
  audioLevel: AudioLevelEvent;
  activeRequestId: string | null;
  streamBuffers: Record<string, StreamBuffer>;
  selectedTurnIndex: number | null;
  pendingScreenshot: string | null;
  attachedImages: string[];
  minimized: boolean;

  hydrate: () => Promise<void>;
  setStore: (store: PersistedStore) => void;
  setSttStatus: (state: string, detail?: string) => void;
  setSttError: (error: string | null) => void;
  setAudioLevel: (level: AudioLevelEvent) => void;
  setPendingScreenshot: (dataUrl: string | null) => void;
  addAttachedImage: (dataUrl: string) => void;
  removeAttachedImage: (index: number) => void;
  clearAttachedImages: () => void;
  setMinimized: (minimized: boolean) => void;
  setSelectedTurnIndex: (index: number | null) => void;
  handleStreamEvent: (event: OllamaStreamEvent) => void;
  setActiveRequestId: (requestId: string | null) => void;
}

export const useAppStore = create<AppUIState>((set) => ({
  store: null,
  loading: true,
  sttState: 'idle',
  sttDetail: '',
  sttError: null,
  audioLevel: { mic: 0, system: 0, micSpeaking: false, systemSpeaking: false },
  activeRequestId: null,
  streamBuffers: {},
  selectedTurnIndex: null,
  pendingScreenshot: null,
  attachedImages: [],
  minimized: false,

  hydrate: async () => {
    try {
      const data = await window.ninjaApi.store.get();
      if (data) {
        set({ store: data, loading: false });
      }
    } catch (err) {
      console.error('Failed to hydrate store:', err);
    }
  },

  setStore: (store) => set({ store }),

  setSttStatus: (state, detail) =>
    set({
      sttState: (state as AppUIState['sttState']) || 'idle',
      sttDetail: detail ?? '',
      ...(state === 'listening' ? { sttError: null } : {}),
    }),

  setSttError: (sttError) => set({ sttError }),

  setAudioLevel: (audioLevel) => set({ audioLevel }),

  setPendingScreenshot: (pendingScreenshot) =>
    set((prev) => ({
      pendingScreenshot,
      attachedImages: pendingScreenshot
        ? prev.attachedImages.includes(pendingScreenshot)
          ? prev.attachedImages
          : [...prev.attachedImages, pendingScreenshot]
        : [],
    })),

  addAttachedImage: (dataUrl) =>
    set((prev) => ({
      attachedImages: [...prev.attachedImages, dataUrl],
      pendingScreenshot: dataUrl,
    })),

  removeAttachedImage: (index) =>
    set((prev) => {
      const next = prev.attachedImages.filter((_, i) => i !== index);
      return {
        attachedImages: next,
        pendingScreenshot: next[next.length - 1] ?? null,
      };
    }),

  clearAttachedImages: () =>
    set({
      attachedImages: [],
      pendingScreenshot: null,
    }),

  setMinimized: (minimized) => set({ minimized }),

  setSelectedTurnIndex: (selectedTurnIndex) => set({ selectedTurnIndex }),

  setActiveRequestId: (activeRequestId) => set({ activeRequestId }),

  handleStreamEvent: (event) =>
    set((prev) => {
      if (event.type === 'chunk') {
        const cur = prev.streamBuffers[event.requestId] ?? { content: '', thinking: '' };
        return {
          streamBuffers: {
            ...prev.streamBuffers,
            [event.requestId]: {
              content: cur.content + (event.contentDelta ?? ''),
              thinking: cur.thinking + (event.thinkingDelta ?? ''),
            },
          },
        };
      }
      if (event.type === 'status') {
        const cur = prev.streamBuffers[event.requestId] ?? { content: '', thinking: '' };
        return {
          streamBuffers: {
            ...prev.streamBuffers,
            [event.requestId]: {
              ...cur,
              statusMessage: event.statusMessage,
            },
          },
        };
      }
      if (event.type === 'done' || event.type === 'error') {
        const nextBuffers = { ...prev.streamBuffers };
        delete nextBuffers[event.requestId];
        return {
          activeRequestId: prev.activeRequestId === event.requestId ? null : prev.activeRequestId,
          streamBuffers: nextBuffers,
        };
      }
      return prev;
    }),
}));

export function getActiveSession(store: PersistedStore | null): SessionRecord | null {
  if (!store || store.sessions.length === 0) return null;
  return store.sessions.find((s) => s.id === store.activeSessionId) ?? store.sessions[0];
}

export function getResolvedTurn(
  turn: QATurn,
  streamBuffers: Record<string, StreamBuffer>,
): QATurn {
  const live = streamBuffers[turn.id];
  if (!live) return turn;
  return {
    ...turn,
    answer: live.content || turn.answer,
    thinking: live.thinking || turn.thinking,
    errorMessage: live.statusMessage || turn.errorMessage,
  };
}
