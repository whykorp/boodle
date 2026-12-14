#!/usr/bin/env python3
"""Boodle - API (bibliothèque standard Python uniquement).

Licence MIT. Variables d'environnement : BOODLE_* (ou SIO_*, ancien nom)."""

import hashlib
import hmac
import json
import logging
import os
import base64
import fcntl
import re
import secrets
import shutil
import subprocess
import sqlite3
import threading
import time
import unicodedata
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

VERSION = "2.0.0-beta"


def env(nom, defaut=None):
    """BOODLE_<nom>, ou SIO_<nom> pour les installations d'avant le renommage."""
    return os.environ.get("BOODLE_" + nom, os.environ.get("SIO_" + nom, defaut))


def _dossier_donnees():
    if env("DATA_DIR"):
        return Path(env("DATA_DIR"))
    if not Path("/var/lib/boodle").exists() and Path("/var/lib/sio").exists():
        return Path("/var/lib/sio")
    return Path("/var/lib/boodle")


HOST = env("HOST", "127.0.0.1")
PORT = int(env("PORT", "3000"))
DATA_DIR = _dossier_donnees()
CONTENT_DIR = Path(env("CONTENT_DIR", str(DATA_DIR / "contenu")))
COOKIE_SECURE = env("COOKIE_SECURE", "1") != "0"
SESSION_DAYS = 30
COOKIE_NAME = "sio_session"
MAX_BODY = 16 * 1024
MEDIA_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
               ".webp": "image/webp", ".gif": "image/gif"}
MAX_MEDIA = 2 * 1024 * 1024
DOC_TYPES = {".pdf": "application/pdf"}
MAX_DOC = 10 * 1024 * 1024
MAX_DOCS = 10
MAX_BODY_ADMIN = 4 * 1024 * 1024
GIT = shutil.which("git") or "/usr/bin/git"
GIT_LOCK = DATA_DIR / "git.lock"
MAGIC = {".png": [b"\x89PNG\r\n\x1a\n"], ".jpg": [b"\xff\xd8\xff"], ".jpeg": [b"\xff\xd8\xff"],
         ".gif": [b"GIF87a", b"GIF89a"], ".webp": [b"RIFF"], ".pdf": [b"%PDF-"]}

log = logging.getLogger("sio")

# ---------------------------------------------------------------- base

def db():
    conn = sqlite3.connect(DATA_DIR / "sio.db", timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with db() as c:
        c.executescript("""
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY,
            username TEXT UNIQUE NOT NULL,
            nom TEXT NOT NULL,
            role TEXT NOT NULL CHECK (role IN ('admin', 'lecteur')),
            pw_hash TEXT NOT NULL,
            actif INTEGER NOT NULL DEFAULT 1,
            cree_le INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            expire INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS pronote_perso (
            user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            sel TEXT NOT NULL,
            verif TEXT NOT NULL,
            chiffre TEXT NOT NULL,
            nom TEXT NOT NULL DEFAULT '',
            cree_le INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS demandes (
            id INTEGER PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            ts INTEGER NOT NULL,
            type TEXT NOT NULL CHECK (type IN ('ajout', 'correction', 'idee')),
            matiere TEXT NOT NULL,
            fiche_id TEXT,
            titre TEXT NOT NULL,
            texte TEXT NOT NULL,
            statut TEXT NOT NULL DEFAULT 'nouvelle'
                CHECK (statut IN ('nouvelle', 'acceptee', 'faite', 'refusee')),
            reponse TEXT NOT NULL DEFAULT '',
            maj INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS commentaires (
            id INTEGER PRIMARY KEY,
            fiche_id TEXT NOT NULL,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            ts INTEGER NOT NULL,
            texte TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_com_fiche ON commentaires(fiche_id, ts);
        CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS reactions (
            fiche_id TEXT NOT NULL,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            type TEXT NOT NULL CHECK (type IN ('utile', 'pas_clair')),
            PRIMARY KEY (fiche_id, user_id, type)
        );
        CREATE TABLE IF NOT EXISTS vues (fiche_id TEXT NOT NULL, jour TEXT NOT NULL, n INTEGER NOT NULL,
            PRIMARY KEY (fiche_id, jour));
        CREATE TABLE IF NOT EXISTS stats_questions (qcle TEXT PRIMARY KEY, fiche_id TEXT NOT NULL,
            question TEXT NOT NULL, ok INTEGER NOT NULL DEFAULT 0, ko INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS defis (
            semaine TEXT NOT NULL,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            score INTEGER NOT NULL, total INTEGER NOT NULL, duree INTEGER NOT NULL,
            reponses TEXT NOT NULL, ts INTEGER NOT NULL,
            PRIMARY KEY (semaine, user_id)
        );
        CREATE TABLE IF NOT EXISTS journal (
            id INTEGER PRIMARY KEY,
            ts INTEGER NOT NULL,
            auteur TEXT NOT NULL,
            action TEXT NOT NULL,
            cible TEXT NOT NULL
        );
        """)
        cols = [r["name"] for r in c.execute("PRAGMA table_info(users)")]
        if "derniere_connexion" not in cols:
            c.execute("ALTER TABLE users ADD COLUMN derniere_connexion INTEGER")
        if "pseudo" not in cols:
            c.execute("ALTER TABLE users ADD COLUMN pseudo TEXT")
            c.execute("ALTER TABLE users ADD COLUMN classement INTEGER NOT NULL DEFAULT 0")
        if "groupes" not in cols:
            c.execute("ALTER TABLE users ADD COLUMN groupes TEXT")


def hash_password(pw):
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt$16384$8$1${salt.hex()}${h.hex()}"


def check_password(pw, stored):
    try:
        _, n, r, p, salt, h = stored.split("$")
        calc = hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt), n=int(n),
                              r=int(r), p=int(p), dklen=32)
        return hmac.compare_digest(calc.hex(), h)
    except (ValueError, TypeError):
        return False


DUMMY_HASH = hash_password(secrets.token_hex(8))


def token_hash(tok):
    return hashlib.sha256(tok.encode()).hexdigest()

# ------------------------------------------------------- limite de débit

class RateLimit:
    def __init__(self):
        self.lock = threading.Lock()
        self.fails = {}

    def _clean(self, key, window):
        now = time.time()
        self.fails[key] = [t for t in self.fails.get(key, []) if now - t < window]
        return self.fails[key]

    def blocked(self, username):
        with self.lock:
            return (len(self._clean("u:" + username, 900)) >= 5
                    or len(self._clean("*", 60)) >= 30)

    def fail(self, username):
        with self.lock:
            now = time.time()
            self.fails.setdefault("u:" + username, []).append(now)
            self.fails.setdefault("*", []).append(now)


RATE = RateLimit()

# -------------------------------------------------------------- fiches

ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,79}$")
FILE_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,79}$")
GENRES = ("fiche", "quiz", "flashcards", "carte-mentale")
ENCADRES = {"astuce", "attention", "info", "note", "definition", "resume"}


class FicheInvalide(ValueError):
    pass


def _s(v, champ, maxi=20000, vide=False):
    if not isinstance(v, str) or (not vide and not v.strip()) or len(v) > maxi:
        raise FicheInvalide(f"champ '{champ}' invalide")
    return v


def _liste_s(v, champ, maxi=500, vide=False):
    if not isinstance(v, list) or len(v) > 200:
        raise FicheInvalide(f"champ '{champ}' invalide")
    return [_s(x, champ, maxi, vide) for x in v]


def valider_bloc(b, dossier):
    if not isinstance(b, dict):
        raise FicheInvalide("bloc invalide")
    t = b.get("type")
    out = {"type": t}
    if "hors_cours" in b:
        if not isinstance(b["hors_cours"], bool):
            raise FicheInvalide("hors_cours doit être true/false")
        out["hors_cours"] = b["hors_cours"]
    if "source" in b:
        out["source"] = _s(b["source"], "source", 300)
    if t == "titre":
        out["texte"] = _s(b.get("texte"), "titre", 200)
        niv = b.get("niveau", 2)
        if niv not in (2, 3):
            raise FicheInvalide("niveau de titre 2 ou 3")
        out["niveau"] = niv
    elif t == "paragraphe":
        out["texte"] = _s(b.get("texte"), "paragraphe")
    elif t == "liste":
        out["items"] = _liste_s(b.get("items"), "items", 2000)
        out["ordonnee"] = bool(b.get("ordonnee", False))
    elif t == "definition":
        out["terme"] = _s(b.get("terme"), "terme", 200)
        out["texte"] = _s(b.get("texte"), "definition")
    elif t == "encadre":
        style = b.get("style", "info")
        if style not in ENCADRES:
            raise FicheInvalide(f"style d'encadré inconnu : {style}")
        out["style"] = style
        out["titre"] = _s(b.get("titre", ""), "titre encadré", 200, vide=True)
        out["texte"] = _s(b.get("texte"), "encadré")
    elif t == "tableau":
        out["entetes"] = _liste_s(b.get("entetes"), "entetes", 200, vide=True)
        lignes = b.get("lignes")
        if not isinstance(lignes, list) or len(lignes) > 200:
            raise FicheInvalide("lignes invalides")
        out["lignes"] = [_liste_s(l, "ligne", 1000, vide=True) for l in lignes]
    elif t == "code":
        out["langage"] = _s(b.get("langage", ""), "langage", 30, vide=True)
        out["texte"] = _s(b.get("texte"), "code")
    elif t == "image":
        f = _s(b.get("fichier"), "fichier", 80)
        if not FILE_RE.match(f) or Path(f).suffix.lower() not in MEDIA_TYPES:
            raise FicheInvalide(f"nom d'image invalide : {f}")
        p = dossier / f
        if not p.is_file() or p.stat().st_size > MAX_MEDIA:
            raise FicheInvalide(f"image absente ou trop lourde : {f}")
        out["fichier"] = f
        out["alt"] = _s(b.get("alt"), "alt", 300)
        out["legende"] = _s(b.get("legende", ""), "legende", 300, vide=True)
    elif t == "pdf":
        f = _s(b.get("fichier"), "fichier", 80)
        if not FILE_RE.match(f) or Path(f).suffix.lower() not in DOC_TYPES:
            raise FicheInvalide(f"nom de PDF invalide : {f}")
        p = dossier / f
        if not p.is_file() or p.stat().st_size > MAX_DOC:
            raise FicheInvalide(f"PDF absent ou plus lourd que 10 Mo : {f}")
        with open(p, "rb") as fh:
            if not fh.read(5) == b"%PDF-":
                raise FicheInvalide(f"ce fichier n'est pas un vrai PDF : {f}")
        out["fichier"] = f
        out["titre"] = _s(b.get("titre"), "titre du PDF", 200)
        out["legende"] = _s(b.get("legende", ""), "legende", 300, vide=True)
        out["taille"] = p.stat().st_size
    elif t == "quiz":
        qs = b.get("questions")
        if not isinstance(qs, list) or not qs or len(qs) > 50:
            raise FicheInvalide("quiz invalide")
        out["questions"] = []
        for q in qs:
            if not isinstance(q, dict):
                raise FicheInvalide("question invalide")
            item = {"question": _s(q.get("question"), "question", 1000),
                    "reponse": _s(q.get("reponse"), "reponse", 3000)}
            if "choix" in q:
                item["choix"] = _liste_s(q["choix"], "choix", 300)
                if "bonne" in q:
                    if not isinstance(q["bonne"], int) or isinstance(q["bonne"], bool) \
                            or not 0 <= q["bonne"] < len(item["choix"]):
                        raise FicheInvalide("bonne : index (0 = premier choix) invalide")
                    item["bonne"] = q["bonne"]
            out["questions"].append(item)
    elif t == "flashcards":
        cartes = b.get("cartes")
        if not isinstance(cartes, list) or not cartes or len(cartes) > 100:
            raise FicheInvalide("flashcards invalides")
        out["titre"] = _s(b.get("titre", ""), "titre flashcards", 200, vide=True)
        out["cartes"] = []
        for k in cartes:
            if not isinstance(k, dict):
                raise FicheInvalide("carte invalide")
            out["cartes"].append({"recto": _s(k.get("recto"), "recto", 500),
                                  "verso": _s(k.get("verso"), "verso", 2000)})
    elif t == "carte_mentale":
        out["titre"] = _s(b.get("titre", ""), "titre carte", 200, vide=True)
        compteur = [0]
        out["racine"] = _noeud(b.get("racine"), 0, compteur)
    else:
        raise FicheInvalide(f"type de bloc inconnu : {t}")
    return out


def _noeud(n, profondeur, compteur):
    if not isinstance(n, dict) or profondeur > 5:
        raise FicheInvalide("carte mentale : nœud invalide ou trop profond (5 niveaux max)")
    compteur[0] += 1
    if compteur[0] > 150:
        raise FicheInvalide("carte mentale : 150 nœuds maximum")
    enfants = n.get("enfants", [])
    if not isinstance(enfants, list) or len(enfants) > 20:
        raise FicheInvalide("carte mentale : enfants invalides")
    return {"texte": _s(n.get("texte"), "nœud", 300),
            "enfants": [_noeud(e, profondeur + 1, compteur) for e in enfants]}


def _textes_noeud(n):
    return [n["texte"]] + [t for e in n["enfants"] for t in _textes_noeud(e)]


def valider_fiche(data, dossier):
    if not isinstance(data, dict):
        raise FicheInvalide("la fiche doit être un objet JSON")
    fid = _s(data.get("id"), "id", 80)
    if not ID_RE.match(fid):
        raise FicheInvalide("id : minuscules, chiffres et tirets")
    f = {"id": fid,
         "titre": _s(data.get("titre"), "titre", 200),
         "matiere": _s(data.get("matiere"), "matiere", 80),
         "prof": _s(data.get("prof", ""), "prof", 80, vide=True),
         "theme": _s(data.get("theme", ""), "theme", 120, vide=True),
         "chapitre": _s(data.get("chapitre", ""), "chapitre", 200, vide=True),
         "bloc": _s(data.get("bloc", ""), "bloc", 80, vide=True),
         "tags": _liste_s(data.get("tags", []), "tags", 40),
         "maj": _s(data.get("maj"), "maj", 10),
         "auteur": _s(data.get("auteur", ""), "auteur", 80, vide=True),
         "sources": _liste_s(data.get("sources", []), "sources", 300),
         "genre": data.get("genre", "fiche"),
         "lecon": _s(data.get("lecon", ""), "lecon", 80, vide=True)}
    if f["lecon"] and (not ID_RE.match(f["lecon"]) or f["lecon"] == fid):
        raise FicheInvalide("lecon : id de la leçon parente (minuscules, chiffres et tirets)")
    if f["genre"] not in GENRES:
        raise FicheInvalide("genre : fiche, quiz, flashcards ou carte-mentale")
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", f["maj"]):
        raise FicheInvalide("maj au format AAAA-MM-JJ")
    blocs = data.get("blocs")
    if not isinstance(blocs, list) or not blocs or len(blocs) > 500:
        raise FicheInvalide("blocs manquants")
    f["blocs"] = [valider_bloc(b, dossier) for b in blocs]
    return f


def normaliser(s):
    s = unicodedata.normalize("NFKD", s.lower())
    return "".join(c for c in s if not unicodedata.combining(c))


def textes_bloc(b):
    t = b["type"]
    if t == "liste":
        return " ".join(b["items"])
    if t == "tableau":
        return " ".join(b["entetes"] + [c for l in b["lignes"] for c in l])
    if t == "quiz":
        return " ".join(q["question"] + " " + q["reponse"] for q in b["questions"])
    if t == "image":
        return b["alt"] + " " + b["legende"]
    if t == "pdf":
        return b["titre"] + " " + b["legende"]
    if t == "flashcards":
        return b["titre"] + " " + " ".join(k["recto"] + " " + k["verso"] for k in b["cartes"])
    if t == "carte_mentale":
        return b["titre"] + " " + " ".join(_textes_noeud(b["racine"]))
    if t == "definition":
        return b["terme"] + " : " + b["texte"]
    return (b.get("titre", "") + " " + b.get("texte", "")).strip()


SUFFIXES_ENFANT = ("-quiz", "-flashcards", "-carte", "-exercices")


def rattacher_lecons(fiches):
    """Chaque fiche est soit une leçon, soit un enfant d'une leçon (quiz, flashcards, carte, exercices…).
    Le lien vient du champ « lecon » ; sans lui, un id <lecon>-quiz / -flashcards / -carte / -exercices
    est rattaché automatiquement si la leçon existe. Un seul niveau : la leçon d'un enfant ne peut pas
    être elle-même un enfant."""
    for f in fiches.values():
        parent = f["lecon"]
        if not parent:
            for suf in SUFFIXES_ENFANT:
                if f["id"].endswith(suf) and f["id"][: -len(suf)] in fiches:
                    parent = f["id"][: -len(suf)]
                    break
        if parent and parent not in fiches:
            log.warning("fiche %s : leçon %s introuvable, affichée comme leçon", f["id"], parent)
            parent = ""
        f["lecon"] = parent
    for f in fiches.values():
        if f["lecon"] and fiches[f["lecon"]]["lecon"]:
            log.warning("fiche %s : %s est déjà un enfant, rattachée à sa leçon", f["id"], f["lecon"])
            f["lecon"] = fiches[f["lecon"]]["lecon"]
    for f in fiches.values():
        f["enfants"] = sorted((g["id"] for g in fiches.values() if g["lecon"] == f["id"]),
                              key=lambda i: (GENRES.index(fiches[i]["genre"]), fiches[i]["titre"]))


class Catalogue:
    def __init__(self, racine):
        self.racine = racine
        self.lock = threading.Lock()
        self.signature = None
        self.verifie = 0
        self.fiches = {}
        self.dossiers = {}
        self.index = {}
        self.erreurs = []

    def _signature(self):
        sig = []
        base = self.racine / "fiches"
        if base.is_dir():
            for p in sorted(base.rglob("fiche.json")):
                st = p.stat()
                sig.append((str(p), st.st_mtime_ns, st.st_size))
        return tuple(sig)

    def rafraichir(self, force=False):
        with self.lock:
            if not force and time.time() - self.verifie < 15:
                return
            self.verifie = time.time()
            sig = self._signature()
            if sig == self.signature:
                return
            fiches, dossiers, index, erreurs = {}, {}, {}, []
            for chemin, _, _ in sig:
                p = Path(chemin)
                try:
                    data = json.loads(p.read_text(encoding="utf-8"))
                    f = valider_fiche(data, p.parent)
                    if f["id"] in fiches:
                        raise FicheInvalide(f"id en double : {f['id']}")
                except (OSError, ValueError) as e:
                    erreurs.append(f"{p.relative_to(self.racine)} : {e}")
                    continue
                fiches[f["id"]] = f
                dossiers[f["id"]] = p.parent
                index[f["id"]] = {
                    "titre": normaliser(f["titre"]),
                    "meta": normaliser(" ".join([f["matiere"], f["prof"], f["theme"], f["chapitre"],
                                                 f["bloc"]] + f["tags"])),
                    "defs": [(i, normaliser(b["terme"])) for i, b in enumerate(f["blocs"])
                             if b["type"] == "definition"],
                    "blocs": [(i, textes_bloc(b), normaliser(textes_bloc(b)))
                              for i, b in enumerate(f["blocs"])],
                }
            rattacher_lecons(fiches)
            ajouts = self._dates_ajout()
            for fid, d in dossiers.items():
                cle = str((d / "fiche.json").relative_to(self.racine))
                fiches[fid]["ajout"] = ajouts.get(cle) or int((d / "fiche.json").stat().st_mtime)
            self.fiches, self.dossiers, self.index = fiches, dossiers, index
            self.erreurs, self.signature = erreurs, sig
            for e in erreurs:
                log.warning("fiche ignorée : %s", e)
            log.info("%d fiche(s) chargée(s)", len(fiches))

    def _dates_ajout(self):
        """Date du commit qui a ajouté chaque fiche.json (le dossier des fiches est un dépôt git)."""
        try:
            r = subprocess.run([GIT, "-C", str(self.racine), "log", "--diff-filter=A", "--format=@%ct",
                                "--name-only", "--relative", "--", "fiches"],
                               capture_output=True, text=True, timeout=20)
        except (OSError, subprocess.SubprocessError):
            return {}
        dates, ts = {}, 0
        for ligne in r.stdout.splitlines():
            if ligne.startswith("@"):
                ts = int(ligne[1:] or 0)
            elif ligne.endswith("fiche.json") and ligne not in dates:  # du plus récent au plus ancien : on garde le dernier ajout
                dates[ligne] = ts
        return dates

    def liste(self):
        self.rafraichir()
        champs = ("id", "titre", "matiere", "prof", "theme", "chapitre", "bloc", "tags", "maj", "genre", "ajout", "lecon", "enfants")
        return [{k: f[k] for k in champs} for f in self.fiches.values()]

    def get(self, fid):
        self.rafraichir()
        return self.fiches.get(fid)

    def media(self, fid, nom):
        self.rafraichir()
        d = self.dossiers.get(fid)
        if d is None or not FILE_RE.match(nom):
            return None
        ext = Path(nom).suffix.lower()
        types = MEDIA_TYPES | DOC_TYPES
        if ext not in types:
            return None
        p = d / nom
        if not p.is_file() or p.resolve().parent != d.resolve():
            return None
        return p, types[ext]

    def recherche(self, q):
        """Résultats séparés : définitions (le terme cherché est défini), fiches (titre / infos), passages de cours."""
        self.rafraichir()
        mots = [m for m in normaliser(q).split() if len(m) >= 2 and m not in MOTS_VIDES][:8]
        vide = {"definitions": [], "fiches": [], "passages": [], "resultats": []}
        if not mots:
            return vide
        qn = " ".join(mots)
        definitions, fiches, passages = [], [], []
        for fid, ix in self.index.items():
            f = self.fiches[fid]
            info = {"id": fid, "titre": f["titre"], "matiere": f["matiere"], "prof": f["prof"],
                    "theme": f.get("theme", ""), "chapitre": f["chapitre"], "genre": f["genre"]}
            tout = ix["titre"] + " " + ix["meta"] + " " + " ".join(b[2] for b in ix["blocs"])
            if not all(m in tout for m in mots):
                continue
            # 1. définitions dont le TERME correspond
            defs_ok = set()
            for i, terme in ix["defs"]:
                if all(m in terme for m in mots):
                    b = f["blocs"][i]
                    score = 100 if terme.strip() == qn else 60 if terme.startswith(qn) else 30
                    definitions.append(info | {"bloc": i, "terme": b["terme"], "texte": b["texte"], "score": score})
                    defs_ok.add(i)
            # 2. la fiche elle-même (titre, matière, chapitre, étiquettes)
            entete = ix["titre"] + " " + ix["meta"]
            if all(m in entete for m in mots):
                fiches.append(info | {"score": sum(10 for m in mots if m in ix["titre"]) + 4})
            # 3. passages de cours : blocs qui contiennent les mots (hors définitions déjà listées)
            trouves = []
            for i, brut, nb in ix["blocs"]:
                if i in defs_ok or not brut or f["blocs"][i]["type"] == "titre":
                    continue
                n = sum(1 for m in mots if m in nb)
                if n:
                    trouves.append((n == len(mots), n, -i, i, brut, nb))
            trouves.sort(reverse=True)
            for complet, n, _, i, brut, nb in trouves[:2]:
                if not complet and len(mots) > 1 and trouves[0][0]:
                    continue
                b = f["blocs"][i]
                passages.append(info | {"bloc": i, "type": b["type"],
                                        "terme": b.get("terme", "") if b["type"] == "definition" else "",
                                        "titre_bloc": b.get("titre", "") if isinstance(b.get("titre"), str) else "",
                                        "extrait": _extrait(brut, nb, mots),
                                        "score": (20 if complet else 0) + n + sum(3 for m in mots if m in ix["titre"])})
        definitions.sort(key=lambda r: (-r["score"], r["terme"].lower()))
        fiches.sort(key=lambda r: (-r["score"], r["titre"]))
        passages.sort(key=lambda r: (-r["score"], r["titre"]))
        # ancien format (une ligne par fiche), gardé pour les clients qui l'utilisent encore
        vus, resultats = set(), []
        for r in definitions + fiches + passages:
            if r["id"] not in vus:
                vus.add(r["id"])
                resultats.append({"id": r["id"], "titre": r["titre"], "matiere": r["matiere"], "prof": r["prof"],
                                  "score": r["score"], "bloc": r.get("bloc"), "definition": "terme" in r and r in definitions,
                                  "extrait": r.get("extrait") or r.get("texte", "")[:200]})
        return {"definitions": definitions[:20], "fiches": fiches[:12], "passages": passages[:30], "resultats": resultats[:30]}

    def suggestions(self, q):
        """Auto-complétion : le dernier mot tapé est un début de mot."""
        self.rafraichir()
        mots = re.findall(r"[a-z0-9]+", normaliser(q))[:8]
        if not mots or (len(mots) == 1 and len(mots[0]) < 2):
            return {"definitions": [], "fiches": []}
        avant, debut = mots[:-1], mots[-1]
        qn = " ".join(mots)

        def correspond(texte):
            t = re.findall(r"[a-z0-9]+", texte)
            return all(m in t or any(x.startswith(m) for x in t) for m in avant) and any(x.startswith(debut) for x in t)

        defs, fiches, vus = [], [], set()
        for fid, ix in self.index.items():
            f = self.fiches[fid]
            for i, terme in ix["defs"]:
                if correspond(terme):
                    cle = re.sub(r"[^a-z0-9]+", " ", terme).strip()
                    if cle in vus:
                        continue
                    vus.add(cle)
                    b = f["blocs"][i]
                    texte = re.sub(r"\s+", " ", b["texte"]).strip()
                    defs.append({"id": fid, "bloc": i, "terme": b["terme"], "matiere": f["matiere"],
                                 "texte": texte[:140] + ("…" if len(texte) > 140 else ""),
                                 "rang": 0 if cle.startswith(qn) else 1})
            if correspond(ix["titre"] + " " + normaliser(f.get("chapitre", ""))):
                fiches.append({"id": fid, "titre": f["titre"], "matiere": f["matiere"], "genre": f["genre"],
                               "rang": 0 if re.sub(r"[^a-z0-9]+", " ", ix["titre"]).strip().startswith(qn) else 1})
        defs.sort(key=lambda r: (r["rang"], len(r["terme"]), r["terme"].lower()))
        fiches.sort(key=lambda r: (r["rang"], r["genre"] != "fiche", r["titre"]))
        return {"definitions": defs[:6], "fiches": fiches[:5]}


MOTS_VIDES = {"de", "du", "des", "la", "le", "les", "un", "une", "et", "en", "au", "aux", "par", "pour", "sur",
              "dans", "avec", "que", "qui", "quoi", "est", "ce", "c'est", "d'un", "d'une", "l'", "d'"}


def _extrait(brut, norm, mots):
    long_ = sorted((m for m in mots if m in norm), key=len, reverse=True)
    pos = norm.find(long_[0]) if long_ else 0
    if len(brut) != len(norm):
        pos = 0
    debut = max(0, pos - 60)
    s = brut[debut:debut + 200].strip()
    return ("…" if debut else "") + s + ("…" if debut + 200 < len(brut) else "")


# ---------------------------------------------------------------- admin

USERNAME_RE = re.compile(r"^[a-z0-9._-]{2,32}$")


class ErreurAdmin(ValueError):
    pass


JOURNAL_JOURS = 365  # durée de conservation du journal d'administration (RGPD : durée limitée)


def journaliser(c, auteur, action, cible):
    maintenant = int(time.time())
    c.execute("INSERT INTO journal (ts, auteur, action, cible) VALUES (?, ?, ?, ?)",
              (maintenant, auteur, action, cible))
    c.execute("DELETE FROM journal WHERE ts < ?", (maintenant - JOURNAL_JOURS * 86400,))


def verifier_mdp(pw):
    if not isinstance(pw, str) or not 12 <= len(pw) <= 256:
        raise ErreurAdmin("mot de passe : 12 caractères minimum")
    return pw


def generer_mdp():
    alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "-".join("".join(secrets.choice(alphabet) for _ in range(4)) for _ in range(4))


def comptes_liste():
    with db() as c:
        return [dict(r) for r in c.execute(
            "SELECT username, nom, role, actif, cree_le, derniere_connexion "
            "FROM users ORDER BY username")]


def compte_creer(admin, data):
    u = str(data.get("username", "")).strip().lower()
    nom = str(data.get("nom", "")).strip()[:80]
    role = data.get("role", "lecteur")
    if not USERNAME_RE.match(u):
        raise ErreurAdmin("identifiant : 2 à 32 caractères, minuscules, chiffres, . _ -")
    if not nom:
        raise ErreurAdmin("nom obligatoire")
    if role not in ("admin", "lecteur"):
        raise ErreurAdmin("rôle invalide")
    pw = data.get("password") or ""
    genere = not pw
    pw = generer_mdp() if genere else verifier_mdp(pw)
    with db() as c:
        if c.execute("SELECT 1 FROM users WHERE username = ?", (u,)).fetchone():
            raise ErreurAdmin("ce compte existe déjà")
        c.execute("INSERT INTO users (username, nom, role, pw_hash, cree_le) VALUES (?, ?, ?, ?, ?)",
                  (u, nom, role, hash_password(pw), int(time.time())))
        journaliser(c, admin["username"], "création compte", u)
    return {"ok": True, "mot_de_passe": pw if genere else None}


def compte_modifier(admin, u, data):
    with db() as c:
        row = c.execute("SELECT id, role, actif FROM users WHERE username = ?", (u,)).fetchone()
        if not row:
            raise ErreurAdmin("compte inconnu")
        soi = u == admin["username"]
        res = {"ok": True}
        if "nom" in data:
            nom = str(data["nom"]).strip()[:80]
            if not nom:
                raise ErreurAdmin("nom obligatoire")
            c.execute("UPDATE users SET nom = ? WHERE id = ?", (nom, row["id"]))
        if "role" in data:
            if data["role"] not in ("admin", "lecteur"):
                raise ErreurAdmin("rôle invalide")
            if soi and data["role"] != "admin":
                raise ErreurAdmin("tu ne peux pas retirer ton propre rôle admin")
            c.execute("UPDATE users SET role = ? WHERE id = ?", (data["role"], row["id"]))
        if "actif" in data:
            if soi and not data["actif"]:
                raise ErreurAdmin("tu ne peux pas désactiver ton propre compte")
            c.execute("UPDATE users SET actif = ? WHERE id = ?", (1 if data["actif"] else 0, row["id"]))
            if not data["actif"]:
                c.execute("DELETE FROM sessions WHERE user_id = ?", (row["id"],))
        if data.get("reinitialiser_mdp"):
            pw = data.get("password") or ""
            genere = not pw
            pw = generer_mdp() if genere else verifier_mdp(pw)
            c.execute("UPDATE users SET pw_hash = ? WHERE id = ?", (hash_password(pw), row["id"]))
            c.execute("DELETE FROM sessions WHERE user_id = ?", (row["id"],))
            c.execute("DELETE FROM pronote_perso WHERE user_id = ?", (row["id"],))  # jeton illisible sans l'ancien mot de passe
            res["mot_de_passe"] = pw if genere else None
        journaliser(c, admin["username"], "modification compte",
                    u + " " + ",".join(sorted(k for k in data if k != "password")))
    return res


def compte_supprimer(admin, u):
    if u == admin["username"]:
        raise ErreurAdmin("tu ne peux pas supprimer ton propre compte")
    with db() as c:
        n = c.execute("DELETE FROM users WHERE username = ?", (u,)).rowcount
        if not n:
            raise ErreurAdmin("compte inconnu")
        journaliser(c, admin["username"], "suppression compte", u)
    return {"ok": True}


def journal_liste():
    with db() as c:
        return [dict(r) for r in c.execute(
            "SELECT ts, auteur, action, cible FROM journal ORDER BY id DESC LIMIT 200")]


# -- fiches : écriture dans le dépôt git puis push vers GitHub

def git(*args, check=True):
    env = {"HOME": os.environ.get("HOME", str(DATA_DIR)), "PATH": "/usr/bin:/bin",
           "GIT_TERMINAL_PROMPT": "0", "LANG": "C.UTF-8"}
    r = subprocess.run([GIT, "-C", str(CONTENT_DIR), *args], capture_output=True,
                       text=True, timeout=90, env=env)
    if check and r.returncode != 0:
        log.error("git %s : %s", args[0], r.stderr.strip())
        raise ErreurAdmin(f"git {args[0]} a échoué : {r.stderr.strip()[-300:]}")
    return r


def slug(texte):
    s = normaliser(texte)
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s[:40] or "divers"


class Verrou:
    def __enter__(self):
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        self.f = open(GIT_LOCK, "a")
        fcntl.flock(self.f, fcntl.LOCK_EX)
        return self

    def __exit__(self, *exc):
        fcntl.flock(self.f, fcntl.LOCK_UN)
        self.f.close()


def publier(admin, message, modifier):
    """Synchronise, applique modifier() (qui renvoie les chemins touchés), commit, push."""
    if not (CONTENT_DIR / ".git").is_dir():
        raise ErreurAdmin("le dossier des fiches n'est pas un dépôt git")
    with Verrou():
        git("pull", "--ff-only", "--quiet")
        chemins = modifier()
        git("add", "-A", "--", *chemins)
        if git("diff", "--cached", "--quiet", check=False).returncode == 0:
            return {"ok": True, "commit": None, "info": "aucun changement"}
        git("-c", f"user.name={admin['nom']} (panel)", "-c",
            f"user.email={admin['username']}@sio.panel", "commit", "--quiet", "-m", message)
        if git("push", "--quiet", "origin", "HEAD:main", check=False).returncode != 0:
            git("pull", "--rebase", "--quiet", check=False)
            if git("push", "--quiet", "origin", "HEAD:main", check=False).returncode != 0:
                git("fetch", "--quiet", "origin")
                git("reset", "--hard", "--quiet", "origin/main")
                raise ErreurAdmin("envoi vers GitHub refusé (la clé du serveur a-t-elle "
                                  "le droit d'écriture ?). Modification annulée.")
        commit = git("rev-parse", "--short", "HEAD").stdout.strip()
    CATALOGUE.rafraichir(force=True)
    with db() as c:
        journaliser(c, admin["username"], message, commit)
    return {"ok": True, "commit": commit}


def dossier_fiche(fid, matiere=None):
    CATALOGUE.rafraichir(force=True)
    d = CATALOGUE.dossiers.get(fid)
    if d is None:
        for p in (CONTENT_DIR / "fiches").rglob("fiche.json") if (CONTENT_DIR / "fiches").is_dir() else []:
            if p.parent.name == fid:
                d = p.parent
                break
    if d is None and matiere is not None:
        d = CONTENT_DIR / "fiches" / slug(matiere) / fid
    return d


def fiche_source(fid):
    d = dossier_fiche(fid)
    if d is None or not (d / "fiche.json").is_file():
        raise ErreurAdmin("fiche introuvable")
    images = sorted(p.name for p in d.iterdir() if p.suffix.lower() in MEDIA_TYPES or p.suffix.lower() in DOC_TYPES)
    return {"source": (d / "fiche.json").read_text(encoding="utf-8"), "images": images,
            "chemin": str(d.relative_to(CONTENT_DIR))}


def fiche_valider(data):
    if not isinstance(data, dict):
        raise ErreurAdmin("fiche manquante")
    fid = data.get("id")
    if not isinstance(fid, str) or not ID_RE.match(fid):
        raise ErreurAdmin("id : minuscules, chiffres et tirets")
    d = dossier_fiche(fid, str(data.get("matiere", "")))
    try:
        return valider_fiche(data, d), d
    except FicheInvalide as e:
        raise ErreurAdmin(str(e))


def fiche_enregistrer(admin, data, nouvelle):
    fiche = data.get("fiche")
    if isinstance(fiche, dict) and nouvelle and fiche.get("id") in CATALOGUE.fiches:
        raise ErreurAdmin("une fiche avec cet id existe déjà")
    if isinstance(fiche, dict):
        fiche["maj"] = time.strftime("%Y-%m-%d")
    propre, d = fiche_valider(fiche)
    if not propre.get("lecon"):
        propre.pop("lecon", None)
    texte = json.dumps(propre, ensure_ascii=False, indent=2) + "\n"

    def modifier():
        d.mkdir(parents=True, exist_ok=True)
        (d / "fiche.json").write_text(texte, encoding="utf-8")
        return [str(d.relative_to(CONTENT_DIR))]
    msg = str(data.get("message") or "").strip()[:200]
    return publier(admin, f"Fiche : {propre['titre']}" + (f" ({msg})" if msg else ""), modifier)


def fiche_supprimer(admin, fid):
    d = dossier_fiche(fid)
    if d is None or not d.is_dir():
        raise ErreurAdmin("fiche introuvable")

    def modifier():
        shutil.rmtree(d)
        return [str(d.relative_to(CONTENT_DIR))]
    return publier(admin, f"Suppression de la fiche {fid}", modifier)


def image_ajouter(admin, fid, data):
    d = dossier_fiche(fid)
    if d is None or not (d / "fiche.json").is_file():
        raise ErreurAdmin("enregistre la fiche avant d'ajouter des images")
    nom = str(data.get("nom", "")).strip().lower()
    nom = re.sub(r"[^a-z0-9._-]+", "-", nom).strip("-.")
    ext = Path(nom).suffix.lower()
    est_pdf = ext in DOC_TYPES
    if not FILE_RE.match(nom) or (ext not in MEDIA_TYPES and not est_pdf):
        raise ErreurAdmin("fichier : png, jpg, webp, gif ou pdf")
    try:
        contenu = base64.b64decode(str(data.get("data", "")), validate=True)
    except ValueError:
        raise ErreurAdmin("image illisible")
    if not contenu or len(contenu) > (MAX_DOC if est_pdf else MAX_MEDIA):
        raise ErreurAdmin("PDF vide ou plus lourd que 10 Mo" if est_pdf else "image vide ou plus lourde que 2 Mo")
    if not any(contenu.startswith(m) for m in MAGIC[ext]):
        raise ErreurAdmin("le contenu ne correspond pas à l'extension")
    if ext == ".webp" and contenu[8:12] != b"WEBP":
        raise ErreurAdmin("le contenu ne correspond pas à l'extension")
    famille = DOC_TYPES if est_pdf else MEDIA_TYPES
    existantes = [p for p in d.iterdir() if p.suffix.lower() in famille and p.name != nom]
    if len(existantes) >= (MAX_DOCS if est_pdf else 8):
        raise ErreurAdmin(f"{MAX_DOCS} PDF maximum par fiche" if est_pdf else "8 images maximum par fiche")

    def modifier():
        (d / nom).write_bytes(contenu)
        return [str((d / nom).relative_to(CONTENT_DIR))]
    res = publier(admin, f"{'PDF' if est_pdf else 'Image'} {nom} pour {fid}", modifier)
    res["nom"] = nom
    return res


def image_supprimer(admin, fid, data):
    d = dossier_fiche(fid)
    nom = str(data.get("nom", ""))
    if d is None or not FILE_RE.match(nom) or not (d / nom).is_file():
        raise ErreurAdmin("image introuvable")
    utilisee = any(b.get("fichier") == nom for b in CATALOGUE.fiches.get(fid, {}).get("blocs", []))
    if utilisee:
        raise ErreurAdmin("image encore utilisée dans la fiche : retire d'abord le bloc")

    def modifier():
        (d / nom).unlink()
        return [str((d / nom).relative_to(CONTENT_DIR))]
    return publier(admin, f"Suppression image {nom} de {fid}", modifier)


# ---------------------------------------------------------------- demandes & commentaires

TYPES_DEMANDE = ("ajout", "correction", "idee")
STATUTS = ("nouvelle", "acceptee", "faite", "refusee")


def _texte(v, champ, maxi):
    if not isinstance(v, str):
        raise ErreurAdmin(f"{champ} manquant")
    v = v.replace("\r\n", "\n").strip()
    v = "".join(c for c in v if c == "\n" or c == "\t" or ord(c) >= 32)
    if not v:
        raise ErreurAdmin(f"{champ} vide")
    if len(v) > maxi:
        raise ErreurAdmin(f"{champ} : {maxi} caractères maximum")
    return v


def _limite(c, table, user_id, fenetre, maxi, quoi):
    n = c.execute(f"SELECT COUNT(*) FROM {table} WHERE user_id = ? AND ts > ?",
                  (user_id, int(time.time()) - fenetre)).fetchone()[0]
    if n >= maxi:
        raise ErreurAdmin(f"trop de {quoi} d'un coup, réessaie plus tard")


def demande_creer(user, data):
    t = data.get("type")
    if t not in TYPES_DEMANDE:
        raise ErreurAdmin("type : ajout, correction ou idee")
    fid = data.get("fiche_id") or None
    if fid is not None and (not isinstance(fid, str) or fid not in CATALOGUE.fiches):
        raise ErreurAdmin("fiche inconnue")
    if t == "correction" and not fid:
        raise ErreurAdmin("choisis la fiche à corriger")
    matiere = _texte(data.get("matiere") or (CATALOGUE.fiches[fid]["matiere"] if fid else ""), "matière", 80)
    titre = _texte(data.get("titre"), "titre", 150)
    texte = _texte(data.get("texte"), "description", 3000)
    now = int(time.time())
    with db() as c:
        _limite(c, "demandes", user["id"], 86400, 10, "demandes")
        c.execute("INSERT INTO demandes (user_id, ts, type, matiere, fiche_id, titre, texte, maj) "
                  "VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (user["id"], now, t, matiere, fid, titre, texte, now))
    return {"ok": True}


def demandes_liste(user=None):
    sql = ("SELECT d.id, d.ts, d.type, d.matiere, d.fiche_id, d.titre, d.texte, d.statut, d.reponse, d.maj, "
           "u.nom AS auteur FROM demandes d JOIN users u ON u.id = d.user_id ")
    with db() as c:
        if user is None:
            rows = c.execute(sql + "ORDER BY (d.statut = 'nouvelle') DESC, d.ts DESC LIMIT 300")
        else:
            rows = c.execute(sql + "WHERE d.user_id = ? ORDER BY d.ts DESC LIMIT 100", (user["id"],))
        return [dict(r) for r in rows]


def demande_traiter(admin, did, data):
    statut = data.get("statut")
    if statut not in STATUTS:
        raise ErreurAdmin("statut invalide")
    reponse = data.get("reponse", "")
    reponse = _texte(reponse, "réponse", 1000) if str(reponse).strip() else ""
    with db() as c:
        n = c.execute("UPDATE demandes SET statut = ?, reponse = ?, maj = ? WHERE id = ?",
                      (statut, reponse, int(time.time()), did)).rowcount
        if not n:
            raise ErreurAdmin("demande introuvable")
        journaliser(c, admin["username"], "demande " + statut, str(did))
    return {"ok": True}


def commentaires_liste(user, fid):
    with db() as c:
        return [{k: r[k] for k in ("id", "ts", "texte", "auteur")} | {"mien": r["user_id"] == user["id"]} for r in c.execute(
            "SELECT k.id, k.ts, k.texte, k.user_id, u.nom AS auteur FROM commentaires k "
            "JOIN users u ON u.id = k.user_id WHERE k.fiche_id = ? ORDER BY k.ts LIMIT 500", (fid,))]


def commentaire_ajouter(user, fid, data):
    if fid not in CATALOGUE.fiches:
        raise ErreurAdmin("fiche inconnue")
    texte = _texte(data.get("texte"), "commentaire", 1000)
    with db() as c:
        _limite(c, "commentaires", user["id"], 3600, 20, "commentaires")
        c.execute("INSERT INTO commentaires (fiche_id, user_id, ts, texte) VALUES (?, ?, ?, ?)",
                  (fid, user["id"], int(time.time()), texte))
    return {"ok": True}


def commentaire_supprimer(user, cid):
    with db() as c:
        row = c.execute("SELECT user_id, fiche_id FROM commentaires WHERE id = ?", (cid,)).fetchone()
        if not row:
            raise ErreurAdmin("commentaire introuvable")
        if row["user_id"] != user["id"] and user["role"] != "admin":
            raise ErreurAdmin("tu ne peux supprimer que tes commentaires")
        c.execute("DELETE FROM commentaires WHERE id = ?", (cid,))
        if row["user_id"] != user["id"]:
            journaliser(c, user["username"], "suppression commentaire", f"{row['fiche_id']} #{cid}")
    return {"ok": True}


def commentaires_recents():
    with db() as c:
        return [dict(r) for r in c.execute(
            "SELECT k.id, k.ts, k.texte, k.fiche_id, u.nom AS auteur FROM commentaires k "
            "JOIN users u ON u.id = k.user_id ORDER BY k.ts DESC LIMIT 100")]


# ---------------------------------------------------------------- examen & révision

def questions_examen(matiere, n):
    CATALOGUE.rafraichir()
    pool = []
    for f in CATALOGUE.fiches.values():
        if matiere and f["matiere"] != matiere:
            continue
        for b in f["blocs"]:
            if b["type"] == "quiz":
                for q in b["questions"]:
                    if q.get("choix"):
                        pool.append(q | {"fiche_id": f["id"], "fiche_titre": f["titre"]})
    rnd = secrets.SystemRandom()
    rnd.shuffle(pool)
    return pool[:n], len(pool)


def toutes_cartes(matiere):
    CATALOGUE.rafraichir()
    out = []
    for f in CATALOGUE.fiches.values():
        if matiere and f["matiere"] != matiere:
            continue
        for i, b in enumerate(f["blocs"]):
            if b["type"] == "flashcards":
                for k in b["cartes"]:
                    cle = hashlib.sha1((f["id"] + "|" + k["recto"]).encode()).hexdigest()[:16]
                    out.append({"cle": cle, "recto": k["recto"], "verso": k["verso"], "fiche_id": f["id"],
                                "fiche_titre": f["titre"], "matiere": f["matiere"]})
    return out[:3000]


# ---------------------------------------------------------------- réglages, réactions, stats, défi

def _norm_mots(s):
    return re.sub(r"[^a-z0-9]+", " ", normaliser(s or "")).strip()


def bonne_reponse(q):
    """Même logique que l'interface : index du bon choix, ou None si indéterminable."""
    ch = q.get("choix")
    if not ch:
        return None
    b = q.get("bonne")
    if isinstance(b, int) and not isinstance(b, bool) and 0 <= b < len(ch):
        return b
    r = _norm_mots(q["reponse"])
    cn = [_norm_mots(c) for c in ch]
    for i, c in enumerate(cn):
        if c == r:
            return i
    debut = sorted(((len(c), i) for i, c in enumerate(cn) if c and r.startswith(c)), reverse=True)
    if debut:
        return debut[0][1]
    motsr = {w for w in r.split() if len(w) > 1}
    scores = []
    for i, c in enumerate(cn):
        mots = [w for w in c.split() if len(w) > 1]
        scores.append((sum(1 for w in mots if w in motsr) / len(mots) if mots else 0, i))
    scores.sort(reverse=True)
    if scores[0][0] >= 0.5 and (len(scores) < 2 or scores[0][0] - scores[1][0] >= 0.2):
        return scores[0][1]
    return None


def qcle(fid, question):
    return hashlib.sha1((fid + "|" + question).encode()).hexdigest()[:16]


NIVEAUX_ANNONCE = ("info", "attention", "astuce", "note")
RE_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _reglage_json(d, cle, defaut):
    try:
        v = json.loads(d.get(cle, ""))
        return v if isinstance(v, type(defaut)) else defaut
    except ValueError:
        return defaut


CONFIG_DEFAUT = {"nom": "Boodle", "groupe": "Bloc", "groupes": "Blocs"}


def config_site():
    with db() as c:
        d = {r["cle"][5:]: r["valeur"] for r in c.execute("SELECT cle, valeur FROM reglages WHERE cle LIKE 'site_%'")}
    return {k: d.get(k) or v for k, v in CONFIG_DEFAUT.items()} | {"version": VERSION}


def _config_propre(data):
    propre = {}
    for k, n in (("nom", 60), ("groupe", 30), ("groupes", 30)):
        v = re.sub(r"\s+", " ", str(data.get(k, ""))).strip()
        if not v or len(v) > n:
            raise ErreurAdmin(f"{k} : entre 1 et {n} caractères")
        propre[k] = v
    return propre


def _config_sauver(c, propre):
    for k, v in propre.items():
        c.execute("INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", ("site_" + k, v))


def config_ecrire(admin, data):
    propre = _config_propre(data)
    with db() as c:
        _config_sauver(c, propre)
        journaliser(c, admin["username"], "réglages", "nom du site : " + propre["nom"])
    return {"ok": True}


# ---------- mentions légales, confidentialité, licence
LEGAL_CHAMPS = {  # clé: (longueur max, valeur par défaut)
    "editeur": (200, ""),
    "contact": (200, ""),
    "hebergeur": (200, ""),
    "hebergeur_adresse": (300, ""),
    "hebergeur_contact": (200, ""),
    "licence_fiches": (2000, "Les fiches sont réservées aux membres de ce site. Elles s'appuient sur les cours des enseignants, "
                              "qui restent propriétaires de leurs supports : pas de copie ni de diffusion en dehors du site sans leur accord."),
    "journaux_serveur": (500, ""),
    "sauvegardes": (500, ""),
    "complement_mentions": (4000, ""),
    "complement_confidentialite": (4000, ""),
}


def legal_lire():
    with db() as c:
        r = c.execute("SELECT valeur FROM reglages WHERE cle = 'legal'").fetchone()
    try:
        d = json.loads(r["valeur"]) if r else {}
    except ValueError:
        d = {}
    res = {k: d.get(k, defaut) if isinstance(d.get(k, defaut), str) else defaut for k, (_, defaut) in LEGAL_CHAMPS.items()}
    res["maj"] = d.get("maj", "") if isinstance(d.get("maj"), str) else ""
    # faits techniques, pour que la politique de confidentialité décrive ce que fait vraiment cette installation
    res["faits"] = {"session_jours": SESSION_DAYS, "journal_jours": JOURNAL_JOURS, "cookie_session": COOKIE_NAME, "cookie_cle": COOKIE_CLE,
                    "pronote_perso": pronote_perso_dispo(), "pronote_classe": PRONOTE_FICHIER.exists(),
                    "version": VERSION}
    return res


def legal_ecrire(admin, data):
    if not isinstance(data, dict):
        raise ErreurAdmin("données invalides")
    propre = {k: _txt_regl(data.get(k), n, k.replace("_", " ").capitalize()) for k, (n, _) in LEGAL_CHAMPS.items()}
    propre["maj"] = time.strftime("%Y-%m-%d")
    with db() as c:
        c.execute("INSERT INTO reglages (cle, valeur) VALUES ('legal', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur",
                  (json.dumps(propre, ensure_ascii=False),))
        journaliser(c, admin["username"], "réglages", "mentions légales / confidentialité")
    return {"ok": True}


def moi_export(user):
    """Toutes les données liées au compte (droit d'accès et à la portabilité, RGPD art. 15 et 20)."""
    uid = user["id"]
    with db() as c:
        u = dict(c.execute("SELECT username, nom, role, actif, cree_le, derniere_connexion, pseudo, classement, groupes "
                           "FROM users WHERE id = ?", (uid,)).fetchone())
        lignes = lambda q: [dict(r) for r in c.execute(q, (uid,))]
        res = {
            "exporte_le": time.strftime("%Y-%m-%dT%H:%M:%S"),
            "site": config_site()["nom"],
            "compte": u,
            "sessions_ouvertes": c.execute("SELECT COUNT(*) FROM sessions WHERE user_id = ?", (uid,)).fetchone()[0],
            "demandes": lignes("SELECT ts, type, matiere, fiche_id, titre, texte, statut, reponse, maj FROM demandes WHERE user_id = ?"),
            "commentaires": lignes("SELECT ts, fiche_id, texte FROM commentaires WHERE user_id = ?"),
            "reactions": lignes("SELECT fiche_id, type FROM reactions WHERE user_id = ?"),
            "defis": lignes("SELECT semaine, score, total, duree, reponses, ts FROM defis WHERE user_id = ?"),
            "pronote": [{"nom": r["nom"], "connecte_le": r["cree_le"], "jeton": "chiffré, illisible sans ton mot de passe"}
                        for r in c.execute("SELECT nom, cree_le FROM pronote_perso WHERE user_id = ?", (uid,))],
            "journal_admin": lignes("SELECT ts, action, cible FROM journal WHERE auteur = (SELECT username FROM users WHERE id = ?)"),
            "note": "Les favoris, scores, révisions et le thème sont gardés dans ton navigateur (stockage local), pas sur le serveur.",
        }
    return res


def moi_supprimer(user, data):
    """Suppression du compte par l'élève lui-même (droit à l'effacement, RGPD art. 17)."""
    with db() as c:
        row = c.execute("SELECT pw_hash, role FROM users WHERE id = ?", (user["id"],)).fetchone()
        if not check_password(str(data.get("password", ""))[:256], row["pw_hash"]):
            raise ErreurAdmin("mot de passe incorrect")
        if row["role"] == "admin" and c.execute("SELECT COUNT(*) FROM users WHERE role = 'admin' AND actif = 1").fetchone()[0] <= 1:
            raise ErreurAdmin("tu es le seul admin : nomme un autre admin avant de supprimer ton compte")
        c.execute("DELETE FROM users WHERE id = ?", (user["id"],))  # sessions, demandes, commentaires, réactions, défis, Pronote : ON DELETE CASCADE
        c.execute("DELETE FROM journal WHERE auteur = ?", (user["username"],))
        journaliser(c, "(compte supprimé)", "suppression compte", "par l'utilisateur lui-même")
    _perso_cache.pop(user["id"], None)
    return {"ok": True}


# ------------------------------------------------ Pronote (module facultatif)

PRONOTE_FICHIER = DATA_DIR / "pronote" / "donnees.json"
_pronote_cache = {"mtime": None, "data": None}


def pronote_lire(user):
    """EDT et devoirs écrits par pronote/synchro.py. {"actif": False} si le module n'est pas branché."""
    try:
        mtime = PRONOTE_FICHIER.stat().st_mtime
    except OSError:
        return {"actif": False}
    if _pronote_cache["mtime"] != mtime:
        try:
            _pronote_cache["data"] = json.loads(PRONOTE_FICHIER.read_text())
        except (OSError, ValueError):
            return {"actif": False}
        _pronote_cache["mtime"] = mtime
    d = _pronote_cache["data"]
    with db() as c:
        r = c.execute("SELECT groupes FROM users WHERE id = ?", (user["id"],)).fetchone()
    try:
        mes = [g for g in json.loads(r["groupes"] or "[]") if isinstance(g, str)]
    except ValueError:
        mes = []
    rep = {"actif": True, "maj": d.get("maj"), "edt": d.get("edt") or [], "devoirs": d.get("devoirs") or [],
           "groupes": d.get("groupes") or [], "mes_groupes": mes, "demo": bool(d.get("demo"))}
    erreurs = d.get("erreurs") or ({"*": d["erreur"]} if d.get("erreur") else {})
    if user["role"] == "admin" and erreurs:
        rep["erreurs"], rep["erreur_le"] = erreurs, d.get("erreur_le")
    return rep


def groupes_modifier(user, data):
    g = data.get("groupes")
    if not isinstance(g, list) or len(g) > 20 or not all(isinstance(x, str) and 0 < len(x) <= 40 for x in g):
        raise ErreurAdmin("groupes invalides")
    with db() as c:
        c.execute("UPDATE users SET groupes = ? WHERE id = ?", (json.dumps(sorted(set(g)), ensure_ascii=False), user["id"]))
    return {"ok": True}


# ------------------------------------- Pronote personnel (chaque élève son compte)
# Le jeton Pronote de l'élève est chiffré (AES-GCM, dans pronote/worker.py) avec une clé
# dérivée de SON mot de passe Boodle. La clé n'existe que dans un cookie HttpOnly de
# l'élève : sans lui, ni l'admin ni le serveur ne peuvent relire le jeton. Les notes ne
# sont jamais écrites sur le disque (cache mémoire de 10 minutes).

PRONOTE_PY = Path(env("PRONOTE_PYTHON", "/opt/boodle-pronote/bin/python"))
PRONOTE_WORKER = Path(__file__).resolve().parent.parent / "pronote" / "worker.py"
COOKIE_CLE = "boodle_pk"
PERSO_CACHE_S = 600
_perso_cache = {}
_perso_verrous = {}
_perso_verrou_global = threading.Lock()
_perso_places = threading.Semaphore(2)   # 2 connexions Pronote en même temps maximum (mémoire)
_ent_cache = []


class ErreurPronote(ValueError):
    pass


def pronote_perso_dispo():
    return PRONOTE_PY.exists() and PRONOTE_WORKER.exists()


def cle_pronote(pw, sel):
    k = hashlib.scrypt(pw.encode(), salt=bytes.fromhex(sel), n=2 ** 14, r=8, p=1, dklen=32)
    return base64.b64encode(k).decode()


def verif_cle(cle):
    return hashlib.sha256(("verif:" + cle).encode()).hexdigest()


def worker(req, timeout=60):
    if not pronote_perso_dispo():
        raise ErreurPronote("le module Pronote n'est pas installé sur ce serveur")
    with _perso_places:
        try:
            r = subprocess.run([str(PRONOTE_PY), "-B", str(PRONOTE_WORKER)], input=json.dumps(req), text=True,
                               capture_output=True, timeout=timeout, cwd=str(PRONOTE_WORKER.parent),
                               env={"PATH": "/usr/bin:/bin", "HOME": str(DATA_DIR), "BOODLE_DATA_DIR": str(DATA_DIR),
                                    "PYTHONDONTWRITEBYTECODE": "1"})
        except subprocess.TimeoutExpired:
            raise ErreurPronote("Pronote met trop de temps à répondre, réessaie") from None
    try:
        rep = json.loads(r.stdout or "{}")
    except ValueError:
        log.warning("worker pronote : sortie illisible (code %s)", r.returncode)
        raise ErreurPronote("erreur interne du module Pronote") from None
    if rep.get("erreur") and "chiffre" not in rep:
        raise ErreurPronote(rep["erreur"])
    return rep


def _verrou(uid):
    with _perso_verrou_global:
        return _perso_verrous.setdefault(uid, threading.Lock())


def pronote_perso_etat(user, cle):
    if not pronote_perso_dispo():
        return {"dispo": False}
    with db() as c:
        r = c.execute("SELECT verif, nom, cree_le FROM pronote_perso WHERE user_id = ?", (user["id"],)).fetchone()
    if not r:
        return {"dispo": True, "connecte": False}
    return {"dispo": True, "connecte": True, "nom": r["nom"], "depuis": r["cree_le"],
            "verrouille": not cle or verif_cle(cle) != r["verif"]}


def pronote_ent():
    if not _ent_cache:
        _ent_cache.extend(worker({"op": "ent"}).get("ent", []))
    return {"ent": _ent_cache}


def _verifier_boodle(user, pw):
    if RATE.blocked("pn:" + user["username"]):
        raise ErreurPronote("trop d'essais, réessaie dans 15 minutes")
    with db() as c:
        row = c.execute("SELECT pw_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
    if not check_password(str(pw or "")[:256], row["pw_hash"]):
        RATE.fail("pn:" + user["username"])
        raise ErreurPronote("mot de passe Boodle incorrect")


def pronote_perso_connecter(user, data):
    _verifier_boodle(user, data.get("boodle"))
    sel = secrets.token_hex(16)
    cle = cle_pronote(str(data.get("boodle")), sel)
    ent = str(data.get("ent") or "")[:60]
    if ent and ent not in pronote_ent()["ent"]:
        raise ErreurPronote("ENT inconnu")
    rep = worker({"op": "connecter", "cle": cle, "url": str(data.get("url", ""))[:300], "ent": ent,
                  "username": str(data.get("username", ""))[:120], "password": str(data.get("password", ""))[:256]})
    with db() as c:
        c.execute("INSERT INTO pronote_perso (user_id, sel, verif, chiffre, nom, cree_le) VALUES (?, ?, ?, ?, ?, ?) "
                  "ON CONFLICT(user_id) DO UPDATE SET sel = excluded.sel, verif = excluded.verif, "
                  "chiffre = excluded.chiffre, nom = excluded.nom, cree_le = excluded.cree_le",
                  (user["id"], sel, verif_cle(cle), rep["chiffre"], rep.get("nom", ""), int(time.time())))
    _perso_cache.pop(user["id"], None)
    return cle, {"ok": True, "nom": rep.get("nom", "")}


def pronote_perso_deverrouiller(user, data):
    _verifier_boodle(user, data.get("boodle"))
    return cle_depuis_mdp(user["id"], str(data.get("boodle")))


def cle_depuis_mdp(user_id, pw):
    """Clé Pronote de l'élève (None s'il n'a pas connecté son Pronote)."""
    with db() as c:
        r = c.execute("SELECT sel FROM pronote_perso WHERE user_id = ?", (user_id,)).fetchone()
    return cle_pronote(pw, r["sel"]) if r else None


def pronote_perso_deconnecter(user):
    with db() as c:
        c.execute("DELETE FROM pronote_perso WHERE user_id = ?", (user["id"],))
    _perso_cache.pop(user["id"], None)
    return {"ok": True}


def pronote_perso_rechiffrer(user_id, ancien_pw, nouveau_pw):
    """Après un changement de mot de passe Boodle. Renvoie la nouvelle clé (ou None)."""
    with db() as c:
        r = c.execute("SELECT sel, chiffre FROM pronote_perso WHERE user_id = ?", (user_id,)).fetchone()
    if not r:
        return None
    ancienne, nouvelle = cle_pronote(ancien_pw, r["sel"]), cle_pronote(nouveau_pw, r["sel"])
    try:
        rep = worker({"op": "rechiffrer", "chiffre": r["chiffre"], "ancienne": ancienne, "nouvelle": nouvelle})
    except ErreurPronote:
        pronote_perso_deconnecter({"id": user_id})
        return None
    with db() as c:
        c.execute("UPDATE pronote_perso SET chiffre = ?, verif = ? WHERE user_id = ?",
                  (rep["chiffre"], verif_cle(nouvelle), user_id))
    return nouvelle


def pronote_perso_donnees(user, cle, forcer=False):
    uid = user["id"]
    with _verrou(uid):   # le jeton change à chaque connexion : jamais deux à la fois
        en_cache = _perso_cache.get(uid)
        if en_cache and not forcer and time.time() - en_cache[0] < PERSO_CACHE_S:
            return en_cache[1]
        with db() as c:
            r = c.execute("SELECT verif, chiffre FROM pronote_perso WHERE user_id = ?", (uid,)).fetchone()
        if not r:
            raise ErreurPronote("Pronote non connecté")
        if not cle or verif_cle(cle) != r["verif"]:
            raise ErreurPronote("verrouille")
        rep = worker({"op": "lire", "cle": cle, "chiffre": r["chiffre"], "jours": 14})
        with db() as c:
            c.execute("UPDATE pronote_perso SET chiffre = ? WHERE user_id = ?", (rep["chiffre"], uid))
        if rep.get("erreur"):
            raise ErreurPronote(rep["erreur"])
        donnees = {k: rep.get(k) for k in ("maj", "edt", "devoirs", "notes", "avertissements") if k in rep}
        _perso_cache[uid] = (time.time(), donnees)
        return donnees


# ------------------------------------------------ import de comptes

MAX_IMPORT = 300


def identifiant_depuis_nom(nom):
    """« Léa Dupont-Martin » -> « lea.dupont-martin »."""
    s = re.sub(r"[^a-z0-9.-]+", ".", normaliser(nom).replace(" ", "."))
    s = re.sub(r"\.{2,}", ".", s).strip(".-")[:28]
    return s if len(s) >= 2 else "eleve"


def comptes_importer(c, auteur, texte):
    """Une ligne par élève : « Prénom Nom » ou « identifiant;Prénom Nom »
    (séparateur ; , ou tabulation). Les lignes vides ou en # sont ignorées."""
    if not isinstance(texte, str):
        raise ErreurAdmin("liste de comptes invalide")
    lignes = [l.strip() for l in texte.splitlines()]
    lignes = [l for l in lignes if l and not l.startswith("#")]
    if len(lignes) > MAX_IMPORT:
        raise ErreurAdmin(f"{MAX_IMPORT} comptes maximum par import")
    existants = {r[0] for r in c.execute("SELECT username FROM users")}
    crees, erreurs = [], []
    for n, ligne in enumerate(lignes, 1):
        morceaux = [m.strip() for m in re.split(r"[;,\t]", ligne, maxsplit=1)]
        if len(morceaux) == 2 and morceaux[0] and morceaux[1]:
            u, nom = morceaux[0].lower(), morceaux[1]
            if not USERNAME_RE.match(u):
                erreurs.append(f"ligne {n} : identifiant « {u[:40]} » invalide")
                continue
            if u in existants:
                erreurs.append(f"ligne {n} : « {u} » existe déjà")
                continue
        else:
            nom = morceaux[0]
            base = identifiant_depuis_nom(nom)
            u, i = base, 2
            while u in existants:
                u, i = f"{base}{i}", i + 1
        nom = re.sub(r"\s+", " ", nom).strip()[:80]
        if not nom:
            erreurs.append(f"ligne {n} : nom vide")
            continue
        pw = generer_mdp()
        c.execute("INSERT INTO users (username, nom, role, pw_hash, cree_le) VALUES (?, ?, 'lecteur', ?, ?)",
                  (u, nom, hash_password(pw), int(time.time())))
        existants.add(u)
        crees.append({"username": u, "nom": nom, "mot_de_passe": pw})
    if crees:
        journaliser(c, auteur, "import comptes", f"{len(crees)} compte(s)")
    return {"crees": crees, "erreurs": erreurs}


def comptes_importer_admin(admin, data):
    with db() as c:
        return comptes_importer(c, admin["username"], data.get("texte"))


# ------------------------------------------- assistant de premier lancement

CODE_FICHIER = DATA_DIR / "code-installation"
CODE_RE = re.compile(r"^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$")
VERROU_INSTALL = threading.Lock()


def installation_ouverte():
    """Vrai tant qu'aucun compte n'existe : le site propose alors l'assistant."""
    with db() as c:
        return c.execute("SELECT 1 FROM users LIMIT 1").fetchone() is None


def code_installation():
    """Code à usage unique qui protège l'assistant (fichier lisible par boodle seul).
    None une fois qu'un compte existe."""
    if not installation_ouverte():
        CODE_FICHIER.unlink(missing_ok=True)
        return None
    try:
        code = CODE_FICHIER.read_text().strip()
    except FileNotFoundError:
        code = ""
    if not CODE_RE.match(code):
        alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
        code = "-".join("".join(secrets.choice(alphabet) for _ in range(4)) for _ in range(3))
        fd = os.open(CODE_FICHIER, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(code + "\n")
    return code


def installer(data):
    """Crée le premier admin, nomme le site et importe les comptes. Renvoie (admin_id, résultat)."""
    with VERROU_INSTALL:
        code = code_installation()
        if code is None:
            raise ErreurAdmin("Boodle est déjà installé : connecte-toi")
        essai = re.sub(r"[^A-Z0-9]", "", str(data.get("code", "")).upper())[:12]
        if not hmac.compare_digest(essai, code.replace("-", "")):
            raise PermissionError("code d'installation incorrect")
        u = str(data.get("username", "")).strip().lower()
        nom = re.sub(r"\s+", " ", str(data.get("nom", ""))).strip()[:80]
        if not USERNAME_RE.match(u):
            raise ErreurAdmin("identifiant : 2 à 32 caractères, minuscules, chiffres, . _ -")
        if not nom:
            raise ErreurAdmin("nom obligatoire")
        pw = verifier_mdp(data.get("password"))
        site = _config_propre(data.get("site") if isinstance(data.get("site"), dict) else {})
        with db() as c:
            cur = c.execute("INSERT INTO users (username, nom, role, pw_hash, cree_le) VALUES (?, ?, 'admin', ?, ?)",
                            (u, nom, hash_password(pw), int(time.time())))
            admin_id = cur.lastrowid
            _config_sauver(c, site)
            journaliser(c, u, "installation", "Boodle " + VERSION + " : " + site["nom"])
            res = comptes_importer(c, u, data.get("comptes") or "")
        CODE_FICHIER.unlink(missing_ok=True)
    log.info("installation terminée par %s", u)
    return admin_id, res


def reglages_tout():
    with db() as c:
        d = {r["cle"]: r["valeur"] for r in c.execute("SELECT cle, valeur FROM reglages")}
    annonces = _reglage_json(d, "annonces", []) if "annonces" in d else None
    if annonces is None:  # ancien format : une seule annonce
        annonces = [{"id": "ancienne", "titre": "", "texte": d["annonce"], "niveau": d.get("annonce_niveau", "info"),
                     "epingle": False, "fin": "", "date": time.strftime("%Y-%m-%d")}] if d.get("annonce") else []
    controles = _reglage_json(d, "controles", []) if "controles" in d else None
    if controles is None:  # ancien format : épreuves
        controles = [{"id": hashlib.sha1((e.get("nom", "") + e.get("date", "")).encode()).hexdigest()[:8], "emoji": "📝", "libelle": e.get("nom", ""), "matiere": e.get("matiere", ""),
                      "date": e.get("date", ""), "heure": "", "description": "", "fiches": []}
                     for e in _reglage_json(d, "epreuves", [])]
    return {"annonces": annonces, "controles": controles}


def reglages_lire():
    r = reglages_tout()
    auj = time.strftime("%Y-%m-%d")
    il_y_a_30j = time.strftime("%Y-%m-%d", time.localtime(time.time() - 30 * 86400))
    r["annonces"] = [a for a in r["annonces"] if not a.get("fin") or a["fin"] >= auj]
    r["annonces"] = sorted(r["annonces"], key=lambda a: a.get("date", ""), reverse=True)
    r["annonces"].sort(key=lambda a: not a.get("epingle"))
    r["controles"] = [k for k in r["controles"] if k.get("date", "") >= il_y_a_30j]
    return r


def _txt_regl(v, n, nom, requis=False):
    v = str(v or "").strip()
    if len(v) > n:
        raise ErreurAdmin(f"{nom} : {n} caractères max.")
    if requis and not v:
        raise ErreurAdmin(f"{nom} obligatoire")
    return v


def _id_libre(v):
    v = str(v or "")
    return v if re.match(r"^[a-z0-9]{4,16}$", v) else secrets.token_hex(4)


def reglages_ecrire(admin, data):
    annonces, controles = data.get("annonces", []), data.get("controles", [])
    if not isinstance(annonces, list) or len(annonces) > 30:
        raise ErreurAdmin("annonces invalides (30 max.)")
    if not isinstance(controles, list) or len(controles) > 60:
        raise ErreurAdmin("contrôles invalides (60 max.)")
    propres_a = []
    for a in annonces:
        if not isinstance(a, dict):
            raise ErreurAdmin("annonce invalide")
        niveau = a.get("niveau", "info")
        if niveau not in NIVEAUX_ANNONCE:
            raise ErreurAdmin("style d'annonce invalide")
        fin = str(a.get("fin") or "")
        if fin and not RE_DATE.match(fin):
            raise ErreurAdmin("date de fin d'annonce invalide")
        date = str(a.get("date") or "")
        propres_a.append({"id": _id_libre(a.get("id")), "titre": _txt_regl(a.get("titre"), 100, "Titre d'annonce"),
                          "texte": _txt_regl(a.get("texte"), 3000, "Texte d'annonce", True), "niveau": niveau,
                          "epingle": bool(a.get("epingle")), "fin": fin,
                          "date": date if RE_DATE.match(date) else time.strftime("%Y-%m-%d")})
    propres_c = []
    for k in controles:
        if not isinstance(k, dict):
            raise ErreurAdmin("contrôle invalide")
        date = str(k.get("date") or "")
        if not RE_DATE.match(date):
            raise ErreurAdmin("chaque contrôle doit avoir une date")
        heure = str(k.get("heure") or "")
        if heure and not re.match(r"^\d{2}:\d{2}$", heure):
            raise ErreurAdmin("heure invalide (HH:MM)")
        fiches = k.get("fiches") or []
        if not isinstance(fiches, list) or len(fiches) > 40 or not all(isinstance(f, str) and ID_RE.match(f) for f in fiches):
            raise ErreurAdmin("fiches jointes invalides")
        matiere = _txt_regl(k.get("matiere"), 80, "Matière")
        libelle = _txt_regl(k.get("libelle"), 120, "Libellé")
        if not matiere and not libelle:
            raise ErreurAdmin("un contrôle a besoin d'une matière ou d'un libellé")
        propres_c.append({"id": _id_libre(k.get("id")), "emoji": _txt_regl(k.get("emoji"), 16, "Émoji") or "📝",
                          "libelle": libelle, "matiere": matiere, "date": date, "heure": heure,
                          "description": _txt_regl(k.get("description"), 4000, "Description"),
                          "fiches": list(dict.fromkeys(fiches))})
    propres_c.sort(key=lambda k: (k["date"], k["heure"]))
    with db() as c:
        for cle, v in (("annonces", propres_a), ("controles", propres_c)):
            c.execute("INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur",
                      (cle, json.dumps(v, ensure_ascii=False)))
        journaliser(c, admin["username"], "réglages", f"{len(propres_a)} annonce(s), {len(propres_c)} contrôle(s)")
    return {"ok": True}

def reactions_fiche(user, fid):
    with db() as c:
        comptes = {r["type"]: r["n"] for r in c.execute(
            "SELECT type, COUNT(*) AS n FROM reactions WHERE fiche_id = ? GROUP BY type", (fid,))}
        mes = [r["type"] for r in c.execute(
            "SELECT type FROM reactions WHERE fiche_id = ? AND user_id = ?", (fid, user["id"]))]
    return {"utile": comptes.get("utile", 0), "pas_clair": comptes.get("pas_clair", 0), "mes": mes}


def reaction_basculer(user, fid, data):
    t = data.get("type")
    if t not in ("utile", "pas_clair") or fid not in CATALOGUE.fiches:
        raise ErreurAdmin("réaction invalide")
    with db() as c:
        n = c.execute("DELETE FROM reactions WHERE fiche_id = ? AND user_id = ? AND type = ?",
                      (fid, user["id"], t)).rowcount
        if not n:
            c.execute("INSERT INTO reactions VALUES (?, ?, ?)", (fid, user["id"], t))
    return reactions_fiche(user, fid)


def compter_vue(fid):
    with db() as c:
        c.execute("INSERT INTO vues VALUES (?, ?, 1) ON CONFLICT(fiche_id, jour) DO UPDATE SET n = n + 1",
                  (fid, time.strftime("%Y-%m-%d")))


def stats_quiz(data):
    items = data.get("reponses")
    if not isinstance(items, list) or len(items) > 60:
        raise ErreurAdmin("données invalides")
    connues = {}
    with db() as c:
        for it in items:
            if not isinstance(it, dict):
                continue
            fid, question, juste = it.get("fiche_id"), it.get("question"), it.get("juste")
            f = CATALOGUE.fiches.get(fid) if isinstance(fid, str) else None
            if f is None or not isinstance(question, str) or not isinstance(juste, bool):
                continue
            if fid not in connues:
                connues[fid] = {q["question"] for b in f["blocs"] if b["type"] == "quiz" for q in b["questions"]}
            if question not in connues[fid]:
                continue
            c.execute("INSERT INTO stats_questions (qcle, fiche_id, question, ok, ko) VALUES (?, ?, ?, ?, ?) "
                      "ON CONFLICT(qcle) DO UPDATE SET ok = ok + excluded.ok, ko = ko + excluded.ko",
                      (qcle(fid, question), fid, question[:500], int(juste), int(not juste)))
    return {"ok": True}


def stats_admin():
    depuis = time.strftime("%Y-%m-%d", time.localtime(time.time() - 30 * 86400))
    with db() as c:
        vues = [dict(r) for r in c.execute(
            "SELECT fiche_id, SUM(n) AS n FROM vues WHERE jour >= ? GROUP BY fiche_id ORDER BY n DESC LIMIT 20", (depuis,))]
        par_jour = [dict(r) for r in c.execute(
            "SELECT jour, SUM(n) AS n FROM vues WHERE jour >= ? GROUP BY jour ORDER BY jour", (depuis,))]
        ratees = [dict(r) for r in c.execute(
            "SELECT fiche_id, question, ok, ko, ROUND(100.0 * ko / (ok + ko)) AS taux FROM stats_questions "
            "WHERE ok + ko >= 3 ORDER BY (1.0 * ko / (ok + ko)) DESC, ko DESC LIMIT 20")]
        reac = [dict(r) for r in c.execute(
            "SELECT fiche_id, SUM(type = 'utile') AS utile, SUM(type = 'pas_clair') AS pas_clair FROM reactions "
            "GROUP BY fiche_id ORDER BY pas_clair DESC, utile DESC LIMIT 30")]
        actifs = c.execute("SELECT COUNT(*) FROM users WHERE derniere_connexion > ?",
                           (int(time.time()) - 7 * 86400,)).fetchone()[0]
    titres = {k: f["titre"] for k, f in CATALOGUE.fiches.items()}
    for lst in (vues, ratees, reac):
        for x in lst:
            x["titre"] = titres.get(x["fiche_id"], x["fiche_id"])
    return {"vues": vues, "par_jour": par_jour, "ratees": ratees, "reactions": reac, "actifs_7j": actifs}


def semaine_courante():
    return time.strftime("%G-S%V")


def questions_defi(semaine):
    pool = []
    for f in sorted(CATALOGUE.fiches.values(), key=lambda f: f["id"]):
        for b in f["blocs"]:
            if b["type"] == "quiz":
                for q in b["questions"]:
                    if bonne_reponse(q) is not None:
                        pool.append(q | {"fiche_id": f["id"], "fiche_titre": f["titre"], "matiere": f["matiere"]})
    import random
    random.Random(semaine).shuffle(pool)
    return pool[:10]


def defi_etat(user):
    CATALOGUE.rafraichir()
    sem = semaine_courante()
    qs = questions_defi(sem)
    with db() as c:
        moi_ = c.execute("SELECT score, total, duree, reponses FROM defis WHERE semaine = ? AND user_id = ?",
                         (sem, user["id"])).fetchone()
        classement = [dict(r) for r in c.execute(
            "SELECT CASE WHEN u.classement = 1 AND u.pseudo IS NOT NULL AND u.pseudo != '' THEN u.pseudo ELSE 'Anonyme' END AS nom, "
            "d.score, d.total, d.duree, d.user_id = ? AS moi FROM defis d JOIN users u ON u.id = d.user_id "
            "WHERE d.semaine = ? ORDER BY d.score DESC, d.duree ASC LIMIT 50", (user["id"], sem))]
    res = {"semaine": sem, "classement": classement, "deja": moi_ is not None}
    if moi_ is None:
        res["questions"] = [{"question": q["question"], "choix": q["choix"], "matiere": q["matiere"]} for q in qs]
    else:
        reps = json.loads(moi_["reponses"])
        res["resultat"] = {"score": moi_["score"], "total": moi_["total"], "duree": moi_["duree"]}
        res["correction"] = [{"question": q["question"], "choix": q["choix"], "bonne": bonne_reponse(q),
                              "ta_reponse": reps[i] if i < len(reps) else None, "reponse": q["reponse"],
                              "fiche_id": q["fiche_id"], "fiche_titre": q["fiche_titre"]} for i, q in enumerate(qs)]
    return res


def defi_jouer(user, data):
    CATALOGUE.rafraichir()
    sem = semaine_courante()
    qs = questions_defi(sem)
    reps = data.get("reponses")
    duree = data.get("duree")
    if not isinstance(reps, list) or len(reps) != len(qs) or not all(r is None or (isinstance(r, int) and not isinstance(r, bool)) for r in reps):
        raise ErreurAdmin("réponses invalides")
    if not isinstance(duree, int) or isinstance(duree, bool) or not 0 <= duree <= 7200:
        raise ErreurAdmin("durée invalide")
    score = sum(1 for q, r in zip(qs, reps) if r == bonne_reponse(q))
    with db() as c:
        try:
            c.execute("INSERT INTO defis VALUES (?, ?, ?, ?, ?, ?, ?)",
                      (sem, user["id"], score, len(qs), duree, json.dumps(reps), int(time.time())))
        except sqlite3.IntegrityError:
            raise ErreurAdmin("tu as déjà joué le défi de cette semaine")
    return defi_etat(user)


def profil_modifier(user, data):
    pseudo = str(data.get("pseudo", "")).strip()[:24]
    if pseudo and not re.match(r"^[\w .'-]{2,24}$", pseudo):
        raise ErreurAdmin("pseudo : 2 à 24 lettres, chiffres, espaces")
    classement = 1 if data.get("classement") else 0
    if classement and not pseudo:
        raise ErreurAdmin("choisis un pseudo pour apparaître dans le classement")
    with db() as c:
        c.execute("UPDATE users SET pseudo = ?, classement = ? WHERE id = ?", (pseudo or None, classement, user["id"]))
    return {"ok": True}


# ---------------------------------------------------------------- HTTP

CATALOGUE = Catalogue(CONTENT_DIR)


class Handler(BaseHTTPRequestHandler):
    server_version = "sio"
    sys_version = ""

    def log_message(self, fmt, *args):
        log.info("%s %s", self.command, self.path.split("?")[0])

    # -- réponses
    def _send(self, code, body=b"", ctype="application/json; charset=utf-8", headers=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        if "Cache-Control" not in (headers or {}):
            self.send_header("Cache-Control", "no-store")
        for k, v in (headers or {}).items():
            for x in (v if isinstance(v, list) else [v]):
                self.send_header(k, x)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, code, obj, headers=None):
        self._send(code, json.dumps(obj, ensure_ascii=False).encode(), headers=headers)

    def erreur(self, code, msg):
        self.json(code, {"erreur": msg})

    # -- session
    def _cookie(self, nom=COOKIE_NAME):
        for part in self.headers.get("Cookie", "").split(";"):
            k, _, v = part.strip().partition("=")
            if k == nom and v:
                return v
        return None

    def utilisateur(self):
        tok = self._cookie()
        if not tok:
            return None
        with db() as c:
            row = c.execute(
                "SELECT u.id, u.username, u.nom, u.role FROM sessions s JOIN users u "
                "ON u.id = s.user_id WHERE s.token_hash = ? AND s.expire > ? AND u.actif = 1",
                (token_hash(tok), int(time.time()))).fetchone()
        return dict(row) if row else None

    def cookie_header(self, tok, age, nom=COOKIE_NAME):
        attrs = [f"{nom}={tok}", "Path=/", "HttpOnly", "SameSite=Strict",
                 f"Max-Age={age}"]
        if COOKIE_SECURE:
            attrs.append("Secure")
        return "; ".join(attrs)

    def corps_json(self, maxi=MAX_BODY):
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            raise ValueError("Content-Type application/json attendu")
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > maxi:
            raise ValueError("corps de requête invalide")
        data = json.loads(self.rfile.read(n))
        if not isinstance(data, dict):
            raise ValueError("objet JSON attendu")
        return data

    def origine_ok(self):
        origin = self.headers.get("Origin")
        if not origin:
            return True
        host = self.headers.get("X-Forwarded-Host") or self.headers.get("Host", "")
        return urlsplit(origin).netloc == host

    # -- routes
    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        url = urlsplit(self.path)
        chemin = url.path
        if chemin == "/api/sante":
            return self.json(200, {"ok": True, "version": VERSION})
        if chemin == "/api/legal":
            return self.json(200, legal_lire())
        if chemin == "/api/config":
            return self.json(200, config_site() | {"pronote_perso": pronote_perso_dispo()}
                             | ({"installation": True} if installation_ouverte() else {}))
        user = self.utilisateur()
        if chemin == "/api/moi":
            if not user:
                return self.erreur(401, "non connecté")
            with db() as c:
                pr = c.execute("SELECT pseudo, classement FROM users WHERE id = ?", (user["id"],)).fetchone()
                pn = c.execute("SELECT 1 FROM pronote_perso WHERE user_id = ?", (user["id"],)).fetchone()
            return self.json(200, {"username": user["username"], "nom": user["nom"],
                                   "role": user["role"], "pseudo": pr["pseudo"] or "",
                                   "classement": bool(pr["classement"]), "pronote": bool(pn)})
        if not user:
            return self.erreur(401, "non connecté")
        if chemin == "/api/fiches":
            return self.json(200, {"fiches": CATALOGUE.liste()})
        if chemin == "/api/recherche":
            q = parse_qs(url.query).get("q", [""])[0][:100]
            return self.json(200, CATALOGUE.recherche(q))
        if chemin == "/api/suggestions":
            q = parse_qs(url.query).get("q", [""])[0][:100]
            return self.json(200, CATALOGUE.suggestions(q))
        if chemin == "/api/erreurs" and user["role"] == "admin":
            CATALOGUE.rafraichir()
            return self.json(200, {"erreurs": CATALOGUE.erreurs})
        if chemin == "/api/demandes":
            return self.json(200, {"demandes": demandes_liste(user)})
        if chemin == "/api/reglages":
            return self.json(200, reglages_lire())
        if chemin == "/api/moi/export":
            return self._send(200, json.dumps(moi_export(user), ensure_ascii=False, indent=2).encode(),
                              headers={"Content-Disposition": f'attachment; filename="mes-donnees-{user["username"]}.json"'})
        if chemin == "/api/pronote":
            return self.json(200, pronote_lire(user))
        if chemin.startswith("/api/moi/pronote"):
            try:
                if chemin == "/api/moi/pronote":
                    return self.json(200, pronote_perso_etat(user, self._cookie(COOKIE_CLE)))
                if chemin == "/api/moi/pronote/ent":
                    return self.json(200, pronote_ent())
                if chemin == "/api/moi/pronote/donnees":
                    forcer = "forcer=1" in (url.query or "")
                    return self.json(200, pronote_perso_donnees(user, self._cookie(COOKIE_CLE), forcer))
            except ErreurPronote as e:
                return self.json(423 if str(e) == "verrouille" else 400, {"erreur": str(e)})
            return self.erreur(404, "route inconnue")
        if chemin == "/api/defi":
            return self.json(200, defi_etat(user))
        m = re.match(r"^/api/fiches/([a-z0-9-]+)/reactions$", chemin)
        if m:
            return self.json(200, reactions_fiche(user, m.group(1)))
        if chemin in ("/api/examen", "/api/cartes"):
            qs = parse_qs(url.query)
            matiere = qs.get("matiere", [""])[0][:80]
            if chemin == "/api/cartes":
                return self.json(200, {"cartes": toutes_cartes(matiere)})
            try:
                n = max(1, min(60, int(qs.get("n", ["20"])[0])))
            except ValueError:
                n = 20
            questions, total = questions_examen(matiere, n)
            return self.json(200, {"questions": questions, "total": total})
        m = re.match(r"^/api/fiches/([a-z0-9-]+)/commentaires$", chemin)
        if m:
            return self.json(200, {"commentaires": commentaires_liste(user, m.group(1))})
        if chemin.startswith("/api/admin/"):
            if user["role"] != "admin":
                return self.erreur(403, "réservé aux admins")
            try:
                if chemin == "/api/admin/demandes":
                    return self.json(200, {"demandes": demandes_liste()})
                if chemin == "/api/admin/commentaires":
                    return self.json(200, {"commentaires": commentaires_recents()})
                if chemin == "/api/admin/stats":
                    return self.json(200, stats_admin())
                if chemin == "/api/admin/reglages":
                    return self.json(200, reglages_tout())
                if chemin == "/api/admin/comptes":
                    return self.json(200, {"comptes": comptes_liste()})
                if chemin == "/api/admin/journal":
                    return self.json(200, {"journal": journal_liste()})
                m = re.match(r"^/api/admin/fiches/([a-z0-9-]+)/source$", chemin)
                if m:
                    return self.json(200, fiche_source(m.group(1)))
            except ErreurAdmin as e:
                return self.erreur(400, str(e))
            return self.erreur(404, "route inconnue")
        m = re.match(r"^/api/fiches/([a-z0-9-]+)$", chemin)
        if m:
            f = CATALOGUE.get(m.group(1))
            if f:
                compter_vue(f["id"])
            return self.json(200, f) if f else self.erreur(404, "fiche introuvable")
        m = re.match(r"^/api/medias/([a-z0-9-]+)/([^/]+)$", chemin)
        if m:
            r = CATALOGUE.media(m.group(1), unquote(m.group(2)))
            if not r:
                return self.erreur(404, "image introuvable")
            p, ctype = r
            entetes = {"Cache-Control": "private, max-age=3600"}
            if ctype == "application/pdf":
                telecharger = "dl=1" in (urlsplit(self.path).query or "")
                entetes["Content-Disposition"] = ("attachment" if telecharger else "inline") + f'; filename="{p.name}"'
            return self._send(200, p.read_bytes(), ctype, entetes)
        return self.erreur(404, "route inconnue")

    def do_POST(self):
        chemin = urlsplit(self.path).path
        if not self.origine_ok():
            return self.erreur(403, "origine refusée")
        if chemin == "/api/deconnexion":
            tok = self._cookie()
            if tok:
                with db() as c:
                    c.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash(tok),))
            return self.json(200, {"ok": True},
                             {"Set-Cookie": [self.cookie_header("", 0), self.cookie_header("", 0, COOKIE_CLE)]})
        if chemin == "/api/installation":
            try:
                return self.installation(self.corps_json(64 * 1024))
            except ValueError as e:
                return self.erreur(400, str(e))
        user = None if chemin == "/api/connexion" else self.utilisateur()
        if chemin != "/api/connexion" and not user:
            return self.erreur(401, "non connecté")
        admin = chemin.startswith("/api/admin/")
        if admin and user["role"] != "admin":
            return self.erreur(403, "réservé aux admins")
        try:
            data = self.corps_json(MAX_BODY_ADMIN if admin else MAX_BODY)
        except ValueError as e:
            return self.erreur(400, str(e))
        if chemin == "/api/connexion":
            return self.connexion(data)
        try:
            if chemin == "/api/moi/motdepasse":
                res, cle = self.changer_mdp(user, data)
                return self.json(200, res, {"Set-Cookie": self.cookie_header(cle, SESSION_DAYS * 86400, COOKIE_CLE)} if cle else None)
            if chemin in ("/api/moi/pronote/connecter", "/api/moi/pronote/deverrouiller"):
                try:
                    if chemin.endswith("connecter") and not chemin.endswith("deconnecter"):
                        cle, res = pronote_perso_connecter(user, data)
                    else:
                        cle, res = pronote_perso_deverrouiller(user, data), {"ok": True}
                except ErreurPronote as e:
                    return self.erreur(400, str(e))
                return self.json(200, res, {"Set-Cookie": self.cookie_header(cle, SESSION_DAYS * 86400, COOKIE_CLE)})
            if chemin == "/api/moi/supprimer":
                try:
                    res = moi_supprimer(user, data)
                except ErreurAdmin as e:
                    return self.erreur(400, str(e))
                return self.json(200, res, {"Set-Cookie": [self.cookie_header("", 0), self.cookie_header("", 0, COOKIE_CLE)]})
            if chemin == "/api/moi/pronote/deconnecter":
                return self.json(200, pronote_perso_deconnecter(user), {"Set-Cookie": self.cookie_header("", 0, COOKIE_CLE)})
            if chemin == "/api/demandes":
                return self.json(200, demande_creer(user, data))
            if chemin == "/api/moi/profil":
                return self.json(200, profil_modifier(user, data))
            if chemin == "/api/moi/groupes":
                return self.json(200, groupes_modifier(user, data))
            if chemin == "/api/stats/quiz":
                return self.json(200, stats_quiz(data))
            if chemin == "/api/defi":
                return self.json(200, defi_jouer(user, data))
            m = re.match(r"^/api/fiches/([a-z0-9-]+)/reactions$", chemin)
            if m:
                return self.json(200, reaction_basculer(user, m.group(1), data))
            m = re.match(r"^/api/fiches/([a-z0-9-]+)/commentaires$", chemin)
            if m:
                return self.json(200, commentaire_ajouter(user, m.group(1), data))
            m = re.match(r"^/api/commentaires/(\d{1,10})/supprimer$", chemin)
            if m:
                return self.json(200, commentaire_supprimer(user, int(m.group(1))))
            if not admin:
                return self.erreur(404, "route inconnue")
            if chemin == "/api/admin/reglages":
                return self.json(200, reglages_ecrire(user, data))
            if chemin == "/api/admin/legal":
                return self.json(200, legal_ecrire(user, data))
            if chemin == "/api/admin/config":
                return self.json(200, config_ecrire(user, data))
            if chemin == "/api/admin/comptes":
                return self.json(200, compte_creer(user, data))
            if chemin == "/api/admin/import-comptes":
                return self.json(200, comptes_importer_admin(user, data))
            m = re.match(r"^/api/admin/comptes/([a-z0-9._-]+)(/supprimer)?$", chemin)
            if m:
                if m.group(2):
                    return self.json(200, compte_supprimer(user, m.group(1)))
                return self.json(200, compte_modifier(user, m.group(1), data))
            m = re.match(r"^/api/admin/demandes/(\d{1,10})$", chemin)
            if m:
                return self.json(200, demande_traiter(user, int(m.group(1)), data))
            if chemin == "/api/admin/fiches/valider":
                fiche_valider(data.get("fiche"))
                return self.json(200, {"ok": True})
            if chemin == "/api/admin/fiches":
                return self.json(200, fiche_enregistrer(user, data, data.get("nouvelle") is True))
            m = re.match(r"^/api/admin/fiches/([a-z0-9-]+)/(supprimer|image|image-supprimer)$", chemin)
            if m:
                fid, action = m.groups()
                if action == "supprimer":
                    return self.json(200, fiche_supprimer(user, fid))
                if action == "image":
                    return self.json(200, image_ajouter(user, fid, data))
                return self.json(200, image_supprimer(user, fid, data))
        except ErreurAdmin as e:
            return self.erreur(400, str(e))
        return self.erreur(404, "route inconnue")

    def changer_mdp(self, user, data):
        with db() as c:
            row = c.execute("SELECT pw_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
            if not check_password(str(data.get("ancien", ""))[:256], row["pw_hash"]):
                raise ErreurAdmin("ancien mot de passe incorrect")
            pw = verifier_mdp(data.get("nouveau"))
            ancien = str(data.get("ancien", ""))[:256]
            tok = self._cookie()
            c.execute("UPDATE users SET pw_hash = ? WHERE id = ?", (hash_password(pw), user["id"]))
            c.execute("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
                      (user["id"], token_hash(tok or "")))
            journaliser(c, user["username"], "changement mot de passe", user["username"])
        return {"ok": True}, pronote_perso_rechiffrer(user["id"], ancien, pw)

    def connexion(self, data):
        username = str(data.get("username", ""))[:64].strip().lower()
        pw = str(data.get("password", ""))[:256]
        if RATE.blocked(username):
            return self.erreur(429, "trop d'essais, réessaie dans 15 minutes")
        with db() as c:
            row = c.execute("SELECT id, pw_hash, actif FROM users WHERE username = ?",
                            (username,)).fetchone()
        ok = check_password(pw, row["pw_hash"] if row else DUMMY_HASH)
        if not row or not ok or not row["actif"]:
            RATE.fail(username)
            return self.erreur(401, "identifiant ou mot de passe incorrect")
        cookies = [self.ouvrir_session(row["id"])]
        cle = cle_depuis_mdp(row["id"], pw)
        if cle:
            cookies.append(self.cookie_header(cle, SESSION_DAYS * 86400, COOKIE_CLE))
        return self.json(200, {"ok": True}, {"Set-Cookie": cookies})

    def ouvrir_session(self, user_id):
        tok = secrets.token_urlsafe(32)
        age = SESSION_DAYS * 86400
        with db() as c:
            c.execute("DELETE FROM sessions WHERE expire < ?", (int(time.time()),))
            c.execute("INSERT INTO sessions VALUES (?, ?, ?)",
                      (token_hash(tok), user_id, int(time.time()) + age))
            c.execute("UPDATE users SET derniere_connexion = ? WHERE id = ?",
                      (int(time.time()), user_id))
        return self.cookie_header(tok, age)

    def installation(self, data):
        if RATE.blocked("~installation"):
            return self.erreur(429, "trop d'essais, réessaie dans 15 minutes")
        try:
            admin_id, res = installer(data)
        except PermissionError as e:
            RATE.fail("~installation")
            return self.erreur(403, str(e))
        except ErreurAdmin as e:
            return self.erreur(400, str(e))
        return self.json(200, {"ok": True} | res, {"Set-Cookie": self.ouvrir_session(admin_id)})

def main():
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    init_db()
    CATALOGUE.rafraichir(force=True)
    code = code_installation()
    if code:
        log.warning("=" * 60)
        log.warning("Aucun compte : ouvre le site pour terminer l'installation.")
        log.warning("Code d'installation : %s", code)
        log.warning("=" * 60)
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    srv.daemon_threads = True
    log.info("Boodle %s, API sur http://%s:%d", VERSION, HOST, PORT)
    srv.serve_forever()


if __name__ == "__main__":
    main()
