# -*- coding: utf-8 -*-
"""
Aperçu local des documents, sans aucune dépendance (bibliothèque standard).

  .docx / .docm   texte, titres, listes, gras/italique, tableaux, images
  .xlsx / .xlsm   feuilles en tableaux (valeurs, dates converties)
  .pptx / .pptm   diapositives : titre, textes, images
  .csv / .tsv     tableau
  texte brut      txt, md, log, json, xml, code…

Tout le HTML est produit ici à partir du contenu XML, chaque texte étant
échappé : aucun HTML venu du fichier n'est recopié tel quel.
"""

import base64
import csv
import datetime as dt
import html
import io
import mimetypes
import os
import posixpath
import re
import zipfile
import xml.etree.ElementTree as ET

MAX_TEXT = 2 * 1024 * 1024
MAX_ROWS = 1000
MAX_COLS = 60
MAX_IMAGE = 6 * 1024 * 1024
MAX_IMAGES_TOTAL = 25 * 1024 * 1024

TEXT_EXT = {
    "txt", "md", "markdown", "log", "json", "xml", "yaml", "yml", "ini", "cfg", "conf", "toml", "sql",
    "js", "ts", "py", "java", "c", "cpp", "h", "hpp", "cs", "go", "rs", "rb", "php", "html", "htm", "css",
    "sh", "bat", "ps1", "properties", "env", "rst", "tex", "srt", "vtt",
}
TABLE_EXT = {"csv", "tsv"}
WORD_EXT = {"docx", "docm"}
EXCEL_EXT = {"xlsx", "xlsm"}
PPT_EXT = {"pptx", "pptm"}

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
P = "{http://schemas.openxmlformats.org/presentationml/2006/main}"
S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
PR = "{http://schemas.openxmlformats.org/package/2006/relationships}"

esc = html.escape


class PreviewError(Exception):
    pass


def kind_of(name):
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext in WORD_EXT:
        return "word"
    if ext in EXCEL_EXT:
        return "excel"
    if ext in PPT_EXT:
        return "powerpoint"
    if ext in TABLE_EXT:
        return "table"
    if ext in TEXT_EXT:
        return "text"
    return None


def build(path):
    """Renvoie un dict {kind, html|text, ...} décrivant l'aperçu."""
    name = os.path.basename(path)
    kind = kind_of(name)
    try:
        if kind == "word":
            return {"kind": "html", "doc": "word", "html": docx_html(path)}
        if kind == "excel":
            return {"kind": "html", "doc": "excel", "html": xlsx_html(path)}
        if kind == "powerpoint":
            return {"kind": "html", "doc": "powerpoint", "html": pptx_html(path)}
        if kind == "table":
            text, truncated = read_text(path)
            return {"kind": "html", "doc": "table", "html": csv_html(text, name), "text": text, "truncated": truncated}
        if kind == "text":
            text, truncated = read_text(path)
            return {"kind": "text", "text": text, "truncated": truncated, "ext": name.rsplit(".", 1)[-1].lower()}
    except (zipfile.BadZipFile, ET.ParseError, KeyError) as err:
        raise PreviewError("files.previewFailed") from err
    raise PreviewError("files.noPreview")


# ---------------------------------------------------------------- texte
def read_text(path):
    with open(path, "rb") as fh:
        raw = fh.read(MAX_TEXT + 1)
    truncated = len(raw) > MAX_TEXT
    raw = raw[:MAX_TEXT]
    for enc in ("utf-8-sig", "utf-16") if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return raw.decode(enc), truncated
        except UnicodeDecodeError:
            continue
    return raw.decode("latin-1", "replace"), truncated


def csv_html(text, name):
    sample = text[:5000]
    delim = "\t" if name.lower().endswith(".tsv") else None
    if not delim:
        try:
            delim = csv.Sniffer().sniff(sample, delimiters=";,\t|").delimiter
        except csv.Error:
            delim = ";" if sample.count(";") > sample.count(",") else ","
    rows = []
    for i, row in enumerate(csv.reader(io.StringIO(text), delimiter=delim)):
        if i >= MAX_ROWS:
            break
        rows.append(row[:MAX_COLS])
    return table_html(rows, header=True)


def table_html(rows, header=False, numbered=False):
    if not rows:
        return '<p class="pv-empty">—</p>'
    width = max(len(r) for r in rows)
    out = ['<div class="pv-table-wrap"><table class="pv-table">']
    if numbered:
        out.append("<thead><tr><th></th>" + "".join("<th>%s</th>" % col_letter(i) for i in range(width)) + "</tr></thead>")
    out.append("<tbody>")
    for ri, row in enumerate(rows):
        cells = list(row) + [""] * (width - len(row))
        tag = "th" if header and ri == 0 else "td"
        lead = "<th class=\"rn\">%d</th>" % (ri + 1) if numbered else ""
        out.append("<tr>" + lead + "".join("<%s>%s</%s>" % (tag, esc(str(c)), tag) for c in cells) + "</tr>")
    out.append("</tbody></table></div>")
    return "".join(out)


def col_letter(i):
    s = ""
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s


# ---------------------------------------------------------------- outils zip / relations
def rels_of(z, part):
    """Relations d'une partie : {rId: chemin complet dans le zip}."""
    folder, fname = posixpath.split(part)
    rel_path = posixpath.join(folder, "_rels", fname + ".rels")
    try:
        root = ET.fromstring(z.read(rel_path))
    except KeyError:
        return {}
    out = {}
    for rel in root.iter(PR + "Relationship"):
        target = rel.get("Target", "")
        if rel.get("TargetMode") == "External":
            out[rel.get("Id")] = target
        else:
            out[rel.get("Id")] = posixpath.normpath(posixpath.join(folder, target)) if not target.startswith("/") else target[1:]
    return out


class Images:
    def __init__(self, z):
        self.z = z
        self.total = 0

    def data_uri(self, part):
        try:
            info = self.z.getinfo(part)
        except KeyError:
            return None
        if info.file_size > MAX_IMAGE or self.total + info.file_size > MAX_IMAGES_TOTAL:
            return None
        mime = mimetypes.guess_type(part)[0] or ""
        if mime not in ("image/png", "image/jpeg", "image/gif", "image/bmp", "image/webp", "image/svg+xml"):
            return None
        data = self.z.read(part)
        self.total += len(data)
        return "data:%s;base64,%s" % (mime, base64.b64encode(data).decode("ascii"))


# ---------------------------------------------------------------- Word
HEADING_RE = re.compile(r"(heading|titre|berschrift|t[ií]tulo|titolo|kop)\s*(\d)", re.I)


def docx_html(path):
    z = zipfile.ZipFile(path)
    part = "word/document.xml"
    root = ET.fromstring(z.read(part))
    rels = rels_of(z, part)
    imgs = Images(z)
    body = root.find(W + "body")
    out, list_open = [], False

    def run_html(r):
        parts = []
        for child in r:
            tag = child.tag
            if tag == W + "t":
                parts.append(esc(child.text or ""))
            elif tag == W + "tab":
                parts.append("&emsp;")
            elif tag in (W + "br", W + "cr"):
                parts.append("<br>")
            elif tag == W + "drawing" or tag.endswith("}pict"):
                for blip in child.iter(A + "blip"):
                    uri = imgs.data_uri(rels.get(blip.get(R + "embed"), ""))
                    if uri:
                        parts.append('<img src="%s" alt="">' % uri)
        txt = "".join(parts)
        rpr = r.find(W + "rPr")
        if rpr is not None and txt.strip():
            if on(rpr.find(W + "b")):
                txt = "<strong>%s</strong>" % txt
            if on(rpr.find(W + "i")):
                txt = "<em>%s</em>" % txt
            if on(rpr.find(W + "u"), off_values=("none", "0", "false")):
                txt = "<u>%s</u>" % txt
            if on(rpr.find(W + "strike")):
                txt = "<del>%s</del>" % txt
        return txt

    def para_inner(p):
        parts = []
        for child in p:
            if child.tag == W + "r":
                parts.append(run_html(child))
            elif child.tag == W + "hyperlink":
                inner = "".join(run_html(r) for r in child.iter(W + "r"))
                target = rels.get(child.get(R + "id"), "")
                if re.match(r"^(https?:|mailto:)", target, re.I):
                    parts.append('<a href="%s" target="_blank" rel="noopener noreferrer">%s</a>' % (esc(target), inner))
                else:
                    parts.append(inner)
            elif child.tag in (W + "ins", W + "smartTag", W + "sdt"):
                parts.extend(run_html(r) for r in child.iter(W + "r"))
        return "".join(parts)

    def para(p):
        ppr = p.find(W + "pPr")
        style, is_list, align = "", False, ""
        if ppr is not None:
            ps = ppr.find(W + "pStyle")
            style = ps.get(W + "val", "") if ps is not None else ""
            is_list = ppr.find(W + "numPr") is not None or "list" in style.lower()
            jc = ppr.find(W + "jc")
            if jc is not None and jc.get(W + "val") in ("center", "right", "both"):
                align = {"center": "center", "right": "right", "both": "justify"}[jc.get(W + "val")]
        inner = para_inner(p)
        m = HEADING_RE.search(style)
        if style.lower() in ("title", "titre"):
            return "h", '<h1>%s</h1>' % inner
        if m and inner:
            lvl = min(4, max(1, int(m.group(2)) + 1))
            return "h", "<h%d>%s</h%d>" % (lvl, inner, lvl)
        if is_list:
            return "li", "<li>%s</li>" % inner
        st = ' style="text-align:%s"' % align if align else ""
        return "p", ("<p%s>%s</p>" % (st, inner)) if inner else "<p class=\"pv-gap\"></p>"

    def table(tbl):
        rows = []
        for tr in tbl.findall(W + "tr"):
            cells = []
            for tc in tr.findall(W + "tc"):
                cells.append("<br>".join(x for x in (para_inner(p) for p in tc.iter(W + "p")) if x))
            rows.append("<tr>" + "".join("<td>%s</td>" % c for c in cells) + "</tr>")
        return '<div class="pv-table-wrap"><table class="pv-table">%s</table></div>' % "".join(rows)

    for el in list(body):
        if el.tag == W + "p":
            kind, h = para(el)
            if kind == "li" and not list_open:
                out.append("<ul>")
                list_open = True
            if kind != "li" and list_open:
                out.append("</ul>")
                list_open = False
            out.append(h)
        elif el.tag == W + "tbl":
            if list_open:
                out.append("</ul>")
                list_open = False
            out.append(table(el))
    if list_open:
        out.append("</ul>")
    return '<article class="pv-word">%s</article>' % "".join(out)


def on(el, off_values=("0", "false")):
    if el is None:
        return False
    val = el.get(W + "val")
    return val is None or val not in off_values


# ---------------------------------------------------------------- Excel
DATE_IDS = set(range(14, 23)) | {45, 46, 47}


def xlsx_html(path):
    z = zipfile.ZipFile(path)
    shared = []
    try:
        sroot = ET.fromstring(z.read("xl/sharedStrings.xml"))
        for si in sroot.findall(S + "si"):
            shared.append("".join(t.text or "" for t in si.iter(S + "t")))
    except KeyError:
        pass

    date_styles = set()
    try:
        st = ET.fromstring(z.read("xl/styles.xml"))
        custom = {}
        nf = st.find(S + "numFmts")
        if nf is not None:
            for f in nf.findall(S + "numFmt"):
                code = re.sub(r'"[^"]*"|\[[^\]]*\]', "", f.get("formatCode", "")).lower()
                custom[int(f.get("numFmtId"))] = bool(re.search(r"[dy]", code)) or ("m" in code and ("h" in code or "s" in code))
        xfs = st.find(S + "cellXfs")
        if xfs is not None:
            for i, xf in enumerate(xfs.findall(S + "xf")):
                fid = int(xf.get("numFmtId", "0"))
                if fid in DATE_IDS or custom.get(fid):
                    date_styles.add(i)
    except (KeyError, ValueError):
        pass

    wb_part = "xl/workbook.xml"
    wb = ET.fromstring(z.read(wb_part))
    rels = rels_of(z, wb_part)
    sheets = []
    for sh in wb.iter(S + "sheet"):
        if sh.get("state") == "hidden":
            continue
        sheets.append((sh.get("name", "?"), rels.get(sh.get(R + "id"), "")))

    out = []
    for name, part in sheets:
        try:
            root = ET.fromstring(z.read(part))
        except KeyError:
            continue
        grid, max_col = {}, 0
        for row in root.iter(S + "row"):
            r = int(row.get("r", "0")) or (max(grid) + 1 if grid else 1)
            if r > MAX_ROWS:
                break
            for c in row.findall(S + "c"):
                ref = c.get("r", "")
                letters = re.match(r"[A-Z]+", ref)
                col = col_index(letters.group(0)) if letters else 0
                if col >= MAX_COLS:
                    continue
                grid.setdefault(r, {})[col] = cell_value(c, shared, date_styles)
                max_col = max(max_col, col + 1)
        rows = []
        if grid:
            last = max(grid)
            # Retire les dernières lignes entièrement vides
            for r in range(1, last + 1):
                rows.append([grid.get(r, {}).get(ci, "") for ci in range(max_col)])
            while rows and not any(str(x).strip() for x in rows[-1]):
                rows.pop()
        out.append('<section class="pv-sheet"><h3>%s</h3>%s</section>' % (esc(name), table_html(rows, numbered=True) if rows else '<p class="pv-empty">—</p>'))
    return '<div class="pv-excel">%s</div>' % "".join(out)


def col_index(letters):
    n = 0
    for ch in letters:
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def cell_value(c, shared, date_styles):
    t = c.get("t")
    v = c.find(S + "v")
    if t == "inlineStr":
        return "".join(x.text or "" for x in c.iter(S + "t"))
    if v is None or v.text is None:
        return ""
    raw = v.text
    if t == "s":
        try:
            return shared[int(raw)]
        except (ValueError, IndexError):
            return ""
    if t == "b":
        return "TRUE" if raw == "1" else "FALSE"
    if t in ("str", "e"):
        return raw
    try:
        num = float(raw)
    except ValueError:
        return raw
    if int(c.get("s", "0") or 0) in date_styles and 0 < num < 2958466:
        base = dt.datetime(1899, 12, 30) + dt.timedelta(days=num)
        return base.strftime("%d/%m/%Y %H:%M") if num % 1 else base.strftime("%d/%m/%Y")
    if num.is_integer():
        return str(int(num))
    return ("%.10g" % num)


# ---------------------------------------------------------------- PowerPoint
def pptx_html(path):
    z = zipfile.ZipFile(path)
    pres_part = "ppt/presentation.xml"
    pres = ET.fromstring(z.read(pres_part))
    rels = rels_of(z, pres_part)
    imgs = Images(z)
    slides = []
    lst = pres.find(P + "sldIdLst")
    if lst is not None:
        for sid in lst.findall(P + "sldId"):
            part = rels.get(sid.get(R + "id"))
            if part:
                slides.append(part)
    out = []
    for n, part in enumerate(slides, 1):
        try:
            root = ET.fromstring(z.read(part))
        except KeyError:
            continue
        srels = rels_of(z, part)
        title, blocks, pics = "", [], []
        for sp in root.iter(P + "sp"):
            ph = sp.find(".//" + P + "ph")
            is_title = ph is not None and ph.get("type") in ("title", "ctrTitle")
            tx = sp.find(P + "txBody")
            if tx is None:
                continue
            paras = []
            for p in tx.findall(A + "p"):
                text = "".join(esc(t.text or "") for t in p.iter(A + "t"))
                if not text.strip():
                    continue
                ppr = p.find(A + "pPr")
                lvl = int(ppr.get("lvl", "0")) if ppr is not None else 0
                paras.append((lvl, text))
            if not paras:
                continue
            if is_title and not title:
                title = " ".join(t for _, t in paras)
            else:
                blocks.append("<ul>%s</ul>" % "".join('<li style="margin-left:%dem">%s</li>' % (lvl * 1.2, t) for lvl, t in paras))
        for blip in root.iter(A + "blip"):
            uri = imgs.data_uri(srels.get(blip.get(R + "embed"), ""))
            if uri:
                pics.append('<img src="%s" alt="">' % uri)
        out.append('<section class="pv-slide"><span class="pv-slide-n">%d</span>%s%s%s</section>' % (
            n, "<h3>%s</h3>" % title if title else "", "".join(blocks),
            '<div class="pv-slide-imgs">%s</div>' % "".join(pics) if pics else ""))
    return '<div class="pv-ppt">%s</div>' % ("".join(out) or '<p class="pv-empty">—</p>')
