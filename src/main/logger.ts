import fs from 'node:fs';
import path from 'node:path';
import { redactSecretsFromText } from '../shared/diagnostics';

export class DiagnosticLogger {
  private logFile: string;
  private recent: string[] = [];
  private readonly maxRecent = 400;

  constructor(logsDir: string) {
    fs.mkdirSync(logsDir, { recursive: true });
    this.logFile = path.join(logsDir, 'ninja-ai.log');
  }

  write(level: 'INFO' | 'WARN' | 'ERROR', scope: string, message: string): void {
    const safeMsg = redactSecretsFromText(message);
    const line = `[${new Date().toISOString()}] [${level}] [${scope}] ${safeMsg}`;
    this.recent.push(line);
    if (this.recent.length > this.maxRecent) {
      this.recent.shift();
    }
    try {
      fs.appendFileSync(this.logFile, `${line}\n`, 'utf-8');
    } catch (err) {
      console.error('[DiagnosticLogger] append failed:', err);
    }
  }

  info(scope: string, message: string): void {
    this.write('INFO', scope, message);
  }

  warn(scope: string, message: string): void {
    this.write('WARN', scope, message);
  }

  error(scope: string, message: string): void {
    this.write('ERROR', scope, message);
  }

  getLogFilePath(): string {
    return this.logFile;
  }

  getRecentLines(): string[] {
    return [...this.recent];
  }
}
