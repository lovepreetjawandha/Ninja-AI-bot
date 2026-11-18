import type { AppSettings } from './types';

export function redactSecretsFromText(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._\-+=/:]+/gi, 'Bearer [REDACTED]')
    .replace(/("cloudApiKey"\s*:\s*)"[^"]*"/g, '$1"[REDACTED]"');
}

export function sanitizeSettingsForExport(settings: AppSettings): AppSettings {
  return {
    ...settings,
    ollama: {
      ...settings.ollama,
      cloudApiKey: settings.ollama.cloudApiKey.trim().length > 0 ? '[REDACTED]' : '',
    },
  };
}
