// Public REI posting — what a worker sees after scanning the QR at a field gate.
// Laid out like the old REI Google Sheet: one line per product per field, red while
// that line's re-entry time is still ahead.
//
// Deliberately standalone: no supabase client, no auth, no app imports. The only
// thing it can reach is the rei-report function with the token from the URL, so a
// leaked posting link cannot be walked back into the rest of BoomLog.
//
// Re-entry verdicts are recomputed from the returned instants on every tick, so
// the page is live rather than a snapshot of whenever it was generated.

import { useEffect, useMemo, useState } from "react";

const FUNCTION_URL = "https://mlxaljozizaarvdcssew.supabase.co/functions/v1/rei-report";

const REFETCH_MS = 5 * 60 * 1000;
const TICK_MS    = 15 * 1000;

const C = {
  canvas: "#e4e9df", card: "#ffffff", line: "#dbe1d6",
  ink: "#16211b", ink2: "#54635a", mut: "#94a399",
  green: "#167a45", tintGreen: "#e8f3ec",
  red: "#b4452f", tintRed: "#fbece8",
  amber: "#b9810f", tintAmber: "#faf1da",
  // Sheet look: grid lines, header bar and the light-red fill the REI sheet used.
  grid: "#d0d7cc", head: "#2f4a3a", rowRed: "#f4c7c3", rowAmber: "#fce8b2",
};

function fmtWhen(iso, tz) {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz, month: "numeric", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

function fmtDay(ymd, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || "");
  if (!m) return ymd || "";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz, month: "numeric", day: "numeric", year: "numeric",
    }).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)));
  } catch {
    return ymd;
  }
}

// The SDS link is typed in by hand and rendered as an anchor on a public page,
// so anything that is not plain http(s) is not a link.
function safeUrl(raw) {
  try {
    const u = new URL(String(raw ?? "").trim());
    return (u.protocol === "http:" || u.protocol === "https:") ? u.href : null;
  } catch {
    return null;
  }
}

function fmtRemaining(ms) {
  const mins = Math.ceil(ms / 60000);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60), m = mins % 60;
  if (h < 24) return m ? `${h} hr ${m} min` : `${h} hr`;
  const d = Math.floor(h / 24), rh = h % 24;
  return rh ? `${d} day${d > 1 ? "s" : ""} ${rh} hr` : `${d} day${d > 1 ? "s" : ""}`;
}

export default function ReiPosting({ token }) {
  const [data,  setData]  = useState(null);
  const [error, setError] = useState(null);
  const [now,   setNow]   = useState(() => Date.now());
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    let alive = true;
    fetch(`${FUNCTION_URL}?t=${encodeURIComponent(token)}`, { cache: "no-store", signal: abort.signal })
      .then(res => res.json().catch(() => ({})).then(body => ({ ok: res.ok, body })))
      .then(({ ok, body }) => {
        if (!alive) return;
        if (!ok) { setError(body.error || "This posting is unavailable."); return; }
        setData(body);
        setError(null);
      })
      .catch(() => {
        if (alive) setError("Could not reach the server. Check your signal and try again.");
      });
    return () => { alive = false; abort.abort(); };
  }, [token, reload]);

  useEffect(() => {
    if (data?.org?.name) document.title = `Field re-entry — ${data.org.name}`;
  }, [data]);

  // Re-evaluate the verdicts on a short tick, re-read the records on a long one, and
  // do both the moment a phone that was asleep in a pocket comes back to the page.
  useEffect(() => {
    const tick    = setInterval(() => setNow(Date.now()), TICK_MS);
    const refetch = setInterval(() => setReload(n => n + 1), REFETCH_MS);
    const onShow  = () => {
      if (document.hidden) return;
      setNow(Date.now());
      setReload(n => n + 1);
    };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(tick); clearInterval(refetch); document.removeEventListener("visibilitychange", onShow); };
  }, []);

  const tz = data?.org?.timezone || "UTC";

  // One line per product per field, as the old REI sheet had it. A line is red
  // while its own re-entry instant is still ahead; an unreadable REI is amber and
  // never reads as clear.
  const lines = useMemo(() => (data?.applications ?? []).map(a => {
    const until = a.restrictedUntil ? new Date(a.restrictedUntil).getTime() : null;
    // No end time means no instant to count from: that is not the same as clear.
    const status = !a.reiKnown ? "unknown"
                 : !until      ? "untimed"
                 : until > now ? "restricted" : "clear";
    return { ...a, until, status };
  }), [data, now]);

  // Field-level count for the header: a field is out while any line on it is.
  const summary = useMemo(() => {
    const out = new Map();
    for (const l of lines) {
      const cur = out.get(l.field) || { restricted: false, unknown: false };
      if (l.status === "restricted") cur.restricted = true;
      if (l.status === "unknown" || l.status === "untimed") cur.unknown = true;
      out.set(l.field, cur);
    }
    const vals = [...out.values()];
    const nextClear = lines.filter(l => l.status === "restricted").map(l => l.until).sort((a, b) => a - b)[0];
    return {
      restricted: vals.filter(v => v.restricted).length,
      unknown:    vals.filter(v => v.unknown && !v.restricted).length,
      nextClear,
    };
  }, [lines]);

  if (error) {
    return (
      <Shell>
        <div style={{ ...card, borderColor: C.red, background: C.tintRed, textAlign: "center", maxWidth: 520, margin: "0 auto" }}>
          <div style={{ fontSize: 17, fontWeight: 800, color: C.red, marginBottom: 6 }}>Posting unavailable</div>
          <div style={{ fontSize: 14, color: C.ink2 }}>{error}</div>
        </div>
      </Shell>
    );
  }

  if (!data) {
    return <Shell><div style={{ ...card, textAlign: "center", color: C.mut, fontSize: 14, maxWidth: 520, margin: "0 auto" }}>Loading field status…</div></Shell>;
  }

  return (
    <Shell>
      <div style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: C.ink2 }}>{data.org.name}</div>
        <div style={{ fontSize: 20, fontWeight: 800, color: C.ink, lineHeight: 1.2 }}>REI Field Re-Entry Report</div>
        <div style={{ fontSize: 12.5, color: C.ink2, marginTop: 3 }}>
          Live as of {fmtWhen(new Date(now).toISOString(), tz)} · {lines.length} application line{lines.length === 1 ? "" : "s"} · last {data.windowDays} days
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", alignItems: "center", marginTop: 7, fontSize: 12.5, color: C.ink2 }}>
          <Legend bg={C.rowRed} label="Red = still restricted — do not enter" />
          <Legend bg={C.rowAmber} label="Amber = REI or finish time not recorded — treat as restricted" />
          <Legend bg="#fff" label="No color = safe to enter" />
        </div>
      </div>

      {!data.org.timezoneSet && (
        <Banner tone="amber">
          This farm has not set its time zone, so re-entry times are shown in UTC and may be
          hours off. Ask the office to set it in BoomLog before relying on this posting.
        </Banner>
      )}

      <div style={{
        background: summary.restricted || summary.unknown ? C.tintRed : C.tintGreen,
        border: `1.5px solid ${summary.restricted || summary.unknown ? C.red : C.green}`,
        borderRadius: 8, padding: "8px 12px", marginBottom: 10,
        fontSize: 14, fontWeight: 800, color: summary.restricted || summary.unknown ? C.red : C.green,
      }}>
        {summary.restricted === 0 && summary.unknown === 0
          ? "No fields are restricted right now."
          : <>
              {summary.restricted > 0 && `${summary.restricted} field${summary.restricted > 1 ? "s" : ""} restricted`}
              {summary.restricted > 0 && summary.unknown > 0 && " · "}
              {summary.unknown > 0 && `${summary.unknown} more to check with the office`}
              {summary.nextClear && (
                <span style={{ fontWeight: 600, color: C.ink2 }}>
                  {" "}· next line clears in {fmtRemaining(summary.nextClear - now)}
                </span>
              )}
            </>}
      </div>

      <ReiTable lines={lines} now={now} tz={tz} />

      <PostingContacts contacts={data.postingContacts} />

      <div style={{ fontSize: 11.5, color: C.mut, lineHeight: 1.5, marginTop: 14, paddingBottom: 24, maxWidth: 900 }}>
        Re-entry times are the minimum interval stated on each product label, measured from the
        end of application. Where a tank mix was applied, stay out until every line for that field
        is clear. Applications stay on this posting for at least {data.displayDaysAfterRei ?? 30} days
        after their re-entry interval ends. This is not a substitute for the product label.
      </div>
    </Shell>
  );
}

function Legend({ bg, label }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
      <span style={{ width: 13, height: 13, background: bg, border: `1px solid ${C.grid}`, borderRadius: 2, flexShrink: 0 }} />
      {label}
    </span>
  );
}

// The sheet's columns, plus a live "Time left" and the SDS link the display needs.
const COLS = [
  { key: "date",    label: "Date" },
  { key: "start",   label: "Start Time" },
  { key: "end",     label: "Stop Time" },
  { key: "field",   label: "Location / Field", sticky: true },
  { key: "acres",   label: "Acres", num: true },
  { key: "crop",    label: "Crop / Site" },
  { key: "pest",    label: "Target Pest" },
  { key: "product", label: "Product Name" },
  { key: "ai",      label: "Active Ingredient" },
  { key: "epa",     label: "EPA Reg #" },
  { key: "rate",    label: "Rate / Acre" },
  { key: "total",   label: "Total Applied" },
  { key: "rei",     label: "REI" },
  { key: "reentry", label: "Earliest Re-Entry" },
  { key: "left",    label: "Time Left" },
  { key: "sds",     label: "SDS" },
];

function ReiTable({ lines, now, tz }) {
  if (!lines.length) {
    return (
      <div style={{ ...card, color: C.mut, fontSize: 13.5, textAlign: "center" }}>
        No applications on record for this period.
      </div>
    );
  }

  const cell = (l, key) => {
    switch (key) {
      case "date":    return fmtDay(l.date, tz);
      case "start":   return l.start || "--";
      case "end":     return l.end || "--";
      case "field":   return l.field;
      case "acres":   return l.acres ?? "--";
      case "crop":    return l.crop || "--";
      case "pest":    return l.pest || "--";
      case "product": return l.product;
      case "ai":      return l.activeIngredient || "--";
      case "epa":     return l.epa || "--";
      case "rate":    return l.rate || "--";
      case "total":   return l.totalApplied || "--";
      case "rei":     return l.reiKnown ? l.rei : (l.rei || "not recorded");
      case "reentry":
        if (!l.reiKnown) return "Check label";
        if (l.status === "untimed") return l.finishNotLogged ? "Started — stop not logged" : "No finish time logged";
        return l.restrictedUntil
          ? <>{fmtWhen(l.restrictedUntil, tz)}{l.estimated && <div style={{ fontSize: 10.5, fontWeight: 700, color: C.amber }}>scheduled time — finish not logged</div>}</>
          : "--";
      case "left":
        if (l.status === "unknown" || l.status === "untimed") return <b style={{ color: C.amber }}>Ask office</b>;
        if (l.status === "restricted") return <b style={{ color: C.red }}>{fmtRemaining(l.until - now)}</b>;
        return <span style={{ color: C.green, fontWeight: 700 }}>Clear</span>;
      case "sds": {
        const href = safeUrl(l.sdsUrl);
        return href
          ? <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: C.green, fontWeight: 700 }}>SDS</a>
          : <span style={{ color: C.amber, fontWeight: 700 }}>none on file</span>;
      }
      default: return "";
    }
  };

  return (
    <div style={{ overflowX: "auto", border: `1px solid ${C.grid}`, background: "#fff", WebkitOverflowScrolling: "touch" }}>
      <table style={{ borderCollapse: "separate", borderSpacing: 0, fontSize: 12.5, color: C.ink, width: "100%" }}>
        <thead>
          <tr>
            {COLS.map(c => (
              <th key={c.key} style={{
                ...td, background: C.head, color: "#fff", fontWeight: 800, textAlign: "left",
                position: c.sticky ? "sticky" : undefined, left: c.sticky ? 0 : undefined, zIndex: c.sticky ? 2 : undefined,
              }}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => {
            const bg = l.status === "restricted" ? C.rowRed : l.status === "clear" ? "#fff" : C.rowAmber;
            return (
              <tr key={i}>
                {COLS.map(c => (
                  <td key={c.key} style={{
                    ...td, background: bg, textAlign: c.num ? "right" : "left",
                    fontWeight: c.sticky ? 800 : undefined,
                    position: c.sticky ? "sticky" : undefined, left: c.sticky ? 0 : undefined, zIndex: c.sticky ? 1 : undefined,
                    boxShadow: c.sticky ? `inset -1px 0 0 ${C.grid}` : undefined,
                  }}>{cell(l, c.key)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const td = {
  padding: "6px 9px", borderRight: `1px solid ${C.grid}`, borderBottom: `1px solid ${C.grid}`,
  whiteSpace: "nowrap", verticalAlign: "top",
};

function PostingContacts({ contacts }) {
  const medical = contacts?.medical || {};
  const agency  = contacts?.agency  || {};
  const has = c => (c.name || "").trim() || (c.phone || "").trim();

  if (!has(medical) && !has(agency)) {
    return (
      <Banner tone="amber">
        This farm has not entered its emergency medical facility or its state pesticide
        regulator yet, so this posting is incomplete. Ask the office to add them in BoomLog.
      </Banner>
    );
  }

  const block = (label, c, tone) => has(c) && (
    <div style={{ marginTop: 10 }}>
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.6, textTransform: "uppercase", color: tone }}>
        {label}
      </div>
      {c.name    && <div style={{ fontSize: 15, fontWeight: 800, color: C.ink, marginTop: 2 }}>{c.name}</div>}
      {c.address && <div style={{ fontSize: 13, color: C.ink2, marginTop: 1 }}>{c.address}</div>}
      {c.phone   && (
        <a href={`tel:${String(c.phone).replace(/[^\d+]/g, "")}`}
           style={{ display: "inline-block", marginTop: 4, fontSize: 16, fontWeight: 800, color: tone, textDecoration: "none" }}>
          {c.phone}
        </a>
      )}
    </div>
  );

  return (
    <div style={{ ...card, borderColor: C.red, marginTop: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 800, color: C.red, textTransform: "uppercase", letterSpacing: 0.5 }}>
        In an emergency
      </div>
      {block("Nearest medical facility", medical, C.red)}
      {block("State pesticide regulator", agency, C.ink2)}
    </div>
  );
}

const card = {
  background: C.card, border: `1.5px solid ${C.line}`, borderRadius: 14, padding: "15px 16px",
};

function Banner({ tone, children }) {
  const color = tone === "amber" ? C.amber : C.red;
  const bg    = tone === "amber" ? C.tintAmber : C.tintRed;
  return (
    <div style={{
      background: bg, border: `1.5px solid ${color}`, borderRadius: 12,
      padding: "11px 13px", fontSize: 12.5, color: C.ink2, lineHeight: 1.45, marginBottom: 14,
    }}>{children}</div>
  );
}

function Shell({ children }) {
  return (
    <div style={{
      minHeight: "100vh", background: "#f6f7f4",
      // The app is edge-to-edge (viewport-fit=cover), so on a phone the page would
      // start under the clock and battery. Clear the status bar and the notch sides.
      padding: "calc(14px + env(safe-area-inset-top)) calc(12px + env(safe-area-inset-right)) 0 calc(12px + env(safe-area-inset-left))",
      fontFamily: "'Hanken Grotesk', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
      WebkitTextSizeAdjust: "100%",
    }}>
      <div style={{ maxWidth: 1600, margin: "0 auto" }}>{children}</div>
    </div>
  );
}
