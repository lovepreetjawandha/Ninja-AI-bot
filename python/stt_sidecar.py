"""
Ninja AI — Local Dual-Channel Audio Capture & faster-whisper STT Sidecar.

Communicates over stdin/stdout using newline-delimited JSON (NDJSON).
Supports:
  - Microphone capture + Windows WASAPI system loopback capture
  - Lightweight energy + hangover Voice Activity Detection (VAD)
  - Background faster-whisper transcription (CPU int8 or CUDA float16)
  - `--check` diagnostic mode for environment and audio device discovery
"""

from __future__ import annotations

import argparse
import io
import json
import os
import platform
import queue
import sys
import threading
import time
import urllib.request
import wave
from typing import Any, Optional

import numpy as np


TARGET_SAMPLE_RATE = 16000
DEFAULT_WHISPER_CACHE = os.environ.get(
    "NINJA_WHISPER_CACHE",
    os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "whisper-cache"),
)
DEFAULT_DOTENV_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    ".env",
)


def load_dotenv_key(key: str, env_path: Optional[str] = None) -> Optional[str]:
    """Read a single key from a .env file without requiring third-party packages."""
    target = env_path or DEFAULT_DOTENV_PATH
    try:
        if not os.path.isfile(target):
            return None
        with open(target, "r", encoding="utf-8") as fh:
            for raw_line in fh:
                line = raw_line.strip()
                if not line or line.startswith("#"):
                    continue
                if line.startswith("export "):
                    line = line[7:].strip()
                if "=" not in line:
                    continue
                k, v = line.split("=", 1)
                if k.strip() != key:
                    continue
                val = v.strip()
                if len(val) >= 2 and ((val[0] == '"' and val[-1] == '"') or (val[0] == "'" and val[-1] == "'")):
                    val = val[1:-1]
                val = val.strip()
                return val or None
    except Exception:
        return None
    return None


def is_groq_whisper_config(cloud_api_key: Optional[str], cloud_base_url: Optional[str]) -> bool:
    """Return True only when the configured key/endpoint targets Groq Whisper."""
    clean_key = str(cloud_api_key or "").strip()
    if not clean_key:
        return False
    base = str(cloud_base_url or "").strip().lower()
    return "groq.com" in base or clean_key.startswith("gsk_")


def compute_rms(samples: np.ndarray) -> float:
    """Compute RMS amplitude in [0.0, 1.0] for float32 audio samples."""
    if samples.size == 0:
        return 0.0
    arr = np.asarray(samples, dtype=np.float32)
    return float(np.sqrt(np.mean(np.square(arr))))


def normalize_audio_to_16k_mono(
    samples: np.ndarray,
    source_rate: int,
    channels: int = 1,
) -> np.ndarray:
    """Convert arbitrary channel-count float32 PCM at source_rate into 16kHz mono float32."""
    arr = np.asarray(samples, dtype=np.float32)
    if arr.size == 0:
        return np.zeros(0, dtype=np.float32)

    if arr.ndim == 2:
        mono = np.mean(arr, axis=1, dtype=np.float32)
    elif channels > 1:
        usable = (arr.size // channels) * channels
        if usable == 0:
            return np.zeros(0, dtype=np.float32)
        mono = np.mean(arr[:usable].reshape(-1, channels), axis=1, dtype=np.float32)
    else:
        mono = arr.reshape(-1)

    if source_rate == TARGET_SAMPLE_RATE or mono.size == 0:
        return mono.astype(np.float32, copy=False)

    target_len = max(1, int(round(mono.size * TARGET_SAMPLE_RATE / float(source_rate))))
    x_old = np.linspace(0.0, 1.0, num=mono.size, endpoint=False)
    x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
    resampled = np.interp(x_new, x_old, mono)
    return resampled.astype(np.float32)


class VadSegmenter:
    """Energy-based Voice Activity Detector with pre-roll, silence hangover, and max-length cap."""

    def __init__(
        self,
        sample_rate: int = TARGET_SAMPLE_RATE,
        threshold: float = 0.015,
        min_speech_ms: int = 350,
        silence_hangover_ms: int = 1200,
        max_segment_ms: int = 20000,
    ) -> None:
        self.sample_rate = sample_rate
        self.threshold = threshold
        self.min_speech_samples = int(sample_rate * min_speech_ms / 1000)
        self.silence_hangover_samples = int(sample_rate * silence_hangover_ms / 1000)
        self.max_segment_samples = int(sample_rate * max_segment_ms / 1000)

        self._active = False
        self._chunks: list[np.ndarray] = []
        self._speech_samples = 0
        self._total_samples = 0
        self._trailing_silence_samples = 0
        self._pre_roll: list[np.ndarray] = []
        self.is_speaking = False

    def reset(self) -> None:
        self._active = False
        self._chunks.clear()
        self._speech_samples = 0
        self._total_samples = 0
        self._trailing_silence_samples = 0
        self._pre_roll.clear()
        self.is_speaking = False

    def push(self, chunk: np.ndarray) -> Optional[np.ndarray]:
        """Push a 16kHz mono float32 chunk. Returns a completed utterance array or None."""
        arr = np.asarray(chunk, dtype=np.float32).reshape(-1)
        if arr.size == 0:
            return None

        rms = compute_rms(arr)
        voiced = rms >= self.threshold
        self.is_speaking = voiced

        if not self._active:
            if voiced:
                self._active = True
                if self._pre_roll:
                    self._chunks.extend(self._pre_roll)
                    self._total_samples += sum(c.size for c in self._pre_roll)
                    self._pre_roll.clear()
                self._chunks.append(arr)
                self._speech_samples = arr.size
                self._total_samples += arr.size
                self._trailing_silence_samples = 0
            else:
                self._pre_roll.append(arr)
                if len(self._pre_roll) > 3:
                    self._pre_roll.pop(0)
            return None

        # Active utterance
        self._chunks.append(arr)
        self._total_samples += arr.size
        if voiced:
            self._speech_samples += arr.size
            self._trailing_silence_samples = 0
        else:
            self._trailing_silence_samples += arr.size

        hit_hangover = self._trailing_silence_samples >= self.silence_hangover_samples
        hit_max = self._total_samples >= self.max_segment_samples

        if hit_hangover or hit_max:
            speech_ok = self._speech_samples >= self.min_speech_samples
            combined = np.concatenate(self._chunks) if speech_ok and self._chunks else None
            self.reset()
            return combined

        return None


def parse_command_line(line: str) -> Optional[dict[str, Any]]:
    """Parse one NDJSON command line safely."""
    text = line.strip()
    if not text:
        return None
    try:
        obj = json.loads(text)
    except json.JSONDecodeError:
        return None
    if not isinstance(obj, dict) or not isinstance(obj.get("type"), str):
        return None
    return obj


_emit_lock = threading.Lock()


def emit_event(payload: dict[str, Any]) -> None:
    with _emit_lock:
        sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
        sys.stdout.flush()


def detect_audio_backend() -> str:
    try:
        import pyaudiowpatch  # type: ignore # noqa: F401
        return "pyaudiowpatch"
    except Exception:
        pass
    try:
        import soundcard  # type: ignore # noqa: F401
        return "soundcard"
    except Exception:
        pass
    return "none"


def detect_faster_whisper() -> bool:
    try:
        import faster_whisper  # type: ignore # noqa: F401
        return True
    except Exception:
        return False


def find_loopback_device(p: Any) -> Optional[dict[str, Any]]:
    """Robustly find a Windows WASAPI loopback device without throwing ValueError."""
    # 1. Primary: default WASAPI loopback endpoint (matches active speakers)
    try:
        def_loop = p.get_default_wasapi_loopback()
        if def_loop and (def_loop.get("isLoopbackDevice", False) or "[loopback]" in str(def_loop.get("name", "")).lower()):
            return def_loop
    except Exception:
        pass

    # 2. Match WASAPI default output device to its loopback companion
    try:
        wasapi_info = p.get_host_api_info_by_type(p.paWASAPI)
        def_out = wasapi_info.get("defaultOutputDevice", -1)
        if def_out >= 0:
            spk = p.get_device_info_by_index(def_out)
            spk_name = str(spk.get("name", "")).strip()
            for idx in range(p.get_device_count()):
                try:
                    info = p.get_device_info_by_index(idx)
                    if (info.get("isLoopbackDevice", False) or "[loopback]" in str(info.get("name", "")).lower()) and spk_name in str(info.get("name", "")):
                        return info
                except Exception:
                    continue
    except Exception:
        pass

    # 3. Try loopback device generator
    try:
        for loopback in p.get_loopback_device_info_generator():
            return loopback
    except Exception:
        pass

    # 4. Search for an explicit loopback device flag or name
    for idx in range(p.get_device_count()):
        try:
            info = p.get_device_info_by_index(idx)
            if info.get("isLoopbackDevice", False) or "[loopback]" in str(info.get("name", "")).lower():
                return info
        except Exception:
            continue

    return None


def find_input_device(p: Any) -> Optional[dict[str, Any]]:
    """Robustly find the default input microphone without crashing."""
    try:
        return p.get_default_input_device_info()
    except Exception:
        for idx in range(p.get_device_count()):
            try:
                info = p.get_device_info_by_index(idx)
                if not info.get("isLoopbackDevice", False) and int(info.get("maxInputChannels", 0)) > 0:
                    return info
            except Exception:
                continue
    return None


def robust_open_stream(
    p: Any,
    channel: str,
    preferred_idx: Optional[int],
) -> Optional[tuple[Any, int, int, dict[str, Any]]]:
    """
    Robustly open an audio stream for mic or loopback system audio.
    Prioritizes default active audio devices and exact native WASAPI sample rates / channel counts.
    Never crashes; returns (stream, actual_rate, actual_channels, device_info) or None.
    """
    import pyaudiowpatch as pyaudio  # type: ignore

    candidates: list[int] = []
    if preferred_idx is not None and preferred_idx >= 0:
        candidates.append(preferred_idx)

    total_devices = p.get_device_count()

    if channel == "mic":
        def_mic = find_input_device(p)
        if def_mic:
            idx = int(def_mic.get("index", -1))
            if idx >= 0 and idx not in candidates:
                candidates.append(idx)

        # Add all input devices
        for idx in range(total_devices):
            if idx in candidates:
                continue
            try:
                info = p.get_device_info_by_index(idx)
                if not info.get("isLoopbackDevice", False) and int(info.get("maxInputChannels", 0)) > 0:
                    candidates.append(idx)
            except Exception:
                continue
    else:  # system loopback
        def_loop = find_loopback_device(p)
        if def_loop:
            idx = int(def_loop.get("index", -1))
            if idx >= 0 and idx not in candidates:
                candidates.append(idx)

        for idx in range(total_devices):
            if idx in candidates:
                continue
            try:
                info = p.get_device_info_by_index(idx)
                if info.get("isLoopbackDevice", False) or "[loopback]" in str(info.get("name", "")).lower():
                    candidates.append(idx)
            except Exception:
                continue

    for dev_idx in candidates:
        if dev_idx < 0 or dev_idx >= total_devices:
            continue
        try:
            info = p.get_device_info_by_index(dev_idx)
        except Exception as exc:
            sys.stderr.write(f"[stt_sidecar] Error reading device info idx={dev_idx}: {exc}\n")
            continue

        def_rate = int(info.get("defaultSampleRate", 48000 if channel == "system" else 44100))
        rates: list[int] = [def_rate]
        for r in (48000, 44100, 16000):
            if r not in rates:
                rates.append(r)

        max_ch = max(1, min(2, int(info.get("maxInputChannels", 2 if channel == "system" else 1))))
        channels_to_try = [max_ch]
        if channel != "system" and 1 not in channels_to_try:
            channels_to_try.append(1)

        for rate in rates:
            for ch in channels_to_try:
                try:
                    frames_per_buffer = max(256, int(rate * 0.08))
                    stream = p.open(
                        format=pyaudio.paFloat32,
                        channels=ch,
                        rate=rate,
                        input=True,
                        input_device_index=dev_idx,
                        frames_per_buffer=frames_per_buffer,
                    )
                    return stream, rate, ch, info
                except Exception as exc:
                    sys.stderr.write(
                        f"[stt_sidecar] Attempt failed for {channel} dev={dev_idx} ({info.get('name')}) rate={rate} ch={ch}: {exc}\n"
                    )
                    continue

    return None


def list_audio_devices(backend: str) -> list[dict[str, Any]]:
    devices: list[dict[str, Any]] = []
    if backend == "pyaudiowpatch":
        import pyaudiowpatch as pyaudio  # type: ignore

        p = pyaudio.PyAudio()
        try:
            def_in_idx = -1
            def_loop_idx = -1
            def_in = find_input_device(p)
            if def_in:
                def_in_idx = int(def_in.get("index", -1))
            def_loop = find_loopback_device(p)
            if def_loop:
                def_loop_idx = int(def_loop.get("index", -1))

            for idx in range(p.get_device_count()):
                try:
                    info = p.get_device_info_by_index(idx)
                except Exception:
                    continue
                max_in = int(info.get("maxInputChannels", 0))
                if max_in <= 0:
                    continue
                is_loopback = bool(info.get("isLoopbackDevice", False))
                name = str(info.get("name", f"Device {idx}"))
                is_default = (idx == def_loop_idx) if is_loopback else (idx == def_in_idx)
                devices.append(
                    {
                        "id": str(idx),
                        "name": name,
                        "kind": "system" if is_loopback else "mic",
                        "isDefault": is_default,
                    }
                )
        finally:
            p.terminate()
    elif backend == "soundcard":
        import soundcard as sc  # type: ignore

        default_mic = sc.default_microphone()
        default_spk = sc.default_speaker()
        for mic in sc.all_microphones(include_loopback=True):
            is_loop = getattr(mic, "isloopback", False)
            devices.append(
                {
                    "id": str(mic.id),
                    "name": str(mic.name),
                    "kind": "system" if is_loop else "mic",
                    "isDefault": (mic.name == default_spk.name) if is_loop else (mic.name == default_mic.name),
                }
            )
    return devices


def transcribe_with_groq(
    audio_np: np.ndarray,
    api_key: str,
    language: Optional[str] = None,
    base_url: Optional[str] = None,
) -> str:
    """Transcribe a 16kHz float32 audio segment via Groq Cloud Whisper API (whisper-large-v3-turbo)."""
    import re
    clean_key = re.sub(r"[\r\n]", "", str(api_key)).strip()
    if not clean_key:
        return ""

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(TARGET_SAMPLE_RATE)
        int16_samples = (np.clip(audio_np, -1.0, 1.0) * 32767).astype(np.int16)
        wf.writeframes(int16_samples.tobytes())
    wav_bytes = buf.getvalue()

    boundary = f"----NinjaAIBoundary{int(time.time() * 1000)}"
    parts = [
        b"--" + boundary.encode() + b"\r\n"
        b'Content-Disposition: form-data; name="file"; filename="audio.wav"\r\n'
        b"Content-Type: audio/wav\r\n\r\n" + wav_bytes + b"\r\n",
        b"--" + boundary.encode() + b"\r\n"
        b'Content-Disposition: form-data; name="model"\r\n\r\n'
        b"whisper-large-v3-turbo\r\n",
    ]
    if language and language != "auto":
        parts.append(
            b"--" + boundary.encode() + b"\r\n"
            b'Content-Disposition: form-data; name="language"\r\n\r\n' + language.encode() + b"\r\n"
        )
    parts.append(b"--" + boundary.encode() + b"--\r\n")
    body = b"".join(parts)

    url = "https://api.groq.com/openai/v1/audio/transcriptions"
    if base_url and "groq.com" in base_url:
        url = base_url.rstrip("/") + "/audio/transcriptions"

    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {clean_key}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "User-Agent": "NinjaAI/1.0",
        },
    )
    with urllib.request.urlopen(req, timeout=12) as resp:
        data = json.loads(resp.read().decode("utf-8"))
        return str(data.get("text", "")).strip()


def run_check() -> dict[str, Any]:
    backend = detect_audio_backend()
    fw_ok = detect_faster_whisper()
    devices: list[dict[str, Any]] = []
    err: Optional[str] = None
    try:
        devices = list_audio_devices(backend)
    except Exception as exc:
        err = f"Device enumeration failed: {exc}"

    result: dict[str, Any] = {
        "pythonExecutable": sys.executable,
        "pythonVersion": platform.python_version(),
        "fasterWhisperAvailable": fw_ok,
        "audioBackend": backend,
        "devices": devices,
        "whisperCacheDir": DEFAULT_WHISPER_CACHE,
    }
    if err:
        result["error"] = err
    return result


class LiveCaptureRunner:
    """Manages dual-channel audio threads + background faster-whisper transcription worker."""

    def __init__(self) -> None:
        self._stop_event = threading.Event()
        self._threads: list[threading.Thread] = []
        self._job_queue: queue.Queue[tuple[str, np.ndarray]] = queue.Queue(maxsize=16)
        self._levels_lock = threading.Lock()
        self._levels: dict[str, float] = {"mic": 0.0, "system": 0.0}
        self._speaking: dict[str, bool] = {"mic": False, "system": False}
        self._channel_enabled: dict[str, bool] = {"mic": True, "system": True}
        self._whisper_model: Any = None
        self._loaded_model_name: Optional[str] = None
        self._cloud_api_key: Optional[str] = None
        self._cloud_base_url: Optional[str] = None
        self._pyaudio: Any = None
        self._active_streams: list[Any] = []
        self._streams_lock = threading.Lock()

    def update_channels(self, capture_mic: bool, capture_system: bool) -> None:
        self._channel_enabled["mic"] = capture_mic
        self._channel_enabled["system"] = capture_system

    def stop(self) -> None:
        self._stop_event.set()
        for t in self._threads:
            t.join(timeout=2.5)
        still_alive = any(t.is_alive() for t in self._threads)
        self._threads.clear()
        with self._streams_lock:
            self._active_streams.clear()
        if self._pyaudio is not None and not still_alive:
            try:
                self._pyaudio.terminate()
            except Exception:
                pass
            self._pyaudio = None
        while not self._job_queue.empty():
            try:
                self._job_queue.get_nowait()
            except queue.Empty:
                break
        with self._levels_lock:
            self._levels = {"mic": 0.0, "system": 0.0}
            self._speaking = {"mic": False, "system": False}
        emit_event({"type": "status", "state": "stopped"})

    def start(self, config: dict[str, Any]) -> None:
        self.stop()
        self._stop_event.clear()

        backend = detect_audio_backend()
        if backend == "none":
            emit_event(
                {
                    "type": "error",
                    "message": "No Windows loopback audio library found. Run: pip install PyAudioWPatch",
                }
            )
            emit_event({"type": "status", "state": "stopped"})
            return

        model_name = str(config.get("model") or "base.en")
        language = str(config.get("language") or "en")
        vad_threshold = float(config.get("vadThreshold") or 0.015)
        cache_dir = str(config.get("cacheDir") or DEFAULT_WHISPER_CACHE)
        os.makedirs(cache_dir, exist_ok=True)
        os.environ["HF_HOME"] = cache_dir
        os.environ["HUGGINGFACE_HUB_CACHE"] = cache_dir
        self._channel_enabled["mic"] = bool(config.get("captureMic", True))
        self._channel_enabled["system"] = bool(config.get("captureSystem", True))

        raw_cloud_key = str(config.get("cloudApiKey") or "").strip() or None
        raw_cloud_url = str(config.get("cloudBaseUrl") or "").strip() or None
        if is_groq_whisper_config(raw_cloud_key, raw_cloud_url):
            cloud_api_key = raw_cloud_key
        else:
            env_groq_key = (os.environ.get("GROQ_API_KEY") or load_dotenv_key("GROQ_API_KEY") or "").strip() or None
            cloud_api_key = env_groq_key if is_groq_whisper_config(env_groq_key, "https://api.groq.com/openai/v1") else None

        self._cloud_api_key = cloud_api_key
        self._cloud_base_url = raw_cloud_url if (raw_cloud_url and "groq.com" in raw_cloud_url.lower()) else None

        if cloud_api_key:
            emit_event({"type": "status", "state": "loading", "detail": "Starting dual-channel capture with Groq Whisper Cloud (Ultra Fast)..."})
        else:
            if not detect_faster_whisper():
                emit_event(
                    {
                        "type": "error",
                        "message": "faster-whisper is not installed. Set Groq Cloud API key for ultra-fast cloud Whisper.",
                    }
                )
                emit_event({"type": "status", "state": "stopped"})
                return

            emit_event({"type": "status", "state": "loading", "detail": f"Loading Whisper model {model_name} (cache: {cache_dir})..."})
            try:
                self._ensure_model(model_name, cache_dir)
            except Exception as exc:
                emit_event({"type": "error", "message": f"Failed to load faster-whisper ({model_name}): {exc}"})
                emit_event({"type": "status", "state": "stopped"})
                return

        worker = threading.Thread(
            target=self._transcribe_loop,
            args=(language,),
            name="whisper-worker",
            daemon=True,
        )
        meter = threading.Thread(
            target=self._level_emit_loop,
            name="level-meter",
            daemon=True,
        )
        self._threads = [worker, meter]
        worker.start()
        meter.start()

        if backend == "pyaudiowpatch":
            started = self._start_pyaudiowpatch_threads(
                mic_device_id=config.get("micDeviceId"),
                system_device_id=config.get("systemDeviceId"),
                vad_threshold=vad_threshold,
                enqueue_segments=True,
            )
            if not started:
                self.stop()
                return
        else:
            emit_event(
                {
                    "type": "error",
                    "message": "Please install PyAudioWPatch for reliable Windows WASAPI loopback capture.",
                }
            )
            self.stop()
            return

        active_model = "whisper-large-v3-turbo (Groq Cloud)" if cloud_api_key else model_name
        emit_event({"type": "ready", "backend": backend, "model": active_model})
        emit_event({"type": "status", "state": "listening", "detail": f"Listening ({active_model})"})

    def start_audio_test(self, config: dict[str, Any]) -> None:
        self.stop()
        self._stop_event.clear()

        backend = detect_audio_backend()
        if backend != "pyaudiowpatch":
            emit_event(
                {
                    "type": "error",
                    "message": "PyAudioWPatch is required for Windows microphone + system loopback testing.",
                }
            )
            emit_event({"type": "status", "state": "stopped"})
            return

        vad_threshold = float(config.get("vadThreshold") or 0.015)
        self._channel_enabled["mic"] = bool(config.get("captureMic", True))
        self._channel_enabled["system"] = bool(config.get("captureSystem", True))

        meter = threading.Thread(
            target=self._level_emit_loop,
            name="level-meter-test",
            daemon=True,
        )
        self._threads = [meter]
        meter.start()
        self._start_pyaudiowpatch_threads(
            mic_device_id=config.get("micDeviceId"),
            system_device_id=config.get("systemDeviceId"),
            vad_threshold=vad_threshold,
            enqueue_segments=False,
        )
        emit_event({"type": "status", "state": "testing", "detail": "Audio level test active"})

    def _ensure_model(self, model_name: str, cache_dir: str) -> None:
        if self._whisper_model is not None and self._loaded_model_name == model_name:
            return
        from faster_whisper import WhisperModel  # type: ignore

        device = "cpu"
        compute_type = "int8"
        try:
            import torch  # type: ignore

            if torch.cuda.is_available():
                device = "cuda"
                compute_type = "float16"
        except Exception:
            pass

        try:
            self._whisper_model = WhisperModel(
                model_name,
                device=device,
                compute_type=compute_type,
                download_root=cache_dir,
            )
            self._loaded_model_name = model_name
        except Exception as exc:
            sys.stderr.write(f"[stt_sidecar] faster-whisper load failed: {exc}\n")
            raise RuntimeError(
                f"Local faster-whisper unavailable ({exc}). "
                "Please configure an API key in Settings -> Ollama Cloud API Key for ultra-fast cloud Whisper."
            )

    def _start_pyaudiowpatch_threads(
        self,
        mic_device_id: Optional[str],
        system_device_id: Optional[str],
        vad_threshold: float,
        enqueue_segments: bool = True,
    ) -> bool:
        import pyaudiowpatch as pyaudio  # type: ignore

        if self._pyaudio is None:
            self._pyaudio = pyaudio.PyAudio()
        p = self._pyaudio

        mic_idx: Optional[int] = None
        if mic_device_id is not None and str(mic_device_id).strip() != "":
            try:
                candidate = int(mic_device_id)
                info = p.get_device_info_by_index(candidate)
                if not info.get("isLoopbackDevice", False) and int(info.get("maxInputChannels", 0)) > 0:
                    mic_idx = candidate
            except Exception:
                mic_idx = None
        if mic_idx is None:
            def_mic = find_input_device(p)
            if def_mic:
                mic_idx = int(def_mic["index"])

        sys_idx: Optional[int] = None
        if system_device_id is not None and str(system_device_id).strip() != "":
            try:
                candidate = int(system_device_id)
                info = p.get_device_info_by_index(candidate)
                if info.get("isLoopbackDevice", False) or "[loopback]" in str(info.get("name", "")).lower():
                    sys_idx = candidate
            except Exception:
                sys_idx = None
        if sys_idx is None:
            def_loop = find_loopback_device(p)
            if def_loop:
                sys_idx = int(def_loop["index"])

        streams_to_run: list[tuple[str, Any, int, int, dict[str, Any]]] = []

        # Open streams sequentially on the runner thread to prevent PortAudio thread collisions
        if self._channel_enabled.get("mic", True):
            mic_res = robust_open_stream(p, "mic", mic_idx)
            if mic_res is not None:
                stream, rate, ch, info = mic_res
                with self._streams_lock:
                    self._active_streams.append(stream)
                streams_to_run.append(("mic", stream, rate, ch, info))
            else:
                emit_event({"type": "error", "message": "Microphone input unavailable. System loopback audio remains active."})

        if self._channel_enabled.get("system", True):
            sys_res = robust_open_stream(p, "system", sys_idx)
            if sys_res is not None:
                stream, rate, ch, info = sys_res
                with self._streams_lock:
                    self._active_streams.append(stream)
                streams_to_run.append(("system", stream, rate, ch, info))
            else:
                emit_event({"type": "error", "message": "System loopback audio unavailable. Microphone audio remains active."})

        if not streams_to_run:
            emit_event({"type": "error", "message": "Both microphone and system audio loopback failed to initialize."})
            return False

        for channel, stream, rate, channels, info in streams_to_run:
            t = threading.Thread(
                target=self._pyaudio_capture_worker,
                args=(stream, channel, rate, channels, info, vad_threshold, enqueue_segments),
                name=f"capture-{channel}",
                daemon=True,
            )
            self._threads.append(t)
            t.start()
        return True

    def _pyaudio_capture_worker(
        self,
        stream: Any,
        channel: str,
        rate: int,
        channels: int,
        info: dict[str, Any],
        vad_threshold: float,
        enqueue_segments: bool = True,
    ) -> None:
        segmenter = VadSegmenter(sample_rate=TARGET_SAMPLE_RATE, threshold=vad_threshold)
        frames_per_buffer = max(256, int(rate * 0.08))  # 80ms chunks
        silent_80ms = np.zeros(int(TARGET_SAMPLE_RATE * 0.08), dtype=np.float32)
        last_audio_read_time = time.time()

        try:
            while not self._stop_event.is_set():
                try:
                    avail = stream.get_read_available()
                    if avail < frames_per_buffer:
                        now = time.time()
                        if now - last_audio_read_time >= 0.08:
                            # WASAPI loopback sends 0 frames during speaker silence.
                            # Feed synthetic silence to allow VadSegmenter silence hangover to advance naturally.
                            last_audio_read_time = now
                            with self._levels_lock:
                                self._levels[channel] = 0.0
                            segment = segmenter.push(silent_80ms)
                            with self._levels_lock:
                                self._speaking[channel] = segmenter.is_speaking
                            if enqueue_segments and segment is not None:
                                try:
                                    self._job_queue.put_nowait((channel, segment))
                                except queue.Full:
                                    pass
                        time.sleep(0.02)
                        continue

                    raw = stream.read(frames_per_buffer, exception_on_overflow=False)
                    last_audio_read_time = time.time()
                except Exception:
                    time.sleep(0.04)
                    continue

                if not self._channel_enabled.get(channel, True):
                    with self._levels_lock:
                        self._levels[channel] = 0.0
                        self._speaking[channel] = False
                    segmenter.reset()
                    continue

                pcm = np.frombuffer(raw, dtype=np.float32)
                mono_16k = normalize_audio_to_16k_mono(pcm, source_rate=rate, channels=channels)
                rms = compute_rms(mono_16k)
                segment = segmenter.push(mono_16k)

                with self._levels_lock:
                    self._levels[channel] = min(1.0, rms * 6.0)
                    self._speaking[channel] = segmenter.is_speaking

                if enqueue_segments and segment is not None:
                    try:
                        self._job_queue.put_nowait((channel, segment))
                    except queue.Full:
                        pass
        except Exception as exc:
            emit_event({"type": "error", "message": f"Audio capture ({channel}) error: {exc}"})
        finally:
            try:
                stream.stop_stream()
                stream.close()
            except Exception:
                pass

    def _level_emit_loop(self) -> None:
        while not self._stop_event.is_set():
            with self._levels_lock:
                payload = {
                    "type": "level",
                    "mic": round(self._levels["mic"], 3),
                    "system": round(self._levels["system"], 3),
                    "micSpeaking": self._speaking["mic"],
                    "systemSpeaking": self._speaking["system"],
                }
            emit_event(payload)
            time.sleep(0.09)

    def _transcribe_loop(self, language: str) -> None:
        lang_arg = None if not language or language == "auto" else language
        while not self._stop_event.is_set():
            try:
                channel, audio = self._job_queue.get(timeout=0.25)
            except queue.Empty:
                continue

            if self._cloud_api_key:
                try:
                    text = transcribe_with_groq(
                        audio,
                        api_key=self._cloud_api_key,
                        language=lang_arg,
                        base_url=self._cloud_base_url,
                    )
                    if text:
                        emit_event(
                            {
                                "type": "transcript",
                                "channel": channel,
                                "text": text,
                                "timestampMs": int(time.time() * 1000),
                                "isFinal": True,
                            }
                        )
                except Exception as exc:
                    emit_event({"type": "error", "message": f"Groq Whisper transcription error: {exc}"})
            else:
                if self._whisper_model is None:
                    continue
                try:
                    segments, _ = self._whisper_model.transcribe(
                        audio,
                        language=lang_arg,
                        beam_size=1,
                        vad_filter=True,
                        condition_on_previous_text=False,
                    )
                    text = " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()
                    if text:
                        emit_event(
                            {
                                "type": "transcript",
                                "channel": channel,
                                "text": text,
                                "timestampMs": int(time.time() * 1000),
                                "isFinal": True,
                            }
                        )
                except Exception as exc:
                    emit_event({"type": "error", "message": f"Transcription error: {exc}"})


def run_sidecar_loop() -> None:
    runner = LiveCaptureRunner()
    emit_event({"type": "status", "state": "idle"})

    for raw_line in sys.stdin:
        cmd = parse_command_line(raw_line)
        if not cmd:
            continue
        cmd_type = cmd["type"]
        if cmd_type == "list_devices":
            backend = detect_audio_backend()
            try:
                emit_event({"type": "devices", "devices": list_audio_devices(backend)})
            except Exception as exc:
                emit_event({"type": "error", "message": f"Device list error: {exc}"})
        elif cmd_type == "start":
            threading.Thread(target=runner.start, args=(cmd,), daemon=True).start()
        elif cmd_type == "test_audio":
            threading.Thread(target=runner.start_audio_test, args=(cmd,), daemon=True).start()
        elif cmd_type == "update_channels":
            runner.update_channels(bool(cmd.get("captureMic", True)), bool(cmd.get("captureSystem", True)))
        elif cmd_type == "stop":
            runner.stop()
        elif cmd_type == "shutdown":
            runner.stop()
            break


def main() -> None:
    parser = argparse.ArgumentParser(description="Ninja AI local STT sidecar")
    parser.add_argument("--check", action="store_true", help="Print JSON diagnostics and exit")
    args = parser.parse_args()

    if args.check:
        sys.stdout.write(json.dumps(run_check(), ensure_ascii=False) + "\n")
        sys.stdout.flush()
        return

    run_sidecar_loop()


if __name__ == "__main__":
    main()
