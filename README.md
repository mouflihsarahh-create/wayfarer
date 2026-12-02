# Wayfarer

**Site :** https://wayfarer-mouflihsarahh-2917.vercel.app · **Code :** https://github.com/mouflihsarahh-create/wayfarer

Chaque modification poussée sur `main` est mise en ligne automatiquement par Vercel.

Le voyage entre amis, décidé ensemble. Built from the Drive mockups (web + mobile) and the charte graphique.

**Stack:** Vite + React 19 + TypeScript, plain CSS (charte tokens: `#F03C24`, `#111`, Inter / Inter Tight).
Free: the trip lives in `localStorage`, and "Copier le lien" puts the whole trip in the URL.
**Wayfarer Plus** (3,99 €/mois, 29 €/an, 6,99 € pass voyage): Supabase (Postgres + RLS, auth, realtime sync, private receipt storage) and Stripe Checkout via Supabase Edge Functions.

## Screens
Accueil · Tableau de bord · Le groupe · Dates · Budget · Itinéraire · Épargne (Plus) · Bagages · Formalités d'entrée · Décalage horaire · Partage des frais · Budget en direct (Plus) · Devises · Mon compte · Wayfarer Plus

## Backend
- `supabase/migrations/` — schema, security rules, helpers (already applied to project `wayfarer`).
- `supabase/functions/` — `checkout`, `billing-portal`, `stripe-webhook`, `reminders` (deployed; reminders run daily at 08:00 UTC via pg_cron).
- `supabase/seed-test-users.sql` — DEV ONLY test accounts; delete before going live.
- `.env.local` — public Supabase URL + publishable key (no secrets).
- Stripe + Resend keys and setup steps: **docs/MISE-EN-ROUTE-PAIEMENTS.md**.

## Run
The parent folder name contains an apostrophe, which breaks `npm run` on Windows (cmd.exe). Call node directly:

    npm install
    node node_modules/vite/bin/vite.js            # dev server, http://localhost:5173
    node node_modules/typescript/bin/tsc -b && node node_modules/vite/bin/vite.js build   # -> dist/

Renaming the folder (e.g. SarahsAIappFolder) makes `npm run dev` / `npm run build` work normally.
