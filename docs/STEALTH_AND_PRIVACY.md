# Meetings, Screen Sharing & Privacy Guide — Ninja AI

When you are presenting, collaborating, or participating in a video call on **Zoom, Microsoft Teams, Google Meet, Webex, or Discord** while sharing your camera, microphone, and full screen, Ninja AI is designed to stay completely unobtrusive, invisible to meeting participants, and preserve conversational flow.

---

## 1. Full-Screen Sharing Privacy & DWM Protection

- **Overlay Screen-Share Invisibility**:
  - Ninja AI invokes Electron's native `overlayWin.setContentProtection(true)` API.
  - On Windows 10/11 Desktop Window Manager (DWM), this sets the OS window display affinity to exclude the floating HUD from standard screen-capture APIs (DXGI / WGC / GDI capture used by Google Meet, Zoom, Teams, OBS, and Snipping Tool).
  - You see the transparent HUD overlaid on your screen; other meeting participants see only your underlying wallpaper or applications.
- **Frameless Layered Dashboard Protection (Zero Black Box Artifacts)**:
  - Standard opaque framed windows on Windows 10 render as a **solid pitch-black rectangle** under `WDA_EXCLUDEFROMCAPTURE` during DXGI/WebRTC screen capture.
  - To prevent this, Ninja AI renders `dashboardWin` as a **frameless, transparent layered window** (`frame: false`, `transparent: true`, `backgroundColor: '#00000000'`, and `setOpacity(0.99)` when protected)—matching `overlayWin`. When **Dashboard screen-share privacy protection** is enabled, Windows DWM excludes the dashboard transparently just like the overlay, and during screen snips `dashboardWin` is hidden before capture and restored after.
- **Windows Taskbar Stealth (Zero Running App Icons)**:
  - In Windows, top-level unowned windows can receive a taskbar button upon activation even when `skipTaskbar: true` is requested.
  - Ninja AI anchors all windows to an invisible, zero-dimension Win32 owner window (`parent: getHiddenOwner()`). Under Windows Shell rules, **owned windows are 100% exempt from the taskbar running applications bar**.
- **Resident System Tray Daemon**:
  - Ninja AI runs quietly in the system tray notification area (`setupTray()`). Hovering shows the tooltip `"Ninja AI"`. Left-click restores and focuses the overlay HUD; double-click opens the workspace dashboard; right-click opens the management menu.

---

## 2. In-Overlay Stealth Region Cropper

- **The Screen-Share Freeze Problem**:
  - Traditional snip tools create a full-screen transparent `BrowserWindow` displaying a frozen static desktop snapshot. Because this window covers the entire desktop, WebRTC screen capture in Google Meet broadcasts the static image (freezing the screen share for attendees) and broadcasts the user's selection box.
- **Ninja AI's Solution**:
  - Desktop capture is acquired in $80\text{ms}$ without creating any desktop-covering window.
  - The cropping UI ([`ImageCropperModal.tsx`](../src/renderer/components/ImageCropperModal.tsx)) is rendered **entirely inside the already-protected floating overlay HUD**.
  - Meeting participants never see the selection rectangle, cropped area, or any screen freeze.
  - Press <kbd>Enter</kbd> to confirm the crop and attach it to the prompt composer, or <kbd>Esc</kbd> to cancel.

---

## 3. Hands-Free & Parked Mouse Strategy (Suspicious Cursor Prevention)

- **The Problem**: Frequently moving your mouse to empty areas of the screen to click on the invisible HUD can appear suspicious to interviewers or meeting attendees.
- **Best Practice Protocol**:
  1. **Park the Mouse**: Before screen sharing, place your mouse cursor over an innocent area (e.g., a line of code or a slide) and leave your hands on the keyboard.
  2. **Auto-Answer Mode**: In Dashboard or HUD, keep **Auto-Answer** enabled. When the speaker finishes asking a question and pauses for $>1.5\text{s}$, Ninja AI detects the pause via energy-based VAD and automatically synthesizes the answer without manual intervention.
  3. **Operate Exclusively by Keyboard**:
     - <kbd>Ctrl</kbd> + <kbd>Enter</kbd>: Manual trigger or retry answer.
     - <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd>: Stealth screen snip.
     - <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>I</kbd>: Focus the prompt box without moving the mouse.
     - <kbd>Ctrl</kbd> + <kbd>←</kbd> / <kbd>→</kbd>: Browse previous/next answers.
     - <kbd>Ctrl</kbd> + <kbd>\</kbd>: Toggle HUD visibility.

---

## 4. Camera & On-Screen Ergonomics

- Drag the floating HUD by its top bar near the top-center of your display (close to your physical webcam) or nudge it precisely with `Ctrl+Shift+Arrows`.
- Adjust **Overlay opacity** (`45%`–`100%`) in **Dashboard → Shortcuts, HUD & D:** so background slides or code remain readable behind the panel.
- Press `Ctrl+H` to collapse the HUD into an ultra-compact `360×52px` **Pill Mode** showing live audio status and a one-click answer button.

---

## 5. Simultaneous Audio Without Mic / Speaker Interference

- Ninja AI does **not** install virtual audio cables or modify your default communication devices.
- Its local Python sidecar ([`python/stt_sidecar.py`](../python/stt_sidecar.py)) reads:
  1. **System Loopback (`PyAudioWPatch` WASAPI)**: Passively taps whatever audio plays through your speakers/headphones (the other participants in the call) without altering playback.
  2. **Microphone**: Passively taps your microphone alongside your video call app in shared WASAPI mode.
- Both streams are transcribed in real time (Groq Cloud Whisper in ~312ms when online; local `faster-whisper` on `D:\Ninja AI\data` offline).
- Audio initialization is serialized to eliminate device collision errors between mic and system loopback endpoints.
