import type {
  ContextDocument,
  OllamaChatMessage,
  QATurn,
  SessionRecord,
  TranscriptEntry,
} from './types';

export function stripDataUrlPrefix(input: string): string {
  const commaIdx = input.indexOf(',');
  if (input.startsWith('data:') && commaIdx !== -1) {
    return input.slice(commaIdx + 1);
  }
  return input;
}

export interface BuildChatMessagesInput {
  systemPrompt: string;
  responseLanguage?: string;
  documents: ContextDocument[];
  transcripts: TranscriptEntry[];
  question: string;
  screenshotDataUrl?: string;
  images?: string[];
  previousTurns?: QATurn[];
  chatMode?: 'copilot' | 'chat';
  maxTranscriptChars?: number;
}

function formatTranscriptTail(transcripts: TranscriptEntry[], maxChars: number): string {
  const lines: string[] = [];
  let total = 0;

  for (let i = transcripts.length - 1; i >= 0; i -= 1) {
    const item = transcripts[i];
    const speaker = item.channel === 'system' ? 'System' : 'You';
    const text = item.text.trim();
    if (!text) continue;
    const line = `[${speaker}] ${text}`;
    if (lines.length > 0 && total + line.length + 1 > maxChars) {
      break;
    }
    lines.unshift(line);
    total += line.length + 1;
  }

  return lines.join('\n');
}

export function buildChatMessages(input: BuildChatMessagesInput): OllamaChatMessage[] {
  const maxTranscriptChars = input.maxTranscriptChars ?? 6000;
  const activeDocs = input.documents.filter((doc) => doc.enabled && doc.content.trim().length > 0);

  const systemSections: string[] = [input.systemPrompt.trim()];
  if (input.responseLanguage && input.responseLanguage.trim() && input.responseLanguage !== 'Auto') {
    systemSections.push(`Always write your answer in ${input.responseLanguage.trim()}.`);
  }
  if (activeDocs.length > 0) {
    const docBlock = activeDocs
      .map((doc) => `### ${doc.title} (${doc.kind})\n${doc.content.trim()}`)
      .join('\n\n');
    systemSections.push(`Reference context provided by the user:\n\n${docBlock}`);
  }

  const messages: OllamaChatMessage[] = [
    {
      role: 'system',
      content: systemSections.filter(Boolean).join('\n\n'),
    },
  ];

  // Include recent completed turns when in multi-turn chat mode
  if (input.chatMode === 'chat' && Array.isArray(input.previousTurns) && input.previousTurns.length > 0) {
    const recent = input.previousTurns
      .filter((t) => t.status === 'done' && t.answer.trim().length > 0)
      .slice(-6);
    for (const turn of recent) {
      messages.push({
        role: 'user',
        content: turn.question || '(Screen / Live transcript prompt)',
      });
      messages.push({
        role: 'assistant',
        content: turn.answer,
      });
    }
  }

  const transcriptBlock = formatTranscriptTail(input.transcripts, maxTranscriptChars);
  const trimmedQuestion = input.question.trim();

  const userParts: string[] = [];
  if (transcriptBlock) {
    userParts.push(`Live conversation transcript:\n${transcriptBlock}`);
  }

  const allImages: string[] = [];
  if (Array.isArray(input.images)) {
    for (const img of input.images) {
      if (img && typeof img === 'string') allImages.push(img);
    }
  }
  if (input.screenshotDataUrl && !allImages.includes(input.screenshotDataUrl)) {
    allImages.push(input.screenshotDataUrl);
  }

  if (trimmedQuestion) {
    userParts.push(`Request:\n${trimmedQuestion}`);
  } else if (allImages.length === 1) {
    userParts.push(
      'Analyze the attached screenshot directly. Identify the question, code, or problem shown and provide a clear, concise, structured solution.',
    );
  } else if (allImages.length > 1) {
    userParts.push(
      `Analyze the attached ${allImages.length} images directly. Identify the question, architecture, code, or problem shown across the images and provide a clear, concise, structured solution.`,
    );
  } else if (transcriptBlock) {
    userParts.push(
      'Respond directly to the latest question or topic from the live transcript. If multiple interviewers or speakers are participating in the meeting, identify the active question being asked, preserve the complete conversational context across speakers, and provide a direct, comprehensive, and accurate answer without losing context. Synthesize the speaker\'s complete statement across natural pauses, interruptions, and multi-sentence context, answering their actual underlying question thoroughly.',
    );
  } else {
    userParts.push('How can I help? Provide a concise response.');
  }

  const userMessage: OllamaChatMessage = {
    role: 'user',
    content: userParts.join('\n\n'),
  };

  if (allImages.length > 0) {
    userMessage.images = allImages.map(stripDataUrlPrefix);
  }

  messages.push(userMessage);
  return messages;
}

export function buildSessionReportMessages(
  session: SessionRecord,
  documents: ContextDocument[],
): OllamaChatMessage[] {
  const transcriptText = formatTranscriptTail(session.transcripts, 10000);
  const qaText = session.turns
    .slice(-15)
    .map((t, i) => `Q${i + 1}: ${t.question || '(Auto)'}\nA${i + 1}: ${t.answer.slice(0, 600)}`)
    .join('\n\n');
  const activeTitles = documents
    .filter((d) => d.enabled)
    .map((d) => `${d.title} (${d.kind})`)
    .join(', ');

  return [
    {
      role: 'system',
      content:
        'You generate crisp, structured session review reports in Markdown with headings: ## Summary, ## Key Topics & Questions, ## Strengths, ## Gaps & Follow-ups, and ## Action Items.',
    },
    {
      role: 'user',
      content: [
        `Session: ${session.title}`,
        activeTitles ? `Active context docs: ${activeTitles}` : '',
        transcriptText ? `Transcript:\n${transcriptText}` : 'Transcript: (none)',
        qaText ? `Assistant Q&A:\n${qaText}` : 'Assistant Q&A: (none)',
        'Generate the structured session insights report now.',
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
  ];
}
