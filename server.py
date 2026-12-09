#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Harmos — gestionnaire de tâches professionnel, local et open-source.

Serveur local écrit uniquement avec la bibliothèque standard de Python
(aucune dépendance à installer). Les données sont rangées dans des dossiers
lisibles à côté de ce fichier :

    Tasks/      un sous-dossier par tâche (task.json)
    Archives/   les tâches archivées (même format)
    Notes/      une fiche par note (N-0001.json)
    Files/      fichiers ajoutés, un sous-dossier par catégorie
    MyKBase/    le wiki : un sous-dossier par onglet, une fiche par article
    Languages/  les fichiers de langue (*.json)

Lancement :  python harmos.py   [--port 8765] [--no-browser]
Licence : MIT
"""

import hashlib
import json
import zipfile
import mimetypes
import os
import re
import shutil
import subprocess
import tempfile
import sys
import threading
import time
import unicodedata
import webbrowser
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, unquote, parse_qs, quote

import backup
import pptxgen
import docexport
import textindex
import preview
import testdata

VERSION = "0.17.9"

# Version compilée (PyInstaller) : les données vivent à côté de Harmos.exe, pas dans le dossier temporaire.
ROOT = os.path.dirname(os.path.abspath(sys.executable if getattr(sys, "frozen", False) else __file__))
APP_DIR = os.path.join(ROOT, "app")
TASKS_DIR = os.path.join(ROOT, "Tasks")
ARCHIVES_DIR = os.path.join(ROOT, "Archives")
FILES_DIR = os.path.join(ROOT, "Files")
KBASE_DIR = os.path.join(ROOT, "MyKBase")
NOTES_DIR = os.path.join(ROOT, "Notes")
LANG_DIR = os.path.join(ROOT, "Languages")
CONFIG_FILE = os.path.join(ROOT, "config.json")
PIPELINES_FILE = os.path.join(ROOT, "pipelines.json")

LOCK = threading.RLock()
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")

BASE_PIPELINE = {
    "id": "base",
    "name": "",
    "key": "pipeline.base",
    "locked": True,
    "stages": [
        {"id": "analysis", "name": "", "key": "stage.analysis", "color": "#7d8fb3"},
        {"id": "progress", "name": "", "key": "stage.progress", "color": "#c9a063"},
        {"id": "tests", "name": "", "key": "stage.tests", "color": "#9c84c4"},
        {"id": "delivery", "name": "", "key": "stage.delivery", "color": "#6fae8c"},
    ],
}

DEFAULT_CONFIG = {
    "setupDone": False,
    "appTitle": "",
    "language": "",
    "theme": "blue-gold-dark",
    "defaultView": "tasks",
    "defaultPipeline": "base",
    "difficultyIcon": "star",
    "corners": "round",
    "pattern": "none",
    "patternLevel": "2",
    # chrono intelligent et Pomodoro
    "idleDetect": True, "idleMinutes": 10, "timerReminder": False, "reminderMinutes": 20,
    "pomodoro": False, "pomoWork": 25, "pomoShort": 5, "pomoLong": 15, "pomoEvery": 4,
    "pomoSound": True, "pomoAutoPause": True,
    # fenêtre de ligne de commande (Windows, lancement par harmos.py / lancer.bat)
    "showConsole": True,
    # Paramètres › Tâches (valeurs par défaut = comportement d'origine)
    "defDifficulty": 0, "defDueDays": 0, "defEstimateMin": 0, "estAutoFill": False,
    "reqFields": "", "longTemplate": "",
    "soonDays": 3, "lateGrace": 0, "stuckDays": 7, "stuckDaysReports": 14, "workDays": "1,2,3,4,5",
    "listSort": "updated", "listDir": "desc", "showClosed": True, "compactRows": False,
    "confirmDelete": True, "confirmArchive": False, "confirmClose": True,
    "stopTimerOnMove": True, "autoClose": False, "autoArchiveDays": 0,
    # Paramètres › Port (Harmos n'écoute que sur 127.0.0.1)
    "netPort": 8765,
    "nextTaskNumber": 1,
    "nextPipelineNumber": 1,
    "nextNoteNumber": 1,
    "nextTabNumber": 1,
    "nextArticleNumber": 1,
    "version": VERSION,
}


# --------------------------------------------------------------------------
# Outils
# --------------------------------------------------------------------------

def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def parse_iso(value):
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return None


# ----------------------------------------------------------------------------- inactivité du poste
_IDLE_CACHE = {"at": 0.0, "value": None}

# ----------------------------------------------------------------------------- bouton « Données de test »
# Visible seulement si un fichier-clé du jour est présent à la racine du programme :
# date du jour JJMMAAAA à l'envers, « _ », somme des deux moitiés de l'année, « .xtx »
# (05/12/2026 → 62022150_46.xtx), contenant uniquement la phrase attendue.
TESTDATA_PHRASE = "ade doui damballah"


def testdata_key_name(day=None):
    day = day or datetime.now().date()
    year = "%04d" % day.year
    return "%s_%d.xtx" % (day.strftime("%d%m%Y")[::-1], int(year[:2]) + int(year[2:]))


def testdata_unlocked():
    try:
        with open(os.path.join(ROOT, testdata_key_name()), "rb") as f:
            raw = f.read(256)
    except OSError:
        return False
    text = raw.decode("utf-8-sig", errors="replace")
    if text.endswith("\r\n"):
        text = text[:-2]
    elif text.endswith("\n"):
        text = text[:-1]
    return text == TESTDATA_PHRASE
FILE_INDEX = None   # index du contenu des fichiers, créé à la première recherche


def system_idle_seconds():
    """Secondes depuis la dernière action clavier/souris sur l'ordinateur, ou None si
    le système ne permet pas de le savoir. Windows : GetLastInputInfo ; macOS : ioreg ;
    Linux : xprintidle s'il est installé."""
    now = time.time()
    if now - _IDLE_CACHE["at"] < 2:
        return _IDLE_CACHE["value"]
    value = None
    try:
        if sys.platform == "win32":
            import ctypes

            class LASTINPUTINFO(ctypes.Structure):
                _fields_ = [("cbSize", ctypes.c_uint), ("dwTime", ctypes.c_uint)]

            info = LASTINPUTINFO()
            info.cbSize = ctypes.sizeof(info)
            if ctypes.windll.user32.GetLastInputInfo(ctypes.byref(info)):
                tick = ctypes.windll.kernel32.GetTickCount() & 0xFFFFFFFF
                value = ((tick - info.dwTime) & 0xFFFFFFFF) / 1000.0
        elif sys.platform == "darwin":
            out = subprocess.run(["ioreg", "-c", "IOHIDSystem"], capture_output=True, text=True, timeout=2).stdout
            m = re.search(r'"HIDIdleTime"\s*=\s*(\d+)', out)
            if m:
                value = int(m.group(1)) / 1e9
        elif shutil.which("xprintidle"):
            out = subprocess.run(["xprintidle"], capture_output=True, text=True, timeout=2).stdout.strip()
            if out.isdigit():
                value = int(out) / 1000.0
    except Exception:  # noqa: BLE001 — la détection est facultative
        value = None
    _IDLE_CACHE.update(at=now, value=value)
    return value


def read_json(path, default=None):
    try:
        with open(path, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return default


def write_json(path, data):
    """Écriture atomique : fichier temporaire puis remplacement."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def clean_text(value, limit):
    if value is None:
        return ""
    return str(value)[:limit]


def clean_url(value):
    url = clean_text(value, 2000).strip()
    if not url:
        return ""
    if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", url):
        url = "https://" + url
    if not re.match(r"^(https?|mailto):", url, re.I):
        return ""
    return url


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


# --------------------------------------------------------------------------
# Notes, MyKBase et fichiers (étape 2)
# --------------------------------------------------------------------------

RESERVED_NAMES = {"CON", "PRN", "AUX", "NUL"} | {"COM%d" % i for i in range(1, 10)} | {"LPT%d" % i for i in range(1, 10)}
COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def clean_name(value, limit=150):
    """Nom de fichier ou de catégorie valable sous Windows, macOS et Linux."""
    name = unicodedata.normalize("NFC", str(value or ""))
    name = re.sub(r'[\x00-\x1f<>:"/\\|?*]', "", name).strip().strip(".").strip()
    name = name[:limit].strip()
    if name.split(".")[0].upper() in RESERVED_NAMES:
        name = "_" + name
    return name


def url_path(path):
    """Même encodage que encodeURIComponent, segment par segment."""
    return "/".join(quote(seg, safe="!'*") for seg in path.split("/"))


def clean_ids(values, prefix):
    out = []
    for v in values or []:
        v = str(v)
        if ID_RE.match(v) and v.startswith(prefix) and v not in out:
            out.append(v)
    return out


class ContentMixin:
    # ---- chargement --------------------------------------------------
    def load_content(self):
        self.notes = {}
        for name in sorted(os.listdir(NOTES_DIR)):
            if name.endswith(".json"):
                data = read_json(os.path.join(NOTES_DIR, name))
                if isinstance(data, dict) and data.get("id") == name[:-5]:
                    self.notes[data["id"]] = data
        self.tabs, self.articles = {}, {}
        for tab_id in sorted(os.listdir(KBASE_DIR)):
            folder = os.path.join(KBASE_DIR, tab_id)
            meta = read_json(os.path.join(folder, "_tab.json"))
            if not os.path.isdir(folder) or not isinstance(meta, dict) or meta.get("id") != tab_id:
                continue
            self.tabs[tab_id] = meta
            for name in sorted(os.listdir(folder)):
                if name.endswith(".json") and name != "_tab.json":
                    art = read_json(os.path.join(folder, name))
                    if isinstance(art, dict) and art.get("id") == name[:-5]:
                        art["tab"] = tab_id
                        self.articles[art["id"]] = art

    def _next(self, key, fmt, exists):
        n = int(self.config.get(key, 1))
        while exists(fmt % n):
            n += 1
        self.config[key] = n + 1
        self.save_config()
        return fmt % n

    def _all_link_holders(self):
        """Toutes les fiches qui peuvent porter des liens, avec leur fonction d'enregistrement."""
        for t in self.tasks.values():
            yield t, lambda x: self.save_task(x)
        for t in self.archives.values():
            yield t, lambda x: self.save_task(x, archived=True)
        for n in self.notes.values():
            yield n, self.save_note
        for a in self.articles.values():
            yield a, self.save_article

    # ---- fichiers -----------------------------------------------------
    def file_full_path(self, rel):
        rel = str(rel or "").replace("\\", "/").strip("/")
        full = os.path.normpath(os.path.join(FILES_DIR, *rel.split("/")))
        if not full.startswith(FILES_DIR + os.sep):
            return None
        return full

    def clean_file_refs(self, values, keep=()):
        """Garde les fichiers existants, et les liens déjà présents même cassés
        (ils restent visibles, signalés en rouge, jusqu'à ce qu'on les retire)."""
        out = []
        for v in values or []:
            full = self.file_full_path(v)
            rel = os.path.relpath(full, FILES_DIR).replace(os.sep, "/") if full else None
            if rel and rel not in out and (os.path.isfile(full) or rel in keep):
                out.append(rel)
        return out

    def files_fingerprint(self):
        """Empreinte légère du dossier Files : la date de modification d'un dossier change
        dès qu'un fichier y est ajouté, supprimé ou renommé. Quelques lectures de dates,
        sans parcourir les contenus."""
        h = hashlib.sha1()
        try:
            st = os.stat(FILES_DIR)
            h.update(str(st.st_mtime_ns).encode())
            with os.scandir(FILES_DIR) as it:
                for e in sorted(it, key=lambda x: x.name):
                    if e.name.startswith("."):
                        continue
                    h.update(e.name.encode("utf-8", "surrogateescape"))
                    h.update(str(e.stat().st_mtime_ns).encode())
        except OSError:
            pass
        return h.hexdigest()[:16]

    def files_check(self, fp):
        current = self.files_fingerprint()
        if fp == current:
            return {"fp": current, "changed": False}
        return {"fp": current, "changed": True, "files": self.scan_files(), "brokenLinks": self.broken_links()}

    # Accepte un niveau de parenthèses dans le chemin (anciens liens non encodés)
    TEXT_LINK_RE = re.compile(r"\]\(file:((?:[^()\s]|\([^()\s]*\))+)\)")

    def broken_links(self):
        """Contrôle des liaisons : fichiers liés ou cités dans un texte qui n'existent plus."""
        existing = {f["path"] for f in self.scan_files()["items"]}
        out = []
        groups = (("task", self.tasks.values(), "long"), ("archive", self.archives.values(), "long"),
                  ("note", self.notes.values(), "body"), ("article", self.articles.values(), "body"))
        for kind, items, field in groups:
            for it in items:
                missing = [f for f in it.get("files", []) if f not in existing]
                for enc in self.TEXT_LINK_RE.findall(it.get(field) or ""):
                    path = "/".join(unquote(seg) for seg in enc.split("/"))
                    if path not in existing and path not in missing:
                        missing.append(path)
                for path in missing:
                    out.append({"kind": kind, "id": it["id"], "title": it.get("title") or "", "path": path})
        return out

    def file_preview(self, path):
        full = self.file_full_path(path)
        if not full or not os.path.isfile(full):
            raise ApiError(404, "files.missing")
        try:
            return preview.build(full)
        except preview.PreviewError as err:
            raise ApiError(415, str(err))

    def launch_file(self, path):
        """Ouvre le fichier avec le programme associé du système."""
        full = self.file_full_path(path)
        if not full or not os.path.isfile(full):
            raise ApiError(404, "files.missing")
        try:
            if sys.platform.startswith("win"):
                os.startfile(full)  # noqa — Windows uniquement
            elif sys.platform == "darwin":
                subprocess.Popen(["open", full])
            else:
                subprocess.Popen(["xdg-open", full], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except (OSError, AttributeError):
            raise ApiError(500, "files.launchFailed")

    def scan_files(self):
        categories, items = [], []
        for entry in sorted(os.listdir(FILES_DIR), key=str.lower):
            full = os.path.join(FILES_DIR, entry)
            if entry.startswith("."):
                continue
            if os.path.isdir(full):
                categories.append(entry)
                for name in sorted(os.listdir(full), key=str.lower):
                    fp = os.path.join(full, name)
                    if os.path.isfile(fp) and not name.startswith("."):
                        st = os.stat(fp)
                        items.append({"path": entry + "/" + name, "category": entry, "name": name,
                                      "size": st.st_size, "modified": datetime.fromtimestamp(st.st_mtime, timezone.utc).isoformat(timespec="seconds")})
            elif os.path.isfile(full):
                st = os.stat(full)
                items.append({"path": entry, "category": "", "name": entry, "size": st.st_size,
                              "modified": datetime.fromtimestamp(st.st_mtime, timezone.utc).isoformat(timespec="seconds")})
        return {"categories": categories, "items": items}

    def _category_dir(self, category, create=False):
        cat = clean_name(category, 80)
        if not cat:
            raise ApiError(400, "files.categoryRequired")
        folder = os.path.join(FILES_DIR, cat)
        if create:
            os.makedirs(folder, exist_ok=True)
        elif not os.path.isdir(folder):
            raise ApiError(404, "not found")
        return cat, folder

    @staticmethod
    def _free_name(folder, name):
        base, ext = os.path.splitext(name)
        candidate, n = name, 2
        while os.path.exists(os.path.join(folder, candidate)):
            candidate = "%s (%d)%s" % (base, n, ext)
            n += 1
        return candidate

    def upload_file(self, category, name, stream, length):
        cat, folder = self._category_dir(category, create=True)
        name = clean_name(name) or "fichier"
        name = self._free_name(folder, name)
        target = os.path.join(folder, name)
        tmp = target + ".part"
        remaining = length
        with open(tmp, "wb") as fh:
            while remaining > 0:
                chunk = stream.read(min(1 << 20, remaining))
                if not chunk:
                    break
                fh.write(chunk)
                remaining -= len(chunk)
        if remaining:
            os.remove(tmp)
            raise ApiError(400, "upload interrupted")
        os.replace(tmp, target)
        return {"path": cat + "/" + name, "category": cat, "name": name}

    def _rewrite_file_refs(self, mapping):
        """mapping : ancien chemin -> nouveau chemin (ou None pour retirer)."""
        for item, save in list(self._all_link_holders()):
            changed = False
            files = item.get("files") or []
            new_files = []
            for f in files:
                if f in mapping:
                    changed = True
                    if mapping[f]:
                        new_files.append(mapping[f])
                else:
                    new_files.append(f)
            for field in ("body", "long"):
                text = item.get(field)
                if not text:
                    continue
                for old, new in mapping.items():
                    if new:
                        old_style = "/".join(quote(seg, safe="!'()*") for seg in old.split("/"))  # liens d'avant la v0.7.1
                        for a, b in ((url_path(old), url_path(new)), (old_style, url_path(new)), (old, new)):
                            if "file:" + a in text:
                                text = text.replace("file:" + a, "file:" + b)
                if text != item.get(field):
                    item[field] = text
                    changed = True
            if changed:
                item["files"] = new_files
                save(item)

    def create_category(self, name):
        cat, _ = self._category_dir(name, create=True)
        return cat

    def rename_category(self, old, new):
        old_cat, old_dir = self._category_dir(old)
        new_cat = clean_name(new, 80)
        if not new_cat:
            raise ApiError(400, "files.categoryRequired")
        if new_cat == old_cat:
            return new_cat
        new_dir = os.path.join(FILES_DIR, new_cat)
        if os.path.exists(new_dir) and os.path.normcase(new_dir) != os.path.normcase(old_dir):
            raise ApiError(400, "files.categoryExists")
        names = [n for n in os.listdir(old_dir) if os.path.isfile(os.path.join(old_dir, n))]
        os.rename(old_dir, new_dir)
        self._rewrite_file_refs({old_cat + "/" + n: new_cat + "/" + n for n in names})
        return new_cat

    def delete_category(self, name):
        _, folder = self._category_dir(name)
        if any(not n.startswith(".") for n in os.listdir(folder)):
            raise ApiError(400, "files.categoryNotEmpty")
        shutil.rmtree(folder, ignore_errors=True)

    def move_file(self, path, category):
        full = self.file_full_path(path)
        if not full or not os.path.isfile(full):
            raise ApiError(404, "not found")
        cat, folder = self._category_dir(category, create=True)
        old_rel = os.path.relpath(full, FILES_DIR).replace(os.sep, "/")
        name = os.path.basename(full)
        if os.path.dirname(full) == folder:
            return old_rel
        name = self._free_name(folder, name)
        shutil.move(full, os.path.join(folder, name))
        new_rel = cat + "/" + name
        self._rewrite_file_refs({old_rel: new_rel})
        return new_rel

    def delete_file(self, path):
        full = self.file_full_path(path)
        if not full or not os.path.isfile(full):
            raise ApiError(404, "not found")
        rel = os.path.relpath(full, FILES_DIR).replace(os.sep, "/")
        os.remove(full)
        self._rewrite_file_refs({rel: None})

    # ---- notes -------------------------------------------------------
    def save_note(self, note):
        write_json(os.path.join(NOTES_DIR, note["id"] + ".json"), note)

    def _apply_note(self, note, body):
        if "title" in body:
            note["title"] = clean_text(body.get("title"), 200).strip()
        if "body" in body:
            note["body"] = clean_text(body.get("body"), 500000)
        if "tasks" in body:
            note["tasks"] = clean_ids(body.get("tasks"), "T-")
        if "files" in body:
            note["files"] = self.clean_file_refs(body.get("files"), note.get("files", []))

    def create_note(self, body):
        note = {"id": "", "title": "", "body": "", "tasks": [], "files": [], "created": now_iso(), "updated": now_iso()}
        self._apply_note(note, body)
        note["id"] = self._next("nextNoteNumber", "N-%04d", lambda x: x in self.notes)
        self.notes[note["id"]] = note
        self.save_note(note)
        return note

    def update_note(self, nid, body):
        note = self.notes.get(nid)
        if not note:
            raise ApiError(404, "not found")
        self._apply_note(note, body)
        note["updated"] = now_iso()
        self.save_note(note)
        return note

    def delete_note(self, nid):
        if nid not in self.notes:
            raise ApiError(404, "not found")
        del self.notes[nid]
        try:
            os.remove(os.path.join(NOTES_DIR, nid + ".json"))
        except OSError:
            pass
        for art in self.articles.values():
            if nid in art.get("notes", []):
                art["notes"] = [x for x in art["notes"] if x != nid]
                self.save_article(art)

    def forget_task(self, tid):
        """Retire une tâche supprimée des notes et articles qui la citaient."""
        for item, save in ((n, self.save_note) for n in self.notes.values()):
            if tid in item.get("tasks", []):
                item["tasks"] = [x for x in item["tasks"] if x != tid]
                save(item)
        for art in self.articles.values():
            if tid in art.get("tasks", []):
                art["tasks"] = [x for x in art["tasks"] if x != tid]
                self.save_article(art)

    # ---- MyKBase -----------------------------------------------------
    def save_tab(self, tab):
        write_json(os.path.join(KBASE_DIR, tab["id"], "_tab.json"), tab)

    def save_article(self, art):
        data = {k: v for k, v in art.items() if k != "tab"}
        write_json(os.path.join(KBASE_DIR, art["tab"], art["id"] + ".json"), data)

    def _apply_tab(self, tab, body):
        if "name" in body:
            tab["name"] = clean_text(body.get("name"), 60).strip() or tab.get("name") or "MyKBase"
        if "color" in body and COLOR_RE.match(str(body.get("color") or "")):
            tab["color"] = body["color"]
        if "private" in body:
            tab["private"] = bool(body.get("private"))
        if "order" in body:
            try:
                tab["order"] = int(body["order"])
            except (TypeError, ValueError):
                pass

    def create_tab(self, body):
        tab = {"id": "", "name": "MyKBase", "color": "#6b9bd8", "private": False,
               "order": len(self.tabs), "created": now_iso()}
        self._apply_tab(tab, body)
        tab["id"] = self._next("nextTabNumber", "K-%03d", lambda x: x in self.tabs)
        self.tabs[tab["id"]] = tab
        self.save_tab(tab)
        return tab

    def update_tab(self, kid, body):
        tab = self.tabs.get(kid)
        if not tab:
            raise ApiError(404, "not found")
        self._apply_tab(tab, body)
        self.save_tab(tab)
        return tab

    def reorder_tabs(self, ids):
        for i, kid in enumerate(ids or []):
            if kid in self.tabs:
                self.tabs[kid]["order"] = i
                self.save_tab(self.tabs[kid])

    def delete_tab(self, kid):
        if kid not in self.tabs:
            raise ApiError(404, "not found")
        del self.tabs[kid]
        for aid in [a for a, art in self.articles.items() if art["tab"] == kid]:
            del self.articles[aid]
        shutil.rmtree(os.path.join(KBASE_DIR, kid), ignore_errors=True)

    def _apply_article(self, art, body):
        if "title" in body:
            art["title"] = clean_text(body.get("title"), 200).strip()
        if "body" in body:
            art["body"] = clean_text(body.get("body"), 500000)
        if "private" in body:
            art["private"] = bool(body.get("private"))
        if "tasks" in body:
            art["tasks"] = clean_ids(body.get("tasks"), "T-")
        if "notes" in body:
            art["notes"] = [n for n in clean_ids(body.get("notes"), "N-") if n in self.notes]
        if "files" in body:
            art["files"] = self.clean_file_refs(body.get("files"), art.get("files", []))

    def create_article(self, body):
        tab = str(body.get("tab") or "")
        if tab not in self.tabs:
            raise ApiError(400, "kbase.tabRequired")
        art = {"id": "", "tab": tab, "title": "", "body": "", "private": False, "tasks": [], "notes": [],
               "files": [], "order": int(time.time() * 1000), "created": now_iso(), "updated": now_iso()}
        self._apply_article(art, body)
        art["id"] = self._next("nextArticleNumber", "A-%04d", lambda x: x in self.articles)
        self.articles[art["id"]] = art
        self.save_article(art)
        return art

    def update_article(self, aid, body):
        art = self.articles.get(aid)
        if not art:
            raise ApiError(404, "not found")
        self._apply_article(art, body)
        new_tab = body.get("tab")
        if new_tab and new_tab != art["tab"]:
            if new_tab not in self.tabs:
                raise ApiError(400, "kbase.tabRequired")
            try:
                os.remove(os.path.join(KBASE_DIR, art["tab"], aid + ".json"))
            except OSError:
                pass
            art["tab"] = new_tab
        art["updated"] = now_iso()
        self.save_article(art)
        return art

    def delete_article(self, aid):
        art = self.articles.pop(aid, None)
        if not art:
            raise ApiError(404, "not found")
        try:
            os.remove(os.path.join(KBASE_DIR, art["tab"], aid + ".json"))
        except OSError:
            pass


# --------------------------------------------------------------------------
# Stockage
# --------------------------------------------------------------------------

class Store(ContentMixin):
    def __init__(self):
        for folder in (TASKS_DIR, ARCHIVES_DIR, NOTES_DIR, FILES_DIR, KBASE_DIR, LANG_DIR):
            os.makedirs(folder, exist_ok=True)

        self.config = dict(DEFAULT_CONFIG)
        self.config.update(read_json(CONFIG_FILE, {}) or {})

        pipelines = read_json(PIPELINES_FILE, None)
        if not isinstance(pipelines, list):
            pipelines = []
        # Le pipeline de base est toujours présent, toujours en tête, jamais modifié.
        pipelines = [p for p in pipelines if p.get("id") != "base"]
        self.pipelines = [json.loads(json.dumps(BASE_PIPELINE))] + pipelines

        self.tasks = self._load_dir(TASKS_DIR)
        self.archives = self._load_dir(ARCHIVES_DIR)
        self.load_content()

        if self.config.get("defaultPipeline") not in {p["id"] for p in self.pipelines}:
            self.config["defaultPipeline"] = "base"
        self.save_config()
        self.save_pipelines()

    # ---- chargement / sauvegarde -------------------------------------
    @staticmethod
    def _load_dir(folder):
        items = {}
        for name in sorted(os.listdir(folder)):
            data = read_json(os.path.join(folder, name, "task.json"))
            if isinstance(data, dict) and data.get("id") == name:
                items[name] = data
        return items

    def save_config(self):
        write_json(CONFIG_FILE, self.config)

    def save_pipelines(self):
        write_json(PIPELINES_FILE, [p for p in self.pipelines if p["id"] != "base"])

    def save_task(self, task, archived=False):
        folder = ARCHIVES_DIR if archived else TASKS_DIR
        write_json(os.path.join(folder, task["id"], "task.json"), task)

    # ---- pipelines ---------------------------------------------------
    def pipeline(self, pid):
        for p in self.pipelines:
            if p["id"] == pid:
                return p
        return None

    def first_stage(self, pid):
        p = self.pipeline(pid) or self.pipeline("base")
        return p["stages"][0]["id"]

    def _new_pipeline_id(self):
        n = int(self.config.get("nextPipelineNumber", 1))
        while self.pipeline("P-%03d" % n):
            n += 1
        self.config["nextPipelineNumber"] = n + 1
        return "P-%03d" % n

    @staticmethod
    def _clean_stages(stages):
        result, seen = [], set()
        for i, s in enumerate(stages or []):
            if not isinstance(s, dict):
                continue
            sid = str(s.get("id") or "")
            if not ID_RE.match(sid) or sid in seen:
                sid = "s%d_%d" % (int(time.time() * 1000) % 10**8, i)
            seen.add(sid)
            color = str(s.get("color") or "#8a94a6")
            if not re.match(r"^#[0-9a-fA-F]{6}$", color):
                color = "#8a94a6"
            result.append({
                "id": sid,
                "name": clean_text(s.get("name"), 60).strip(),
                "key": clean_text(s.get("key"), 40) if not s.get("name") else "",
                "color": color,
            })
        if not result:
            raise ApiError(400, "pipelines.minOneStage")
        return result

    def create_pipeline(self, body):
        p = {
            "id": self._new_pipeline_id(),
            "name": clean_text(body.get("name"), 80).strip() or "Pipeline",
            "key": "",
            "locked": False,
            "stages": self._clean_stages(body.get("stages")),
        }
        self.pipelines.append(p)
        self.save_pipelines()
        self.save_config()
        return p

    def update_pipeline(self, pid, body):
        p = self.pipeline(pid)
        if not p:
            raise ApiError(404, "not found")
        if p.get("locked"):
            raise ApiError(403, "pipelines.locked")
        if "name" in body:
            p["name"] = clean_text(body.get("name"), 80).strip() or p["name"]
            p["key"] = ""
        if "stages" in body:
            new_stages = self._clean_stages(body.get("stages"))
            valid = {s["id"] for s in new_stages}
            fallback = new_stages[0]["id"]
            for t in list(self.tasks.values()) + list(self.archives.values()):
                if t.get("pipeline") == pid and t.get("stage") not in valid:
                    t["stage"] = fallback
                    self.save_task(t, archived=t["id"] in self.archives)
            p["stages"] = new_stages
        self.save_pipelines()
        return p

    def delete_pipeline(self, pid):
        p = self.pipeline(pid)
        if not p:
            raise ApiError(404, "not found")
        if p.get("locked"):
            raise ApiError(403, "pipelines.locked")
        self.pipelines.remove(p)
        if self.config.get("defaultPipeline") == pid:
            self.config["defaultPipeline"] = "base"
        target = self.config["defaultPipeline"]
        for t in list(self.tasks.values()) + list(self.archives.values()):
            if t.get("pipeline") == pid:
                t["pipeline"] = target
                t["stage"] = self.first_stage(target)
                self.save_task(t, archived=t["id"] in self.archives)
        self.save_pipelines()
        self.save_config()

    # ---- tâches ------------------------------------------------------
    def _new_task_id(self):
        n = int(self.config.get("nextTaskNumber", 1))
        while ("T-%04d" % n) in self.tasks or ("T-%04d" % n) in self.archives:
            n += 1
        self.config["nextTaskNumber"] = n + 1
        self.save_config()
        return "T-%04d" % n

    def _apply_fields(self, task, body, creating=False):
        if creating or "title" in body:
            title = clean_text(body.get("title"), 200).strip()
            if not title:
                raise ApiError(400, "task.titleRequired")
            task["title"] = title
        if creating or "short" in body:
            short = clean_text(body.get("short"), 300).strip()
            if not short:
                raise ApiError(400, "task.shortRequired")
            task["short"] = short
        if "long" in body:
            task["long"] = clean_text(body.get("long"), 100000)
        if "files" in body:
            task["files"] = self.clean_file_refs(body.get("files"), task.get("files", []))
        if "difficulty" in body:
            try:
                d = int(body.get("difficulty") or 0)
            except (TypeError, ValueError):
                d = 0
            task["difficulty"] = max(0, min(5, d))
        if "due" in body:
            # échéance : date seule AAAA-MM-JJ, ou vide
            due = str(body.get("due") or "").strip()[:10]
            task["due"] = due if re.fullmatch(r"\d{4}-\d{2}-\d{2}", due) else ""
        if "estimate" in body:
            # estimation en secondes (0 = aucune), plafonnée à 2000 h
            try:
                est = int(float(body.get("estimate") or 0))
            except (TypeError, ValueError):
                est = 0
            task["estimate"] = max(0, min(2000 * 3600, est))
        if "reference" in body:
            ref = body.get("reference") or {}
            task["reference"] = {
                "text": clean_text(ref.get("text"), 200).strip(),
                "url": clean_url(ref.get("url")),
            }
        if creating or "pipeline" in body or "stage" in body:
            pid = body.get("pipeline", task.get("pipeline")) or self.config["defaultPipeline"]
            p = self.pipeline(pid) or self.pipeline(self.config["defaultPipeline"])
            stage = body.get("stage", task.get("stage"))
            if stage not in {s["id"] for s in p["stages"]}:
                stage = p["stages"][0]["id"]
            if task.get("stage") != stage or task.get("pipeline") != p["id"]:
                if task.get("closedAt") and stage != p["stages"][-1]["id"]:
                    # une tâche clôturée qui quitte la dernière étape est rouverte
                    task["closedAt"] = None
                    task.setdefault("history", []).append({"event": "reopened", "at": now_iso()})
                task.setdefault("history", []).append({"stage": stage, "pipeline": p["id"], "at": now_iso()})
                if not creating:
                    # le chrono s'arrête au changement d'étape (le navigateur propose de le relancer)
                    if self.config.get("stopTimerOnMove", True) and task.get("timerStart"):
                        self._stop_timer(task)
                    # clôture automatique en arrivant sur la dernière étape
                    if self.config.get("autoClose") and stage == p["stages"][-1]["id"] and not task.get("closedAt"):
                        self._stop_timer(task)
                        task["closedAt"] = now_iso()
                        task["history"].append({"event": "closed", "at": task["closedAt"]})
            task["pipeline"] = p["id"]
            task["stage"] = stage

    def create_task(self, body):
        task = {
            "id": "",
            "title": "", "short": "", "long": "",
            "difficulty": 0,
            "reference": {"text": "", "url": ""},
            "pipeline": "", "stage": "",
            "order": int(time.time() * 1000),
            "created": now_iso(), "updated": now_iso(),
            "timeTotal": 0, "timerStart": None, "sessions": [],
            "history": [], "closedAt": None, "due": "", "estimate": 0,
            "files": [],
            "archivedAt": None,
        }
        self._apply_fields(task, body, creating=True)  # valide avant de numéroter
        task["id"] = self._new_task_id()
        self.tasks[task["id"]] = task
        self.save_task(task)
        return task

    def get_task(self, tid, archived=False):
        coll = self.archives if archived else self.tasks
        task = coll.get(tid)
        if not task:
            raise ApiError(404, "not found")
        return task

    def update_task(self, tid, body):
        task = self.get_task(tid)
        self._apply_fields(task, body)
        task["updated"] = now_iso()
        self.save_task(task)
        return task

    def duplicate_task(self, tid, suffix=""):
        src = self.get_task(tid)
        title = (src["title"] + " " + clean_text(suffix, 40)).strip()[:200]
        copy = self.create_task({
            "title": title, "short": src["short"], "long": src.get("long", ""),
            "difficulty": src.get("difficulty", 0), "reference": src.get("reference", {}),
            "estimate": src.get("estimate", 0),
            "pipeline": src.get("pipeline"), "stage": src.get("stage"),
            "files": src.get("files", []),
        })
        return copy

    def _stop_timer(self, task):
        start = parse_iso(task.get("timerStart"))
        if start:
            end = datetime.now(timezone.utc)
            seconds = max(0, int((end - start).total_seconds()))
            task["timeTotal"] = int(task.get("timeTotal", 0)) + seconds
            task.setdefault("sessions", []).append({
                "start": task["timerStart"], "end": end.isoformat(timespec="seconds"), "seconds": seconds,
            })
        task["timerStart"] = None

    def timer(self, tid, action, at=None, body_stop=False):
        task = self.get_task(tid)
        if action == "start":
            # Un seul chrono à la fois : les autres sont mis en pause.
            for other in self.tasks.values():
                if other["id"] != tid and other.get("timerStart"):
                    self._stop_timer(other)
                    self.save_task(other)
            if task.get("closedAt"):
                raise ApiError(409, "err.taskClosed")
            if not task.get("timerStart"):
                task["timerStart"] = now_iso()
        elif action == "stop":
            self._stop_timer(task)
        elif action == "split":
            # absence retirée : la session s'arrête au début de l'absence, le chrono repart maintenant
            start, cut = parse_iso(task.get("timerStart")), parse_iso(at)
            now = datetime.now(timezone.utc)
            if not start or not cut or not (start < cut < now):
                raise ApiError(400, "bad split")
            seconds = int((cut - start).total_seconds())
            if seconds > 0:
                task["timeTotal"] = int(task.get("timeTotal", 0)) + seconds
                task.setdefault("sessions", []).append({"start": task["timerStart"], "end": cut.isoformat(timespec="seconds"), "seconds": seconds})
            task["timerStart"] = None if body_stop else now_iso()
        else:
            raise ApiError(400, "bad action")
        self.save_task(task)
        return task

    def close_task(self, tid, action):
        """Clôture : la tâche, arrivée à la dernière étape de son pipeline, est déclarée
        terminée (c'est ce moment qui compte dans les rapports). Le chrono est arrêté
        et ne peut plus être relancé tant que la tâche n'est pas rouverte."""
        task = self.get_task(tid)
        if action == "close":
            p = self.pipeline(task.get("pipeline"))
            if not p or task.get("stage") != p["stages"][-1]["id"]:
                raise ApiError(409, "err.notFinal")
            if not task.get("closedAt"):
                self._stop_timer(task)
                task["closedAt"] = now_iso()
                task.setdefault("history", []).append({"event": "closed", "at": task["closedAt"]})
        elif action == "reopen":
            if task.get("closedAt"):
                task["closedAt"] = None
                task.setdefault("history", []).append({"event": "reopened", "at": now_iso()})
        else:
            raise ApiError(400, "bad action")
        task["updated"] = now_iso()
        self.save_task(task)
        return task

    def move_task(self, tid, body):
        task = self.get_task(tid)
        self._apply_fields(task, {"pipeline": body.get("pipeline", task["pipeline"]), "stage": body.get("stage")})
        order = body.get("order") or []
        base = int(time.time() * 1000)
        for i, oid in enumerate(order):
            t = self.tasks.get(oid)
            if t:
                t["order"] = base + i
                if t is not task:
                    self.save_task(t)
        task["updated"] = now_iso()
        self.save_task(task)
        return task

    def archive_task(self, tid):
        task = self.get_task(tid)
        self._stop_timer(task)
        task["archivedAt"] = now_iso()
        task.setdefault("history", []).append({"event": "archived", "at": task["archivedAt"]})
        self.save_task(task)
        shutil.move(os.path.join(TASKS_DIR, tid), os.path.join(ARCHIVES_DIR, tid))
        del self.tasks[tid]
        self.archives[tid] = task
        return task

    def auto_archive(self):
        """Archive les tâches clôturées depuis plus de N jours (réglage autoArchiveDays, 0 = jamais)."""
        days = int(self.config.get("autoArchiveDays") or 0)
        if days <= 0:
            return []
        limit = datetime.now(timezone.utc) - timedelta(days=days)
        done = []
        for tid, task in list(self.tasks.items()):
            closed = parse_iso(task.get("closedAt"))
            if closed and closed < limit:
                try:
                    self.archive_task(tid)
                    done.append(tid)
                except (OSError, ApiError):
                    pass
        return done

    def unarchive_task(self, tid):
        task = self.get_task(tid, archived=True)
        task["archivedAt"] = None
        task.setdefault("history", []).append({"event": "restored", "at": now_iso()})
        if not self.pipeline(task.get("pipeline")):
            task["pipeline"] = self.config["defaultPipeline"]
            task["stage"] = self.first_stage(task["pipeline"])
        self.save_task(task, archived=True)
        shutil.move(os.path.join(ARCHIVES_DIR, tid), os.path.join(TASKS_DIR, tid))
        del self.archives[tid]
        self.tasks[tid] = task
        return task

    def delete_task(self, tid, archived=False):
        self.get_task(tid, archived)
        folder = ARCHIVES_DIR if archived else TASKS_DIR
        shutil.rmtree(os.path.join(folder, tid), ignore_errors=True)
        (self.archives if archived else self.tasks).pop(tid, None)
        self.forget_task(tid)

    # ---- configuration ----------------------------------------------
    VIEWS = {"tasks", "kanban", "calendar", "notes", "kbase", "map", "files", "reports", "archives"}
    CONFIG_KEYS = {"appTitle", "language", "theme", "defaultView", "defaultPipeline", "difficultyIcon", "corners", "pattern", "patternLevel"}
    NUM_KEYS = {"autoArchiveDays": (0, 365), "defDifficulty": (0, 5), "defDueDays": (0, 365), "defEstimateMin": (0, 6000), "soonDays": (1, 30), "lateGrace": (0, 30),
                "stuckDays": (2, 90), "stuckDaysReports": (2, 180), "idleMinutes": (2, 120), "reminderMinutes": (5, 240), "pomoWork": (5, 120), "pomoShort": (1, 60), "pomoLong": (5, 90), "pomoEvery": (2, 12)}
    BOOL_KEYS = {"stopTimerOnMove", "autoClose", "estAutoFill", "showClosed", "compactRows", "confirmDelete", "confirmArchive", "confirmClose", "idleDetect", "timerReminder", "pomodoro", "pomoSound", "pomoAutoPause"}

    def update_config(self, body):
        for key in self.CONFIG_KEYS & set(body):
            value = clean_text(body[key], 120)
            if key == "defaultView" and value not in self.VIEWS:
                raise ApiError(400, "bad view")
            if key == "defaultPipeline" and not self.pipeline(value):
                raise ApiError(400, "unknown pipeline")
            self.config[key] = value
        # réglages des tâches au format libre, vérifiés un à un
        if "reqFields" in body:
            vals = [v for v in str(body["reqFields"] or "").split(",") if v in ("due", "estimate", "reference")]
            self.config["reqFields"] = ",".join(dict.fromkeys(vals))
        if "workDays" in body:
            days = sorted({int(v) for v in re.findall(r"[0-6]", str(body["workDays"] or ""))})
            self.config["workDays"] = ",".join(map(str, days)) or "1,2,3,4,5"
        if "listSort" in body:
            if body["listSort"] not in ("updated", "created", "due", "title", "difficulty", "time", "stage"):
                raise ApiError(400, "bad sort")
            self.config["listSort"] = body["listSort"]
        if "listDir" in body:
            self.config["listDir"] = "asc" if body["listDir"] == "asc" else "desc"
        if "longTemplate" in body:
            self.config["longTemplate"] = str(body["longTemplate"] or "")[:5000]
        for key, (lo, hi) in self.NUM_KEYS.items():
            if key in body:
                try:
                    self.config[key] = max(lo, min(hi, int(body[key])))
                except (TypeError, ValueError):
                    raise ApiError(400, "bad number")
        for key in self.BOOL_KEYS & set(body):
            self.config[key] = bool(body[key])
        if body.get("setupDone"):
            self.config["setupDone"] = True
        self.save_config()
        return self.config

    def state(self):
        return {
            "version": VERSION,
            "config": self.config,
            "pipelines": self.pipelines,
            "tasks": list(self.tasks.values()),
            "archives": list(self.archives.values()),
            "notes": list(self.notes.values()),
            "kbase": {"tabs": sorted(self.tabs.values(), key=lambda x: x.get("order", 0)),
                      "articles": list(self.articles.values())},
            "files": self.scan_files(),
            "brokenLinks": self.broken_links(),
            "filesFp": self.files_fingerprint(),
            "dataFolder": ROOT,
            "serverTime": now_iso(),
        }


def list_languages():
    langs = []
    for name in sorted(os.listdir(LANG_DIR)):
        if name.endswith(".json"):
            data = read_json(os.path.join(LANG_DIR, name), {}) or {}
            meta = data.get("_meta", {})
            langs.append({"code": name[:-5], "name": meta.get("name", name[:-5]), "dir": meta.get("dir", "ltr")})
    return langs


# --------------------------------------------------------------------------
# Serveur HTTP
# --------------------------------------------------------------------------

STORE = None
# Onglets ouverts (pour Harmos.exe / Harmos.pyw, sans console) : dernier signe de vie et dernière fermeture.
WINDOW = {"ping": 0.0, "bye": 0.0}

MIME = {
    ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
    ".woff2": "font/woff2",
}


class Handler(BaseHTTPRequestHandler):
    server_version = "Harmos/" + VERSION

    def log_message(self, fmt, *args):  # console sobre
        if "--verbose" in sys.argv:
            super().log_message(fmt, *args)

    # ---- réponses ----------------------------------------------------
    def _send(self, status, body, ctype="application/json; charset=utf-8"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if not length:
            return {}
        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except ValueError:
            raise ApiError(400, "invalid json")
        if not isinstance(data, dict):
            raise ApiError(400, "invalid json")
        return data

    def _export_zip(self, body):
        """Regroupe des fichiers texte (CSV des rapports) dans un .zip téléchargé."""
        import io
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for f in (body.get("files") or [])[:50]:
                name = clean_name(f.get("name")) or "fichier.txt"
                z.writestr(name, str(f.get("content") or "").encode("utf-8"))
        data = buf.getvalue()
        self.send_response(200)
        self.send_header("Content-Type", "application/zip")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _export_doc(self, body):
        """Tâche, note ou article en PDF, Word ou texte (document décrit par le navigateur).
        Les articles privés, ou rangés dans un onglet privé, ne sont jamais exportés."""
        fmt = str(body.get("format") or "")
        if fmt not in docexport.FORMATS:
            raise ApiError(400, "bad format")
        item = str(body.get("item") or "")
        if item.startswith("A-"):
            with LOCK:
                art = STORE.articles.get(item)
                tab = STORE.tabs.get(art.get("tab")) if art else None
            if not art:
                raise ApiError(404, "not found")
            if art.get("private") or (tab and tab.get("private")):
                raise ApiError(403, "err.privateExport")
        writer, ctype = docexport.FORMATS[fmt]
        doc = dict(body.get("doc") or {})
        doc["_load"] = self._image_loader()
        data = writer(doc)
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # ---- livre du wiki et dossier d'une tâche ------------------------
    @staticmethod
    def _image_loader():
        """Lit une image du dossier Files pour l'insérer dans un PDF ou un document Word."""
        def load(rel):
            full = STORE.file_full_path(rel)
            if full and os.path.isfile(full) and os.path.getsize(full) <= 25 * 1024 * 1024:
                with open(full, "rb") as f:
                    return f.read()
            return None
        return load

    @staticmethod
    def _is_private_article(art):
        tab = STORE.tabs.get(art.get("tab")) if art else None
        return bool(art and (art.get("private") or (tab and tab.get("private"))))

    def _send_bytes(self, data, ctype):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _export_wiki(self, body):
        """Le wiki entier en un seul livre (PDF ou Word) : un chapitre par onglet.
        Le texte des articles vient d'ici, pas du navigateur ; le privé n'y entre jamais."""
        fmt = str(body.get("format") or "")
        if fmt not in docexport.BOOK_FORMATS:
            raise ApiError(400, "bad format")
        book = dict(body.get("book") or {})
        chapters = []
        with LOCK:
            for ch in book.get("chapters") or []:
                tab = STORE.tabs.get(str(ch.get("id") or ""))
                if not tab or tab.get("private"):
                    continue
                arts = []
                for a in ch.get("articles") or []:
                    art = STORE.articles.get(str(a.get("id") or ""))
                    if not art or art.get("tab") != tab["id"] or self._is_private_article(art):
                        continue
                    arts.append({"id": art["id"], "title": art.get("title") or "", "meta": a.get("meta") or "", "md": art.get("body") or ""})
                if arts:
                    chapters.append({"id": tab["id"], "title": tab.get("name") or "", "color": tab.get("color") or "", "count": ch.get("count") or "", "articles": arts})
        if not chapters:
            raise ApiError(400, "err.wikiEmpty")
        book["chapters"] = chapters
        book["_load"] = self._image_loader()
        writer, ctype = docexport.BOOK_FORMATS[fmt]
        self._send_bytes(writer(book), ctype)

    def _export_task_folder(self, body):
        """Dossier .zip d'une tâche : sa fiche, ses notes et articles liés (PDF), ses fichiers,
        et un sommaire HTML. Les articles privés en sont exclus."""
        tid = str(body.get("task") or "")
        with LOCK:
            if tid not in STORE.tasks and tid not in STORE.archives:
                raise ApiError(404, "not found")
        self._export_folder(body, tid)

    def _export_wiki_folder(self, body):
        """Tous les articles publics du wiki, un PDF par article rangé par onglet, + fichiers + sommaire."""
        with LOCK:
            ok = {a["id"] for a in STORE.articles.values() if not self._is_private_article(a)}
        body = dict(body)
        body["docs"] = [d for d in body.get("docs") or [] if str(d.get("item") or "") in ok]
        if not body["docs"]:
            raise ApiError(400, "err.wikiEmpty")
        self._export_folder(body, "MyKBase")

    def _export_folder(self, body, fallback_name):
        import io
        import html
        from urllib.parse import quote
        root = clean_name(body.get("name"), 90) or fallback_name
        load = self._image_loader()
        written = set()
        buf = io.BytesIO()
        safe_rel = lambda p: "/".join(x for x in (clean_name(s) for s in str(p or "").replace("\\", "/").split("/")) if x)
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for d in (body.get("docs") or [])[:400]:
                item = str(d.get("item") or "")
                with LOCK:
                    if item.startswith("A-") and (item not in STORE.articles or self._is_private_article(STORE.articles[item])):
                        continue
                rel = safe_rel(d.get("path"))
                if not rel.lower().endswith(".pdf") or rel in written:
                    continue
                doc = dict(d.get("doc") or {})
                doc["_load"] = load
                z.writestr(root + "/" + rel, docexport.to_pdf(doc))
                written.add(rel)
            files_dir = clean_name(body.get("filesDir")) or "Files"
            for f in (body.get("files") or [])[:2000]:
                full = STORE.file_full_path(f)
                if not full or not os.path.isfile(full):
                    continue
                rel = files_dir + "/" + safe_rel(os.path.relpath(full, FILES_DIR).replace(os.sep, "/"))
                if rel in written:
                    continue
                z.write(full, root + "/" + rel)
                written.add(rel)
            idx = body.get("index") or {}
            secs = []
            for sec in idx.get("sections") or []:
                items = []
                for it in sec.get("items") or []:
                    p = safe_rel(it.get("path"))
                    if p not in written:
                        continue
                    items.append('<li><a href="%s">%s</a>%s</li>' % (
                        html.escape(quote(p)), html.escape(str(it.get("label") or p)),
                        ('<span>%s</span>' % html.escape(str(it["sub"]))) if it.get("sub") else ""))
                if items:
                    secs.append("<h2>%s</h2><ul>%s</ul>" % (html.escape(str(sec.get("h") or "")), "".join(items)))
            lang = re.sub(r"[^A-Za-z-]", "", str(idx.get("lang") or "fr"))[:10] or "fr"
            page = ('<!DOCTYPE html><html lang="%s"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
                    '<title>%s</title><style>body{font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1e2329;max-width:760px;margin:48px auto;padding:0 24px}'
                    'h1{font-size:26px;margin:0 0 4px}p.sub{color:#6b7380;margin:0 0 28px}h2{font-size:15px;text-transform:uppercase;letter-spacing:.06em;color:#2b4c9b;'
                    'border-bottom:1px solid #d9dde3;padding-bottom:6px;margin:28px 0 10px}ul{list-style:none;padding:0;margin:0}li{padding:6px 0;border-bottom:1px solid #eef0f3}'
                    'a{color:#1e2329;text-decoration:none;font-weight:600}a:hover{color:#2b4c9b;text-decoration:underline}li span{display:block;color:#8a94a6;font-size:13px}'
                    'footer{margin-top:36px;color:#8a94a6;font-size:12px}</style></head><body><h1>%s</h1><p class="sub">%s</p>%s<footer>%s</footer></body></html>'
                    % (lang, html.escape(str(idx.get("title") or root)), html.escape(str(idx.get("title") or root)),
                       html.escape(str(idx.get("subtitle") or "")), "".join(secs), html.escape(str(idx.get("footer") or ""))))
            z.writestr(root + "/" + (clean_name(idx.get("fileName")) or "index.html"), page.encode("utf-8"))
        self._send_bytes(buf.getvalue(), "application/zip")

    def _export_pptx(self, body):
        """Présentation PowerPoint des rapports, décrite par le navigateur."""
        data = pptxgen.build(body.get("deck") or {})
        self.send_response(200)
        self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.presentationml.presentation")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _testdata_generate(self, body):
        """Données de test (fonction provisoire). Mode « replace » : copie de sécurité
        complète dans Backups, puis remplacement de toutes les données."""
        global STORE
        n = lambda k, d, hi: max(0, min(hi, int(body.get(k, d) or 0)))
        with LOCK:
            safety = None
            if body.get("mode") == "replace":
                os.makedirs(os.path.join(ROOT, "Backups"), exist_ok=True)
                safety = os.path.join("Backups", "avant-donnees-de-test_%s.zip" % datetime.now().strftime("%Y-%m-%d_%H-%M-%S"))
                backup.create(ROOT, VERSION, data=True, files=True, target=os.path.join(ROOT, safety))
                for d in (TASKS_DIR, ARCHIVES_DIR, NOTES_DIR, KBASE_DIR, FILES_DIR):
                    shutil.rmtree(d, ignore_errors=True)
                try:
                    os.remove(os.path.join(ROOT, testdata.MANIFEST))
                except OSError:
                    pass
                STORE = Store()
            counts = testdata.generate(STORE, FILES_DIR, ROOT, lang=STORE.config.get("language") or "fr",
                                       n_tasks=n("tasks", 20, 200), n_notes=n("notes", 10, 100), n_articles=n("articles", 10, 100))
        return {"counts": counts, "safety": safety}

    def _send_backup(self, q):
        data = q.get("data", ["1"])[0] == "1"
        files = q.get("files", ["1"])[0] == "1"
        try:
            with LOCK:
                path = backup.create(ROOT, VERSION, data=data, files=files)
        except backup.BackupError as err:
            raise ApiError(400, str(err))
        try:
            stamp = datetime.now().strftime("%Y-%m-%d_%H-%M")
            kind = "complete" if data and files else ("donnees" if data else "fichiers")
            name = "Harmos-sauvegarde-%s_%s.zip" % (kind, stamp)
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Length", str(os.path.getsize(path)))
            self.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + quote(name))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with open(path, "rb") as fh:
                shutil.copyfileobj(fh, self.wfile, 1 << 20)
        finally:
            os.remove(path)

    def _video_mp4(self, length):
        """Convertit une vidéo WebM (enregistrée par un navigateur qui ne sait pas faire de MP4) en MP4, avec ffmpeg s'il est installé."""
        if length <= 0 or length > 800 * 1024 * 1024:
            raise ApiError(400, "bad video")
        ff = shutil.which("ffmpeg")
        if not ff:
            self.rfile.read(length)
            raise ApiError(501, "err.noFfmpeg")
        with tempfile.TemporaryDirectory(prefix="harmos-video-") as d:
            src, dst = os.path.join(d, "in.webm"), os.path.join(d, "out.mp4")
            with open(src, "wb") as fh:
                remaining = length
                while remaining > 0:
                    chunk = self.rfile.read(min(remaining, 1 << 20))
                    if not chunk:
                        break
                    fh.write(chunk)
                    remaining -= len(chunk)
            try:
                subprocess.run([ff, "-y", "-loglevel", "error", "-i", src, "-an", "-c:v", "libx264", "-preset", "veryfast",
                                "-crf", "20", "-pix_fmt", "yuv420p", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
                                "-movflags", "+faststart", dst], check=True, timeout=900,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            except (subprocess.SubprocessError, OSError):
                raise ApiError(500, "err.videoConvert")
            with open(dst, "rb") as fh:
                self._send_bytes(fh.read(), "video/mp4")

    def _restore_backup(self, length):
        global STORE
        fd, tmp = tempfile.mkstemp(suffix=".zip", prefix="harmos-restore-")
        try:
            with os.fdopen(fd, "wb") as fh:
                remaining = length
                while remaining > 0:
                    chunk = self.rfile.read(min(1 << 20, remaining))
                    if not chunk:
                        break
                    fh.write(chunk)
                    remaining -= len(chunk)
            with LOCK:
                # Met en pause les chronos en cours avant de remplacer les données.
                for t in STORE.tasks.values():
                    if t.get("timerStart"):
                        STORE._stop_timer(t)
                        STORE.save_task(t)
                try:
                    manifest, safety = backup.restore(ROOT, tmp, VERSION)
                except backup.BackupError as err:
                    raise ApiError(400, str(err))
                STORE = Store()
                STORE.config["setupDone"] = True
                STORE.save_config()
            self._send(200, {"manifest": manifest, "safety": safety})
        finally:
            try:
                os.remove(tmp)
            except OSError:
                pass

    def _serve_file(self, rel, download=False):
        full = STORE.file_full_path(rel)
        if not full or not os.path.isfile(full):
            return self._send(404, b"Not found", "text/plain; charset=utf-8")
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text/") and "charset" not in ctype:
            ctype += "; charset=utf-8"
        size = os.path.getsize(full)
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(size))
        self.send_header("Content-Disposition", ("attachment" if download else "inline") + "; filename*=UTF-8''" + quote(os.path.basename(full)))
        # Une page HTML/SVG ajoutée ne peut ni exécuter de script ni parler au logiciel.
        if ctype.split(";")[0] in ("text/html", "image/svg+xml", "application/xhtml+xml", "text/xml", "application/xml"):
            self.send_header("Content-Security-Policy", "sandbox")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        with open(full, "rb") as fh:
            shutil.copyfileobj(fh, self.wfile, 1 << 20)

    def _static(self, path):
        rel = path.lstrip("/") or "index.html"
        full = os.path.normpath(os.path.join(APP_DIR, rel))
        if not full.startswith(APP_DIR) or not os.path.isfile(full):
            full = os.path.join(APP_DIR, "index.html")
        with open(full, "rb") as fh:
            data = fh.read()
        self._send(200, data, MIME.get(os.path.splitext(full)[1], "application/octet-stream"))

    # ---- routage -----------------------------------------------------
    def _handle(self, method):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        try:
            if path.startswith("/files/") and method == "GET":
                return self._serve_file(path[7:], "download" in parse_qs(parsed.query))
            if not path.startswith("/api/"):
                if method != "GET":
                    raise ApiError(405, "method not allowed")
                return self._static(path)
            # Protection simple contre les requêtes venant d'autres sites.
            origin = self.headers.get("Origin")
            if method != "GET" and origin and urlparse(origin).netloc != self.headers.get("Host"):
                raise ApiError(403, "forbidden origin")
            parts = [p for p in path[5:].split("/") if p]
            if parts == ["ping"] and method == "GET":       # le lanceur reconnaît une instance déjà ouverte
                if "w" in parse_qs(parsed.query):
                    WINDOW["ping"] = time.time()
                return self._send(200, {"app": "Harmos", "version": VERSION, "root": ROOT})
            if parts == ["console"] and method == "POST":
                return self._send(200, switch_console(bool(self._body().get("show"))))
            if parts == ["network"] and method == "GET":
                return self._send(200, network_info())
            if parts == ["network"] and method == "POST":
                return self._send(200, apply_network(self._body()))
            if parts == ["bye"] and method == "POST":       # un onglet d'Harmos se ferme
                WINDOW["bye"] = time.time()
                return self._send(200, {"ok": True})
            for p in parts[1:]:
                if not ID_RE.match(p):
                    raise ApiError(400, "bad id")
            if parts == ["files", "check"] and method == "GET":
                with LOCK:
                    return self._send(200, STORE.files_check(parse_qs(parsed.query).get("fp", [""])[0]))
            if parts == ["files", "preview"] and method == "GET":
                rel = parse_qs(parsed.query).get("path", [""])[0]
                return self._send(200, STORE.file_preview(rel))
            if parts == ["backup", "export"] and method == "GET":
                return self._send_backup(parse_qs(parsed.query))
            if parts == ["backup", "restore"] and method == "POST":
                return self._restore_backup(int(self.headers.get("Content-Length") or 0))
            if parts == ["files", "search"] and method == "GET":
                q = (parse_qs(parsed.query).get("q") or [""])[0][:200]
                global FILE_INDEX
                if FILE_INDEX is None or FILE_INDEX.files_dir != FILES_DIR:
                    FILE_INDEX = textindex.Index(FILES_DIR, os.path.join(ROOT, ".fileindex.json"))
                return self._send(200, {"results": FILE_INDEX.search(q), **FILE_INDEX.stats()})
            if parts == ["idle"] and method == "GET":
                idle = system_idle_seconds()
                return self._send(200, {"idle": idle, "supported": idle is not None, "serverTime": now_iso()})
            if parts == ["export", "zip"] and method == "POST":
                return self._export_zip(self._body())
            if parts == ["export", "doc"] and method == "POST":
                return self._export_doc(self._body())
            if parts == ["video", "mp4"] and method == "POST":
                return self._video_mp4(int(self.headers.get("Content-Length") or 0))
            if parts == ["export", "wiki"] and method == "POST":
                return self._export_wiki(self._body())
            if parts == ["export", "wiki-folder"] and method == "POST":
                return self._export_wiki_folder(self._body())
            if parts == ["export", "task-folder"] and method == "POST":
                return self._export_task_folder(self._body())
            if parts == ["export", "pptx"] and method == "POST":
                return self._export_pptx(self._body())
            if parts and parts[0] == "testdata" and not testdata_unlocked():
                raise ApiError(403, "err.testdataLocked")
            if parts == ["testdata", "generate"] and method == "POST":
                return self._send(200, self._testdata_generate(self._body()))
            if parts == ["testdata", "clear"] and method == "POST":
                with LOCK:
                    counts = testdata.clear(STORE, FILES_DIR, ROOT)
                return self._send(200, {"counts": counts})
            if parts == ["files", "upload"] and method == "POST":
                q = parse_qs(parsed.query)
                length = int(self.headers.get("Content-Length") or 0)
                with LOCK:
                    result = STORE.upload_file(q.get("category", [""])[0], q.get("name", [""])[0], self.rfile, length)
                return self._send(200, result)
            body = self._body() if method in ("POST", "PUT") else {}
            with LOCK:
                result = self._route(method, parts, body)
            self._send(200, result if result is not None else {"ok": True})
        except ApiError as err:
            self._send(err.status, {"error": err.message})
        except Exception as err:  # pragma: no cover
            self._send(500, {"error": "server", "detail": str(err)})

    def _route(self, m, parts, body):
        s = STORE
        head = parts[0] if parts else ""
        n = len(parts)

        if head == "state" and m == "GET":
            s.auto_archive()      # tâches clôturées depuis N jours → archives (si le réglage est actif)
            st = s.state()
            st["testdataEnabled"] = testdata_unlocked()
            st["console"] = {"supported": CONSOLE_MANAGED, "visible": not SANS_CONSOLE}
            return st
        if head == "langs" and m == "GET" and n == 1:
            return list_languages()
        if head == "license" and m == "GET" and n == 1:      # texte de la licence, affiché dans À propos
            try:
                with open(os.path.join(ROOT, "LICENSE"), encoding="utf-8") as fh:
                    return {"text": fh.read()}
            except OSError:
                return {"text": ""}
        if head == "langs" and m == "GET" and n == 2:
            data = read_json(os.path.join(LANG_DIR, parts[1] + ".json"))
            if data is None:
                raise ApiError(404, "not found")
            return data
        if head == "config" and m == "PUT":
            return s.update_config(body)

        if head == "pipelines":
            if m == "POST" and n == 1:
                return s.create_pipeline(body)
            if m == "PUT" and n == 2:
                return s.update_pipeline(parts[1], body)
            if m == "DELETE" and n == 2:
                s.delete_pipeline(parts[1])
                return s.state()

        if head == "tasks":
            if m == "POST" and n == 1:
                return s.create_task(body)
            if n >= 2:
                tid = parts[1]
                if m == "PUT" and n == 2:
                    return s.update_task(tid, body)
                if m == "DELETE" and n == 2:
                    s.delete_task(tid)
                    return {"ok": True}
                if m == "POST" and n == 3:
                    action = parts[2]
                    if action == "duplicate":
                        return s.duplicate_task(tid, body.get("suffix", ""))
                    if action == "archive":
                        return s.archive_task(tid)
                    if action == "timer":
                        return s.timer(tid, body.get("action"), body.get("at"), bool(body.get("stop")))
                    if action == "close":
                        return s.close_task(tid, body.get("action"))
                    if action == "move":
                        return s.move_task(tid, body)

        if head == "notes":
            if m == "POST" and n == 1:
                return s.create_note(body)
            if m == "PUT" and n == 2:
                return s.update_note(parts[1], body)
            if m == "DELETE" and n == 2:
                s.delete_note(parts[1])
                return {"ok": True}

        if head == "kbase" and n >= 2:
            kind = parts[1]
            if kind == "tabs":
                if m == "POST" and n == 2:
                    return s.create_tab(body)
                if m == "PUT" and n == 3 and parts[2] == "order":
                    s.reorder_tabs(body.get("ids"))
                    return {"ok": True}
                if m == "PUT" and n == 3:
                    return s.update_tab(parts[2], body)
                if m == "DELETE" and n == 3:
                    s.delete_tab(parts[2])
                    return {"ok": True}
            if kind == "articles":
                if m == "POST" and n == 2:
                    return s.create_article(body)
                if m == "PUT" and n == 3:
                    return s.update_article(parts[2], body)
                if m == "DELETE" and n == 3:
                    s.delete_article(parts[2])
                    return {"ok": True}

        if head == "files" and m == "POST" and n == 2:
            action = parts[1]
            if action == "category-create":
                return {"category": s.create_category(body.get("name"))}
            if action == "category-rename":
                return {"category": s.rename_category(body.get("from"), body.get("to"))}
            if action == "category-delete":
                s.delete_category(body.get("name"))
                return {"ok": True}
            if action == "move":
                return {"path": s.move_file(body.get("path"), body.get("category"))}
            if action == "delete":
                s.delete_file(body.get("path"))
                return {"ok": True}
            if action == "launch":
                s.launch_file(body.get("path"))
                return {"ok": True}

        if head == "archives" and n >= 2:
            tid = parts[1]
            if m == "POST" and n == 3 and parts[2] == "restore":
                return s.unarchive_task(tid)
            if m == "DELETE" and n == 2:
                s.delete_task(tid, archived=True)
                return {"ok": True}

        raise ApiError(404, "unknown route")

    def do_GET(self):
        self._handle("GET")

    def do_POST(self):
        self._handle("POST")

    def do_PUT(self):
        self._handle("PUT")

    def do_DELETE(self):
        self._handle("DELETE")


# --------------------------------------------------------------------------
# Port d'écoute (Paramètres › Port) : toujours 127.0.0.1, ce PC seulement ; changement à chaud
# --------------------------------------------------------------------------
SERVE = {"srv": None, "next": None}          # serveur en service, et celui qui le remplace (changement de port)


class HarmosServer(ThreadingHTTPServer):
    # Sous Windows, SO_REUSEADDR laisserait deux programmes écouter le même port : on le coupe.
    allow_reuse_address = os.name != "nt"
    daemon_threads = True


def bind_server(port, scan=True):
    """Ouvre un serveur sur 127.0.0.1:port (ou le port libre suivant si scan) ; renvoie (serveur, port) ou (None, None)."""
    for candidate in (range(port, port + 20) if scan else (port,)):
        try:
            return HarmosServer(("127.0.0.1", candidate), Handler), candidate
        except OSError:
            continue
    return None, None


def current_port():
    srv = SERVE["next"] or SERVE["srv"]
    return srv.server_address[1] if srv else None


def network_info():
    port = current_port()
    return {"port": (STORE.config.get("netPort") if STORE else None) or 8765, "activePort": port,
            "localUrl": "http://127.0.0.1:%d/" % port if port else None}


def apply_network(body):
    """Enregistre le port, puis bascule le serveur dessus sans quitter Harmos."""
    try:
        port = int(body.get("port"))
    except (TypeError, ValueError):
        raise ApiError(400, "net.badPort")
    if not 1024 <= port <= 65535:
        raise ApiError(400, "net.badPort")
    cur = current_port()
    if port != cur:
        new, _ = bind_server(port, scan=False)
        if new is None:
            raise ApiError(409, "net.portBusy")
        old = SERVE["srv"]
        SERVE["next"] = new
        threading.Timer(0.6, old.shutdown).start()   # après l'envoi de cette réponse
    with LOCK:
        STORE.config["netPort"] = port
        STORE.save_config()
    info = network_info()
    info["moved"] = port != cur
    return info


def start_server(port=None, wait=False):
    """Ouvre le serveur (sans le lancer) sur le port de Paramètres › Port ; renvoie (serveur, url locale).
    Utilisé par main() et par le lanceur Harmos.pyw ; serve_loop() le fait tourner."""
    global STORE
    STORE = Store()
    port = port or int(STORE.config.get("netPort") or 8765)
    server = None
    if wait:                                     # relance : l'ancien processus libère le port d'un instant à l'autre
        for _ in range(60):
            server, p = bind_server(port, scan=False)
            if server:
                port = p
                break
            time.sleep(0.2)
    if server is None:
        server, port = bind_server(port)
    if server is None:
        return None, None
    SERVE["srv"], SERVE["next"] = server, None
    return server, "http://127.0.0.1:%d/" % port


def serve_loop():
    """Fait tourner le serveur ; après un changement de port ou de mode, enchaîne sur le nouveau."""
    while SERVE["srv"]:
        srv = SERVE["srv"]
        srv.serve_forever()
        srv.server_close()
        SERVE["srv"], SERVE["next"] = SERVE["next"], None


def stop_server():
    srv = SERVE["srv"]
    SERVE["next"] = None
    if srv:
        srv.shutdown()


def stop_timers():
    """Met en pause un éventuel chrono pour ne pas perdre le temps compté."""
    if STORE is None:
        return
    with LOCK:
        for t in STORE.tasks.values():
            if t.get("timerStart"):
                STORE._stop_timer(t)
                STORE.save_task(t)


# --------------------------------------------------------------------------
# Fenêtre de ligne de commande (Windows) : visible ou masquée (Paramètres › Général)
# --------------------------------------------------------------------------
SANS_CONSOLE = "--sans-console" in sys.argv          # relancé sans fenêtre (pythonw)
CONSOLE_MANAGED = (os.name == "nt" or os.environ.get("HARMOS_TEST_CONSOLE") == "1") and not getattr(sys, "frozen", False)
# (Harmos.pyw le met à False ; HARMOS_TEST_CONSOLE sert à tester la relance hors Windows)


def relaunch(windowless, args):
    """Relance Harmos dans un nouveau processus : sans fenêtre (pythonw) ou dans une nouvelle fenêtre de commande."""
    folder = os.path.dirname(sys.executable)
    exe = os.path.join(folder, "pythonw.exe" if windowless else "python.exe")
    if not os.path.isfile(exe):
        exe = sys.executable
    args = [a for a in args if a != "--sans-console"]
    cmd = [exe, os.path.join(ROOT, "harmos.py")] + args + (["--sans-console"] if windowless else [])
    # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP  —  ou  CREATE_NEW_CONSOLE
    flags = (0x00000008 | 0x00000200) if windowless else 0x00000010
    if os.name == "nt":
        subprocess.Popen(cmd, creationflags=flags, close_fds=True, cwd=ROOT)
    else:
        subprocess.Popen(cmd, start_new_session=True, close_fds=True, cwd=ROOT,
                         stdout=subprocess.DEVNULL, stderr=open(os.path.join(ROOT, ".relance.log"), "w") if os.environ.get("HARMOS_TEST_CONSOLE") else subprocess.DEVNULL)


def switch_console(show):
    """Change le réglage ; si besoin, Harmos se relance aussitôt dans le bon mode, sur le même port."""
    with LOCK:
        STORE.config["showConsole"] = show
        STORE.save_config()
    restart = CONSOLE_MANAGED and show == SANS_CONSOLE
    if restart:
        port = current_port()
        relaunch(windowless=not show, args=["--port", str(port), "--no-browser", "--relance"])
        threading.Timer(0.4, stop_server).start()
    return {"ok": True, "restarting": restart}


def tabs_closed(started, closed_delay=8, no_tab_delay=300, silence_delay=12 * 3600):
    """Vrai quand le dernier onglet d'Harmos est fermé (signes de vie envoyés par la page)."""
    w, now = WINDOW, time.time()
    if not w["ping"]:
        return now - started > no_tab_delay
    if w["bye"] >= w["ping"] and now - w["bye"] > closed_delay:
        return True
    return now - w["ping"] > silence_delay


def _stop_when_tabs_closed():
    started = time.time()
    while not tabs_closed(started):
        time.sleep(2)
    stop_timers()
    stop_server()


def main():
    port = None                                  # sinon : le port choisi dans Paramètres › Port
    if "--port" in sys.argv:
        try:
            port = int(sys.argv[sys.argv.index("--port") + 1])
        except (IndexError, ValueError):
            pass
    if CONSOLE_MANAGED and not SANS_CONSOLE and not (read_json(os.path.join(ROOT, "config.json"), {}) or {}).get("showConsole", True):
        relaunch(windowless=True, args=sys.argv[1:])   # fenêtre de commande masquée : on repart sans console
        return
    server, url = start_server(port, wait="--relance" in sys.argv)
    if server is None:
        print("Impossible d'ouvrir un port local.")
        sys.exit(1)
    if testdata_unlocked():
        print("Données de test : bouton activé (%s)." % testdata_key_name())

    if SANS_CONSOLE:                              # pas de Ctrl+C possible : arrêt à la fermeture du dernier onglet
        threading.Thread(target=_stop_when_tabs_closed, daemon=True).start()
    print("Harmos %s  →  %s" % (VERSION, url))
    print("Dossier des données : %s" % ROOT)
    print("Ctrl+C pour arrêter.")
    if "--no-browser" not in sys.argv:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        serve_loop()
    except KeyboardInterrupt:
        print("\nArrêt.")
        stop_timers()


if __name__ == "__main__":
    main()
