-- Mes tâches : renforcement de la sécurité (décembre 2026)
-- À coller une seule fois dans Supabase > SQL Editor > Run. Peut être relancé sans risque.
-- Ne modifie ni ne supprime aucune donnée existante.

-- 1. Chacun ne peut changer que son prénom et sa couleur, pas son e-mail
--    (sinon quelqu'un pourrait prendre l'e-mail d'une personne pas encore inscrite
--    et être ajouté à sa place dans un groupe).
revoke update on public.profiles from authenticated;
grant update (name, color) on public.profiles to authenticated;

-- 2. Un membre peut renommer un groupe, mais pas s'en déclarer le créateur
--    (le créateur est le seul à pouvoir supprimer le groupe ou retirer des membres).
revoke update on public.groups from authenticated;
grant update (name, color, img) on public.groups to authenticated;

-- 3. Les fonctions de la base ne sont utilisables que par les personnes connectées.
revoke execute on function public.is_member(uuid), public.shares_group(uuid),
  public.add_member(uuid, text) from public, anon;
grant execute on function public.is_member(uuid), public.shares_group(uuid),
  public.add_member(uuid, text) to authenticated;

-- 4. Tâches : l'auteur est toujours la personne connectée, et une tâche ne peut être
--    assignée qu'à un membre de son groupe.
create or replace function public.tasks_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  else
    new.created_by := old.created_by;
  end if;
  if new.assignee is not null
     and (tg_op = 'INSERT' or new.assignee is distinct from old.assignee or new.group_id <> old.group_id)
     and not exists (select 1 from group_members where group_id = new.group_id and user_id = new.assignee) then
    new.assignee := null;
  end if;
  return new;
end $$;
revoke execute on function public.tasks_guard() from public, anon, authenticated;
drop trigger if exists tasks_guard on public.tasks;
create trigger tasks_guard before insert or update on public.tasks
  for each row execute function public.tasks_guard();

-- 5. Tailles maximales raisonnables (évite qu'un compte remplisse la base gratuite).
--    « not valid » : les données déjà enregistrées ne sont pas revérifiées.
alter table public.tasks drop constraint if exists tasks_title_len;
alter table public.tasks add constraint tasks_title_len check (char_length(title) <= 500) not valid;
alter table public.tasks drop constraint if exists tasks_desc_len;
alter table public.tasks add constraint tasks_desc_len check (char_length(description) <= 20000) not valid;
alter table public.tasks drop constraint if exists tasks_subtasks_size;
alter table public.tasks add constraint tasks_subtasks_size
  check (jsonb_typeof(subtasks) = 'array' and jsonb_array_length(subtasks) <= 200 and pg_column_size(subtasks) <= 100000) not valid;
alter table public.groups drop constraint if exists groups_name_len;
alter table public.groups add constraint groups_name_len check (char_length(name) <= 100) not valid;
alter table public.groups drop constraint if exists groups_fmt;
alter table public.groups add constraint groups_fmt
  check (color ~ '^#[0-9A-Fa-f]{6}$' and img ~ '^[a-z-]{1,30}$') not valid;
alter table public.profiles drop constraint if exists profiles_fmt;
alter table public.profiles add constraint profiles_fmt
  check (char_length(name) <= 60 and color ~ '^#[0-9A-Fa-f]{6}$') not valid;

select 'Sécurité renforcée : tout est en place.' as resultat;
