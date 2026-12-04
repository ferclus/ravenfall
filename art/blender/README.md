# Rendus 3D de RAVENFALL (Blender sur GitHub Actions)

Le jeu reste en **2D isométrique** (Canvas 2D, projection 2:1). La 3D ne sert qu'à *fabriquer* les
sprites : on modélise en 3D, on rend en image, et le jeu affiche ces images comme n'importe quel sprite.
Rien n'est installé sur un PC : tout tourne sur GitHub Actions (gratuit sur un dépôt public).

## Ce qui est rendu

`core_blue`, `core_red` (cœurs de base), `tree_0..5`, `rock_0..5`, `hero_corvane`, `dummy`.
Chaque sprite a **la taille et le point d'ancrage exacts** du sprite dessiné correspondant
(`src/game/art/painters.ts`) : le moteur de rendu n'a rien à savoir de la 3D.

## Lancer un rendu

- Automatique : à chaque `git push` sur une branche `art/**` qui touche `art/blender/` ;
- À la main : onglet *Actions* > « Rendus Blender 3D » > *Run workflow*.

Durée : environ 3 minutes. Résultat : artefact `sprites-3d` (14 jours) **et** branche
`art/3d-renders-output` (écrasée à chaque rendu, jamais fusionnée) contenant `atlas.png`, `atlas.json`
et `sprites/*.png`.

## Utiliser un rendu dans le jeu

Copier `atlas.png` et `atlas.json` de la branche de sortie vers `public/sprites/` (en remplaçant les
fichiers existants), puis commiter. `scripts/build.mjs` copie `public/` dans `dist/` ; au démarrage,
`src/game/art/rendered.ts` remplace dans l'atlas les sprites dessinés qui ont un rendu 3D de même
nom et de même taille. **Sans ces fichiers, le jeu garde ses sprites dessinés** (repli automatique) ;
le test de bout en bout vérifie les deux cas (`npm run test:e2e`).

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `rf_common.py` | caméra 2:1, lumières, rendu Cycles, masque de lueur |
| `rf_assets.py` | modèles 3D procéduraux (aucun fichier externe) |
| `render_all.py` | liste des sprites (taille, ancrage, ombre) et lancement des rendus |
| `pack.py` | ombre au sol, halos de lueur, réduction 2x, atlas + JSON |

## Repères techniques

- 1 unité Blender = 1 tuile ; 1 unité = 128 / racine(2) ≈ 90,5 px (`PPU`).
- Caméra orthographique, rotation X 60° et Z 45° : le sol est écrasé de moitié (2:1), comme le jeu.
  (L'isométrie « vraie » à 54,736° donnerait un autre rapport et ne s'alignerait pas sur les tuiles.)
- Lumière principale venant du haut-gauche de l'écran, comme les sprites dessinés.
- Rendu en 2x puis réduction (bords nets). Cycles sur processeur, 96-128 échantillons, débruité.
- Blender 4.5.3 LTS, épinglé dans le workflow.

## Ajouter ou changer un décor

1. Écrire une fonction dans `rf_assets.py` (l'origine `(0, 0, 0)` est le point d'ancrage du sprite).
2. L'ajouter à `SPRITES` dans `render_all.py` avec **la taille et l'ancrage du sprite du jeu**.
3. Pousser sur une branche `art/**`, attendre le rendu, relire `art/3d-renders-output`.
