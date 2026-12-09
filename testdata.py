# -*- coding: utf-8 -*-
"""
Générateur de jeux de données de test (bibliothèque standard uniquement).

Produit des tâches réalistes (historique d'étapes et sessions de chrono étalés
sur plusieurs mois), des notes, des articles MyKBase, des images PNG et des
documents (Word, Excel, PDF, CSV, texte) liés aux tâches. Tout ce qui est créé
porte la marque « demo » et est listé dans .testdata.json pour pouvoir être
supprimé d'un clic.

Fonction provisoire : elle disparaîtra avec le bouton « DONNÉES DE TEST ».
"""

import json
import os
import random
import struct
import zipfile
import zlib
from datetime import datetime, timedelta, timezone
from xml.sax.saxutils import escape as xesc

MANIFEST = ".testdata.json"

# ----------------------------------------------------------------------------- vocabulaire
WORDS = {
    "fr": {
        "actions": ["Refonte de", "Migration de", "Audit de", "Optimisation de", "Correction de", "Mise à jour de",
                    "Documentation de", "Tests de", "Déploiement de", "Conception de", "Intégration de", "Automatisation de",
                    "Sécurisation de", "Nettoyage de"],
        "objects": ["la page de connexion", "l'API de facturation", "la base clients", "l'export CSV", "le tableau de bord ventes",
                    "la recherche produits", "l'application mobile", "le module de paiement", "les notifications e-mail",
                    "le serveur de préproduction", "la gestion des droits", "l'annuaire LDAP", "la sauvegarde nocturne",
                    "le portail fournisseurs", "le moteur de rapports", "la file d'impression", "le site vitrine", "l'intranet RH"],
        "themes": {
            "Sécurité": ["renforcer l'authentification", "corriger une faille signalée", "chiffrer les données sensibles", "revoir les droits d'accès"],
            "Performance": ["réduire le temps de chargement", "alléger les requêtes", "mettre en cache les résultats", "optimiser les index"],
            "Interface": ["moderniser l'écran", "améliorer l'ergonomie", "adapter l'affichage mobile", "harmoniser les couleurs"],
            "Données": ["fiabiliser l'import", "nettoyer les doublons", "ajouter des contrôles de saisie", "archiver l'historique"],
            "Infrastructure": ["migrer vers le nouveau serveur", "superviser les services", "automatiser le déploiement", "mettre à jour le système"],
            "Facturation": ["gérer les avoirs", "générer les factures en PDF", "relancer les impayés", "calculer la TVA par pays"],
            "Support": ["traiter les tickets en attente", "rédiger la FAQ", "former l'équipe support", "analyser les retours clients"],
        },
        "context": ["Les utilisateurs signalent des lenteurs depuis la dernière mise à jour.", "Demande de la direction pour le prochain trimestre.",
                    "Suite à l'audit de sécurité de septembre.", "Le prestataire actuel arrête la maintenance en fin d'année.",
                    "Plusieurs clients ont remonté le même problème au support.", "Prérequis pour le lancement de la nouvelle offre."],
        "objectives": ["Réduire de moitié le temps de traitement", "Valider la solution avec deux utilisateurs pilotes", "Documenter la procédure dans MyKBase",
                       "Livrer sans interruption de service", "Couvrir le code par des tests automatisés", "Former l'équipe avant la mise en production"],
        "checks": ["Analyse des besoins", "Maquette validée", "Développement terminé", "Recette utilisateur", "Mise en production", "Communication aux équipes"],
        "h_context": "Contexte", "h_goals": "Objectifs", "h_checks": "Points de contrôle", "h_docs": "Documents", "h_mockup": "Maquette de référence",
        "cats": {"img": "Maquettes", "spec": "Spécifications", "cr": "Comptes rendus", "data": "Données"},
        "note_titles": ["Réunion de suivi — {o}", "Point d'équipe du {d}", "Idées pour {o}", "Compte rendu : {o}", "Questions ouvertes sur {o}",
                        "Retours utilisateurs — {o}", "Préparation de la démo de {o}", "Échange avec le prestataire", "Notes de lecture : {o}", "Pense-bête {d}"],
        "note_lines": ["Décision : on part sur la solution la plus simple.", "À vérifier avec l'équipe infrastructure.", "Prochaine réunion dans deux semaines.",
                       "Le budget est validé pour cette phase.", "Risque : dépendance au prestataire externe.", "Penser à mettre à jour la documentation.",
                       "Les tests de charge sont encourageants.", "Demander un accès au serveur de recette."],
        "h_decisions": "Décisions", "h_todo": "À faire", "h_related": "Tâches concernées", "h_see": "Voir aussi",
        "tabs": [("Procédures", "#c9a063", False), ("Architecture", "#6b9bd8", False), ("Astuces", "#6fae8c", False), ("Infra perso", "#c97b7b", True)],
        "articles": ["Déployer en production", "Restaurer une sauvegarde", "Créer un compte de service", "Conventions de nommage Git",
                     "Schéma de la base clients", "Flux d'authentification SSO", "Raccourcis utiles de l'éditeur", "Lire les logs du serveur",
                     "Configurer le VPN", "Checklist de recette", "Renouveler les certificats TLS", "Variables d'environnement"],
        "steps": ["Prévenir l'équipe sur le canal habituel", "Vérifier que la sauvegarde de la nuit est complète", "Lancer le script de déploiement",
                  "Contrôler les journaux pendant dix minutes", "Mettre à jour le ticket associé", "Tester l'accès depuis un poste utilisateur"],
        "h_steps": "Étapes", "h_tip": "Astuce", "tip": "En cas de doute, demander une relecture avant d'appliquer la procédure.",
        "doc": {"spec": "Cahier des charges", "cr": "Compte rendu de réunion", "budget": "Budget prévisionnel", "time": "Suivi des temps",
                "recette": "Procédure de recette", "export": "Export clients", "tech": "Notes techniques",
                "mock_login": "Maquette page de connexion", "mock_dash": "Maquette tableau de bord", "mock_mobile": "Capture application mobile",
                "archi": "Schéma d'architecture", "board": "Photo du tableau blanc"},
    },
    "en": {
        "actions": ["Redesign of", "Migration of", "Audit of", "Optimisation of", "Fix for", "Update of", "Documentation of", "Testing of",
                    "Deployment of", "Design of", "Integration of", "Automation of", "Hardening of", "Clean-up of"],
        "objects": ["the login page", "the billing API", "the customer database", "the CSV export", "the sales dashboard", "product search",
                    "the mobile app", "the payment module", "e-mail notifications", "the staging server", "access management",
                    "the LDAP directory", "the nightly backup", "the supplier portal", "the reporting engine", "the print queue", "the website", "the HR intranet"],
        "themes": {
            "Security": ["strengthen authentication", "fix a reported vulnerability", "encrypt sensitive data", "review access rights"],
            "Performance": ["reduce loading time", "lighten database queries", "cache the results", "optimise indexes"],
            "Interface": ["modernise the screen", "improve usability", "adapt the mobile layout", "harmonise colours"],
            "Data": ["make the import reliable", "remove duplicates", "add input checks", "archive the history"],
            "Infrastructure": ["move to the new server", "monitor the services", "automate deployment", "update the system"],
            "Billing": ["handle credit notes", "generate PDF invoices", "chase unpaid invoices", "compute VAT per country"],
            "Support": ["clear pending tickets", "write the FAQ", "train the support team", "analyse customer feedback"],
        },
        "context": ["Users report slowness since the last update.", "Requested by management for next quarter.", "Follow-up to the September security audit.",
                    "The current provider ends maintenance at year end.", "Several customers reported the same issue to support.", "Prerequisite for the new offer launch."],
        "objectives": ["Halve the processing time", "Validate the solution with two pilot users", "Document the procedure in MyKBase",
                       "Ship without service interruption", "Cover the code with automated tests", "Train the team before go-live"],
        "checks": ["Needs analysis", "Mock-up approved", "Development complete", "User acceptance", "Go-live", "Team communication"],
        "h_context": "Context", "h_goals": "Goals", "h_checks": "Checkpoints", "h_docs": "Documents", "h_mockup": "Reference mock-up",
        "cats": {"img": "Mock-ups", "spec": "Specifications", "cr": "Meeting minutes", "data": "Data"},
        "note_titles": ["Follow-up meeting — {o}", "Team sync {d}", "Ideas for {o}", "Minutes: {o}", "Open questions about {o}", "User feedback — {o}",
                        "Preparing the demo of {o}", "Call with the provider", "Reading notes: {o}", "Reminder {d}"],
        "note_lines": ["Decision: we go for the simplest solution.", "To check with the infrastructure team.", "Next meeting in two weeks.",
                       "Budget approved for this phase.", "Risk: dependency on the external provider.", "Remember to update the documentation.",
                       "Load tests look promising.", "Ask for access to the test server."],
        "h_decisions": "Decisions", "h_todo": "To do", "h_related": "Related tasks", "h_see": "See also",
        "tabs": [("Procedures", "#c9a063", False), ("Architecture", "#6b9bd8", False), ("Tips", "#6fae8c", False), ("Personal infra", "#c97b7b", True)],
        "articles": ["Deploy to production", "Restore a backup", "Create a service account", "Git naming conventions", "Customer database schema",
                     "SSO authentication flow", "Useful editor shortcuts", "Reading server logs", "Configure the VPN", "Acceptance checklist",
                     "Renew TLS certificates", "Environment variables"],
        "steps": ["Notify the team on the usual channel", "Check that last night's backup is complete", "Run the deployment script",
                  "Watch the logs for ten minutes", "Update the related ticket", "Test access from a user workstation"],
        "h_steps": "Steps", "h_tip": "Tip", "tip": "When in doubt, ask for a review before applying the procedure.",
        "doc": {"spec": "Specifications", "cr": "Meeting minutes", "budget": "Budget forecast", "time": "Time tracking", "recette": "Acceptance procedure",
                "export": "Customer export", "tech": "Technical notes", "mock_login": "Login page mock-up", "mock_dash": "Dashboard mock-up",
                "mock_mobile": "Mobile app screenshot", "archi": "Architecture diagram", "board": "Whiteboard photo"},
    },
}



def fr_contract(s):
    """de le → du, de les → des, à le → au, à les → aux."""
    import re as _re
    s = _re.sub(r"\bde le\b", "du", s)
    s = _re.sub(r"\bde les\b", "des", s)
    s = _re.sub(r"\bà le\b", "au", s)
    return _re.sub(r"\bà les\b", "aux", s)


# ----------------------------------------------------------------------------- outils de dates
def iso(dt):
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds")


def local_at(day, hour, minute=0):
    """Date locale (fuseau de l'ordinateur) à l'heure donnée."""
    d = datetime(day.year, day.month, day.day, int(hour), int(minute))
    return d.astimezone()


def workday(dt, rng):
    while dt.weekday() >= 5:
        dt += timedelta(days=1)
    return dt


def next_step(prev, days, rng):
    """Changement d'étape `days` jours plus tard, un jour ouvré, pendant les heures de bureau."""
    d = workday(prev + timedelta(days=days), rng)
    d = local_at(d.date(), rng.randint(9, 17), rng.choice([0, 15, 30, 45]))
    return d if d > prev else prev + timedelta(hours=rng.uniform(1, 3))


# ----------------------------------------------------------------------------- images PNG
class Canvas:
    def __init__(self, w, h, bg):
        self.w, self.h = w, h
        self.px = bytearray(bytes(bg) * (w * h))

    def rect(self, x, y, w, h, c):
        x0, y0, x1, y1 = max(0, int(x)), max(0, int(y)), min(self.w, int(x + w)), min(self.h, int(y + h))
        if x1 <= x0 or y1 <= y0:
            return
        row = bytes(c) * (x1 - x0)
        for yy in range(y0, y1):
            i = (yy * self.w + x0) * 3
            self.px[i:i + len(row)] = row

    def circle(self, cx, cy, r, c):
        for yy in range(max(0, int(cy - r)), min(self.h, int(cy + r) + 1)):
            dy = yy - cy
            span = (r * r - dy * dy)
            if span < 0:
                continue
            dx = int(span ** 0.5)
            self.rect(cx - dx, yy, 2 * dx + 1, 1, c)

    def gradient(self, c1, c2):
        for yy in range(self.h):
            t = yy / max(1, self.h - 1)
            c = tuple(int(a + (b - a) * t) for a, b in zip(c1, c2))
            self.rect(0, yy, self.w, 1, c)

    def text_lines(self, x, y, widths, c, h=8, gap=14):
        for i, w in enumerate(widths):
            self.rect(x, y + i * gap, w, h, c)

    def png(self):
        raw = b"".join(b"\x00" + bytes(self.px[y * self.w * 3:(y + 1) * self.w * 3]) for y in range(self.h))

        def chunk(t, d):
            return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
        return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", self.w, self.h, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


PALETTES = [((107, 155, 216), (240, 243, 247)), ((111, 174, 140), (238, 244, 240)), ((201, 160, 99), (247, 243, 236)),
            ((156, 132, 196), (243, 240, 248)), ((201, 123, 123), (248, 240, 240))]


def img_login(rng):
    acc, bg = rng.choice(PALETTES)
    c = Canvas(960, 600, bg)
    c.rect(0, 0, 960, 56, (30, 34, 42))
    c.text_lines(24, 22, [120], (200, 205, 215), h=12)
    c.rect(330, 120, 300, 380, (255, 255, 255)); c.rect(330, 120, 300, 4, acc)
    c.circle(480, 185, 32, acc)
    for i, y in enumerate((250, 320)):
        c.text_lines(360, y, [90], (150, 155, 165), h=8)
        c.rect(360, y + 16, 240, 36, (238, 240, 244))
    c.rect(360, 410, 240, 42, acc)
    c.text_lines(440, 427, [80], (255, 255, 255), h=8)
    c.text_lines(400, 470, [160], (170, 175, 185), h=6)
    return c.png()


def img_dashboard(rng):
    acc, bg = rng.choice(PALETTES)
    c = Canvas(960, 600, bg)
    c.rect(0, 0, 200, 600, (32, 36, 44))
    c.text_lines(24, 30, [110, 90, 120, 80, 100, 70], (120, 128, 140), h=8, gap=36)
    c.rect(200, 0, 760, 60, (255, 255, 255))
    for i in range(3):
        x = 230 + i * 240
        c.rect(x, 90, 210, 110, (255, 255, 255)); c.rect(x, 90, 4, 110, acc)
        c.text_lines(x + 20, 110, [80], (150, 155, 165), h=8)
        c.rect(x + 20, 140, 90 + rng.randint(0, 60), 26, (40, 44, 52))
    c.rect(230, 230, 690, 340, (255, 255, 255))
    for i in range(12):
        h = rng.randint(60, 260)
        c.rect(260 + i * 54, 540 - h, 34, h, acc if i % 3 else tuple(int(v * .7) for v in acc))
    return c.png()


def img_mobile(rng):
    acc, bg = rng.choice(PALETTES)
    c = Canvas(600, 900, (52, 56, 66))
    c.rect(150, 60, 300, 780, (20, 22, 26)); c.rect(162, 90, 276, 720, bg)
    c.rect(162, 90, 276, 64, acc)
    c.text_lines(184, 116, [120], (255, 255, 255), h=12)
    for i in range(8):
        y = 174 + i * 78
        c.circle(198, y + 26, 18, tuple(min(255, int(v * 1.1)) for v in acc))
        c.text_lines(228, y + 14, [150 - (i % 3) * 20, 110], (90, 95, 105), h=8, gap=18)
        c.rect(162, y + 70, 276, 1, (220, 222, 228))
    return c.png()


def img_archi(rng):
    c = Canvas(960, 600, (250, 251, 253))
    cols = [(107, 155, 216), (111, 174, 140), (201, 160, 99), (156, 132, 196)]
    boxes = [(80, 250), (340, 120), (340, 380), (620, 250), (820, 120)]
    for i, (x, y) in enumerate(boxes):
        col = cols[i % len(cols)]
        c.rect(x, y, 130 if i < 4 else 110, 90, col)
        c.text_lines(x + 18, y + 30, [80, 60], (255, 255, 255), h=8, gap=18)
    for (x0, y0, x1, y1) in [(210, 295, 340, 295), (275, 165, 275, 425), (275, 165, 340, 165), (275, 425, 340, 425),
                             (470, 165, 545, 165), (545, 165, 545, 425), (470, 425, 545, 425), (545, 295, 620, 295), (750, 165, 820, 165)]:
        c.rect(min(x0, x1), min(y0, y1), abs(x1 - x0) or 3, abs(y1 - y0) or 3, (120, 128, 140))
    return c.png()


def img_board(rng):
    c = Canvas(960, 640, (0, 0, 0))
    c.gradient((236, 238, 240), (205, 209, 214))
    notes = [(253, 230, 138), (167, 243, 208), (191, 219, 254), (251, 207, 232), (254, 215, 170)]
    for i in range(14):
        x, y = rng.randint(40, 820), rng.randint(40, 500)
        col = rng.choice(notes)
        c.rect(x + 4, y + 4, 110, 100, (180, 184, 190))
        c.rect(x, y, 110, 100, col)
        c.text_lines(x + 12, y + 18, [80, 70, 50], (90, 90, 90), h=6, gap=16)
    return c.png()


# ----------------------------------------------------------------------------- documents
def _zip(files):
    import io
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in files:
            z.writestr(name, data)
    return buf.getvalue()


def make_docx(title, paragraphs):
    W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    body = ['<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="40"/></w:rPr><w:t>%s</w:t></w:r></w:p>' % xesc(title)]
    for kind, text in paragraphs:
        if kind == "h":
            body.append('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t>%s</w:t></w:r></w:p>' % xesc(text))
        elif kind == "li":
            body.append('<w:p><w:pPr><w:pStyle w:val="ListBullet"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">%s</w:t></w:r></w:p>' % xesc(text))
        elif kind == "table":
            rows = "".join("<w:tr>%s</w:tr>" % "".join('<w:tc><w:p><w:r><w:t>%s</w:t></w:r></w:p></w:tc>' % xesc(str(c)) for c in r) for r in text)
            body.append('<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>%s</w:tbl>' % rows)
        else:
            body.append('<w:p><w:r><w:t xml:space="preserve">%s</w:t></w:r></w:p>' % xesc(text))
    doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="%s"><w:body>%s<w:sectPr/></w:body></w:document>' % (W, "".join(body))
    return _zip([
        ("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
         '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
         '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
        ("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
         '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
        ("word/document.xml", doc),
    ])


def _col(i):
    s = ""
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s


def make_xlsx(sheets):
    """sheets : [(nom, [[valeurs…], …])]"""
    S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    files, wb_sheets, wb_rels, ct = [], [], [], []
    for n, (name, rows) in enumerate(sheets, 1):
        xml_rows = []
        for ri, row in enumerate(rows, 1):
            cells = []
            for ci, v in enumerate(row):
                ref = "%s%d" % (_col(ci), ri)
                if isinstance(v, (int, float)):
                    cells.append('<c r="%s"><v>%s</v></c>' % (ref, v))
                else:
                    cells.append('<c r="%s" t="inlineStr"><is><t>%s</t></is></c>' % (ref, xesc(str(v))))
            xml_rows.append('<row r="%d">%s</row>' % (ri, "".join(cells)))
        files.append(("xl/worksheets/sheet%d.xml" % n, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="%s"><sheetData>%s</sheetData></worksheet>' % (S, "".join(xml_rows))))
        wb_sheets.append('<sheet name="%s" sheetId="%d" r:id="rId%d"/>' % (xesc(name), n, n))
        wb_rels.append('<Relationship Id="rId%d" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet%d.xml"/>' % (n, n))
        ct.append('<Override PartName="/xl/worksheets/sheet%d.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' % n)
    files += [
        ("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
         '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
         '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>%s</Types>' % "".join(ct)),
        ("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
         '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
        ("xl/workbook.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="%s" xmlns:r="%s"><sheets>%s</sheets></workbook>' % (S, R, "".join(wb_sheets))),
        ("xl/_rels/workbook.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">%s</Relationships>' % "".join(wb_rels)),
    ]
    return _zip(files)


def make_pdf(title, lines):
    def pdf_text(s):
        s = s.encode("cp1252", "replace").decode("latin-1")
        return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    content = ["BT /F1 22 Tf 72 770 Td (%s) Tj ET" % pdf_text(title)]
    y = 735
    for ln in lines:
        content.append("BT /F1 12 Tf 72 %d Td (%s) Tj ET" % (y, pdf_text(ln)))
        y -= 20
    stream = "\n".join(content).encode("latin-1")
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
            b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    for off in offsets:
        out += b"%010d 00000 n \n" % off
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    return bytes(out)


# ----------------------------------------------------------------------------- génération
def generate(store, files_dir, root, lang="fr", n_tasks=20, n_notes=10, n_articles=10, seed=None):
    rng = random.Random(seed)
    L = WORDS["fr" if str(lang).startswith("fr") else "en"]
    now = datetime.now().astimezone()
    manifest_path = os.path.join(root, MANIFEST)
    try:
        manifest = json.load(open(manifest_path, encoding="utf-8"))
    except (OSError, ValueError):
        manifest = {"files": [], "categories": []}

    # --- fichiers
    def save_file(cat, name, data):
        folder = os.path.join(files_dir, cat)
        os.makedirs(folder, exist_ok=True)
        name = store._free_name(folder, name)
        with open(os.path.join(folder, name), "wb") as fh:
            fh.write(data)
        rel = cat + "/" + name
        manifest["files"].append(rel)
        if cat not in manifest["categories"]:
            manifest["categories"].append(cat)
        return rel

    D, C = L["doc"], L["cats"]
    stamp = now.strftime("%d-%m")
    images = [
        save_file(C["img"], "%s.png" % D["mock_login"], img_login(rng)),
        save_file(C["img"], "%s.png" % D["mock_dash"], img_dashboard(rng)),
        save_file(C["img"], "%s.png" % D["mock_mobile"], img_mobile(rng)),
        save_file(C["img"], "%s.png" % D["archi"], img_archi(rng)),
        save_file(C["img"], "%s %s.png" % (D["board"], stamp), img_board(rng)),
    ]
    obj = rng.choice(L["objects"])
    docs = [
        save_file(C["spec"], "%s - %s.docx" % (D["spec"], obj.split(" ", 1)[-1]), make_docx(D["spec"], [
            ("h", "1. " + L["h_context"]), ("p", rng.choice(L["context"])), ("h", "2. " + L["h_goals"])]
            + [("li", o) for o in rng.sample(L["objectives"], 3)]
            + [("h", "3. " + L["h_checks"]), ("table", [["#", L["h_checks"], "OK"]] + [[i + 1, c, rng.choice(["✓", "—"])] for i, c in enumerate(L["checks"][:4])])])),
        save_file(C["cr"], "%s %s.docx" % (D["cr"], stamp), make_docx(D["cr"], [("h", L["h_decisions"])] + [("li", x) for x in rng.sample(L["note_lines"], 4)]
                                                                               + [("h", L["h_todo"])] + [("li", x) for x in rng.sample(L["objectives"], 2)])),
        save_file(C["data"], "%s.xlsx" % D["budget"], make_xlsx([
            (D["budget"][:28], [["Poste" if L is WORDS["fr"] else "Item", "T1", "T2", "T3", "T4"]]
             + [[x, *[rng.randint(5, 60) * 100 for _ in range(4)]] for x in (["Licences", "Formation", "Prestataire", "Matériel", "Hébergement"] if L is WORDS["fr"] else ["Licences", "Training", "Contractor", "Hardware", "Hosting"])]),
            ("Synthèse" if L is WORDS["fr"] else "Summary", [["Total", rng.randint(200, 900) * 100]])])),
        save_file(C["data"], "%s.xlsx" % D["time"], make_xlsx([(D["time"][:28], [["Semaine" if L is WORDS["fr"] else "Week", "Heures" if L is WORDS["fr"] else "Hours"]]
                                                                + [["S%d" % w, round(rng.uniform(12, 38), 1)] for w in range(36, 49)])])),
        save_file(C["spec"], "%s.pdf" % D["recette"], make_pdf(D["recette"], ["%d. %s" % (i + 1, s) for i, s in enumerate(L["steps"])])),
        save_file(C["data"], "%s.csv" % D["export"], ("﻿" + "id;nom;ville;ca\n" + "\n".join(
            "%d;%s;%s;%d" % (1000 + i, rng.choice(["Durand", "Martin", "Bernard", "Petit", "Robert", "Richard", "Moreau"]),
                             rng.choice(["Lille", "Lyon", "Nantes", "Bordeaux", "Paris", "Wasquehal"]), rng.randint(500, 90000)) for i in range(40))).encode("utf-8")),
        save_file(C["cr"], "%s.txt" % D["tech"], ("\n".join(["%s — %s" % (D["tech"], now.strftime("%d/%m/%Y")), ""] + ["- " + x for x in rng.sample(L["note_lines"], 5)])).encode("utf-8")),
    ]

    # --- tâches : dans le pipeline par défaut (celui que montre le Kanban), avec ses étapes
    pipe = store.pipeline(store.config.get("defaultPipeline") or "base") or store.pipeline("base")
    PID = pipe["id"]
    STAGES = [s["id"] for s in pipe["stages"]]
    N = len(STAGES)
    FINAL = STAGES[-1]
    theme_names = list(L["themes"].keys())
    created_tasks = []
    used_titles = {t["title"] for t in list(store.tasks.values()) + list(store.archives.values())}
    for i in range(n_tasks):
        for _ in range(20):
            title = fr_contract("%s %s" % (rng.choice(L["actions"]), rng.choice(L["objects"])))
            if title not in used_titles:
                break
        used_titles.add(title)
        theme = rng.choice(theme_names)
        short = "%s : %s" % (theme, rng.choice(L["themes"][theme])) if L is WORDS["fr"] else "%s: %s" % (theme, rng.choice(L["themes"][theme]))
        difficulty = rng.choices([1, 2, 3, 4, 5], [10, 25, 30, 22, 13])[0]
        days_ago = int(180 * rng.random() ** 1.3) + 1
        created = workday(local_at((now - timedelta(days=days_ago)).date(), rng.randint(8, 16), rng.choice([0, 15, 30, 45])), rng)
        if created > now:
            created = now - timedelta(hours=2)

        # étape atteinte : les tâches récentes sont moins avancées
        if N == 1:
            target = 0
        elif days_ago < 7:
            target = min(N - 2, rng.choices([0, 1, 2], [55, 35, 10])[0])
        else:
            # environ la moitié des tâches anciennes atteignent la dernière étape
            target = N - 1 if rng.random() < 0.5 else rng.randint(0, max(0, N - 2))
        hist, t = [(STAGES[0], created)], created
        speed = 0.6 + difficulty * 0.35
        for s in range(1, target + 1):
            # étape d'avant : première = analyse, dernière avant la fin = vérification, autres = travail
            prev = s - 1
            if prev == 0:
                dur = rng.uniform(0.3, 5)
            elif prev == N - 2 and N > 2:
                dur = rng.uniform(0.5, 6)
            else:
                dur = rng.uniform(2, 16) * speed / max(1, N - 3)
            t = next_step(t, dur, rng)
            if t >= now:
                break
            hist.append((STAGES[s], t))
            # retour à l'étape précédente après vérification (avant-dernière étape, pipelines d'au moins 4 étapes)
            if N >= 4 and s == N - 2 and rng.random() < 0.22:
                t2 = next_step(t, rng.uniform(0.5, 3), rng)
                if t2 < now:
                    hist.append((STAGES[s - 1], t2)); t = t2
                    t3 = next_step(t, rng.uniform(1, 5), rng)
                    if t3 < now:
                        hist.append((STAGES[s], t3)); t = t3

        # clôture : la plupart des tâches arrivées à la dernière étape sont déclarées terminées
        # quelques heures ou jours plus tard ; les autres attendent la clôture (bouton ■).
        closed_at = None
        if hist[-1][0] == FINAL and (N > 1 or days_ago >= 7) and rng.random() < 0.85:
            c = next_step(hist[-1][1], rng.uniform(0.2, 4), rng)
            if c < now - timedelta(hours=1):
                closed_at = c

        # sessions de chrono, pendant les étapes de travail (dernière étape : jusqu'à la clôture)
        sessions = []
        for k, (stage, start) in enumerate(hist):
            is_final = stage == FINAL and k == len(hist) - 1
            end = hist[k + 1][1] if k + 1 < len(hist) else (closed_at or now)
            if end <= start:
                continue
            span_days = max(0.2, (end - start).total_seconds() / 86400)
            idx = STAGES.index(stage)
            rate = 0.35 if is_final else 0.5 if idx == 0 else 0.6 if idx == N - 2 else 0.8
            count = max(1, int(span_days * rate * rng.uniform(0.6, 1.2)))
            for _ in range(min(count, 40)):
                day = start + timedelta(days=rng.uniform(0, span_days))
                if day.weekday() >= 5:
                    continue
                s_at = local_at(day.date(), rng.randint(8, 17), rng.choice([0, 10, 20, 30, 40, 50]))
                minutes = int(rng.uniform(15, 75) * (0.7 + difficulty * 0.3))
                e_at = s_at + timedelta(minutes=minutes)
                if s_at < start or e_at > end or e_at > now:
                    continue
                sessions.append({"start": iso(s_at), "end": iso(e_at), "seconds": minutes * 60})
        sessions.sort(key=lambda x: x["start"])

        # description longue en Markdown, avec images et documents liés
        files = []
        lines = ["## " + L["h_context"], rng.choice(L["context"]), "", "## " + L["h_goals"]]
        lines += ["- " + o for o in rng.sample(L["objectives"], rng.randint(2, 3))]
        lines += ["", "## " + L["h_checks"]]
        done_n = min(len(L["checks"]), 1 + round(target * 6 / max(1, N - 1)))
        lines += ["- [%s] %s" % ("x" if j < done_n else " ", c) for j, c in enumerate(L["checks"][:5])]
        if rng.random() < 0.45:
            img = rng.choice(images)
            files.append(img)
            lines += ["", "### " + L["h_mockup"], "![%s](file:%s){width=%d}" % (os.path.splitext(img.split("/")[-1])[0], store_url(img), rng.choice([320, 360, 420]))]
        if rng.random() < 0.6:
            picked = rng.sample(docs, rng.randint(1, 3))
            files += picked
            lines += ["", "### " + L["h_docs"], " · ".join("[%s](file:%s)" % (os.path.splitext(d.split("/")[-1])[0], store_url(d)) for d in picked)]

        task = store.create_task({"title": title, "short": short, "long": "\n".join(lines), "difficulty": difficulty,
                                  "pipeline": PID, "stage": hist[-1][0],
                                  "reference": {"text": "JIRA-%d" % rng.randint(100, 2999), "url": ""} if rng.random() < 0.5 else {}})
        if task.get("reference", {}).get("text") and rng.random() < 0.6:
            task["reference"]["url"] = "https://jira.example.com/browse/" + task["reference"]["text"]
        # estimation : sous-estimée sur les tâches difficiles (de quoi nourrir le calibrage)
        spent = sum(s["seconds"] for s in sessions)
        estimate = 0
        if rng.random() < 0.8:
            bias = {1: 0.95, 2: 1.0, 3: 1.15, 4: 1.35, 5: 1.6}[difficulty] * rng.uniform(0.8, 1.2)
            base = spent if closed_at else max(spent * 1.4, 3600 * (1 + difficulty * 1.5))
            estimate = max(1800, int(round(base / bias / 900.0)) * 900)
        # échéance : la plupart des tâches en cours en ont une (quelques-unes dépassées), et une partie des tâches clôturées
        due = ""
        if closed_at and rng.random() < 0.55:
            due = (closed_at + timedelta(days=rng.randint(-4, 5))).date().isoformat()
        elif not closed_at and rng.random() < 0.7:
            due = (now + timedelta(days=rng.choice([-9, -3, -1, 0, 1, 2, 4, 6, 9, 12, 16, 21, 27, 35]) + rng.randint(0, 2))).date().isoformat()
        history = [{"stage": s, "pipeline": PID, "at": iso(a)} for s, a in hist]
        if closed_at:
            history.append({"event": "closed", "at": iso(closed_at)})
        task.update({
            "created": iso(created), "updated": iso(max([closed_at or hist[-1][1], hist[-1][1]] + [datetime.fromisoformat(s["end"]) for s in sessions])),
            "history": history, "closedAt": iso(closed_at) if closed_at else None, "due": due, "estimate": estimate,
            "sessions": sessions, "timeTotal": sum(s["seconds"] for s in sessions), "timerStart": None,
            "files": list(dict.fromkeys(files)), "demo": True, "order": int(created.timestamp() * 1000),
        })
        store.save_task(task)
        created_tasks.append(task)
        # archivage des tâches clôturées depuis longtemps
        if closed_at and (now - closed_at).days > 12 and rng.random() < 0.35:
            arch_at = min(now - timedelta(hours=1), closed_at + timedelta(days=rng.uniform(3, 12)))
            store.archive_task(task["id"])
            task["archivedAt"] = iso(arch_at)
            task["history"][-1]["at"] = iso(arch_at)
            store.save_task(task, archived=True)

    all_ids = [t["id"] for t in created_tasks]

    # --- notes
    notes = []
    for i in range(n_notes):
        when = now - timedelta(days=rng.uniform(0, 120))
        o = rng.choice(L["objects"])
        title = fr_contract(rng.choice(L["note_titles"]).format(o=o, d=when.strftime("%d/%m")))
        linked = rng.sample(all_ids, min(len(all_ids), rng.randint(0, 3))) if all_ids else []
        body = ["## " + L["h_decisions"]] + ["- " + x for x in rng.sample(L["note_lines"], 3)] + ["", "## " + L["h_todo"]] \
            + ["- [ ] " + x for x in rng.sample(L["objectives"], 2)]
        if linked:
            body += ["", "## " + L["h_related"], " · ".join(linked)]
        nfiles = rng.sample(docs, 1) if rng.random() < 0.3 else []
        note = store.create_note({"title": title, "body": "\n".join(body), "tasks": linked, "files": nfiles})
        note.update({"created": iso(when), "updated": iso(min(now, when + timedelta(days=rng.uniform(0, 10)))), "demo": True})
        store.save_note(note)
        notes.append(note)

    # --- MyKBase
    tabs = {}
    for name, color, private in L["tabs"]:
        existing = next((t for t in store.tabs.values() if t["name"] == name), None)
        if not existing:
            existing = store.create_tab({"name": name, "color": color, "private": private})
            existing["demo"] = True
            store.save_tab(existing)
        tabs[name] = existing
    tab_list = list(tabs.values())
    titles = rng.sample(L["articles"], min(n_articles, len(L["articles"])))
    while len(titles) < n_articles:
        titles.append(rng.choice(L["articles"]) + " (%d)" % len(titles))
    made = []
    for title in titles:
        when = now - timedelta(days=rng.uniform(0, 150))
        tab = rng.choice(tab_list)
        body = ["## " + L["h_steps"]] + ["%d. %s" % (j + 1, s) for j, s in enumerate(rng.sample(L["steps"], 4))] \
            + ["", "> **%s** — %s" % (L["h_tip"], L["tip"])]
        afiles = []
        if rng.random() < 0.35:
            img = rng.choice(images)
            afiles.append(img)
            body += ["", "![%s](file:%s){width=360}" % (os.path.splitext(img.split("/")[-1])[0], store_url(img))]
        art = store.create_article({"tab": tab["id"], "title": title, "body": "\n".join(body),
                                    "private": tab.get("private", False) or rng.random() < 0.1,
                                    "tasks": rng.sample(all_ids, min(len(all_ids), rng.randint(0, 2))) if all_ids else [],
                                    "notes": [n["id"] for n in rng.sample(notes, min(len(notes), rng.randint(0, 2)))],
                                    "files": afiles})
        art.update({"created": iso(when), "updated": iso(min(now, when + timedelta(days=rng.uniform(0, 20)))), "demo": True})
        store.save_article(art)
        made.append(art)
    # renvois entre articles (« Voir aussi : A-0003 ») : alimentent « Cité dans » et la carte
    for art in made:
        others = [a for a in made if a is not art]
        if others and rng.random() < 0.5:
            refs = [a["id"] for a in rng.sample(others, min(len(others), rng.randint(1, 2)))]
            if all_ids and rng.random() < 0.4:
                refs.append(rng.choice(all_ids))
            art["body"] += "\n\n**%s** : %s" % (L["h_see"], " · ".join(refs)) if L is WORDS["fr"] else "\n\n**%s**: %s" % (L["h_see"], " · ".join(refs))
            store.save_article(art)

    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)
    return {"tasks": len(created_tasks), "notes": len(notes), "articles": len(titles), "files": len(images) + len(docs)}


def store_url(path):
    from urllib.parse import quote
    return "/".join(quote(seg, safe="!'*") for seg in path.split("/"))


def clear(store, files_dir, root):
    """Supprime tout ce qui porte la marque « demo » et les fichiers générés."""
    counts = {"tasks": 0, "notes": 0, "articles": 0, "files": 0}
    for tid in [t["id"] for t in store.tasks.values() if t.get("demo")]:
        store.delete_task(tid); counts["tasks"] += 1
    for tid in [t["id"] for t in store.archives.values() if t.get("demo")]:
        store.delete_task(tid, archived=True); counts["tasks"] += 1
    for nid in [n["id"] for n in store.notes.values() if n.get("demo")]:
        store.delete_note(nid); counts["notes"] += 1
    for aid in [a["id"] for a in store.articles.values() if a.get("demo")]:
        store.delete_article(aid); counts["articles"] += 1
    for kid in [k["id"] for k in store.tabs.values() if k.get("demo")]:
        if not any(a["tab"] == kid for a in store.articles.values()):
            store.delete_tab(kid)
    manifest_path = os.path.join(root, MANIFEST)
    try:
        manifest = json.load(open(manifest_path, encoding="utf-8"))
    except (OSError, ValueError):
        manifest = {"files": [], "categories": []}
    for rel in manifest.get("files", []):
        full = store.file_full_path(rel)
        if full and os.path.isfile(full):
            store.delete_file(rel); counts["files"] += 1
    for cat in manifest.get("categories", []):
        folder = os.path.join(files_dir, cat)
        if os.path.isdir(folder) and not os.listdir(folder):
            os.rmdir(folder)
    try:
        os.remove(manifest_path)
    except OSError:
        pass
    return counts
