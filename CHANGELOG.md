# Historique des versions

Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versions selon [SemVer](https://semver.org/lang/fr/).

## [Non publié] - v2 (branche `beta`)

### Ajouté
- **Leçons et activités** : les listes ne montrent plus que les **leçons** ; leurs quiz, flashcards, cartes mentales et exercices deviennent des onglets en haut de la leçon (📖 Leçon · ❓ Quiz · 🃏 Flashcards · 🧠 Carte mentale · 📝 Exercices, avec le record de chaque activité). Nouveau champ de fiche `lecon` (id de la leçon parente), réglable dans l'éditeur du panel ; sans lui, les ids en `-quiz`, `-flashcards`, `-carte` et `-exercices` sont rattachés automatiquement, donc aucun contenu existant à modifier. Les cartes de leçon affichent leurs activités, et le filtre devient « Avec quiz / flashcards / carte mentale ». Le genre « fiche » s'affiche « Leçon ».
- **Pages de contenu modernisées** : en-tête de fiche aux couleurs de la matière (icône, infos en pastilles : date, auteur, temps de lecture, nombre de questions, record), barre d'outils compacte (icônes seules sur mobile), **sommaire** qui suit la lecture (colonne fixe sur grand écran, menu repliable sinon) et barre de progression de lecture. Titres numérotés, définitions et encadrés avec icône, tableaux zébrés, blocs de code avec langage et bouton « Copier ».
- **Quiz** : écran de départ (nombre de questions, durée, record), réponses au clavier (A–D ou 1–4, Entrée pour continuer), questions qui glissent, confettis au-dessus de 75 %. **Flashcards** : pile de cartes et carte qui part à droite / à gauche selon la réponse. **Carte mentale** : apparition branche par branche et bouton plein écran.
- **Joli chargement** : écran de démarrage animé (paquet de fiches qu'on bat + logo en vague), barre de progression fine en haut quand une page met du temps à arriver, blocs « squelette » brillants à la place des zones en attente.
- **Effets sur toutes les pages** : les blocs arrivent en fondu au fil du défilement (y compris dans les fiches), la barre de recherche du haut est en verre et ressort en floutant la page quand on clique dedans, les cartes de contrôle se retournent (consignes + fiches à réviser), les cartes de résultats, chapitres et réactions se soulèvent au survol et s'enfoncent au clic, la bonne réponse d'un quiz rebondit et la mauvaise tremble, les flashcards se retournent avec un rebond.
- **Cartes qui se retournent** au survol (ordinateur) : les tuiles de l'accueil montrent leurs détails (cartes à revoir / nouvelles et durée, date et fiches du contrôle, chapitre de la fiche à reprendre…), les cartes de fiches montrent leur chapitre, leurs étiquettes, si tu les as déjà ouvertes et ton meilleur score. Petits rebonds au survol et enfoncement au clic sur les boutons, onglets et puces. Tout est coupé si « réduire les animations » est activé.
- **Auto-complétion de la recherche** : pendant la frappe, une liste propose les **définitions** (terme + début du texte) et les **fiches** correspondantes, plus « Chercher dans tous les cours ». Navigation au clavier (↑ ↓ Entrée Échap), raccourcis `/` et Ctrl+K pour aller dans le champ, accessible (combobox ARIA). Nouvelle route `/api/suggestions`.
- `outils/dev.py` : lance Boodle en local en une commande (http://localhost:8080) pour tester une branche.

### Modifié
- **Liste des fiches modernisée** : onglets matières en pilules (dégradé de la couleur de la matière, plus de barre de défilement visible), filtres en contrôle segmenté arrondi, cartes aux coins doux avec un halo de la couleur de la matière, icône en relief et infos en puces (type, prof, « il y a 3 j »), bouton « Voir les N → » en pilule.
- **Nouvelle barre du haut** : barre flottante en verre aux coins arrondis, qui se resserre quand on défile ; logo avec une petite marque ; les liens Admin / Compte / Déconnexion passent dans un menu sous un avatar à tes initiales (avec Ma progression et Contrôles), utilisable au clavier ; bouton de thème avec ◐ / ☀️ / 🌙.
- **Accueil en plein écran** : le bandeau (tuiles + recherche) occupe le premier écran, centré ; un cran de molette ou « Voir la suite ↓ » amène au reste (annonces, agenda, contrôles, fiches), qui apparaît en douceur.
- **Bandeau d'accueil plus clair** : quatre tuiles qui disent quoi faire maintenant (révision du jour avec le nombre de cartes, prochain contrôle, reprendre la dernière fiche ouverte, points faibles ou série de jours), puis une ligne de liens discrets (examen, défi, Pronote, proposer…). Les compteurs de fiches quittent le bandeau.
- **Recherche au centre de l'accueil** : grande barre de recherche en bas du bandeau d'accueil ; effet « liquid glass » (verre translucide, reflets) ; quand on clique dedans, elle se décolle avec un rebond élastique et le reste de la page est flouté (clic à côté ou Échap pour revenir). Sur les autres pages, elle reste dans la barre du haut, désormais centrée.
- **Page de résultats** en trois sections bien distinctes : 📖 Définitions (cartes mises en avant, texte complet et source), 📚 Fiches, 📝 Passages de cours (extrait surligné, centré sur le mot cherché). Les petits mots (« de », « la »…) sont ignorés et les titres ne sont plus comptés comme passages.

## [1.3.0] - 2026-12-09

### Ajouté
- **Thèmes et catégories** : champ facultatif `theme` dans les fiches pour regrouper des chapitres (ex. « Thème 1 - … »). Dans la page d'une matière, chaque thème est une section repliable (état retenu dans le navigateur), les fiches sans thème vont dans « Hors thème ». Le thème apparaît dans le fil d'Ariane, la recherche et l'éditeur de fiches. Documenté dans `MODELE.md`.

## [1.2.1] - 2026-12-08

### Ajouté
- Admin › Fiches : tri par date d'ajout (les plus récentes d'abord, par défaut), par dernière modification ou par matière ; le choix est mémorisé. La date d'ajout vient de l'historique git du dépôt des fiches.

### Corrigé
- Accueil : les colonnes « Cours » et « À faire » du bloc agenda commencent à la même hauteur.

## [1.2.0] - 2026-12-07

### Ajouté
- **Module Pronote (facultatif)** : emploi du temps (salles, cours annulés ou modifiés, contrôles) et devoirs de la classe, dans un bloc « Aujourd'hui » sur l'accueil et une page Agenda. Connexion par jeton « appli mobile » (le mot de passe n'est pas gardé), synchro toutes les 30 minutes par `boodle-pronote.timer`, bibliothèque pronotepy isolée dans `/opt/boodle-pronote`. Jamais de notes ni d'absences.
- **Plusieurs comptes Pronote** (un par groupe : P1, P2, SISR…) fusionnés ; chaque élève coche ses groupes dans « Mon compte » et ne voit que ses cours et devoirs (« Voir tous les groupes » dans l'Agenda).
- **Pronote personnel** : chaque élève peut connecter son propre Pronote dans « Mon compte » et retrouver son emploi du temps, ses devoirs et **ses notes** (moyennes, notes par matière, moyennes de classe) dans la page « Mon Pronote ». Le jeton est chiffré (AES-256-GCM) avec une clé tirée de son mot de passe Boodle et gardée seulement dans son navigateur : l'admin ne peut ni le lire ni voir les notes, qui ne sont jamais enregistrées.
- **Mentions légales et politique de confidentialité** (`#/mentions-legales`, `#/confidentialite`), lisibles sans être connecté et liées en bas de chaque page. Éditeur, contact, hébergeur, droits sur les fiches et durées de conservation se règlent dans Admin › Annonces & contrôles › Site ; le reste décrit ce que fait vraiment l'installation (cookies, données gardées, Pronote).
- **RGPD dans « Mon compte »** : télécharger toutes ses données (JSON) et supprimer soi-même son compte (mot de passe demandé, refusé pour le dernier admin).
- `install.sh --pronote`, mode démo (`synchro.py --demo`).

### Modifié
- Le journal d'administration ne garde plus que les 365 derniers jours.
- `boodle.service` : `MemoryMax` passe à 400M (les lectures Pronote tournent dans le service).

## [1.1.0] - 2026-12-07

### Ajouté
- **`install.sh`** : installation guidée sur Debian / Ubuntu (paquets, utilisateur, clé de déploiement, services, nginx). Relançable, sert aussi aux mises à jour ; options `--domaine`, `--depot`, `--exemple`, `--http`, `--sans-nginx`, `--oui`, `--desinstaller [--purger]`.
- **Assistant de premier lancement** : tant qu'aucun compte n'existe, le site propose de créer le compte admin, de nommer le site, de choisir le nom des regroupements et d'importer les comptes de la classe. Protégé par un code à usage unique (`manage.py code`).
- **Import de comptes** dans Admin › Comptes : une ligne par élève (« Prénom Nom » ou « identifiant;Nom »), mots de passe générés, tableau à copier ou imprimer.
- README avec badges et captures, workflow GitHub `release.yml` (un tag `vX.Y.Z` crée la release), fiches d'exemple en plus.

### Modifié
- INSTALL.md commence par l'installation rapide ; l'installation à la main reste détaillée.

## [1.0.0] - 2026-12-07

Première version publique, issue du site de révision d'une classe de BTS SIO.

### Fonctionnalités
- Fiches JSON synchronisées depuis un dépôt git ; blocs titre, paragraphe, liste, définition, encadré, tableau, code, image, PDF, quiz, flashcards, carte mentale ; marquage « hors cours ».
- Accueil par matière / prof / regroupement, étiquettes, favoris, nouveautés, recherche plein texte.
- Quiz interactifs, flashcards, révision espacée (Leitner), mode examen, points faibles, défi de la semaine et classement, tableau de progression avec série et plan de révision.
- Annonces en markdown, contrôles avec compte à rebours et fiches jointes, commentaires, réactions, demandes.
- Panel admin : comptes, éditeur de fiches (formulaire ou JSON) qui publie dans git, images et PDF, statistiques anonymes, modération, journal, nom du site réglable.
- PWA installable, thème clair/sombre, impression, sauvegarde nocturne de la base.

[1.3.0]: https://github.com/whykorp/boodle/compare/v1.2.1...v1.3.0
[1.2.1]: https://github.com/whykorp/boodle/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/whykorp/boodle/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/whykorp/boodle/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/whykorp/boodle/releases/tag/v1.0.0
