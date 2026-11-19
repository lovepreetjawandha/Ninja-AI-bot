import fs from 'node:fs';
import path from 'node:path';
import { PDFParse } from 'pdf-parse';
import mammoth from 'mammoth';

export function stripRtf(rtf: string): string {
  // Remove font tables, color tables, stylesheet groups
  let text = rtf.replace(/\{\\\*?[^{}]+?\}/g, '');
  // Replace newlines and paragraph breaks
  text = text.replace(/\\par[d]?\b/gi, '\n');
  text = text.replace(/\\line\b/gi, '\n');
  text = text.replace(/\\tab\b/gi, '\t');
  // Hex escape sequences like \'e9 -> character
  text = text.replace(/\\'([0-9a-fA-F]{2})/g, (_match, hex) => {
    try {
      return String.fromCharCode(parseInt(hex, 16));
    } catch {
      return '';
    }
  });
  // Strip all remaining RTF tags: \b, \i, \fs24, \cf0, etc.
  text = text.replace(/\\[a-zA-Z]+(-?\d+)? ?/g, '');
  // Strip lingering curly braces
  text = text.replace(/[{}]/g, '');
  // Clean up whitespace
  return text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line, i, arr) => line.trim().length > 0 || (i > 0 && arr[i - 1].trim().length > 0))
    .join('\n')
    .trim();
}

export function extractLegacyDocText(buffer: Buffer): string {
  // Legacy Word 97-2003 binary format (.doc) contains raw ASCII and UTF-16LE strings.
  // Extract continuous printable text blocks.
  const str = buffer.toString('binary');
  const chunks: string[] = [];
  
  // Try UTF-16LE text extraction
  let utf16Buffer = '';
  for (let i = 0; i < buffer.length - 1; i += 2) {
    const charCode = buffer.readUInt16LE(i);
    if ((charCode >= 32 && charCode <= 126) || charCode === 10 || charCode === 13 || charCode === 9) {
      utf16Buffer += String.fromCharCode(charCode);
    } else {
      if (utf16Buffer.trim().length >= 10) {
        chunks.push(utf16Buffer.trim());
      }
      utf16Buffer = '';
    }
  }
  if (utf16Buffer.trim().length >= 10) {
    chunks.push(utf16Buffer.trim());
  }

  // Try ASCII extraction if UTF-16LE yielded little
  if (chunks.join('\n').length < 100) {
    const asciiMatches = str.match(/[A-Za-z0-9 ,.\-/:;()'"!?@#&*+=%]{8,}/g);
    if (asciiMatches && asciiMatches.length > 0) {
      return asciiMatches.join('\n').trim();
    }
  }

  return chunks.join('\n').trim();
}

export async function parseDocumentBuffer(
  buffer: Buffer,
  filename: string,
): Promise<{ text: string; title: string }> {
  const ext = path.extname(filename).toLowerCase();
  const title = path.basename(filename, ext);

  if (buffer.length === 0) {
    return { text: '', title };
  }

  try {
    switch (ext) {
      case '.pdf': {
        const parser = new PDFParse({ data: buffer });
        try {
          const res = await parser.getText();
          const text = res.text ? res.text.trim() : '';
          return { text, title };
        } finally {
          await parser.destroy();
        }
      }

      case '.docx': {
        const result = await mammoth.extractRawText({ buffer });
        const text = result.value ? result.value.trim() : '';
        return { text, title };
      }

      case '.doc': {
        // First try mammoth in case it is actually a modern docx renamed to .doc
        try {
          const mRes = await mammoth.extractRawText({ buffer });
          if (mRes.value && mRes.value.trim().length > 50) {
            return { text: mRes.value.trim(), title };
          }
        } catch {
          // Fall through to binary extractor
        }
        const text = extractLegacyDocText(buffer);
        return { text, title };
      }

      case '.rtf': {
        const raw = buffer.toString('utf-8');
        const text = stripRtf(raw);
        return { text, title };
      }

      case '.txt':
      case '.md':
      case '.markdown':
      case '.json':
      case '.csv':
      case '.html':
      case '.xml':
      default: {
        // Plain text decoding (UTF-8, with fallback to latin1)
        let text = buffer.toString('utf-8');
        if (text.includes('\uFFFD')) {
          text = buffer.toString('latin1');
        }
        return { text: text.trim(), title };
      }
    }
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse ${filename}: ${errorMsg}`);
  }
}

export async function parseDocumentFile(filePath: string): Promise<{ text: string; title: string }> {
  const buffer = await fs.promises.readFile(filePath);
  return parseDocumentBuffer(buffer, path.basename(filePath));
}
