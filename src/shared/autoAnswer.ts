import type { TranscriptEntry } from './types';
import { isCompleteQuestionOrPrompt } from './transcriptAccumulator';

export interface AutoAnswerCheckInput {
  enabled: boolean;
  isStreaming: boolean;
  entry: TranscriptEntry;
  lastAutoTriggeredAt: number;
  cooldownMs: number;
  nowMs?: number;
  /**
   * Silence duration (ms) elapsed since the speaker spoke their last word.
   * If provided, requires at least minSilenceMs of quiet so natural speech pauses do not trigger prematurely.
   */
  recentSpeakerSilenceMs?: number;
  minSilenceMs?: number;
  lastAnsweredTranscriptId?: string | null;
  lastAnsweredText?: string | null;
}

/**
 * Evaluates whether an incoming system audio utterance should trigger an autonomous AI answer.
 * Requires:
 * 1. Auto-answer enabled, no active stream running, and channel is 'system' (interviewer).
 * 2. Utterance has not already been answered previously.
 * 3. Utterance outside cooldown window.
 * 4. Speaker has finished speaking (debounce silence interval satisfied).
 * 5. Statement is a complete, coherent question or technical prompt (not fragmented speech, trailing conjunction, or filler).
 */
export function shouldTriggerAutoAnswer(input: AutoAnswerCheckInput): boolean {
  if (!input.enabled || input.isStreaming) return false;
  if (!input.entry.isFinal || input.entry.channel !== 'system') return false;

  // Prevent re-answering the exact same statement or duplicate transcript ID
  if (
    (input.lastAnsweredTranscriptId && input.entry.id === input.lastAnsweredTranscriptId) ||
    (input.lastAnsweredText && input.entry.text.trim().toLowerCase() === input.lastAnsweredText.trim().toLowerCase())
  ) {
    return false;
  }

  const now = input.nowMs ?? Date.now();
  if (input.lastAutoTriggeredAt > 0 && now - input.lastAutoTriggeredAt < input.cooldownMs) {
    return false;
  }

  // Check if debounce silence interval is satisfied
  if (input.recentSpeakerSilenceMs !== undefined) {
    const minSilence = input.minSilenceMs ?? 1500;
    if (input.recentSpeakerSilenceMs < minSilence) {
      return false;
    }
  }

  // Contextual question completeness evaluation
  const analysis = isCompleteQuestionOrPrompt(input.entry.text);
  if (!analysis.isComplete) {
    return false;
  }

  return true;
}
