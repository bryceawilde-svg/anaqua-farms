// Public marketing page: what a visitor sees before they have an account.
// Returning users skip it (see the "boomlog:returning" flag in the app).
// Every claim here describes something the app does today — keep it that way.


const FEATURES = [
  ["🧮", "Tickets that do the math", false,
    "Pick fields and products. BoomLog works out loads, the amount of each product per tank, and a start time for every field, and pulls wind and temperature onto the ticket."],
  ["📶", "Works in the cab with no signal", true,
    "The applicator gets the queued jobs, the mix sheet and a field list to check off. It keeps working with no signal and syncs when it comes back."],
  ["📋", "A record for every field", false,
    "Each finished job becomes an application record: what went on, how much, who applied it and when. On Pro, reports export in the Texas TDA format."],
  ["🗺️", "Bring the fields you already have", false,
    "Import shapefiles from FarmMobile, Climate, Granular or an FSA office, or a CSV with any column names. Boundaries and acres come across together."],
  ["🚧", "REI posting at the gate", true,
    "Print a QR poster for the field gate. Anyone can scan it to see which fields are under a restricted-entry interval right now, with no login."],
  ["👥", "One farm, the whole crew", true,
    "Invite licensed applicators and operators. Each farm's records are kept separate from every other farm's."],
];

const STEPS = [
  ["Set up the farm", "A short wizard: location, units, crops, first sprayer and applicator."],
  ["Add fields and chemicals", "Import boundaries; enter products off the label."],
  ["Write a ticket", "Spray it, and record when each field was done. On Pro, send it to the cab and it files itself."],
];

export default function Landing({ theme, isMobile, onStart }) {
  const font = "'Hanken Grotesk',system-ui,sans-serif";
  const wrap = { maxWidth: 1120, margin: "0 auto", padding: isMobile ? "0 18px" : "0 32px", boxSizing: "border-box" };
  const primaryBtn = {
    background: theme.green, color: "#fff", border: "none", borderRadius: 14,
    padding: isMobile ? "15px 22px" : "14px 26px", fontWeight: 800, fontSize: 16, cursor: "pointer", fontFamily: "inherit",
  };
  const ghostBtn = {
    background: "rgba(255,255,255,0.1)", color: "#fff", border: "1.5px solid rgba(255,255,255,0.35)", borderRadius: 14,
    padding: isMobile ? "13px 20px" : "12px 22px", fontWeight: 700, fontSize: 15, cursor: "pointer", fontFamily: "inherit",
  };
  const h2 = { fontSize: isMobile ? 26 : 32, fontWeight: 800, letterSpacing: "-0.02em", color: theme.ink, margin: 0 };

  return (
    <div style={{ minHeight: "100vh", background: theme.canvas, fontFamily: font, color: theme.ink }}>
      {/* ── Hero ── */}
      <div style={{ background: `linear-gradient(180deg, ${theme.side} 0%, ${theme.side2} 100%)`, color: "#fff",
        paddingTop: "env(safe-area-inset-top)" }}>
        <div style={{ ...wrap, display: "flex", alignItems: "center", justifyContent: "space-between", padding: isMobile ? "16px 18px" : "22px 32px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: theme.green, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 16V6h11v10M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/></svg>
            </div>
            <span style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.01em" }}>BoomLog</span>
          </div>
          <button onClick={() => onStart("login")}
            style={{ background: "none", border: "none", color: theme.sideInk, fontWeight: 700, fontSize: 15, cursor: "pointer", fontFamily: "inherit", padding: 8 }}>
            Sign in
          </button>
        </div>

        <div style={{ ...wrap, display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: "center", gap: isMobile ? 32 : 56,
          padding: isMobile ? "20px 18px 44px" : "40px 32px 80px" }}>
          <div style={{ flex: "1 1 0" }}>
            <h1 style={{ fontSize: isMobile ? 34 : 50, fontWeight: 800, lineHeight: 1.08, letterSpacing: "-0.03em", margin: 0 }}>
              Spray records, from the office to the cab.
            </h1>
            <p style={{ fontSize: isMobile ? 16 : 18, color: theme.sideInk, lineHeight: 1.6, marginTop: 18, maxWidth: 520 }}>
              Plan the application, send the mix sheet to the applicator's phone, and keep a record for every field
              you treat. Built for row-crop operations that file a record per field, per application.
            </p>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 26 }}>
              <button onClick={() => onStart("signup")} style={primaryBtn}>Start free</button>
              <button onClick={() => onStart("login")} style={ghostBtn}>I have an account</button>
            </div>
            <div style={{ fontSize: 13, color: theme.sideMut, marginTop: 14 }}>
              Free to use · Pro free for 30 days · no credit card
            </div>
          </div>
          <TicketPreview theme={theme} isMobile={isMobile} />
        </div>
      </div>

      {/* ── Features ── */}
      <div style={{ ...wrap, padding: isMobile ? "44px 18px 8px" : "72px 32px 16px" }}>
        <h2 style={h2}>Everything a spray record needs, nothing it doesn't</h2>
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(3, 1fr)", gap: 16, marginTop: 26 }}>
          {FEATURES.map(([icon, title, pro, body]) => (
            <div key={title} style={{ background: theme.card, border: `1px solid ${theme.line}`, borderRadius: 18, padding: "22px 22px 20px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div style={{ fontSize: 26 }} aria-hidden="true">{icon}</div>
                {pro && <span style={{ background: theme.tintGreen, color: theme.onGreen, borderRadius: 99, padding: "3px 10px", fontSize: 11.5, fontWeight: 800 }}>Pro</span>}
              </div>
              <div style={{ fontWeight: 800, fontSize: 17, marginTop: 10 }}>{title}</div>
              <div style={{ fontSize: 14.5, color: theme.ink2, lineHeight: 1.6, marginTop: 6 }}>{body}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ── How it works ── */}
      <div style={{ ...wrap, padding: isMobile ? "40px 18px 8px" : "64px 32px 16px" }}>
        <h2 style={h2}>Up and running in an afternoon</h2>
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(3, 1fr)", gap: 16, marginTop: 26 }}>
          {STEPS.map(([title, body], i) => (
            <div key={title} style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
              <div style={{ flex: "0 0 auto", width: 34, height: 34, borderRadius: 17, background: theme.tintGreen, color: theme.onGreen,
                display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>{i + 1}</div>
              <div>
                <div style={{ fontWeight: 800, fontSize: 16 }}>{title}</div>
                <div style={{ fontSize: 14.5, color: theme.ink2, lineHeight: 1.6, marginTop: 4 }}>{body}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Pricing ── */}
      <div style={{ ...wrap, padding: isMobile ? "44px 18px" : "72px 32px" }}>
        <h2 style={h2}>Pricing</h2>
        <p style={{ fontSize: 15, color: theme.ink2, lineHeight: 1.6, marginTop: 10, maxWidth: 680 }}>
          Every new farm gets 30 days of Pro free, no credit card. After that, keep Pro or stay on Free. Your records stay either way.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(3, 1fr)", gap: 16, marginTop: 22 }}>
          <PlanCard theme={theme} name="Free" price="$0" sub="One person, your own records"
            points={["Unlimited tickets, fields and chemicals", "Tank-mix, load and timing math", "Field import from shapefiles and CSV", "An application record for every field", "TDA report of all your records", "Scouting, field maps and ticket printing"]} />
          <PlanCard theme={theme} name="Pro" price="$49/mo" sub="or $490 a year, per farm" highlight
            note="Free for your first 30 days. During the trial, AI tools are limited to 25 requests a day."
            points={["Everything in Free", "The cab app: jobs on the applicator's phone, offline", "Up to 5 crew logins", "Date-range TDA reports, CSV and Google Sheets export", "REI gate posting with a QR poster", "AI tools: label scanning, tank-mix and crop-safety checks, adjuvant suggestions, advisor chat"]} />
          <PlanCard theme={theme} name="Commercial" price="$999/yr" sub="For custom applicators and larger crews"
            note="Contact us to set it up."
            points={["Everything in Pro", "Unlimited crew logins"]} />
        </div>
        <div style={{ marginTop: 28 }}>
          <button onClick={() => onStart("signup")} style={primaryBtn}>Start your free trial</button>
        </div>
        <p style={{ fontSize: 12.5, color: theme.mut, lineHeight: 1.6, marginTop: 22, maxWidth: 720 }}>
          EPA numbers, REIs and active ingredients come off your product labels. BoomLog never guesses or pre-fills them.
          Pro suggestions are a second check, not a substitute for the label.
        </p>
      </div>

      <div style={{ borderTop: `1px solid ${theme.line}` }}>
        <div style={{ ...wrap, padding: isMobile ? "18px" : "22px 32px", fontSize: 13, color: theme.mut, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <span>© {new Date().getFullYear()} BoomLog</span>
          <a href="mailto:bryce@boomlog.app" style={{ color: theme.mut }}>bryce@boomlog.app</a>
        </div>
      </div>
    </div>
  );
}

function PlanCard({ theme, name, price, sub, points, note, highlight }) {
  return (
    <div style={{ background: theme.card, border: `${highlight ? 2 : 1}px solid ${highlight ? theme.green : theme.line}`, borderRadius: 18, padding: "22px 22px 20px" }}>
      <div style={{ fontWeight: 800, fontSize: 15, color: highlight ? theme.onGreen : theme.ink2, textTransform: "uppercase", letterSpacing: "0.06em" }}>{name}</div>
      <div style={{ fontWeight: 800, fontSize: 26, marginTop: 6, letterSpacing: "-0.02em" }}>{price}</div>
      {sub && <div style={{ fontSize: 13, color: theme.mut, marginTop: 2 }}>{sub}</div>}
      <ul style={{ margin: "14px 0 0", padding: 0, listStyle: "none" }}>
        {points.map(p => (
          <li key={p} style={{ fontSize: 14.5, color: theme.ink2, lineHeight: 1.5, padding: "5px 0", display: "flex", gap: 8 }}>
            <span style={{ color: theme.green, fontWeight: 800 }} aria-hidden="true">✓</span>{p}
          </li>
        ))}
      </ul>
      {note && <div style={{ fontSize: 12.5, color: theme.mut, lineHeight: 1.55, marginTop: 12 }}>{note}</div>}
    </div>
  );
}

// An illustration of a cab mix sheet, built in markup rather than a screenshot so it
// stays sharp and in theme. Sample numbers only.
function TicketPreview({ theme, isMobile }) {
  const row = { display: "flex", justifyContent: "space-between", fontSize: 13.5, padding: "7px 0", borderTop: `1px solid ${theme.divider}` };
  const fields = [["North 80", "78.4 ac", true], ["Creek Bottom", "112.0 ac", true], ["Home Place W", "64.2 ac", false]];
  return (
    <div aria-label="Example mix sheet" role="img"
      style={{ flex: "0 0 auto", width: isMobile ? "100%" : 380, maxWidth: 400, background: theme.card, color: theme.ink, borderRadius: 22,
        padding: "18px 18px 16px", boxShadow: "0 30px 60px -24px rgba(0,0,0,0.55)", boxSizing: "border-box" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: theme.mut, textTransform: "uppercase", letterSpacing: "0.06em" }}>Ticket · post-emerge</div>
          <div style={{ fontWeight: 800, fontSize: 18, marginTop: 2 }}>Cotton — East farms</div>
        </div>
        <span style={{ background: theme.tintGreen, color: theme.onGreen, fontSize: 12, fontWeight: 800, borderRadius: 99, padding: "4px 10px" }}>In the cab</span>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        {[["3", "loads"], ["1,000", "gal tank"], ["10", "GPA"]].map(([v, l]) => (
          <div key={l} style={{ flex: 1, background: theme.fill, borderRadius: 12, padding: "9px 10px" }}>
            <div style={{ fontWeight: 800, fontSize: 17 }}>{v}</div>
            <div style={{ fontSize: 11.5, color: theme.mut, fontWeight: 600 }}>{l}</div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: theme.mut, textTransform: "uppercase", letterSpacing: "0.06em", marginTop: 16, marginBottom: 2 }}>Per tank</div>
      <div style={row}><span>Glyphosate 5.5</span><b>25.0 gal</b></div>
      <div style={row}><span>AMS</span><b>170 lb</b></div>
      <div style={row}><span>Drift retardant</span><b>2.0 gal</b></div>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: theme.mut, textTransform: "uppercase", letterSpacing: "0.06em", marginTop: 16, marginBottom: 2 }}>Fields</div>
      {fields.map(([n, a, done]) => (
        <div key={n} style={{ ...row, alignItems: "center" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 18, height: 18, borderRadius: 6, background: done ? theme.green : "transparent", border: done ? "none" : `1.5px solid ${theme.dash}`,
              color: "#fff", fontSize: 12, display: "flex", alignItems: "center", justifyContent: "center" }}>{done ? "✓" : ""}</span>
            <span style={{ textDecoration: done ? "line-through" : "none", color: done ? theme.mut : theme.ink }}>{n}</span>
          </span>
          <span style={{ color: theme.ink2 }}>{a}</span>
        </div>
      ))}
      <div style={{ fontSize: 12, color: theme.mut, marginTop: 10 }}>Wind 6 mph SSW · 84°F · synced 2 min ago</div>
    </div>
  );
}
