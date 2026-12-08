#!/usr/bin/env python3
"""Branche un compte Pronote à Boodle (une fois par compte, sur le serveur).

  sudo -u boodle /opt/boodle-pronote/bin/python /srv/boodle/pronote/connexion.py [--nom p2]

Plusieurs comptes (un par groupe : P1, P2, SISR…) peuvent être branchés : leurs
emplois du temps sont fusionnés et chaque élève coche ses groupes dans « Mon compte ».
--nom donne un nom court au compte (par défaut « principal »).

Ton mot de passe sert UNE fois à obtenir un jeton « appli mobile », puis il est
oublié : seul le jeton est gardé (dans /var/lib/boodle/pronote/identifiants.json,
lisible par l'utilisateur boodle seul). Il change à chaque synchro ; pour couper
l'accès, supprime ce fichier ou retire l'appareil « Boodle » dans Pronote.
"""

import getpass
import json
import secrets
import sys

import re

from commun import NOM_RE, comptes, dossier_compte, ecrire_json

try:
    import pronotepy
    from pronotepy import ent as ent_module
except ImportError:
    sys.exit("pronotepy n'est pas installé : lance-moi avec /opt/boodle-pronote/bin/python")


def liste_ent():
    return sorted(n for n in dir(ent_module) if not n.startswith("_") and callable(getattr(ent_module, n)))


def demander_mfa():
    print("  Ton compte a la double authentification (code PIN / appareil).")
    return {"device_name": input("  Nom de l'appareil à enregistrer [Boodle] : ").strip() or "Boodle",
            "account_pin": input("  Code PIN du compte (vide si aucun) : ").strip() or None}


def main():
    nom = "principal"
    if "--nom" in sys.argv:
        i = sys.argv.index("--nom")
        nom = sys.argv[i + 1] if i + 1 < len(sys.argv) else ""
    if not re.match(NOM_RE, nom):
        sys.exit("--nom : minuscules, chiffres et tirets, 20 caractères max (ex. p2, sisr)")
    deja = comptes()
    print(f"Connexion de Boodle à Pronote : compte « {nom} »")
    if deja:
        print("Comptes déjà branchés : " + ", ".join(deja))
    if nom in deja:
        print(f"  (le compte « {nom} » existe déjà : il sera remplacé)")
    print("Le jeton obtenu permet de LIRE ce compte Pronote : ne branche le compte d'un ami")
    print("qu'avec son accord. Boodle n'en garde que l'emploi du temps et les devoirs.\n")
    print("Deux façons de faire :")
    print("  1. QR code : dans Pronote (web), menu de ton profil > « Connexion appli mobile »,")
    print("     scanne le QR code avec ton téléphone et colle ici le texte obtenu (il commence par {).")
    print("  2. Identifiant + mot de passe (+ ENT si tu passes par celui de ton académie / ta région).\n")
    brut = input("Texte du QR code (laisse vide pour la méthode 2) : ").strip()
    mfa = {}
    if brut:
        try:
            qr = json.loads(brut)
            assert qr["url"]
        except Exception:
            sys.exit("Ce texte n'est pas un QR code Pronote valide.")
        pin = input("Code à 4 chiffres choisi en créant le QR code : ").strip()
    else:
        print("\nAdresse de ton Pronote, celle qui finit par eleve.html")
        print("(ex. https://0750000a.index-education.net/pronote/eleve.html)")
        url = input("Adresse : ").strip()
        if not url.endswith("eleve.html"):
            sys.exit("L'adresse doit finir par eleve.html (espace élève).")
        print("\nENT : laisse vide si tu te connectes directement sur Pronote.")
        print("Sinon, tape le nom de ton ENT parmi :")
        print("  " + ", ".join(liste_ent()))
        nom_ent = input("ENT : ").strip()
        ent = getattr(ent_module, nom_ent, None) if nom_ent else None
        if nom_ent and not callable(ent):
            sys.exit(f"ENT « {nom_ent} » inconnu.")
        utilisateur = input("Identifiant : ").strip()
        mdp = getpass.getpass("Mot de passe (non affiché, non enregistré) : ")
        try:
            client = pronotepy.Client(url, utilisateur, mdp, ent)
        except pronotepy.MFAError:
            mfa = demander_mfa()
            client = pronotepy.Client(url, utilisateur, mdp, ent, **mfa)
        except Exception as e:  # noqa: BLE001
            sys.exit(f"Connexion refusée : {e}")
        del mdp
        if not client.logged_in:
            sys.exit("Connexion refusée : identifiant ou mot de passe incorrect.")
        pin = "".join(secrets.choice("123456789") for _ in range(4))
        qr = client.request_qr_code_data(pin)

    uuid = "boodle-" + secrets.token_hex(8)
    try:
        client = pronotepy.Client.qrcode_login(qr, pin, uuid, **mfa)
    except pronotepy.MFAError:
        mfa = mfa or demander_mfa()
        client = pronotepy.Client.qrcode_login(qr, pin, uuid, **mfa)
    except Exception as e:  # noqa: BLE001
        sys.exit(f"Impossible d'obtenir le jeton : {e}")

    cible = dossier_compte(nom) / "identifiants.json"
    ecrire_json(cible, client.export_credentials() | {k: v for k, v in mfa.items() if v})
    print(f"\n✓ Compte « {nom} » connecté ({client.info.name}). Jeton enregistré dans {cible}")
    print("  Lance une première synchro : sudo systemctl start boodle-pronote")


if __name__ == "__main__":
    main()
