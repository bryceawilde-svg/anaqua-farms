# Who owns what

Every area has exactly one owner. If two agents disagree, the owner below wins.

| Agent | Runs | Owns | Never |
|---|---|---|---|
| **Executive** | Daily, before engineering | Triage, answers to `needs-exec`, review and merge of agent PRs, `brain/decisions.md` | Applies migrations, touches the live database, merges anything on the Bryce list |
| **Engineering** | Daily, early morning | Code fixes, tests, health checks, bug finding, the morning report | Merges, closes or approves PRs |
| **Test Farmer** | Daily | Using the app as a new customer and filing `from-test-farmer` issues | Code |

**Bryce** owns: the Bryce list below, money, legal, and overriding any decision.

## The executive's authority

The executive acts for Bryce on everything **except the Bryce list**. Inside its
authority it decides, labels, merges and closes without asking.

### It may, on its own
- Triage every new `agent-found` and `from-test-farmer` issue: label `agent-ready`,
  close as `wontfix`/`duplicate` with a reason, or escalate.
- Answer `needs-exec` questions, log the answer in `decisions.md`, and put the issue
  back to `agent-ready`.
- Review agent PRs (branches `agent/*`), push fixes or rebases to those branches,
  mark them ready and **merge them**, when every check passes and the PR is not on
  the Bryce list.
- Approve features and enhancements that fit `product.md`.
- Revert its own merge immediately if main's checks fail after it.

### Safety-critical PRs — the executive may merge, under stricter checks
Chemical rate and mix math, the mix sheet, REI / WPS posting, TDA and other
application-record reports and exports. (Bryce, 2027-01-01.) All of these must hold,
or it escalates with `needs-bryce`:
- The PR has tests that exercise the changed math or record logic, and they pass.
- The executive computes at least one worked example by hand, independently of the
  PR's code, and the app's output matches it exactly.
- For rate changes: all five places in CLAUDE.md rule 6 agree, checked one by one.
- For REI / TDA: the review states which records change and why the old ones were wrong.
- No label data is added, guessed or defaulted.
- At most one safety-critical merge per run, and main's checks re-run after it.

### The Bryce list — the executive reviews, recommends, and stops
1. **Migrations and the live database.** Any PR with files in `supabase/migrations/`
   or SQL to run. Bryce applies the migration, comments `applied`, and the executive
   merges on its next run.
2. **Edge functions** (`supabase/functions/`): Bryce deploys them. Same flow:
   Bryce comments `deployed`, then the executive merges.
3. **Security and money:** auth, RLS, secrets, plans/billing/Stripe.
4. **Anything that deletes customer data**, contacts customers, or changes legal text.
5. **PRs Bryce opened himself** (branches not starting with `agent/`): review and
   recommend only.

Escalations use `needs-bryce` with one comment that starts with a one-line
recommendation, so Bryce can decide by reading one sentence.
