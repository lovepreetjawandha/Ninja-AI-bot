import io
import os
import sys
import json
from typing import Optional


def extract_pdf(path_or_bytes) -> str:
    from pypdf import PdfReader
    if isinstance(path_or_bytes, (str, bytes, os.PathLike)):
        reader = PdfReader(path_or_bytes)
    else:
        reader = PdfReader(io.BytesIO(path_or_bytes))
    pages_text = []
    for page in reader.pages:
        t = page.extract_text()
        if t:
            pages_text.append(t.strip())
    return "\n\n".join(pages_text).strip()


def extract_docx(path_or_bytes) -> str:
    import docx
    if isinstance(path_or_bytes, (str, bytes, os.PathLike)):
        doc = docx.Document(path_or_bytes)
    else:
        doc = docx.Document(io.BytesIO(path_or_bytes))
    paragraphs = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
    return "\n\n".join(paragraphs).strip()


def extract_rtf(path_or_bytes) -> str:
    from striprtf.striprtf import rtf_to_text
    if isinstance(path_or_bytes, (str, os.PathLike)):
        with open(path_or_bytes, "r", encoding="utf-8", errors="ignore") as f:
            raw = f.read()
    elif isinstance(path_or_bytes, bytes):
        raw = path_or_bytes.decode("utf-8", errors="ignore")
    else:
        raw = str(path_or_bytes)
    return rtf_to_text(raw).strip()


def extract_legacy_doc(path_or_bytes) -> str:
    # Legacy Word 97-2003 binary format (.doc) contains ASCII and UTF-16LE text streams.
    if isinstance(path_or_bytes, (str, os.PathLike)):
        with open(path_or_bytes, "rb") as f:
            data = f.read()
    else:
        data = bytes(path_or_bytes)

    chunks = []
    # UTF-16LE extraction
    current = []
    for i in range(0, len(data) - 1, 2):
        code = data[i] | (data[i + 1] << 8)
        if (32 <= code <= 126) or code in (9, 10, 13):
            current.append(chr(code))
        else:
            if len(current) >= 8:
                chunks.append("".join(current).strip())
            current = []
    if len(current) >= 8:
        chunks.append("".join(current).strip())

    text = "\n".join(c for c in chunks if c).strip()
    if len(text) > 50:
        return text

    # ASCII fallback
    import re
    ascii_matches = re.findall(rb"[A-Za-z0-9 ,.\-/:;()'\"!?@#&*+=%]{8,}", data)
    return "\n".join(m.decode("ascii", errors="ignore").strip() for m in ascii_matches if m.strip()).strip()


def extract_text(file_path: str) -> str:
    ext = os.path.splitext(file_path)[1].lower()
    if ext == ".pdf":
        return extract_pdf(file_path)
    elif ext == ".docx":
        return extract_docx(file_path)
    elif ext == ".doc":
        try:
            return extract_docx(file_path)
        except Exception:
            return extract_legacy_doc(file_path)
    elif ext == ".rtf":
        return extract_rtf(file_path)
    else:
        # Fallback text
        for enc in ("utf-8", "latin1", "cp1252"):
            try:
                with open(file_path, "r", encoding=enc) as f:
                    return f.read().strip()
            except Exception:
                continue
        with open(file_path, "r", errors="ignore") as f:
            return f.read().strip()


def main():
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: python doc_extractor.py <file_path>\n")
        sys.exit(1)

    file_path = sys.argv[1]
    if not os.path.exists(file_path):
        sys.stderr.write(f"File not found: {file_path}\n")
        sys.exit(1)

    try:
        title = os.path.splitext(os.path.basename(file_path))[0]
        text = extract_text(file_path)
        output = {"ok": True, "title": title, "text": text}
        sys.stdout.write(json.dumps(output, ensure_ascii=False) + "\n")
    except Exception as e:
        output = {"ok": False, "error": str(e)}
        sys.stdout.write(json.dumps(output, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
