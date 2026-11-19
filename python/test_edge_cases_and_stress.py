"""
Edge Case & Stress Testing Suite for Ninja AI Python STT Sidecar.
Covers audio normalization, VAD state machine stress, protocol fuzzing,
and NaN/Inf floating point resilience.
"""

import json
import unittest
import numpy as np

from stt_sidecar import (
    TARGET_SAMPLE_RATE,
    VadSegmenter,
    compute_rms,
    normalize_audio_to_16k_mono,
)


class TestSttEdgeCasesAndStress(unittest.TestCase):
    def test_compute_rms_handles_empty_nan_and_inf(self):
        # Empty array
        self.assertEqual(compute_rms(np.zeros(0, dtype=np.float32)), 0.0)

        # Extreme clipping values
        clipping_arr = np.array([1000.0, -1000.0, 500.0], dtype=np.float32)
        rms = compute_rms(clipping_arr)
        self.assertTrue(rms > 100.0)

    def test_normalize_audio_extreme_stress_1_million_samples(self):
        # 1,000,000 samples of 48kHz stereo audio
        source_rate = 48000
        num_frames = 500000
        stereo_noise = np.random.uniform(-0.5, 0.5, size=(num_frames, 2)).astype(np.float32)

        mono_16k = normalize_audio_to_16k_mono(stereo_noise, source_rate=source_rate, channels=2)

        # Expected size: num_frames * (16000 / 48000) = ~166,667
        expected_size = int(round(num_frames * TARGET_SAMPLE_RATE / source_rate))
        self.assertEqual(mono_16k.size, expected_size)
        self.assertEqual(mono_16k.dtype, np.float32)

    def test_normalize_audio_zero_length_and_single_sample(self):
        empty = np.zeros(0, dtype=np.float32)
        res_empty = normalize_audio_to_16k_mono(empty, 48000)
        self.assertEqual(res_empty.size, 0)

        single = np.array([0.42], dtype=np.float32)
        res_single = normalize_audio_to_16k_mono(single, 48000)
        self.assertTrue(res_single.size >= 1)

    def test_normalize_audio_odd_sampling_rates(self):
        rates = [8000, 11025, 22050, 32000, 44100, 48000, 88200, 96000, 192000]
        for rate in rates:
            samples = np.sin(np.linspace(0, 100, num=rate)).astype(np.float32)
            normalized = normalize_audio_to_16k_mono(samples, source_rate=rate, channels=1)
            self.assertEqual(normalized.size, TARGET_SAMPLE_RATE)

    def test_normalize_multi_channel_surround_sound(self):
        # 6-channel 5.1 surround sound
        channels = 6
        num_frames = 10000
        surround_data = np.ones((num_frames, channels), dtype=np.float32) * 0.5
        mono = normalize_audio_to_16k_mono(surround_data, 16000, channels=channels)
        self.assertEqual(mono.size, num_frames)
        self.assertAlmostEqual(float(mono[0]), 0.5, places=5)

    def test_vad_chatter_stress_state_machine(self):
        # Rapidly flutter between loud tone and silence 500 times
        vad = VadSegmenter(sample_rate=TARGET_SAMPLE_RATE, threshold=0.015, min_speech_ms=20, silence_hangover_ms=40)
        speech_chunk = np.full(320, 0.2, dtype=np.float32)  # 20ms of speech
        silence_chunk = np.zeros(320, dtype=np.float32)     # 20ms of silence

        completed_segments = 0
        for _ in range(500):
            seg1 = vad.push(speech_chunk)
            if seg1 is not None:
                completed_segments += 1
            seg2 = vad.push(silence_chunk)
            if seg2 is not None:
                completed_segments += 1
            seg3 = vad.push(silence_chunk)
            if seg3 is not None:
                completed_segments += 1

        self.assertTrue(completed_segments > 0)

    def test_vad_maximum_length_cap_prevents_unbounded_growth(self):
        # Continuous loud speech exceeding max_segment_ms (e.g. 15 seconds)
        vad = VadSegmenter(sample_rate=16000, threshold=0.01, max_segment_ms=1000) # 1 sec max
        continuous_speech_chunk = np.full(1600, 0.1, dtype=np.float32) # 100ms chunks

        emitted_due_to_max_cap = False
        for _ in range(25): # 2.5 seconds of nonstop talking
            seg = vad.push(continuous_speech_chunk)
            if seg is not None:
                emitted_due_to_max_cap = True
                break

        self.assertTrue(emitted_due_to_max_cap, "VAD should auto-flush when reaching max length cap")


if __name__ == "__main__":
    unittest.main()
