# Audio Capture & Offline `faster-whisper` Guide — Ninja AI

Ninja AI transcribes both **your microphone (`YOU`)** and **system speaker output (`SYS`)** locally and offline using a dedicated Python sidecar ([`python/stt_sidecar.py`](../python/stt_sidecar.py)).

---

## 1. How the Pipeline Works

1. **Dual-Channel Capture (`PyAudioWPatch`)**:
   - Opens two independent Windows WASAPI capture threads:
     - `mic`: Your default or selected microphone input.
     - `system`: Windows WASAPI loopback of your default or selected speaker/headset output.
   - Resamples arbitrary device sample rates (e.g. `48 kHz` stereo) into `16 kHz` mono float32 PCM (`normalize_audio_to_16k_mono`).
2. **Voice Activity Detection (`VadSegmenter`)**:
   - Tracks real-time RMS amplitude (`level` events emitted every ~90ms for the HUD signal bars).
   - Buffers speech with pre-roll and silence hangover (`650ms`), discards short transient clicks (`< 350ms`), and caps utterances at `15s` so long monologues still produce timely transcripts.
3. **Offline Transcription (`faster-whisper`)**:
   - Dedicated background worker thread consumes completed speech segments from a bounded queue (`maxsize=16`) so real-time audio capture never drops frames.
   - Auto-selects CUDA `float16` if an NVIDIA GPU with CUDA PyTorch is present, or CPU `int8` otherwise.
   - Downloads and caches Whisper model weights strictly to `D:\Ninja AI\data\whisper-cache`.

---

## 2. D: Drive Setup & Verification

```powershell
# Verify Python sidecar readiness and detected Windows WASAPI devices
& "D:\Ninja AI\data\venv\Scripts\python.exe" "D:\Ninja AI\python\stt_sidecar.py" --check
```

A healthy environment returns:
```json
{
  "pythonExecutable": "D:\\Ninja AI\\data\\venv\\Scripts\\python.exe",
  "fasterWhisperAvailable": true,
  "audioBackend": "pyaudiowpatch",
  "whisperCacheDir": "D:\\Ninja AI\\data\\whisper-cache",
  "devices": [
    { "id": "9", "name": "Microphone ...", "kind": "mic", "isDefault": true },
    { "id": "10", "name": "Speakers ... [Loopback]", "kind": "system", "isDefault": true }
  ]
}
```

---

## 3. Whisper Model Selection Guide

| Model | Disk Size (D: Cache) | Speed (CPU `int8`) | Best For |
| :--- | :---: | :---: | :--- |
| `tiny.en` | ~75 MB | Fastest | Low-end laptops, English only |
| `base.en` *(default)* | ~145 MB | Fast | Best speed/accuracy balance for English calls |
| `distil-small.en` | ~330 MB | Fast | Higher technical vocabulary accuracy (English) |
| `small` | ~480 MB | Moderate | Multilingual calls (`language: auto`) |
| `medium` | ~1.5 GB | GPU recommended | Maximum accuracy on CUDA GPUs |

---

## 4. Troubleshooting
- **No level movement on System Loopback**: Play audio (e.g., a YouTube video) and click **Dashboard → Audio & Whisper → Test audio**. Ensure the selected System Loopback device matches your active Windows output device (e.g. Headphones vs Speakers).
- **First-run model download**: The first time you start live audio with a new Whisper model, the HUD shows `Loading` while downloading weights to `D:\Ninja AI\data\whisper-cache`. Subsequent starts load in ~1–2 seconds.
