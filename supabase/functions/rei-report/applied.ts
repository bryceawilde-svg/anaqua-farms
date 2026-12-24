// Which fields on a ticket belong on the posting, and how. No Deno or network here,
// so it is unit-tested from tests/unit. Same rule as sprayRecordDate() in
// src/fieldFilters.js, plus the one case the posting must show that a record
// doesn't: a cab field that was started but never stopped.
//
//   "applied"    sprayed: a cab field with a stop time, or any field of a ticket that
//                never went to the cab or is completed (timed off its own times)
//   "unfinished" started in the cab with no stop logged: the REI can't be timed, so it
//                is posted with no end and reads "ask the office", never clear
//   "skip"       not sprayed: queued, not started yet, or dated after today

export type AppliedKind = "applied" | "unfinished" | "skip";

export function appliedKind(
  t: { team_view?: boolean | null; queue_status?: string | null; date?: string | null },
  fs: { actualTimeStart?: string; actualTimeEnd?: string; actualDateStart?: string; actualDateEnd?: string } | undefined,
  today: string,
): AppliedKind {
  const date = fs?.actualDateEnd || fs?.actualDateStart || t.date || "";
  if (date && date > today) return "skip";
  if (fs?.actualTimeEnd) return "applied";
  const inCab = !!t.team_view && t.queue_status !== "completed";
  if (!inCab) return "applied";
  return fs?.actualTimeStart ? "unfinished" : "skip";
}
