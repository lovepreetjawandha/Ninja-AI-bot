# Ollama Cloud & Local Setup Guide — Ninja AI

Ninja AI natively supports both **Ollama Cloud** (`https://ollama.com`) and **Local Ollama** (`http://127.0.0.1:11434`), switchable anytime in **Dashboard → Ollama & models**.

---

## 1. Ollama Cloud (`https://ollama.com`)

1. Sign in at `https://ollama.com/settings/keys` and generate an API key.
2. Open Ninja AI **Dashboard** (`Ctrl+Shift+D`) → **Ollama & models**.
3. Select **Ollama Cloud**, keep Base URL as `https://ollama.com`, and paste your API key.
   - Your key is stored **locally only** in `D:\Ninja AI\data\ninja-ai-store.json` (excluded from Git via `.gitignore` and redacted in diagnostic exports).
4. Click **Test & load models** to query `GET https://ollama.com/api/tags` and populate the model selector.

### Recommended Ollama Cloud Models (Live Catalog)
| Role | Recommended Model | Notes |
| :--- | :--- | :--- |
| **Fast Chat & Live Q&A** | `deepseek-v4.1-flash` or `glm-5.3-flash` | Low latency for real-time meeting/copilot streaming |
| **Deep Coding & Architecture** | `kimi-k2.7-code` or `gpt-oss:120b` | Strong multi-file reasoning and algorithm explanations |
| **Vision (Screenshot Snip)** | `gemma4:31b` | Multimodal image + text analysis for screen captures |

> **Note on Ollama Cloud Billing (`HTTP 402`)**: While `GET /api/tags` succeeds immediately on a free Ollama account, `POST /api/chat` on `ollama.com` requires active Ollama Cloud usage credits or a plan (`HTTP 402` is returned when credits are `$0`). If you want **100% free unlimited inference with zero credits**, use **Local Ollama** below!

---

## 2. 100% Free Local Ollama (Stored on D: Drive)

Running Ollama locally costs **$0 forever**, works offline, and keeps all prompts/screenshots on your machine.

### Step 1 — Pin Model Storage to D: Drive
Run the included setup script so multi-GB model weights never touch `C:`:
```powershell
powershell -ExecutionPolicy Bypass -File "D:\Ninja AI\scripts\setup-d-drive.ps1"
```
This sets `OLLAMA_MODELS=D:\Ninja AI\data\ollama-models`.

### Step 2 — Install Local Ollama & Pull Models
```powershell
winget install Ollama.Ollama
```
Open a new terminal (so `OLLAMA_MODELS` takes effect) and pull a fast Chat model and Vision model:
```powershell
# Fast Chat & Coding model (~4.9 GB on D: drive)
ollama pull qwen2.5:7b

# Lightweight Chat fallback (~2.0 GB on D: drive)
ollama pull llama3.2

# Multimodal Vision model for Screenshot Snip (~4.7 GB on D: drive)
ollama pull qwen2.5vl
```

### Step 3 — Switch Ninja AI to Local Mode
1. Open **Dashboard → Ollama & models**.
2. Click **Local Ollama** (`http://127.0.0.1:11434`).
3. Click **Test & load models** and choose your pulled Chat and Vision models.

---

## 3. Security & Key Hygiene
- Never paste API keys into `.md` files, source code, or public repositories.
- If a key is ever exposed, revoke and recreate it at `https://ollama.com/settings/keys`.
- Ninja AI validates all Ollama Base URLs to strictly allow `http://` or `https://` only.
