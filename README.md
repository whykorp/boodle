# Boodle

**Boodle, c'est un site de révision que ta classe héberge elle-même.** Vous y partagez vos fiches de cours, quiz, flashcards et cartes mentales. Libre, gratuit, sans pub et sans traceur.

Pense à un « Moodle » fait par et pour les élèves. Une personne installe Boodle sur un petit serveur, crée les comptes de ses camarades, et tout le monde révise au même endroit, sur PC comme sur téléphone.

## Ce que ça fait

- **Fiches** rangées par matière, par prof et par chapitre, avec une recherche plein texte (les définitions remontent en premier).
- **Révision active** : quiz interactifs, flashcards, révision espacée (boîtes de Leitner), mode examen chronométré, points faibles, défi de la semaine avec classement (pseudo facultatif).
- **Cartes mentales** lisibles, documents **PDF** consultables dans la page, images.
- **Vie de classe** : annonces en markdown, contrôles avec compte à rebours et fiches à réviser, commentaires, réactions 👍 / 🤯, demandes de fiches.
- **Panel admin** : comptes, éditeur de fiches en formulaire (ou en JSON) qui publie dans le dépôt git, statistiques anonymes, modération.
- **Appli installable** (PWA), thème clair/sombre automatique, imprimable, accessible au clavier.
- **Respect de la vie privée** : comptes nominatifs pour savoir qui peut entrer, mais aucune statistique nominative, aucun service externe. La progression de chacun reste sur son appareil.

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

Voir **[INSTALL.md](INSTALL.md)**. Il faut un serveur Linux avec Python 3.11+, nginx et git. Pas de npm, pas de pip, pas de Docker obligatoire.

Une fois connecté en admin : **Admin › Annonces & contrôles › ⚙️ Site** pour donner un nom à ton site (par exemple « Boodle - BTS SIO ») et choisir comment s'appellent les regroupements de matières (Bloc, UE, Module…).

## Écrire des fiches

Le format est décrit dans **[exemple-contenu/MODELE.md](exemple-contenu/MODELE.md)**. Une fiche, c'est un dossier `fiches/<matiere>/<id>/` avec un `fiche.json` (et ses images ou PDF à côté).

## Sécurité

- Mots de passe hachés avec scrypt, sessions en cookie `HttpOnly` / `SameSite=Strict` / `Secure`, limitation des tentatives de connexion.
- Interface compatible avec une CSP stricte (`script-src 'self'`, aucun script en ligne, aucun CDN), contenu toujours inséré sans HTML.
- Services systemd durcis (`ProtectSystem=strict`, `NoNewPrivileges`…).

Une faille ? Ouvre une issue sans détails sensibles et demande un contact privé.

## Contribuer

Les issues et pull requests sont les bienvenues. Les versions suivent le [versionnage sémantique](https://semver.org/lang/fr/) ; l'historique est dans [CHANGELOG.md](CHANGELOG.md).

## Licence

[MIT](LICENSE) : fais-en ce que tu veux, en gardant la mention de licence.
