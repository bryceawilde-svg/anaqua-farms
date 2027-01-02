# Decisions log

Newest at the top. One entry per decision: date, the question, the answer, and who
decided. Agents read this before asking anything; if it's answered here, don't ask.

---

## 2027-01-02 — Approved-but-held PRs; weather copy
- An exec-approved PR that was held only by a run limit (4 merges, one
  safety-critical merge, or missing authority) is merged on a later run after
  re-running all checks, even if its review marker is at the current head. #74
  (mix sheet formatting) is approved and waits on this. (Exec)
- Onboarding/Help weather text says what the app does (the cab records weather at
  Start); no auto-filled weather on tickets (#79, option 1). (Exec)

## 2027-01-01 — Releases: live on merge
- Keep deploying main to boomlog.app on every merge (Netlify); no weekly release
  branch. Each fix ships on its own so a bad merge is easy to spot and revert; tests
  and the smoke check run before each merge and on main after it. (Bryce)
- Triage: metric tank/rate bug (#105), drift tolerance (#101) and REI posting
  window (#103) go first in the queue; #103 takes the no-migration fix and needs
  Bryce to deploy the edge function. (Exec)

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
