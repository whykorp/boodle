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
COMPTES = DOSSIER / "comptes"                  # un sous-dossier par compte Pronote branché
DONNEES = DOSSIER / "donnees.json"             # EDT et devoirs fusionnés, lus par l'API
ANCIEN = DOSSIER / "identifiants.json"         # emplacement de la 1re version (un seul compte)
NOM_RE = r"^[a-z0-9][a-z0-9-]{0,19}$"


def dossier_compte(nom):
    return COMPTES / nom


def migrer_ancien():
    """1re version : un seul compte dans pronote/identifiants.json -> comptes/principal/."""
    if ANCIEN.exists():
        d = dossier_compte("principal")
        d.mkdir(mode=0o700, parents=True, exist_ok=True)
        if not (d / "identifiants.json").exists():
            os.replace(ANCIEN, d / "identifiants.json")


def comptes():
    migrer_ancien()
    if not COMPTES.is_dir():
        return []
    return sorted(d.name for d in COMPTES.iterdir() if (d / "identifiants.json").is_file())


def ecrire_json(chemin, obj):
    """Écriture atomique, lisible par le seul propriétaire."""
    chemin.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=chemin.parent, prefix=".tmp-")
    try:
        with os.fdopen(fd, "w") as f:
            json.dump(obj, f, ensure_ascii=False, indent=1)
        os.chmod(tmp, 0o600)
        os.replace(tmp, chemin)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
