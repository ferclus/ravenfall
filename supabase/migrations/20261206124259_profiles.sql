-- RAVENFALL : profils des joueurs.
--
-- Un profil est créé automatiquement à l'inscription (Supabase Auth). Il est lisible par tous
-- (classement), mais chacun ne peut modifier que son propre pseudo : le classement (`rating`)
-- n'est modifiable que par le serveur de jeu (clé de service), jamais par un navigateur.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  rating integer not null default 1000,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (username ~ '^[[:alnum:]_-]{3,20}$')
);

comment on table public.profiles is 'Un profil par compte. Lecture publique, seul le pseudo est modifiable par son propriétaire.';
comment on column public.profiles.rating is 'Classement. Écrit uniquement par le serveur de jeu (clé de service).';

-- Pseudo unique sans tenir compte de la casse.
create unique index profiles_username_lower_key on public.profiles (lower(username));
-- Classement : meilleurs d'abord.
create index profiles_rating_idx on public.profiles (rating desc);

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Création automatique du profil à l'inscription, avec un pseudo provisoire que le joueur peut changer.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, username)
  values (new.id, 'corbeau_' || substr(replace(new.id::text, '-', ''), 1, 8));
  return new;
end;
$$;

-- Fonction de déclencheur : personne n'a à l'appeler directement depuis l'API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Sécurité : RLS activée, droits réduits au strict nécessaire.
alter table public.profiles enable row level security;

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant update (username) on public.profiles to authenticated;

create policy "Profils lisibles par tous"
  on public.profiles for select
  to anon, authenticated
  using (true);

create policy "Chacun modifie son propre profil"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
