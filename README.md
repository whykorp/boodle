<div align="center">

<img src="public/icons/icon-192.png" alt="" width="96" height="96">

# Boodle

**Le site de révision que ta classe héberge elle-même.**
Fiches, quiz, flashcards et cartes mentales, au même endroit. Libre, gratuit, sans pub et sans traceur.

[![Version](https://img.shields.io/badge/version-1.3.0-1f5fbf)](CHANGELOG.md)
[![Licence MIT](https://img.shields.io/badge/licence-MIT-green)](LICENSE)
[![Python ≥ 3.11](https://img.shields.io/badge/python-%E2%89%A5%203.11-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![Dépendances : 0](https://img.shields.io/badge/d%C3%A9pendances-0-brightgreen)](server/app.py)
[![Sans compilation](https://img.shields.io/badge/build-aucun-brightgreen)](#comment-ça-marche)
[![PWA](https://img.shields.io/badge/PWA-installable-5A0FC8?logo=pwa&logoColor=white)](public/manifest.json)
[![CSP stricte](https://img.shields.io/badge/CSP-stricte-success)](deploy/nginx-boodle.conf)
[![Traceurs : 0](https://img.shields.io/badge/traceurs-0-success)](#sécurité)

[Fonctionnalités](#ce-que-ça-fait) · [Captures](#captures) · [Installer](INSTALL.md) · [Écrire des fiches](exemple-contenu/MODELE.md) · [Historique](CHANGELOG.md)

<img src="docs/captures/accueil.png" alt="Page d'accueil de Boodle : annonce épinglée, raccourcis de révision et prochains contrôles avec compte à rebours" width="860">

</div>

---

Pense à un « Moodle » fait par et pour les élèves. Une personne installe Boodle sur un petit serveur, crée les comptes de ses camarades, et tout le monde révise au même endroit, sur PC comme sur téléphone.

## Ce que ça fait

- **Fiches** rangées par matière, par prof et par chapitre, avec une recherche plein texte (les définitions remontent en premier).
- **Révision active** : quiz interactifs, flashcards, révision espacée (boîtes de Leitner), mode examen chronométré, points faibles, défi de la semaine avec classement (pseudo facultatif).
- **Cartes mentales** lisibles, documents **PDF** consultables dans la page, images.
- **Pronote (facultatif)** : emploi du temps et devoirs de la classe sur l'accueil et dans une page Agenda, et pour chaque élève qui le veut, **son** Pronote (EDT, devoirs, notes) chiffré avec son mot de passe ([pronote/README.md](pronote/README.md)).
- **Vie de classe** : annonces en markdown, contrôles avec compte à rebours et fiches à réviser, commentaires, réactions 👍 / 🤯, demandes de fiches.
- **Installation guidée** : un script pour le serveur, puis un assistant dans le navigateur au premier lancement.
- **Panel admin** : comptes (un par un ou en collant une liste), éditeur de fiches en formulaire (ou en JSON) qui publie dans le dépôt git, statistiques anonymes, modération.
- **Appli installable** (PWA), thème clair/sombre automatique, imprimable, accessible au clavier.
- **Respect de la vie privée** : comptes nominatifs pour savoir qui peut entrer, mais aucune statistique nominative, aucun service externe. La progression de chacun reste sur son appareil.
- **Prêt pour le RGPD** : pages Mentions légales et Politique de confidentialité lisibles sans compte (réglables dans l'admin), export de ses données en JSON et suppression de son compte en un clic, journal d'administration purgé au bout d'un an.

## Captures

<table>
  <tr>
    <td width="50%"><img src="docs/captures/quiz.png" alt="Quiz interactif avec correction immédiate"><br><sub>Quiz interactif avec correction immédiate</sub></td>
    <td width="50%"><img src="docs/captures/carte-mentale.png" alt="Carte mentale générée depuis le JSON"><br><sub>Carte mentale dessinée automatiquement</sub></td>
  </tr>
  <tr>
    <td><img src="docs/captures/editeur.png" alt="Éditeur de fiche en formulaire dans le panel admin"><br><sub>Éditeur de fiches du panel admin (publie dans git)</sub></td>
    <td align="center">
      <img src="docs/captures/mobile-accueil.png" alt="Accueil sur téléphone en thème sombre" width="45%">
      <img src="docs/captures/mobile-flashcards.png" alt="Flashcards sur téléphone en thème sombre" width="45%"><br>
      <sub>Sur téléphone, en thème sombre</sub>
    </td>
  </tr>
</table>

## Comment ça marche

```
public/            interface (HTML, CSS, JS sans framework ni compilation)
server/app.py      API en Python 3 (bibliothèque standard uniquement : rien à installer)
server/manage.py   gestion des comptes en ligne de commande
deploy/            services systemd et bloc nginx prêts à copier
exemple-contenu/   un dépôt de fiches d'exemple + le format (MODELE.md)
```

- Les **fiches** sont des fichiers JSON dans un **dépôt git séparé** (GitHub, Gitea…). Le serveur le synchronise toutes les 5 minutes. On peut donc écrire les fiches à la main, depuis le panel admin, ou les faire générer par un assistant IA qui pousse dans le dépôt (voir `exemple-contenu/CLAUDE.md`).
- Les **comptes**, commentaires et réglages sont dans une base SQLite, sauvegardée chaque nuit.
- Le tout tient dans un conteneur de 512 Mo de RAM.

## Installer

Sur un serveur Debian ou Ubuntu :

```bash
sudo git clone https://github.com/whykorp/boodle.git /srv/boodle
sudo /srv/boodle/install.sh
```

Le script installe tout (services, nginx, fiches) puis te donne un code. Ouvre le site : un assistant crée ton compte admin, nomme le site et peut créer d'un coup les comptes de ta classe. Python 3.11+, nginx et git suffisent : pas de npm, pas de pip, pas de Docker.

<p align="center"><img src="docs/captures/installation.png" alt="Assistant de premier lancement : code d'installation, compte admin, nom du site et comptes des élèves" width="420"></p>

Tous les détails, les options et l'installation à la main : **[INSTALL.md](INSTALL.md)**.

## Écrire des fiches

Le format est décrit dans **[exemple-contenu/MODELE.md](exemple-contenu/MODELE.md)**. Une fiche, c'est un dossier `fiches/<matiere>/<id>/` avec un `fiche.json` (et ses images ou PDF à côté).

## Sécurité

- Mots de passe hachés avec scrypt, sessions en cookie `HttpOnly` / `SameSite=Strict` / `Secure`, limitation des tentatives de connexion.
- Interface compatible avec une CSP stricte (`script-src 'self'`, aucun script en ligne, aucun CDN), contenu toujours inséré sans HTML.
- Services systemd durcis (`ProtectSystem=strict`, `NoNewPrivileges`…).

Une faille ? Ouvre une issue sans détails sensibles et demande un contact privé.

## Contribuer

Les issues et pull requests sont les bienvenues. Les nouveautés se font sur une branche (`feat/…`, `fix/…`) puis arrivent sur `main` par pull request.

### Versions et releases

Les versions suivent le [versionnage sémantique](https://semver.org/lang/fr/) : `MAJEUR.MINEUR.CORRECTIF`. L'historique est dans [CHANGELOG.md](CHANGELOG.md).

Pour publier une version :

1. Mettre `VERSION` à jour dans `server/app.py` et dans `public/sw.js` (`boodle-vX.Y.Z`).
2. Ajouter la section `## [X.Y.Z] - AAAA-MM-JJ` en haut de `CHANGELOG.md`.
3. Facultatif : écrire des notes plus jolies dans `docs/releases/vX.Y.Z.md` (sinon la section du CHANGELOG est reprise).
4. Commiter, puis `git tag vX.Y.Z && git push origin main vX.Y.Z`.

Le workflow [`release.yml`](.github/workflows/release.yml) vérifie que le code et le CHANGELOG sont bien à cette version, puis crée la release GitHub avec les notes du CHANGELOG. Un tag comme `v1.1.0-beta.1` donne une pré-version. Pour (re)publier un tag existant : onglet **Actions › Release › Run workflow**.

## Licence

[MIT](LICENSE) : fais-en ce que tu veux, en gardant la mention de licence.
