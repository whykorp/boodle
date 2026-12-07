# Installer Boodle

Compte 30 minutes. Exemple pour Debian/Ubuntu, avec :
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
```bash
sudo -u boodle python3 /srv/boodle/server/manage.py ajouter alex "Alex Martin" --admin
```
Le mot de passe est demandé (12 caractères minimum). Les autres comptes se créent ensuite dans **Admin › Comptes**.

Puis va dans **Admin › Annonces & contrôles › ⚙️ Site** pour nommer ton site.

## Mettre à jour
```bash
cd /srv/boodle && sudo git pull --ff-only && sudo systemctl restart boodle
```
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
```bash
mkdir -p /tmp/boodle && cp -r exemple-contenu /tmp/boodle/contenu
BOODLE_DATA_DIR=/tmp/boodle BOODLE_COOKIE_SECURE=0 python3 server/manage.py ajouter test "Test" --admin
BOODLE_DATA_DIR=/tmp/boodle BOODLE_COOKIE_SECURE=0 python3 server/app.py
```
L'API tourne alors sur le port 3000. Il faut encore un serveur web qui serve `public/` et relaie `/api/` vers l'API, par exemple nginx avec `deploy/nginx-boodle.conf` en adaptant `root`.
