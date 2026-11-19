import { describe, expect, it } from 'vitest';
import {
  accumulateTranscript,
  isCompleteQuestionOrPrompt,
} from '../transcriptAccumulator';
import type { TranscriptEntry } from '../types';

describe('transcriptAccumulator', () => {
  describe('accumulateTranscript', () => {
    it('appends new entry when transcript list is empty', () => {
      const entry: TranscriptEntry = {
        id: 't1',
        channel: 'system',
        text: 'Can you explain',
        timestampMs: 1000,
        isFinal: true,
      };
      const result = accumulateTranscript([], entry);
      expect(result.transcripts).toHaveLength(1);
      expect(result.merged).toBe(false);
      expect(result.activeEntry.text).toBe('Can you explain');
    });

    it('merges consecutive segments from the same channel within the gap window', () => {
      const existing: TranscriptEntry[] = [
        {
          id: 't1',
          channel: 'system',
          text: 'Can you explain how',
          timestampMs: 1000,
          isFinal: true,
        },
      ];
      const next: TranscriptEntry = {
        id: 't2',
        channel: 'system',
        text: 'distributed locking works in Redis?',
        timestampMs: 2500, // 1.5s later (within 5s default gap)
        isFinal: true,
      };

      const result = accumulateTranscript(existing, next);
      expect(result.transcripts).toHaveLength(1);
      expect(result.merged).toBe(true);
      expect(result.activeEntry.id).toBe('t1');
      expect(result.activeEntry.text).toBe(
        'Can you explain how distributed locking works in Redis?',
      );
      expect(result.activeEntry.timestampMs).toBe(2500);
    });

    it('does NOT merge segments from different channels (mic vs system)', () => {
      const existing: TranscriptEntry[] = [
        {
          id: 't1',
          channel: 'system',
          text: 'What is your experience with Kubernetes?',
          timestampMs: 1000,
          isFinal: true,
        },
      ];
      const micReply: TranscriptEntry = {
        id: 't2',
        channel: 'mic',
        text: 'I have used Kubernetes in production for three years.',
        timestampMs: 2000,
        isFinal: true,
      };

      const result = accumulateTranscript(existing, micReply);
      expect(result.transcripts).toHaveLength(2);
      expect(result.merged).toBe(false);
      expect(result.activeEntry.id).toBe('t2');
      expect(result.activeEntry.channel).toBe('mic');
    });

    it('does NOT merge segments when time gap exceeds maxGapMs', () => {
      const existing: TranscriptEntry[] = [
        {
          id: 't1',
          channel: 'system',
          text: 'Great, thank you.',
          timestampMs: 1000,
          isFinal: true,
        },
      ];
      const nextQuestion: TranscriptEntry = {
        id: 't2',
        channel: 'system',
        text: 'Now let us talk about system design.',
        timestampMs: 9000, // 8s later (> 5s maxGapMs)
        isFinal: true,
      };

      const result = accumulateTranscript(existing, nextQuestion, { maxGapMs: 5000 });
      expect(result.transcripts).toHaveLength(2);
      expect(result.merged).toBe(false);
      expect(result.transcripts[0].text).toBe('Great, thank you.');
      expect(result.transcripts[1].text).toBe('Now let us talk about system design.');
    });

    it('deduplicates identical repeat segments emitted by STT', () => {
      const existing: TranscriptEntry[] = [
        {
          id: 't1',
          channel: 'system',
          text: 'Can you explain how indexing works?',
          timestampMs: 1000,
          isFinal: true,
        },
      ];
      const duplicate: TranscriptEntry = {
        id: 't2',
        channel: 'system',
        text: 'Can you explain how indexing works?',
        timestampMs: 1500,
        isFinal: true,
      };

      const result = accumulateTranscript(existing, duplicate);
      expect(result.transcripts).toHaveLength(1);
      expect(result.merged).toBe(true);
      expect(result.activeEntry.text).toBe('Can you explain how indexing works?');
    });
  });

  describe('isCompleteQuestionOrPrompt', () => {
    it('recognizes complete questions with question marks', () => {
      const res = isCompleteQuestionOrPrompt(
        'How does optimistic locking prevent dirty writes in PostgreSQL?',
      );
      expect(res.isComplete).toBe(true);
    });

    it('recognizes imperative interview prompts without question mark', () => {
      const res = isCompleteQuestionOrPrompt(
        'Explain the trade-offs between B-Trees and LSM Trees.',
      );
      expect(res.isComplete).toBe(true);
    });

    it('recognizes scenario-based interview questions', () => {
      const res = isCompleteQuestionOrPrompt(
        'Suppose our payment service experiences 5x traffic spikes, how would you architect the queue?',
      );
      expect(res.isComplete).toBe(true);
    });

    it('rejects fragmented speech with dangling prepositions or conjunctions', () => {
      expect(isCompleteQuestionOrPrompt('Can you explain how').isComplete).toBe(false);
      expect(isCompleteQuestionOrPrompt('We have an architecture that uses Kafka and').isComplete).toBe(false);
      expect(isCompleteQuestionOrPrompt('How would you design the database for').isComplete).toBe(false);
      expect(isCompleteQuestionOrPrompt('If the cache is').isComplete).toBe(false);
      expect(isCompleteQuestionOrPrompt('Could you walk me through the').isComplete).toBe(false);
    });

    it('rejects conversational filler, greetings, and acknowledgments', () => {
      expect(isCompleteQuestionOrPrompt('Yeah sure.').isComplete).toBe(false);
      expect(isCompleteQuestionOrPrompt('Okay got it.').isComplete).toBe(false);
      expect(isCompleteQuestionOrPrompt('Can you hear me?').isComplete).toBe(false);
      expect(isCompleteQuestionOrPrompt('Hello can you hear me').isComplete).toBe(false);
      expect(isCompleteQuestionOrPrompt('Thanks Lovepreet.').isComplete).toBe(false);
      expect(isCompleteQuestionOrPrompt('Sounds good.').isComplete).toBe(false);
    });

    it('recognizes 2nd, 3rd, and subsequent interview questions with conversational transitions', () => {
      expect(
        isCompleteQuestionOrPrompt('Okay, so how do you handle concurrency in Go?').isComplete,
      ).toBe(true);

      expect(
        isCompleteQuestionOrPrompt('Great answer. Next question: what is the CAP theorem?').isComplete,
      ).toBe(true);

      expect(
        isCompleteQuestionOrPrompt('And what about Kafka message ordering?').isComplete,
      ).toBe(true);

      expect(
        isCompleteQuestionOrPrompt('Moving on to the third question, why should we use gRPC instead of REST?').isComplete,
      ).toBe(true);

      expect(
        isCompleteQuestionOrPrompt('Following up on that, tell me about a time you optimized database queries.').isComplete,
      ).toBe(true);

      expect(
        isCompleteQuestionOrPrompt('Understood. Could you explain the difference between processes and threads?').isComplete,
      ).toBe(true);

      expect(
        isCompleteQuestionOrPrompt('Cool. How would you design a distributed cache?').isComplete,
      ).toBe(true);

      expect(
        isCompleteQuestionOrPrompt('Right. What are the best practices for handling database connections?').isComplete,
      ).toBe(true);
    });

    it('rejects general non-question statements lacking actionable prompt context', () => {
      expect(
        isCompleteQuestionOrPrompt('We will take a short break after this section.').isComplete,
      ).toBe(false);
    });
  });
});
