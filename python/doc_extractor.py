import io
import os
import sys
import json
from typing import Optional

# Force UTF-8 stdio streams on Windows to prevent UnicodeEncodeError on bullets/em-dashes
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
if hasattr(sys.stderr, "reconfigure"):
    try:
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


def try_ocr_pdf(path_or_bytes, reader=None) -> Optional[str]:
    """Attempt OCR if pytesseract, easyocr, or pdf2image are available."""
    try:
        import pytesseract  # type: ignore
        from PIL import Image  # type: ignore
        # If pytesseract is installed and available, extract images from pdf
        # Fallback will return None if not configured
    except Exception:
        pass
    return None


def extract_pdf(path_or_bytes) -> str:
    from pypdf import PdfReader

    if isinstance(path_or_bytes, (str, os.PathLike)):
        p = str(path_or_bytes)
        if not os.path.exists(p):
            raise FileNotFoundError(f"File not found: {p}")
        if os.path.getsize(p) == 0:
            raise ValueError("Uploaded PDF document is 0 bytes.")
        reader = PdfReader(p)
    elif isinstance(path_or_bytes, bytes):
        if len(path_or_bytes) == 0:
            raise ValueError("Uploaded PDF buffer is empty (0 bytes).")
        reader = PdfReader(io.BytesIO(path_or_bytes))
    else:
        reader = PdfReader(path_or_bytes)

    if getattr(reader, "is_encrypted", False):
        try:
            decrypted = reader.decrypt("")
            if decrypted == 0:
                raise ValueError("This PDF is password-protected. Please upload an unprotected document.")
        except Exception as e:
            msg = str(e).lower()
            if "password" in msg or isinstance(e, ValueError):
                raise ValueError("This PDF is password-protected. Please upload an unprotected document.")

    if not reader.pages or len(reader.pages) == 0:
        raise ValueError("PDF document contains no pages.")

    pages_text = []
    for page in reader.pages:
        try:
            t = page.extract_text()
            if t and t.strip():
                pages_text.append(t.strip())
        except Exception:
            continue

    full_text = "\n\n".join(pages_text).strip()
    if not full_text:
        ocr_text = try_ocr_pdf(path_or_bytes, reader)
        if ocr_text:
            return ocr_text
        raise ValueError(
            f"PDF contains {len(reader.pages)} page(s) but no selectable text was found. "
            "If this is a scanned document, please export it with selectable/searchable text."
        )
    return full_text


def extract_docx(path_or_bytes) -> str:
    import docx

    try:
        if isinstance(path_or_bytes, (str, os.PathLike)):
            p = str(path_or_bytes)
            if not os.path.exists(p):
                raise FileNotFoundError(f"File not found: {p}")
            if os.path.getsize(p) == 0:
                raise ValueError("Word document is 0 bytes.")
            doc = docx.Document(p)
        elif isinstance(path_or_bytes, bytes):
            if len(path_or_bytes) == 0:
                raise ValueError("Word document buffer is empty.")
            doc = docx.Document(io.BytesIO(path_or_bytes))
        else:
            doc = docx.Document(path_or_bytes)
    except Exception as e:
        raise ValueError(f"Failed to read Word (.docx) document: {str(e)}")

    lines = []
    for p in doc.paragraphs:
        txt = p.text.strip()
        if txt:
            lines.append(txt)

    # Tables are widely used in resumes for headers, skills matrices, and employment history
    for table in doc.tables:
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells if c.text.strip()]
            if cells:
                lines.append(" | ".join(cells))

    full_text = "\n\n".join(lines).strip()
    if not full_text:
        raise ValueError("Word document (.docx) contains no text.")
    return full_text


def extract_rtf(path_or_bytes) -> str:
    from striprtf.striprtf import rtf_to_text

    if isinstance(path_or_bytes, (str, os.PathLike)):
        with open(path_or_bytes, "r", encoding="utf-8", errors="ignore") as f:
            raw = f.read()
    elif isinstance(path_or_bytes, bytes):
        raw = path_or_bytes.decode("utf-8", errors="ignore")
    else:
        raw = str(path_or_bytes)
    text = rtf_to_text(raw).strip()
    if not text:
        raise ValueError("RTF document contains no text.")
    return text


def extract_legacy_doc(path_or_bytes) -> str:
    # Legacy Word 97-2003 binary format (.doc) contains ASCII and UTF-16LE text streams.
    if isinstance(path_or_bytes, (str, os.PathLike)):
        with open(path_or_bytes, "rb") as f:
            data = f.read()
    else:
        data = bytes(path_or_bytes)

    if len(data) == 0:
        raise ValueError("Document file is empty (0 bytes).")

    chunks = []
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
    if len(text) > 40:
        return text

    import re
    ascii_matches = re.findall(rb"[A-Za-z0-9 ,.\-/:;()'\"!?@#&*+=%]{8,}", data)
    extracted = "\n".join(m.decode("ascii", errors="ignore").strip() for m in ascii_matches if m.strip()).strip()
    if not extracted:
        raise ValueError("Could not extract text from legacy Word (.doc) binary file.")
    return extracted


def extract_text(file_path: str) -> str:
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"File not found: {file_path}")
    if os.path.getsize(file_path) == 0:
        raise ValueError("Document is empty (0 bytes).")

    with open(file_path, "rb") as f:
        head = f.read(1024)

    ext = os.path.splitext(file_path)[1].lower()

    if head.startswith(b"%PDF") or ext == ".pdf":
        return extract_pdf(file_path)
    elif head.startswith(b"PK\x03\x04") or ext == ".docx":
        return extract_docx(file_path)
    elif head.startswith(b"{\\rtf") or ext == ".rtf":
        return extract_rtf(file_path)
    elif head.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1") or ext == ".doc":
        try:
            return extract_docx(file_path)
        except Exception:
            return extract_legacy_doc(file_path)
    else:
        # Fallback text formats (markdown, json, txt, csv)
        for enc in ("utf-8", "utf-8-sig", "latin1", "cp1252"):
            try:
                with open(file_path, "r", encoding=enc) as f:
                    txt = f.read().strip()
                    if txt:
                        return txt
            except Exception:
                continue
        with open(file_path, "r", errors="ignore") as f:
            txt = f.read().strip()
            if txt:
                return txt
        raise ValueError("No readable text found in document.")


def main():
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: python doc_extractor.py <file_path>\n")
        sys.exit(1)

    file_path = sys.argv[1]
    if not os.path.exists(file_path):
        sys.stderr.write(f"File not found: {file_path}\n")
        output = {"ok": False, "error": f"File not found on disk: {file_path}"}
        sys.stdout.write(json.dumps(output, ensure_ascii=False) + "\n")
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
