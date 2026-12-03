-- Mes tâches : structure de la base (à coller une seule fois dans Supabase > SQL Editor > Run)

-- 1. Tables
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default '',
  email text unique,
  color text not null default '#1F5136',
  created_at timestamptz not null default now()
);

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null default '#2F6B4A',
  img text not null default 'nature',
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (group_id, user_id)
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  title text not null,
  description text not null default '',
  due date,
  priority smallint not null default 2 check (priority between 1 and 3),
  assignee uuid references public.profiles(id) on delete set null,
  done boolean not null default false,
  done_at date,
  subtasks jsonb not null default '[]'::jsonb,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tasks_group_idx on public.tasks(group_id);
create index if not exists tasks_assignee_idx on public.tasks(assignee);

-- 2. Fonctions utilitaires (contournent les règles uniquement pour vérifier l'appartenance)
create or replace function public.is_member(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = g and user_id = auth.uid());
$$;

create or replace function public.shares_group(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from group_members a join group_members b on a.group_id = b.group_id
    where a.user_id = auth.uid() and b.user_id = u);
$$;

-- Profil créé automatiquement à l'inscription
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, name, email)
  values (new.id,
          coalesce(nullif(new.raw_user_meta_data->>'name', ''), split_part(new.email, '@', 1)),
          lower(new.email))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Le créateur d'un groupe en devient membre
create or replace function public.handle_new_group() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into group_members (group_id, user_id) values (new.id, new.owner) on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_group_created on public.groups;
create trigger on_group_created after insert on public.groups
  for each row execute function public.handle_new_group();

-- Date de mise à jour
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists tasks_touch on public.tasks;
create trigger tasks_touch before update on public.tasks
  for each row execute function public.touch_updated_at();

-- Ajouter une personne (déjà inscrite) à un groupe par son e-mail
create or replace function public.add_member(g uuid, member_email text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not is_member(g) then return 'forbidden'; end if;
  select id into uid from profiles where email = lower(trim(member_email));
  if uid is null then return 'not_found'; end if;
  insert into group_members (group_id, user_id) values (g, uid) on conflict do nothing;
  return 'ok';
end $$;

-- 3. Sécurité : chacun ne voit que les groupes dont il est membre
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.tasks enable row level security;

drop policy if exists "profil visible" on public.profiles;
create policy "profil visible" on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_group(id));
drop policy if exists "profil modifiable" on public.profiles;
create policy "profil modifiable" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "groupe visible" on public.groups;
create policy "groupe visible" on public.groups for select to authenticated
  using (owner = auth.uid() or public.is_member(id));
drop policy if exists "groupe créable" on public.groups;
create policy "groupe créable" on public.groups for insert to authenticated
  with check (owner = auth.uid());
drop policy if exists "groupe modifiable" on public.groups;
create policy "groupe modifiable" on public.groups for update to authenticated
  using (public.is_member(id));
drop policy if exists "groupe supprimable" on public.groups;
create policy "groupe supprimable" on public.groups for delete to authenticated
  using (owner = auth.uid());

drop policy if exists "membres visibles" on public.group_members;
create policy "membres visibles" on public.group_members for select to authenticated
  using (public.is_member(group_id));
drop policy if exists "membre retirable" on public.group_members;
create policy "membre retirable" on public.group_members for delete to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.groups g where g.id = group_id and g.owner = auth.uid()));

drop policy if exists "tâches du groupe" on public.tasks;
create policy "tâches du groupe" on public.tasks for all to authenticated
  using (public.is_member(group_id)) with check (public.is_member(group_id));

-- 4. Droits d'accès (personne de non connecté)
revoke all on public.profiles, public.groups, public.group_members, public.tasks from anon;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.groups, public.tasks to authenticated;
grant select, delete on public.group_members to authenticated;
grant execute on function public.add_member(uuid, text) to authenticated;

-- 5. Mises à jour en direct entre appareils
do $$ begin
  alter publication supabase_realtime add table public.tasks, public.groups, public.group_members;
exception when duplicate_object then null; end $$;
