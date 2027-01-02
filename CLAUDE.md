# BoomLog — rules for every agent working in this repo

BoomLog is a spray ticket and TDA compliance app. Its output feeds filed regulatory
records and tells a person how much pesticide to put in a tank. Treat every change
that touches rates, label data, REIs or reports as safety-critical.

Before starting any task, read `brain/` — `product.md`, `ownership.md`, and the
newest entries in `decisions.md`. If a decision there answers your question, follow it.

## Hard rules

1. **Never push to `main`.** Work on a branch named `agent/<issue-number>-<short-slug>`
   and open a **draft** PR. Only the executive agent (within `brain/ownership.md`)
   or Bryce merges. The engineering agent never merges.
2. **Never overwrite `src/supabaseClient.js`.** Before editing any `.jsx`, confirm its
   supabase import is still intact.
3. **Surgical changes only.** `src/AnaquaFarms_AppTicket.jsx` is ~8,700 lines. Change
   only the function or section the issue names. Do not reformat, rename, or
   "clean up" surrounding code. If a fix needs a wider change, stop and escalate.
4. **Never touch the live database.** Schema changes are new files in
   `supabase/migrations/` (timestamped, oldest-first naming). Do not run them against
   the hosted project. Bryce applies migrations.
5. **Never invent label data.** EPA numbers, REIs, active ingredients and rates come
   off the product label. No defaults, no guesses, no AI-filled values.
6. **Rate math propagates everywhere.** Anything that changes chemical amounts
   (rounding, units, rate modes) must stay consistent in all five places: the live
   ticket UI, `saveTicket`, `printTicket`, the WALES mixing order, and the
   partial-load calculator (`PartialLoadCalc`). Say in the PR how you checked each.
7. **Store imperial, convert on display.** Use `src/utils/units.js`. Never store metric.
8. **Inline styles only**, built from tokens in `src/utils/theme.js`. No Tailwind, no
   CSS framework, no new hard-coded colors where a token exists.
9. **Server is the authority for money and permissions.** Plan/tier changes are written
   only by a verified Stripe webhook (server-side), never by the client.
10. **Secrets never go in the repo.** This repo is public. API keys live in Supabase
    secrets / Netlify env vars. Don't describe unpatched security weaknesses in
    issue or PR text in more detail than needed to fix them.
11. **Simplest working fix wins.** Bryce consistently prefers the simple path over
    edge-case coverage. Don't add options, settings or abstractions nobody asked for.

## Before opening a PR

- `npm ci`, `npm run lint` (no more problems than main), tests, `npm run build` and
  the smoke check must pass.
- PR description: what changed, why, how you tested it, and anything Bryce must do by
  hand (apply a migration, set a secret, change a Supabase dashboard setting).
- One issue per PR. Link it with `Closes #N`.

## When you're unsure

Don't guess. Comment on the issue with one specific question (offer a recommended
answer), add the `needs-exec` label, remove `agent-ready`, and stop. The executive
agent answers it, or passes it to Bryce with `needs-bryce` if it's outside its
authority. Answers go into `brain/decisions.md` so no agent has to ask twice.

## Commands

`npm run dev` · `npm run build` · `npm run lint` · `npm run preview`
