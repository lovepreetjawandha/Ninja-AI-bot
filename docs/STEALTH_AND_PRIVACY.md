# Meetings, Screen Sharing & Privacy Guide — Ninja AI

When you are presenting, collaborating, or participating in a video call on **Zoom, Microsoft Teams, Google Meet, Webex, or Discord** while sharing your camera, microphone, and full screen, Ninja AI is designed to stay unobtrusive and keep your personal notes and live transcripts private.

---

## 1. Full-Screen Sharing Privacy (`contentProtection`)

- Ninja AI uses Electron's native `BrowserWindow.setContentProtection(true)` API.
- On Windows 10/11, this calls `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)` so Desktop Window Manager (DWM) excludes the protected window from standard screen-capture APIs (DXGI / WGC / GDI capture used by Zoom, Teams, Meet, OBS, and Snipping Tool).
- **Independent controls** in **Dashboard → Shortcuts, HUD & D:**:
  - **Overlay screen-share privacy protection**: Hides the floating HUD from screen shares and recordings.
  - **Dashboard screen-share privacy protection**: Independently hides the Workspace Dashboard window from screen shares.
  - **Hide app icon from taskbar**: Uses `setSkipTaskbar(true)` so Ninja AI stays tucked in the system tray rather than cluttering your shared taskbar.
- **Important practical note**:
  - Always test once in a private call or OBS preview before an important presentation. Certain hardware capture cards or specialized OS accessibility/remote-desktop tools capture the raw compositor framebuffer and may behave differently from standard application screen sharing.

---

## 2. Camera & On-Screen Ergonomics

- Drag the floating HUD by its top bar near the top-center of your display (close to your webcam) or nudge it precisely with `Ctrl+Shift+Arrows`.
- Adjust **Overlay opacity** (`45%`–`100%`) in **Dashboard → Shortcuts, HUD & D:** so background slides or code remain readable behind the panel.
- Press `Ctrl+H` to collapse the HUD into a `360×52px` **Compact Pill** showing only your live audio status dot, signal bars, and a one-click **Answer** button.

---

## 3. Simultaneous Audio Without Mic / Speaker Interference

- Ninja AI does **not** install virtual audio cables or modify your default communication devices.
- Its local Python sidecar ([`python/stt_sidecar.py`](../python/stt_sidecar.py)) reads:
  1. **System Loopback (`PyAudioWPatch` WASAPI)**: Passively taps whatever audio plays through your speakers/headphones (the other participants in the call) without altering playback.
  2. **Microphone**: Passively taps your microphone alongside your video call app in shared WASAPI mode.
- Both streams are transcribed **100% offline** via local `faster-whisper` on `D:\Ninja AI\data`, so no raw audio is sent to third-party speech-to-text clouds.
- Use **Dashboard → Audio & Whisper → Test audio** before joining a call to verify both the System Loopback and Microphone level bars respond cleanly.

---

## 4. Working Smoothly Without Window Disruption

- **Global shortcuts** (`Ctrl+Enter`, `Ctrl+Shift+S`, `Ctrl+Shift+A`, `Ctrl+Shift+C`, `Ctrl+H`, `Ctrl+\`) work system-wide while your slides, editor, or browser stay in focus.
- **Mouse Passthrough**: Enable click-through mode from the HUD header (mouse icon) or Dashboard when you want to read the HUD while clicking/scrolling directly through it into the window underneath.
- **Auto-Answer Mode**: Toggle `Auto` in the HUD header to automatically synthesize answers when a new substantive `[System]` transcript arrives (with a configurable cooldown so responses stay calm and relevant).
