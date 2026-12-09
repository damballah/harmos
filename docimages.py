"""Harmos — lecture des images (JPEG, PNG, GIF) pour les exports PDF et Word.

Bibliothèque standard seule. Pour le PDF :
  - JPEG : les octets sont repris tels quels (filtre DCTDecode) ;
  - PNG sans transparence : les données compressées sont reprises telles quelles
    (FlateDecode + prédicteur PNG) ;
  - PNG avec transparence : décodé, posé sur fond blanc, puis recompressé.
Le GIF n'est accepté que par Word ; dans un PDF il est remplacé par son libellé.
"""
import struct
import zlib

MAX_PIXELS = 4_000_000          # au-delà, la transparence est simplement ignorée (rapidité)


def sniff(data):
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if data[:3] == b"\xff\xd8\xff":
        return "jpeg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    return None


def size(data):
    """(type, largeur, hauteur) en pixels, ou None si l'image n'est pas lisible."""
    kind = sniff(data)
    try:
        if kind == "png":
            w, h = struct.unpack(">II", data[16:24])
            return kind, w, h
        if kind == "gif":
            w, h = struct.unpack("<HH", data[6:10])
            return kind, w, h
        if kind == "jpeg":
            j = _jpeg(data)
            return (kind, j[0], j[1]) if j else None
    except (struct.error, IndexError):
        return None
    return None


def _jpeg(data):
    i = 2
    while i + 9 < len(data):
        if data[i] != 0xFF:
            i += 1
            continue
        m = data[i + 1]
        if m in (0xD8, 0x01) or 0xD0 <= m <= 0xD7:
            i += 2
            continue
        ln = struct.unpack(">H", data[i + 2:i + 4])[0]
        if m in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            h, w = struct.unpack(">HH", data[i + 5:i + 9])
            return w, h, data[i + 9]
        i += 2 + ln
    return None


def _unfilter(raw, w, h, bpp):
    stride = w * bpp
    out = bytearray(h * stride)
    prev = bytearray(stride)
    i = 0
    for y in range(h):
        f = raw[i]
        i += 1
        line = bytearray(raw[i:i + stride])
        i += stride
        if f == 1:
            for x in range(bpp, stride):
                line[x] = (line[x] + line[x - bpp]) & 255
        elif f == 2:
            for x in range(stride):
                line[x] = (line[x] + prev[x]) & 255
        elif f == 3:
            for x in range(stride):
                a = line[x - bpp] if x >= bpp else 0
                line[x] = (line[x] + ((a + prev[x]) >> 1)) & 255
        elif f == 4:
            for x in range(stride):
                a = line[x - bpp] if x >= bpp else 0
                b = prev[x]
                c = prev[x - bpp] if x >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        out[y * stride:(y + 1) * stride] = line
        prev = line
    return out


def pdf_xobject(data):
    """(dictionnaire PDF sans << >>, flux) pour une image, ou None si non prise en charge."""
    kind = sniff(data)
    try:
        if kind == "jpeg":
            j = _jpeg(data)
            if not j:
                return None
            w, h, comps = j
            cs = {1: b"/DeviceGray", 3: b"/DeviceRGB", 4: b"/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]"}.get(comps)
            if not cs:
                return None
            return (b"/Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace %s /BitsPerComponent 8 /Filter /DCTDecode" % (w, h, cs), data), w, h
        if kind == "png":
            return _png(data)
    except (struct.error, IndexError, zlib.error, ValueError):
        return None
    return None


def _png(data):
    pos, idat, plte, hdr = 8, [], None, None
    while pos + 8 <= len(data):
        ln = struct.unpack(">I", data[pos:pos + 4])[0]
        typ, body = data[pos + 4:pos + 8], data[pos + 8:pos + 8 + ln]
        pos += 12 + ln
        if typ == b"IHDR":
            hdr = struct.unpack(">IIBBBBB", body)
        elif typ == b"PLTE":
            plte = body
        elif typ == b"IDAT":
            idat.append(body)
        elif typ == b"IEND":
            break
    if not hdr:
        return None
    w, h, bd, ct, _, _, interlace = hdr
    if interlace:
        return None
    raw = b"".join(idat)
    # reprise directe des données compressées
    if ct in (0, 2, 3) and (bd == 8 or (ct in (0, 3) and bd in (1, 2, 4))):
        colors = 3 if ct == 2 else 1
        if ct == 3:
            if not plte:
                return None
            cs = b"[/Indexed /DeviceRGB %d <%s>]" % (len(plte) // 3 - 1, plte.hex().encode())
        else:
            cs = b"/DeviceRGB" if ct == 2 else b"/DeviceGray"
        d = (b"/Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace %s /BitsPerComponent %d /Filter /FlateDecode "
             b"/DecodeParms << /Predictor 15 /Colors %d /BitsPerComponent %d /Columns %d >>" % (w, h, cs, bd, colors, bd, w))
        return (d, raw), w, h
    # transparence : décodage puis pose sur fond blanc
    if ct in (4, 6) and bd == 8:
        n = 2 if ct == 4 else 4
        px = _unfilter(zlib.decompress(raw), w, h, n)
        color = n - 1
        alpha = px[color::n]
        chans = [bytearray(px[k::n]) for k in range(color)]
        if w * h <= MAX_PIXELS:
            for i, a in enumerate(alpha):
                if a != 255:
                    for ch in chans:
                        ch[i] = (ch[i] * a + 255 * (255 - a)) // 255
        out = bytearray(w * h * color)
        for k, ch in enumerate(chans):
            out[k::color] = ch
        cs = b"/DeviceRGB" if color == 3 else b"/DeviceGray"
        d = b"/Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace %s /BitsPerComponent 8 /Filter /FlateDecode" % (w, h, cs)
        return (d, zlib.compress(bytes(out), 6)), w, h
    return None
