import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { stripRtf, extractLegacyDocText, parseDocumentBuffer, parseDocumentFile } from '../../main/docParser';

describe('docParser', () => {
  it('strips RTF syntax correctly to extract clean text', () => {
    const sampleRtf = `{\\rtf1\\ansi\\ansicpg1252\\deff0\\nouicompat\\deflang1033{\\fonttbl{\\f0\\fnil\\fcharset0 Calibri;}}
{\\*\\generator Riched20 10.0.19041}\\viewkind4\\uc1 
\\pard\\sa200\\sl276\\slmult1\\b\\f0\\fs28\\lang9 John Doe - Senior Backend Engineer\\b0\\fs22\\par
5+ years experience in Python, Go, and Kubernetes.\\par
Led migration to AWS ECS resulting in 40% cost reduction.\\par
}`;

    const parsed = stripRtf(sampleRtf);
    expect(parsed).toContain('John Doe - Senior Backend Engineer');
    expect(parsed).toContain('5+ years experience in Python, Go, and Kubernetes.');
    expect(parsed).toContain('Led migration to AWS ECS resulting in 40% cost reduction.');
    expect(parsed).not.toContain('\\rtf1');
    expect(parsed).not.toContain('\\fonttbl');
  });

  it('parses plain text and markdown buffers correctly', async () => {
    const md = '# Jane Smith\\nStaff AI Engineer\\nSpecialized in LLM fine-tuning.';
    const buf = Buffer.from(md, 'utf-8');
    const result = await parseDocumentBuffer(buf, 'Jane_Smith_Resume.md');
    expect(result.title).toBe('Jane_Smith_Resume');
    expect(result.text).toBe(md);
  });

  it('handles empty buffer gracefully', async () => {
    const buf = Buffer.alloc(0);
    const result = await parseDocumentBuffer(buf, 'empty.txt');
    expect(result.title).toBe('empty');
    expect(result.text).toBe('');
  });

  it('extracts text from real DOCX, PDF, RTF, TXT, and MD files on disk', async () => {
    const testDir = path.resolve('D:/Ninja AI/data/tmp/test_docs');

    const docxResult = await parseDocumentFile(path.join(testDir, 'resume.docx'));
    expect(docxResult.title).toBe('resume');
    expect(docxResult.text).toContain('John Doe - Senior Full Stack Engineer');

    const pdfResult = await parseDocumentFile(path.join(testDir, 'resume.pdf'));
    expect(pdfResult.title).toBe('resume');
    expect(pdfResult.text).toContain('Michael Scott - Regional Manager');

    const rtfResult = await parseDocumentFile(path.join(testDir, 'resume.rtf'));
    expect(rtfResult.title).toBe('resume');
    expect(rtfResult.text).toContain('Alex Morgan - Machine Learning Engineer');

    const txtResult = await parseDocumentFile(path.join(testDir, 'resume.txt'));
    expect(txtResult.title).toBe('resume');
    expect(txtResult.text).toContain('David Lee - Cloud Architect');

    const mdResult = await parseDocumentFile(path.join(testDir, 'resume.md'));
    expect(mdResult.title).toBe('resume');
    expect(mdResult.text).toContain('Sarah Connor - Security Engineer');
  });
});
