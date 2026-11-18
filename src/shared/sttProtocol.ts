import type { SidecarCommand, SidecarEvent } from './types';

const VALID_EVENT_TYPES = new Set(['ready', 'status', 'devices', 'level', 'transcript', 'error']);

export function parseSidecarLine(line: string): SidecarEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const candidate = parsed as { type?: unknown };
  if (typeof candidate.type !== 'string' || !VALID_EVENT_TYPES.has(candidate.type)) {
    return null;
  }
  return parsed as SidecarEvent;
}

export function formatSidecarCommand(command: SidecarCommand): string {
  return `${JSON.stringify(command)}\n`;
}
