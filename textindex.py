"""Harmos — recherche dans le contenu des fichiers (bibliothèque standard seule).

Extrait le texte des documents du dossier Files (Word, Excel, PowerPoint,
OpenDocument, PDF simples, texte, CSV, Markdown, HTML…), le garde en cache
(.fileindex.json, mis à jour seulement pour les fichiers modifiés) et cherche
tous les mots demandés, sans tenir compte des accents ni des majuscules.
"""
import html
import json
import os
import re
import threading
import unicodedata
import zipfile
import zlib
import xml.etree.ElementTree as ET

MAX_CHARS = 300_000          # texte gardé par fichier
MAX_BYTES = 40 * 1024 * 1024  # fichiers plus gros : ignorés
TEXT_EXT = {".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".log", ".xml", ".yml", ".yaml", ".ini", ".cfg",
            ".py", ".js", ".css", ".sql", ".sh", ".bat", ".ps1", ".rst", ".tex"}
HTML_EXT = {".html", ".htm"}
VERSION = 2
_LOCK = threading.Lock()


def norm(s):
    s = unicodedata.normalize("NFD", s or "")
    return "".join(c for c in s if unicodedata.category(c) != "Mn").lower()


# ----------------------------------------------------------------------------- extraction
def _read_text(path):
    with open(path, "rb") as f:
        raw = f.read(MAX_CHARS * 4)
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return ""


def _xml_text(data, tags, para_tags=()):
    """Texte des éléments `tags` (noms locaux), avec un saut de ligne à la fin de chaque `para_tags`."""
    out = []
    try:
        for ev, el in ET.iterparse(__import__("io").BytesIO(data), events=("end",)):
            name = el.tag.rsplit("}", 1)[-1]
            if name in tags and el.text:
                out.append(el.text)
            elif name in ("tab",):
                out.append(" ")
            if name in para_tags:
                out.append("\n")
            el.clear()
    except ET.ParseError:
        pass
    return "".join(out)


def _docx(path):
    with zipfile.ZipFile(path) as z:
        parts = [n for n in z.namelist() if re.match(r"word/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$", n)]
        return "\n".join(_xml_text(z.read(n), {"t"}, {"p"}) for n in sorted(parts, key=lambda n: n != "word/document.xml"))


def _xlsx(path):
    with zipfile.ZipFile(path) as z:
        out = []
        if "xl/sharedStrings.xml" in z.namelist():
            out.append(_xml_text(z.read("xl/sharedStrings.xml"), {"t"}, {"si"}))
        for n in sorted(x for x in z.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml$", x)):
            # valeurs numériques et textes en ligne
            out.append(_xml_text(z.read(n), {"v", "t"}, {"c"}))
        return "\n".join(out)


def _pptx(path):
    with zipfile.ZipFile(path) as z:
        slides = sorted((x for x in z.namelist() if re.match(r"ppt/(slides/slide|notesSlides/notesSlide)\d+\.xml$", x)),
                        key=lambda n: int(re.findall(r"\d+", n)[-1]))
        return "\n".join(_xml_text(z.read(n), {"t"}, {"p"}) for n in slides)


def _odf(path):
    with zipfile.ZipFile(path) as z:
        return _xml_text(z.read("content.xml"), {"p", "h", "span", "s"}, {"p", "h"}) if "content.xml" in z.namelist() else ""


_PDF_STREAM = re.compile(rb"stream\r?\n(.*?)\r?\nendstream", re.S)
_PDF_STR = re.compile(rb"\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>")


def _pdf_unescape(b):
    out, i = bytearray(), 0
    while i < len(b):
        c = b[i]
        if c == 0x5C and i + 1 < len(b):
            n = b[i + 1]
            m = {ord("n"): 10, ord("r"): 13, ord("t"): 9, ord("b"): 8, ord("f"): 12}.get(n)
            if m is not None:
                out.append(m); i += 2; continue
            if 48 <= n <= 55:
                j = i + 1
                while j < len(b) and j < i + 4 and 48 <= b[j] <= 55:
                    j += 1
                out.append(int(b[i + 1:j], 8) & 0xFF); i = j; continue
            if n in (10, 13):
                i += 2; continue
            out.append(n); i += 2; continue
        out.append(c); i += 1
    return bytes(out)


def _pdf_decode(b):
    if b.startswith(b"\xfe\xff"):
        return b[2:].decode("utf-16-be", "ignore")
    return b.decode("latin-1")


def _pdf(path):
    """Texte des PDF « simples » (polices standard) : opérateurs Tj / TJ des flux de page."""
    with open(path, "rb") as f:
        data = f.read(MAX_BYTES)
    out = []
    for m in _PDF_STREAM.finditer(data):
        raw = m.group(1)
        try:
            raw = zlib.decompress(raw)
        except zlib.error:
            pass
        if b"Tj" not in raw and b"TJ" not in raw:
            continue
        for line in re.split(rb"(?:ET|T\*|Td|TD|'|\")", raw):
            parts = []
            for s in _PDF_STR.findall(line):
                if s.startswith(b"("):
                    parts.append(_pdf_decode(_pdf_unescape(s[1:-1])))
                else:
                    hx = re.sub(rb"\s", b"", s[1:-1])
                    try:
                        bb = bytes.fromhex(hx.decode())
                        parts.append(bb.decode("utf-16-be", "ignore") if len(bb) % 2 == 0 and bb[:1] == b"\x00" else bb.decode("latin-1"))
                    except ValueError:
                        pass
            if parts:
                out.append("".join(parts))
    text = "\n".join(out)
    return "".join(c for c in text if c.isprintable() or c in "\n\t")


def extract(path):
    ext = os.path.splitext(path)[1].lower()
    try:
        if os.path.getsize(path) > MAX_BYTES:
            return ""
        if ext in TEXT_EXT:
            return _read_text(path)
        if ext in HTML_EXT:
            return html.unescape(re.sub(r"(?s)<(script|style).*?</\1>|<[^>]+>", " ", _read_text(path)))
        if ext in (".docx", ".docm", ".dotx"):
            return _docx(path)
        if ext in (".xlsx", ".xlsm"):
            return _xlsx(path)
        if ext in (".pptx", ".pptm"):
            return _pptx(path)
        if ext in (".odt", ".ods", ".odp"):
            return _odf(path)
        if ext == ".pdf":
            return _pdf(path)
    except (OSError, zipfile.BadZipFile, KeyError, ValueError, RuntimeError):
        return ""
    return ""


# ----------------------------------------------------------------------------- index
class Index:
    def __init__(self, files_dir, cache_path):
        self.files_dir = files_dir
        self.cache_path = cache_path
        self.entries = {}
        try:
            with open(cache_path, encoding="utf-8") as f:
                data = json.load(f)
            if data.get("version") == VERSION:
                self.entries = data.get("files", {})
        except (OSError, ValueError):
            pass

    def refresh(self):
        """Met à jour l'index : seuls les fichiers nouveaux ou modifiés sont relus."""
        with _LOCK:
            seen, changed = set(), False
            for root, dirs, files in os.walk(self.files_dir):
                dirs[:] = [d for d in dirs if not d.startswith(".")]
                for name in files:
                    if name.startswith("."):
                        continue
                    full = os.path.join(root, name)
                    rel = os.path.relpath(full, self.files_dir).replace(os.sep, "/")
                    try:
                        st = os.stat(full)
                    except OSError:
                        continue
                    seen.add(rel)
                    e = self.entries.get(rel)
                    if e and e.get("m") == int(st.st_mtime) and e.get("s") == st.st_size:
                        continue
                    text = re.sub(r"[ \t\r\f\v]+", " ", extract(full))
                    text = re.sub(r"\n\s*\n+", "\n", text).strip()[:MAX_CHARS]
                    self.entries[rel] = {"m": int(st.st_mtime), "s": st.st_size, "t": text}
                    changed = True
            for rel in list(self.entries):
                if rel not in seen:
                    del self.entries[rel]
                    changed = True
            if changed:
                tmp = self.cache_path + ".tmp"
                try:
                    with open(tmp, "w", encoding="utf-8") as f:
                        json.dump({"version": VERSION, "files": self.entries}, f, ensure_ascii=False)
                    os.replace(tmp, self.cache_path)
                except OSError:
                    pass

    def search(self, query, limit=60):
        terms = [w for w in re.split(r"\s+", norm(query).strip()) if len(w) >= 2]
        if not terms:
            return []
        self.refresh()
        results = []
        for rel, e in self.entries.items():
            text = e.get("t") or ""
            if not text:
                continue
            low = norm(text)
            if len(low) != len(text):          # normalisation qui change la longueur : on garde l'original
                low = text.lower()
            if not all(w in low for w in terms):
                continue
            hits = sum(low.count(w) for w in terms)
            pos = low.find(terms[0])
            a = max(0, pos - 70)
            b = min(len(text), pos + 150)
            snippet = ("…" if a > 0 else "") + text[a:b].replace("\n", " · ") + ("…" if b < len(text) else "")
            results.append({"path": rel, "hits": hits, "snippet": snippet})
        results.sort(key=lambda r: -r["hits"])
        return results[:limit]

    def stats(self):
        return {"files": len(self.entries), "withText": sum(1 for e in self.entries.values() if e.get("t"))}
