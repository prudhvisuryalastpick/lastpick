// Shop map point from a typed address (OpenStreetMap Nominatim, free; about one lookup per registration or admin edit).
// The pincode area is found first; the full address is used when it lies inside that area (within 25 km),
// else the pincode area itself, else area + city. Returns { lat, lng, exact } or null.
import { log } from "./log.js";

async function osm(params) {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=in&${params}`, {
      headers: { "User-Agent": "LastPick/1.0 (support@lastpick.in)", Accept: "application/json" }, signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const j = await res.json();
    return Array.isArray(j) && j[0] ? { lat: Number(j[0].lat), lng: Number(j[0].lon) } : null;
  } catch (e) { log.warn("geocode failed", { error: e.message }); return null; }
}
export const kmBetween = (a, b) => {
  const r = (d) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(x));
};
export async function locateShop({ address, area, city, state, pincode }) {
  if (process.env.NO_GEOCODE || globalThis.__LP_ENV?.NO_GEOCODE) return null; // tests
  const pin = /^\d{6}$/.test(pincode || "") ? await osm(`postalcode=${pincode}`) : null;
  for (const q of [[address, area, city, state, pincode], [area, city, pincode]]) {
    const text = q.filter(Boolean).join(", ");
    if (!text) continue;
    const hit = await osm(`q=${encodeURIComponent(text + ", India")}`);
    if (hit && (!pin || kmBetween(hit, pin) <= 25)) return { ...hit, exact: true };
  }
  if (pin) return { ...pin, exact: false };
  const rough = await osm(`q=${encodeURIComponent([area, city, state, "India"].filter(Boolean).join(", "))}`);
  return rough ? { ...rough, exact: false } : null;
}
