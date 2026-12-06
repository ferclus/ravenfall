-- RAVENFALL : historique des parties et file de recherche.
--
-- Principe de sécurité : un navigateur n'est jamais cru sur parole. Les résultats d'une partie
-- (`matches`, `match_players`) ne peuvent donc être écrits que par le serveur de jeu, avec la clé
-- de service, qui contourne la RLS. Les joueurs, eux, peuvent seulement les lire.
-- La file de recherche, au contraire, appartient au joueur : il y entre et en sort lui-même.

-- ------------------------------------------------------------------ parties terminées

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  mode text not null check (mode in ('3v3', '5v5')),
  winner text not null check (winner in ('blue', 'red', 'draw')),
  end_reason text not null check (end_reason in ('score', 'time')),
  score_blue integer not null check (score_blue >= 0),
  score_red integer not null check (score_red >= 0),
  duration_s integer not null check (duration_s >= 0),
  ended_at timestamptz not null default now(),
  -- Le vainqueur découle du score : à égalité, la partie est nulle.
  constraint matches_winner_matches_score check (
    (winner = 'draw' and score_blue = score_red)
    or (winner = 'blue' and score_blue > score_red)
    or (winner = 'red' and score_red > score_blue)
  )
);

comment on table public.matches is 'Une ligne par partie terminée. Écrite uniquement par le serveur de jeu (clé de service).';

create index matches_ended_at_idx on public.matches (ended_at desc);

-- ------------------------------------------------------------ participants d'une partie

create table public.match_players (
  match_id uuid not null references public.matches (id) on delete cascade,
  /** Place dans la partie, par exemple `blue-0` ou `red-3` (voir src/core/matchmaking.ts). */
  slot_id text not null,
  team text not null check (team in ('blue', 'red')),
  /** Compte du joueur ; null pour un bot. */
  user_id uuid references public.profiles (id) on delete set null,
  display_name text not null,
  champion_id text not null,
  kills integer not null default 0 check (kills >= 0),
  deaths integer not null default 0 check (deaths >= 0),
  primary key (match_id, slot_id)
);

comment on table public.match_players is 'Les participants (joueurs et bots) de chaque partie. user_id est nul pour un bot. Écrite uniquement par le serveur de jeu.';

-- Historique d'un joueur ; sert aussi à la clé étrangère.
create index match_players_user_id_idx on public.match_players (user_id) where user_id is not null;

-- ------------------------------------------------------------------ file de recherche

create table public.matchmaking_queue (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  mode text not null check (mode in ('3v3', '5v5')),
  joined_at timestamptz not null default now()
);

comment on table public.matchmaking_queue is 'Joueurs en recherche de partie. Le serveur de jeu forme la partie quand elle est pleine, ou après 10 s en complétant avec des bots.';

create index matchmaking_queue_mode_joined_idx on public.matchmaking_queue (mode, joined_at);

-- ------------------------------------------------------------------------- sécurité

alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.matchmaking_queue enable row level security;

revoke all on public.matches from anon, authenticated;
revoke all on public.match_players from anon, authenticated;
revoke all on public.matchmaking_queue from anon, authenticated;

-- Historique : lecture publique, aucune écriture côté navigateur.
grant select on public.matches to anon, authenticated;
grant select on public.match_players to anon, authenticated;

create policy "Parties lisibles par tous"
  on public.matches for select
  to anon, authenticated
  using (true);

create policy "Participants lisibles par tous"
  on public.match_players for select
  to anon, authenticated
  using (true);

-- File : chaque joueur voit, crée et supprime uniquement sa propre ligne (pas de modification : on sort puis on rentre).
grant select, insert, delete on public.matchmaking_queue to authenticated;

create policy "Voir sa propre recherche"
  on public.matchmaking_queue for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Lancer sa propre recherche"
  on public.matchmaking_queue for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Annuler sa propre recherche"
  on public.matchmaking_queue for delete
  to authenticated
  using ((select auth.uid()) = user_id);
