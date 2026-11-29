# Free, Ultra-Fast & Open-Source AI Providers Guide — Ninja AI

Ninja AI now natively supports both **Ollama** and **OpenAI-Compatible cloud providers** (Groq, OpenRouter, Cerebras, Together AI, Google Gemini via proxy, or Local Ollama).

If you want **high speed (>300 tokens/sec)** and **zero billing/payment barriers** that do not hit limits during live interviews, choose from the options below.

---

## Comparison of Free & Fast AI Providers

| Provider | Inference Speed | Free Tier Limits | Setup URL | Recommended Models |
| :--- | :--- | :--- | :--- | :--- |
| **⚡ Groq Cloud** | **~300–500 tok/s** (Instant LPU) | **14,400 requests/day**, 30 req/min | [console.groq.com/keys](https://console.groq.com/keys) | `llama-3.3-70b-versatile`, `llama-3.1-8b-instant`, `deepseek-r1-distill-llama-70b` |
| **🚀 Cerebras Cloud** | **~1,800 tok/s** (World Record) | **1,000,000 free tokens/day**, 30 req/min | [cloud.cerebras.ai](https://cloud.cerebras.ai) | `llama3.1-8b`, `llama3.3-70b` |
| **🌐 OpenRouter** | ~50–120 tok/s | 20 req/min, free models catalog | [openrouter.ai/keys](https://openrouter.ai/keys) | `meta-llama/llama-3.3-70b-instruct:free`, `deepseek/deepseek-r1:free` |
| **✨ Google AI Studio** | ~150–250 tok/s | 15 req/min, **1,500 req/day**, 1M tokens/min | [aistudio.google.com](https://aistudio.google.com/app/apikey) | `gemini-2.0-flash` (multimodal native) |
| **💻 Local Ollama (D: Drive)** | Hardware-dependent (GPU/CPU) | **UNLIMITED FOREVER** ($0, zero internet) | Local install | `qwen2.5:7b`, `llama3.2`, `qwen2.5vl` |

---

## 1. Top Recommendation: Groq Cloud (Free & Ultra Fast)

Groq uses custom **Language Processing Units (LPUs)** designed specifically for deterministic tensor streaming. Responses appear almost instantaneously (typical time-to-first-token is ~150ms).

### Quick Setup (Takes 60 Seconds):
1. Go to [console.groq.com/keys](https://console.groq.com/keys) and sign in (Google or GitHub).
2. Click **Create API Key** and copy your key (starts with `gsk_...`).
3. In Ninja AI, press `Ctrl+Shift+D` to open the **Dashboard** → **Ollama & models**.
4. Click the **⚡ Groq (Free · ~500 tok/s)** preset pill:
   - **Cloud Base URL**: `https://api.groq.com/openai/v1`
   - **Cloud API Key**: Paste your `gsk_...` key.
   - **Chat Model**: `qwen/qwen3.8-27b` (or `openai/gpt-oss-20b` / `llama-3.3-70b-versatile` for text-only).
   - **Vision Model**: `qwen/qwen3.8-27b` (Groq multimodal vision).
5. Click **Test & load models** → **Save & apply settings**.

> **Why Groq never chokes in interviews**: With 14,400 free requests per day, you can ask 200 questions in an hour-long interview and consume less than 1.5% of your daily quota!

---

## 2. Second Option: Cerebras Cloud (Extreme ~1,800 tok/s)

Cerebras operates wafer-scale CS-3 engines with on-chip SRAM, generating answers at blistering speed (~1,800 tokens per second).

### Quick Setup:
1. Sign up at [cloud.cerebras.ai](https://cloud.cerebras.ai) (Free tier).
2. Generate an API key (starts with `csk-...`).
3. In Ninja AI **Dashboard**, click the **🚀 Cerebras (Free · ~1,800 tok/s)** preset pill:
   - **Cloud Base URL**: `https://api.cerebras.ai/v1`
   - **Cloud API Key**: Paste your Cerebras key.
   - **Chat Model**: `llama3.1-8b`.
4. Click **Test & load models** → **Save & apply settings**.

---

## 3. Third Option: OpenRouter Free Models

OpenRouter routes to open-source models with zero fees for models with the `:free` suffix.

### Quick Setup:
1. Sign up at [openrouter.ai/keys](https://openrouter.ai/keys) and create a free key (`sk-or-...`).
2. In Ninja AI **Dashboard**, click the **🌐 OpenRouter (Free Tier)** preset pill:
   - **Cloud Base URL**: `https://openrouter.ai/api/v1`
   - **Cloud API Key**: Paste your `sk-or-...` key.
   - **Chat Model**: `meta-llama/llama-3.3-70b-instruct:free` or `deepseek/deepseek-r1:free`.
3. Save & apply settings.

---

## 4. 100% Offline Local Ollama (Zero Internet & Zero Quotas)

If you want absolute privacy with zero third-party cloud dependence:
1. Install Ollama:
   ```powershell
   winget install Ollama.Ollama
   ```
2. Ninja AI has already pinned your storage to `D:\Ninja AI\data\ollama-models`.
3. Pull models:
   ```powershell
   ollama pull qwen2.5:7b
   ollama pull qwen2.5vl
   ```
4. In Ninja AI **Dashboard**, switch mode to **Local Ollama** (`http://127.0.0.1:11434`).
