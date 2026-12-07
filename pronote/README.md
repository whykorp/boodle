# Module Pronote (facultatif)

Affiche dans Boodle l'**emploi du temps** et les **devoirs** de la classe, lus sur Pronote :
- un bloc « Aujourd'hui / Demain » sur l'accueil (cours, salles, cours annulés, devoirs à venir) ;
- une page **Agenda** (`#/agenda`) avec les 14 prochains jours.

Seules les informations communes à la classe sont récupérées : **jamais les notes, absences ou messages**.

## Comment ça marche
- Pronote n'a pas d'API publique pour les élèves : le module utilise [pronotepy](https://github.com/bain3/pronotepy) (MIT, non officiel), installé dans un environnement à part (`/opt/boodle-pronote`). Boodle lui-même reste sans dépendance.
- Tu te connectes **une fois** avec ton compte élève (ou un QR code). Le mot de passe sert à obtenir un **jeton « appli mobile »** puis il est oublié. Seul ce jeton est gardé, dans `/var/lib/boodle/pronote/identifiants.json` (lisible par l'utilisateur `boodle` seul). Il change à chaque synchro.
- `boodle-pronote.timer` lance `synchro.py` toutes les 30 minutes de 6 h à 22 h. Le résultat va dans `/var/lib/boodle/pronote/donnees.json`, que l'API sert aux élèves connectés.
- Si Pronote change et que la synchro casse, le site garde les dernières données et les admins voient l'erreur. Mettre à jour pronotepy règle souvent le problème.

## Installer
Avec le script : `sudo /srv/boodle/install.sh --pronote` (il te propose de te connecter à la fin).

À la main :
```bash
sudo apt install python3-venv
sudo python3 -m venv /opt/boodle-pronote
sudo /opt/boodle-pronote/bin/pip install -r /srv/boodle/pronote/requirements.txt
sudo cp /srv/boodle/deploy/boodle-pronote.* /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now boodle-pronote.timer
sudo -u boodle /opt/boodle-pronote/bin/python /srv/boodle/pronote/connexion.py
sudo systemctl start boodle-pronote
```

## Se connecter
`connexion.py` propose deux méthodes :
1. **QR code** : dans Pronote (web), menu de ton profil, génère le QR code de connexion à l'appli mobile en choisissant un code à 4 chiffres. Scanne-le avec l'appareil photo de ton téléphone et colle le texte obtenu (il commence par `{`).
2. **Identifiant et mot de passe**, avec le nom de ton ENT si tu passes par celui de ton académie ou de ta région (la liste s'affiche).

## Tester sans compte
```bash
sudo -u boodle python3 /srv/boodle/pronote/synchro.py --demo
```
écrit un faux emploi du temps. Pour l'enlever : `sudo rm /var/lib/boodle/pronote/donnees.json`.

## Couper l'accès
```bash
sudo systemctl disable --now boodle-pronote.timer
sudo rm -r /var/lib/boodle/pronote
```
Tu peux aussi retirer l'appareil dans les réglages de ton compte Pronote.

Respecte le règlement de ton établissement : n'affiche ces informations qu'à ta classe (Boodle exige déjà une connexion).
