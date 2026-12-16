// Plan helpers. The 30-day Pro trial is set by the database when a farm is
// created (see the pro_trial migration); this only reads it.

// Days of Pro trial left for an org, or 0 once it has ended or if it never had one.
export function trialDaysLeft(org, now = Date.now()) {
  const end = org?.trial_ends_at ? Date.parse(org.trial_ends_at) : NaN;
  if (!Number.isFinite(end) || end <= now) return 0;
  return Math.ceil((end - now) / 86400000);
}

// supabase.functions.invoke reports any non-2xx answer as "Edge Function returned
// a non-2xx status code". The function's own message (Pro required, trial cap
// reached) is in the response body; read it from there when it's present.
export async function aiErrorMessage(error) {
  try {
    const body = await error?.context?.json?.();
    if (body?.error) return body.error;
  } catch { /* not JSON: fall back to the generic message */ }
  return error?.message || "Something went wrong";
}
