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
  /^(hello|hi|hey)?[,\s]*(can you hear me|am i audible|are you there|you there)[.?!]?$/i,
  /^(thank you|thanks|thanks a lot|thank you so much)[.?!]?$/i,
  /^(i see|got it|makes sense|understood|copy that|sounds good|no problem|perfect)[.?!]?$/i,
  /^(one second|one moment|just a second|wait a second|let me check|let me see)[.?!]?$/i,
];

const LEADING_TRANSITION_PREFIXES =
  /^(okay|ok|great|cool|right|awesome|alright|got it|understood|makes sense|so|and|next|also|now|furthermore|additionally|moving on|moving to the next question|following up on that|second question|third question|next question|another question is|quick question)[,.:;!\s-]+/i;

/**
 * Strips leading conversational transitions from the start of an interviewer statement.
 * E.g. "Okay, so how do you handle concurrency?" -> "how do you handle concurrency?"
 */
export function stripLeadingTransitions(text: string): string {
  let cur = text.trim();
  let changed = true;
  while (changed) {
    const next = cur.replace(LEADING_TRANSITION_PREFIXES, '').trim();
    if (next !== cur && next.length > 0) {
      cur = next;
    } else {
      changed = false;
    }
  }
  return cur;
}

const QUESTION_OR_PROMPT_PREFIXES =
  /^(can|could|would|will|how|what|why|where|when|who|which|explain|describe|tell me|tell us|walk me through|walk us through|talk about|discuss|elaborate on|give me|give us|share your|is it|is there|are there|have you|do you|did you|in your experience|in your opinion|design|implement|write a|write an|compare|give an example|suppose|imagine|let's say|what about|how about|what if|how come|why should|why would|why did|why do|how does|how did|how can|how might|what does|what are|what is|what was|what would)\b/i;

const QUESTION_IN_SENTENCE_PATTERNS =
  /\b(how (would|do|did|can|should|could|does|might) (you|we|it|they)|what (is|are|was|were|would|do|does|did) (the|your|a|an)|what about|how about|what if|why (did|do|does|would|should) (you|we|it)|can (you|we) (explain|describe|tell|walk|elaborate|share|clarify|discuss|talk|show|provide|implement|give|design)|could (you|we) (explain|describe|tell|walk|elaborate|share|clarify|discuss|talk|show|provide|implement|give|design)|would you (mind|say|recommend|prefer)|tell (me|us) (about|how|why)|walk (me|us) through|explain (how|why|what|the)|difference between|pros and cons of|trade-offs? between|best practices? for|your thoughts on|experience with|familiar with|approach to)\b/i;

/**
 * Analyzes whether an accumulated statement represents a complete, coherent question or prompt
 * rather than fragmented speech, filler, or a phrase cut off mid-sentence.
 * Handles transitions on 2nd, 3rd, and follow-up interview questions across conversational speech.
 */
export function isCompleteQuestionOrPrompt(text: string): { isComplete: boolean; reason: string } {
  const trimmed = text.trim();
  if (!trimmed) {
    return { isComplete: false, reason: 'empty' };
  }

  // 1. Check for pure conversational filler / acknowledgments / greetings
  for (const pattern of FILLER_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { isComplete: false, reason: 'filler_or_greeting' };
    }
  }

  // Split into words, cleaning punctuation for end-of-word checks
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length < 3 || trimmed.length < 10) {
    return { isComplete: false, reason: 'too_short' };
  }

  // 2. Check for trailing dangling prepositions, conjunctions, or articles (e.g. "Can you explain how")
  const lastWordRaw = words[words.length - 1];
  const lastWordClean = lastWordRaw.toLowerCase().replace(/[^a-z]/g, '');
  if (DANGLING_TRAILING_WORDS.has(lastWordClean)) {
    return { isComplete: false, reason: 'dangling_conjunction_or_preposition' };
  }

  // 3. Strip leading conversational transitions (e.g. "Great. Next question: ...", "Okay, so ...", "Moving on, ...")
  const cleaned = stripLeadingTransitions(trimmed);
  const cleanedWords = cleaned.split(/\s+/).filter(Boolean);

  // 4. Question mark check (if it ends with '?', it's a strongly indicated question)
  if (trimmed.endsWith('?')) {
    if (words.length >= 3) {
      return { isComplete: true, reason: 'question_mark' };
    }
  }

  // 5. Starts with a question/prompt prefix on cleaned text (e.g. "How would you...", "Explain...", "Tell me about...")
  if (cleanedWords.length >= 4 && QUESTION_OR_PROMPT_PREFIXES.test(cleaned)) {
    return { isComplete: true, reason: 'question_prefix' };
  }

  // 6. Contains recognized technical/interview question patterns in sentence
  if (words.length >= 4 && (QUESTION_IN_SENTENCE_PATTERNS.test(cleaned) || QUESTION_IN_SENTENCE_PATTERNS.test(trimmed))) {
    return { isComplete: true, reason: 'sentence_question_pattern' };
  }

  // 7. Multi-sentence evaluation: if any sentence inside the statement is a complete question/prompt
  const sentences = trimmed.split(/(?<=[.?!])\s+/).filter((s) => s.trim().length > 0);
  if (sentences.length > 1) {
    for (const sent of sentences) {
      const sentClean = stripLeadingTransitions(sent.trim());
      const sentWords = sentClean.split(/\s+/).filter(Boolean);
      if (sentWords.length >= 3) {
        if (sentClean.endsWith('?')) {
          return { isComplete: true, reason: 'multi_sentence_question_mark' };
        }
        if (sentWords.length >= 4 && QUESTION_OR_PROMPT_PREFIXES.test(sentClean)) {
          return { isComplete: true, reason: 'multi_sentence_question_prefix' };
        }
        if (sentWords.length >= 4 && QUESTION_IN_SENTENCE_PATTERNS.test(sentClean)) {
          return { isComplete: true, reason: 'multi_sentence_pattern' };
        }
      }
    }
  }

  return { isComplete: false, reason: 'not_a_question_or_prompt' };
}
