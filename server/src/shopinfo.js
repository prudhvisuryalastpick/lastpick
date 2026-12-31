// Shop details the team fills in (31 Dec 2026): working hours (the map point from a Google Maps link is in maplink.js).
import { bad } from "./util.js";

// hours: { open: "09:00", close: "22:00", closed: [0] } (0 = Sunday … 6 = Saturday; close past midnight is fine,
// e.g. 18:00–02:00), or { allDay: true }; null when not given. Anything else is refused.
export function cleanHours(h) {
  if (h == null || h === "") return null;
  if (typeof h !== "object") throw bad("Pick the opening hours");
  const closed = [...new Set((Array.isArray(h.closed) ? h.closed : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  if (closed.length === 7) throw bad("The shop has to open at least one day");
  if (h.allDay === true) return { allDay: true, closed };
  const t = (v) => (/^([01]\d|2[0-3]):[03]0$/.test(String(v || "")) ? String(v) : null);
  const open = t(h.open), close = t(h.close);
  if (!open || !close) throw bad("Pick the opening and closing time");
  if (open === close) throw bad("The closing time must be different from the opening time");
  return { open, close, closed };
}

