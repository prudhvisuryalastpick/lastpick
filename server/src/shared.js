// Queries and shapes shared by several routes.
import { q } from "./db.js";
import { log } from "./log.js";
import { offerPhotoUrl } from "./storage.js";
import { OWNER_ACTIVE_SQL } from "./plans.js";
import { ALWAYS_ON_REMIND_DAYS, CONSENT_ACCEPTED, ms, num, precondition } from "./util.js";

// Consent is checked on the server, not only on screen: no number exchange, review or post without the current notice accepted.
export function needConsent(user, kind = "user") {
  const c = kind === "partner" ? user.partner_consent : user.consent;
  if (!CONSENT_ACCEPTED.includes(c?.version)) {
    const e = precondition(kind === "partner"
      ? "Please accept the latest business terms in Business profile before posting."
      : "Please accept the latest privacy notice and terms to continue.");
    e.code = kind === "partner" ? "partner_consent_required" : "consent_required";
    throw e;
  }
}

// Audit log: number views and shares, offers, reviews, admin actions, exports, deletions. Kept 1 year.
export function audit(type, actor, data = {}) {
  return q("INSERT INTO audit_log (type, actor, data) VALUES ($1, $2, $3)", [type, actor || null, data])
    .catch((e) => log.error("audit failed", { error: e.message }));
}

// An offer is shown to customers when it's live, not past its end, its business is verified,
// and the business's Business Pro plan (or extra days) is active (or the app is in free launch mode).
// Dec 2026: a partner can hide all their offers for a while ("Busy" switch): businesses.hidden_until
const SHOWING_SQL = "(b.hidden_until IS NULL OR b.hidden_until <= now())";
export const visibleSql = (free) => `(o.status = 'live' AND o.ends_at > now() AND b.status = 'verified' AND ${OWNER_ACTIVE_SQL("b", free)} AND ${SHOWING_SQL})`;
// A repeat offer between its days (after today's end time, before tomorrow's start): still listed for customers, with
// "Starts again tomorrow at 9 AM"; Call and "I'm interested" wait until it goes live again.
export const UPCOMING_SQL = "(o.status = 'scheduled' AND o.repeat_day > 1 AND o.starts_at > now() AND o.starts_at < now() + interval '36 hours')";
export const listedSql = (free) => `((o.status = 'live' AND o.ends_at > now()) OR ${UPCOMING_SQL}) AND b.status = 'verified' AND ${OWNER_ACTIVE_SQL("b", free)} AND ${SHOWING_SQL}`;

export const offerSelect = (free) => `
  o.id, o.owner_id, o.title, o.description, o.category, o.emoji, o.photo_thumb, (o.photo_ref IS NOT NULL) AS has_photo,
  o.orig_price::float8 AS orig_price, o.price::float8 AS price, o.quantity, o.items, o.ends_at, o.status, o.views, o.created_at, o.festival, o.starts_at, o.flags, o.repeat_days, o.repeat_left, o.repeat_day, o.always_on, o.confirmed_at, (o.edited_on = (now() AT TIME ZONE 'Asia/Kolkata')::date) AS edited_today,
  b.name AS b_name, b.area AS b_area, b.address AS b_address, b.city AS b_city, b.state AS b_state, b.city_key AS b_city_key, b.pincode AS b_pincode,
  b.lat AS b_lat, b.lng AS b_lng, b.rating_avg::float8 AS b_rating_avg, b.rating_count AS b_rating_count,
  b.instagram AS b_instagram, b.youtube AS b_youtube, b.hide_phone AS b_hide_phone, b.hours AS b_hours, b.maps_url AS b_maps_url,
  ${visibleSql(free)} AS visible, (${listedSql(free)}) AS listed, ${UPCOMING_SQL} AS upcoming,
  EXISTS (SELECT 1 FROM offer_boosts x WHERE x.offer_id = o.id AND x.status = 'active' AND x.ends_at > now()) AS featured`;

export const mapOffer = (r) => ({
  id: r.id, businessId: r.owner_id, ownerId: r.owner_id,
  business: {
    id: r.owner_id, name: r.b_name, address: r.b_address || "", area: r.b_area, city: r.b_city, state: r.b_state, cityKey: r.b_city_key, pincode: r.b_pincode,
    lat: r.b_lat, lng: r.b_lng, rating: r.b_rating_count ? { avg: num(r.b_rating_avg), count: r.b_rating_count } : null,
    instagram: r.b_instagram || "", youtube: r.b_youtube || "", phoneHidden: r.b_hide_phone === true,
    ...(r.b_hours ? { hours: r.b_hours } : {}), ...(r.b_maps_url ? { mapsUrl: r.b_maps_url } : {}),
  },
  title: r.title, description: r.description, category: r.category, emoji: r.emoji, photoUrl: offerPhotoUrl(r.photo_thumb), hasPhoto: !!r.has_photo,
  foodType: r.flags?.includes?.("nonveg") ? "nonveg" : r.flags?.includes?.("veg") ? "veg" : null,
  origPrice: num(r.orig_price), price: num(r.price), quantity: r.quantity, endsAt: ms(r.ends_at), status: r.status,
  // no end time (Dec 2026): customers see "Open now · every day"; the shop is asked "still on?" after 30 days
  ...(r.always_on ? { alwaysOn: true, ...(r.confirmed_at && Date.now() - new Date(r.confirmed_at).getTime() > ALWAYS_ON_REMIND_DAYS * 86400000 ? { askStillOn: true } : {}) } : {}),
  // item photos: links instead of the stored references (img = small, imgFull = full size)
  // a video (Dec 2026): a clip's stored reference becomes a link (url); YouTube / Instagram keep their id
  items: (r.items || []).map((it) => { if (!it?.ph) return it; const { ph, vd, ...rest } = it; return { ...rest, img: offerPhotoUrl(ph.c), imgFull: offerPhotoUrl(ph.f), ...(vd ? { vd: vd.k === "up" ? { k: "up", s: vd.s, url: offerPhotoUrl(vd.u) } : vd } : {}) }; }),
  visible: !!r.visible, ...(r.listed && !r.visible ? { listed: true } : {}), views: r.views, createdAt: ms(r.created_at), featured: !!r.featured,
  festival: r.festival || null, startsAt: r.starts_at ? ms(r.starts_at) : null, ...(r.upcoming ? { upcoming: true } : {}),
  // a repeating offer (up to 7 days, one post): day = today's day number, of days
  repeat: r.repeat_days > 1 ? { days: r.repeat_days, day: r.repeat_day, left: r.repeat_left } : null,
  editedToday: !!r.edited_today, // one edit a day per post (Dec 2026)
});

// Small copy of an offer kept with a customer's contact history (survives the offer being archived).
export const offerSummary = (o) => ({
  title: o.title, emoji: o.emoji, category: o.category, photoThumb: o.photoUrl || null, price: o.price, origPrice: o.origPrice,
  endsAt: o.endsAt, businessName: o.business.name, area: o.business.area, city: o.business.city,
});

// partner shop details change requests (details are locked after registration)
export const CHANGE_FIELDS = ["name", "phone", "address", "area", "other"];
export const mapChangeRequest = (r) => ({
  id: r.id, businessId: r.business_id, field: r.field, details: r.details, reason: r.reason, status: r.status, note: r.note || "",
  createdAt: ms(r.created_at), decidedAt: ms(r.decided_at),
  ...(r.business_name !== undefined ? { businessName: r.business_name, city: r.city, current: r.current_value ?? null } : {}),
});
export const mapReview = (r) => ({
  id: r.id, businessId: r.business_id, customerId: r.customer_id, name: r.name, rating: r.rating, text: r.text, offerTitle: r.offer_title,
  status: r.status, edited: r.edited, createdAt: ms(r.created_at), reply: r.reply_text ? { text: r.reply_text, at: ms(r.reply_at) } : null, tags: r.tags || [],
});

export const mapSub = (s) => s && ({
  plan: s.plan, status: s.status, currentPeriodEnd: ms(s.current_period_end), provider: s.provider,
  periodStart: ms(s.period_start), packDays: s.pack_days || null,
  active: ["active", "cancelled"].includes(s.status) && !!s.current_period_end && new Date(s.current_period_end) > new Date(),
});

// Adds a pack of days to a plan. The day of payment is Day 1 and the plan runs till 11:59:59 PM (India time) on its
// last day: 5 days bought on 25 Nov = 25–29 Nov. A top-up while the plan runs adds the days after its last day and
// keeps the run's start and pack. A 1-day pack (local ads, ₹49) is exactly 24 hours from payment; a top-up adds 24 hours. `run` is a query function (pool or transaction client).
export const ADD_PLAN_DAYS_SQL = `
  INSERT INTO subscriptions (user_id, plan, provider, status, months, current_period_end, period_start, pack_days, provider_subscription_id, granted_by)
  VALUES ($1, $2, $3, 'active', $7, CASE WHEN $4 = 1 THEN now() + interval '24 hours' ELSE lp_ist_day_end(now()) + make_interval(days => $4 - 1) END, now(), $4, $5, $6)
  ON CONFLICT (user_id, plan) DO UPDATE SET provider = $3, status = 'active', months = $7, updated_at = now(),
    provider_subscription_id = coalesce($5, subscriptions.provider_subscription_id), granted_by = coalesce($6, subscriptions.granted_by),
    period_start = CASE WHEN subscriptions.status IN ('active', 'cancelled') AND subscriptions.current_period_end > now() THEN coalesce(subscriptions.period_start, now()) ELSE now() END,
    pack_days = CASE WHEN subscriptions.status IN ('active', 'cancelled') AND subscriptions.current_period_end > now() THEN coalesce(subscriptions.pack_days, $4) ELSE $4 END,
    current_period_end = CASE WHEN subscriptions.status IN ('active', 'cancelled') AND subscriptions.current_period_end > now()
      THEN CASE WHEN $4 = 1 THEN subscriptions.current_period_end + interval '24 hours' ELSE lp_ist_day_end(subscriptions.current_period_end) + make_interval(days => $4) END
      ELSE CASE WHEN $4 = 1 THEN now() + interval '24 hours' ELSE lp_ist_day_end(now()) + make_interval(days => $4 - 1) END END`;
export const addPlanDays = (run, { userId, plan, days, provider, paymentId = null, by = null, months = 1 }) =>
  run(ADD_PLAN_DAYS_SQL, [userId, plan, provider, days, paymentId, by, months]);

export const mapBusiness = (b) => b && ({
  id: b.id, ownerId: b.id, name: b.name, category: b.category, categories: b.categories?.length ? b.categories : [b.category || "ads"],
  rating: b.rating_count ? { avg: num(b.rating_avg), count: b.rating_count } : null,
  about: b.about, address: b.address, area: b.area, city: b.city, state: b.state, pincode: b.pincode, lat: b.lat, lng: b.lng,
  status: b.status, statusNote: b.status_note, createdAt: ms(b.created_at), trialEndsAt: ms(b.trial_ends_at),
  // "Busy" switch (Dec 2026): offers hidden from customers until this time (null: showing)
  hiddenUntil: b.hidden_until && new Date(b.hidden_until) > new Date() ? ms(b.hidden_until) : null,
  callsOff: !!b.calls_off, // "Customers can call me" switched off (Dec 2026)
  phone: b.phone || "", whatsapp: b.whatsapp !== false, viaApp: b.via_app === true,
  instagram: b.instagram || "", youtube: b.youtube || "", hidePhone: b.hide_phone === true,
});

// Instagram page and YouTube channel links: a handle ("@shop", "shop") or a link. Saved as a clean https link, or "" to remove.
// Anything else (another site, a phone number, a long text) is refused, so nothing but these two sites can be linked.
export function socialLink(kind, v) {
  let s = String(v ?? "").trim();
  if (!s) return "";
  if (s.length > 200) return null;
  if (kind === "instagram") {
    const m = s.match(/^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/([A-Za-z0-9._]{1,30})\/?(?:\?.*)?$/i) || s.match(/^@?([A-Za-z0-9._]{1,30})$/);
    return m && /[A-Za-z]/.test(m[1]) && !["p", "reel", "explore", "accounts"].includes(m[1].toLowerCase()) ? `https://instagram.com/${m[1]}` : null;
  }
  let m = s.match(/^@([A-Za-z0-9._-]{3,30})$/);
  if (m) return `https://youtube.com/@${m[1]}`;
  m = s.match(/^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/((?:@|c\/|channel\/|user\/)[A-Za-z0-9._-]{2,60})\/?(?:\?.*)?$/i);
  return m ? `https://youtube.com/${m[1]}` : null;
}
