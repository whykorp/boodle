#!/usr/bin/env python3
"""Gestion des comptes Boodle (en ligne de commande, sur le serveur).

  sudo -u boodle python3 /srv/boodle/server/manage.py ajouter alex "Alex Martin" --admin
  sudo -u boodle python3 /srv/boodle/server/manage.py liste
  sudo -u boodle python3 /srv/boodle/server/manage.py motdepasse alex
  sudo -u boodle python3 /srv/boodle/server/manage.py desactiver alex
  sudo -u boodle python3 /srv/boodle/server/manage.py activer alex
  sudo -u boodle python3 /srv/boodle/server/manage.py verifier
  sudo -u boodle python3 /srv/boodle/server/manage.py code     (code de l'assistant d'installation)

Le dossier de données vient de BOODLE_DATA_DIR (par défaut /var/lib/boodle).
"""

import argparse
import getpass
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import app  # noqa: E402


def demander_mdp():
    pw = getpass.getpass("Mot de passe (12 caractères min.) : ")
    if len(pw) < 12:
        sys.exit("Trop court.")
    if pw != getpass.getpass("Confirme : "):
        sys.exit("Les deux mots de passe sont différents.")
    return pw


def main():
    p = argparse.ArgumentParser(description="Comptes Boodle")
    sub = p.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("ajouter")
    a.add_argument("username")
    a.add_argument("nom")
    a.add_argument("--admin", action="store_true")
    sub.add_parser("liste")
    for c in ("motdepasse", "desactiver", "activer"):
        sub.add_parser(c).add_argument("username")
    sub.add_parser("verifier")
    sub.add_parser("code", help="affiche le code de l'assistant de premier lancement")
    args = p.parse_args()

    app.init_db()
    if args.cmd == "code":
        code = app.code_installation()
        print(code if code else "Boodle est déjà installé (au moins un compte existe).")
        return
    with app.db() as c:
        if args.cmd == "ajouter":
            u = args.username.lower()
            if not re.match(r"^[a-z0-9._-]{2,32}$", u):
                sys.exit("Identifiant : 2 à 32 caractères, minuscules, chiffres, . _ -")
            if c.execute("SELECT 1 FROM users WHERE username = ?", (u,)).fetchone():
                sys.exit("Ce compte existe déjà.")
            c.execute("INSERT INTO users (username, nom, role, pw_hash, cree_le) "
                      "VALUES (?, ?, ?, ?, ?)",
                      (u, args.nom, "admin" if args.admin else "lecteur",
                       app.hash_password(demander_mdp()), int(time.time())))
            print(f"Compte '{u}' créé.")
        elif args.cmd == "liste":
            for r in c.execute("SELECT username, nom, role, actif FROM users ORDER BY username"):
                print(f"{r['username']:<20} {r['nom']:<25} {r['role']:<8} "
                      f"{'actif' if r['actif'] else 'désactivé'}")
        elif args.cmd == "motdepasse":
            n = c.execute("UPDATE users SET pw_hash = ? WHERE username = ?",
                          (app.hash_password(demander_mdp()), args.username)).rowcount
            c.execute("DELETE FROM sessions WHERE user_id IN "
                      "(SELECT id FROM users WHERE username = ?)", (args.username,))
            c.execute("DELETE FROM pronote_perso WHERE user_id IN "
                      "(SELECT id FROM users WHERE username = ?)", (args.username,))
            print("Mot de passe changé, sessions fermées (Pronote personnel à reconnecter)." if n else "Compte inconnu.")
        elif args.cmd in ("desactiver", "activer"):
            n = c.execute("UPDATE users SET actif = ? WHERE username = ?",
                          (1 if args.cmd == "activer" else 0, args.username)).rowcount
            if args.cmd == "desactiver":
                c.execute("DELETE FROM sessions WHERE user_id IN "
                          "(SELECT id FROM users WHERE username = ?)", (args.username,))
            print("OK." if n else "Compte inconnu.")
        elif args.cmd == "verifier":
            app.CATALOGUE.rafraichir(force=True)
            print(f"{len(app.CATALOGUE.fiches)} fiche(s) valide(s).")
            for e in app.CATALOGUE.erreurs:
                print("ERREUR", e)


if __name__ == "__main__":
    main()
