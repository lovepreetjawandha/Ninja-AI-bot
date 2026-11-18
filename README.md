# Ninja AI

Free, local-first desktop AI copilot built with Electron, React 19, TypeScript, Tailwind CSS, and a local Python `faster-whisper` audio sidecar. Connects to **Ollama Cloud** (`https://ollama.com`) or **Local Ollama** (`http://127.0.0.1:11434`) with **100% D: drive storage** (`D:\Ninja AI\data`).

## Documentation
- [Architecture Overview](docs/ARCHITECTURE.md) — System topology, window layers, IPC bridge, and D: drive storage invariants
- [Ollama Cloud & Local Setup](docs/OLLAMA_CLOUD_AND_LOCAL.md) — Cloud vs 100% free Local Ollama configuration, recommended Chat & Vision models, and API key hygiene
- [Audio Capture & Offline Whisper](docs/AUDIO_AND_WHISPER.md) — Dual-channel Microphone + Windows WASAPI Loopback pipeline, VAD, and model sizing
- [Meetings, Screen Sharing & Privacy](docs/STEALTH_AND_PRIVACY.md) — Screen-capture protection (`SetWindowDisplayAffinity`), audio isolation, camera ergonomics, and passthrough mode
- [Shortcuts & User Guide](docs/SHORTCUTS_AND_USER_GUIDE.md) — Global hotkeys table and step-by-step live copilot, screenshot vision, and session insight workflows

## Quick Start (D: Drive Storage)

```powershell
# 1. Configure D: drive environment variables for Ninja AI, Whisper, and Ollama models
powershell -ExecutionPolicy Bypass -File .\scripts\setup-d-drive.ps1

# 2. Install Node dependencies
npm install

# 3. Create D: drive Python venv & install local Whisper + WASAPI loopback audio
python -m venv .\data\venv
.\data\venv\Scripts\python.exe -m pip install -r .\python\requirements.txt

# 4. Build & launch Ninja AI
npm start
```

## Verification & Tests

```powershell
npm run typecheck         # Strict TypeScript check
npm test                  # Vitest unit tests (Ollama, prompt builder, auto-answer, diagnostics, store, shortcuts, STT protocol)
npm run test:python       # Python VAD / audio normalization / NDJSON protocol unit tests
npm run build             # Production Vite renderer + esbuild main/preload build
```
