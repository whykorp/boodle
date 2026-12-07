#!/usr/bin/env python3
"""Synchro Pronote -> Boodle : emploi du temps et devoirs de la classe.

Lancé par boodle-pronote.timer. Lit chaque compte branché (pronote/comptes/<nom>/),
fusionne leurs emplois du temps (un compte par groupe : P1, P2, SISR…) et écrit
/var/lib/boodle/pronote/donnees.json, que l'API sert aux élèves connectés.
Ne récupère JAMAIS les notes, absences ou messages.

  sudo -u boodle /opt/boodle-pronote/bin/python /srv/boodle/pronote/synchro.py
  ... --demo   écrit des données fictives (pour tester sans compte Pronote)
"""

import datetime as dt
import json
import re
import sys

from commun import DONNEES, comptes, dossier_compte, ecrire_json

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


def maintenant():
    return dt.datetime.now().strftime("%Y-%m-%dT%H:%M")


# ------------------------------------------------------------ lecture d'un compte

def cours(lecons):
    """Une entrée par créneau : pour un même horaire, Pronote affiche celle au plus grand num."""
    garde = {}
    for l in lecons:
        cle = (l.start, l.end)
        if cle not in garde or (l.num or 0) > (garde[cle].num or 0):
            garde[cle] = l
    sortie = []
    for l in sorted(garde.values(), key=lambda x: x.start):
        groupes = l.group_names or ([l.group_name] if l.group_name else [])
        sortie.append({
            "debut": l.start.strftime("%Y-%m-%dT%H:%M"),
            "fin": l.end.strftime("%Y-%m-%dT%H:%M"),
            "matiere": texte(l.subject.name if l.subject else (l.memo or "Cours"), 80),
            "prof": texte(", ".join(l.teacher_names or ([l.teacher_name] if l.teacher_name else [])), 120),
            "salle": texte(", ".join(l.classrooms or ([l.classroom] if l.classroom else [])), 80),
            "groupes": sorted({texte(g, 40) for g in groupes if texte(g, 40)}),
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


def lire_compte(pronotepy, nom):
    """Renvoie (données, erreur). En cas d'erreur, données = dernières données valides du compte."""
    d = dossier_compte(nom)
    cache = d / "cache.json"

    def echec(msg):
        try:
            return json.loads(cache.read_text()), msg
        except (OSError, ValueError):
            return None, msg

    try:
        identifiants = json.loads((d / "identifiants.json").read_text())
    except (OSError, ValueError):
        return echec("identifiants illisibles : relance connexion.py --nom " + nom)
    try:
        client = pronotepy.Client.token_login(**identifiants)
    except Exception as e:  # noqa: BLE001
        return echec(f"connexion impossible ({type(e).__name__}) : relance connexion.py --nom {nom} si ça dure")
    # le jeton change à chaque connexion : on enregistre le nouveau tout de suite
    extra = {k: identifiants[k] for k in ("account_pin", "device_name") if identifiants.get(k)}
    ecrire_json(d / "identifiants.json", client.export_credentials() | extra)
    if not client.logged_in:
        return echec("Pronote a refusé le jeton : relance connexion.py --nom " + nom)
    try:
        auj = dt.date.today()
        data = {"maj": maintenant(),
                "edt": cours(client.lessons(auj, auj + dt.timedelta(days=JOURS_EDT))),
                "devoirs": devoirs(client.homework(auj, auj + dt.timedelta(days=JOURS_DEVOIRS)))}
    except Exception as e:  # noqa: BLE001
        return echec(f"lecture impossible ({type(e).__name__}: {str(e)[:120]})")
    ecrire_json(cache, data)
    return data, None


# ------------------------------------------------------------------ fusion

def fusionner(par_compte):
    """par_compte : {nom: {"edt": [...], "devoirs": [...]}}.
    Un même cours vu par plusieurs comptes n'apparaît qu'une fois. Les groupes vus par
    TOUS les comptes (ex. le nom de la classe) sont retirés : ce cours est pour tout le monde."""
    noms = list(par_compte)
    vus = {n: {g for c in par_compte[n]["edt"] for g in c["groupes"]} for n in noms}
    if len(noms) > 1:
        communs = set.intersection(*vus.values())
    else:   # un seul compte : un groupe présent sur 80 % des cours est celui de la classe
        tous = [g for n in noms for c in par_compte[n]["edt"] for g in c["groupes"]]
        total = sum(len(par_compte[n]["edt"]) for n in noms) or 1
        communs = {g for g in set(tous) if tous.count(g) >= 0.8 * total}
    propres = {n: vus[n] - communs for n in noms}

    edt = {}
    for n in noms:
        for c in par_compte[n]["edt"]:
            cle = (c["debut"], c["fin"], c["matiere"], c["prof"], c["salle"])
            g = set(c["groupes"]) - communs
            if cle in edt:
                edt[cle]["groupes"] = sorted(set(edt[cle]["groupes"]) | g)
            else:
                edt[cle] = dict(c, groupes=sorted(g))

    dev = {}
    for n in noms:
        for d in par_compte[n]["devoirs"]:
            cle = (d["date"], d["matiere"], d["texte"])
            dev.setdefault(cle, (dict(d), set()))[1].add(n)
    devoirs_sortie = []
    for d, sources in dev.values():
        # un devoir vu par tous les comptes est pour tout le monde ; sinon pour leurs groupes
        d["groupes"] = [] if len(sources) == len(noms) else sorted(set().union(*(propres[s] for s in sources)))
        devoirs_sortie.append(d)

    return {"edt": sorted(edt.values(), key=lambda c: (c["debut"], c["groupes"])),
            "devoirs": sorted(devoirs_sortie, key=lambda d: (d["date"], d["matiere"])),
            "groupes": sorted(set().union(*propres.values())) if noms else []}


# -------------------------------------------------------------------- démo

def demo():
    lundi = dt.date.today() - dt.timedelta(days=dt.date.today().weekday())
    plan = [("08:00", "10:00", "Bloc 1 - Réseau", "#3b82f6", "B204"), ("10:15", "12:15", "Mathématiques", "#ef4444", "A102"),
            ("13:30", "15:30", "CEJM", "#22c55e", "C003"), ("15:45", "17:45", "Anglais", "#a855f7", "A110")]
    comptes_demo = {}
    for nom, groupe in (("p1", "P1"), ("p2", "P2")):
        edt, dev = [], []
        for semaine in range(2):
            for j in range(5):
                jour = lundi + dt.timedelta(days=7 * semaine + j)
                for k, (d, f, m, c, s) in enumerate(plan[(j % 2):(j % 2) + 3]):
                    tp = k == 0 and j in (0, 2)   # le 1er cours du lundi et du mercredi est en demi-groupe
                    if tp and groupe == "P2":
                        d, f, s = "15:45", "17:45", "B205"
                    edt.append({"debut": f"{jour}T{d}", "fin": f"{jour}T{f}", "matiere": m, "prof": "M. Exemple",
                                "salle": s, "groupes": ["BTS SIO 1"] + ([groupe] if tp else []),
                                "statut": "Cours annulé" if (j, k) == (2, 1) else ("Changement de salle" if (j, k) == (3, 0) else ""),
                                "annule": (j, k) == (2, 1), "controle": (j, k) == (4, 2), "sortie": False, "couleur": c})
                if j in (1, 3):
                    dev.append({"date": str(jour), "matiere": plan[j % 4][2], "couleur": plan[j % 4][3],
                                "texte": "Exercices 3 et 4 page 52.\nRelire le cours sur les adresses IPv4."})
                if j == 0 and groupe == "P2":
                    dev.append({"date": str(jour + dt.timedelta(days=2)), "matiere": "Bloc 1 - Réseau", "couleur": "#3b82f6",
                                "texte": "Finir le TP Wireshark (groupe P2)."})
        comptes_demo[nom] = {"edt": edt, "devoirs": dev}
    ecrire_json(DONNEES, {"maj": maintenant(), "comptes": 2, "demo": True} | fusionner(comptes_demo))
    print(f"Données de démo écrites dans {DONNEES}")
    return 0


# -------------------------------------------------------------------- main

def main():
    if "--demo" in sys.argv:
        return demo()
    noms = comptes()
    if not noms:
        return ecrire_erreurs({"*": "aucun compte branché : lance pronote/connexion.py"})
    try:
        import pronotepy
    except ImportError:
        return ecrire_erreurs({"*": "pronotepy n'est pas installé (voir pronote/README.md)"})
    par_compte, erreurs = {}, {}
    for nom in noms:
        data, err = lire_compte(pronotepy, nom)
        if data:
            par_compte[nom] = data
        if err:
            erreurs[nom] = err
            print(f"[{nom}] erreur : {err}", file=sys.stderr)
    if not par_compte:
        return ecrire_erreurs(erreurs)
    sortie = {"maj": maintenant(), "comptes": len(noms)} | fusionner(par_compte)
    if erreurs:
        sortie["erreurs"] = erreurs
    ecrire_json(DONNEES, sortie)
    print(f"{len(par_compte)}/{len(noms)} compte(s) : {len(sortie['edt'])} cours, {len(sortie['devoirs'])} devoir(s), "
          f"groupes : {', '.join(sortie['groupes']) or 'aucun'}")
    return 1 if erreurs else 0


def ecrire_erreurs(erreurs):
    """Rien de neuf : garde les dernières données et note les erreurs (visibles par les admins)."""
    for k, v in erreurs.items():
        print(f"[{k}] erreur : {v}", file=sys.stderr)
    try:
        d = json.loads(DONNEES.read_text())
    except (OSError, ValueError):
        return 1   # jamais synchronisé : on n'active pas l'agenda sur le site pour rien
    d["erreurs"] = erreurs
    d["erreur_le"] = maintenant()
    ecrire_json(DONNEES, d)
    return 1


if __name__ == "__main__":
    sys.exit(main())
