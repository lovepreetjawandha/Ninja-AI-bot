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

export async function extractWithPython(
  filePath: string,
  pythonPath?: string,
): Promise<{ text: string; title: string }> {
  const resolvedPython =
    pythonPath && pythonPath.trim().length > 0
      ? pythonPath
      : process.platform === 'win32' && fs.existsSync('D:\\Ninja AI\\data\\venv\\Scripts\\python.exe')
        ? 'D:\\Ninja AI\\data\\venv\\Scripts\\python.exe'
        : 'python';

  const scriptPath = path.resolve(__dirname, '..', '..', 'python', 'doc_extractor.py');
  const targetScript = fs.existsSync(scriptPath)
    ? scriptPath
    : path.resolve(process.cwd(), 'python', 'doc_extractor.py');

  return new Promise((resolve, reject) => {
    execFile(
      resolvedPython,
      [targetScript, filePath],
      { timeout: 30000, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(`Python doc extraction failed: ${stderr || err.message}`));
          return;
        }
        try {
          const res = JSON.parse(stdout.trim());
          if (res.ok) {
            resolve({ text: res.text, title: res.title });
          } else {
            reject(new Error(res.error || 'Unknown extraction error'));
          }
        } catch (parseErr) {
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
  const ext = path.extname(filePath).toLowerCase();
  const title = path.basename(filePath, ext);

  // For PDF files, use Python pypdf
  if (ext === '.pdf') {
    try {
      return await extractWithPython(filePath, pythonPath);
    } catch {
      throw new Error(`Unable to extract text from PDF: ${path.basename(filePath)}`);
    }
  }

  // For Word .docx files, use mammoth directly in Node
  if (ext === '.docx') {
    try {
      const buffer = await fs.promises.readFile(filePath);
      const res = await mammoth.extractRawText({ buffer });
      return { text: res.value.trim(), title };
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
      return { text, title };
    }
  }

  // For RTF files, strip RTF syntax
  if (ext === '.rtf') {
    const raw = await fs.promises.readFile(filePath, 'utf-8');
    return { text: stripRtf(raw), title };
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
  const ext = path.extname(filename).toLowerCase();
  const title = path.basename(filename, ext);

  if (buffer.length === 0) {
    return { text: '', title };
  }

  if (ext === '.docx') {
    try {
      const res = await mammoth.extractRawText({ buffer });
      return { text: res.value.trim(), title };
    } catch {
      // fallback to python
    }
  }

  if (ext === '.rtf') {
    const raw = buffer.toString('utf-8');
    return { text: stripRtf(raw), title };
  }

  if (ext === '.pdf' || ext === '.doc') {
    const tempDir = resolveTempDir();
    await fs.promises.mkdir(tempDir, { recursive: true });
    const safeFilename = path.basename(filename).replace(/[^a-zA-Z0-9._\- ]/g, '_');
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
