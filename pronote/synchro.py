#!/usr/bin/env python3
"""Synchro Pronote -> Boodle : emploi du temps et devoirs de la classe.

Lancé par boodle-pronote.timer. Écrit /var/lib/boodle/pronote/donnees.json,
que l'API sert aux élèves connectés. Ne récupère JAMAIS les notes, absences
ou messages : seulement ce qui est commun à la classe.

  sudo -u boodle /opt/boodle-pronote/bin/python /srv/boodle/pronote/synchro.py
  ... --demo   écrit des données fictives (pour tester sans compte Pronote)
"""

import datetime as dt
import json
import re
import sys

from commun import DONNEES, IDENTIFIANTS, ecrire_json

JOURS_EDT = 14
JOURS_DEVOIRS = 28
COULEUR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def texte(s, maxi):
    s = re.sub(r"<[^>]+>", " ", str(s or ""))
    s = re.sub(r"[ \t\r\f\v]+", " ", s)
    s = re.sub(r"\n\s*\n\s*\n+", "\n\n", s).strip()
    return s[:maxi]


def couleur(c):
    return c if isinstance(c, str) and COULEUR_RE.match(c) else None


def cours(lecons):
    """Une entrée par créneau : pour un même horaire, Pronote affiche celle au plus grand num."""
    garde = {}
    for l in lecons:
        cle = (l.start, l.end)
        if cle not in garde or (l.num or 0) > (garde[cle].num or 0):
            garde[cle] = l
    sortie = []
    for l in sorted(garde.values(), key=lambda x: x.start):
        sortie.append({
            "debut": l.start.strftime("%Y-%m-%dT%H:%M"),
            "fin": l.end.strftime("%Y-%m-%dT%H:%M"),
            "matiere": texte(l.subject.name if l.subject else (l.memo or "Cours"), 80),
            "prof": texte(", ".join(l.teacher_names or ([l.teacher_name] if l.teacher_name else [])), 120),
            "salle": texte(", ".join(l.classrooms or ([l.classroom] if l.classroom else [])), 80),
            "groupe": texte(", ".join(l.group_names or ([l.group_name] if l.group_name else [])), 80),
            "statut": texte(l.status, 60),
            "annule": bool(l.canceled),
            "controle": bool(getattr(l, "test", False)),
            "sortie": bool(l.outing),
            "couleur": couleur(l.background_color),
        })
    return sortie


def devoirs(liste):
    return [{
        "date": h.date.isoformat(),
        "matiere": texte(h.subject.name if h.subject else "", 80),
        "texte": texte(h.description, 3000),
        "couleur": couleur(h.background_color),
    } for h in sorted(liste, key=lambda h: (h.date, h.subject.name if h.subject else ""))]


def maintenant():
    return dt.datetime.now().strftime("%Y-%m-%dT%H:%M")


def noter_erreur(msg):
    """Garde les dernières données valides et note l'erreur (visible par les admins)."""
    try:
        d = json.loads(DONNEES.read_text())
    except (OSError, ValueError):
        d = {"maj": None, "edt": [], "devoirs": []}
    d["erreur"] = msg[:300]
    d["erreur_le"] = maintenant()
    ecrire_json(DONNEES, d)
    print("Erreur :", msg, file=sys.stderr)
    return 1


def demo():
    lundi = dt.date.today() - dt.timedelta(days=dt.date.today().weekday())
    edt, dev = [], []
    plan = [("08:00", "10:00", "Bloc 1 - Réseau", "#3b82f6", "B204"), ("10:15", "12:15", "Mathématiques", "#ef4444", "A102"),
            ("13:30", "15:30", "CEJM", "#22c55e", "C003"), ("15:45", "17:45", "Anglais", "#a855f7", "A110")]
    for semaine in range(2):
        for j in range(5):
            jour = lundi + dt.timedelta(days=7 * semaine + j)
            for k, (d, f, m, c, s) in enumerate(plan[(j % 2):(j % 2) + 3]):
                edt.append({"debut": f"{jour}T{d}", "fin": f"{jour}T{f}", "matiere": m, "prof": "M. Exemple",
                            "salle": s, "groupe": "", "statut": "Cours annulé" if (j, k) == (2, 1) else ("Changement de salle" if (j, k) == (3, 0) else ""),
                            "annule": (j, k) == (2, 1), "controle": (j, k) == (4, 2), "sortie": False, "couleur": c})
            if j in (1, 3):
                dev.append({"date": str(jour), "matiere": plan[j % 4][2], "texte": "Exercices 3 et 4 page 52.\nRelire le cours sur les adresses IPv4.",
                            "couleur": plan[j % 4][3]})
    ecrire_json(DONNEES, {"maj": maintenant(), "edt": edt, "devoirs": dev, "demo": True})
    print(f"Données de démo écrites dans {DONNEES}")
    return 0


def main():
    if "--demo" in sys.argv:
        return demo()
    try:
        import pronotepy
    except ImportError:
        return noter_erreur("pronotepy n'est pas installé (voir pronote/README.md)")
    try:
        identifiants = json.loads(IDENTIFIANTS.read_text())
    except (OSError, ValueError):
        return noter_erreur("pas encore connecté : lance pronote/connexion.py")
    try:
        client = pronotepy.Client.token_login(**identifiants)
    except Exception as e:  # noqa: BLE001
        return noter_erreur(f"connexion à Pronote impossible ({type(e).__name__}) : relance pronote/connexion.py si ça dure")
    # le jeton change à chaque connexion : on enregistre le nouveau tout de suite
    extra = {k: identifiants[k] for k in ("account_pin", "device_name") if identifiants.get(k)}
    ecrire_json(IDENTIFIANTS, client.export_credentials() | extra)
    if not client.logged_in:
        return noter_erreur("Pronote a refusé le jeton : relance pronote/connexion.py")
    try:
        auj = dt.date.today()
        edt = cours(client.lessons(auj, auj + dt.timedelta(days=JOURS_EDT)))
        dev = devoirs(client.homework(auj, auj + dt.timedelta(days=JOURS_DEVOIRS)))
    except Exception as e:  # noqa: BLE001
        return noter_erreur(f"lecture de Pronote impossible ({type(e).__name__}: {str(e)[:120]})")
    ecrire_json(DONNEES, {"maj": maintenant(), "edt": edt, "devoirs": dev})
    print(f"{len(edt)} cours, {len(dev)} devoir(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
