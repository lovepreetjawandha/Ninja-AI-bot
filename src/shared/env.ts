/**
 * Minimal, dependency-free .env parser and key upserter.
 */

export function parseDotEnv(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const line = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

export function upsertDotEnvKey(raw: string, key: string, value: string): string {
  const cleanValue = value.replace(/[\r\n]/g, '').trim();
  const lines = raw.length > 0 ? raw.split(/\r?\n/) : [];
  const keyPattern = new RegExp(`^(?:export\\s+)?${key}\\s*=`);
  let replaced = false;

  const nextLines = lines.map((line) => {
    if (!replaced && keyPattern.test(line.trim())) {
      replaced = true;
      return `${key}=${cleanValue}`;
    }
    return line;
  });

  if (!replaced) {
    if (nextLines.length > 0 && nextLines[nextLines.length - 1] === '') {
      nextLines[nextLines.length - 1] = `${key}=${cleanValue}`;
    } else {
      nextLines.push(`${key}=${cleanValue}`);
    }
  }

  const joined = nextLines.join('\n');
  return joined.endsWith('\n') ? joined : `${joined}\n`;
}
