# Who owns what

Every area has exactly one owner. If two agents disagree, the owner below wins; if
the owner is unclear, escalate to Bryce with `needs-bryce`.

| Department | Status | Owns | May do on its own | Needs Bryce |
|---|---|---|---|---|
| **Engineering** | Active | Code in `src/`, `supabase/functions/`, new migration files | Branch, code, draft PR | Merging, applying migrations, secrets, anything in Hard Rules |
| **QA** | Planned | Tests, nightly checks against deploy previews | Open bug issues, comment on PRs | — |
| **Support / feedback** | Later (needs outside users) | Support inbox → issues | Draft replies, file issues | Sending any reply |
| **Compliance watch** | Later | TDA/EPA rule and label changes | Propose chemical-library or report changes as issues | Every change to label data or report format |
| **Growth** | Later | Outreach drafts, landing page copy | Draft only | Sending anything |

**Bryce** owns: priorities (which issues get `agent-ready`), merges, money, legal,
anything that touches a customer, and every decision logged in `decisions.md`.

## How work flows

1. Bryce labels an issue `agent-ready`. That label is the queue — nothing else is.
2. Engineering picks the oldest `agent-ready` issue with no open PR, does it, opens a
   draft PR, and comments on the issue.
3. Blocked → one clear question on the issue, label `needs-bryce`, stop.
4. Bryce answers → answer is added to `decisions.md` → issue goes back to `agent-ready`.
