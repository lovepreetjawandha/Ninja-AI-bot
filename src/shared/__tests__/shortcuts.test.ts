import { describe, expect, it } from 'vitest';
import { DEFAULT_SHORTCUTS, formatAcceleratorForDisplay, isValidAccelerator } from '../shortcuts';

describe('shortcuts', () => {
  it('validates Electron accelerator strings', () => {
    expect(isValidAccelerator('CommandOrControl+Enter')).toBe(true);
    expect(isValidAccelerator('CommandOrControl+Shift+S')).toBe(true);
    expect(isValidAccelerator('Alt+F4')).toBe(true);
    expect(isValidAccelerator('')).toBe(false);
    expect(isValidAccelerator('JustAKey')).toBe(false);
  });

  it('formats accelerators cleanly for Windows keycaps', () => {
    expect(formatAcceleratorForDisplay(DEFAULT_SHORTCUTS.answer, 'win32')).toBe('Ctrl+Enter');
    expect(formatAcceleratorForDisplay(DEFAULT_SHORTCUTS.screenshot, 'win32')).toBe('Ctrl+Shift+S');
    expect(formatAcceleratorForDisplay(DEFAULT_SHORTCUTS.answer, 'darwin')).toBe('Cmd+Enter');
  });
});
