import { describe, expect, it } from 'vitest';
import { formatSidecarCommand, parseSidecarLine } from '../sttProtocol';

describe('sttProtocol', () => {
  it('parses valid sidecar JSON events', () => {
    const evt = parseSidecarLine(
      JSON.stringify({
        type: 'transcript',
        channel: 'system',
        text: 'Explain Raft consensus.',
        timestampMs: 123456,
        isFinal: true,
      }),
    );

    expect(evt).toEqual({
      type: 'transcript',
      channel: 'system',
      text: 'Explain Raft consensus.',
      timestampMs: 123456,
      isFinal: true,
    });
  });

  it('returns null for blank lines, non-JSON debug text, or unknown event types', () => {
    expect(parseSidecarLine('')).toBeNull();
    expect(parseSidecarLine('   ')).toBeNull();
    expect(parseSidecarLine('not-json')).toBeNull();
    expect(parseSidecarLine('{"type":"unknown_evt"}')).toBeNull();
  });

  it('serializes sidecar commands as single-line NDJSON', () => {
    const line = formatSidecarCommand({ type: 'stop' });
    expect(line).toBe('{"type":"stop"}\n');
  });
});
