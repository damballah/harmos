"""Écrit outils/version_exe.txt : les informations de version de Harmos.exe pour PyInstaller (--version-file).

Windows les affiche dans Propriétés › Détails du fichier : version, produit, copyright, société.
La version est lue dans server.py (VERSION) : il n'y a rien à modifier ici à chaque nouvelle version.
Appelé par construire-exe.bat.
"""
import datetime
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

AUTEUR = "Damballah Oueddo"
SITE = "https://damballah.github.io/harmos"
STATUT = "bêta"          # à vider ("") le jour de la version 1.0

src = open(os.path.join(ROOT, "server.py"), encoding="utf-8").read()
version = re.search(r'^VERSION = "([^"]+)"', src, re.M).group(1)          # ex. 0.17.2
nums = [int(n) for n in re.findall(r"\d+", version)][:4]
nums += [0] * (4 - len(nums))                                              # Windows veut 4 nombres : 0.17.2.0
annee = datetime.date.today().year
affiche = (version + " " + STATUT).strip()                                # ex. 0.17.2 bêta

TEXTE = """# Informations de version de Harmos.exe (fichier généré par outils/version_exe.py, ne pas modifier à la main)
VSVersionInfo(
  ffi=FixedFileInfo(
    filevers=({n}),
    prodvers=({n}),
    mask=0x3f,
    flags={flags},
    OS=0x40004,
    fileType=0x1,
    subtype=0x0,
    date=(0, 0)
  ),
  kids=[
    StringFileInfo([
      StringTable('040C04B0', [
        StringStruct('CompanyName', '{site}'),
        StringStruct('FileDescription', 'Harmos'),
        StringStruct('FileVersion', '{va}'),
        StringStruct('InternalName', 'Harmos'),
        StringStruct('LegalCopyright', '© {a} {auteur} · Licence MIT'),
        StringStruct('OriginalFilename', 'Harmos.exe'),
        StringStruct('ProductName', 'Harmos'),
        StringStruct('ProductVersion', '{va}'),
        StringStruct('Comments', 'Gestionnaire de tâches local et open-source · {site}')
      ])
    ]),
    VarFileInfo([VarStruct('Translation', [0x040C, 1200])])
  ]
)
""".format(n=", ".join(str(x) for x in nums), va=affiche, site=SITE, auteur=AUTEUR, a=annee,
           flags="0x2" if STATUT else "0x0")                               # 0x2 = VS_FF_PRERELEASE : version préliminaire

out = os.path.join(HERE, "version_exe.txt")
with open(out, "w", encoding="utf-8") as f:
    f.write(TEXTE)
print("Version de Harmos.exe :", affiche, "->", out)
