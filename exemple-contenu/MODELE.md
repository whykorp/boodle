# Format des fiches Boodle

Ce dossier est un exemple de **dépôt de fiches** : copie-le dans un dépôt git privé, que le serveur synchronise.

Une fiche = un dossier `fiches/<matiere>/<id>/` avec `fiche.json` et ses images (max 8, 2 Mo chacune, png/jpg/webp/gif, noms en minuscules sans espace).

## fiche.json
```json
{
  "id": "reseau-dupont-arp",              // minuscules, chiffres, tirets ; unique
  "titre": "Protocole ARP",
  "genre": "fiche",                        // fiche (= leçon) | quiz | flashcards | carte-mentale
  "lecon": "",                             // facultatif : id de la leçon parente (pour un quiz, des flashcards, une carte, des exercices)
  "matiere": "Réseau",                     // une matière = un onglet sur l'accueil
  "prof": "Dupont",                        // "" si pas de prof
  "theme": "Thème 2 - Les protocoles",     // facultatif : regroupe des chapitres (section repliable)
  "chapitre": "4 - Protocole ARP",
  "bloc": "Bloc 1",                        // regroupement de matières, "" si aucun (vue « Voir par … »)
  "tags": ["réseau"],
  "maj": "2026-12-07",
  "auteur": "Alex",
  "sources": ["Cours de M. Dupont, chapitre 4"],
  "blocs": [ ... ]
}
```

## Thèmes et catégories (facultatif)
Quand une matière range ses chapitres dans des thèmes, des parties ou des catégories (ex. CEJM : « Thème 1 - … » qui contient plusieurs chapitres), mets le même `theme` sur toutes les fiches de ces chapitres, y compris leurs quiz, flashcards et cartes mentales. Dans la page de la matière, chaque thème devient une section repliable, avec ses chapitres dedans. Écris le thème exactement pareil partout (même orthographe, même tiret), sinon il apparaît deux fois. Numérote-le (`Thème 1 - …`, `Partie 2 - …`) pour qu'il soit trié dans le bon ordre. Sans `theme`, rien ne change.

## Types de blocs
| type | champs |
|---|---|
| `titre` | `texte`, `niveau` (2 ou 3) |
| `paragraphe` | `texte` (ligne vide = nouveau paragraphe) |
| `liste` | `items` [..], `ordonnee` (true/false) |
| `definition` | `terme`, `texte` (remonte en premier dans la recherche) |
| `encadre` | `style` (astuce, attention, info, note, definition, resume), `titre`, `texte` |
| `tableau` | `entetes` [..], `lignes` [[..]] (cellule vide : mets `"—"`, pas `""`) |
| `code` | `langage`, `texte` |
| `image` | `fichier`, `alt` (obligatoire), `legende` |
| `pdf` | `fichier` (le .pdf à côté de fiche.json), `titre` (obligatoire), `legende` : visionneuse dans la page + boutons Ouvrir / Télécharger |
| `quiz` | `questions` [{`question`, `reponse`, `choix` (optionnel), `bonne` (index du bon choix, 0 = premier ; fortement conseillé avec `choix`)}] (50 max) |
| `flashcards` | `titre`, `cartes` [{`recto`, `verso`}] (100 max, retournées au clic) |
| `carte_mentale` | `titre`, `racine` {`texte`, `enfants` [{`texte`, `enfants` [...]}]} (5 niveaux, 150 nœuds max) |

## Documents PDF
- Pour les textes étudiés, polycopiés, sujets… : mets le `.pdf` dans le dossier de la fiche (nom en minuscules sans espace, ex. `primo-levi-si-c-est-un-homme.pdf`) et ajoute un bloc :
  `{ "type": "pdf", "fichier": "primo-levi-si-c-est-un-homme.pdf", "titre": "Primo Levi, *Si c'est un homme* (extrait)", "legende": "Texte étudié en cours" }`
- Max 10 PDF par fiche, 10 Mo chacun (vise moins de 3 Mo : le dépôt doit rester léger). Un vrai PDF (pas un .docx renommé).
- Le titre du PDF est cherchable dans la recherche du site, pas son contenu : résume les idées clés dans des blocs texte à côté.

## Genres
- Une **fiche de révision** classique : `"genre": "fiche"`, avec si possible un bloc `quiz` à la fin.
- Un **quiz**, des **flashcards**, une **carte mentale** ou des **exercices** publiés à part : ce sont les **activités d'une leçon**. Une fiche dédiée avec le `genre` correspondant (`quiz`, `flashcards`, `carte-mentale`, ou `fiche` pour des exercices) et `"lecon": "<id de la leçon>"`. Même `matiere`/`prof`/`theme`/`chapitre` que la leçon.
  - Sur le site, seules les **leçons** apparaissent dans les listes ; leurs activités sont dans des onglets en haut de la leçon (📖 Leçon · ❓ Quiz · 🃏 Flashcards · 🧠 Carte mentale · 📝 Exercices).
  - Sans `lecon`, un `id` qui finit par `-quiz`, `-flashcards`, `-carte` ou `-exercices` est rattaché automatiquement à la leçon `<id sans le suffixe>` si elle existe (ex. `reseau-dupont-arp-quiz` → `reseau-dupont-arp`). Un seul niveau : une activité ne peut pas avoir d'activités.
  - Une activité sans leçon (ex. des flashcards qui couvrent toute une matière) reste affichée seule, comme une leçon.
- Exemple de carte mentale :
```json
{"type": "carte_mentale", "titre": "ARP", "racine": {"texte": "ARP", "enfants": [
  {"texte": "Requête", "enfants": [{"texte": "broadcast", "enfants": []}]},
  {"texte": "Réponse", "enfants": [{"texte": "unicast", "enfants": []}]}]}}
```

Mise en forme dans les textes : `**gras**`, `*italique*`, `` `code` ``. Pas de HTML (il serait affiché tel quel).

## Règle « hors cours »
Tout bloc dont l'info ne vient PAS du cours officiel porte
`"hors_cours": true` et `"source": "d'où ça vient"`. Le site l'affiche avec un cadre « Hors cours ».

**Exception :** les corrections d'exercices du cours, et les réponses aux parties « à compléter » du cours, ne sont PAS marquées hors cours, même si c'est toi qui les as rédigées. Elles font partie du cours, donc pas de `hors_cours` sur ces blocs.

## Vérifier avant de publier
Depuis le dépôt de Boodle : `BOODLE_DATA_DIR=/tmp/boodle BOODLE_CONTENT_DIR=<ce dépôt> python3 server/manage.py verifier` liste les fiches invalides.

## Publier
Commit + push sur `main` de ce dépôt. Le serveur récupère les changements toutes les 5 minutes (`git pull --ff-only`), l'API recharge les fiches dans les 15 s qui suivent. Une fiche invalide est ignorée (les autres restent en ligne) : l'admin la voit dans Admin › Fiches, avec `manage.py verifier` ou `GET /api/erreurs` (admin).
Ne jamais réécrire l'historique (`push --force`) : la synchro s'arrêterait.
