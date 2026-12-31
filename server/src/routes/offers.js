// Customer side: offer feeds (near me, pincode, city), offer pages, the number exchange and reports.
import { needUser } from "../auth.js";
import { cached } from "../cache.js";
import { many, one, q, rmany, rone } from "../db.js";
import { freeMode, planActive } from "../plans.js";
import { limit } from "../ratelimit.js";
import { offerPhotoUrl } from "../storage.js";
import { DISTRICTS, DISTRICT_KEYS } from "../districts.js";
import { categoriesOff, customerLoginOn, hydAreasExtra } from "../settings.js";
import { GREATER_HYD, HYD_AREAS, HYD_DISTRICTS, HYD_ZONES } from "../hydareas.js";
import { audit, listedSql, mapOffer, needConsent, offerSelect, offerSummary, visibleSql } from "../shared.js";
import { ALWAYS_OPEN, BUSINESS_HOURS, runs24x7, bad, denied, isNight, needUuid, notFound, precondition, str } from "../util.js";

const isStaff = (u) => u && ["admin", "moderator"].includes(u.role);

export async function loadOffer(id) {
  needUuid(id, "offer");
  const free = await freeMode();
  const sql = `SELECT ${offerSelect(free)} FROM offers o JOIN businesses b ON b.id = o.owner_id WHERE o.id = $1`;
  // replica first; a brand-new offer the replica hasn't received yet (under a second) comes from the main database
  const r = (await rone(sql, [id])) || (await one(sql, [id]));
  return r ? mapOffer(r) : null;
}
// The offer as this user may see it: visible to everyone, or their own, or staff.
async function offerFor(ctx, id) {
  const o = await loadOffer(id);
  if (!o || !(o.visible || o.listed || o.ownerId === ctx.user?.id || isStaff(ctx.user))) throw notFound("Offer not found");
  if (o.ownerId !== ctx.user?.id && !isStaff(ctx.user) && (await categoriesOff()).includes(o.category)) throw notFound("Offer not found");
  return o;
}

// After working hours only the ALWAYS_OPEN categories stay listed (none since Dec 2026: every category closes at 11 PM).
// An empty list must not become "IN ()", which is invalid SQL and broke the night feed.
const hoursSql = () => (!isNight() ? "true"
  : ALWAYS_OPEN.length ? `o.category IN (${ALWAYS_OPEN.map((c) => `'${c}'`).join(", ")})` : "false");
// a repeat offer between its days can be seen, not contacted: "Starts again at 9 AM"
function needLive(o) {
  if (o.upcoming && !o.visible) {
    const at = new Date(o.startsAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toUpperCase();
    const e = precondition(`This offer starts again at ${at}. You can contact the shop then.`);
    e.code = "starts_later";
    throw e;
  }
}
function needOpen(o) {
  needLive(o);
  if (isNight() && !runs24x7(o.category)) {
    const e = precondition(`This business is closed for the night. Offers open again at ${BUSINESS_HOURS.open} AM.`);
    e.code = "closed_for_night";
    throw e;
  }
}

async function feed(where, params, cacheKey) {
  const free = await freeMode();
  const night = isNight();
  return cached(`feed:v2:${free}:${night}:${cacheKey}`, 30000, async () => {
    const rows = await rmany(
      `SELECT ${offerSelect(free)} FROM offers o JOIN businesses b ON b.id = o.owner_id
       WHERE ${listedSql(free)} AND (${hoursSql()} OR o.status = 'scheduled') AND o.category <> 'jobs' AND ${where}
       ORDER BY (o.status = 'scheduled'), o.ends_at LIMIT 300`, params);
    return rows.map(mapOffer);
  });
}
const notEnded = (list) => list.filter((o) => o.endsAt > Date.now());

// Job openings are shown only in the local area: within LOCAL_KM of the customer (near me), or the same pincode.
// Never in the whole-city feed.
export const LOCAL_KM = 10;
const LOCAL_SQL = `o.category <> 'jobs'`;

// The live offers in the area the customer chose: near a point, in a pincode, or a whole city.
// a category the admin switched off is hidden everywhere customers look (its offers are kept and come back when it's on)
async function areaFeed(query) {
  const off = await categoriesOff();
  const list = await areaFeedAll(query);
  return off.length ? list.filter((o) => !off.includes(o.category)) : list;
}
async function areaFeedAll(query) {
  if (query.lat != null && query.lng != null) {
    // ~1 km grid, so small GPS jitter reuses the cached result
    const lat = Math.round(Number(query.lat) * 100) / 100, lng = Math.round(Number(query.lng) * 100) / 100;
    const km = Math.min(50, Math.max(1, Number(query.radius) || 30));
    if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) throw bad("Bad location");
    const dLat = km / 111.2, dLng = km / (111.2 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
    const dist = "2 * 6371 * asin(sqrt(power(sin(radians(b.lat - $5) / 2), 2) + cos(radians($5)) * cos(radians(b.lat)) * power(sin(radians(b.lng - $6) / 2), 2)))";
    return notEnded(await feed(
      `b.lat BETWEEN $1 AND $2 AND b.lng BETWEEN $3 AND $4 AND ${dist} <= $7 AND (${LOCAL_SQL} OR ${dist} <= $8)`,
      [lat - dLat, lat + dLat, lng - dLng, lng + dLng, lat, lng, km, LOCAL_KM], `near:${lat},${lng},${km}`));
  }
  // one of the 59 districts (Dec 2026): every shop the team gave that district
  if (query.district) {
    const key = str(query.district, 60);
    // Greater Hyderabad (31 Dec 2026): every shop with an area, plus Hyderabad district; or one area ("hyd:kukatpally")
    if (key === GREATER_HYD) return notEnded(await feed(`(b.hyd_area IS NOT NULL OR b.district = 'hyderabad') AND ${LOCAL_SQL}`, [], `dist:${key}`));
    if (key.startsWith("hyd:")) {
      const area = key.slice(4);
      if (!HYD_AREAS.some((a) => a.key === area) && !(await hydAreasExtra()).some((a) => a.key === area)) throw bad("Pick an area");
      return notEnded(await feed(`b.hyd_area = $1 AND ${LOCAL_SQL}`, [area], `dist:${key}`));
    }
    if (!DISTRICT_KEYS.has(key)) throw bad("Pick a district");
    return notEnded(await feed(`b.district = $1 AND ${LOCAL_SQL}`, [key], `dist:${key}`));
  }
  if (query.pincode) {
    const pin = String(query.pincode).replace(/\D/g, "");
    if (pin.length !== 6) throw bad("Enter a 6-digit pincode");
    return notEnded(await feed("b.pincode = $1", [pin], `pin:${pin}`));
  }
  const city = str(query.city, 80);
  if (!city) throw bad("Pick a city");
  return notEnded(await feed(`b.city_key = $1 AND ${LOCAL_SQL}`, [city], `city:${city}`));
}

// Customer sign-in OFF (Admin → Settings, Dec 2026): offers can be seen with no account
const needViewer = async (ctx) => { if (!ctx.user && (await customerLoginOn())) needUser(ctx); return ctx.user || null; };

// Read-only offer pages, used by all three apps.
export function offerViewRoutes(r) {
  // logged in only (customers, partners and staff), unless customer sign-in is switched off
  r.get("/api/offers/:id", async (ctx) => { await needViewer(ctx); return offerFor(ctx, ctx.params.id); });
  // A shop's page (31 Dec 2026, Instagram-style): its details and every live post, newest first. Same viewer rules as
  // the offer page; a category switched off in Admin shows no posts.
  r.get("/api/shops/:id", async (ctx) => {
    await needViewer(ctx);
    const id = needUuid(ctx.params.id, "shop");
    const b = await rone(`SELECT b.id, b.name, b.category, b.address, b.area, b.city, b.pincode, b.lat, b.lng, b.instagram, b.youtube, b.hours, b.maps_url,
                                 b.rating_avg::float8 AS rating_avg, b.rating_count, b.hide_phone FROM businesses b WHERE b.id = $1 AND b.status = 'verified'`, [id]);
    if (!b) throw notFound("Shop not found");
    const off = await categoriesOff();
    const posts = off.includes(b.category) ? [] : notEnded(await feed("o.owner_id = $1", [id], `shop:${id}`)).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
    return {
      shop: { id: b.id, name: b.name, category: b.category, address: b.address || "", area: b.area || "", city: b.city, pincode: b.pincode, lat: b.lat, lng: b.lng,
        instagram: b.instagram || "", youtube: b.youtube || "", phoneHidden: b.hide_phone === true, ...(b.hours ? { hours: b.hours } : {}), ...(b.maps_url ? { mapsUrl: b.maps_url } : {}),
        rating: b.rating_count ? { avg: Number(b.rating_avg), count: b.rating_count } : null },
      posts,
      counts: { posts: posts.length, photos: posts.reduce((n, o) => n + (o.items || []).filter((x) => x.img && !x.vd).length, 0), videos: posts.reduce((n, o) => n + (o.items || []).filter((x) => x.vd).length, 0) },
    };
  });
  // the offer's full-size photo (the lists use the small card picture); same rules as the offer page
  r.get("/api/offers/:id/photo", async (ctx) => {
    await needViewer(ctx);
    const o = await offerFor(ctx, ctx.params.id);
    const row = await one("SELECT photo_ref FROM offers WHERE id = $1", [o.id]);
    return { photo: offerPhotoUrl(row?.photo_ref) };
  });
}

export function offerRoutes(r) {
  // ?lat=&lng=&radius=  |  ?pincode=  |  ?city=
  // Offers are for logged-in customers only. Anyone can see how many are live (Home: "12 live near you · Log in to see").
  r.get("/api/offers", async (ctx) => {
    await needViewer(ctx);
    return areaFeed(ctx.query);
  }, { cache: "private, max-age=30" }); // per person now: never kept in a shared cache

  // Logged out: only the numbers, no offer details. { total, byCategory: { food: 3, … } }
  r.get("/api/live-count", async ({ query }) => {
    const list = (await areaFeed(query)).filter((o) => o.category !== "jobs" && !o.upcoming); // live now only
    const byCategory = {};
    for (const o of list) byCategory[o.category] = (byCategory[o.category] || 0) + 1;
    return { total: list.length, byCategory };
  }, { cache: "public, max-age=30, s-maxage=60" });

  // the 59 districts for the customer's drop-down, with how many offers each has live now
  r.get("/api/districts", async () => {
    const free = await freeMode();
    return cached(`districts:${free}`, 120000, async () => {
      const rows = await rmany(`SELECT b.district AS key, count(o.id) FILTER (WHERE ${visibleSql(free)} AND o.category <> 'jobs')::int AS live
                                FROM businesses b LEFT JOIN offers o ON o.owner_id = b.id WHERE b.status = 'verified' AND b.district IS NOT NULL GROUP BY b.district`);
      const live = Object.fromEntries(rows.map((x) => [x.key, x.live]));
      return DISTRICTS.map((d) => ({ key: d.key, name: d.name, state: d.state, liveOffers: live[d.key] || 0 }));
    });
  }, { cache: "public, max-age=120" });

  // Greater Hyderabad's areas by zone, with how many offers each has live now
  r.get("/api/hyd-areas", async () => {
    const free = await freeMode();
    return cached(`districts:hyd:${free}`, 120000, async () => {
      const rows = await rmany(`SELECT b.hyd_area AS key, count(o.id) FILTER (WHERE ${visibleSql(free)} AND o.category <> 'jobs')::int AS live
                                FROM businesses b LEFT JOIN offers o ON o.owner_id = b.id WHERE b.status = 'verified' AND b.hyd_area IS NOT NULL GROUP BY b.hyd_area`);
      const live = Object.fromEntries(rows.map((x) => [x.key, x.live]));
      const areas = [...HYD_AREAS, ...(await hydAreasExtra())].map((a) => ({ ...a, liveOffers: live[a.key] || 0 }));
      return { zones: HYD_ZONES, districts: HYD_DISTRICTS, total: Object.values(live).reduce((s, n) => s + n, 0), areas };
    });
  }, { cache: "public, max-age=120" });

  r.get("/api/cities", async () => {
    const free = await freeMode();
    return cached(`cities:${free}`, 300000, async () => {
      const rows = await rmany(
        `SELECT b.city_key AS key, max(b.city) AS name, max(b.state) AS state, avg(b.lat) AS lat, avg(b.lng) AS lng,
                count(o.id) FILTER (WHERE ${visibleSql(free)})::int AS live
         FROM businesses b LEFT JOIN offers o ON o.owner_id = b.id
         WHERE b.status = 'verified' AND b.city_key <> '' GROUP BY b.city_key ORDER BY live DESC LIMIT 300`);
      return rows.map((c) => ({ key: c.key, name: c.name, state: c.state, lat: c.lat, lng: c.lng, liveOffers: c.live }));
    });
  }, { cache: "public, max-age=300" });

  r.post("/api/offers/:id/view", async (ctx) => {
    needUuid(ctx.params.id, "offer");
    await limit("ip:" + ctx.ip, "view", 300, 3600);
    await q("UPDATE offers SET views = views + 1 WHERE id = $1 AND status = 'live'", [ctx.params.id]);
  });

  // ---------- number exchange ----------
  // The owner's number is never in the offer. Logged-in customers get it here (free; the Customer Pass is switched off).
  r.post("/api/offers/:id/reveal", async (ctx) => {
    // customer sign-in OFF (Dec 2026): anyone can see the shop's number (call only), a limited number an hour per phone
    if (!ctx.user && !(await customerLoginOn())) {
      const o = await offerFor(ctx, ctx.params.id);
      needOpen(o);
      // (no account means no Customer Pass either: with sign-in off, numbers are free to see)
      const h = await one("SELECT hide_phone, instagram, youtube, calls_off FROM businesses WHERE id = $1", [o.ownerId]);
      if (h?.hide_phone && (h.instagram || h.youtube)) return { phone: null, hidden: true, instagram: h.instagram || "", youtube: h.youtube || "" };
      if (h?.calls_off) return { phone: null, noCalls: true };
      await limit("ip:" + ctx.ip, "revealGuest", 60, 3600, "You've viewed a lot of numbers. Please try again in an hour.");
      const c = await one("SELECT phone FROM business_contacts WHERE business_id = $1", [o.ownerId]);
      if (!c) throw notFound("The owner has not added a contact number");
      audit("number_viewed", null, { offerId: o.id, businessId: o.ownerId, guest: true });
      return { phone: c.phone };
    }
    const u = needUser(ctx);
    needConsent(u);
    const o = await offerFor(ctx, ctx.params.id);
    const own = o.ownerId === u.id;
    if (!own) needOpen(o);
    // the partner chose to hide the number: customers contact them on Instagram / YouTube (links are on the offer;
    // nothing secret, so no Customer Pass needed)
    if (!own) {
      const h = await one("SELECT hide_phone, instagram, youtube FROM businesses WHERE id = $1", [o.ownerId]);
      if (h?.hide_phone && (h.instagram || h.youtube)) return { phone: null, hidden: true, instagram: h.instagram || "", youtube: h.youtube || "" };
    }
    // Dec 2026: the partner switched calls off ("Customers can call me" on partner Home): no number, visit or message
    if (!own) {
      const off = await one("SELECT calls_off, address, city FROM businesses WHERE id = $1", [o.ownerId]);
      if (off?.calls_off) return { phone: null, noCalls: true };
    }
    const customer = await planActive(u.id, "customer");
    if (!customer && !own && !isStaff(u)) throw denied("Subscribe to the Customer Pass to see this number");
    const c = await one("SELECT phone FROM business_contacts WHERE business_id = $1", [o.ownerId]);
    if (!c) throw notFound("The owner has not added a contact number");
    if (customer && !own) {
      const prev = await one("SELECT how FROM customer_contacts WHERE customer_id = $1 AND offer_id = $2", [u.id, o.id]);
      if (!prev) {
        await limit(u.id, "reveal", 60, 3600, "You've viewed a lot of numbers. Please try again in an hour.");
        audit("number_viewed", u.id, { offerId: o.id, businessId: o.ownerId });
      }
      await q(`INSERT INTO customer_contacts (customer_id, offer_id, business_id, how, offer) VALUES ($1, $2, $3, 'Viewed number', $4)
               ON CONFLICT (customer_id, offer_id) DO UPDATE SET at = now(), offer = $4`, [u.id, o.id, o.ownerId, offerSummary(o)]);
    }
    return { phone: c.phone }; // call only: customers get no WhatsApp link
  });

  r.post("/api/offers/:id/log", async (ctx) => {
    const u = needUser(ctx);
    needConsent(u);
    if (!(await planActive(u.id, "customer"))) return { ok: false };
    const o = await offerFor(ctx, ctx.params.id);
    if (o.ownerId === u.id) return { ok: false };
    const how = str(ctx.body.how, 40) || "Contacted";
    await q(`INSERT INTO customer_contacts (customer_id, offer_id, business_id, how, offer) VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (customer_id, offer_id) DO UPDATE SET how = $4, at = now(), offer = $5`, [u.id, o.id, o.ownerId, how, offerSummary(o)]);
    return { ok: true };
  });

  // The customer chooses to send their name and number to the business (a lead).
  r.post("/api/offers/:id/share", async (ctx) => {
    const u = needUser(ctx);
    needConsent(u);
    if (!(await planActive(u.id, "customer"))) throw denied("Subscribe to the Customer Pass first");
    const o = await offerFor(ctx, ctx.params.id);
    needLive(o);
    if (!o.visible) throw precondition("This offer has ended");
    needOpen(o);
    if (o.ownerId === u.id) throw precondition("This is your own offer");
    const me = await one("SELECT name, phone FROM users WHERE id = $1", [u.id]);
    if (!me?.phone) throw precondition("Add your phone number in Account first");
    const prev = await one("SELECT 1 FROM leads WHERE offer_id = $1 AND customer_id = $2", [o.id, u.id]);
    if (!prev) {
      await limit(u.id, "share", 30, 3600, "You've shared your number a lot. Please try again in an hour.");
      audit("number_shared", u.id, { offerId: o.id, businessId: o.ownerId });
    }
    await q(`INSERT INTO leads (offer_id, owner_id, customer_id, name, phone, offer_title, offer_emoji) VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (offer_id, customer_id) DO UPDATE SET name = $4, phone = $5`, [o.id, o.ownerId, u.id, me.name || "Customer", me.phone, o.title, o.emoji]);
    await q(`INSERT INTO customer_contacts (customer_id, offer_id, business_id, how, offer) VALUES ($1, $2, $3, 'Shared my number', $4)
             ON CONFLICT (customer_id, offer_id) DO UPDATE SET how = 'Shared my number', at = now(), offer = $4`, [u.id, o.id, o.ownerId, offerSummary(o)]);
    return { ok: true };
  });

  r.get("/api/me/shared-offer-ids", async (ctx) => {
    const u = needUser(ctx);
    return (await many("SELECT offer_id FROM leads WHERE customer_id = $1", [u.id])).map((x) => x.offer_id);
  });

  r.get("/api/me/contacts", async (ctx) => {
    const u = needUser(ctx);
    const rows = await many("SELECT * FROM customer_contacts WHERE customer_id = $1 ORDER BY at DESC LIMIT 200", [u.id]);
    return rows.map((x) => {
      const o = x.offer || {};
      return {
        how: x.how, at: new Date(x.at).getTime(),
        offer: { id: x.offer_id, businessId: x.business_id, title: o.title, emoji: o.emoji, category: o.category, photoUrl: o.photoThumb || null,
          price: o.price, origPrice: o.origPrice, endsAt: o.endsAt, business: { name: o.businessName, area: o.area } },
      };
    });
  });

  // ---------- reports ----------
  r.post("/api/offers/:id/report", async (ctx) => {
    const u = needUser(ctx);
    const o = await loadOffer(ctx.params.id);
    if (!o) throw notFound("Offer not found");
    await limit(u.id, "report", 20, 86400);
    const reason = str(ctx.body.reason, 80);
    if (!reason) throw bad("Pick a reason");
    await q(`INSERT INTO reports (type, offer_id, business_id, state, city, reporter_id, reason, details) VALUES ('offer', $1, $2, $3, $4, $5, $6, $7)`,
      [o.id, o.ownerId, o.business.state, o.business.city, u.id, reason, str(ctx.body.details, 500)]);
    await q("UPDATE businesses SET report_count = report_count + 1 WHERE id = $1", [o.ownerId]);
  });
}
