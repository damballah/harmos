"""Harmos — export d'une tâche, d'une note ou d'un article en PDF, Word (.docx) ou texte,
et livre du wiki (PDF ou Word) avec table des matières.

Le navigateur décrit le document (titre, sous-titre, informations, sections en
Markdown ou en listes) ; ce module l'écrit dans le format demandé, avec la
bibliothèque standard seule.

    doc = {
      "title": "...", "subtitle": "...", "footer": "Harmos · T-0001", "lang": "fr-FR",
      "meta": [["Échéance", "mardi 8 décembre 2026"], ...],
      "sections": [{"h": "Description", "md": "## ..."}, {"h": "Historique", "items": ["...", "..."]}]
    }
"""
import base64
import io
import re
import zipfile
from urllib.parse import unquote

import docimages
from datetime import datetime, timezone
from xml.sax.saxutils import escape

_BAD = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f]")


def clean(s):
    return _BAD.sub("", str(s if s is not None else ""))


# ----------------------------------------------------------------------------- Markdown → blocs
# Bloc : (type, niveau, segments) — type parmi h, p, li, ol, task, quote, code, hr
# Segment : (texte, gras, italique, code)
_IMG_FULL = re.compile(r"!\[([^\]\n]*)\]\(file:((?:[^()\s]|\([^()\s]*\))+)\)(?:\{width=(\d+)\})?")
_IMG = re.compile(r"!\[([^\]]*)\]\(file:[^)]*\)(\{[^}]*\})?")
_LINK_FILE = re.compile(r"\[([^\]]*)\]\(file:((?:[^()\s]|\([^()\s]*\))+)\)")
_LINK = re.compile(r"\[([^\]]+)\]\((https?://[^)\s]+)\)")
_INLINE = re.compile(r"(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)")


def inline(text, image_label="Image"):
    text = _IMG.sub(lambda m: "[%s : %s]" % (image_label, m.group(1) or "?"), text)
    text = _LINK_FILE.sub(lambda m: m.group(1), text)
    text = _LINK.sub(lambda m: m.group(1) if m.group(1) == m.group(2) else "%s (%s)" % (m.group(1), m.group(2)), text)
    out = []
    for part in _INLINE.split(text):
        if not part:
            continue
        if (part.startswith("**") and part.endswith("**")) or (part.startswith("__") and part.endswith("__")):
            out.append((part[2:-2], True, False, False))
        elif part.startswith("`") and part.endswith("`"):
            out.append((part[1:-1], False, False, True))
        elif len(part) > 2 and part[0] in "*_" and part[-1] == part[0]:
            out.append((part[1:-1], False, True, False))
        else:
            out.append((part, False, False, False))
    return out


def _decode_path(enc):
    return "/".join(unquote(x) for x in str(enc).split("/"))


def blocks(md, image_label="Image", images=False):
    """Blocs du texte Markdown. Avec images=True, une image seule sur sa ligne (ou au milieu
    d'un paragraphe) devient un bloc ("img", largeur demandée, [(légende, chemin)])."""
    out, para, code = [], [], None
    def flush():
        if para:
            out.append(("p", 0, inline(" ".join(para), image_label)))
            para.clear()
    for raw in clean(md).replace("\r\n", "\n").split("\n"):
        line = raw.rstrip()
        if code is not None:
            if line.strip().startswith("```"):
                out.append(("code", 0, [("\n".join(code), False, False, True)])); code = None
            else:
                code.append(raw)
            continue
        s = line.strip()
        if s.startswith("```"):
            flush(); code = []; continue
        if not s:
            flush(); continue
        m = re.match(r"^(#{1,6})\s+(.*)$", s)
        if m:
            flush(); out.append(("h", min(3, len(m.group(1))), inline(m.group(2), image_label))); continue
        if re.match(r"^(-{3,}|\*{3,}|_{3,})$", s):
            flush(); out.append(("hr", 0, [])); continue
        indent = (len(line) - len(line.lstrip())) // 2
        m = re.match(r"^[-*+]\s+\[([ xX])\]\s+(.*)$", s)
        if m:
            flush(); out.append(("task", indent, [("☑ " if m.group(1).lower() == "x" else "☐ ", False, False, False)] + inline(m.group(2), image_label))); continue
        m = re.match(r"^[-*+]\s+(.*)$", s)
        if m:
            flush(); out.append(("li", indent, inline(m.group(1), image_label))); continue
        m = re.match(r"^(\d+)[.)]\s+(.*)$", s)
        if m:
            flush(); out.append(("ol", indent, [(m.group(1) + ". ", False, False, False)] + inline(m.group(2), image_label))); continue
        if s.startswith(">"):
            flush(); out.append(("quote", 0, inline(s.lstrip("> "), image_label))); continue
        if s.startswith("|") and s.endswith("|"):
            if re.match(r"^\|[\s:|-]+\|$", s):
                continue
            flush(); out.append(("p", 0, inline("  ·  ".join(c.strip() for c in s.strip("|").split("|")), image_label))); continue
        if images and _IMG_FULL.search(s):
            flush()
            last = 0
            for m in _IMG_FULL.finditer(s):
                before = s[last:m.start()].strip()
                if before:
                    out.append(("p", 0, inline(before, image_label)))
                out.append(("img", int(m.group(3) or 0), [(m.group(1), _decode_path(m.group(2)))]))
                last = m.end()
            after = s[last:].strip()
            if after:
                out.append(("p", 0, inline(after, image_label)))
            continue
        para.append(s)
    if code is not None:
        out.append(("code", 0, [("\n".join(code), False, False, True)]))
    flush()
    return out


def section_blocks(sec, image_label, images=False):
    if sec.get("md") is not None:
        return blocks(sec.get("md") or "", image_label, images)
    return [("li", 0, inline(clean(x), image_label)) for x in sec.get("items") or []]


# ----------------------------------------------------------------------------- texte
def to_txt(doc):
    il = doc.get("imageLabel") or "Image"
    lines = [clean(doc.get("title")), "=" * min(80, max(8, len(clean(doc.get("title")))))]
    if doc.get("subtitle"):
        lines.append(clean(doc["subtitle"]))
    lines.append("")
    meta = [(clean(a), clean(b)) for a, b in doc.get("meta") or [] if b]
    if meta:
        w = max(len(a) for a, _ in meta)
        lines += ["%s : %s" % (a.ljust(w), b) for a, b in meta] + [""]
    for sec in doc.get("sections") or []:
        h = clean(sec.get("h"))
        lines += [h, "-" * min(80, max(4, len(h)))]
        bl = section_blocks(sec, il)
        if not bl:
            lines.append(clean(sec.get("empty") or "—"))
        for kind, lvl, segs in bl:
            text = "".join(s[0] for s in segs)
            pad = "  " * lvl
            if kind == "h":
                lines += ["", text.upper() if lvl == 1 else text, ""]
            elif kind == "li":
                lines.append(pad + "• " + text)
            elif kind in ("ol", "task"):
                lines.append(pad + text)
            elif kind == "quote":
                lines.append("> " + text)
            elif kind == "code":
                lines += ["    " + x for x in text.split("\n")]
            elif kind == "hr":
                lines.append("—" * 20)
            else:
                lines += [text, ""]
        lines.append("")
    if doc.get("footer"):
        lines += ["—", clean(doc["footer"])]
    return ("\n".join(lines).rstrip() + "\n").encode("utf-8-sig")


def logo_bytes(doc):
    """Le logo envoyé par le navigateur (PNG en base64, éventuellement en « data URL »)."""
    raw = str(doc.get("logo") or "")
    if not raw or len(raw) > 3_000_000:
        return None
    try:
        data = base64.b64decode(raw.split(",")[-1], validate=False)
    except ValueError:
        return None
    return data if data.startswith(b"\x89PNG") else None


# ----------------------------------------------------------------------------- Word (.docx)
W_NS = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
        'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
        'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"')
EMU_PX = 9525                      # 1 pixel à 96 ppp
DOCX_MAX_W = 5715000               # 6,25 pouces : largeur utile de la page
DOCX_MAX_H = 7800000


def _w_runs(segs, size=None, color=None):
    out = []
    for text, b, i, c in segs:
        rpr = ""
        if b: rpr += "<w:b/>"
        if i: rpr += "<w:i/>"
        if c: rpr += '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="F1F3F6"/>'
        if color: rpr += '<w:color w:val="%s"/>' % color
        if size: rpr += '<w:sz w:val="%d"/><w:szCs w:val="%d"/>' % (size, size)
        parts = clean(text).split("\n")
        for k, part in enumerate(parts):
            if k:
                out.append("<w:r>%s<w:br/></w:r>" % ("<w:rPr>%s</w:rPr>" % rpr if rpr else ""))
            out.append('<w:r>%s<w:t xml:space="preserve">%s</w:t></w:r>' % ("<w:rPr>%s</w:rPr>" % rpr if rpr else "", escape(part)))
    return "".join(out)


def _w_p(segs, style=None, ind=0, keep=False, spacing=None, size=None, color=None, extra=""):
    ppr = ""
    if style: ppr += '<w:pStyle w:val="%s"/>' % style
    if keep: ppr += "<w:keepNext/>"
    ppr += extra
    if spacing: ppr += spacing
    if ind: ppr += '<w:ind w:left="%d" w:hanging="280"/>' % (360 + ind * 360)
    return "<w:p>%s%s</w:p>" % ("<w:pPr>%s</w:pPr>" % ppr if ppr else "", _w_runs(segs, size, color))


class _Docx:
    """Corps du document Word, images comprises ; package() écrit le fichier."""

    def __init__(self, load=None, image_label="Image"):
        self.body, self.media, self.cache, self.load, self.il = [], [], {}, load, image_label

    def image(self, path, req_w, alt, data=None, align=None):
        if path not in self.cache:
            info = None
            if data is None:
                data = self.load(path) if self.load else None
            if data:
                sz = docimages.size(data)
                if sz and sz[1] > 0 and sz[2] > 0:
                    ext = {"jpeg": "jpeg", "png": "png", "gif": "gif"}[sz[0]]
                    rid = "rIdImg%d" % (len(self.media) + 1)
                    self.media.append((rid, "media/image%d.%s" % (len(self.media) + 1, ext), data))
                    info = (rid, sz[1], sz[2])
            self.cache[path] = info
        info = self.cache[path]
        if not info:
            self.body.append(_w_p([("[%s : %s]" % (self.il, alt or "?"), False, True, False)], color="6B7380"))
            return
        rid, w, h = info
        cx = (req_w or w) * EMU_PX
        cx = min(cx, DOCX_MAX_W)
        cy = int(cx * h / w)
        if cy > DOCX_MAX_H:
            cx, cy = int(cx * DOCX_MAX_H / cy), DOCX_MAX_H
        n = len(self.body) + 1
        self.body.append(
            '<w:p><w:pPr>' + ('<w:jc w:val="%s"/>' % align if align else '') + ('<w:spacing w:before="0" w:after="300"/>' if path == "@logo" else '<w:spacing w:before="80" w:after="160"/>') + '</w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">'
            '<wp:extent cx="%d" cy="%d"/><wp:docPr id="%d" name="Image %d" descr="%s"/>'
            '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>'
            '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>'
            '<pic:nvPicPr><pic:cNvPr id="%d" name="img%d"/><pic:cNvPicPr/></pic:nvPicPr>'
            '<pic:blipFill><a:blip r:embed="%s"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
            '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="%d" cy="%d"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
            '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
            % (cx, cy, n, n, escape(clean(alt), {'"': "&quot;"}), n, n, rid, cx, cy))

    def blocks(self, bl, hshift=0):
        for kind, lvl, segs in bl:
            if kind == "h":
                self.body.append(_w_p(segs, "Heading%d" % min(3, lvl + hshift), keep=True))
            elif kind == "li":
                self.body.append(_w_p([("•\t", False, False, False)] + segs, "ListPara", ind=lvl))
            elif kind in ("ol", "task"):
                self.body.append(_w_p(segs, "ListPara", ind=lvl))
            elif kind == "quote":
                self.body.append(_w_p(segs, "Quote"))
            elif kind == "code":
                self.body.append(_w_p(segs, "Code"))
            elif kind == "hr":
                self.body.append('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:color="D9DDE3"/></w:pBdr></w:pPr></w:p>')
            elif kind == "img":
                alt, path = segs[0]
                self.image(path, lvl, alt)
            else:
                self.body.append(_w_p(segs))

    def meta_table(self, meta):
        rows = "".join(
            '<w:tr><w:tc><w:tcPr><w:tcW w:w="2600" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F3F5F8"/></w:tcPr>%s</w:tc>'
            '<w:tc><w:tcPr><w:tcW w:w="6400" w:type="dxa"/></w:tcPr>%s</w:tc></w:tr>' % (
                _w_p([(a, True, False, False)], spacing='<w:spacing w:before="40" w:after="40"/>', color="4B5563", size=19),
                _w_p([(b, False, False, False)], spacing='<w:spacing w:before="40" w:after="40"/>', size=19))
            for a, b in meta)
        self.body.append('<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders>'
                         '<w:top w:val="single" w:sz="4" w:color="D9DDE3"/><w:bottom w:val="single" w:sz="4" w:color="D9DDE3"/>'
                         '<w:insideH w:val="single" w:sz="4" w:color="E5E8EC"/></w:tblBorders>'
                         '<w:tblCellMar><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr>'
                         '<w:tblGrid><w:gridCol w:w="2600"/><w:gridCol w:w="6400"/></w:tblGrid>%s</w:tbl>' % rows)

    def package(self, title, footer, lang, update_fields=False):
        footer_ref = '<w:footerReference w:type="default" r:id="rId2"/>' if footer else ""
        sect = ('<w:sectPr>%s<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1250" w:bottom="1300" w:left="1250" '
                'w:header="600" w:footer="600" w:gutter="0"/></w:sectPr>' % footer_ref)
        document = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document %s><w:body>%s%s</w:body></w:document>' % (W_NS, "".join(self.body), sect))
        lang = re.sub(r"[^A-Za-z-]", "", str(lang or "fr-FR"))[:10] or "fr-FR"
        sty = lambda sid, name, ppr, rpr, based="Normal": (
            '<w:style w:type="paragraph" w:styleId="%s"><w:name w:val="%s"/><w:basedOn w:val="%s"/><w:qFormat/><w:pPr>%s</w:pPr><w:rPr>%s</w:rPr></w:style>' % (sid, name, based, ppr, rpr))
        styles = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles %s>'
                  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/>'
                  '<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="%s"/></w:rPr></w:rPrDefault>'
                  '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
                  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
                  % (W_NS, lang)
                  + sty("Title", "Title", '<w:spacing w:after="60"/>', '<w:b/><w:color w:val="1E2329"/><w:sz w:val="40"/><w:szCs w:val="40"/>')
                  + sty("Subtitle", "Subtitle", '<w:spacing w:after="240"/>', '<w:color w:val="6B7380"/><w:sz w:val="22"/>')
                  + sty("Heading1", "heading 1", '<w:keepNext/><w:spacing w:before="320" w:after="120"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="D9DDE3"/></w:pBdr><w:outlineLvl w:val="0"/>', '<w:b/><w:color w:val="2B4C9B"/><w:sz w:val="28"/><w:szCs w:val="28"/>')
                  + sty("Heading2", "heading 2", '<w:keepNext/><w:spacing w:before="220" w:after="80"/><w:outlineLvl w:val="1"/>', '<w:b/><w:color w:val="1E2329"/><w:sz w:val="25"/><w:szCs w:val="25"/>')
                  + sty("Heading3", "heading 3", '<w:keepNext/><w:spacing w:before="180" w:after="60"/><w:outlineLvl w:val="2"/>', '<w:b/><w:color w:val="374151"/><w:sz w:val="23"/>')
                  + sty("ListPara", "List Paragraph", '<w:spacing w:after="60"/><w:ind w:left="360" w:hanging="280"/><w:tabs><w:tab w:val="left" w:pos="360"/></w:tabs>', '')
                  + sty("Quote", "Quote", '<w:ind w:left="400"/><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="C9D2E3"/></w:pBdr>', '<w:i/><w:color w:val="4B5563"/>')
                  + sty("Code", "Code", '<w:spacing w:after="120" w:line="240" w:lineRule="auto"/><w:shd w:val="clear" w:color="auto" w:fill="F1F3F6"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/>')
                  + sty("TOCHeading", "TOC Heading", '<w:spacing w:before="0" w:after="240"/>', '<w:b/><w:color w:val="1E2329"/><w:sz w:val="32"/>')
                  + sty("TOC1", "toc 1", '<w:spacing w:before="160" w:after="40"/><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9396"/></w:tabs>', '<w:b/>')
                  + sty("TOC2", "toc 2", '<w:spacing w:after="20"/><w:ind w:left="360"/><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9396"/></w:tabs>', '')
                  + sty("ChapterLabel", "Chapter Label", '<w:pageBreakBefore/><w:keepNext/><w:spacing w:before="1600" w:after="0"/>', '<w:caps/><w:color w:val="6B7380"/><w:sz w:val="20"/><w:spacing w:val="40"/>')
                  + sty("ArticleMeta", "Article Meta", '<w:spacing w:after="160"/>', '<w:color w:val="8A94A6"/><w:sz w:val="18"/>')
                  + sty("Footer", "footer", '', '<w:color w:val="8A94A6"/><w:sz w:val="17"/>')
                  + "</w:styles>")
        foot_xml = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr %s><w:p><w:pPr><w:pStyle w:val="Footer"/><w:tabs><w:tab w:val="right" w:pos="9400"/></w:tabs></w:pPr>'
                    '<w:r><w:t xml:space="preserve">%s</w:t></w:r><w:r><w:tab/></w:r>'
                    '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'
                    '<w:r><w:t xml:space="preserve"> / </w:t></w:r>'
                    '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> NUMPAGES </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'
                    '</w:p></w:ftr>' % (W_NS, escape(clean(footer))))
        settings = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings %s>%s</w:settings>'
                    % (W_NS, '<w:updateFields w:val="true"/>' if update_fields else ""))
        now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                       '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
                       '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/>'
                       '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
                       '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
                       '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>'
                       '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
                       '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>')
            z.writestr("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                       '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
                       '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>')
            img_rels = "".join('<Relationship Id="%s" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="%s"/>' % (rid, target)
                               for rid, target, _ in self.media)
            z.writestr("word/_rels/document.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                       '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
                       '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>'
                       '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>'
                       + img_rels + '</Relationships>')
            z.writestr("word/document.xml", document)
            z.writestr("word/styles.xml", styles)
            z.writestr("word/settings.xml", settings)
            z.writestr("word/footer1.xml", foot_xml)
            for _, target, data in self.media:
                z.writestr("word/" + target, data)
            z.writestr("docProps/core.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
                       'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
                       '<dc:title>%s</dc:title><dc:creator>Harmos</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">%s</dcterms:created></cp:coreProperties>' % (escape(clean(title)), now))
        return buf.getvalue()


def to_docx(doc):
    il = doc.get("imageLabel") or "Image"
    load = doc.get("_load")
    dx = _Docx(load, il)
    logo = logo_bytes(doc)
    if logo:
        dx.image("@logo", 44, "Harmos", data=logo, align="left")      # en haut à gauche, seul sur sa ligne
    dx.body.append(_w_p([(clean(doc.get("title")), False, False, False)], "Title"))
    if doc.get("subtitle"):
        dx.body.append(_w_p([(clean(doc["subtitle"]), False, False, False)], "Subtitle"))
    meta = [(clean(a), clean(b)) for a, b in doc.get("meta") or [] if b]
    if meta:
        dx.meta_table(meta)
    for sec in doc.get("sections") or []:
        dx.body.append(_w_p([(clean(sec.get("h")), False, False, False)], "Heading1", keep=True))
        bl = section_blocks(sec, il, bool(load))
        if not bl:
            dx.body.append(_w_p([(clean(sec.get("empty") or "—"), False, True, False)], color="6B7380"))
        dx.blocks(bl, hshift=1)
    return dx.package(doc.get("title"), doc.get("footer"), doc.get("lang"))


# ----------------------------------------------------------------------------- PDF
# Largeurs Helvetica (1/1000 em) pour les caractères 32–126 ; les lettres accentuées
# reprennent la largeur de leur lettre de base.
_HW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
       278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667,
       611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833,
       556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
_BASE = str.maketrans("àáâãäåçèéêëìíîïñòóôõöùúûüýÿÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝœŒæÆß", "aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUYoOaAs")
_PDF_SUBST = {"☑": "[x]", "☐": "[ ]", "★": "*", "☆": "-", "✓": "v", "→": "->", "←": "<-", "≥": ">=", "≤": "<=", " ": " ", " ": " ", " ": " ", "−": "-"}
ACC, TXT, MUT = (0.17, 0.30, 0.61), (0.12, 0.14, 0.16), (0.42, 0.45, 0.50)


def _pdf_text(s):
    s = clean(s)
    for a, b in _PDF_SUBST.items():
        s = s.replace(a, b)
    return s.encode("cp1252", "replace").decode("cp1252")


def _width(s, size, font):
    if font == "C":
        return len(s) * 600 * size / 1000
    w = 0
    for ch in s.translate(_BASE):
        o = ord(ch)
        w += _HW[o - 32] if 32 <= o <= 126 else {8212: 1000, 8211: 556, 171: 556, 187: 556, 8217: 222, 8216: 222, 8220: 333, 8221: 333, 8230: 1000, 8364: 556, 8226: 350, 183: 278}.get(o, 556)
    return w * size / 1000 * (1.04 if font == "B" else 1)


def _esc_pdf(s):
    return s.encode("cp1252", "replace").replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")


def _pdf_utf16(s):
    return b"<FEFF" + clean(s).encode("utf-16-be").hex().upper().encode() + b">"


def _hex_rgb(c, default=ACC):
    m = re.match(r"^#?([0-9a-fA-F]{6})$", str(c or ""))
    if not m:
        return default
    v = m.group(1)
    return tuple(int(v[i:i + 2], 16) / 255 for i in (0, 2, 4))


class _Images:
    """Images partagées par toutes les pages d'un PDF (une seule copie par fichier)."""

    def __init__(self, load):
        self.load, self.cache, self.objs = load, {}, []

    def get(self, path, data=None):
        if path not in self.cache:
            res = None
            if data is None:
                data = self.load(path) if self.load else None
            if data:
                x = docimages.pdf_xobject(data)
                if x:
                    name = "Im%d" % (len(self.objs) + 1)
                    self.objs.append((name, x[0]))
                    res = (name, x[1], x[2])
            self.cache[path] = res
        return self.cache[path]


class _Pdf:
    W, H, ML, MR, MT, MB = 595.28, 841.89, 56, 56, 60, 64

    def __init__(self, footer, images=None):
        self.pages, self.anns, self.heads, self.nofoot = [], [], [], set()
        self.cur, self.y, self.footer = None, 0, footer
        self.head = None                  # en-tête courant : (gauche, droite)
        self.images = images or _Images(None)
        self.anchors = {}
        self.new_page()

    @property
    def page(self):
        return len(self.pages) - 1

    def new_page(self):
        self.cur = []
        self.pages.append(self.cur)
        self.anns.append([])
        self.heads.append(self.head)
        self.y = self.H - self.MT

    def need(self, h):
        if self.y - h < self.MB:
            self.new_page()

    def anchor(self, key):
        self.anchors[key] = (self.page, min(self.H, self.y + 14))

    def link(self, x0, y0, x1, y1, key):
        self.anns[self.page].append((x0, y0, x1, y1, key))

    def text(self, x, y, s, size, font="R", color=TXT):
        fid = {"R": "F1", "B": "F2", "I": "F3", "C": "F4"}[font]
        self.cur.append(b"BT %.3f %.3f %.3f rg /%s %.1f Tf %.2f %.2f Td (" % (color[0], color[1], color[2], fid.encode(), size, x, y) + _esc_pdf(s) + b") Tj ET")

    def rect(self, x, y, w, h, color):
        self.cur.append(b"%.3f %.3f %.3f rg %.2f %.2f %.2f %.2f re f" % (color[0], color[1], color[2], x, y, w, h))

    def line(self, x1, y1, x2, y2, color=(0.85, 0.87, 0.89), width=0.8, dash=None):
        d = b"[%.1f %.1f] 0 d " % dash if dash else b""
        self.cur.append(b"q %s%.3f %.3f %.3f RG %.2f w %.2f %.2f m %.2f %.2f l S Q" % (d, color[0], color[1], color[2], width, x1, y1, x2, y2))

    def image(self, path, req_w, alt, label):
        info = self.images.get(path)
        if not info:
            self.flow([("[%s : %s]" % (label, alt or "?"), False, True, False)], 10, color=MUT)
            self.y -= 4
            return
        name, w, h = info
        maxw = self.W - self.ML - self.MR
        dw = min(maxw, (req_w or w) * 0.75)
        dh = dw * h / w
        maxh = (self.H - self.MT - self.MB) * 0.8
        if dh > maxh:
            dw, dh = dw * maxh / dh, maxh
        self.need(dh + 10)
        self.y -= 4
        self.cur.append(b"q %.2f 0 0 %.2f %.2f %.2f cm /%s Do Q" % (dw, dh, self.ML, self.y - dh, name.encode()))
        self.y -= dh + 10

    def flow(self, segs, size, x0=None, width=None, lead=1.42, color=TXT, first_prefix=None, hang=0):
        """Écrit des segments (texte, gras, italique, code) avec retour à la ligne automatique."""
        x0 = self.ML if x0 is None else x0
        width = (self.W - self.MR - x0) if width is None else width
        words = []
        for text, b, i, c in segs:
            font = "C" if c else "B" if b else "I" if i else "R"
            for k, piece in enumerate(_pdf_text(text).split("\n")):
                if k:
                    words.append(("\n", font))
                for w in re.split(r"(\s+)", piece):
                    if w:
                        words.append((w, font))
        lh = size * lead
        lines, line, lw = [], [], 0
        avail = width
        for w, font in words:
            if w == "\n":
                lines.append(line); line, lw = [], 0; avail = width - hang; continue
            ww = _width(w, size if font != "C" else size * 0.92, font)
            if w.isspace():
                if line:
                    line.append((" ", font, _width(" ", size, font))); lw += _width(" ", size, font)
                continue
            if lw + ww > avail and line:
                while line and line[-1][0] == " ":
                    lw -= line.pop()[2]
                lines.append(line); line, lw = [], 0; avail = width - hang
            if ww > avail:      # mot plus long que la ligne : coupé
                chunk = ""
                for ch in w:
                    if _width(chunk + ch, size, font) > avail and chunk:
                        line.append((chunk, font, _width(chunk, size, font))); lines.append(line); line, lw, chunk = [], 0, ""; avail = width - hang
                    chunk += ch
                w, ww = chunk, _width(chunk, size, font)
            line.append((w, font, ww)); lw += ww
        if line:
            lines.append(line)
        for n, ln in enumerate(lines or [[]]):
            self.need(lh)
            x = x0 + (hang if n else 0)
            if n == 0 and first_prefix:
                self.text(x0 - first_prefix[1], self.y - size, first_prefix[0], size, "B", (0.29, 0.43, 0.82))
            # une seule chaîne par suite de mots de même police : la visionneuse place les lettres
            runs = []
            for w, font, ww in ln:
                if runs and runs[-1][1] == font:
                    runs[-1][0] += w; runs[-1][2] += ww
                else:
                    runs.append([w, font, ww])
            for w, font, ww in runs:
                if w.strip():
                    self.text(x, self.y - size, w, size * 0.92 if font == "C" else size, font, color)
                x += ww
            self.y -= lh

    def blocks(self, bl, label, hsizes=(13, 12, 11)):
        for kind, lvl, segs in bl:
            ind = 14 * lvl
            if kind == "h":
                self.need(48); self.y -= 6
                self.flow([(s[0], True, s[2], s[3]) for s in segs], hsizes[min(3, max(1, lvl)) - 1], lead=1.3, color=TXT)
                self.y -= 2
            elif kind == "li":
                self.flow(segs, 10.5, x0=self.ML + 14 + ind, first_prefix=("•", 11), color=TXT)
                self.y -= 1
            elif kind in ("ol", "task"):
                self.flow(segs, 10.5, x0=self.ML + 6 + ind, hang=14, color=TXT)
                self.y -= 1
            elif kind == "quote":
                y0 = self.y
                self.flow(segs, 10.5, x0=self.ML + 14, color=MUT)
                if self.y < y0:
                    self.rect(self.ML + 3, self.y + 4, 2.5, y0 - self.y - 4, (0.79, 0.82, 0.89))
                self.y -= 4
            elif kind == "code":
                self.y -= 2
                self.flow(segs, 9.5, x0=self.ML + 10, lead=1.3, color=(0.2, 0.24, 0.3))
                self.y -= 6
            elif kind == "hr":
                self.y -= 6; self.line(self.ML, self.y, self.W - self.MR, self.y); self.y -= 8
            elif kind == "img":
                alt, path = segs[0]
                self.image(path, lvl, alt, label)
            else:
                self.flow(segs, 10.5, color=TXT)
                self.y -= 6

    def extend(self, other):
        """Ajoute les pages d'un autre PDF (même jeu d'images) à la suite."""
        off = len(self.pages)
        self.pages += other.pages; self.anns += other.anns; self.heads += other.heads
        self.nofoot |= {off + i for i in other.nofoot}
        for k, (pg, y) in other.anchors.items():
            self.anchors[k] = (pg + off, y)
        self.cur = self.pages[-1]

    def build(self, title, outline=None, first_number=1):
        """outline : [(titre, ancre, [(titre, ancre), ...]), ...] → signets du lecteur PDF."""
        objs = []
        def add(b):
            objs.append(b); return len(objs)
        fonts = [add(b"<< /Type /Font /Subtype /Type1 /BaseFont /%s /Encoding /WinAnsiEncoding >>" % f)
                 for f in (b"Helvetica", b"Helvetica-Bold", b"Helvetica-Oblique", b"Courier")]
        xo = [(name, add(b"<< %s /Length %d >>\nstream\n" % (d, len(st)) + st + b"\nendstream")) for name, (d, st) in self.images.objs]
        xres = (b" /XObject << " + b" ".join(b"/%s %d 0 R" % (n.encode(), i) for n, i in xo) + b" >>") if xo else b""
        res = b"<< /Font << /F1 %d 0 R /F2 %d 0 R /F3 %d 0 R /F4 %d 0 R >>%s >>" % (tuple(fonts) + (xres,))
        total = len(self.pages)
        # numéros d'objets des pages réservés d'avance (les liens y renvoient)
        base = len(objs)
        page_ids = [base + 1 + i for i in range(total)]
        objs += [None] * total
        pages_id = add(None)
        def dest(key):
            pg, y = self.anchors.get(key, (0, self.H))
            return b"[%d 0 R /XYZ 0 %.2f 0]" % (page_ids[pg], y)
        for n, content in enumerate(self.pages):
            extra = []
            h = self.heads[n]
            if h and n not in self.nofoot:
                y = self.H - 34
                extra.append(b"0.85 0.87 0.89 RG 0.6 w %.2f %.2f m %.2f %.2f l S" % (self.ML, y - 6, self.W - self.MR, y - 6))
                extra.append(b"BT 0.54 0.58 0.65 rg /F1 8 Tf %.2f %.2f Td (" % (self.ML, y) + _esc_pdf(_pdf_text(h[0])) + b") Tj ET")
                if h[1]:
                    r = _pdf_text(h[1])
                    extra.append(b"BT 0.54 0.58 0.65 rg /F2 8 Tf %.2f %.2f Td (" % (self.W - self.MR - _width(r, 8, "B"), y) + _esc_pdf(r) + b") Tj ET")
            if self.footer and n not in self.nofoot:
                y = 34
                extra.append(b"0.85 0.87 0.89 RG 0.6 w %.2f %.2f m %.2f %.2f l S" % (self.ML, y + 12, self.W - self.MR, y + 12))
                extra.append(b"BT 0.54 0.58 0.65 rg /F1 8 Tf %.2f %.2f Td (" % (self.ML, y) + _esc_pdf(_pdf_text(self.footer)) + b") Tj ET")
                num = "%d / %d" % (n + first_number, total + first_number - 1)
                extra.append(b"BT 0.54 0.58 0.65 rg /F1 8 Tf %.2f %.2f Td (" % (self.W - self.MR - _width(num, 8, "R"), y) + num.encode() + b") Tj ET")
            stream = b"\n".join(content + extra)
            cid = add(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
            annots = [add(b"<< /Type /Annot /Subtype /Link /Rect [%.2f %.2f %.2f %.2f] /Border [0 0 0] /Dest %s >>" % (x0, y0, x1, y1, dest(k)))
                      for x0, y0, x1, y1, k in self.anns[n]]
            a = (b" /Annots [" + b" ".join(b"%d 0 R" % i for i in annots) + b"]") if annots else b""
            objs[page_ids[n] - 1] = (b"<< /Type /Page /Parent %d 0 R /MediaBox [0 0 %.2f %.2f] /Resources %s /Contents %d 0 R%s >>"
                                     % (pages_id, self.W, self.H, res, cid, a))
        objs[pages_id - 1] = b"<< /Type /Pages /Kids [%s] /Count %d >>" % (b" ".join(b"%d 0 R" % k for k in page_ids), total)
        cat_extra = b""
        if outline:
            root = add(None)
            def items(entries, parent):
                ids = [add(None) for _ in entries]
                for i, (ttl, key, kids) in enumerate(entries):
                    d = b"<< /Title %s /Parent %d 0 R /Dest %s" % (_pdf_utf16(ttl), parent, dest(key))
                    if i: d += b" /Prev %d 0 R" % ids[i - 1]
                    if i + 1 < len(ids): d += b" /Next %d 0 R" % ids[i + 1]
                    if kids:
                        kid_ids = items([(a, b, []) for a, b in kids], ids[i])
                        d += b" /First %d 0 R /Last %d 0 R /Count -%d" % (kid_ids[0], kid_ids[-1], len(kid_ids))
                    objs[ids[i] - 1] = d + b" >>"
                return ids
            top = items(outline, root)
            objs[root - 1] = b"<< /Type /Outlines /First %d 0 R /Last %d 0 R /Count %d >>" % (top[0], top[-1], len(top))
            cat_extra = b" /Outlines %d 0 R /PageMode /UseOutlines" % root
        info = add(b"<< /Title " + _pdf_utf16(title) + b" /Producer (Harmos) >>")
        catalog = add(b"<< /Type /Catalog /Pages %d 0 R%s >>" % (pages_id, cat_extra))
        out = io.BytesIO()
        out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offs = []
        for i, o in enumerate(objs, 1):
            offs.append(out.tell())
            out.write(b"%d 0 obj\n" % i + o + b"\nendobj\n")
        xref = out.tell()
        out.write(b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1))
        for o in offs:
            out.write(b"%010d 00000 n \n" % o)
        out.write(b"trailer\n<< /Size %d /Root %d 0 R /Info %d 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, catalog, info, xref))
        return out.getvalue()


def to_pdf(doc):
    il = doc.get("imageLabel") or "Image"
    load = doc.get("_load")
    p = _Pdf(clean(doc.get("footer")), _Images(load))
    logo = logo_bytes(doc)
    info = p.images.get("@logo", logo) if logo else None
    if info:                       # en haut à gauche, seul sur sa ligne, au-dessus du titre
        s = 40
        p.cur.append(b"q %.2f 0 0 %.2f %.2f %.2f cm /%s Do Q" % (s, s, p.ML, p.y - s, info[0].encode()))
        p.y -= s + 16
    p.rect(p.ML, p.y - 4, 34, 3, (0.29, 0.43, 0.82))
    p.y -= 14
    p.flow([(clean(doc.get("title")), True, False, False)], 20, lead=1.25, color=TXT, width=p.W - p.ML - p.MR)
    if doc.get("subtitle"):
        p.y -= 2
        p.flow([(clean(doc["subtitle"]), False, False, False)], 10.5, color=MUT)
    p.y -= 10
    meta = [(clean(a), clean(b)) for a, b in doc.get("meta") or [] if b]
    if meta:
        col = 150
        p.line(p.ML, p.y, p.W - p.MR, p.y)
        for a, b in meta:
            p.need(16)
            p.y -= 5
            top = p.y
            p.flow([(a, True, False, False)], 9, x0=p.ML + 4, width=col - 10, lead=1.35, color=MUT)
            ya = p.y
            p.y = top
            p.flow([(b, False, False, False)], 9.5, x0=p.ML + col, lead=1.35, color=TXT)
            p.y = min(p.y, ya) - 4
            p.line(p.ML, p.y, p.W - p.MR, p.y, (0.92, 0.93, 0.94), 0.5)
        p.y -= 6
    for sec in doc.get("sections") or []:
        p.need(72)          # un titre de section ne reste jamais seul en bas de page
        p.y -= 14
        p.flow([(clean(sec.get("h")), True, False, False)], 13.5, lead=1.3, color=ACC)
        p.line(p.ML, p.y + 3, p.W - p.MR, p.y + 3)
        p.y -= 6
        bl = section_blocks(sec, il, bool(load))
        if not bl:
            p.flow([(clean(sec.get("empty") or "—"), False, True, False)], 10, color=MUT)
        p.blocks(bl, il)
    return p.build(clean(doc.get("title")))


# ----------------------------------------------------------------------------- livre du wiki
#   book = {
#     "title": "Wiki — Mes tâches", "subtitle": "5 décembre 2026", "footer": "...", "lang": "fr-FR",
#     "imageLabel": "Image", "labels": {"toc": "Table des matières", "chapter": "Chapitre {n}", "count": "3 chapitres · 12 articles"},
#     "chapters": [{"title": "Procédures", "color": "#c9a063",
#                   "articles": [{"id": "A-0001", "title": "...", "meta": "A-0001 · ...", "md": "..."}]}]
#   }
def _book_parts(book):
    chapters = [c for c in book.get("chapters") or [] if c.get("articles")]
    labels = book.get("labels") or {}
    chap_label = lambda n: clean(labels.get("chapter") or "{n}").replace("{n}", str(n))
    return chapters, labels, chap_label


def _toc_pages(book, images, numbers):
    """Pages de la table des matières ; numbers[ancre] = numéro de page (ou None : premier passage)."""
    chapters, labels, chap_label = _book_parts(book)
    p = _Pdf(clean(book.get("footer")), images)
    right = p.W - p.MR
    p.flow([(clean(labels.get("toc") or "Contents"), True, False, False)], 22, lead=1.3, color=TXT)
    p.y -= 14
    def entry(text, key, size, font, x0, color):
        num = str(numbers.get(key, "")) if numbers else "000"
        nw = 30
        p.need(size * 1.8)
        top = p.y
        p.flow([(text, font == "B", False, False)], size, x0=x0, width=right - x0 - nw - 12, lead=1.35, color=color)
        # points de conduite + numéro de page sur la dernière ligne
        base = p.y + size * 0.35 + 1
        tw = min(right - x0 - nw - 12, _width(_pdf_text(text).split("\n")[-1], size, font))
        lx0, lx1 = x0 + tw + 6, right - _width(num, size, font) - 6
        if lx1 > lx0 + 4:
            p.line(lx0, base, lx1, base, (0.72, 0.75, 0.80), 0.7, (0.6, 2.6))
        p.text(right - _width(num, size, font), p.y + size * 0.42 - 1, num, size, font, color)
        p.link(x0 - 4, p.y + 1, right, top + 2, key)
    for ci, ch in enumerate(chapters, 1):
        p.need(60)
        p.y -= 8
        col = _hex_rgb(ch.get("color"))
        p.rect(p.ML, p.y - 12, 3, 12, col)
        entry("%s — %s" % (chap_label(ci), clean(ch.get("title"))), "c%d" % ci, 12, "B", p.ML + 10, TXT)
        p.y -= 2
        for ai, a in enumerate(ch["articles"], 1):
            entry(clean(a.get("title")), "c%d-a%d" % (ci, ai), 10.5, "R", p.ML + 24, (0.22, 0.25, 0.30))
    return p


def to_book_pdf(book):
    chapters, labels, chap_label = _book_parts(book)
    il = book.get("imageLabel") or "Image"
    images = _Images(book.get("_load"))
    title = clean(book.get("title"))
    # 1. couverture
    cover = _Pdf(clean(book.get("footer")), images)
    cover.nofoot.add(0)
    cover.rect(0, cover.H - 250, cover.W, 250, (0.13, 0.17, 0.25))
    x = cover.ML
    for i, ch in enumerate(chapters[:12]):
        cover.rect(x + i * 22, cover.H - 262, 18, 6, _hex_rgb(ch.get("color")))
    cover.y = cover.H - 120
    cover.flow([(title, True, False, False)], 30, lead=1.2, color=(1, 1, 1))
    cover.y = cover.H - 300
    if book.get("subtitle"):
        cover.flow([(clean(book["subtitle"]), False, False, False)], 13, color=TXT)
    if labels.get("count"):
        cover.y -= 4
        cover.flow([(clean(labels["count"]), False, False, False)], 11, color=MUT)
    # 2. contenu (numérotation relative, corrigée ensuite)
    body = _Pdf(clean(book.get("footer")), images)
    body.pages, body.anns, body.heads = [], [], []
    outline = []
    for ci, ch in enumerate(chapters, 1):
        col = _hex_rgb(ch.get("color"))
        body.head = (title, clean(ch.get("title")))
        body.new_page()
        body.anchor("c%d" % ci)
        body.y -= 150
        body.flow([(chap_label(ci).upper(), True, False, False)], 10, color=MUT)
        body.y -= 4
        body.flow([(clean(ch.get("title")), True, False, False)], 28, lead=1.2, color=TXT)
        body.rect(body.ML, body.y - 6, 60, 4, col)
        body.y -= 22
        body.flow([(clean(ch.get("count") or ""), False, False, False)], 10.5, color=MUT)
        body.y -= 30
        kids = []
        for ai, a in enumerate(ch["articles"], 1):
            key = "c%d-a%d" % (ci, ai)
            body.need(150)
            if ai > 1:
                body.y -= 14
                body.line(body.ML, body.y, body.ML + 40, body.y, col, 1.6)
                body.y -= 18
            body.anchor(key)
            body.flow([(clean(a.get("title")), True, False, False)], 17, lead=1.25, color=TXT)
            if a.get("meta"):
                body.flow([(clean(a["meta"]), False, False, False)], 9, color=MUT)
            body.y -= 8
            bl = blocks(a.get("md") or "", il, bool(book.get("_load")))
            if not bl:
                body.flow([(clean(book.get("emptyLabel") or "—"), False, True, False)], 10, color=MUT)
            body.blocks(bl, il, hsizes=(13.5, 12, 11))
            kids.append((clean(a.get("title")), key))
        outline.append(("%s — %s" % (chap_label(ci), clean(ch.get("title"))), "c%d" % ci, kids))
    # 3. table des matières : un premier passage compte ses pages, le second écrit les numéros
    first = _toc_pages(book, images, None)
    offset = 1 + len(first.pages)
    numbers = {k: pg + offset + 1 for k, (pg, _) in body.anchors.items()}
    toc = _toc_pages(book, images, numbers)
    if len(toc.pages) != len(first.pages):           # très improbable : on recale
        offset = 1 + len(toc.pages)
        numbers = {k: pg + offset + 1 for k, (pg, _) in body.anchors.items()}
        toc = _toc_pages(book, images, numbers)
    cover.extend(toc)
    cover.extend(body)
    cover.anchors["toc"] = (1, cover.H)
    return cover.build(title, [(clean(labels.get("toc") or "Contents"), "toc", [])] + outline)


def to_book_docx(book):
    chapters, labels, chap_label = _book_parts(book)
    il = book.get("imageLabel") or "Image"
    load = book.get("_load")
    dx = _Docx(load, il)
    title = clean(book.get("title"))
    dx.body.append(_w_p([(title, False, False, False)], "Title", spacing='<w:spacing w:before="2400" w:after="120"/>'))
    if book.get("subtitle"):
        dx.body.append(_w_p([(clean(book["subtitle"]), False, False, False)], "Subtitle"))
    if labels.get("count"):
        dx.body.append(_w_p([(clean(labels["count"]), False, False, False)], color="6B7380"))
    # table des matières : champ Word (mis à jour à l'ouverture), pré-rempli pour les lecteurs qui ne le recalculent pas
    dx.body.append(_w_p([(clean(labels.get("toc") or "Contents"), False, False, False)], "TOCHeading", extra="<w:pageBreakBefore/>"))
    dx.body.append('<w:p><w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-2" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r></w:p>')
    for ci, ch in enumerate(chapters, 1):
        dx.body.append(_w_p([("%s — %s" % (chap_label(ci), clean(ch.get("title"))), False, False, False)], "TOC1"))
        for a in ch["articles"]:
            dx.body.append(_w_p([(clean(a.get("title")), False, False, False)], "TOC2"))
    dx.body.append('<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>')
    for ci, ch in enumerate(chapters, 1):
        col = "%02X%02X%02X" % tuple(int(v * 255) for v in _hex_rgb(ch.get("color")))
        dx.body.append(_w_p([(chap_label(ci), False, False, False)], "ChapterLabel"))
        dx.body.append(_w_p([(clean(ch.get("title")), False, False, False)], "Heading1",
                            extra='<w:pBdr><w:bottom w:val="single" w:sz="24" w:space="4" w:color="%s"/></w:pBdr>' % col))
        if ch.get("count"):
            dx.body.append(_w_p([(clean(ch["count"]), False, False, False)], "ArticleMeta"))
        for a in ch["articles"]:
            dx.body.append(_w_p([(clean(a.get("title")), False, False, False)], "Heading2"))
            if a.get("meta"):
                dx.body.append(_w_p([(clean(a["meta"]), False, False, False)], "ArticleMeta"))
            bl = blocks(a.get("md") or "", il, bool(load))
            if not bl:
                dx.body.append(_w_p([(clean(book.get("emptyLabel") or "—"), False, True, False)], color="6B7380"))
            dx.blocks(bl, hshift=2)
    return dx.package(title, book.get("footer"), book.get("lang"), update_fields=True)


FORMATS = {
    "pdf": (to_pdf, "application/pdf"),
    "docx": (to_docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    "txt": (to_txt, "text/plain; charset=utf-8"),
}
BOOK_FORMATS = {
    "pdf": (to_book_pdf, "application/pdf"),
    "docx": (to_book_docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
}
