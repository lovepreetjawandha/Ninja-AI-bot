import type { TranscriptEntry } from './types';

export interface AutoAnswerCheckInput {
  enabled: boolean;
  isStreaming: boolean;
  entry: TranscriptEntry;
  lastAutoTriggeredAt: number;
  cooldownMs: number;
  nowMs?: number;
}

export function shouldTriggerAutoAnswer(input: AutoAnswerCheckInput): boolean {
  if (!input.enabled || input.isStreaming) return false;
  if (!input.entry.isFinal || input.entry.channel !== 'system') return false;

  const trimmed = input.entry.text.trim();
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (trimmed.length < 14 || words.length < 3) return false;

  const now = input.nowMs ?? Date.now();
  if (input.lastAutoTriggeredAt > 0 && now - input.lastAutoTriggeredAt < input.cooldownMs) {
    return false;
  }

  return true;
}
