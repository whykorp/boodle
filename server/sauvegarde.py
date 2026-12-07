#!/usr/bin/env python3
"""Sauvegarde de la base Boodle (comptes, commentaires, demandes...).

Copie cohérente via l'API de sauvegarde SQLite, garde les 14 dernières.
Lancé chaque nuit par sio-backup.timer.
"""
import os
import sqlite3
import sys
import time
from pathlib import Path

DATA = Path(os.environ.get("BOODLE_DATA_DIR") or os.environ.get("SIO_DATA_DIR") or ("/var/lib/sio" if Path("/var/lib/sio").exists() and not Path("/var/lib/boodle").exists() else "/var/lib/boodle"))
DEST = DATA / "sauvegardes"
GARDER = 14


def main():
    DEST.mkdir(mode=0o700, exist_ok=True)
    cible = DEST / f"sio-{time.strftime('%Y-%m-%d')}.db"
    src = sqlite3.connect(DATA / "sio.db")
    dst = sqlite3.connect(cible)
    with dst:
        src.backup(dst)
    dst.close()
    src.close()
    os.chmod(cible, 0o600)
    ok = sqlite3.connect(cible).execute("PRAGMA integrity_check").fetchone()[0]
    if ok != "ok":
        sys.exit(f"sauvegarde corrompue : {ok}")
    for vieux in sorted(DEST.glob("sio-*.db"))[:-GARDER]:
        vieux.unlink()
    print(f"sauvegarde OK : {cible} ({cible.stat().st_size} octets)")


if __name__ == "__main__":
    main()
