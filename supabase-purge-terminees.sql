-- Mes tâches : suppression automatique des tâches terminées depuis plus d'un mois (décembre 2026)
-- À coller une seule fois dans Supabase > SQL Editor > Run.
-- Peut être relancé sans risque (remplace la planification existante).
--
-- Chaque nuit vers 4 h 30 (heure de Paris), après la sauvegarde de 2 h :
-- les tâches cochées « faites » il y a plus d'un mois sont supprimées,
-- pour tout le monde (tâches partagées comprises), avec leurs sous-tâches.
-- Une tâche supprimée reste récupérable pendant 30 jours dans les sauvegardes.

create extension if not exists pg_cron;

-- Tâches terminées avant que la date de fin existe : on prend la date de dernière modification
update public.tasks set done_at = updated_at::date where done and done_at is null;

create or replace function public.purge_terminees() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from tasks
  where done
    and coalesce(done_at, updated_at::date) < current_date - interval '1 month';
  get diagnostics n = row_count;
  return n;
end $$;
-- Réservée au serveur : personne ne peut l'appeler depuis l'appli
revoke all on function public.purge_terminees() from public, anon, authenticated;

select cron.schedule('mes-taches-purge-terminees', '30 3 * * *', 'select public.purge_terminees()');

select 'Purge planifiée : chaque nuit, suppression des tâches terminées depuis plus d''un mois.' as resultat;

-- Pour arrêter la suppression automatique : select cron.unschedule('mes-taches-purge-terminees');
