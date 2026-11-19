import type { AppSettings } from './types';

export function redactSecretsFromText(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._\-+=/:]+/gi, 'Bearer [REDACTED]')
    .replace(/(["']?(?:cloudApiKey|apiKey|authorization|password|secret|token)["']?\s*[:=]\s*["'])([^"'\s]+)(["'])/gi, '$1[REDACTED]$3')
    .replace(/gsk_[A-Za-z0-9_-]{16,}/g, 'gsk_[REDACTED]')
    .replace(/sk-or-v1-[A-Za-z0-9_-]{16,}/g, 'sk-or-[REDACTED]')
    .replace(/sk-ant-[A-Za-z0-9_-]{16,}/g, 'sk-ant-[REDACTED]')
    .replace(/sk-[A-Za-z0-9_-]{16,}/g, 'sk-[REDACTED]')
    .replace(/csk-[A-Za-z0-9_-]{16,}/g, 'csk-[REDACTED]')
    .replace(/hf_[A-Za-z0-9_-]{16,}/g, 'hf_[REDACTED]')
    .replace(/ghp_[A-Za-z0-9_-]{16,}/g, 'ghp_[REDACTED]')
    .replace(/(https?:\/\/)([^:\s\/]+):([^@\s\/]+)@/g, '$1[USER]:[REDACTED]@');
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
