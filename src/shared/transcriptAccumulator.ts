import type { TranscriptEntry } from './types';

export interface AccumulateTranscriptOptions {
  /** Maximum gap between segments from the same channel to merge into a single statement (ms). Default: 4500 */
  maxGapMs?: number;
}

export interface AccumulateTranscriptResult {
  transcripts: TranscriptEntry[];
  merged: boolean;
  activeEntry: TranscriptEntry;
}

/**
 * Accumulates and merges consecutive transcript segments from the same speaker/channel
 * into a single coherent, continuous statement. Accounts for brief natural speech pauses.
 */
export function accumulateTranscript(
  existing: TranscriptEntry[],
  newEntry: TranscriptEntry,
  options?: AccumulateTranscriptOptions,
): AccumulateTranscriptResult {
  if (!existing || existing.length === 0) {
    return {
      transcripts: [newEntry],
      merged: false,
      activeEntry: newEntry,
    };
  }

  const maxGap = options?.maxGapMs ?? 4500;
  const lastIndex = existing.length - 1;
  const last = existing[lastIndex];

  const sameChannel = last.channel === newEntry.channel;
  const withinGap = Math.abs(newEntry.timestampMs - last.timestampMs) <= maxGap;

  if (sameChannel && withinGap) {
    const lastTrimmed = last.text.trim();
    const newTrimmed = newEntry.text.trim();

    // Check for exact duplicate segment or if new text is already in last text
    if (
      lastTrimmed.toLowerCase() === newTrimmed.toLowerCase() ||
      lastTrimmed.toLowerCase().endsWith(newTrimmed.toLowerCase())
    ) {
      return {
        transcripts: existing,
        merged: true,
        activeEntry: last,
      };
    }

    // Determine appropriate separator
    let separator = ' ';
    if (lastTrimmed.endsWith('-') || lastTrimmed.endsWith('—')) {
      separator = '';
    }

    const mergedText = `${lastTrimmed}${separator}${newTrimmed}`.replace(/\s+/g, ' ').trim();
    const mergedEntry: TranscriptEntry = {
      ...last,
      text: mergedText,
      timestampMs: Math.max(last.timestampMs, newEntry.timestampMs),
      isFinal: newEntry.isFinal,
    };

    const nextList = [...existing];
    nextList[lastIndex] = mergedEntry;

    return {
      transcripts: nextList,
      merged: true,
      activeEntry: mergedEntry,
    };
  }

  return {
    transcripts: [...existing, newEntry],
    merged: false,
    activeEntry: newEntry,
  };
}

const DANGLING_TRAILING_WORDS = new Set([
  // Prepositions
  'of', 'to', 'in', 'for', 'with', 'on', 'at', 'from', 'by', 'about', 'as', 'into',
  'like', 'through', 'after', 'over', 'between', 'out', 'against', 'during', 'without',
  'before', 'under', 'around', 'among',
  // Conjunctions
  'and', 'or', 'but', 'because', 'so', 'if', 'that', 'than', 'whether', 'while',
  'although', 'since', 'unless', 'whereas',
  // Copula / Auxiliary verbs in progress
  'is', 'are', 'was', 'were', 'be', 'being', 'been', 'have', 'has', 'had', 'do',
  'does', 'did', 'can', 'could', 'should', 'would', 'will', 'shall', 'might', 'must',
  // Articles / Determiners / Pronouns / Relative question words trailing at end of phrase
  'the', 'a', 'an', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her',
  'its', 'our', 'their', 'which', 'who', 'whom', 'whose', 'how', 'what', 'why', 'where', 'when',
]);

const FILLER_PATTERNS = [
  /^(ok|okay|yeah|yes|sure|right|cool|great|yep|nope|no|fine|alright)[.?!]?$/i,
  /^(hello|hi|hey|good morning|good afternoon|good evening)[.?!,]?$/i,
  /^(can you hear me|am i audible|are you there|you there)[.?!]?$/i,
  /^(thank you|thanks|thanks a lot|thank you so much)[.?!]?$/i,
  /^(i see|got it|makes sense|understood|copy that|sounds good|no problem|perfect)[.?!]?$/i,
  /^(one second|one moment|just a second|wait a second|let me check|let me see)[.?!]?$/i,
];

const QUESTION_OR_PROMPT_PREFIXES = /^(can|could|would|will|how|what|why|where|when|who|which|explain|describe|tell me|walk me through|walk us through|is it|is there|are there|have you|do you|did you|in your experience|in your opinion|design|implement|write a|write an|compare|give an example|suppose|imagine|let's say)\b/i;

const QUESTION_IN_SENTENCE_PATTERNS = /\b(how would you|what would you|how do you|how should|what is the difference|can you tell|walk through|suppose that|imagine that|let's say|scenario where|in your opinion|trade-offs? between|best practices? for)\b/i;

/**
 * Analyzes whether an accumulated statement represents a complete, coherent question or prompt
 * rather than fragmented speech, filler, or a phrase cut off mid-sentence.
 */
export function isCompleteQuestionOrPrompt(text: string): { isComplete: boolean; reason: string } {
  const trimmed = text.trim();
  if (!trimmed) {
    return { isComplete: false, reason: 'empty' };
  }

  // 1. Check for conversational filler / acknowledgments / greetings
  for (const pattern of FILLER_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { isComplete: false, reason: 'filler_or_greeting' };
    }
  }

  // Split into words, cleaning punctuation for end-of-word checks
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length < 3 || trimmed.length < 14) {
    return { isComplete: false, reason: 'too_short' };
  }

  // 2. Check for trailing dangling prepositions, conjunctions, or articles (e.g. "Can you explain how")
  const lastWordRaw = words[words.length - 1];
  const lastWordClean = lastWordRaw.toLowerCase().replace(/[^a-z]/g, '');

  if (DANGLING_TRAILING_WORDS.has(lastWordClean)) {
    return { isComplete: false, reason: 'dangling_conjunction_or_preposition' };
  }

  // 3. Question mark check (if it ends with '?', it's a strongly indicated question)
  if (trimmed.endsWith('?')) {
    // Make sure it's not just a tiny question like "You there?"
    if (words.length >= 3) {
      return { isComplete: true, reason: 'question_mark' };
    }
  }

  // 4. Starts with a question/prompt prefix (e.g. "Explain...", "How would you...", "Can you...")
  if (QUESTION_OR_PROMPT_PREFIXES.test(trimmed)) {
    // If it has substantial length (e.g. at least 4 words) and doesn't dangle
    if (words.length >= 4) {
      return { isComplete: true, reason: 'question_prefix' };
    }
  }

  // 5. Contains recognized technical/interview question patterns in sentence
  if (QUESTION_IN_SENTENCE_PATTERNS.test(trimmed)) {
    if (words.length >= 5) {
      return { isComplete: true, reason: 'sentence_question_pattern' };
    }
  }

  // 6. Otherwise, if it has no question marker, it's conversational context or a statement, not an active prompt
  return { isComplete: false, reason: 'not_a_question_or_prompt' };
}
