import type { ShortcutAction, ShortcutMap } from './types';

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  answer: 'CommandOrControl+Enter',
  screenshot: 'CommandOrControl+Shift+S',
  toggleAudio: 'CommandOrControl+Shift+A',
  toggleSystemAudio: 'CommandOrControl+Shift+M',
  toggleChatMode: 'CommandOrControl+Shift+C',
  toggleOverlay: 'CommandOrControl+\\',
  minimizeOverlay: 'CommandOrControl+H',
  toggleDashboard: 'CommandOrControl+Shift+D',
  prevAnswer: 'CommandOrControl+Left',
  nextAnswer: 'CommandOrControl+Right',
  focusInput: 'CommandOrControl+Shift+I',
};

export const SHORTCUT_LABELS: Record<ShortcutAction, string> = {
  answer: 'Generate answer',
  screenshot: 'Capture screen region',
  toggleAudio: 'Toggle live audio',
  toggleSystemAudio: 'Toggle system loopback',
  toggleChatMode: 'Toggle Copilot / Chat mode',
  toggleOverlay: 'Show or hide overlay',
  minimizeOverlay: 'Minimize to pill',
  toggleDashboard: 'Open workspace dashboard',
  prevAnswer: 'Previous answer',
  nextAnswer: 'Next answer',
  focusInput: 'Focus prompt input',
};

const VALID_MODIFIERS = new Set([
  'CommandOrControl',
  'CmdOrCtrl',
  'Command',
  'Cmd',
  'Control',
  'Ctrl',
  'Alt',
  'Option',
  'AltGr',
  'Shift',
  'Super',
  'Meta',
]);

const VALID_KEY_PATTERN =
  /^([A-Za-z0-9]|F([1-9]|1[0-9]|2[0-4])|Enter|Return|Space|Tab|Backspace|Delete|Escape|Up|Down|Left|Right|Home|End|PageUp|PageDown|\\|\/|\[|\]|,|\.|;|'|-|=|`)$/;

export function isValidAccelerator(accelerator: string): boolean {
  if (!accelerator || typeof accelerator !== 'string') return false;
  const parts = accelerator.split('+').map((p) => p.trim());
  if (parts.length < 2) return false;
  const key = parts[parts.length - 1];
  const modifiers = parts.slice(0, -1);
  return modifiers.every((mod) => VALID_MODIFIERS.has(mod)) && VALID_KEY_PATTERN.test(key);
}

export function formatAcceleratorForDisplay(accelerator: string, platform: string = 'win32'): string {
  const isMac = platform === 'darwin';
  return accelerator
    .replace(/CommandOrControl|CmdOrCtrl/g, isMac ? 'Cmd' : 'Ctrl')
    .replace(/Backslash/g, '\\');
}
