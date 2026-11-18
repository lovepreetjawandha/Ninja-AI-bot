# Architecture Overview — Ninja AI

Ninja AI is a 100% free, local-first desktop AI assistant built clean-room to match and exceed the capabilities of tools like GO Client. It features:
- **Zero Cloud Lock-in**: Works with **Ollama Cloud** (`https://ollama.com`) and **Local Ollama** (`http://127.0.0.1:11434`).
- **100% D: Drive Storage**: Store JSON, Electron userData, local Whisper cache, logs, and downloaded Ollama models stay on `D:\Ninja AI\data`.
- **Zero In-Meeting Trace**: Multi-layered screen-share privacy (OS window content protection flag), taskbar hiding, pill minimization, and click-through passthrough.
- **Offline Dual-Channel Transcription**: Captures microphone and Windows WASAPI system loopback audio simultaneously through local `faster-whisper`.

---

## 1. System Topology

```
+-----------------------------------------------------------------------------------+
|                              Desktop Environment                                 |
|                                                                                   |
|   +-----------------------+     +------------------------+                        |
|   |   Floating Overlay    |     |  Workspace Dashboard   |                        |
|   |      (HUD Window)     |     |   (Management Window)  |                        |
|   |  - Transparent/Pill   |     |  - Models & API Keys   |                        |
|   |  - Live Audio Meters  |     |  - Resumes & Context   |                        |
|   |  - Streaming Markdown |     |  - Audio Devices & Test|                        |
|   |  - Hotkeys & Prompts  |     |  - Session Insights    |                        |
|   +-----------^-----------+     +------------^-----------+                        |
|               |                              |                                    |
|               +--------------+---------------+                                    |
|                              |                                                    |
|                 [Typed Preload IPC Bridge]                                        |
|               (contextIsolation, sandbox=false)                                   |
|                              |                                                    |
+------------------------------v----------------------------------------------------+
|                         Electron Main Process                                     |
|                                                                                   |
|  * Window & Hotkey Manager (globalShortcut, system tray, display placement)       |
|  * Persistent Store Manager (atomic D:\Ninja AI\data\ninja-ai-store.json)          |
|  * Screen Cropper (desktopCapturer thumbnail + nativeImage bounds crop)           |
|  * Ollama Client (streaming NDJSON reader, thinking delta, vision attachments)    |
|  * Diagnostic Logger (redacts Bearer tokens & API keys)                           |
+------------------------------+----------------------------------------------------+
                               |
                   [NDJSON Stdin/Stdout Pipe]
                               |
+------------------------------v----------------------------------------------------+
|               Local Python STT Sidecar (D:\Ninja AI\data\venv)                    |
|                                                                                   |
|  * PyAudioWPatch: WASAPI Microphone capture                                       |
|  * PyAudioWPatch: WASAPI System Speaker loopback capture                          |
|  * VadSegmenter: Energy + Hangover voice activity detection                       |
|  * faster-whisper: Background CTranslate2 worker thread (CPU int8 / CUDA fp16)     |
|  * HuggingFace cache: D:\Ninja AI\data\whisper-cache                              |
+-----------------------------------------------------------------------------------+
```

---

## 2. Windows & Visual Layers

1. **Overlay HUD (`OverlayApp.tsx`)**:
   - Frameless, translucent (`#111214` at default `94%` opacity, adjustable `45%-100%`).
   - Sits in top-right corner, always on top (`floating`).
   - Supports **Compact Pill Mode** (`Ctrl+H`): shrinks to a `360x52px` pill with live signal meters and instant "Answer" button.
   - Supports **Click-Through Passthrough**: clicks pass through to whatever window is behind it.
   - Screen-share privacy: protected by Windows `SetWindowDisplayAffinity` (`WDA_EXCLUDEFROMCAPTURE`), making it completely invisible on screen recordings.

2. **Workspace Dashboard (`DashboardApp.tsx`)**:
   - Tabs: **Ollama & models**, **Context & docs**, **Audio & Whisper**, **Sessions & insights**, **Shortcuts, HUD & D:**.
   - Drag-and-drop resume/brief context loading.
   - Interactive shortcut re-binding.
   - Instant audio level testing without loading heavy speech models.

3. **Region Snip Overlay (`SnipApp.tsx`)**:
   - Freezes primary display on hotkey (`Ctrl+Shift+S`).
   - Drag to crop any area (diagrams, questions, code) and passes it directly to your Ollama Vision model.

---

## 3. Storage Invariants (D: Drive Enforcement)

All persistent state is anchored to `D:\Ninja AI\data`:
- Store JSON: `D:\Ninja AI\data\ninja-ai-store.json`
- Electron UserData: `D:\Ninja AI\data\electron-userdata`
- Whisper Model Weights: `D:\Ninja AI\data\whisper-cache`
- Local Ollama Models: `D:\Ninja AI\data\ollama-models` (`OLLAMA_MODELS`)
- Logs: `D:\Ninja AI\data\logs\ninja-ai.log`
- Python Virtualenv: `D:\Ninja AI\data\venv`
