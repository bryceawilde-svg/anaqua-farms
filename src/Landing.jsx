// Public marketing page: what a visitor sees before they have an account.
// Returning users skip it (see the "boomlog:returning" flag in the app).
// Every claim here describes something the app does today — keep it that way.


const FEATURES = [
  ["🧮", "Tickets that do the math", false,
    "Pick fields and products. BoomLog works out the loads and the amount of each product per tank, partial load included."],
  ["📶", "Works in the cab with no signal", true,
    "The applicator gets the queued jobs, the mix sheet and a field list to check off. It keeps working with no signal and syncs when it comes back."],
  ["📋", "A record for every field", false,
    "Every field gets its own record: date, start and stop time, acres, crop, target pest, product, active ingredient, EPA number, rate, total applied, the licensed applicator, and the wind and temperature at that field when spraying started. Print it or download it. Records meet the federal Worker Protection Standard (WPS) requirements for application information, and a Texas TDA report is built in."],
  ["🗺️", "Bring the fields you already have", false,
    "Import shapefiles from FarmMobile, Climate, Granular or an FSA office, or a CSV with any column names. Boundaries and acres come across together."],
  ["🚧", "REI posting at the gate", true,
    "Print a QR poster for the field gate. Anyone can scan it to see which fields are under a restricted-entry interval right now, with no login."],
  ["👥", "One farm, the whole crew", true,
    "Invite licensed applicators and operators. Each farm's records are kept separate from every other farm's."],
];

// Real screenshots of the app, taken on a made-up farm (public/shots).
const SHOTS = [
  ["/shots/ticket.webp", "In the office", "Pick fields and products. Loads and the amount per tank are worked out for you."],
  ["/shots/cab.webp", "In the cab", "The applicator's phone shows the fields left to spray. Tap Start and Stop at each one."],
  ["/shots/record.webp", "The record", "Each field is filed with its date, wind and temperature, products and rates."],
];

// The wind section: marking what's around each field, and what the app does with the wind.
const WIND_POINTS = [
  ["Mark what's around each field", "Houses to the north, a neighbor's sensitive crop to the south, water, bees or livestock. Set it once per field."],
  ["See the wind while you write the ticket", "BoomLog checks the wind now and the 5-day forecast. It shows which fields can go today, and for the rest, the next hours the wind should be right."],
  ["Watch the wind from the cab", "The cab app rechecks the wind every 10 minutes. If it turns toward a house or a sensitive crop, that field gets a red !"],
  ["Save a field for later", "Wind wrong for one field? Tap Save for later. It moves off the list and stays on the ticket, so the rest of the job keeps going."],
];
const WIND_SHOTS = [
  ["/shots/drift.webp", "Set it once per field", "Home Place W already has houses to the north. Here a neighbor's conventional cotton to the south is being added, so N, NE and NW winds are out too."],
  ["/shots/cab-wind.webp", "In the cab", "A south wind is blowing toward the houses, so Home Place W gets a red !. The applicator can start the other fields and tap Save for later on this one."],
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
              Free plan for your own records · Pro, with the cab app and crew, free for 30 days · no credit card
            </div>
          </div>
          {!isMobile && <ShotFan theme={theme} />}
        </div>
      </div>

      {/* ── See it ── */}
      <div style={{ ...wrap, padding: isMobile ? "36px 18px 8px" : "64px 32px 16px" }}>
        <h2 style={h2}>See it on a phone</h2>
        <div style={isMobile
          ? { display: "flex", gap: 14, overflowX: "auto", scrollSnapType: "x mandatory", margin: "22px -18px 0", padding: "0 18px 6px", WebkitOverflowScrolling: "touch" }
          : { display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 24, marginTop: 26 }}>
          {SHOTS.map(([src, title, body]) => (
            <figure key={src} style={{ margin: 0, flex: isMobile ? "0 0 74%" : undefined, scrollSnapAlign: "start" }}>
              <PhoneShot src={src} alt={`${title}: ${body}`} theme={theme} />
              <figcaption style={{ marginTop: 12 }}>
                <div style={{ fontWeight: 800, fontSize: 16 }}>{title}</div>
                <div style={{ fontSize: 14, color: theme.ink2, lineHeight: 1.55, marginTop: 3 }}>{body}</div>
              </figcaption>
            </figure>
          ))}
        </div>
        <div style={{ fontSize: 12.5, color: theme.mut, marginTop: 12 }}>Screenshots from the app. The field shapes are from a real farm; the names and numbers are made up.</div>
      </div>

      {/* ── Printed mix sheet ── */}
      <div style={{ ...wrap, padding: isMobile ? "44px 18px 8px" : "72px 32px 16px" }}>
        <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", gap: isMobile ? 22 : 44, alignItems: isMobile ? "stretch" : "center" }}>
          <div style={{ flex: "1 1 0" }}>
            <h2 style={h2}>A mix sheet for whoever's at the tank</h2>
            <p style={{ fontSize: isMobile ? 15.5 : 17, color: theme.ink2, lineHeight: 1.6, marginTop: 12 }}>
              Mixing by hand? Print the ticket. The products are listed in WALES mixing order, starting with water and
              agitation, with the amount of each one for a full tank and a note on how it goes in.
            </p>
            <p style={{ fontSize: isMobile ? 15.5 : 17, color: theme.ink2, lineHeight: 1.6, marginTop: 10 }}>
              The last partial load gets its own amounts and water fill, and dry products come out in pounds and ounces.
              The field list and total product needed for the job are on the same page.
            </p>
          </div>
          <figure style={{ flex: "1.25 1 0", margin: 0 }}>
            <img src="/shots/print.webp" width="900" height="821" loading="lazy"
              alt="A printed BoomLog ticket: water first, then AMS, Status, Bicep II Magnum and a nonionic surfactant in WALES order, with the amount of each per 1200-gallon tank, the field list, total product needed and the last load."
              style={{ width: "100%", height: "auto", display: "block", borderRadius: 10, background: "#fff",
                border: `1px solid ${theme.line}`, boxShadow: "0 18px 40px -22px rgba(20,40,26,0.45)" }} />
          </figure>
        </div>
      </div>

      {/* ── Wind ── */}
      <div style={{ ...wrap, padding: isMobile ? "44px 18px 8px" : "72px 32px 16px" }}>
        <h2 style={h2}>Know where the wind is headed before you spray</h2>
        <p style={{ fontSize: isMobile ? 15.5 : 17, color: theme.ink2, lineHeight: 1.6, marginTop: 12, maxWidth: 720 }}>
          Drift onto a house or a neighbor's crop is the call nobody wants. BoomLog keeps track of what's next to each field
          and lines it up against the wind, from the ticket to the last field of the day.
        </p>
        <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", gap: isMobile ? 24 : 40, marginTop: 26, alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 0", display: "grid", gap: 16 }}>
            {WIND_POINTS.map(([title, body]) => (
              <div key={title} style={{ background: theme.card, border: `1px solid ${theme.line}`, borderRadius: 18, padding: "18px 20px" }}>
                <div style={{ fontWeight: 800, fontSize: 16.5 }}>{title}</div>
                <div style={{ fontSize: 14.5, color: theme.ink2, lineHeight: 1.6, marginTop: 5 }}>{body}</div>
              </div>
            ))}
            <div style={{ fontSize: 13, color: theme.mut }}>Wind checks on tickets are on every plan. The cab app is part of Pro.</div>
          </div>
          <div style={isMobile
            ? { display: "flex", gap: 14, overflowX: "auto", scrollSnapType: "x mandatory", margin: "0 -18px", padding: "0 18px 6px", width: "calc(100% + 36px)", boxSizing: "border-box" }
            : { flex: "1 1 0", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
            {WIND_SHOTS.map(([src, title, body]) => (
              <figure key={src} style={{ margin: 0, flex: isMobile ? "0 0 74%" : undefined, scrollSnapAlign: "start" }}>
                <PhoneShot src={src} alt={`${title}: ${body}`} theme={theme} />
                <figcaption style={{ marginTop: 12 }}>
                  <div style={{ fontWeight: 800, fontSize: 16 }}>{title}</div>
                  <div style={{ fontSize: 14, color: theme.ink2, lineHeight: 1.55, marginTop: 3 }}>{body}</div>
                </figcaption>
              </figure>
            ))}
          </div>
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
          <PlanCard theme={theme} name="Free" price="$0" sub="Just you, writing tickets and keeping your own records" />
          <PlanCard theme={theme} name="Pro" price="$49/mo" sub="or $490 a year, per farm" highlight
            note="Free for your first 30 days. During the trial, AI tools are limited to 25 requests a day." />
          <PlanCard theme={theme} name="Commercial" price="$999/yr" sub="For custom applicators and larger crews"
            note="Everything in Pro, with unlimited crew logins. Email us to set it up." />
        </div>
        <PlanTable theme={theme} isMobile={isMobile} />
        <div style={{ marginTop: 28 }}>
          <button onClick={() => onStart("signup")} style={primaryBtn}>Start your free trial</button>
        </div>
        <p style={{ fontSize: 12.5, color: theme.mut, lineHeight: 1.6, marginTop: 22, maxWidth: 720 }}>
          EPA numbers, REIs and active ingredients come off your product labels. BoomLog never guesses or pre-fills them.
          Pro suggestions are a second check, not a substitute for the label.
        </p>
      </div>

      {/* ── Who's behind it ── */}
      <div style={{ ...wrap, padding: isMobile ? "8px 18px 44px" : "8px 32px 72px" }}>
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 16 }}>
          <div style={{ background: theme.card, border: `1px solid ${theme.line}`, borderRadius: 18, padding: "22px 22px 20px" }}>
            <div style={{ fontWeight: 800, fontSize: 17 }}>Built on a working farm</div>
            <div style={{ fontSize: 14.5, color: theme.ink2, lineHeight: 1.6, marginTop: 6 }}>
              BoomLog was built on a row-crop farm in South Texas, and it runs that farm's spray program every season.
              Questions, or want your state's record form added? Email <a href="mailto:bryce@boomlog.app" style={{ color: theme.onGreen, fontWeight: 700 }}>bryce@boomlog.app</a>.
            </div>
          </div>
          <div style={{ background: theme.card, border: `1px solid ${theme.line}`, borderRadius: 18, padding: "22px 22px 20px" }}>
            <div style={{ fontWeight: 800, fontSize: 17 }}>Your records are yours</div>
            <div style={{ fontSize: 14.5, color: theme.ink2, lineHeight: 1.6, marginTop: 6 }}>
              On any plan, download a report of every record whenever you like. Your records stay in your account whether or not you keep Pro,
              and each farm's records are kept separate from every other farm's.
            </div>
          </div>
        </div>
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
      {points && <ul style={{ margin: "14px 0 0", padding: 0, listStyle: "none" }}>
        {points.map(p => (
          <li key={p} style={{ fontSize: 14.5, color: theme.ink2, lineHeight: 1.5, padding: "5px 0", display: "flex", gap: 8 }}>
            <span style={{ color: theme.green, fontWeight: 800 }} aria-hidden="true">✓</span>{p}
          </li>
        ))}
      </ul>}
      {note && <div style={{ fontSize: 12.5, color: theme.mut, lineHeight: 1.55, marginTop: 12 }}>{note}</div>}
    </div>
  );
}

// What each plan includes, side by side. Keep it matched to the app's plan gates.
const PLAN_ROWS = [
  ["Tickets, fields and chemicals", "Unlimited", "Unlimited"],
  ["Tank-mix and load math, partial loads", true, true],
  ["Field import from shapefiles and CSV", true, true],
  ["A record for every field, printable", true, true],
  ["Records that meet WPS application-information requirements", true, true],
  ["Report of all your records, general or Texas TDA format", true, true],
  ["Scouting, field maps, ticket printing", true, true],
  ["Cab app on the applicator's phone, works offline", false, true],
  ["Crew logins", "Just you", "Up to 5"],
  ["Date-range reports, CSV and Google Sheets export", false, true],
  ["REI gate poster with QR code", false, true],
  ["AI label scanning, tank-mix and crop-safety checks", false, true],
];

function PlanTable({ theme, isMobile }) {
  const cell = (v) => v === true ? <span style={{ color: theme.green, fontWeight: 800 }} aria-label="Included">✓</span>
    : v === false ? <span style={{ color: theme.mut }} aria-label="Not included">—</span>
    : <span style={{ fontWeight: 700, color: theme.ink }}>{v}</span>;
  const td = { padding: isMobile ? "10px 8px" : "11px 14px", borderTop: `1px solid ${theme.divider}`, fontSize: isMobile ? 13.5 : 14.5, verticalAlign: "top" };
  return (
    <div style={{ marginTop: 16, background: theme.card, border: `1px solid ${theme.line}`, borderRadius: 18, overflow: "hidden" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ background: theme.fill }}>
            <th style={{ ...td, borderTop: "none", textAlign: "left", fontWeight: 800, color: theme.ink2 }}>What you get</th>
            <th style={{ ...td, borderTop: "none", width: isMobile ? 68 : 120, fontWeight: 800, color: theme.ink2 }}>Free</th>
            <th style={{ ...td, borderTop: "none", width: isMobile ? 68 : 120, fontWeight: 800, color: theme.onGreen }}>Pro</th>
          </tr>
        </thead>
        <tbody>
          {PLAN_ROWS.map(([label, free, pro]) => (
            <tr key={label}>
              <td style={{ ...td, color: theme.ink2, lineHeight: 1.45 }}>{label}</td>
              <td style={{ ...td, textAlign: "center" }}>{cell(free)}</td>
              <td style={{ ...td, textAlign: "center" }}>{cell(pro)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// A screenshot in a simple phone outline.
function PhoneShot({ src, alt, theme, style }) {
  return (
    <div style={{ background: "#11160f", borderRadius: 30, padding: 7, boxShadow: "0 24px 50px -22px rgba(0,0,0,0.5)", ...style }}>
      <img src={src} alt={alt} width={600} height={1298} loading="lazy"
        style={{ display: "block", width: "100%", height: "auto", borderRadius: 24, background: theme.canvas }} />
    </div>
  );
}

// Desktop hero: the three screenshots, the cab in front.
function ShotFan({ theme }) {
  return (
    <div style={{ flex: "0 0 auto", width: 460, height: 520, position: "relative" }} aria-hidden="true">
      <PhoneShot src="/shots/ticket.webp" alt="" theme={theme} style={{ position: "absolute", left: 0, top: 40, width: 200, transform: "rotate(-6deg)", opacity: 0.95 }} />
      <PhoneShot src="/shots/record.webp" alt="" theme={theme} style={{ position: "absolute", right: 0, top: 40, width: 200, transform: "rotate(6deg)", opacity: 0.95 }} />
      <PhoneShot src="/shots/cab.webp" alt="" theme={theme} style={{ position: "absolute", left: 120, top: 0, width: 220 }} />
    </div>
  );
}
