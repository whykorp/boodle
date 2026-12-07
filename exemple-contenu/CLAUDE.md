# Dépôt de fiches Boodle : consignes pour les assistants IA

Ce dépôt contient les fiches d'un site Boodle. Le serveur fait `git pull --ff-only` sur `main` toutes les 5 minutes.

## Créer ou modifier une fiche
1. Suivre strictement `MODELE.md` : format JSON, types de blocs, genres fiche / quiz / flashcards / carte-mentale, 8 images max de 2 Mo, PDF via le bloc `pdf`.
2. Se baser uniquement sur les cours et documents fournis. Toute info qui n'en vient pas va dans un bloc avec `"hors_cours": true` et une `"source"`. Exception : les corrections d'exercices ne sont pas marquées hors cours.
3. Dossier : `fiches/<matiere-en-minuscules>/<id>/fiche.json`, avec les images à côté. Réutiliser un `id` existant met la fiche à jour.
4. Tableaux : jamais de cellule vide `""`, mettre `"—"`.
5. Vérifier le JSON avant de pousser : `python3 -m json.tool fiches/.../fiche.json > /dev/null`.
6. Commit clair (`Fiche : <titre>`), puis push sur `main`. Jamais de `--force`.

Les admins peuvent aussi modifier les fiches depuis le panel du site (commits « … (panel) »), donc toujours faire `git pull` avant de modifier.

Pas de HTML dans les textes : seulement `**gras**`, `*italique*` et `` `code` ``. Pas de données personnelles.
