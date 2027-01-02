# Decisions log

Newest at the top. One entry per decision: date, the question, the answer, and who
decided. Agents read this before asking anything; if it's answered here, don't ask.

---

## 2027-01-01 — Executive covers safety-critical PRs
- The executive may merge rate/mix, REI/WPS and record-report PRs under the
  stricter checks in `ownership.md`. Migrations, edge-function deploys, security and
  money stay with Bryce. (Bryce)

## 2026-12-31 — Executive agent
- An executive agent now answers the engineering agent's questions (`needs-exec`),
  triages found issues, and merges agent PRs outside the Bryce list in
  `ownership.md`. Bryce sees only `needs-bryce`. (Bryce)
- Supersedes "agents open draft PRs only; Bryce merges" below for the executive.

## 2026-12-11 — How agents work in this repo
- Agents open draft PRs only; Bryce merges. (Bryce)
- `agent-ready` label is the only work queue. (Bryce)
- Migrations are written as files, never applied by an agent. (Bryce)

## Carried over from earlier planning
- Data is stored imperial; metric is display-only via `src/utils/units.js`.
- Inline styles from `src/utils/theme.js`; no Tailwind.
- Stripe webhook signature verification is the only thing allowed to change a plan.
- Simple over complete: e.g. one post-application observation per ticket; crop +
  category logic for chemical flags rather than per-product rules.
- Field boundaries: FarmMobile shapefile export (WGS84) is the primary source; other
  platforms go through the same import adapter.
- EPA PPLS is the label source (CDMS has no public API).
