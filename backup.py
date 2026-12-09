# -*- coding: utf-8 -*-
"""
Sauvegarde et restauration complètes (bibliothèque standard uniquement).

Une sauvegarde est un .zip qui contient :
  harmos-backup.json            description (version, date, parties incluses)
  data/ …                       Tasks, Archives, Notes, MyKBase, config.json, pipelines.json
  files/ …                      le dossier Files (si demandé)

Avant toute restauration, l'état actuel est sauvegardé automatiquement dans
le dossier « Backups ».
"""

import json
import os
import shutil
import tempfile
import zipfile
from datetime import datetime

MANIFEST = "harmos-backup.json"
OLD_MANIFESTS = ("taskdesk-backup.json",)          # sauvegardes faites quand le programme s'appelait TaskDesk
APP_NAMES = ("Harmos", "TaskDesk")
DATA_DIRS = ("Tasks", "Archives", "Notes", "MyKBase")
IGNORED = ("data/Profil/",)  # anciennes sauvegardes (v0.6) : partie ignorée
DATA_FILES = ("config.json", "pipelines.json")


class BackupError(Exception):
    pass


def _add_tree(z, root, folder, prefix, inside=False):
    """Ajoute un dossier. `inside` : chemins relatifs au dossier lui-même (files/Specs/a.pdf)."""
    base = os.path.join(root, folder)
    count = 0
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for name in filenames:
            if name.endswith((".tmp", ".part")) or name.startswith("."):
                continue
            full = os.path.join(dirpath, name)
            rel = os.path.relpath(full, base if inside else root).replace(os.sep, "/")
            z.write(full, prefix + rel)
            count += 1
    return count


def create(root, version, data=True, files=True, target=None):
    """Crée l'archive et renvoie son chemin (fichier temporaire si `target` est vide)."""
    if not data and not files:
        raise BackupError("backup.nothing")
    if target is None:
        fd, target = tempfile.mkstemp(suffix=".zip", prefix="harmos-")
        os.close(fd)
    counts = {}
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        if data:
            for d in DATA_DIRS:
                counts[d] = _add_tree(z, root, d, "data/")
            for f in DATA_FILES:
                if os.path.isfile(os.path.join(root, f)):
                    z.write(os.path.join(root, f), "data/" + f)
        if files:
            counts["Files"] = _add_tree(z, root, "Files", "files/", inside=True)
        manifest = {
            "app": "Harmos", "version": version,
            "created": datetime.now().isoformat(timespec="seconds"),
            "parts": {"data": bool(data), "files": bool(files)},
            "counts": counts,
        }
        z.writestr(MANIFEST, json.dumps(manifest, ensure_ascii=False, indent=2))
    return target


def _safe_target(root, member):
    """Chemin de destination d'un membre de l'archive, ou None s'il est refusé."""
    name = member.replace("\\", "/")
    if name.startswith("/") or ":" in name.split("/")[0]:
        return None
    parts = [p for p in name.split("/") if p not in ("", ".")]
    if not parts or ".." in parts:
        return None
    if parts[0] == "data":
        rest = parts[1:]
        if not rest or not (rest[0] in DATA_DIRS or (len(rest) == 1 and rest[0] in DATA_FILES)):
            return None
    elif parts[0] == "files":
        rest = ["Files"] + parts[1:]
        if len(rest) < 2:
            return None
    else:
        return None
    full = os.path.normpath(os.path.join(root, *rest))
    if not full.startswith(os.path.normpath(root) + os.sep):
        return None
    return full


def read_manifest(path):
    try:
        with zipfile.ZipFile(path) as z:
            names = set(z.namelist())
            for m in (MANIFEST,) + OLD_MANIFESTS:
                if m in names:
                    return json.loads(z.read(m).decode("utf-8"))
            raise KeyError(MANIFEST)
    except (zipfile.BadZipFile, KeyError, ValueError, OSError):
        raise BackupError("backup.invalid")


def restore(root, path, version):
    """Remplace les parties contenues dans l'archive. Renvoie le manifeste et le chemin
    de la sauvegarde de sécurité de l'état précédent."""
    manifest = read_manifest(path)
    if manifest.get("app") not in APP_NAMES:
        raise BackupError("backup.invalid")
    parts = manifest.get("parts") or {}
    with_data, with_files = bool(parts.get("data")), bool(parts.get("files"))

    # 1. Sauvegarde de sécurité de l'état actuel
    os.makedirs(os.path.join(root, "Backups"), exist_ok=True)
    stamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    safety = os.path.join(root, "Backups", "avant-restauration_%s.zip" % stamp)
    n = 2
    while os.path.exists(safety):
        safety = os.path.join(root, "Backups", "avant-restauration_%s_%d.zip" % (stamp, n))
        n += 1
    create(root, version, data=with_data, files=with_files, target=safety)

    # 2. Vérification de toute l'archive avant de toucher aux dossiers
    with zipfile.ZipFile(path) as z:
        members = [m for m in z.infolist() if not m.is_dir() and m.filename not in (MANIFEST,) + OLD_MANIFESTS
                   and not m.filename.replace("\\", "/").startswith(IGNORED)]
        targets = []
        for m in members:
            t = _safe_target(root, m.filename)
            if t is None:
                raise BackupError("backup.invalid")
            targets.append((m, t))

        # 3. Remplacement
        if with_data:
            for d in DATA_DIRS:
                shutil.rmtree(os.path.join(root, d), ignore_errors=True)
            for f in DATA_FILES:
                try:
                    os.remove(os.path.join(root, f))
                except OSError:
                    pass
        if with_files:
            shutil.rmtree(os.path.join(root, "Files"), ignore_errors=True)
        for m, t in targets:
            os.makedirs(os.path.dirname(t), exist_ok=True)
            with z.open(m) as src, open(t, "wb") as dst:
                shutil.copyfileobj(src, dst, 1 << 20)
    for d in DATA_DIRS + ("Files",):
        os.makedirs(os.path.join(root, d), exist_ok=True)
    return manifest, os.path.relpath(safety, root).replace(os.sep, "/")
