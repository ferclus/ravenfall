# RAVENFALL

Un MOBA original en fantasy sombre, jouable directement dans le navigateur.

Inspiré des grands MOBA dans ses mécaniques générales (trois voies, jungle, bases, tours, soldats), sans reprendre aucun de leurs personnages, cartes, graphismes, noms ou interfaces. Tout l'art est fabriqué par du code : le sol, les falaises et les effets sont peints en Canvas 2D au lancement, les décors, les cœurs de base, le héros et le mannequin sont des modèles 3D générés par script et rendus par Blender (voir [Art](#art)). Le dépôt ne contient aucune image ou police venue d'ailleurs ; sa seule image est la planche de sprites rendus, `public/sprites/atlas.png`.

> **État : prototype 0.4, entraînement et parties 3 contre 3 / 5 contre 5 contre des bots.** On peut se déplacer, attaquer, jouer le kit complet de Corvane (passive, trois compétences, ultime), tuer des mannequins, mourir, et jouer une partie complète avec score et fin de match. Le vrai multijoueur, les soldats, les tours, les boutiques, etc. ne sont pas encore développés (voir la [feuille de route](#feuille-de-route)).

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
| Clic droit | Sur le sol : se déplacer (le trajet contourne les obstacles). Sur un ennemi : le poursuivre et l'attaquer jusqu'à sa mort |
| `C` (maintenu) | Afficher la portée d'attaque du héros |
| `Q` | Trait de corbeau, tiré vers le curseur |
| `W` | Envol : bond vers le curseur |
| `E` | Nuée de cendres : zone posée au curseur |
| `R` | Cortège funèbre : ultime, sur l'ennemi sous le curseur (ou déjà visé) |
| Flèches, ou curseur au bord de la fenêtre | Déplacer la caméra |
| Molette | Zoom |
| `Espace` (maintenu) | Centrer la caméra sur le héros |
| `Y` | Verrouiller / déverrouiller la caméra sur le héros |
| `H` | Entraînement : s'infliger 120 dégâts purs (la barre de vie réagit ; si la vie tombe à zéro, le héros meurt) |
| `Échap` | Pause |

Le héros est **Corvane, Faucheuse des Cendres**. Survoler une compétence dans la barre du bas affiche son infobulle (coût, recharge, chiffres réels). Des mannequins sont placés sur la voie du milieu (sans protection) et dans la jungle voisine (armure et résistance magique de 40) pour tester les dégâts. Survoler un ennemi affiche sa vie et ses résistances.

### Le kit de Corvane

| | Nom | Effet | Mana | Recharge |
| --- | --- | --- | --- | --- |
| Passive | Plume de cendre | Toute 3ᵉ attaque de base consécutive sur la même cible (série interrompue après 4 s) inflige 45 dégâts magiques de plus | | |
| `Q` | Trait de corbeau | Projectile tiré vers le curseur : 85 dégâts magiques au premier ennemi touché | 40 | 3,5 s |
| `W` | Envol | Bond de 450 unités vers le curseur (vitesse 1800 : environ 0,25 s), arrêté net par un mur | 50 | 9 s |
| `E` | Nuée de cendres | Zone de 170 unités de rayon posée à 700 unités au plus ; elle éclate 0,6 s plus tard : 70 dégâts magiques à tous les ennemis dedans et 40 % de ralentissement pendant 2 s | 60 | 8 s |
| `R` | Cortège funèbre | Vol de corbeaux qui poursuit un ennemi visé (portée 650) : 150 dégâts magiques + 35 % de sa vie manquante | 100 | 40 s |

Les compétences sont décrites par des données (`src/core/abilities.ts`) et rangées en quatre types réutilisables par les futurs champions : *projectile directionnel*, *bond*, *zone retardée* (avec ralentissement facultatif) et *projectile à tête chercheuse*. Les règles communes :

- **Refus sans coût** : une compétence refusée (en recharge, pas assez de mana, pas de cible, cible trop loin, héros à terre) ne coûte ni mana ni recharge, et le joueur en voit la raison à l'écran.
- **Bond** : il suit une vitesse finie (ce n'est pas une téléportation), s'arrête contre un mur, et le héros n'attaque ni ne marche pendant qu'il dure ; un ordre donné entre-temps est exécuté à l'arrivée.
- **Zone** : l'annonce au sol est visible pendant 0,6 s, puis les dégâts sont calculés par la simulation à l'instant de l'éclatement, pour tous les ennemis dont le bord touche la zone, jamais les alliés. Elle éclate même si son lanceur est tombé entre-temps.
- **Ralentissement** : le plus fort l'emporte, jamais de cumul, jamais plus de 90 % ; relancer la même compétence rafraîchit la durée. Il ne vise que les héros.
- **Mort** : mourir remet à zéro le bond, les ralentissements et la série de la passive.

### Parties 3 contre 3 et 5 contre 5

Depuis l'accueil, **Jouer** ouvre le lobby : on choisit le mode et son pseudo, puis **Chercher une partie**. La recherche passe par une vraie file d'attente (`src/core/matchmaking.ts`) :

- si assez de joueurs sont en file pour remplir les deux équipes, la partie démarre aussitôt ;
- sinon, **au bout de 10 secondes**, elle démarre quand même et des **bots** complètent chaque équipe. Hors ligne, personne d'autre n'est connecté : c'est donc toujours le cas aujourd'hui. On peut annuler à tout moment.

Une partie se joue comme l'entraînement (mêmes commandes). Votre héros apparaît côté bleu avec vos coéquipiers, les bots se répartissent sur les trois voies (en 5 contre 5, le milieu et le haut sont doublés). Le tableau des scores s'ouvre en maintenant `Tab`.

- **Victoire (provisoire)** : il n'y a pas encore de tours ni de cœur à détruire. La première équipe à atteindre **15 éliminations (3 contre 3)** ou **30 (5 contre 5)** gagne ; à la fin du temps imparti (10 min, 15 min), c'est l'équipe qui en a le plus ; à égalité, la partie est nulle.
- **Bots** (`src/core/bot.ts`) : un bot n'a aucun privilège. Il lit l'état de la partie, puis envoie les mêmes commandes qu'un joueur (`move`, `attack`, `cast`) à la simulation, qui les valide : il respecte portées, recharges et mana. Il suit sa voie, engage l'ennemi le plus proche, vise devant sa cible, se replie quand sa vie est basse, et repart de sa base quand il réapparaît.

### Règles de combat

- **Attaque de base** : Corvane frappe de loin (portée 575, 0,85 attaque par seconde, 58 dégâts physiques) avec un projectile qui poursuit sa cible et ne la rate jamais ; si la cible meurt avant l'impact, il disparaît. Le héros s'approche tout seul jusqu'à portée, puis frappe tant que l'ordre tient. Un ordre de déplacement l'annule.
- **Dégâts** : trois types, *physiques* (réduits par l'armure), *magiques* (réduits par la résistance magique) et *purs* (jamais réduits). Le multiplicateur est `100 / (100 + résistance)`, arrondi à l'entier le plus proche, avec 1 dégât au minimum.
- **Mort** : un héros tombé réapparaît à sa base au bout de 5 s, vie et mana pleins ; un mannequin revient au bout de 3 s. Chaque héros compte ses éliminations et ses morts.
- **Autorité** : un seul endroit de la simulation (`dealDamage`) retire de la vie. Le client ne fait que demander (« attaque cette cible », « lance Q ») ; il n'applique jamais de dégâts lui-même.

## Architecture

```
src/
  core/      Cœur de jeu : aucune dépendance au navigateur, au DOM ou au rendu.
    sim.ts         Simulation à pas fixe (60 Hz). L'état ne change que par apply(commande) et tick().
    arena.ts       Génération déterministe de l'arène 80×80 (symétrique à 180°).
    map.ts         Grille de tuiles et repères (bases, camps, objectifs).
    collision.ts   Collisions cercle / grille.
    pathfinding.ts Recherche de chemin sur la grille.
    combat.ts      Formules pures : réduction des dégâts, portée d'attaque.
    abilities.ts   Données des champions : attaque de base, passive, compétences (4 types), descriptions.
    training.ts    Mise en place du mode entraînement.
    matchmaking.ts File d'attente (10 s puis bots) et composition des équipes 3v3 / 5v5.
    match.ts       Une partie : héros de chaque place, bots, score, fin de match.
    bot.ts         Les bots : mêmes commandes qu'un joueur, aucune triche.
    lanes.ts       Itinéraires des trois voies et voie confiée à chaque place.
    iso.ts, math.ts, entities.ts
  game/      Navigateur : tout ce qui touche au Canvas et aux entrées.
    GameClient.ts  Relie entrées, simulation et rendu ; boucle d'animation.
    art/           Art procédural, sprites 3D (rendered.ts) et découpage de la carte en sprites.
    input/         Clavier / souris et caméra libre.
    render/        Dessin de l'arène, des entités et des effets ; Animator.ts : poses des héros (marche, coup de bâton, bond, coup reçu, réapparition).
  ui/        React : accueil, lobby (recherche de partie), écran de partie, interface (barre de vie, compétences, score).
  shared/    hudStore.ts : pont entre le jeu (qui écrit) et React (qui lit).
public/      Fichiers servis tels quels : sprites/ = planche de sprites 3D (atlas.png + atlas.json).
art/blender/ Scripts Blender (Python) qui modélisent et rendent les sprites 3D.
scripts/     build.mjs : construction et serveur de développement (esbuild).
supabase/    Base de données : migrations SQL et notice (voir supabase/README.md).
tests/       Tests unitaires du cœur ; tests/e2e : test de bout en bout (Playwright).
```

**Principe directeur : le serveur sera l'autorité.** Le client n'envoie que des *commandes* (`move`, `attack`, `cast`, `stop`) ; la simulation les valide (héros en vie, cible ennemie et vivante, recharge, mana, chemin existant, valeurs numériques finies) puis fait avancer l'état. En entraînement, le navigateur exécute lui-même cette simulation. En multijoueur, le même code `src/core` tournera dans un serveur Node.js (Colyseus) et les clients ne feront qu'afficher les états reçus : on ne fait jamais confiance au client pour les positions, les dégâts ou les résultats.

## Choix techniques et écarts avec la stack envisagée

La mission recommandait Phaser 3 + Vite. Le prototype utilise à la place **React + esbuild + Canvas 2D** :

- l'environnement où le prototype a été écrit n'avait pas accès au registre npm, donc Phaser et Vite ne pouvaient ni être installés ni testés ; du code écrit pour eux serait resté invérifié ;
- le cœur de jeu (`src/core`) ne dépend d'aucun moteur : le rendu pourra être remplacé (par Phaser, par WebGL…) sans le toucher ;
- le code de production (JavaScript et CSS) pèse environ 300 Kio ; les sprites 3D ajoutent une image de 390 Kio, chargée une fois au lancement.

Vercel héberge le site statique (voir `vercel.json`). Colyseus n'est **pas** encore branché : la mission demande de l'ajouter seulement quand le besoin se présente. Supabase a son schéma (profils, parties, file de recherche, voir [`supabase/README.md`](supabase/README.md)) mais le jeu ne s'y connecte pas encore : tout fonctionne hors ligne, sans compte.

## Art

Le jeu peint d'abord tout son atlas lui-même (`src/game/art/painters.ts`). Au lancement, `rendered.ts` superpose à cet atlas les sprites 3D de même nom, même taille et même point d'ancrage : cœurs de base, 6 arbres, 6 rochers, Corvane, mannequin. Le sol, les falaises, les anneaux et les effets restent procéduraux.

- **Plan B** : si `public/sprites/` est introuvable, trop lent à charger (5 s) ou incohérent avec l'atlas (taille différente), le jeu démarre avec l'art procédural, sans erreur. Le jeu n'affiche rien avant d'avoir ses sprites définitifs, pour qu'on ne voie pas le style changer en cours de route.
- **Fabrication des sprites** : les modèles sont construits par code dans `art/blender/` (aucun fichier 3D externe) et rendus en projection isométrique 2:1 par Blender, sur GitHub Actions : rien à installer sur votre PC. Détails et repères techniques : [`art/blender/README.md`](art/blender/README.md).
- **Refaire les sprites** : onglet *Actions* du dépôt, workflow « Rendus Blender 3D », *Run workflow*. Il ne tourne jamais tout seul sur `main` (seulement à la main, ou sur une branche `art/**` qui modifie `art/blender/`). Le résultat est copié sur la branche `art/3d-renders-output` : récupérez-y `atlas.png` et `atlas.json`, placez-les dans `public/sprites/` et commitez.

## Tests


- `npm test` : 124 tests (projection isométrique, génération et symétrie de l'arène, connexité des voies, collisions, recherche de chemin, mode entraînement ; combat : réduction des dégâts, portée, cadence, projectiles, ordres refusés, morts, réapparitions ; kit de Corvane : passive, bond contre les murs, zone et son délai, ralentissement, ultime ciblé, refus sans coût, cohérence des descriptions avec les chiffres ; poses d'animation des héros ; matchmaking : file d'attente, délai de 10 s, composition des équipes ; parties : voies, apparitions, bots, score, fin de match, déterminisme).
- `npm run test:e2e` : construit le jeu, l'ouvre dans Chromium et le joue comme un joueur (accueil et sa mise en page à cinq tailles d'écran, lancement, caméra, déplacement, collision, compétence Q, bond W (distance, vitesse, coût), zone E (annonce visible, éclatement après 0,6 s, dégâts), ultime R (refus sans cible, dégâts exacts), infobulles, passive (3ᵉ coup renforcé, cycle suivant), combat contre un mannequin du survol à l'élimination, cercle de portée, barre de vie, mort et réapparition du héros, pause, recherche de partie (compte à rebours, annulation, bots après 10 s), parties 3 contre 3 et 5 contre 5 (équipes, score, tableau des scores, fin de partie, « Rejouer », abandon), réglage « réduire les animations » (l'écran ne tremble plus), chargement des sprites 3D et repli sur l'art procédural quand l'image manque, absence d'erreur console). Il écrit des captures dans `test-results/` (ignoré par git). Au premier usage : `npx playwright install chromium`.

## Feuille de route

Chaque étape ne commence que lorsque la précédente est suffisamment fonctionnelle.

1. ✅ Prototype jouable : accueil, entraînement, arène isométrique, héros, caméra libre, collisions, barre de vie, première compétence
2. ✅ Combat et dégâts : attaque de base, types de dégâts et résistances, mort et réapparition, éliminations
3. ✅ Compétences et animations : passive, bond, zone, ultime, effets d'état, poses et effets visuels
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
