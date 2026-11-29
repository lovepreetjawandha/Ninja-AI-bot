# Stealth Dashboard, Groq Auth & Audio STT Reliability — Design

## Intent & Why
Resolve three blocking runtime issues in Ninja AI:
1. **Dashboard visible in meeting screen shares:** `dashboardWin` ignored `hideDashboardFromScreenCapture` because `setContentProtection(false)` was hardcoded in `src/main/index.ts`.
2. **Chat completion 401 Unauthorized:** `ninja-ai-store.json` lost `cloudApiKey` and pointed at `https://ollama.com` while using Groq models (`qwen/qwen3.8-27b`), and the app neither persisted/loaded `.env` nor surfaced actionable 401 guidance.
3. **Overlay Audio button failing to activate:** Without a Groq key, `stt_sidecar.py` loaded local `faster-whisper` (`ctranslate2 4.9.0`), which crashed with `0xC0000005` against Windows `msvcp140.dll 14.26.28720.3` (< 14.40), and `SttSidecarManager` swallowed non-zero crash codes silently.

## Approaches Considered
- **Option A (Chosen):** Upgrade Windows VC++ 2015–2022 Redistributable (`>= 14.40`) for offline `faster-whisper` stability, configure `.env` + store persistence for `GROQ_API_KEY`, honor `hideDashboardFromScreenCapture` via `setContentProtection`, guard missing/401 cloud auth in `ollama.ts` + `OverlayApp.tsx`, and surface sidecar crashes + provider-aware Groq Whisper routing.
- **Option B:** Cloud-only Groq Whisper without upgrading VC++ Redistributable (rejected because offline `faster-whisper` remains broken).

## Plan Summary
1. Add `.env` loader (`src/main/env.ts`) and env-backed `GROQ_API_KEY` hydration in `src/shared/storage.ts` + `LocalStoreManager` + `python/stt_sidecar.py`.
2. Update `src/main/index.ts` and `src/renderer/components/DashboardApp.tsx` so `dashboardWin` uses a frameless transparent layered window (`frame: false`, `transparent: true`, `backgroundColor: '#00000000'`, `setOpacity(0.99)` when protected) honoring `hideDashboardFromScreenCapture` via `applyDashboardContentProtection`—matching `overlayWin` so Windows DWM excludes it transparently instead of painting a black box—and sync `.env` / store settings.
3. Update `src/shared/ollama.ts` and `src/renderer/components/OverlayApp.tsx` for pre-flight missing-key checks, clear 401 diagnostics, and an Open Settings action.
4. Update `src/main/sidecar.ts` and `python/stt_sidecar.py` to emit visible errors on abnormal exit codes and only route to Groq Whisper when a Groq key/endpoint is active.
5. Verify with Vitest (`npm.cmd test`), Python unittest (`test_*.py`), TypeScript (`tsc --noEmit`), build, and live Groq + `faster-whisper` checks.
