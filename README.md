# Nexus

Application de messagerie communautaire (serveurs, salons, messages privés, vocal) — React + Vite + Supabase, avec une version desktop via Tauri.

## Démarrer

```sh
npm install
cp .env.example .env   # puis renseigner VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY
npm run dev            # http://localhost:8080
```

## Base de données

Exécuter `supabase/migrations/0001_init.sql` dans Supabase (SQL Editor). Dans Authentication → Sign In / Providers, activer Email.

## Desktop

```sh
npm run tauri:dev
npm run tauri:build
```

Les installateurs sont produits par GitHub Actions (`.github/workflows/build-desktop.yml`) sur un tag `v*`.
