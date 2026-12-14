# Installer Boodle

## Installation rapide (Debian / Ubuntu)

Compte 5 minutes. Il faut un serveur avec systemd et un accès `sudo`.

```bash
sudo apt install git
sudo git clone https://github.com/whykorp/boodle.git /srv/boodle
sudo /srv/boodle/install.sh
```

Le script pose deux questions : ton **nom de domaine**, et l'adresse de ton **dépôt de fiches**. Laisse-la vide pour démarrer avec les fiches d'exemple. Ensuite il :
1. installe ce qui manque (`python3`, `git`, `nginx`) ;
2. crée l'utilisateur système `boodle` et le dossier `/var/lib/boodle` ;
3. clone tes fiches, en créant une clé de déploiement si ton dépôt est privé (il t'affiche la clé à ajouter) ;
4. installe et démarre les services (API, synchro toutes les 5 minutes, sauvegarde de nuit) ;
5. installe le site nginx, en gardant une copie de l'ancienne config si elle existait.

À la fin, il affiche l'adresse du site et un **code d'installation**. Ouvre le site : un assistant te fait créer ton compte admin, nommer le site et, si tu veux, créer d'un coup les comptes de ta classe. Tu as perdu le code ? `sudo -u boodle python3 /srv/boodle/server/manage.py code`.

Reste le HTTPS, obligatoire pour se connecter : `sudo certbot --nginx -d ton.domaine.fr`, ou ton reverse proxy s'il y en a un devant.

| Option | Effet |
|---|---|
| `--domaine NOM` | nom de domaine, sans question |
| `--depot URL` | dépôt des fiches (`git@github.com:moi/fiches.git` ou `https://…`), aussi pour en brancher un plus tard |
| `--exemple` | démarrer avec les fiches d'exemple |
| `--http` | test sur ton réseau local, sans HTTPS |
| `--sans-nginx` | ne pas toucher à nginx |
| `--pronote` | ajouter l'emploi du temps et les devoirs Pronote (voir [pronote/README.md](pronote/README.md)) |
| `--oui` | aucune question (installation automatique) |
| `--desinstaller` | arrête et retire les services et le site nginx, **garde** les données |
| `--desinstaller --purger` | supprime aussi `/var/lib/boodle` et l'utilisateur (demande de taper SUPPRIMER) |

Le script est relançable sans risque. Il sert aussi à **mettre à jour** :
```bash
cd /srv/boodle && sudo git pull --ff-only && sudo ./install.sh
```

## Installation à la main

Pour une autre distribution, ou pour tout comprendre. Compte 30 minutes. Exemple pour Debian/Ubuntu, avec :
- le code dans `/srv/boodle` ;
- les données (base, copie des fiches) dans `/var/lib/boodle` ;
- un utilisateur système `boodle`.

## Prérequis
- Un serveur Linux (un conteneur de 512 Mo suffit) avec `python3` (3.11 ou plus), `git` et `nginx`.
- Un nom de domaine en HTTPS, parce que le cookie de connexion est `Secure`.
- Un dépôt git **privé** pour les fiches (GitHub, Gitea, GitLab…). Pour démarrer, copie-y le contenu de `exemple-contenu/`.

```bash
sudo apt install python3 git nginx
```

## 1. Utilisateur, code et données
```bash
sudo useradd --system --home-dir /var/lib/boodle --shell /usr/sbin/nologin boodle
sudo git clone https://github.com/whykorp/boodle.git /srv/boodle
sudo install -d -o boodle -g boodle -m 750 /var/lib/boodle
```

## 2. Clé de lecture pour le dépôt des fiches
Le serveur lit les fiches avec une « deploy key » qui ne donne accès qu'à ce dépôt.
```bash
sudo -u boodle install -d -m 700 /var/lib/boodle/.ssh
sudo -u boodle ssh-keygen -t ed25519 -N "" -C "boodle" -f /var/lib/boodle/.ssh/deploy_ed25519
sudo cat /var/lib/boodle/.ssh/deploy_ed25519.pub
```
Ajoute cette ligne dans les **Deploy keys** du dépôt de fiches :
- Coche **Allow write access** si tu veux que le panel admin puisse publier des fiches.
- Laisse-la décochée pour une synchro en lecture seule.

Enregistre l'empreinte du serveur git. Pour GitHub, la clé ci-dessous a l'empreinte officielle `SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU` (docs.github.com) :
```bash
echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' | sudo -u boodle tee /var/lib/boodle/.ssh/known_hosts
```

## 3. Cloner les fiches
Remplace l'adresse par celle de ton dépôt :
```bash
sudo -u boodle git clone -c core.sshCommand="ssh -i /var/lib/boodle/.ssh/deploy_ed25519 -o IdentitiesOnly=yes -o UserKnownHostsFile=/var/lib/boodle/.ssh/known_hosts -o StrictHostKeyChecking=yes -o BatchMode=yes" git@github.com:TOI/mes-fiches.git /var/lib/boodle/contenu
```

## 4. Services
```bash
sudo cp /srv/boodle/deploy/boodle*.service /srv/boodle/deploy/boodle*.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now boodle boodle-sync.timer boodle-backup.timer
curl -s http://127.0.0.1:3000/api/sante
```
Si tout va bien, tu obtiens `{"ok": true, "version": "…"}`. En cas de souci : `sudo journalctl -u boodle -n 30`.

## 5. nginx
Pars de `deploy/nginx-boodle.conf`. Mets ton domaine, puis active le HTTPS (par exemple `sudo certbot --nginx`).
```bash
sudo cp /srv/boodle/deploy/nginx-boodle.conf /etc/nginx/conf.d/boodle.conf
sudo nano /etc/nginx/conf.d/boodle.conf
sudo nginx -t && sudo systemctl reload nginx
```

## 6. Premier compte admin
Ouvre le site : tant qu'aucun compte n'existe, un assistant te fait créer le compte admin. Il demande le code affiché par `sudo -u boodle python3 /srv/boodle/server/manage.py code` (ou dans `sudo journalctl -u boodle`).

Tu préfères la ligne de commande ?
```bash
sudo -u boodle python3 /srv/boodle/server/manage.py ajouter alex "Alex Martin" --admin
```
Le mot de passe est demandé (12 caractères minimum). Les autres comptes se créent ensuite dans **Admin › Comptes**, un par un ou en collant une liste.

Puis va dans **Admin › Annonces & contrôles › ⚙️ Site** pour nommer ton site et remplir les **mentions légales** (éditeur, contact, hébergeur). En France, un site public doit les afficher, et la politique de confidentialité doit donner un contact pour les demandes RGPD. Le reste de ces deux pages est déjà rédigé d'après ce que fait Boodle.

## Mettre à jour
```bash
cd /srv/boodle && sudo git pull --ff-only && sudo ./install.sh
```
(ou, pour une installation à la main : `sudo git pull --ff-only && sudo systemctl restart boodle`)
Les nouveautés sont listées dans `CHANGELOG.md`.

## Variables d'environnement
| Variable | Défaut | Rôle |
|---|---|---|
| `BOODLE_HOST` / `BOODLE_PORT` | `127.0.0.1` / `3000` | adresse d'écoute de l'API |
| `BOODLE_DATA_DIR` | `/var/lib/boodle` | base SQLite, sauvegardes |
| `BOODLE_CONTENT_DIR` | `$BOODLE_DATA_DIR/contenu` | clone du dépôt de fiches |
| `BOODLE_COOKIE_SECURE` | `1` | `0` seulement pour un test en HTTP sur ton réseau local |

Les anciens noms `SIO_*` sont encore acceptés.

## Tester en local, sans serveur
Le plus simple, une seule commande (API + pages + CSP comme en prod, données dans `/tmp/boodle-dev`) :
```bash
python3 outils/dev.py                    # fiches d'exemple
python3 outils/dev.py ~/chemin/vers/fiches   # ou ton dépôt de fiches
```
Puis ouvre http://localhost:8080 et entre le code affiché dans le terminal.

À la main :
```bash
mkdir -p /tmp/boodle && cp -r exemple-contenu /tmp/boodle/contenu
BOODLE_DATA_DIR=/tmp/boodle BOODLE_COOKIE_SECURE=0 python3 server/app.py
```
L'API tourne alors sur le port 3000 et affiche le code de l'assistant. Il faut encore un serveur web qui serve `public/` et relaie `/api/` vers l'API, par exemple nginx avec `deploy/nginx-boodle.conf` en adaptant `root`.
