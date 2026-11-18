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
});
