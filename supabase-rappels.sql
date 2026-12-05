-- Mes tâches : rappels, récap du matin et heure d'échéance (décembre 2026)
-- À coller une seule fois dans Supabase > SQL Editor > Run. Peut être relancé sans risque.
-- Ne modifie ni ne supprime aucune donnée existante.
-- La planification « chaque minute » se fait à part (supabase-rappels-planification.sql),
-- car elle contient une valeur secrète qui ne doit pas être dans ce dépôt public.

-- 1. Nouvelles colonnes
alter table public.tasks add column if not exists remind_at timestamptz;      -- heure du rappel
alter table public.tasks add column if not exists reminded_at timestamptz;    -- rappel déjà envoyé
alter table public.tasks add column if not exists due_time time;              -- heure de l'échéance (facultative)
create index if not exists tasks_remind_idx on public.tasks(remind_at) where reminded_at is null and not done;

alter table public.profiles add column if not exists recap_hour smallint default 8;  -- heure du récap (vide = pas de récap)
alter table public.profiles add column if not exists tz text not null default 'Europe/Paris';
alter table public.profiles add column if not exists recap_sent date;           -- dernier récap envoyé
alter table public.profiles drop constraint if exists profiles_recap;
alter table public.profiles add constraint profiles_recap check (recap_hour is null or recap_hour between 0 and 23) not valid;

-- Chacun peut régler l'heure de son récap (en plus du prénom et de la couleur)
grant update (name, color, recap_hour) on public.profiles to authenticated;

-- 2. Seul le serveur marque un rappel comme envoyé ; changer l'heure du rappel le réarme
create or replace function public.tasks_remind_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.reminded_at := null;
    elsif new.remind_at is distinct from old.remind_at then
      new.reminded_at := null;
    else
      new.reminded_at := old.reminded_at;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.tasks_remind_guard() from public, anon, authenticated;
drop trigger if exists tasks_remind_guard on public.tasks;
create trigger tasks_remind_guard before insert or update on public.tasks
  for each row execute function public.tasks_remind_guard();

-- 3. Appareils qui reçoivent les notifications (un par téléphone / navigateur)
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
drop policy if exists "mes appareils" on public.push_subscriptions;
create policy "mes appareils" on public.push_subscriptions for select to authenticated
  using (user_id = auth.uid());
grant select on public.push_subscriptions to authenticated;

-- Enregistrer cet appareil (et le fuseau horaire de la personne)
create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text, p_tz text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return 'forbidden'; end if;
  if p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000
     or char_length(p_p256dh) > 200 or char_length(p_auth) > 100 then return 'invalid'; end if;
  if (select count(*) from push_subscriptions where user_id = auth.uid()) >= 10
     and not exists (select 1 from push_subscriptions s where s.endpoint = p_endpoint) then
    return 'too_many';
  end if;
  insert into push_subscriptions as s (endpoint, user_id, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  if exists (select 1 from pg_timezone_names where name = p_tz) then
    update profiles set tz = p_tz where id = auth.uid();
  end if;
  return 'ok';
end $$;

-- Retirer cet appareil
create or replace function public.delete_push(p_endpoint text) returns text
language sql security definer set search_path = public as $$
  delete from push_subscriptions s where s.endpoint = p_endpoint and s.user_id = auth.uid();
  select 'ok';
$$;

revoke execute on function public.save_push(text, text, text, text), public.delete_push(text) from public, anon;
grant execute on function public.save_push(text, text, text, text), public.delete_push(text) to authenticated;

-- 4. Côté serveur uniquement : préparer les notifications à envoyer maintenant.
--    Chaque rappel n'est rendu qu'une fois (il est marqué comme envoyé au passage).
create or replace function public.reminders_due() returns jsonb
language plpgsql security definer set search_path = public as $$
declare out jsonb := '[]'::jsonb; r record; subs jsonb; n_today int; n_late int; names text;
begin
  -- a) Rappels de tâches
  for r in
    with due as (
      update tasks t set reminded_at = now()
      where t.reminded_at is null and not t.done and t.remind_at <= now()
      returning t.id, t.title, t.due, t.due_time, t.group_id, t.remind_at, coalesce(t.assignee, t.created_by) as who
    )
    select due.*, g.name as gname, coalesce(p.tz, 'Europe/Paris') as tz
    from due join groups g on g.id = due.group_id left join profiles p on p.id = due.who
    where due.who is not null and due.remind_at > now() - interval '12 hours'
  loop
    select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
      into subs from push_subscriptions s where s.user_id = r.who;
    if jsonb_array_length(subs) > 0 then
      out := out || jsonb_build_object(
        'title', r.title,
        'body', concat_ws(' · ', 'Rappel',
                  case when r.due is null then null
                       when r.due < (now() at time zone r.tz)::date then 'en retard'
                       when r.due = (now() at time zone r.tz)::date then 'à faire aujourd''hui'
                       when r.due = (now() at time zone r.tz)::date + 1 then 'pour demain'
                       else 'pour le ' || to_char(r.due, 'DD/MM') end
                  || coalesce(' à ' || to_char(r.due_time, 'HH24:MI'), ''),
                  r.gname),
        'tag', 'task-' || r.id, 'task', r.id, 'subs', subs);
    end if;
  end loop;

  -- b) Récap du matin (une fois par jour, à l'heure choisie, dans les 3 heures qui suivent)
  for r in
    update profiles p set recap_sent = (now() at time zone p.tz)::date
    where p.recap_hour is not null
      and extract(hour from now() at time zone p.tz) between p.recap_hour and p.recap_hour + 2
      and (p.recap_sent is null or p.recap_sent < (now() at time zone p.tz)::date)
      and exists (select 1 from push_subscriptions s where s.user_id = p.id)
    returning p.id, p.tz
  loop
    select count(*) filter (where t.due = (now() at time zone r.tz)::date),
           count(*) filter (where t.due < (now() at time zone r.tz)::date),
           string_agg(t.title, ', ' order by t.due = (now() at time zone r.tz)::date desc, t.due_time nulls last, t.priority desc, t.due)
      into n_today, n_late, names
    from (select * from tasks t where t.assignee = r.id and not t.done
          and t.due <= (now() at time zone r.tz)::date
          order by t.due, t.priority desc limit 30) t;
    if n_today + n_late > 0 then
      select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
        into subs from push_subscriptions s where s.user_id = r.id;
      out := out || jsonb_build_object(
        'title', 'Ta journée : ' || concat_ws(', ',
                   case when n_today = 1 then '1 tâche' when n_today > 1 then n_today || ' tâches' end,
                   case when n_late > 0 then n_late || ' en retard' end),
        'body', left(names, 180),
        'tag', 'recap', 'task', null, 'subs', subs);
    end if;
  end loop;
  return out;
end $$;

-- Appareils qui n'existent plus (désinstallés, notifications refusées) : on les oublie
create or replace function public.forget_push(endpoints text[]) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = any(endpoints);
$$;

revoke execute on function public.reminders_due(), public.forget_push(text[]) from public, anon, authenticated;
grant execute on function public.reminders_due(), public.forget_push(text[]) to service_role;

select 'Rappels : la base est prête.' as resultat;
