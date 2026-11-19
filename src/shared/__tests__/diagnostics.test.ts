import { describe, expect, it } from 'vitest';
import { redactSecretsFromText, sanitizeSettingsForExport } from '../diagnostics';
import { createDefaultSettings } from '../storage';

describe('diagnostics redaction', () => {
  it('masks cloudApiKey when exporting settings diagnostics', () => {
    const settings = createDefaultSettings();
    settings.ollama.cloudApiKey = 'sk-ollama-super-secret-token-999';

    const safe = sanitizeSettingsForExport(settings);
    expect(safe.ollama.cloudApiKey).toBe('[REDACTED]');
    expect(JSON.stringify(safe)).not.toContain('sk-ollama-super-secret-token-999');
  });

  it('redacts Bearer tokens and API keys from freeform log lines', () => {
    const raw = 'Authorization: Bearer my_secret_token_12345 failed with 401. Key: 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 and sk-1234567890abcdef1234567890';
    const cleaned = redactSecretsFromText(raw);
    expect(cleaned).not.toContain('my_secret_token_12345');
    expect(cleaned).not.toContain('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');
    expect(cleaned).toContain('Bearer [REDACTED]');
    expect(cleaned).toContain('gsk_[REDACTED]');
    expect(cleaned).toContain('sk-[REDACTED]');
  });
});
