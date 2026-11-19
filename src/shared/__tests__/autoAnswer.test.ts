import { describe, expect, it } from 'vitest';
import { shouldTriggerAutoAnswer } from '../autoAnswer';

describe('autoAnswer trigger logic', () => {
  it('triggers only on substantive final system utterances outside cooldown', () => {
    expect(
      shouldTriggerAutoAnswer({
        enabled: true,
        isStreaming: false,
        entry: {
          id: 't1',
          channel: 'system',
          text: 'Can you explain how consistent hashing works in distributed caches?',
          timestampMs: 20000,
          isFinal: true,
        },
        lastAutoTriggeredAt: 0,
        cooldownMs: 8000,
        nowMs: 20000,
      }),
    ).toBe(true);
  });

  it('ignores mic utterances, short filler, active streams, or cooldown window', () => {
    expect(
      shouldTriggerAutoAnswer({
        enabled: true,
        isStreaming: false,
        entry: { id: 't1', channel: 'mic', text: 'Sure, let me think about that.', timestampMs: 20000, isFinal: true },
        lastAutoTriggeredAt: 0,
        cooldownMs: 8000,
        nowMs: 20000,
      }),
    ).toBe(false);

    expect(
      shouldTriggerAutoAnswer({
        enabled: true,
        isStreaming: false,
        entry: { id: 't2', channel: 'system', text: 'Okay yeah', timestampMs: 20000, isFinal: true },
        lastAutoTriggeredAt: 0,
        cooldownMs: 8000,
        nowMs: 20000,
      }),
    ).toBe(false);

    expect(
      shouldTriggerAutoAnswer({
        enabled: true,
        isStreaming: true,
        entry: { id: 't3', channel: 'system', text: 'Explain CAP theorem trade-offs.', timestampMs: 20000, isFinal: true },
        lastAutoTriggeredAt: 0,
        cooldownMs: 8000,
        nowMs: 20000,
      }),
    ).toBe(false);

    expect(
      shouldTriggerAutoAnswer({
        enabled: true,
        isStreaming: false,
        entry: { id: 't4', channel: 'system', text: 'Explain CAP theorem trade-offs.', timestampMs: 20000, isFinal: true },
        lastAutoTriggeredAt: 15000,
        cooldownMs: 8000,
        nowMs: 20000,
      }),
    ).toBe(false);
  });

  it('rejects fragmented speech with dangling prepositions or incomplete thoughts', () => {
    expect(
      shouldTriggerAutoAnswer({
        enabled: true,
        isStreaming: false,
        entry: {
          id: 't5',
          channel: 'system',
          text: 'Can you explain how',
          timestampMs: 20000,
          isFinal: true,
        },
        lastAutoTriggeredAt: 0,
        cooldownMs: 8000,
        nowMs: 20000,
      }),
    ).toBe(false);

    expect(
      shouldTriggerAutoAnswer({
        enabled: true,
        isStreaming: false,
        entry: {
          id: 't6',
          channel: 'system',
          text: 'What are the main architectural trade-offs between',
          timestampMs: 20000,
          isFinal: true,
        },
        lastAutoTriggeredAt: 0,
        cooldownMs: 8000,
        nowMs: 20000,
      }),
    ).toBe(false);
  });

  it('enforces debounce silence window when provided', () => {
    const completeQuestion = {
      id: 't7',
      channel: 'system' as const,
      text: 'How do you prevent SQL injection in high-performance ORMs?',
      timestampMs: 20000,
      isFinal: true,
    };

    // Speaker only stopped 500ms ago (< 1800ms min silence): do not trigger yet
    expect(
      shouldTriggerAutoAnswer({
        enabled: true,
        isStreaming: false,
        entry: completeQuestion,
        lastAutoTriggeredAt: 0,
        cooldownMs: 8000,
        nowMs: 20500,
        recentSpeakerSilenceMs: 500,
        minSilenceMs: 1800,
      }),
    ).toBe(false);

    // Speaker has been silent for 2000ms (>= 1800ms min silence): trigger!
    expect(
      shouldTriggerAutoAnswer({
        enabled: true,
        isStreaming: false,
        entry: completeQuestion,
        lastAutoTriggeredAt: 0,
        cooldownMs: 8000,
        nowMs: 22000,
        recentSpeakerSilenceMs: 2000,
        minSilenceMs: 1800,
      }),
    ).toBe(true);
  });
});
