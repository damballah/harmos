"""Harmos — génération de présentations PowerPoint (.pptx) sans dépendance.

Le navigateur décrit les diapositives (titres, indicateurs, listes, graphiques en
PNG) ; ce module écrit le fichier Office Open XML à la main avec zipfile.
Tous les textes restent modifiables dans PowerPoint / LibreOffice Impress.

Format attendu :
{
  "title": "...", "footer": "...", "lang": "fr-FR",
  "colors": {"accent": "#4a6fd1", "text": "#1e2329", "muted": "#6b7380", "up": "#3f8f63", "down": "#c8503d"},
  "slides": [
    {"type": "title", "kicker": "...", "title": "...", "subtitle": "...", "note": "..."},
    {"type": "kpis", "title": "...", "items": [{"label": "...", "value": "...", "delta": "+12 %", "trend": "up|down|"}]},
    {"type": "bullets", "title": "...", "sub": "...", "items": ["...", "..."]},
    {"type": "text", "title": "...", "paragraphs": ["...", "..."]},
    {"type": "image", "title": "...", "sub": "...", "png": "<base64>", "w": 1280, "h": 520}
  ]
}
"""
import base64
import io
import re
import zipfile
from datetime import datetime, timezone
from xml.sax.saxutils import escape

EMU = 914400            # 1 pouce
SW, SH = 12192000, 6858000  # 16:9 (13,333 × 7,5 pouces)
MX = int(0.6 * EMU)     # marge latérale
LOGO_SIZE = int(0.64 * EMU)              # logo des diapositives, en haut à gauche
LOGO_ROOM = LOGO_SIZE + int(0.22 * EMU)  # place qu'il occupe avant le titre
FONT = "Segoe UI"

NS = ('xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
      'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"')
XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
_BAD = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f]")


def x(s):
    return escape(_BAD.sub("", str(s if s is not None else "")), {'"': "&quot;"})


def hexc(c, default="4A6FD1"):
    c = str(c or "").strip().lstrip("#")
    if re.fullmatch(r"[0-9a-fA-F]{3}", c):
        c = "".join(ch * 2 for ch in c)
    m = re.fullmatch(r"rgba?\((\d+)\D+(\d+)\D+(\d+).*\)", str(c).strip())
    if m:
        c = "".join("%02X" % min(255, int(v)) for v in m.groups())
    return c.upper() if re.fullmatch(r"[0-9a-fA-F]{6}", c) else default


class Deck:
    def __init__(self, spec):
        self.spec = spec
        col = spec.get("colors") or {}
        self.accent = hexc(col.get("accent"), "4A6FD1")
        self.text = hexc(col.get("text"), "1E2329")
        self.muted = hexc(col.get("muted"), "6B7380")
        self.up = hexc(col.get("up"), "3F8F63")
        self.down = hexc(col.get("down"), "C8503D")
        self.lang = re.sub(r"[^A-Za-z-]", "", str(spec.get("lang") or "fr-FR"))[:10] or "fr-FR"
        self.media = []          # (nom, octets)
        self.slides = []         # (xml, rels)
        self.logo = None         # nom du fichier du logo dans media/, s'il a été fourni
        try:
            data = base64.b64decode(str(spec.get("logo") or "").split(",")[-1], validate=False)
        except ValueError:
            data = b""
        if data.startswith(b"\x89PNG") and len(data) < 2_000_000:
            self.media.append(("logo.png", data))
            self.logo = "logo.png"

    def logo_pic(self, x0, y0, size):
        """Le logo sur la diapositive en cours (relation ajoutée à cette diapositive)."""
        if not self.logo:
            return ""
        rid = "rId%d" % (len(self._rels) + 2)
        self._rels.append((rid, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", "../media/" + self.logo))
        return self.picture(None, x0, y0, size, size, rid, "Harmos")

    # ------------------------------------------------------------------ briques XML
    def _id(self):
        self._n += 1
        return self._n

    def run(self, text, sz, color=None, bold=False):
        return ('<a:r><a:rPr lang="%s" sz="%d"%s dirty="0"><a:solidFill><a:srgbClr val="%s"/></a:solidFill>'
                '<a:latin typeface="%s"/><a:cs typeface="%s"/></a:rPr><a:t>%s</a:t></a:r>') % (
            self.lang, int(sz * 100), ' b="1"' if bold else "", color or self.text, FONT, FONT, x(text))

    def para(self, runs, align="l", before=0, after=0, bullet=False, line=None):
        ppr = '<a:pPr algn="%s"%s>' % (align, ' marL="342900" indent="-342900"' if bullet else ' marL="0" indent="0"')
        if line:
            ppr += '<a:lnSpc><a:spcPct val="%d"/></a:lnSpc>' % int(line * 1000)
        ppr += '<a:spcBef><a:spcPts val="%d"/></a:spcBef><a:spcAft><a:spcPts val="%d"/></a:spcAft>' % (before * 100, after * 100)
        if bullet:
            ppr += '<a:buClr><a:srgbClr val="%s"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="&#8226;"/>' % self.accent
        else:
            ppr += '<a:buNone/>'
        ppr += '</a:pPr>'
        return '<a:p>' + ppr + "".join(runs) + '</a:p>'

    def shape(self, x0, y0, w, h, paras=None, fill=None, line=None, geom="rect", anchor="t", inset=0, name="Forme", autofit=False, adj=None):
        sid = self._id()
        geo = '<a:prstGeom prst="%s"><a:avLst>%s</a:avLst></a:prstGeom>' % (geom, '<a:gd name="adj" fmla="val %d"/>' % adj if adj is not None else "")
        fill_xml = '<a:solidFill><a:srgbClr val="%s"/></a:solidFill>' % fill if fill else '<a:noFill/>'
        line_xml = '<a:ln w="9525"><a:solidFill><a:srgbClr val="%s"/></a:solidFill></a:ln>' % line if line else '<a:ln><a:noFill/></a:ln>'
        ins = int(inset)
        body = ('<p:txBody><a:bodyPr wrap="square" lIns="%d" tIns="%d" rIns="%d" bIns="%d" anchor="%s" rtlCol="0">%s</a:bodyPr><a:lstStyle/>%s</p:txBody>' % (
            ins, ins, ins, ins, anchor, '<a:normAutofit/>' if autofit else '<a:noAutofit/>', "".join(paras) if paras else '<a:p><a:endParaRPr lang="%s"/></a:p>' % self.lang))
        return ('<p:sp><p:nvSpPr><p:cNvPr id="%d" name="%s %d"/><p:cNvSpPr%s/><p:nvPr/></p:nvSpPr>'
                '<p:spPr><a:xfrm><a:off x="%d" y="%d"/><a:ext cx="%d" cy="%d"/></a:xfrm>%s%s%s</p:spPr>%s</p:sp>') % (
            sid, name, sid, ' txBox="1"' if not fill and not line else "", int(x0), int(y0), int(w), int(h), geo, fill_xml, line_xml, body)

    def picture(self, png, x0, y0, w, h, rid, descr=""):
        sid = self._id()
        return ('<p:pic><p:nvPicPr><p:cNvPr id="%d" name="Graphique %d" descr="%s"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>'
                '<p:blipFill><a:blip r:embed="%s"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>'
                '<p:spPr><a:xfrm><a:off x="%d" y="%d"/><a:ext cx="%d" cy="%d"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>') % (
            sid, sid, x(descr), rid, int(x0), int(y0), int(w), int(h))

    # ------------------------------------------------------------------ éléments communs
    def header(self, title, sub=None):
        off = LOGO_ROOM if self.logo else 0              # le logo est en haut à gauche : le titre se décale d'autant
        out = self.shape(MX + off, int(0.55 * EMU), int(0.09 * EMU), int(0.62 * EMU), fill=self.accent, name="Repère")
        out += self.shape(MX + off + int(0.25 * EMU), int(0.42 * EMU), SW - 2 * MX - off - int(0.25 * EMU), int(0.85 * EMU),
                          [self.para([self.run(title, 28, bold=True)])], anchor="ctr", name="Titre")
        if sub:
            out += self.shape(MX + off + int(0.25 * EMU), int(1.2 * EMU), SW - 2 * MX - off - int(0.25 * EMU), int(0.45 * EMU),
                              [self.para([self.run(sub, 14, self.muted)])], name="Sous-titre")
        return out

    def footer(self, n, total):
        y0, h = SH - int(0.55 * EMU), int(0.35 * EMU)
        foot = self.spec.get("footer") or ""
        return (self.shape(MX, y0, SW - 2 * MX - int(1.2 * EMU), h, [self.para([self.run(foot, 10, self.muted)])], anchor="ctr", name="Pied")
                + self.shape(SW - MX - int(1.2 * EMU), y0, int(1.2 * EMU), h, [self.para([self.run("%d / %d" % (n, total), 10, self.muted)], align="r")], anchor="ctr", name="Numéro"))

    # ------------------------------------------------------------------ types de diapositives
    def s_title(self, s, n, total):
        dark = "1F2733"
        out = self.shape(0, 0, int(0.32 * EMU), SH, fill=self.accent, name="Bandeau")
        paras = []
        if s.get("kicker"):
            paras.append(self.para([self.run(s["kicker"], 16, "AEB6C2")], after=6))
        paras.append(self.para([self.run(s.get("title", ""), 44, "FFFFFF", True)], after=10, line=95))
        if s.get("subtitle"):
            paras.append(self.para([self.run(s["subtitle"], 20, "D5DAE1")], after=4))
        out += self.shape(int(1.2 * EMU), int(2.0 * EMU), SW - int(2.4 * EMU), int(3.0 * EMU), paras, anchor="ctr", name="Titre")
        if s.get("note"):
            out += self.shape(int(1.2 * EMU), SH - int(1.2 * EMU), SW - int(2.4 * EMU), int(0.5 * EMU),
                              [self.para([self.run(s["note"], 12, "AEB6C2")])], anchor="ctr", name="Note")
        return out, dark

    def s_kpis(self, s, n, total):
        out = self.header(s.get("title", ""), s.get("sub"))
        items = (s.get("items") or [])[:9]
        cols = 3 if len(items) > 4 else max(1, len(items))
        rows = (len(items) + cols - 1) // cols or 1
        gap = int(0.3 * EMU)
        top, bottom = int(1.9 * EMU), SH - int(0.9 * EMU)
        cw = (SW - 2 * MX - gap * (cols - 1)) // cols
        ch = min(int(1.9 * EMU), (bottom - top - gap * (rows - 1)) // rows)
        for i, k in enumerate(items):
            cx, cy = MX + (i % cols) * (cw + gap), top + (i // cols) * (ch + gap)
            paras = [self.para([self.run(str(k.get("label", "")).upper(), 12, self.muted)], after=4),
                     self.para([self.run(k.get("value", ""), 34, bold=True)], after=2)]
            if k.get("delta"):
                c = self.up if k.get("trend") == "up" else self.down if k.get("trend") == "down" else self.muted
                paras.append(self.para([self.run(k["delta"], 14, c, True)]))
            out += self.shape(cx, cy, cw, ch, paras, fill="F5F7FA", line="E1E4E9", geom="roundRect", adj=8000,
                              anchor="ctr", inset=0.22 * EMU, name="Indicateur")
        return out, None

    def s_bullets(self, s, n, total, bullet=True):
        out = self.header(s.get("title", ""), s.get("sub"))
        items = s.get("items") or s.get("paragraphs") or []
        size = s.get("size") or 18
        top = int(1.75 * EMU) if s.get("sub") else int(1.55 * EMU)
        paras = [self.para([self.run(it, size)], after=10, bullet=bullet, line=110) for it in items]
        out += self.shape(MX + int(0.25 * EMU), top, SW - 2 * MX - int(0.25 * EMU), SH - top - int(0.8 * EMU), paras, autofit=True, name="Texte")
        return out, None

    def s_text(self, s, n, total):
        return self.s_bullets(s, n, total, bullet=False)

    def s_image(self, s, n, total):
        out = self.header(s.get("title", ""), s.get("sub"))
        try:
            data = base64.b64decode(str(s.get("png") or "").split(",")[-1], validate=False)
        except ValueError:
            data = b""
        if not data.startswith(b"\x89PNG"):
            return out, None
        self.media.append(("image%d.png" % (len(self.media) + 1), data))
        rid = "rId%d" % (len(self._rels) + 2)
        self._rels.append((rid, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", "../media/" + self.media[-1][0]))
        iw, ih = max(1, float(s.get("w") or 1)), max(1, float(s.get("h") or 1))
        top = int(1.8 * EMU) if s.get("sub") else int(1.5 * EMU)
        bw, bh = SW - 2 * MX, SH - top - int(0.75 * EMU)
        k = min(bw / iw, bh / ih)
        w, h = iw * k, ih * k
        out += self.picture(data, MX + (bw - w) / 2, top + (bh - h) / 2, w, h, rid, s.get("title", ""))
        return out, None

    # ------------------------------------------------------------------ assemblage
    def build(self):
        slides = [s for s in (self.spec.get("slides") or [])[:80] if isinstance(s, dict)]
        total = len(slides)
        for i, s in enumerate(slides, 1):
            self._n = 1
            self._rels = []
            fn = getattr(self, "s_" + str(s.get("type")), None) or self.s_text
            body, bg = fn(s, i, total)
            if s.get("type") != "title":
                body += self.footer(i, total)
                body += self.logo_pic(MX, int(0.54 * EMU), LOGO_SIZE)      # en haut à gauche, devant le titre
            else:
                body += self.logo_pic(int(1.2 * EMU), int(0.9 * EMU), int(1.0 * EMU))
            bg_xml = '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="%s"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' % bg if bg else ""
            xml = (XML + '<p:sld %s><p:cSld>%s<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
                   '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
                   '%s</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>') % (NS, bg_xml, body)
            rels = [("rId1", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout", "../slideLayouts/slideLayout1.xml")] + self._rels
            self.slides.append((xml, rels))
        return self.package()

    @staticmethod
    def rels_xml(rels):
        return (XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                + "".join('<Relationship Id="%s" Type="%s" Target="%s"/>' % r for r in rels) + '</Relationships>')

    def package(self):
        R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
        n = len(self.slides)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            ct = ('<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                  '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
                  '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
                  '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
                  '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
                  '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
                  '<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>'
                  '<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>'
                  '<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>'
                  '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
                  '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
                  + "".join('<Override PartName="/ppt/slides/slide%d.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' % (i + 1) for i in range(n)))
            z.writestr("[Content_Types].xml", XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + ct + '</Types>')
            z.writestr("_rels/.rels", self.rels_xml([
                ("rId1", R + "officeDocument", "ppt/presentation.xml"),
                ("rId2", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"),
                ("rId3", R + "extended-properties", "docProps/app.xml")]))
            now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            z.writestr("docProps/core.xml", XML + (
                '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" '
                'xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
                '<dc:title>%s</dc:title><dc:creator>Harmos</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">%s</dcterms:created>'
                '<dcterms:modified xsi:type="dcterms:W3CDTF">%s</dcterms:modified></cp:coreProperties>') % (x(self.spec.get("title") or "Harmos"), now, now))
            z.writestr("docProps/app.xml", XML + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Harmos</Application><Slides>%d</Slides></Properties>' % n)
            z.writestr("ppt/presentation.xml", XML + (
                '<p:presentation %s saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
                '<p:sldIdLst>%s</p:sldIdLst><p:sldSz cx="%d" cy="%d"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>') % (
                NS, "".join('<p:sldId id="%d" r:id="rId%d"/>' % (256 + i, 10 + i) for i in range(n)), SW, SH))
            z.writestr("ppt/_rels/presentation.xml.rels", self.rels_xml(
                [("rId1", R + "slideMaster", "slideMasters/slideMaster1.xml"), ("rId2", R + "theme", "theme/theme1.xml"),
                 ("rId3", R + "presProps", "presProps.xml"), ("rId4", R + "viewProps", "viewProps.xml"), ("rId5", R + "tableStyles", "tableStyles.xml")]
                + [("rId%d" % (10 + i), R + "slide", "slides/slide%d.xml" % (i + 1)) for i in range(n)]))
            z.writestr("ppt/presProps.xml", XML + '<p:presentationPr %s/>' % NS)
            z.writestr("ppt/viewProps.xml", XML + '<p:viewPr %s><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>' % NS)
            z.writestr("ppt/tableStyles.xml", XML + '<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>')
            empty_tree = ('<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/>'
                          '<a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree>')
            z.writestr("ppt/slideMasters/slideMaster1.xml", XML + (
                '<p:sldMaster %s><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>%s</p:cSld>'
                '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
                '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>'
                '<p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4000"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="2000"/></a:lvl1pPr></p:bodyStyle>'
                '<p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>') % (NS, empty_tree))
            z.writestr("ppt/slideMasters/_rels/slideMaster1.xml.rels", self.rels_xml(
                [("rId1", R + "slideLayout", "../slideLayouts/slideLayout1.xml"), ("rId2", R + "theme", "../theme/theme1.xml")]))
            z.writestr("ppt/slideLayouts/slideLayout1.xml", XML + (
                '<p:sldLayout %s type="blank" preserve="1"><p:cSld name="Vierge">%s</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>') % (NS, empty_tree))
            z.writestr("ppt/slideLayouts/_rels/slideLayout1.xml.rels", self.rels_xml([("rId1", R + "slideMaster", "../slideMasters/slideMaster1.xml")]))
            z.writestr("ppt/theme/theme1.xml", XML + self.theme())
            for i, (xml, rels) in enumerate(self.slides, 1):
                z.writestr("ppt/slides/slide%d.xml" % i, xml)
                z.writestr("ppt/slides/_rels/slide%d.xml.rels" % i, self.rels_xml(rels))
            for name, data in self.media:
                z.writestr("ppt/media/" + name, data)
        return buf.getvalue()

    def theme(self):
        c = lambda n, v: '<a:%s><a:srgbClr val="%s"/></a:%s>' % (n, v, n)
        clr = (c("dk1", "1E2329") + c("lt1", "FFFFFF") + c("dk2", "1F2733") + c("lt2", "F5F7FA") + c("accent1", self.accent)
               + c("accent2", "6FAE8C") + c("accent3", "C9A063") + c("accent4", "9C84C4") + c("accent5", "C97B7B") + c("accent6", "5FA3B3")
               + c("hlink", self.accent) + c("folHlink", "9C84C4"))
        font = '<a:latin typeface="%s"/><a:ea typeface=""/><a:cs typeface=""/>' % FONT
        solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
        ln = lambda w: '<a:ln w="%d" cap="flat" cmpd="sng" algn="ctr">%s<a:prstDash val="solid"/></a:ln>' % (w, solid)
        return ('<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Harmos"><a:themeElements>'
                '<a:clrScheme name="Harmos">%s</a:clrScheme>'
                '<a:fontScheme name="Harmos"><a:majorFont>%s</a:majorFont><a:minorFont>%s</a:minorFont></a:fontScheme>'
                '<a:fmtScheme name="Harmos"><a:fillStyleLst>%s%s%s</a:fillStyleLst><a:lnStyleLst>%s%s%s</a:lnStyleLst>'
                '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>'
                '<a:bgFillStyleLst>%s%s%s</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>') % (
            clr, font, font, solid, solid, solid, ln(6350), ln(12700), ln(19050), solid, solid, solid)


def build(spec):
    return Deck(spec if isinstance(spec, dict) else {}).build()
