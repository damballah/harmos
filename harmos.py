"""Harmos — gestionnaire de tâches local et open-source.

Lancement :  python harmos.py   [--port 8765] [--no-browser]
(Windows : py harmos.py — ou double-clic sur lancer.bat)

Le serveur lui-même est dans server.py ; ce fichier n'est que le point d'entrée.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import server  # noqa: E402

if __name__ == "__main__":
    server.main()
