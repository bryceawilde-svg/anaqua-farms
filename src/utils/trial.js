// New farms get a Pro preview: for their first days they see the Pro AI tools in
// the app, locked. Only a paid Pro plan can use them; the ai-assistant function
// enforces that server-side. The length is set by the database when the
// organization is created (see the pro_trial migration); this copy is only for
// wording, so keep the two in step.
export const TRIAL_DAYS = 30;

export const PRO_LOCKED_MSG = "AI tools are part of BoomLog Pro. Contact us to upgrade.";

// Days of preview left for an org, or 0 once it has ended or if it never had one.
export function trialDaysLeft(org, now = Date.now()) {
  const end = org?.trial_ends_at ? Date.parse(org.trial_ends_at) : NaN;
  if (!Number.isFinite(end) || end <= now) return 0;
  return Math.ceil((end - now) / 86400000);
}
