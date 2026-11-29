// Maintenance: the full-screen page while LastPick is paused (set by an admin), the same page when the server
// can't be reached (during a deploy), and the warning banner shown up to 24 hours before a scheduled window.
import { useEffect, useState } from "react";
import { APP_NAME, IS_OWNER_APP, SUPPORT_EMAIL } from "../lib/config.js";
import { Icon } from "../lib/icons.jsx";

const timeText = (ms) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).toUpperCase();
const dayText = (ms) => {
  const d = new Date(ms), now = new Date();
  const same = (a, b) => a.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) === b.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
  if (same(d, now)) return "today";
  if (same(d, new Date(now.getTime() + 86400000))) return "tomorrow";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
};

export function MaintenancePage({ m, down = false }) {
  const title = down ? "Connecting…" : IS_OWNER_APP ? `We're upgrading ${APP_NAME} Partner` : `We're making ${APP_NAME} even better`;
  const text = down
    ? `We can't reach ${APP_NAME} right now. Check your internet; we'll keep trying.`
    : m?.message || (IS_OWNER_APP ? "Posting and leads are paused for a short time. Your offers, leads and plan days are safe." : "Quick maintenance in progress. Deals will be back soon. Thank you for your patience.");
  return (
    <div className={"maint" + (IS_OWNER_APP ? " partner" : "")} role="status">
      <div className="maint-ic" aria-hidden="true"><Icon d="wrench" size={42} stroke={1.8} /></div>
      <h1>{title}</h1>
      <p>{text}</p>
      {!down && <span className="maint-back">{m?.until ? <>Back by {timeText(m.until)}{dayText(m.until) !== "today" ? `, ${dayText(m.until)}` : ""}</> : "We'll be back soon"}</span>}
      {down && <TryAgain />}
      <small>Questions? {SUPPORT_EMAIL}</small>
    </div>
  );
}

// Checks again in the background (no full reload); shows a spinner while it tries.
function TryAgain() {
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!busy) return undefined; const t = setTimeout(() => setBusy(false), 6000); return () => clearTimeout(t); }, [busy]);
  return (
    <button type="button" className="maint-back" disabled={busy} onClick={() => { setBusy(true); window.dispatchEvent(new Event("lastpick-recheck")); }}>
      {busy ? <><span className="spin" aria-hidden="true" /> Connecting…</> : "Try again"}
    </button>
  );
}

// Scrolling strip at the very top of every screen (customer and partner apps) from the moment maintenance is
// scheduled until it ends: exact time and the admin's note. Static (no scrolling) for "reduce motion".
export function MaintenanceBanner({ m }) {
  const when = m.active
    ? `Maintenance in progress${m.until ? ` until ${timeText(m.until)}${dayText(m.until) !== "today" ? `, ${dayText(m.until)}` : ""}` : ""}`
    : `Scheduled maintenance · ${dayText(m.from)}, ${timeText(m.from)}${m.until ? ` – ${timeText(m.until)}${dayText(m.until) !== dayText(m.from) ? ` ${dayText(m.until)}` : ""}` : ""}`;
  const text = `🔧 ${when} · ${m.message ? m.message.trim().replace(/[.]?$/, ".") + " " : ""}${APP_NAME} will be paused during this time.`;
  return (
    <div className="maint-ticker" role="status" aria-label={text}>
      <div className="mt-track" aria-hidden="true"><span>{text}</span><span>{text}</span></div>
    </div>
  );
}
