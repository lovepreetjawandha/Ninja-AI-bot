import json
import os
import tempfile
import unittest
import numpy as np

from stt_sidecar import (
    VadSegmenter,
    compute_rms,
    is_groq_whisper_config,
    load_dotenv_key,
    normalize_audio_to_16k_mono,
    parse_command_line,
)


class TestSttSidecar(unittest.TestCase):
    def test_compute_rms_silence_and_tone(self):
        silence = np.zeros(1600, dtype=np.float32)
        self.assertAlmostEqual(compute_rms(silence), 0.0, places=5)

        tone = np.full(1600, 0.5, dtype=np.float32)
        self.assertAlmostEqual(compute_rms(tone), 0.5, places=4)

    def test_normalize_stereo_48k_to_16k_mono(self):
        # 0.1s of 48kHz stereo = 4800 frames x 2 channels -> 1600 mono samples
        stereo = np.ones((4800, 2), dtype=np.float32) * 0.25
        mono_16k = normalize_audio_to_16k_mono(stereo, source_rate=48000, channels=2)
        self.assertEqual(mono_16k.ndim, 1)
        self.assertEqual(len(mono_16k), 1600)
        self.assertAlmostEqual(float(np.mean(mono_16k)), 0.25, places=3)

    def test_vad_segmenter_emits_segment_after_silence_hangover(self):
        seg = VadSegmenter(
            sample_rate=16000,
            threshold=0.02,
            min_speech_ms=200,
            silence_hangover_ms=300,
            max_segment_ms=5000,
        )
        # 100ms chunks = 1600 samples
        speech = np.full(1600, 0.1, dtype=np.float32)
        silence = np.zeros(1600, dtype=np.float32)

        # Pure silence -> nothing emitted
        self.assertIsNone(seg.push(silence))
        # 300ms of speech -> accumulating, not finished yet
        self.assertIsNone(seg.push(speech))
        self.assertIsNone(seg.push(speech))
        self.assertIsNone(seg.push(speech))
        # 200ms silence -> still within hangover
        self.assertIsNone(seg.push(silence))
        self.assertIsNone(seg.push(silence))
        # 300ms silence -> emits utterance
        out = seg.push(silence)
        self.assertIsNotNone(out)
        self.assertGreaterEqual(len(out), 4800)

    def test_vad_segmenter_drops_short_transient_clicks(self):
        seg = VadSegmenter(
            sample_rate=16000,
            threshold=0.02,
            min_speech_ms=300,
            silence_hangover_ms=200,
            max_segment_ms=5000,
        )
        click = np.full(1600, 0.2, dtype=np.float32)  # 100ms
        silence = np.zeros(1600, dtype=np.float32)
        self.assertIsNone(seg.push(click))
        self.assertIsNone(seg.push(silence))
        self.assertIsNone(seg.push(silence))

    def test_parse_command_line(self):
        cmd = parse_command_line(json.dumps({"type": "stop"}))
        self.assertEqual(cmd, {"type": "stop"})
        self.assertIsNone(parse_command_line(""))
        self.assertIsNone(parse_command_line("invalid json"))

    def test_is_groq_whisper_config(self):
        self.assertTrue(is_groq_whisper_config("gsk_abc123", "https://ollama.com"))
        self.assertTrue(is_groq_whisper_config("custom_key", "https://api.groq.com/openai/v1"))
        self.assertFalse(is_groq_whisper_config("sk-or-v1-abc", "https://openrouter.ai/api/v1"))
        self.assertFalse(is_groq_whisper_config("", "https://api.groq.com/openai/v1"))

    def test_load_dotenv_key_reads_groq_key(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            env_path = os.path.join(tmpdir, ".env")
            with open(env_path, "w", encoding="utf-8") as fh:
                fh.write('# comment\nGROQ_API_KEY="gsk_from_dotenv_999"\n')
            self.assertEqual(load_dotenv_key("GROQ_API_KEY", env_path), "gsk_from_dotenv_999")
            self.assertIsNone(load_dotenv_key("MISSING_KEY", env_path))


if __name__ == "__main__":
    unittest.main()
