# Fastest Finger — Game Show Buzzer

A responsive React + Vite multiplayer buzzer starter using Supabase Realtime and Storage.

## Supabase setup
1. In Supabase, open SQL Editor → New query.
2. Paste and run `supabase-setup.sql`.
3. In Project Settings → API Keys, copy the **publishable** key (never use a secret/service-role key in the browser).

## Local development
1. Copy `.env.example` to `.env`.
2. Set `VITE_SUPABASE_ANON_KEY` to your publishable key.
3. Run `npm install` then `npm run dev`.

## Deploy to Vercel
1. Upload this project to a GitHub repository.
2. In Vercel, choose Add New → Project and import that repository.
3. Add environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel Project Settings → Environment Variables.
4. Deploy. For updates, push commits to the connected GitHub repository.

## Important security note
This is a prototype starter with permissive anonymous database policies so guests can join without accounts. Room codes are not authentication. Do not use this setup for sensitive data or a public competitive service. Before public launch, replace the permissive policies with authenticated host/player permissions and enforce first-buzz locking with a database RPC/transaction. The browser's displayed winner is a quick casual-game implementation, not a tamper-proof tournament system.


## Version 2.0 quiz game
See [V2 preview setup](V2-SETUP.md) for the additive database migration, private server settings, testing and deployment. Classic Buzzer still uses the original setup.
