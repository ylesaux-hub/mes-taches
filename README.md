# Mes tâches

Application de tâches partagées (Android et ordinateur), installable depuis le navigateur.

- Interface : `index.html`, `style.css`, `app.js` (sans outil de compilation).
- Données et connexions : Supabase (`config.js` contient l'adresse et la clé **publique** du projet).
- Structure de la base : `supabase-schema.sql`, puis `supabase-securite.sql`, puis `supabase-membres.sql`, à exécuter une fois chacun dans Supabase > SQL Editor.
- Ne jamais mettre la clé `service_role` / `secret` de Supabase dans ce dépôt (il est public).
- Hors ligne et installation : `manifest.webmanifest` et `sw.js`.

Publiée avec GitHub Pages depuis la branche `app`.
