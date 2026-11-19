import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { stripRtf, extractLegacyDocText, parseDocumentBuffer, parseDocumentFile } from '../../main/docParser';

describe('docParser', () => {
  const testDir = path.resolve('D:/Ninja AI/data/tmp/test_fixtures_vitest');

  beforeAll(async () => {
    await fs.promises.mkdir(testDir, { recursive: true });

    // 1. Plain text & Markdown
    await fs.promises.writeFile(path.join(testDir, 'resume.txt'), 'David Lee - Cloud Architect\nKubernetes, Terraform, GCP, Docker');
    await fs.promises.writeFile(path.join(testDir, 'resume.md'), '# Sarah Connor - Security Engineer\nOWASP, Penetration Testing, IAM');

    // 2. RTF
    await fs.promises.writeFile(
      path.join(testDir, 'resume.rtf'),
      '{\\rtf1\\ansi\\deff0 {\\fonttbl {\\f0 Calibri;}} \\f0\\fs24 Alex Morgan - Machine Learning Engineer\\par PyTorch, CUDA, Whisper\\par}',
    );

    // 3. PDF
    const pdfBytes = Buffer.from(
      '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n4 0 obj\n<< /Length 72 >>\nstream\nBT\n/F1 24 Tf\n100 700 Td\n(Michael Scott - Regional Manager and Sales Director) Tj\nET\nendstream\nendobj\n5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\nxref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000244 00000 n \n0000000366 00000 n \ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n445\n%%EOF\n',
    );
    await fs.promises.writeFile(path.join(testDir, 'resume.pdf'), pdfBytes);

    // 4. DOCX via python-docx in venv
    const pyExe = 'D:\\Ninja AI\\data\\venv\\Scripts\\python.exe';
    const pyScript = `import docx
d = docx.Document()
d.add_heading('John Doe - Senior Full Stack Engineer', 0)
d.add_paragraph('Experienced in React, TypeScript, Python, and AWS.')
d.save(r'${path.join(testDir, 'resume.docx')}')
`;
    try {
      execFileSync(pyExe, ['-c', pyScript]);
    } catch {
      // fallback
    }
  });

  afterAll(async () => {
    try {
      await fs.promises.rm(testDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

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

  it('extracts text from legacy binary Word doc buffers', () => {
    // Generate a minimal mock buffer with UTF-16LE text stream
    const str = 'Software Engineer Candidate Profile Summary';
    const buf = Buffer.alloc(str.length * 2);
    for (let i = 0; i < str.length; i++) {
      buf.writeUInt16LE(str.charCodeAt(i), i * 2);
    }
    const extracted = extractLegacyDocText(buf);
    expect(extracted).toContain('Software Engineer Candidate Profile Summary');
  });

  it('extracts text from real DOCX, PDF, RTF, TXT, and MD files on disk', async () => {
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
