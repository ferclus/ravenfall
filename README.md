# RAVENFALL

Un MOBA original en fantasy sombre, jouable directement dans le navigateur.

Inspiré des grands MOBA dans ses mécaniques générales (trois voies, jungle, bases, tours, soldats), sans reprendre aucun de leurs personnages, cartes, graphismes, noms ou interfaces. Tout l'art du jeu est dessiné par le code (Canvas 2D) : le dépôt ne contient aucune image ni aucune police externe.

> **État : prototype 0.1, mode entraînement uniquement.** Le multijoueur, les soldats, les tours, les boutiques, etc. ne sont pas encore développés (voir la [feuille de route](#feuille-de-route)).

## Lancer le jeu

Prérequis : [Node.js](https://nodejs.org) 20 ou plus récent.

```bash
npm install
npm run dev
```

Ouvrir http://localhost:5173. La page se recharge toute seule à chaque modification du code.

| Commande | Rôle |
| --- | --- |
| `npm run dev` | Serveur de développement avec rechargement automatique |
| `npm run build` | Contrôle des types, puis construction de production dans `dist/` |
| `npm run preview` | Sert `dist/` sur http://localhost:4173 |
| `npm run typecheck` | Contrôle des types TypeScript seul |
| `npm test` | Tests unitaires du cœur de jeu (sans navigateur) |
| `npm run test:e2e` | Test de bout en bout dans un vrai navigateur (voir ci-dessous) |

Le dossier `dist/` est un site statique : il se déploie tel quel sur n'importe quel hébergeur de fichiers. Sur Vercel, `vercel.json` suffit (`npm run build`, sortie dans `dist/`) : chaque push sur `main` redéploie le site.

## Jouer

| Commande | Action |
| --- | --- |
| Clic droit | Se déplacer (le trajet contourne les obstacles) |
| `Q` | Trait de corbeau, tiré vers le curseur |
| Flèches, ou curseur au bord de la fenêtre | Déplacer la caméra |
| Molette | Zoom |
| `Espace` (maintenu) | Centrer la caméra sur le héros |
| `Y` | Verrouiller / déverrouiller la caméra sur le héros |
| `H` | Entraînement : se blesser de 120 PV (pour voir la barre de vie réagir ; le héros ne meurt pas) |
| `Échap` | Pause |

Le héros, **Corvane, Faucheuse des Cendres**, n'a pour l'instant que la compétence `Q` ; `W`, `E` et `R` sont grisées. Des mannequins sont placés sur la voie du milieu et dans la jungle voisine pour tester le tir.

## Architecture

```
src/
  core/      Cœur de jeu : aucune dépendance au navigateur, au DOM ou au rendu.
    sim.ts         Simulation à pas fixe (60 Hz). L'état ne change que par apply(commande) et tick().
    arena.ts       Génération déterministe de l'arène 80×80 (symétrique à 180°).
    map.ts         Grille de tuiles et repères (bases, camps, objectifs).
    collision.ts   Collisions cercle / grille.
    pathfinding.ts Recherche de chemin sur la grille.
    abilities.ts   Données des champions et des compétences.
    training.ts    Mise en place du mode entraînement.
    iso.ts, math.ts, entities.ts
  game/      Navigateur : tout ce qui touche au Canvas et aux entrées.
    GameClient.ts  Relie entrées, simulation et rendu ; boucle d'animation.
    art/           Art procédural et découpage de la carte en sprites.
    input/         Clavier / souris et caméra libre.
    render/        Dessin de l'arène, des entités et des effets.
  ui/        React : accueil, écran de partie, interface (barre de vie, compétences).
  shared/    hudStore.ts : pont entre le jeu (qui écrit) et React (qui lit).
scripts/     build.mjs : construction et serveur de développement (esbuild).
tests/       Tests unitaires du cœur ; tests/e2e : test de bout en bout (Playwright).
```

**Principe directeur : le serveur sera l'autorité.** Le client n'envoie que des *commandes* (`move`, `cast`, `stop`) ; la simulation les valide (portée, recharge, mana, chemin existant, valeurs numériques finies) puis fait avancer l'état. En entraînement, le navigateur exécute lui-même cette simulation. En multijoueur, le même code `src/core` tournera dans un serveur Node.js (Colyseus) et les clients ne feront qu'afficher les états reçus : on ne fait jamais confiance au client pour les positions, les dégâts ou les résultats.

## Choix techniques et écarts avec la stack envisagée

La mission recommandait Phaser 3 + Vite. Le prototype utilise à la place **React + esbuild + Canvas 2D** :

- l'environnement où le prototype a été écrit n'avait pas accès au registre npm, donc Phaser et Vite ne pouvaient ni être installés ni testés ; du code écrit pour eux serait resté invérifié ;
- le cœur de jeu (`src/core`) ne dépend d'aucun moteur : le rendu pourra être remplacé (par Phaser, par WebGL…) sans le toucher ;
- le bundle de production pèse moins de 300 Kio.

Vercel héberge le site statique (voir `vercel.json`). Colyseus et Supabase ne sont **pas** encore branchés : la mission demande de les ajouter seulement quand le besoin se présente.

## Tests

- `npm test` : 29 tests du cœur (projection isométrique, génération et symétrie de l'arène, connexité des voies, collisions, recherche de chemin, compétence Q, mode entraînement).
- `npm run test:e2e` : construit le jeu, l'ouvre dans Chromium et le joue comme un joueur (accueil et sa mise en page à cinq tailles d'écran, lancement, caméra, déplacement, collision, compétence, barre de vie, pause, absence d'erreur console). Il écrit des captures dans `test-results/` (ignoré par git). Au premier usage : `npx playwright install chromium`.

## Feuille de route

Chaque étape ne commence que lorsque la précédente est suffisamment fonctionnelle.

1. ✅ Prototype jouable : accueil, entraînement, arène isométrique, héros, caméra libre, collisions, barre de vie, première compétence
2. Combat et dégâts
3. Compétences et animations
4. Soldats et tours
5. Premiers champions
6. Niveaux et expérience
7. Boutique et objets
8. Jungle et objectifs neutres
9. Bots
10. Lobby et création de parties
11. Multijoueur 5v5 (serveur autoritaire Colyseus)
12. Comptes et profils (Supabase)
13. Classements et statistiques

Modes prévus : 5 contre 5 (principal), 3 contre 3, entraînement, Conquête (plus tard).
