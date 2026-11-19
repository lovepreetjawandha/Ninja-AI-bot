import { describe, expect, it } from 'vitest';
import { buildChatMessages, stripDataUrlPrefix } from '../promptBuilder';
import type { ContextDocument, TranscriptEntry } from '../types';

describe('promptBuilder', () => {
  const docs: ContextDocument[] = [
    {
      id: 'd1',
      title: 'Resume',
      kind: 'resume',
      content: 'Senior Systems Engineer with Rust and TypeScript experience.',
      enabled: true,
      updatedAt: 1,
    },
    {
      id: 'd2',
      title: 'Disabled Draft',
      kind: 'notes',
      content: 'Should not appear',
      enabled: false,
      updatedAt: 2,
    },
  ];

  const transcripts: TranscriptEntry[] = [
    { id: 't1', channel: 'system', text: 'How would you design a rate limiter?', timestampMs: 1000, isFinal: true },
    { id: 't2', channel: 'mic', text: 'I would start with token bucket.', timestampMs: 2000, isFinal: true },
  ];

  it('injects enabled context documents and skips disabled ones', () => {
    const messages = buildChatMessages({
      systemPrompt: 'Act as a sharp technical assistant.',
      documents: docs,
      transcripts,
      question: 'Give me the distributed Redis variant.',
    });

    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('Senior Systems Engineer');
    expect(messages[0].content).not.toContain('Should not appear');
    expect(messages[1].role).toBe('user');
    expect(messages[1].content).toContain('[System] How would you design a rate limiter?');
    expect(messages[1].content).toContain('[You] I would start with token bucket.');
    expect(messages[1].content).toContain('Give me the distributed Redis variant.');
  });

  it('auto-derives a prompt when question is empty and transcript exists', () => {
    const messages = buildChatMessages({
      systemPrompt: 'Help concisely.',
      documents: [],
      transcripts,
      question: '   ',
    });

    expect(messages[1].content).toContain('How would you design a rate limiter?');
    expect(messages[1].content).toContain('Respond directly to the latest question');
  });

  it('strips base64 data URL prefix and attaches image for vision requests', () => {
    expect(stripDataUrlPrefix('data:image/png;base64,ABC123==')).toBe('ABC123==');
    expect(stripDataUrlPrefix('RAWBASE64')).toBe('RAWBASE64');

    const messages = buildChatMessages({
      systemPrompt: 'Help concisely.',
      documents: [],
      transcripts: [],
      question: '',
      screenshotDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });

    expect(messages[1].images).toEqual(['iVBORw0KGgo=']);
    expect(messages[1].content).toContain('Analyze the attached screenshot');
  });

  it('supports multiple attached images with custom prompt', () => {
    const messages = buildChatMessages({
      systemPrompt: 'Help concisely.',
      documents: [],
      transcripts: [],
      question: 'Compare image 1 and image 2: find the bug in the second image.',
      images: ['data:image/png;base64,IMG1_DATA', 'data:image/jpeg;base64,IMG2_DATA'],
    });

    expect(messages[1].images).toEqual(['IMG1_DATA', 'IMG2_DATA']);
    expect(messages[1].content).toContain('Compare image 1 and image 2: find the bug in the second image.');
  });

  it('auto-derives prompt when multiple images are attached without custom question', () => {
    const messages = buildChatMessages({
      systemPrompt: 'Help concisely.',
      documents: [],
      transcripts: [],
      question: '',
      images: ['data:image/png;base64,IMG1', 'data:image/png;base64,IMG2', 'data:image/png;base64,IMG3'],
    });

    expect(messages[1].images).toHaveLength(3);
    expect(messages[1].content).toContain('Analyze the attached 3 images directly');
  });

  it('truncates long transcript history to stay within character budget', () => {
    const longTranscripts: TranscriptEntry[] = Array.from({ length: 40 }, (_, i) => ({
      id: `t-${i}`,
      channel: i % 2 === 0 ? 'system' : 'mic',
      text: `Utterance number ${i} ` + 'x'.repeat(180),
      timestampMs: i * 1000,
      isFinal: true,
    }));

    const messages = buildChatMessages({
      systemPrompt: 'Concise.',
      documents: [],
      transcripts: longTranscripts,
      question: 'Answer now',
      maxTranscriptChars: 800,
    });

    expect(messages[1].content).toContain('Utterance number 39');
    expect(messages[1].content).not.toContain('Utterance number 0 ');
  });
});
