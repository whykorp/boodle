# Historique des versions

Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versions selon [SemVer](https://semver.org/lang/fr/).

## [Non publié]

### Documentation
- README avec badges, captures d'écran et procédure de release.
- Fiches d'exemple en plus : fiche + carte mentale de maths, flashcards d'anglais.

### Outillage
- Workflow GitHub `release.yml` : un tag `vX.Y.Z` crée la release (notes depuis `docs/releases/` ou le CHANGELOG) ; lançable à la main pour un tag existant.

## [1.0.0] - 2026-12-07

Première version publique, issue du site de révision d'une classe de BTS SIO.

### Fonctionnalités
- Fiches JSON synchronisées depuis un dépôt git ; blocs titre, paragraphe, liste, définition, encadré, tableau, code, image, PDF, quiz, flashcards, carte mentale ; marquage « hors cours ».
- Accueil par matière / prof / regroupement, étiquettes, favoris, nouveautés, recherche plein texte.
- Quiz interactifs, flashcards, révision espacée (Leitner), mode examen, points faibles, défi de la semaine et classement, tableau de progression avec série et plan de révision.
- Annonces en markdown, contrôles avec compte à rebours et fiches jointes, commentaires, réactions, demandes.
- Panel admin : comptes, éditeur de fiches (formulaire ou JSON) qui publie dans git, images et PDF, statistiques anonymes, modération, journal, nom du site réglable.
- PWA installable, thème clair/sombre, impression, sauvegarde nocturne de la base.

[Non publié]: https://github.com/whykorp/boodle/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/whykorp/boodle/releases/tag/v1.0.0
