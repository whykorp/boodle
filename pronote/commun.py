"""Chemins et écriture de fichiers partagés par connexion.py et synchro.py."""

import json
import os
import tempfile
from pathlib import Path


def dossier_donnees():
    d = os.environ.get("BOODLE_DATA_DIR") or os.environ.get("SIO_DATA_DIR")
    if d:
        return Path(d)
    if not Path("/var/lib/boodle").exists() and Path("/var/lib/sio").exists():
        return Path("/var/lib/sio")
    return Path("/var/lib/boodle")


DOSSIER = dossier_donnees() / "pronote"
IDENTIFIANTS = DOSSIER / "identifiants.json"   # jeton de connexion (change à chaque synchro)
DONNEES = DOSSIER / "donnees.json"             # EDT et devoirs, lus par l'API


def ecrire_json(chemin, obj):
    """Écriture atomique, lisible par le seul propriétaire."""
    DOSSIER.mkdir(mode=0o700, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=chemin.parent, prefix=".tmp-")
    try:
        with os.fdopen(fd, "w") as f:
            json.dump(obj, f, ensure_ascii=False, indent=1)
        os.chmod(tmp, 0o600)
        os.replace(tmp, chemin)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
