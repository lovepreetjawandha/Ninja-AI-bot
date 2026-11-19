import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import mammoth from 'mammoth';

function resolveTempDir(): string {
  const envDir = process.env.NINJA_DATA_DIR?.trim();
  if (envDir && envDir.length > 0) {
    return path.join(envDir, 'tmp');
  }
  const defaultDataDir = path.resolve(process.cwd(), 'data', 'tmp');
  if (fs.existsSync(path.dirname(defaultDataDir))) {
    return defaultDataDir;
  }
  return path.join(os.tmpdir(), 'ninja-ai-tmp');
}

export function stripRtf(rtf: string): string {
  // Strip RTF destination groups and metadata tables
  let text = rtf.replace(/\{\\\*(?:[^{}]|\\{[^{}]*\\})*\}/g, '');
  text = text.replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|header|footer)[^{}]*?\}/gi, '');
  text = text.replace(/\\par[d]?\b/gi, '\n');
  text = text.replace(/\\line\b/gi, '\n');
  text = text.replace(/\\tab\b/gi, '\t');
  text = text.replace(/\\'([0-9a-fA-F]{2})/g, (_match, hex) => {
    try {
      return String.fromCharCode(parseInt(hex, 16));
    } catch {
      return '';
    }
  });
  text = text.replace(/\\[a-zA-Z]+(-?\d+)? ?/g, '');
  text = text.replace(/[{}]/g, '');
  return text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line, i, arr) => line.trim().length > 0 || (i > 0 && arr[i - 1].trim().length > 0))
    .join('\n')
    .trim();
}

export function extractLegacyDocText(buffer: Buffer): string {
  const chunks: string[] = [];
  let utf16Buffer = '';
  for (let i = 0; i < buffer.length - 1; i += 2) {
    const charCode = buffer.readUInt16LE(i);
    if ((charCode >= 32 && charCode <= 126) || charCode === 10 || charCode === 13 || charCode === 9) {
      utf16Buffer += String.fromCharCode(charCode);
    } else {
      if (utf16Buffer.trim().length >= 8) {
        chunks.push(utf16Buffer.trim());
      }
      utf16Buffer = '';
    }
  }
  if (utf16Buffer.trim().length >= 8) {
    chunks.push(utf16Buffer.trim());
  }

  if (chunks.join('\n').length < 80) {
    const str = buffer.toString('binary');
    const asciiMatches = str.match(/[A-Za-z0-9 ,.\-/:;()'"!?@#&*+=%]{8,}/g);
    if (asciiMatches && asciiMatches.length > 0) {
      return asciiMatches.join('\n').trim();
    }
  }

  return chunks.join('\n').trim();
}

export function resolveDocExtractorScript(): string {
  const candidates = [
    path.resolve(__dirname, '..', '..', 'python', 'doc_extractor.py'),
    path.resolve(__dirname, '..', 'python', 'doc_extractor.py'),
    path.join(process.cwd(), 'python', 'doc_extractor.py'),
    'D:\\Ninja AI\\python\\doc_extractor.py',
  ];
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require('electron');
    const appPath = electron?.app?.getAppPath?.();
    if (appPath) {
      candidates.unshift(path.join(appPath, 'python', 'doc_extractor.py'));
    }
  } catch {}
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return 'D:\\Ninja AI\\python\\doc_extractor.py';
}

export function resolvePythonExecutable(custom?: string): string {
  const trimmed = custom?.trim();
  if (trimmed && fs.existsSync(trimmed)) {
    return trimmed;
  }
  const defaultVenv = 'D:\\Ninja AI\\data\\venv\\Scripts\\python.exe';
  if (fs.existsSync(defaultVenv)) return defaultVenv;
  if (process.platform === 'win32' && fs.existsSync('D:\\python.exe')) return 'D:\\python.exe';
  return 'python';
}

export async function extractWithPython(
  filePath: string,
  pythonPath?: string,
): Promise<{ text: string; title: string }> {
  const resolvedPython = resolvePythonExecutable(pythonPath);
  const targetScript = resolveDocExtractorScript();

  return new Promise((resolve, reject) => {
    execFile(
      resolvedPython,
      [targetScript, filePath],
      {
        timeout: 30000,
        maxBuffer: 10 * 1024 * 1024,
        env: {
          ...process.env,
          PYTHONIOENCODING: 'utf-8',
          PYTHONLEGACYWINDOWSSTDIO: 'utf-8',
        },
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(`Python doc extraction failed: ${stderr?.trim() || err.message}`));
          return;
        }
        try {
          const res = JSON.parse(stdout.trim());
          if (res.ok) {
            resolve({ text: res.text, title: res.title });
          } else {
            reject(new Error(res.error || 'Unknown extraction error'));
          }
        } catch {
          reject(new Error(`Failed to parse doc_extractor output: ${stdout.slice(0, 200)}`));
        }
      },
    );
  });
}

export async function parseDocumentFile(
  filePath: string,
  pythonPath?: string,
): Promise<{ text: string; title: string }> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File does not exist on disk: ${filePath}`);
  }
  const stats = await fs.promises.stat(filePath);
  if (stats.size === 0) {
    throw new Error(`Document file is empty (0 bytes): ${path.basename(filePath)}`);
  }

  const ext = path.extname(filePath).toLowerCase();
  const title = path.basename(filePath, ext);

  // For PDF files, use Python pypdf with robust error messages
  if (ext === '.pdf') {
    try {
      return await extractWithPython(filePath, pythonPath);
    } catch (err: any) {
      throw new Error(`Unable to extract text from PDF (${path.basename(filePath)}): ${err?.message || String(err)}`);
    }
  }

  // For Word .docx files, use mammoth directly in Node, with Python fallback
  if (ext === '.docx') {
    try {
      const buffer = await fs.promises.readFile(filePath);
      const res = await mammoth.extractRawText({ buffer });
      if (res.value && res.value.trim().length > 0) {
        return { text: res.value.trim(), title };
      }
      return await extractWithPython(filePath, pythonPath);
    } catch {
      return await extractWithPython(filePath, pythonPath);
    }
  }

  // For Word .doc files, try python first, then binary fallback
  if (ext === '.doc') {
    try {
      return await extractWithPython(filePath, pythonPath);
    } catch {
      const buffer = await fs.promises.readFile(filePath);
      const text = extractLegacyDocText(buffer);
      if (text && text.trim().length > 0) {
        return { text: text.trim(), title };
      }
      throw new Error(`Unable to extract text from legacy Word .doc file: ${path.basename(filePath)}`);
    }
  }

  // For RTF files, strip RTF syntax
  if (ext === '.rtf') {
    const raw = await fs.promises.readFile(filePath, 'utf-8');
    const text = stripRtf(raw);
    if (!text || text.trim().length === 0) {
      return await extractWithPython(filePath, pythonPath);
    }
    return { text: text.trim(), title };
  }

  // Plain text, markdown, json, csv
  const buffer = await fs.promises.readFile(filePath);
  let text = buffer.toString('utf-8');
  if (text.includes('\uFFFD')) {
    text = buffer.toString('latin1');
  }
  return { text: text.trim(), title };
}

export async function parseDocumentBuffer(
  buffer: Buffer,
  filename: string,
  pythonPath?: string,
): Promise<{ text: string; title: string }> {
  let ext = path.extname(filename).toLowerCase();
  const title = path.basename(filename, ext);

  if (buffer.length === 0) {
    return { text: '', title };
  }

  // Magic bytes sniffing for reliable format detection regardless of file extension
  if (buffer.length >= 4) {
    if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
      ext = '.pdf';
    } else if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
      ext = '.docx';
    } else if (
      buffer.length >= 5 &&
      buffer[0] === 0x7b &&
      buffer[1] === 0x5c &&
      buffer[2] === 0x72 &&
      buffer[3] === 0x74 &&
      buffer[4] === 0x66
    ) {
      ext = '.rtf';
    }
  }

  if (ext === '.docx') {
    try {
      const res = await mammoth.extractRawText({ buffer });
      if (res.value && res.value.trim().length > 0) {
        return { text: res.value.trim(), title };
      }
    } catch {
      // fallback to python below
    }
  }

  if (ext === '.rtf') {
    const raw = buffer.toString('utf-8');
    const text = stripRtf(raw);
    if (text && text.trim().length > 0) {
      return { text: text.trim(), title };
    }
  }

  if (ext === '.pdf' || ext === '.docx' || ext === '.doc') {
    const tempDir = resolveTempDir();
    await fs.promises.mkdir(tempDir, { recursive: true });
    const safeFilename = path.basename(filename, ext).replace(/[^a-zA-Z0-9_\-]/g, '_') + ext;
    const tempFile = path.join(tempDir, `upload-${Date.now()}-${safeFilename}`);
    await fs.promises.writeFile(tempFile, buffer);
    try {
      const res = await parseDocumentFile(tempFile, pythonPath);
      return { text: res.text, title };
    } finally {
      void fs.promises.unlink(tempFile).catch(() => {});
    }
  }

  // Default plain text / markdown / json
  let text = buffer.toString('utf-8');
  if (text.includes('\uFFFD')) {
    text = buffer.toString('latin1');
  }
  return { text: text.trim(), title };
}
