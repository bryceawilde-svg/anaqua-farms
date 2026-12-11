# What BoomLog is

**One line:** spray records, from the office to the cab.

BoomLog plans a pesticide application, sends it to the applicator's phone, and keeps
the finished job as an application record a farm can file — in Texas, in the TDA
format. Built by Anaqua Farms (Lyford, TX), which runs it on its own ~150 fields
before selling it.

## Who it's for

Beachhead: independent cotton, corn, grain sorghum and soybean producers in South
Texas and the Rio Grande Valley who have to keep per-field, per-application records.
The pain is TDA compliance paperwork; that's the wedge.

## Three surfaces

- **Office** (desktop) — tickets, field and chemical libraries, reports.
- **Cab** (phone PWA) — queued jobs, mix sheet, field list; works offline.
- **Gate** (public, no login) — QR posting of fields under a restricted-entry interval.

## Tiers

- **Basic** — tickets, libraries, reports.
- **Pro** — AI features (compatibility check, crop safety, adjuvant suggestions,
  advisor chat, research feed). Tier lives on `organizations.plan`.

## Stack

React 19 + Vite PWA on Netlify (`boomlog.app`) · Supabase (Postgres, PostGIS, RLS,
Auth, edge functions: `ai-assistant`, `rei-report`, `sheets-export`) · Anthropic API
via the `ai-assistant` edge function · Open-Meteo weather · EPA PPLS for label lookup ·
FarmMobile shapefiles as the main field-boundary source.

## Must be true before charging anyone

1. Plan changes only through Stripe (client can't self-upgrade).
2. RLS audited: no organization can read or write another's rows.
3. Texas LLC + EIN, Terms of Service, Privacy Policy (Bryce — not agent work).
4. Custom SMTP on boomlog.app so signup mail doesn't land in spam.

## On the horizon (not yet agent-ready)

Historian agent (pgvector search over past tickets) · FarmMobile live GPS →
geofence auto start/stop · voice/photo-to-ticket · Capacitor app-store build.
