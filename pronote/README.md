# Module Pronote (facultatif)

Affiche dans Boodle l'**emploi du temps** et les **devoirs** de la classe, lus sur Pronote :
- un bloc « Aujourd'hui / Demain » sur l'accueil (cours, salles, cours annulés, devoirs à venir) ;
- une page **Agenda** (`#/agenda`) avec les 14 prochains jours.

Seules les informations communes à la classe sont récupérées : **jamais les notes, absences ou messages**.

Et, si l'élève le veut, **son propre Pronote** (voir « Mon Pronote » plus bas) : son emploi du temps, ses devoirs et ses notes, visibles par lui seul.

## Comment ça marche
- Pronote n'a pas d'API publique pour les élèves : le module utilise [pronotepy](https://github.com/bain3/pronotepy) (MIT, non officiel), installé dans un environnement à part (`/opt/boodle-pronote`). Boodle lui-même reste sans dépendance.
- Tu te connectes **une fois** avec ton compte élève (ou un QR code). Le mot de passe sert à obtenir un **jeton « appli mobile »** puis il est oublié. Seul ce jeton est gardé, dans `/var/lib/boodle/pronote/comptes/<nom>/identifiants.json` (lisible par l'utilisateur `boodle` seul). Il change à chaque synchro.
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

## Plusieurs groupes (P1, P2, SISR, SLAM…)
Un compte Pronote ne voit que l'emploi du temps de **ses** groupes. Pour couvrir toute la classe, branche un compte par groupe :
```bash
sudo -u boodle /opt/boodle-pronote/bin/python /srv/boodle/pronote/connexion.py --nom p1
sudo -u boodle /opt/boodle-pronote/bin/python /srv/boodle/pronote/connexion.py --nom p2
sudo -u boodle /opt/boodle-pronote/bin/python /srv/boodle/pronote/connexion.py --nom sisr
```
- Les emplois du temps sont **fusionnés** : un cours vu par plusieurs comptes n'apparaît qu'une fois. Un groupe présent sur tous les comptes (le nom de la classe) est ignoré.
- Chaque élève coche **ses groupes** dans « Mon compte ». L'accueil et l'Agenda n'affichent alors que ses cours et devoirs, plus ceux de toute la classe. « Voir tous les groupes » reste possible dans l'Agenda.
- Le jeton d'un compte permet de **lire** ce compte Pronote : ne branche le compte d'un camarade qu'avec son accord. Le plus simple est qu'il tape lui-même ses identifiants dans `connexion.py`, ou qu'il passe par le QR code. Boodle ne garde que l'emploi du temps et les devoirs.
- Retirer un compte : `sudo rm -r /var/lib/boodle/pronote/comptes/<nom>`.

## Mon Pronote (chaque élève connecte le sien)
Dès que `/opt/boodle-pronote` existe (`install.sh --pronote` ou les trois premières commandes de « Installer »), une section **« Connecter mon Pronote »** apparaît dans « Mon compte ». L'élève donne l'adresse de son Pronote (celle qui finit par `eleve.html`), son ENT éventuel, ses identifiants, et son mot de passe Boodle. Il obtient la page **Mon Pronote** (`#/pronote`, onglets Emploi du temps, Devoirs, Notes) et son propre agenda sur l'accueil. Pas besoin du timer ni d'un compte « classe » pour ça.

Ce que Boodle garde, et comment :
- Le mot de passe Pronote sert **une seule fois** à obtenir un jeton d'appli mobile ; il n'est jamais enregistré.
- Le jeton est **chiffré** (AES-256-GCM) avec une clé tirée du mot de passe Boodle de l'élève (scrypt, sel propre à chaque élève). La base ne contient que le jeton chiffré ; la clé vit seulement dans un cookie `HttpOnly` du navigateur de l'élève. Ni l'admin ni une copie de la base ne permettent de le lire.
- Les **notes ne sont jamais écrites sur le disque** : `worker.py` les lit à la demande, l'API les garde 10 minutes en mémoire pour l'élève seul.
- Si le cookie manque (autre appareil, cookies effacés), Boodle demande le mot de passe Boodle pour « déverrouiller ». Changer son mot de passe re-chiffre le jeton ; une réinitialisation par un admin supprime la connexion (l'élève la refait).
- Limite honnête : quelqu'un qui contrôle le serveur (root) pourrait modifier le code pour capturer la clé au prochain passage de l'élève. Ne l'installe que là où la classe te fait confiance.
- Les comptes avec double authentification Pronote ne sont pas pris en charge pour l'instant.

## Tester sans compte
```bash
sudo -u boodle python3 /srv/boodle/pronote/synchro.py --demo
```
écrit un faux emploi du temps (deux groupes P1 et P2). Pour l'enlever : `sudo rm /var/lib/boodle/pronote/donnees.json`.

## Couper l'accès
```bash
sudo systemctl disable --now boodle-pronote.timer
sudo rm -r /var/lib/boodle/pronote
```
Tu peux aussi retirer l'appareil dans les réglages de ton compte Pronote.

Respecte le règlement de ton établissement : n'affiche ces informations qu'à ta classe (Boodle exige déjà une connexion).
