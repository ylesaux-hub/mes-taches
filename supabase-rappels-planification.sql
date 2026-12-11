-- Mes tâches : lancer l'envoi des rappels chaque minute (décembre 2026)
-- À coller dans Supabase > SQL Editor > Run, APRÈS avoir créé la fonction « rappels ».
-- Remplacer COLLER_ICI_RAPPELS_SECRET par la même valeur que le secret RAPPELS_SECRET
-- de la fonction (ne jamais enregistrer la vraie valeur dans ce dépôt public).
-- Peut être relancé sans risque (remplace la planification existante).

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Le mot de passe partagé est rangé dans le coffre-fort de Supabase (Vault)
do $$
begin
  if exists (select 1 from vault.secrets where name = 'rappels_secret') then
    perform vault.update_secret((select id from vault.secrets where name = 'rappels_secret'), 'COLLER_ICI_RAPPELS_SECRET');
  else
    perform vault.create_secret('COLLER_ICI_RAPPELS_SECRET', 'rappels_secret');
  end if;
end $$;

-- Chaque minute : appeler la fonction « rappels »
select cron.schedule('mes-taches-rappels', '* * * * *', $job$
  select net.http_post(
    url := 'https://ysrgkztdhngrragbiywj.supabase.co/functions/v1/rappels',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-rappels-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'rappels_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000);
$job$);

select 'Rappels planifiés : envoi vérifié chaque minute.' as resultat;

-- Pour arrêter les rappels : select cron.unschedule('mes-taches-rappels');
