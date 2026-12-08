#!/usr/bin/env python3
"""Pont entre l'API Boodle (sans dépendance) et pronotepy, pour les comptes PERSONNELS.

L'API lance ce script avec /opt/boodle-pronote/bin/python, envoie UNE requête JSON
sur l'entrée standard et lit UNE réponse JSON sur la sortie standard. Rien n'est
écrit sur le disque ici : l'API ne stocke que le jeton CHIFFRÉ.

Le jeton Pronote est chiffré en AES-256-GCM avec une clé dérivée du mot de passe
Boodle de l'élève (l'API la calcule à la connexion et la garde dans un cookie
HttpOnly). Sans ce mot de passe, ni l'admin ni le serveur ne peuvent le relire.

Opérations :
  {"op": "ent"}                                                   -> {"ent": [...]}
  {"op": "connecter", "cle", "url", "ent", "username", "password"} -> {"chiffre", "nom"}
  {"op": "lire", "cle", "chiffre", "jours": 14}                   -> {"chiffre", "edt", "devoirs", "notes"}
  {"op": "rechiffrer", "chiffre", "ancienne", "nouvelle"}         -> {"chiffre"}
Erreur : {"erreur": "message lisible"} (jamais le mot de passe).
"""

import base64
import datetime as dt
import json
import secrets
import sys

from synchro import cours, devoirs, texte  # mêmes formats que l'agenda commun


def _cle(b64):
    k = base64.b64decode(b64)
    if len(k) != 32:
        raise ValueError("clé invalide")
    return k


def chiffrer(cle, obj):
    from Crypto.Cipher import AES
    nonce = secrets.token_bytes(12)
    c = AES.new(_cle(cle), AES.MODE_GCM, nonce=nonce)
    ct, tag = c.encrypt_and_digest(json.dumps(obj).encode())
    return base64.b64encode(nonce + tag + ct).decode()


def dechiffrer(cle, b64):
    from Crypto.Cipher import AES
    brut = base64.b64decode(b64)
    c = AES.new(_cle(cle), AES.MODE_GCM, nonce=brut[:12])
    try:
        return json.loads(c.decrypt_and_verify(brut[28:], brut[12:28]))
    except ValueError:
        raise ValueError("jeton illisible (mot de passe Boodle changé ?) : reconnecte ton Pronote") from None


def notes(client):
    """Toutes les périodes : moyennes et notes par matière. Ne sort jamais du navigateur de l'élève."""
    sortie = []
    for p in client.periods:
        try:
            moyennes = {a.subject.name: a for a in p.averages}
            par_matiere = {}
            for g in p.grades:
                par_matiere.setdefault(g.subject.name, []).append(g)
        except Exception:  # noqa: BLE001  (période sans notes, ou fermée)
            continue
        matieres = []
        for nom in sorted(set(moyennes) | set(par_matiere)):
            a = moyennes.get(nom)
            matieres.append({
                "matiere": texte(nom, 80),
                "moyenne": texte(a.student, 10) if a else "",
                "classe": texte(a.class_average, 10) if a else "",
                "min": texte(a.min, 10) if a else "", "max": texte(a.max, 10) if a else "",
                "sur": texte(a.out_of, 10) if a else "20",
                "notes": [{"date": g.date.isoformat(), "note": texte(g.grade, 10), "sur": texte(g.out_of, 10),
                           "coef": texte(g.coefficient, 10), "classe": texte(g.average, 10),
                           "commentaire": texte(g.comment, 200), "bonus": bool(g.is_bonus),
                           "facultatif": bool(g.is_optionnal)}
                          for g in sorted(par_matiere.get(nom, []), key=lambda g: g.date, reverse=True)],
            })
        if not matieres:
            continue
        try:
            generale, classe = texte(p.overall_average, 10), texte(p.class_overall_average, 10)
        except Exception:  # noqa: BLE001
            generale, classe = "", ""
        sortie.append({"periode": texte(p.name, 60), "debut": p.start.date().isoformat(), "fin": p.end.date().isoformat(),
                       "generale": generale, "classe": classe, "matieres": matieres})
    return sortie


def traiter(req):
    op = req.get("op")
    if op == "rechiffrer":
        return {"chiffre": chiffrer(req["nouvelle"], dechiffrer(req["ancienne"], req["chiffre"]))}

    import pronotepy
    from pronotepy import ent as ent_module

    if op == "ent":
        return {"ent": sorted(n for n in dir(ent_module) if not n.startswith("_") and callable(getattr(ent_module, n)))}

    if op == "connecter":
        url = str(req.get("url", "")).strip()
        if not url.startswith("https://") or not url.endswith("eleve.html"):
            raise ValueError("l'adresse doit commencer par https:// et finir par eleve.html")
        nom_ent = str(req.get("ent") or "")
        ent = getattr(ent_module, nom_ent, None) if nom_ent else None
        if nom_ent and (nom_ent.startswith("_") or not callable(ent)):
            raise ValueError("ENT inconnu")
        try:
            client = pronotepy.Client(url, str(req.get("username", "")), str(req.get("password", "")), ent)
        except pronotepy.MFAError:
            raise ValueError("ton compte a la double authentification : désactive-la ou demande à l'admin") from None
        except Exception as e:  # noqa: BLE001
            raise ValueError(f"connexion refusée par Pronote ({type(e).__name__})") from None
        if not client.logged_in:
            raise ValueError("identifiant ou mot de passe Pronote incorrect")
        pin = "".join(secrets.choice("123456789") for _ in range(4))
        jeton = pronotepy.Client.qrcode_login(client.request_qr_code_data(pin), pin, "boodle-" + secrets.token_hex(8))
        return {"chiffre": chiffrer(req["cle"], jeton.export_credentials()), "nom": texte(jeton.info.name, 80)}

    if op == "lire":
        identifiants = dechiffrer(req["cle"], req["chiffre"])
        try:
            client = pronotepy.Client.token_login(**identifiants)
        except Exception as e:  # noqa: BLE001
            raise ValueError(f"Pronote refuse la connexion ({type(e).__name__}) : reconnecte ton Pronote si ça dure") from None
        nouveau = chiffrer(req["cle"], client.export_credentials())   # le jeton change à chaque connexion
        if not client.logged_in:
            return {"chiffre": nouveau, "erreur": "Pronote a refusé le jeton : reconnecte ton Pronote"}
        auj = dt.date.today()
        jours = max(1, min(28, int(req.get("jours", 14))))
        rep = {"chiffre": nouveau, "maj": dt.datetime.now().strftime("%Y-%m-%dT%H:%M")}
        for cle, f in (("edt", lambda: cours(client.lessons(auj, auj + dt.timedelta(days=jours)))),
                       ("devoirs", lambda: devoirs(client.homework(auj, auj + dt.timedelta(days=28)))),
                       ("notes", lambda: notes(client))):
            try:
                rep[cle] = f()
            except Exception as e:  # noqa: BLE001
                rep[cle] = []
                rep.setdefault("avertissements", []).append(f"{cle} : {type(e).__name__}")
        return rep

    raise ValueError("opération inconnue")


def main():
    try:
        req = json.loads(sys.stdin.read(64 * 1024))
        rep = traiter(req)
    except ValueError as e:
        rep = {"erreur": str(e)[:300]}
    except Exception as e:  # noqa: BLE001
        rep = {"erreur": f"erreur interne ({type(e).__name__})"}
    sys.stdout.write(json.dumps(rep, ensure_ascii=False))


if __name__ == "__main__":
    main()
