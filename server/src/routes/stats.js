// Public counts shown in the apps and on lastpick.in (all real, from the database; cached for a minute):
//   GET /api/stats?pincode=500072   or   GET /api/stats?lat=17.49&lng=78.39
//   -> { partners: { area, total }, customers: { total }, joinedWeek, joined: [{ name, area, at }] }
// partners = verified businesses; area = within 30 km of lat/lng (the same 30 km customers see offers in),
// or in that pincode when no location is sent. customers = accounts that aren't a business or an admin.
// "joined" = the last few verified businesses (business name and area only; no phone numbers or owner names).
import { cached } from "../cache.js";
import { one, q } from "../db.js";
import { bad } from "../util.js";

const AREA_KM = 30; // same as the distance customers see offers in

export function statRoutes(r) {
  r.get("/api/stats", async (ctx) => {
    const pin = String(ctx.query.pincode || "").trim();
    if (pin && !/^\d{6}$/.test(pin)) throw bad("Pincode must be 6 digits");
    const total = await cached("stats:total", 60000, async () => {
      const t = await one(
        `SELECT (SELECT count(*) FROM businesses WHERE status = 'verified')::int AS partners,
                (SELECT count(*) FROM users u WHERE u.role <> 'admin' AND NOT EXISTS (SELECT 1 FROM businesses b WHERE b.id = u.id))::int AS customers,
                (SELECT count(*) FROM businesses WHERE status = 'verified' AND coalesce(reviewed_at, created_at) > now() - interval '7 days')::int AS joined_week`);
      const joined = (await q(
        `SELECT name, coalesce(nullif(area, ''), city) AS area, coalesce(reviewed_at, created_at) AS at
           FROM businesses WHERE status = 'verified' ORDER BY coalesce(reviewed_at, created_at) DESC LIMIT 8`)).rows;
      return { ...t, joined: joined.map((j) => ({ name: j.name, area: j.area || "", at: new Date(j.at).getTime() })) };
    });
    let area = null;
    if (ctx.query.lat != null && ctx.query.lng != null) {
      // ~1 km grid, so small GPS jitter reuses the cached count
      const lat = Math.round(Number(ctx.query.lat) * 100) / 100, lng = Math.round(Number(ctx.query.lng) * 100) / 100;
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) throw bad("Bad location");
      const km = AREA_KM, dLat = km / 111.2, dLng = km / (111.2 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
      const dist = "2 * 6371 * asin(sqrt(power(sin(radians(lat - $5) / 2), 2) + cos(radians($5)) * cos(radians(lat)) * power(sin(radians(lng - $6) / 2), 2)))";
      area = await cached(`stats:near:${lat},${lng}`, 60000, async () =>
        (await one(`SELECT count(*)::int AS n FROM businesses WHERE status = 'verified' AND lat BETWEEN $1 AND $2 AND lng BETWEEN $3 AND $4 AND ${dist} <= $7`,
          [lat - dLat, lat + dLat, lng - dLng, lng + dLng, lat, lng, km])).n);
    } else if (pin) {
      area = await cached(`stats:pin:${pin}`, 60000, async () =>
        (await one("SELECT count(*)::int AS n FROM businesses WHERE status = 'verified' AND pincode = $1", [pin])).n);
    }
    return {
      partners: { area, areaKm: ctx.query.lat != null ? AREA_KM : null, total: total.partners }, customers: { total: total.customers },
      joinedWeek: total.joined_week, joined: total.joined,
    };
  }, { cache: "public, max-age=60" });
}
