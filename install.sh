#!/usr/bin/env bash
# Boodle - installation sur Debian / Ubuntu.
#
#   sudo git clone https://github.com/whykorp/boodle.git /srv/boodle
#   sudo /srv/boodle/install.sh
#
# Relançable sans risque : il ne refait que ce qui manque, et sert aussi à
# appliquer une mise à jour (git pull puis install.sh).
#
# Options :
#   --domaine NOM     nom de domaine du site (ex. revision.mon-lycee.fr)
#   --depot URL       dépôt git des fiches (git@github.com:moi/fiches.git ou https://…)
#   --exemple         démarrer avec les fiches d'exemple, sans dépôt
#   --http            test sur le réseau local, sans HTTPS (cookie non Secure)
#   --sans-nginx      ne pas toucher à nginx (tu as déjà ton serveur web)
#   --pronote         ajouter le module Pronote (emploi du temps et devoirs)
#   --oui             répondre oui aux questions (installation automatique)
#   --desinstaller    arrêter et retirer les services et le site nginx
#                     (garde les données dans /var/lib/boodle)
#   --purger          avec --desinstaller : supprime AUSSI les données et l'utilisateur
set -euo pipefail

SRC="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
DATA=/var/lib/boodle
UTIL=boodle
PORT=3000
NGINX_CONF=/etc/nginx/conf.d/boodle.conf
UNITES=(boodle.service boodle-sync.service boodle-sync.timer boodle-backup.service boodle-backup.timer)
UNITES_PRONOTE=(boodle-pronote.service boodle-pronote.timer)
VENV=/opt/boodle-pronote
# clé officielle de github.com (empreinte SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU, docs.github.com)
GITHUB_KEY='github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl'

DOMAINE="" DEPOT="" EXEMPLE=0 HTTP=0 SANS_NGINX=0 PRONOTE=0 OUI=0 DESINSTALLER=0 PURGER=0

# ------------------------------------------------------------ affichage
if [ -t 1 ]; then G=$'\e[1m' V=$'\e[32m' J=$'\e[33m' R=$'\e[31m' B=$'\e[34m' N=$'\e[0m'; else G="" V="" J="" R="" B="" N=""; fi
etape() { printf '\n%s==> %s%s\n' "$B$G" "$*" "$N"; }
ok()    { printf '  %s✓%s %s\n' "$V" "$N" "$*"; }
info()  { printf '  %s\n' "$*"; }
alerte(){ printf '  %s!%s %s\n' "$J" "$N" "$*"; }
stop()  { printf '\n%sErreur :%s %s\n' "$R$G" "$N" "$*" >&2; exit 1; }

demander() { # demander "Question" "défaut" -> REPONSE
    local q="$1" def="${2:-}"
    if [ "$OUI" = 1 ]; then REPONSE="$def"; return; fi
    [ -r /dev/tty ] || stop "pas de terminal pour répondre : utilise les options (--domaine, --depot…) et --oui"
    read -r -p "  $q${def:+ [$def]} : " REPONSE < /dev/tty || true
    REPONSE="${REPONSE:-$def}"
}
confirmer() { # confirmer "Question" -> 0 si oui
    [ "$OUI" = 1 ] && return 0
    demander "$1 (o/N)" "n"
    [[ "$REPONSE" =~ ^[oOyY] ]]
}
en_boodle() { runuser -u "$UTIL" -- env HOME="$DATA" "$@"; }

usage() { sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

while [ $# -gt 0 ]; do
    case "$1" in
        --domaine) DOMAINE="${2:-}"; shift ;;
        --depot) DEPOT="${2:-}"; shift ;;
        --exemple) EXEMPLE=1 ;;
        --http) HTTP=1 ;;
        --sans-nginx) SANS_NGINX=1 ;;
        --pronote) PRONOTE=1 ;;
        --oui|-y) OUI=1 ;;
        --desinstaller) DESINSTALLER=1 ;;
        --purger) PURGER=1 ;;
        -h|--help|--aide) usage ;;
        *) printf 'Option inconnue : %s\n\n' "$1" >&2; usage 1 ;;
    esac
    shift
done

[ "$(id -u)" = 0 ] || stop "lance-moi avec sudo : sudo $0 $*"
command -v systemctl >/dev/null && [ -d /run/systemd/system ] || stop "systemd est nécessaire (voir INSTALL.md pour une installation manuelle)"

# ------------------------------------------------------- désinstallation
if [ "$DESINSTALLER" = 1 ]; then
    etape "Désinstallation de Boodle"
    systemctl disable --now boodle.service boodle-sync.timer boodle-backup.timer boodle-pronote.timer 2>/dev/null || true
    for u in "${UNITES[@]}" "${UNITES_PRONOTE[@]}"; do rm -f "/etc/systemd/system/$u"; done
    if [ -d "$VENV" ]; then rm -rf --one-file-system "$VENV"; ok "module Pronote retiré ($VENV)"; fi
    systemctl daemon-reload
    ok "services arrêtés et retirés"
    if [ -f "$NGINX_CONF" ]; then
        sauve="/etc/nginx/boodle.conf.desinstalle-$(date +%Y%m%d-%H%M%S)"
        mv "$NGINX_CONF" "$sauve"
        if nginx -t 2>/dev/null; then systemctl reload nginx; fi
        ok "site nginx retiré (copie gardée dans $sauve)"
    fi
    if [ "$PURGER" = 1 ]; then
        alerte "--purger supprime DÉFINITIVEMENT $DATA (comptes, commentaires, sauvegardes) et l'utilisateur $UTIL."
        if [ "$OUI" = 1 ]; then REPONSE=SUPPRIMER; else demander "Tape SUPPRIMER pour confirmer" ""; fi
        if [ "$REPONSE" = SUPPRIMER ]; then
            rm -rf --one-file-system "$DATA"   # contient aussi le jeton Pronote
            userdel "$UTIL" 2>/dev/null || true
            ok "données et utilisateur supprimés"
        else
            info "Rien supprimé."
        fi
    else
        info "Les données sont gardées dans $DATA (comptes, base, fiches)."
        info "Pour réinstaller : sudo $SRC/install.sh"
    fi
    info "Le code reste dans $SRC."
    exit 0
fi

# ------------------------------------------------------------- vérifs
printf '%sBoodle - installation%s (code : %s)\n' "$G" "$N" "$SRC"
command -v apt-get >/dev/null || stop "ce script est fait pour Debian / Ubuntu. Ailleurs, suis INSTALL.md."
[ -f "$SRC/server/app.py" ] && [ -d "$SRC/public" ] || stop "lance le install.sh qui est à la racine du dépôt Boodle"
case "$SRC" in
    /home/*|/root/*) stop "le code ne doit pas être dans /home ou /root (les services n'y ont pas accès).
  Clone-le plutôt ici : sudo git clone https://github.com/whykorp/boodle.git /srv/boodle" ;;
esac
VERSION="$(sed -n 's/^VERSION = "\(.*\)"/\1/p' "$SRC/server/app.py")"

# ------------------------------------------------------------ questions
if [ "$SANS_NGINX" = 0 ] && [ -z "$DOMAINE" ]; then
    demander "Nom de domaine du site (vide = toutes les adresses de ce serveur)" "_"
    DOMAINE="$REPONSE"
fi
DOMAINE="${DOMAINE:-_}"
[[ "$DOMAINE" =~ ^(_|[A-Za-z0-9.-]+)$ ]] || stop "nom de domaine invalide : $DOMAINE"
if [ "$DOMAINE" = _ ] && [ "$HTTP" = 0 ] && [ "$SANS_NGINX" = 0 ]; then
    alerte "Sans nom de domaine, pas de HTTPS : la connexion sécurisée ne marchera pas."
    if confirmer "Passer en mode test HTTP (à réserver à ton réseau local) ?"; then HTTP=1; fi
fi

if [ ! -d "$DATA/contenu/.git" ] && [ -z "$DEPOT" ] && [ "$EXEMPLE" = 0 ]; then
    info ""
    info "Les fiches vivent dans un dépôt git à toi (GitHub, Gitea, GitLab…)."
    info "Laisse vide pour démarrer avec les fiches d'exemple et brancher un dépôt plus tard."
    demander "Adresse du dépôt de fiches" ""
    DEPOT="$REPONSE"
    [ -n "$DEPOT" ] || EXEMPLE=1
fi
if [ -n "$DEPOT" ] && ! [[ "$DEPOT" =~ ^(https://[^[:space:]]+|ssh://[^[:space:]]+|[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[^[:space:]]+)$ ]]; then
    stop "adresse de dépôt non reconnue : $DEPOT (attendu : git@hôte:moi/fiches.git, ssh://… ou https://…)"
fi

# ------------------------------------------------------------- paquets
etape "1/5 Paquets"
paquets=(python3 git ca-certificates openssh-client)
[ "$SANS_NGINX" = 1 ] || paquets+=(nginx)
manque=()
for p in "${paquets[@]}"; do dpkg -s "$p" >/dev/null 2>&1 || manque+=("$p"); done
if [ ${#manque[@]} -gt 0 ]; then
    info "installation de : ${manque[*]}"
    DEBIAN_FRONTEND=noninteractive apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${manque[@]}" >/dev/null
fi
python3 -c 'import sys; sys.exit(sys.version_info < (3, 11))' || stop "Python 3.11 ou plus est nécessaire ($(python3 -V))"
ok "$(python3 -V), $(git --version)${manque:+ (installés : ${manque[*]})}"

# ------------------------------------------------- utilisateur et données
etape "2/5 Utilisateur et données"
if id "$UTIL" >/dev/null 2>&1; then
    ok "utilisateur $UTIL déjà là"
else
    useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin "$UTIL"
    ok "utilisateur système $UTIL créé"
fi
install -d -o "$UTIL" -g "$UTIL" -m 750 "$DATA"
ok "dossier de données $DATA"
if ! runuser -u "$UTIL" -- test -r "$SRC/server/app.py"; then
    stop "l'utilisateur $UTIL ne peut pas lire $SRC. Vérifie les droits (par ex. sudo chmod o+rx sur le dossier parent)."
fi

# ---------------------------------------------------------------- fiches
etape "3/5 Fiches"
SSH_CMD="ssh -i $DATA/.ssh/deploy_ed25519 -o IdentitiesOnly=yes -o UserKnownHostsFile=$DATA/.ssh/known_hosts -o StrictHostKeyChecking=yes -o BatchMode=yes"
SYNC=0

hote_depot() { # git@github.com:moi/x.git -> github.com ; ssh://git@h:22/x -> h (port à part)
    local u="$1"
    if [[ "$u" == ssh://* ]]; then u="${u#ssh://}"; u="${u#*@}"; u="${u%%/*}"; printf '%s' "${u%%:*}"
    else u="${u#*@}"; printf '%s' "${u%%:*}"; fi
}
port_depot() {
    local u="$1"
    if [[ "$u" == ssh://* ]]; then u="${u#ssh://}"; u="${u#*@}"; u="${u%%/*}"; [[ "$u" == *:* ]] && { printf '%s' "${u##*:}"; return; }; fi
    printf '22'
}

preparer_ssh() {
    local hote port kh
    hote="$(hote_depot "$DEPOT")"; port="$(port_depot "$DEPOT")"
    install -d -o "$UTIL" -g "$UTIL" -m 700 "$DATA/.ssh"
    if [ ! -f "$DATA/.ssh/deploy_ed25519" ]; then
        en_boodle ssh-keygen -q -t ed25519 -N "" -C "boodle@$(hostname)" -f "$DATA/.ssh/deploy_ed25519"
        ok "clé de déploiement créée"
    fi
    kh="$DATA/.ssh/known_hosts"
    local nom="$hote"; [ "$port" = 22 ] || nom="[$hote]:$port"
    if ! en_boodle ssh-keygen -F "$nom" -f "$kh" >/dev/null 2>&1; then
        if [ "$hote" = github.com ]; then
            printf '%s\n' "$GITHUB_KEY" | en_boodle tee -a "$kh" >/dev/null
            ok "empreinte de github.com enregistrée (clé officielle)"
        else
            local cle
            cle="$(ssh-keyscan -p "$port" -t ed25519 "$hote" 2>/dev/null)" || true
            [ -n "$cle" ] || stop "impossible de joindre $hote:$port pour lire son empreinte"
            info "Empreinte du serveur $hote :"
            info "  $(printf '%s\n' "$cle" | ssh-keygen -lf - | awk '{print $2}')"
            info "Compare-la avec celle affichée par ton hébergeur git avant d'accepter."
            confirmer "L'empreinte est la bonne ?" || stop "empreinte refusée, rien n'a été enregistré"
            printf '%s\n' "$cle" | en_boodle tee -a "$kh" >/dev/null
            ok "empreinte de $hote enregistrée"
        fi
    fi
    info ""
    info "${G}Ajoute cette clé dans les « Deploy keys » de ton dépôt de fiches :${N}"
    info ""
    info "  $(cat "$DATA/.ssh/deploy_ed25519.pub")"
    info ""
    info "Coche « Allow write access » si tu veux publier des fiches depuis le panel admin."
    if [ "$OUI" = 0 ]; then demander "Appuie sur Entrée une fois la clé ajoutée" ""; fi
}

cloner() { # cloner <dossier>
    local dest="$1"
    if [[ "$DEPOT" == https://* ]]; then
        en_boodle git clone -q "$DEPOT" "$dest" || stop "impossible de cloner $DEPOT (dépôt privé ? utilise alors l'adresse git@…)"
    else
        preparer_ssh
        local essai
        for essai in 1 2 3; do
            if en_boodle git clone -q -c core.sshCommand="$SSH_CMD" "$DEPOT" "$dest"; then return 0; fi
            [ "$OUI" = 1 ] && break
            alerte "le clone a échoué (clé pas encore ajoutée ? adresse ?)."
            demander "Réessayer ? Entrée pour réessayer, n pour abandonner" ""
            [[ "$REPONSE" =~ ^[nN] ]] && break
        done
        stop "impossible de cloner $DEPOT. Vérifie l'adresse et la clé, puis relance install.sh."
    fi
}

if [ -d "$DATA/contenu/.git" ] && en_boodle git -C "$DATA/contenu" remote get-url origin >/dev/null 2>&1; then
    ok "fiches déjà clonées depuis $(en_boodle git -C "$DATA/contenu" remote get-url origin)"
    SYNC=1
elif [ -d "$DATA/contenu/.git" ] && [ -z "$DEPOT" ]; then
    ok "fiches d'exemple déjà en place (pas de dépôt branché)"
else
    cible="$DATA/contenu"
    [ -d "$DATA/contenu" ] && cible="$DATA/contenu.nouveau"
    rm -rf --one-file-system "$DATA/contenu.nouveau"
    if [ -n "$DEPOT" ]; then
        cloner "$cible"
        ok "fiches clonées depuis $DEPOT"
        SYNC=1
    else
        cp -r "$SRC/exemple-contenu" "$cible"
        chown -R "$UTIL:$UTIL" "$cible"
        en_boodle git -C "$cible" init -q
        en_boodle git -C "$cible" add -A
        en_boodle git -C "$cible" -c user.name=Boodle -c user.email=boodle@localhost commit -q -m "Fiches d'exemple"
        ok "fiches d'exemple copiées"
        info "Pour brancher ton dépôt plus tard : sudo $SRC/install.sh --depot <adresse>"
    fi
    if [ "$cible" != "$DATA/contenu" ]; then
        mis_de_cote="$DATA/contenu.avant-$(date +%Y%m%d-%H%M%S)"
        mv "$DATA/contenu" "$mis_de_cote"
        mv "$cible" "$DATA/contenu"
        info "anciennes fiches mises de côté dans $mis_de_cote"
    fi
fi

# -------------------------------------------------------------- services
etape "4/5 Services"
poser_unite() {
    sed -e "s#/srv/boodle#$SRC#g" \
        -e "s#BOODLE_PORT=3000#BOODLE_PORT=$PORT#" \
        -e "s#BOODLE_COOKIE_SECURE=1#BOODLE_COOKIE_SECURE=$((1 - HTTP))#" \
        "$SRC/deploy/$1" > "/etc/systemd/system/$1.tmp"
    mv "/etc/systemd/system/$1.tmp" "/etc/systemd/system/$1"
}
for u in "${UNITES[@]}"; do poser_unite "$u"; done
systemctl daemon-reload
systemctl enable -q boodle.service boodle-backup.timer
systemctl restart boodle.service
systemctl start boodle-backup.timer
if [ "$SYNC" = 1 ]; then
    systemctl enable -q --now boodle-sync.timer
    ok "synchro des fiches toutes les 5 minutes"
else
    systemctl disable -q --now boodle-sync.timer 2>/dev/null || true
fi
for _ in $(seq 1 20); do
    if python3 - "$PORT" <<'PY' 2>/dev/null; then break; fi
import json, sys, urllib.request
r = json.load(urllib.request.urlopen(f"http://127.0.0.1:{sys.argv[1]}/api/sante", timeout=1))
sys.exit(0 if r.get("ok") else 1)
PY
    sleep 0.5
done
systemctl is-active -q boodle.service || stop "le service boodle ne démarre pas. Regarde : sudo journalctl -u boodle -n 30"
ok "API Boodle $VERSION active sur 127.0.0.1:$PORT"
[ "$HTTP" = 1 ] && alerte "mode --http : cookie non sécurisé, à réserver à un test sur ton réseau local"

# ---------------------------------------------------- Pronote (facultatif)
if [ "$PRONOTE" = 1 ] || [ -f /etc/systemd/system/boodle-pronote.service ]; then
    etape "Module Pronote"
    dpkg -s python3-venv >/dev/null 2>&1 || DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-venv >/dev/null
    [ -x "$VENV/bin/python" ] || python3 -m venv "$VENV"
    "$VENV/bin/pip" install -q --disable-pip-version-check -r "$SRC/pronote/requirements.txt"
    ok "pronotepy $("$VENV/bin/python" -c 'import importlib.metadata as m; print(m.version("pronotepy"))') installé dans $VENV"
    for u in "${UNITES_PRONOTE[@]}"; do poser_unite "$u"; done
    systemctl daemon-reload
    systemctl enable -q --now boodle-pronote.timer
    ok "synchro toutes les 30 minutes, de 6 h à 22 h"
    if ! ls "$DATA"/pronote/comptes/*/identifiants.json "$DATA/pronote/identifiants.json" >/dev/null 2>&1; then
        if [ "$OUI" = 0 ] && [ -r /dev/tty ]; then
            info "Connexion à ton compte Pronote (ton mot de passe n'est pas enregistré) :"
            (cd "$SRC/pronote" && en_boodle env BOODLE_DATA_DIR="$DATA" "$VENV/bin/python" connexion.py < /dev/tty) \
                && systemctl start boodle-pronote.service && ok "première synchro faite" \
                || alerte "connexion non terminée, relance-la quand tu veux (commande ci-dessous)"
        fi
        ls "$DATA"/pronote/comptes/*/identifiants.json >/dev/null 2>&1 || info "Pour te connecter : sudo -u $UTIL $VENV/bin/python $SRC/pronote/connexion.py"
    else
        ok "compte(s) Pronote déjà connecté(s)"
        info "Ajouter un compte (autre groupe) : sudo -u $UTIL $VENV/bin/python $SRC/pronote/connexion.py --nom p2"
    fi
fi

# ----------------------------------------------------------------- nginx
etape "5/5 Serveur web"
if [ "$SANS_NGINX" = 1 ]; then
    info "nginx ignoré (--sans-nginx). Inspire-toi de $SRC/deploy/nginx-boodle.conf :"
    info "racine $SRC/public, et /api/ relayé vers http://127.0.0.1:$PORT"
else
    nouveau="$(mktemp)"
    sed -e "s#server_name revision.example.org;#server_name $DOMAINE;#" \
        -e "s#root /srv/boodle/public;#root $SRC/public;#" \
        -e "s#127.0.0.1:3000#127.0.0.1:$PORT#" \
        "$SRC/deploy/nginx-boodle.conf" > "$nouveau"
    sauve=""
    if [ -f "$NGINX_CONF" ] && ! cmp -s "$nouveau" "$NGINX_CONF"; then
        sauve="/etc/nginx/boodle.conf.avant-$(date +%Y%m%d-%H%M%S)"
        cp "$NGINX_CONF" "$sauve"
        info "ancienne config gardée dans $sauve"
    fi
    install -m 644 "$nouveau" "$NGINX_CONF"; rm -f "$nouveau"
    if [ "$DOMAINE" = _ ] && [ -L /etc/nginx/sites-enabled/default ]; then
        alerte "le site par défaut de nginx répond déjà à toutes les adresses."
        if confirmer "Le désactiver pour que Boodle réponde à sa place ?"; then
            rm /etc/nginx/sites-enabled/default
            ok "site par défaut désactivé (pour le remettre : sudo ln -s /etc/nginx/sites-available/default /etc/nginx/sites-enabled/)"
        fi
    fi
    if nginx -t -q 2>/dev/null; then
        systemctl enable -q nginx
        systemctl reload nginx 2>/dev/null || systemctl restart nginx
        ok "site nginx en place : $NGINX_CONF"
    else
        if [ -n "$sauve" ]; then cp "$sauve" "$NGINX_CONF"; else rm -f "$NGINX_CONF"; fi
        nginx -t || true
        stop "la config nginx est refusée, l'ancienne a été remise. Corrige puis relance install.sh."
    fi
fi

# ------------------------------------------------------------------ fin
if [ "$DOMAINE" = _ ]; then
    adresse="http://$(hostname -I 2>/dev/null | awk '{print $1}')/"
elif [ "$HTTP" = 1 ]; then
    adresse="http://$DOMAINE/"
else
    adresse="https://$DOMAINE/"
fi
code="$(en_boodle env BOODLE_DATA_DIR="$DATA" python3 -B "$SRC/server/manage.py" code 2>/dev/null || true)"

printf '\n%s%s🎉 Boodle %s est installé !%s\n\n' "$V" "$G" "$VERSION" "$N"
if [ "$HTTP" = 0 ] && [ "$SANS_NGINX" = 0 ]; then
    if [ "$DOMAINE" = _ ]; then
        alerte "Sans nom de domaine, pas de HTTPS : la connexion ne marchera pas (cookie Secure)."
        info "Relance avec --domaine ton.domaine.fr, ou --http pour un simple test en local."
    else
        info "${G}Reste à activer le HTTPS${N} (le cookie de connexion l'exige), par exemple :"
        info "  sudo apt install certbot python3-certbot-nginx && sudo certbot --nginx -d $DOMAINE"
        info "(ou laisse ton reverse proxy s'en charger s'il y en a un devant)"
    fi
    info ""
fi
if [[ "$code" =~ ^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$ ]]; then
    info "Ouvre ${G}$adresse${N} pour créer ton compte admin."
    info "Code d'installation : ${G}$code${N}"
else
    info "Ton site : ${G}$adresse${N}"
fi
info ""
info "Mettre à jour plus tard : cd $SRC && sudo git pull --ff-only && sudo ./install.sh"
info "Journal de l'API      : sudo journalctl -u boodle -f"
