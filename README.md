# Ninja AI

Free, local-first desktop AI copilot built with Electron, React 19, TypeScript, Tailwind CSS, and a local Python `faster-whisper` audio sidecar. Connects to **Local Ollama** (`http://127.0.0.1:11434`) or **Ollama Cloud** (`https://ollama.com`) with **100% D: drive storage** (`D:\Ninja AI\data`).

## Full Feature Set
- **Floating Overlay HUD**: Always-on-top translucent HUD with compact pill mode (`Ctrl+H`), click-through passthrough, taskbar hide, screen-capture protection, opacity control, and directional nudge (`Ctrl+Shift+Arrows`).
- **Dual Ollama Provider**: Switch seamlessly between **Local Ollama** and **Ollama Cloud** in **Dashboard → Ollama & models** with live `/api/tags` model loading, custom model tags, streaming Markdown + KaTeX + syntax-highlighted code, reasoning trace viewer, and response language selector.
- **Copilot Card & Multi-Turn Chat Modes (`Ctrl+Shift+C`)**: Flip between paginated single-card answers (`Ctrl+Left` / `Ctrl+Right`) and scrolling multi-turn chat threads.
- **Auto-Answer Mode**: Automatically triggers Ollama when a substantive final `[System]` audio question arrives, with cooldown protection.
- **Screenshot Region Snip (`Ctrl+Shift+S`)**: Drag-select any screen region (or capture full screen with `Enter`) and analyze directly with your chosen Vision model (`qwen2.5vl`, `llama3.2-vision`, `gemma3`).
- **Live Dual-Channel Transcription (`Ctrl+Shift+A`)**: Offline microphone + Windows WASAPI system loopback capture via local Python `faster-whisper` (`python/stt_sidecar.py`), with instant audio level testing (`Test audio`).
- **Local Workspace Dashboard (`Ctrl+Shift+D`)**:
  - **Resumes, Positions & Reference Docs** with drag-and-drop file upload and per-item active toggles.
  - **Sessions & Insights**: Generate structured AI session review reports (`Summary`, `Key Topics`, `Strengths`, `Gaps & Follow-ups`, `Action Items`) and export to Markdown.
  - **Customizable Global Shortcuts** (click any keycap to rebind, or reset to defaults).
  - **D: Drive Storage & Redacted Diagnostics**: All app data, Electron userData, logs, Whisper cache, Python venv, and Ollama models stay on `D:\Ninja AI\data`.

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
