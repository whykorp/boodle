#!/usr/bin/env python3
"""Lance Boodle en local pour tester une branche, sans nginx ni installation.

    python3 outils/dev.py                       # fiches d'exemple
    python3 outils/dev.py ~/chemin/vers/fiches  # ton propre dépôt de fiches

Puis ouvre http://localhost:8080 . Au premier lancement, l'assistant demande
le code affiché dans ce terminal. Les données de test vont dans
/tmp/boodle-dev (rien n'est touché ailleurs). Ctrl+C pour tout arrêter.
"""
import http.server
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
PUBLIC = RACINE / "public"
DATA = Path(os.environ.get("BOODLE_DEV_DATA", "/tmp/boodle-dev"))
PORT_API, PORT_WEB = 3999, 8080
CSP = ("default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
       "script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; "
       "frame-ancestors 'self'")


class Relais(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(PUBLIC), **k)

    def end_headers(self):
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def relayer(self):
        n = int(self.headers.get("Content-Length") or 0)
        corps = self.rfile.read(n) if n else None
        req = urllib.request.Request(f"http://127.0.0.1:{PORT_API}{self.path}",
                                     data=corps, method=self.command)
        for k in ("Content-Type", "Cookie", "Origin", "Host"):
            if self.headers.get(k):
                req.add_header(k, self.headers[k])
        try:
            rep = urllib.request.urlopen(req)
        except urllib.error.HTTPError as e:
            rep = e
        except urllib.error.URLError:
            self.send_error(502, "API pas encore prête")
            return
        donnees = rep.read()
        self.send_response(rep.status)
        for k, v in rep.headers.items():
            if k.lower() not in ("content-length", "connection", "server", "date"):
                self.send_header(k, v)
        self.send_header("Content-Length", str(len(donnees)))
        self.end_headers()
        self.wfile.write(donnees)

    def do_GET(self):
        if self.path.startswith("/api/"):
            return self.relayer()
        # Les fichiers commençant par un point ne sont jamais servis (comme en prod).
        if any(p.startswith(".") for p in self.path.split("?")[0].split("/") if p):
            return self.send_error(404)
        super().do_GET()

    def do_POST(self):
        self.relayer()

    def log_message(self, *a):
        pass


def main():
    DATA.mkdir(parents=True, exist_ok=True)
    if len(sys.argv) > 1:
        contenu = Path(sys.argv[1]).expanduser().resolve()
    else:
        contenu = DATA / "contenu"
        if not contenu.exists():
            shutil.copytree(RACINE / "exemple-contenu", contenu)
    env = dict(os.environ, BOODLE_DATA_DIR=str(DATA), BOODLE_CONTENT_DIR=str(contenu),
               BOODLE_PORT=str(PORT_API), BOODLE_COOKIE_SECURE="0")
    api = subprocess.Popen([sys.executable, str(RACINE / "server" / "app.py")], env=env)
    print(f"\n  Boodle (dev) : http://localhost:{PORT_WEB}\n  Fiches : {contenu}\n"
          f"  Données de test : {DATA}\n  Ctrl+C pour arrêter.\n", flush=True)
    try:
        http.server.ThreadingHTTPServer(("127.0.0.1", PORT_WEB), Relais).serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        api.terminate()
        api.wait()


if __name__ == "__main__":
    main()
