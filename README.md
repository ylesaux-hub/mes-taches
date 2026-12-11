# Mes tâches

Application de tâches partagées (Android et ordinateur), installable depuis le navigateur.

- Interface : `index.html`, `style.css`, `app.js` (sans outil de compilation).
- Données et connexions : Supabase (`config.js` contient l'adresse et la clé **publique** du projet).
- Structure de la base : `supabase-schema.sql`, puis `supabase-securite.sql`, puis `supabase-membres.sql`, à exécuter une fois chacun dans Supabase > SQL Editor.
- Rappels et récap du matin : `supabase-rappels.sql` (base), fonction `supabase/functions/rappels/index.ts` (à créer dans Supabase > Edge Functions, vérification JWT désactivée, secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `RAPPELS_SECRET`), puis `supabase-rappels-planification.sql` (envoi chaque minute). La clé publique VAPID est aussi dans `config.js`.
- Suppression automatique des tâches terminées depuis plus d'un mois : `supabase-purge-terminees.sql` (planifiée chaque nuit avec pg_cron).
- Ne jamais mettre la clé `service_role` / `secret` de Supabase, ni la clé privée VAPID, ni RAPPELS_SECRET dans ce dépôt (il est public).
- Hors ligne et installation : `manifest.webmanifest` et `sw.js`.

Publiée avec GitHub Pages depuis la branche `app`.
