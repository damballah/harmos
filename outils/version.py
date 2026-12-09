"""Affiche la version d'Harmos (lue dans server.py) et son statut (lu dans outils/version_exe.py), ex. « 0.17.4 beta ».
Utilisé par construire-installateur.bat."""
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
v = re.search(r'^VERSION = "([^"]+)"', open(os.path.join(ROOT, "server.py"), encoding="utf-8").read(), re.M).group(1)
s = re.search(r'^STATUT = "([^"]*)"', open(os.path.join(ROOT, "outils", "version_exe.py"), encoding="utf-8").read(), re.M).group(1)
print(v, s.replace("ê", "e") or "-")
