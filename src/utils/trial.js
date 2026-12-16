// The Pro trial every new farm gets. The length is set server-side when the
// organization row is created (see the pro_trial migration); this copy is only
// for wording on the page, so keep the two in step.
export const TRIAL_DAYS = 30;

// Days of Pro trial left for an org, or 0 once it has ended or if it never had one.
export function trialDaysLeft(org, now = Date.now()) {
  const end = org?.trial_ends_at ? Date.parse(org.trial_ends_at) : NaN;
  if (!Number.isFinite(end) || end <= now) return 0;
  return Math.ceil((end - now) / 86400000);
}

// Pro features are on for a paid Pro plan or a running trial.
export const hasPro = (org) => org?.plan === "pro" || trialDaysLeft(org) > 0;
