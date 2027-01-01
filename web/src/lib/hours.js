// Shop working hours (31 Dec 2026; different hours on some days since 1 Jan 2027), India time.
// hours: { open: "10:00", close: "21:00", closed: [1], special: { "0": { open: "10:00", close: "14:00" } } }
//   or { allDay: true, closed: [...] }; 0 = Sunday … 6 = Saturday; a closing time past midnight is fine.
export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const hhmm = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "AM" : "PM"}`; };
const mins = (x) => { const [a, b] = x.split(":").map(Number); return a * 60 + b; };

// that day's { open, close }, or null when the shop is closed that day
export function dayHours(h, d) {
  if (!h || (h.closed || []).includes(d)) return null;
  if (h.allDay) return { allDay: true };
  return h.special?.[d] || h.special?.[String(d)] || { open: h.open, close: h.close };
}

// "Open now · closes 10 PM", "Closed now · opens 9 AM", "Closed today", "Closed now · opens tomorrow 10 AM"
export function openText(h) {
  if (!h) return null;
  const t = new Date(Date.now() + 5.5 * 3600000);
  const day = t.getUTCDay(), now = t.getUTCHours() * 60 + t.getUTCMinutes();
  const today = dayHours(h, day), yest = dayHours(h, (day + 6) % 7);
  if (h.allDay) return today ? { open: true, text: "Open now · 24 hours" } : { open: false, text: "Closed today" };
  // still open from last night (closes after midnight)
  if (yest && mins(yest.close) <= mins(yest.open) && now < mins(yest.close)) return { open: true, text: `Open now · closes ${hhmm(yest.close)}` };
  if (today) {
    const o = mins(today.open), c = mins(today.close), late = c <= o;
    if (late ? now >= o : now >= o && now < c) return { open: true, text: `Open now · closes ${hhmm(today.close)}` };
    if (now < o) return { open: false, text: `Closed now · opens ${hhmm(today.open)}` };
  }
  const tom = dayHours(h, (day + 1) % 7);
  if (!today) return { open: false, text: tom && !tom.allDay ? `Closed today · opens tomorrow ${hhmm(tom.open)}` : "Closed today" };
  return { open: false, text: tom && !tom.allDay ? `Closed now · opens tomorrow ${hhmm(tom.open)}` : "Closed now" };
}

// one line for the forms: "10 AM – 9 PM · Sun 10 AM – 2 PM · closed Mon"
export const hoursText = (h) => {
  if (!h) return "";
  const base = h.allDay ? "Open 24 hours" : `${hhmm(h.open)} – ${hhmm(h.close)}`;
  const sp = h.allDay ? [] : Object.entries(h.special || {}).filter(([d]) => !(h.closed || []).includes(Number(d))).sort(([a], [b]) => a - b).map(([d, x]) => `${DAYS[d]} ${hhmm(x.open)} – ${hhmm(x.close)}`);
  return [base, ...sp, h.closed?.length ? `closed ${h.closed.map((d) => DAYS[d]).join(", ")}` : ""].filter(Boolean).join(" · ");
};
