# Preflight by Enchant

Website feedback and launch approvals for Enchant clients. Live at **https://preflight.enchant.digital**.

- **Crew** sign in with an `@enchant.digital` email, create clients and flights (a live site URL or an uploaded image/PDF).
- **Clients** review through the share link (`/f/<slug>`): pin checks to elements, record voice notes on sections (with live transcript), reply, and give a Go / No-go.
- **Launch checklist**: countdown to the launch window, systems check, crew approvals, *Clear for launch*.
- **Try it**: `/demo` is an in-memory demo on a sample store.

## Stack
React + Vite + TypeScript, Supabase (auth, Postgres, storage, realtime), hosted on Netlify.

## Develop
```bash
npm install
npm run dev
```
Supabase URL and publishable key live in `src/lib/supabase.ts` (safe to expose; data is protected by row-level security). Override with `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`.

## Database
Run `supabase/schema.sql` once in the Supabase SQL editor.

## Pinning checks to live sites
Add the snippet to the site under review (for Shopify, in `theme.liquid` on the draft theme, before `</head>`):
```html
<script src="https://preflight.enchant.digital/snippet.js" defer></script>
```
Without it, checks pin to the screen position instead of the element.

## Design
Figma: https://www.figma.com/design/AscXFH1zaKH3nVkD1wj3H0
