# Base de données (Supabase)

Projet Supabase **ravenfall** (offre gratuite, région eu-west-3) : `https://sxkupnfgybibyjtztnzs.supabase.co`.
Cette adresse est publique ; ce qui ne l'est pas, ce sont les clés secrètes, qui **ne doivent jamais entrer dans ce dépôt**.

> **État : le schéma existe, le jeu ne s'en sert pas encore.** Aujourd'hui le jeu fonctionne entièrement hors ligne : la file d'attente (`src/core/matchmaking.ts`) tourne dans le navigateur. La base attend l'étape « Comptes et profils » de la feuille de route, puis le serveur multijoueur.

## Tables

| Table | Rôle | Qui peut écrire |
| --- | --- | --- |
| `profiles` | Un profil par compte : pseudo, classement (`rating`, 1000 au départ). Créé automatiquement à l'inscription. | Le joueur modifie **son pseudo** seulement ; le classement n'est écrit que par le serveur de jeu. |
| `matches` | Une ligne par partie terminée : mode (`3v3` / `5v5`), vainqueur, score, durée, raison de fin. | Le serveur de jeu seulement. |
| `match_players` | Les participants de chaque partie, joueurs et bots (`user_id` est nul pour un bot) : équipe, champion, éliminations, morts. | Le serveur de jeu seulement. |
| `matchmaking_queue` | Joueurs en recherche de partie : mode et heure d'arrivée. | Chaque joueur crée et supprime **sa propre** ligne. |

Le serveur de jeu formera la partie quand la file est pleine, ou 10 secondes après l'arrivée du premier joueur en complétant avec des bots : c'est exactement la règle déjà codée et testée dans `src/core/matchmaking.ts`.

## Sécurité

- La sécurité par ligne (RLS) est activée sur les quatre tables, et les droits par défaut des rôles `anon` et `authenticated` sont retirés avant d'accorder seulement le nécessaire.
- Le profil, l'historique et le classement sont lisibles par tous ; personne ne peut écrire un résultat de partie depuis un navigateur (sinon n'importe qui pourrait se donner la victoire).
- La clé publique (« publishable ») est faite pour être dans le navigateur : c'est la RLS qui protège les données. La clé de service contourne la RLS : elle ne doit exister que sur le serveur de jeu, dans ses variables d'environnement.
- Contrôle effectué à la création : l'analyse de sécurité de Supabase ne signale aucun problème.

## Rejouer le schéma

Les fichiers de `migrations/` sont dans l'ordre et portent les mêmes versions que celles enregistrées dans le projet. Pour recréer la base ailleurs : ouvrir l'éditeur SQL d'un nouveau projet Supabase et les exécuter l'un après l'autre, ou utiliser la [CLI Supabase](https://supabase.com/docs/guides/local-development) (`supabase link`, puis `supabase db push`).
