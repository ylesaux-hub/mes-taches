-- Mes tâches : choisir un membre dans une liste (décembre 2026)
-- À coller une seule fois dans Supabase > SQL Editor > Run. Peut être relancé sans risque.
-- Ne modifie ni ne supprime aucune donnée existante.

-- 1. Liste des comptes pour le menu déroulant « Ajouter un membre ».
--    Réservée aux personnes connectées, et ne donne que le prénom et l'identifiant
--    (jamais l'e-mail ni rien d'autre). La table des profils reste protégée.
create or replace function public.list_accounts()
returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select x.id, x.name from (
    select p.id, coalesce(nullif(p.name, ''), split_part(p.email, '@', 1)) as name
    from profiles p
  ) x
  where auth.uid() is not null
  order by lower(x.name);
$$;

-- 2. Ajouter au groupe la personne choisie dans la liste
--    (même règle qu'avant : il faut soi-même être membre du groupe).
create or replace function public.add_member_id(g uuid, member uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(g) then return 'forbidden'; end if;
  if not exists (select 1 from profiles where id = member) then return 'not_found'; end if;
  insert into group_members (group_id, user_id) values (g, member) on conflict do nothing;
  return 'ok';
end $$;

-- 3. Seules les personnes connectées peuvent utiliser ces fonctions.
revoke execute on function public.list_accounts(), public.add_member_id(uuid, uuid) from public, anon;
grant execute on function public.list_accounts(), public.add_member_id(uuid, uuid) to authenticated;
