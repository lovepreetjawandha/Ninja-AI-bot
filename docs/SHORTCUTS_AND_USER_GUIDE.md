# Shortcuts & User Guide — Ninja AI

## 1. Global Keyboard Shortcuts

All global shortcuts work system-wide from any application. Click any keycap in **Dashboard → Shortcuts, HUD & D:** to rebind it, or click **Reset shortcuts** to restore defaults.

| Action | Default Shortcut (Windows) | Behavior |
| :--- | :--- | :--- |
| **Generate answer** | `Ctrl+Enter` | Answers your typed prompt, attached screenshot, or latest live transcript |
| **Capture screen region** | `Ctrl+Shift+S` | Opens the stealth in-overlay cropper to drag-select any screen region |
| **Confirm & attach crop** | `Enter` *(in cropper)* | Confirms the cropped selection and attaches it to the prompt composer |
| **Cancel crop** | `Esc` *(in cropper)* | Closes the screen crop modal without attaching an image |
| **Prompt line break** | `Shift+Enter` | Inserts a new line in the prompt composer without submitting |
| **Toggle live audio** | `Ctrl+Shift+A` | Starts or stops local dual-channel Whisper transcription |
| **Toggle system loopback** | `Ctrl+Shift+M` | Mutes/unmutes incoming speaker capture while keeping mic active |
| **Toggle Copilot / Chat mode** | `Ctrl+Shift+C` | Switches between paginated single-card Q&A and scrolling multi-turn chat |
| **Show / hide overlay** | `Ctrl+\` | Instantly hides or restores the floating HUD overlay |
| **Minimize to pill** | `Ctrl+H` | Collapses HUD to a compact `360×52px` top bar pill |
| **Open workspace dashboard** | `Ctrl+Shift+D` | Opens or hides the full Workspace Dashboard |
| **Previous / Next answer** | `Ctrl+Left` / `Ctrl+Right` | Navigates through Q&A history in Copilot Card mode |
| **Focus prompt input** | `Ctrl+Shift+I` | Shows HUD and focuses the bottom prompt composer |
| **Nudge overlay position** | `Ctrl+Shift+Arrows` | Moves the floating HUD smoothly by `40px` increments |

---

## 2. Core Workflows

### A. Live Meeting / Call Copilot
1. Open **Dashboard → Context & docs** and add or drag-and-drop your resume, project notes, or meeting agenda (`.md` / `.txt`), keeping them toggled **Active**.
2. Open **Dashboard → Audio & Whisper**, click **Test audio** to verify Mic + System Loopback meters, then stop test.
3. Return to the HUD and press `Ctrl+Shift+A` (or click **Audio**) to begin offline dual-channel transcription.
4. Either:
   - Press `Ctrl+Enter` whenever you want a crisp answer to the latest `[System]` question, **or**
   - Enable **Auto** in the HUD header to generate answers automatically on new `[System]` utterances.

### B. Visual Problem / Diagram / Code Analysis
1. Press `Ctrl+Shift+S` (or click the camera icon in the HUD).
2. Drag a rectangle around the code, diagram, slide, or chart (or press `Enter` for the full screen).
3. The cropped thumbnail attaches to your prompt composer and automatically routes to your configured **Vision model** (`gemma4:31b` on Cloud or `qwen2.5vl` on Local).
4. Press `Enter` (with or without a custom question) to stream the analysis.

### C. Post-Session Review & Insights
1. Open **Dashboard → Sessions & insights**.
2. Click **Generate insights** to have Ollama synthesize a structured Markdown report (`Summary`, `Key Topics & Questions`, `Strengths`, `Gaps & Follow-ups`, `Action Items`).
3. Click **Export MD** to save the complete transcript, Q&A turns, and insights report to `D:\Ninja AI\data\`.
