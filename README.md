# Ninja AI 🥷⚡

> **High-Performance, Stealth Desktop AI Copilot for Live Meetings, Technical Interviews & Multimodal Screen Analysis**  
> Powered by **Groq Cloud Ultra-Low Latency Engine**, **Local Ollama**, **Dual-Channel WASAPI Audio Transcription**, and **Chromium OS Sandboxing**.  
> **100% Confined to D: Drive** (`D:\Ninja AI\data`).

---

## 1. Overview & Core Philosophy

**Ninja AI** is an ultra-fast, local-first desktop copilot engineered for software engineers, engineering managers, and technical professionals who need real-time answers and insights during live meetings, interviews, and code reviews without waiting or losing conversational flow.

Unlike web-based chatbots that require tab switching and manual prompt copying, Ninja AI lives as an invisible, floating HUD overlay directly on your screen with hardware-accelerated screen snips, dual-channel audio capture, and sub-second inference.

```mermaid
flowchart TD
    subgraph HostSystem["Host Operating System (Windows 11 / D: Drive Invariant)"]
        subgraph ElectronMain["Electron Main Process (Node.js 22 Runtime)"]
            Store["LocalStoreManager\n(D:/Ninja AI/data/ninja-ai-store.json)"]
            Logger["DiagnosticLogger\n(D:/Ninja AI/data/logs)"]
            DocParser["Universal DocParser\n(PDF, DOCX, DOC, RTF, TXT, MD)"]
            SidecarMgr["SttSidecarManager\n(ChildProcess stdio pipe)"]
        end

        subgraph PreloadBridge["Isolated Preload Bridge (contextBridge)"]
            API["window.ninjaApi\n(Strictly Typed IPC Gateway)"]
        end

        subgraph SandboxedRenderers["Chromium Sandboxed Renderers (React 19 + Vite 6 + Tailwind)"]
            Overlay["Overlay HUD\n(Pill / Chat / Copilot Card)"]
            Dashboard["Workspace Dashboard\n(Sessions / Settings / Docs)"]
            Snip["Screen Snip Tool\n(Multi-Monitor Region Selector)"]
        end

        subgraph PythonSubprocess["Python 3 Audio Sidecar (Unprivileged Subprocess)"]
            WASAPI["PyAudioWPatch\n(System Loopback + Microphone)"]
            VAD["Energy VAD + Silence Hangover\n(16kHz Mono Resampler)"]
            Whisper["Groq Whisper Cloud (312ms)\nLocal faster-whisper (Offline)"]
        end

        subgraph CloudAndLocalEngines["Inference Providers"]
            Groq["Groq Cloud API\n(95ms TTFT · 709 tok/s)"]
            Ollama["Local Ollama Server\n(http://127.0.0.1:11434)"]
        end
    end

    SandboxedRenderers -->|"contextIsolation: true · sandbox: true"| PreloadBridge
    PreloadBridge -->|"IPC Handle (Validated Payload)"| ElectronMain
    ElectronMain <-->|"NDJSON stdio (Escaped JSON lines)"| PythonSubprocess
    ElectronMain -->|"Streaming SSE / REST"| CloudAndLocalEngines
```

---

## 2. Key Capabilities & Real-World Invariants

### ⚡ Sub-Second Live Meeting Latency
* **Live Benchmarked**: Delivers **95ms Time-To-First-Token (TTFT)** and **0.21s total response latency** at **~709 tokens/sec** using `qwen/qwen3.8-27b` on Groq Cloud.
* **Instant Answers**: Live transcript questions are detected and answered before typical human interview pauses end.
* **Rate Limits Verified**: 1,000 requests/day, 8,000 tokens/minute with 134ms bucket replenishment.

### 🔄 Runtime Model Switching
* **Zero-Restart Swapping**: Interactive dropdown selector on both the **Overlay HUD** and **Workspace Dashboard**.
* **Synchronized State**: Selecting any model immediately propagates across the application via `store:update-settings` $\rightarrow$ `store:changed`.
* **Preset Catalog**:
  - `qwen/qwen3.8-27b` — ⚡ *Ultra-Fast · Live Meetings & Vision (95ms TTFT)*
  - `openai/gpt-oss-20b` — 🚀 *High Throughput (~1,339 tok/s · Text)*
  - `openai/gpt-oss-120b` — 🧠 *Deep Reasoning & System Design*
  - `llama-3.3-70b-versatile` — *Versatile 70B Reasoning*
  - `llama-3.1-8b-instant` — *Ultra-lightweight Groq Instant*
  - Local Ollama models (`qwen2.5:7b`, `llama3.2`, `deepseek-r1`)

### 🖼️ Multiple Image & Multimodal Vision
* **Multiple Image Attachments**: Add multiple screenshots or diagram files to your chat simultaneously via:
  1. **Clipboard Paste (`Ctrl+V`)**: Paste screenshots directly into the prompt box.
  2. **File Picker (📎 Paperclip)**: Select multiple `PNG`, `JPG`, `WebP` files from disk.
  3. **Screen Snip (📷 / `Ctrl+Shift+S`)**: Snip multiple regions to accumulate them into the queue.
* **Thumbnail Carousel**: Displays numbered `#1`, `#2`, `#3` badges with individual `(x)` deletion and "Clear all" actions.
* **Vision Auto-Routing**: Automatically routes to the vision model (`qwen/qwen3.8-27b` on Groq or local Ollama vision model) whenever images are attached. Supports explicit prompt directions (*"Compare architecture in Image #1 with the code in Image #2"*).

### 🎙️ Dual-Channel Audio Transcription (WASAPI Loopback)
* **Simultaneous Audio Capture**: Captures meeting interviewers/attendees via Windows WASAPI loopback without virtual audio cables, while simultaneously recording your microphone.
* **Hybrid Cloud/Local STT**: Transcribes audio in **~312ms** using Groq Cloud Whisper (`whisper-large-v3-turbo`) when online; automatically falls back to local `faster-whisper` when offline.
* **VAD Filtering**: Energy-based Voice Activity Detection eliminates background noise and transient keyboard clicks.

### 🛡️ Stealth & Screen Sharing Protection
* **Screen-Share Invisibility**: Electron content protection (`SetWindowDisplayAffinity`) is enforced on the floating HUD overlay, keeping it invisible to Zoom, Microsoft Teams, Google Meet, and WebRTC capturers without black-box artifacts.
* **In-Overlay Stealth Cropper**: Replaced desktop-covering snip windows with an in-overlay crop modal. Captures the screen in 80ms without covering the desktop, ensuring Google Meet screen shares never freeze and no selection boxes are ever visible to other participants.
* **Windows Taskbar Stealth**: Uses a Win32 owned-window hierarchy (`parent: getHiddenOwner()`) ensuring Ninja AI windows never display an application icon in the Windows taskbar running apps bar.
* **System Tray Daemon**: Stays resident in the Windows system tray notification area with hover tooltip (`"Ninja AI"`), single-click to bring HUD to front, double-click to open workspace dashboard, and a right-click management menu.
* **Mouse Passthrough & Hands-Free Auto-Answer**: Supports click-through mode and hands-free auto-answer upon speaker silence pauses, allowing the user to park their mouse and eliminate pointer motion.

### 📄 Universal Context Ingestion
* **Document Formats**: Imports resumes, job descriptions, coding standards, and notes from `PDF` (pypdf), `DOCX` (mammoth), `DOC` (binary/UTF-16 fallback), `RTF` (stripRtf), and `TXT/MD`.
* **Security Scoping**: Enforces a strict 20MB buffer limit, filename sanitization (`/[^a-zA-Z0-9._\- ]/g`), and dynamic temporary directory cleanup.

### 💾 100% D: Drive Storage Guarantee
* All application configurations, chat histories, diagnostic logs, Python virtual environments, pip packages, and Whisper weights stay strictly on **D: Drive** (`D:\Ninja AI\data`). Zero space is consumed on the C: drive.

---

## 3. Live Benchmark & Latency Measurements

*Measurements performed on Windows 11 using live Groq Cloud endpoints over TLS:*

| Model / Endpoint | TTFT (Time-To-First-Token) | Total Response Duration | Measured Output Speed | Primary Use Case |
| :--- | :--- | :--- | :--- | :--- |
| **`qwen/qwen3.8-27b`** | **95 ms** | **212 ms (0.21s)** | **~709 tokens/sec** | **Live Meetings, Technical Q&A & Vision** |
| **`openai/gpt-oss-20b`** | **651 ms** | **707 ms (0.71s)** | **~1,339 tokens/sec** | **High-Throughput Text Analysis** |
| **`openai/gpt-oss-120b`** | **892 ms** | **1.02 s** | **~597 tokens/sec** | **System Architecture & Hard LeetCode** |
| **`whisper-large-v3-turbo`**| — | **312 ms** | Real-time audio | **Dual-Channel Meeting Transcription** |

---

## 4. Security, Hardening & Audit Verification

Ninja AI has been audited and hardened according to enterprise defensive standards ([docs/SECURITY_AND_VULNERABILITY_AUDIT.md](docs/SECURITY_AND_VULNERABILITY_AUDIT.md)):

* **Chromium OS Sandbox**: `sandbox: true` enforced on all windows (`overlay`, `dashboard`).
* **Context Isolation & Node Separation**: `contextIsolation: true`, `nodeIntegration: false`. No raw Node globals or `ipcRenderer` exposed to renderers.
* **Screen Sharing Privacy & DWM Protection**: Both the floating overlay HUD and the Workspace Dashboard use frameless, transparent layered windows (`frame: false`, `transparent: true`, `backgroundColor: '#00000000'`). When content protection is enabled (`WDA_EXCLUDEFROMCAPTURE`), Windows DWM excludes them transparently during Google Meet/Zoom screen sharing without painting solid black rectangles.
* **In-Overlay Stealth Cropper**: Screen region cropping is performed inside the protected overlay HUD rather than via a desktop-covering window, preventing screen sharing freezes and visible crop rectangles.
* **Taskbar Stealth**: Win32 owned-window hierarchy (`parent: getHiddenOwner()`) prevents Ninja AI from ever appearing in the Windows running applications taskbar, while a resident System Tray icon provides hover discovery and window management.
* **API Rate-Limit (429) Resilience**: Automatic exponential jittered backoff respecting `retry-after` headers while preserving turn history.
* **Navigation & Link Protection**: Local `file:///` path traversal strictly blocked; renderer locked to bundled `index.html`. External URLs are validated with `new URL()` to allow only `http:` / `https:`.
* **Webview Lockdown**: `<webview>` tags denied via `contents.on('will-attach-webview', (e) => e.preventDefault())`.
* **Content Security Policy (CSP)**: `default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; connect-src 'self' ...`.
* **Zero Secret Leakage**: Diagnostic export bundles automatically redact Groq (`gsk_`), OpenRouter (`sk-or-`), Anthropic (`sk-ant-`), OpenAI (`sk-`), HuggingFace, GitHub tokens, and basic auth URLs.

---

## 5. Keyboard Shortcuts

All global shortcuts can be viewed and interactively rebound in **Dashboard → Shortcuts, HUD & D:**.

| Shortcut | Action | Description |
| :--- | :--- | :--- |
| `Ctrl + Enter` | **Answer / Generate** | Submits current prompt or generates an answer for the latest speech. |
| `Ctrl + Shift + S` | **Screen Snip** | Opens the in-overlay stealth cropper to capture and attach a screen region. |
| `Ctrl + Shift + A` | **Toggle Audio (Mic)** | Starts or stops live microphone dual-channel Whisper transcription. |
| `Ctrl + Shift + M` | **Toggle Audio (System)** | Starts or stops system loopback (other meeting speaker) transcription. |
| `Ctrl + Shift + C` | **Chat / Copilot Mode** | Switch between single-card Copilot HUD and continuous multi-turn chat. |
| `Ctrl + Shift + D` | **Workspace Dashboard**| Opens or hides the full Workspace Dashboard window. |
| `Ctrl + \` | **Show / Hide Overlay** | Instantly hides or reveals the floating HUD overlay. |
| `Ctrl + H` | **Minimize to Pill** | Collapses HUD into an unobtrusive $52\text{px}$ floating status pill. |
| `Ctrl + Shift + I` | **Focus Prompt Input** | Places typing focus directly into the prompt box without touching the mouse. |
| `Ctrl + Left` / `Right`| **Previous / Next Answer** | Navigates back and forth through conversation Q&A history. |
| `Ctrl + Shift + Arrows` | **Nudge Position** | Moves the floating overlay around your screen in $40\text{px}$ increments. |
| `Enter` *(in cropper)* | **Confirm Crop** | Confirms the cropped selection and attaches it to the prompt. |
| `Esc` *(in cropper)* | **Cancel Crop** | Closes the screen crop modal without attaching an image. |
| `Shift + Enter` | **Prompt Line Break** | Inserts a new line in the prompt composer without submitting. |
| `Ctrl + V` | **Paste Screenshot** | Paste an image from your clipboard directly into the prompt composer. |

---

## 6. Quick Start & Installation

### Prerequisites
* Windows 10/11 (x64)
* Node.js 20+ or 22+
* Python 3.10+ installed (e.g. `D:\python.exe` or on PATH)

### Installation Steps

```powershell
# 1. Clone or navigate to the repository on D: drive
cd "D:\Ninja AI"

# 2. Configure environment variables for D: drive storage & optional .env API key
powershell -ExecutionPolicy Bypass -File .\scripts\setup-d-drive.ps1
Copy-Item .env.example .env   # Optional: set GROQ_API_KEY so Ninja AI never loses your key

# 3. Install Node.js dependencies
npm.cmd install

# 4. Set up Python virtual environment on D: drive & install audio sidecar dependencies
python -m venv .\data\venv
.\data\venv\Scripts\python.exe -m pip install -r .\python\requirements.txt

# 5. Build and launch Ninja AI
npm.cmd start
```

---

## 7. Verification & Test Suite

Ninja AI includes a comprehensive 5-layer test suite covering unit tests, edge cases, audio DSP, stress testing, and sandboxed Electron window mounting:

```powershell
# Run all 77 Vitest unit, prompt builder, rate-limit, env, and edge-case tests (10 test files)
npm.cmd test

# Run the 23-point defensive penetration, ReDoS, and state mutation stress suite
npm.cmd run test:stress

# Run all 14 Python audio normalization, resampling, env, and VAD tests
npm.cmd run test:python

# Run Electron sandboxed window route smoke tests
npm.cmd run test:smoke

# Run strict TypeScript compilation check (0 errors required)
npm.cmd run typecheck

# Compile production Vite renderer bundle and Electron main/preload binaries
npm.cmd run build
```

---

## 8. Repository Structure

```
D:\Ninja AI
├── data/                       # 100% persisted state, models, logs (git-ignored)
│   ├── ninja-ai-store.json     # Persisted sessions, settings, and documents
│   ├── logs/                   # Diagnostic logs
│   ├── whisper-cache/          # Offline faster-whisper model weights
│   └── venv/                   # Isolated Python virtual environment
├── python/                     # Python Audio Sidecar
│   ├── stt_sidecar.py          # WASAPI loopback + mic capture + VAD + Whisper
│   ├── doc_extractor.py        # PDF and legacy DOC extraction service
│   ├── requirements.txt        # PyAudioWPatch, faster-whisper, pypdf, docx
│   ├── test_stt_sidecar.py     # Sidecar audio and protocol unit tests
│   └── test_edge_cases_and_stress.py # 1,000,000-sample audio & VAD stress tests
├── scripts/
│   ├── build-electron.mjs      # Fast esbuild bundler for main & preload
│   ├── pentest-and-stress.cjs  # Defensive penetration and ReDoS test harness
│   └── smoke-test.cjs          # Headless Electron sandboxed route smoke tester
├── src/
│   ├── main/                   # Electron Main Process (privileged)
│   │   ├── index.ts            # Window lifecycle, sandboxing, IPC handlers
│   │   ├── docParser.ts        # Mammoth & pypdf document ingestion
│   │   ├── sidecar.ts          # Python subprocess lifecycle manager
│   │   └── screenshot.ts       # Primary display screen capture
│   ├── preload/                # Isolated Preload Script
│   │   └── index.ts            # contextBridge typed window.ninjaApi
│   ├── renderer/               # Sandboxed React 19 Application
│   │   ├── components/         # OverlayApp, DashboardApp, SnipOverlayApp, MarkdownView
│   │   └── store/              # Zustand app state and IPC subscription
│   └── shared/                 # Shared TypeScript Logic
│       ├── __tests__/          # Vitest test suites (77 tests across 10 files)
│       ├── env.ts              # Dependency-free .env parser & key upserter
│       ├── ollama.ts           # Groq Cloud & local Ollama streaming client
│       ├── promptBuilder.ts    # Multimodal image and transcript prompt assembler
│       ├── diagnostics.ts      # Multi-vendor secret token redactor
│       ├── storage.ts          # State mutations and document storage
│       └── types.ts            # Core data types and IPC contracts
├── .env.example                # Template for local GROQ_API_KEY configuration
├── index.html                  # Sandboxed HTML entry with hardened CSP
├── package.json                # Scripts and dependencies
└── README.md                   # Complete architectural and operational documentation
```

---

## 9. License

Private & Proprietary. Built with open-source runtimes for personal and enterprise productivity.
