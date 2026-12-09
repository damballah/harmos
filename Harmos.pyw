"""Harmos — lanceur sans console (point d'entrée de Harmos.exe, voir construire-exe.bat).

Comme lancer.bat, il démarre le serveur local et ouvre Harmos dans le navigateur par défaut,
mais sans fenêtre noire de ligne de commande (l'extension .pyw lance Python en silence).
Sans console pour faire Ctrl+C, Harmos s'arrête tout seul quand le dernier onglet d'Harmos est fermé.
"""
import json
import os
import sys
import threading
import time
import urllib.request
import webbrowser

FROZEN = getattr(sys, "frozen", False)
HERE = os.path.dirname(os.path.abspath(sys.executable if FROZEN else __file__))
os.chdir(HERE)
if HERE not in sys.path:
    sys.path.insert(0, HERE)

CLOSED_DELAY = 8           # s sans nouvel onglet après la fermeture du dernier : arrêt en 10 s environ (un rechargement rouvre aussitôt)
NO_TAB_DELAY = 300         # s : aucun onglet ne s'est jamais connecté
SILENCE_DELAY = 12 * 3600  # s sans aucun signe de vie (navigateur fermé brutalement, PC en veille…)


def message(text):
    """Petite boîte de dialogue d'erreur (il n'y a pas de console pour l'afficher)."""
    try:
        if os.name == "nt":
            import ctypes
            ctypes.windll.user32.MessageBoxW(None, text, "Harmos", 0x10)
            return
        import tkinter
        import tkinter.messagebox
        root = tkinter.Tk(); root.withdraw()
        tkinter.messagebox.showerror("Harmos", text)
        root.destroy()
    except Exception:
        print(text)


def running_url():
    """Harmos tourne déjà sur ce dossier de données ? On rouvre simplement un onglet dessus."""
    ports = list(range(8765, 8785))
    try:                                                   # port choisi dans Paramètres › Réseau
        with open(os.path.join(HERE, "config.json"), encoding="utf-8") as f:
            p = int(json.load(f).get("netPort") or 0)
        if p:
            ports = list(range(p, p + 20)) + ports
    except Exception:
        pass
    for port in dict.fromkeys(ports):
        url = "http://127.0.0.1:%d/" % port
        try:
            with urllib.request.urlopen(url + "api/ping", timeout=0.4) as r:
                d = json.load(r)
            if d.get("app") == "Harmos" and os.path.normcase(os.path.abspath(d.get("root", ""))) == os.path.normcase(HERE):
                return url
        except Exception:
            continue
    return None


def wait_until_closed(server_mod, started):
    while True:
        time.sleep(2)
        w, now = server_mod.WINDOW, time.time()
        if not w["ping"]:
            if now - started > NO_TAB_DELAY:
                return
            continue
        if w["bye"] >= w["ping"] and now - w["bye"] > CLOSED_DELAY:
            return
        if now - w["ping"] > SILENCE_DELAY:
            return


def main():
    url = running_url()
    if url:
        webbrowser.open(url)
        return
    try:
        import server
        server.CONSOLE_MANAGED = False                     # pas de fenêtre de commande à gérer ici
    except Exception as e:
        message("Impossible de démarrer Harmos :\n%s" % e)
        return
    srv, url = server.start_server()
    if srv is None:
        message("Impossible d'ouvrir un port local pour Harmos.")
        return
    threading.Thread(target=server.serve_loop, daemon=True).start()
    started = time.time()
    webbrowser.open(url)
    try:
        wait_until_closed(server, started)
    finally:
        server.stop_timers()                               # comme Ctrl+C : le chrono en cours est mis en pause
        server.stop_server()


if __name__ == "__main__":
    main()
