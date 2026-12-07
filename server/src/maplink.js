// A short Google Maps link (maps.app.goo.gl/…, goo.gl/maps/…) → { lat, lng }. Partners paste these when their phone's
// location can't be used. Only Google Maps addresses are opened (never anything else), redirects are followed by hand
// and each step must stay on Google; at most 6 steps and 8 seconds.
import { HttpError } from "./util.js";

const bad = (m) => new HttpError(400, m, "invalid-argument");
const GOOGLE = /^(?:maps\.app\.goo\.gl|goo\.gl|g\.co|(?:www\.|maps\.)?google\.(?:com|co\.in))$/i;

export function pointIn(text) {
  let t = String(text || "");
  try { t = decodeURIComponent(t); } catch { /* as it is */ }
  const pats = [/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /\/maps\/search\/(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/];
  for (const re of pats) { const m = t.match(re); if (m) return { lat: Number(m[1]), lng: Number(m[2]) }; }
  return null;
}
const inIndia = (p) => p && p.lat >= 6 && p.lat <= 37.6 && p.lng >= 68 && p.lng <= 97.5;

export async function resolveMapLink(raw, fetchFn = fetch) {
  let url;
  try { url = new URL(String(raw || "").trim()); } catch { throw bad("Please paste a Google Maps link"); }
  if (url.protocol !== "https:" || !GOOGLE.test(url.hostname)) throw bad("Please paste a Google Maps link (maps.app.goo.gl or google.com/maps)");
  const started = Date.now();
  for (let step = 0; step < 6; step++) {
    const direct = pointIn(url.href);
    if (direct) { if (!inIndia(direct)) throw bad("This place is not in India"); return direct; }
    if (Date.now() - started > 8000) break;
    const res = await fetchFn(url.href, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 14) LastPick/1.0", "Accept-Language": "en-IN" }, signal: AbortSignal.timeout(5000) }).catch(() => null);
    if (!res) break;
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      const to = new URL(next, url);
      if (to.protocol !== "https:" || !GOOGLE.test(to.hostname)) break; // left Google: stop
      url = to;
      continue;
    }
    // the last page itself sometimes holds the point (e.g. in a "center=" or "@lat,lng" inside the page)
    if (res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 400000);
      const inPage = pointIn(body);
      if (inPage && inIndia(inPage)) return inPage;
    }
    break;
  }
  throw bad("We couldn't read a location from this link. In Google Maps, open your shop, tap Share and copy the link again.");
}
