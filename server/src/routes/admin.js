// Admin panel API. "admin" (super admin) sees all of India. A "moderator" (area agent) sees only their area:
// the states in users.regions, narrowed to users.area_cities and/or users.area_pincodes when those are set.
import { categoriesOff, customerLoginOn, googleClientId, hydAreasExtra, mapsOn, partnerAppSignupOn, myPhotosOn, offerVideosOn, playBillingOn, setSetting, singleDeviceOn } from "../settings.js";
import { googlePlayOn } from "../googleplay.js";
import { needUser } from "../auth.js";
import { PLAN_NAMES, notify } from "../notify.js";
import { clearCache } from "../cache.js";
import { many, one, q, rmany, rone, tx } from "../db.js";
import { customerPassOn, freeMode, setFreeMode, subActive } from "../plans.js";
import { maintenanceSetting, setMaintenance } from "../maintenance.js";
import { noticesSetting, setNotices } from "../notices.js";
import { servedStatesNow } from "./partner.js";
import { moveOldHistory, storageStats } from "../history.js";
import { addPlanDays, audit, mapChangeRequest, socialLink } from "../shared.js";
import { CATEGORY_PHOTO_IDS, R2_ON, deleteFile, fileUrl, newKey, offerPhotoUrl, saveFile, storageCheck } from "../storage.js";
import { getSetting } from "../settings.js";
import { platformImpact } from "./insights.js";
import { CATEGORY_IDS, partnerForPosting, postOffer, saveOfferPhoto, videoData, videoDone, videoStart } from "./partner.js";
import { DISTRICTS, DISTRICT_KEYS, districtOfTown } from "../districts.js";
import { cleanHours } from "../shopinfo.js";
import { resolveMapLink } from "../maplink.js";
import { GREATER_HYD, HYD_AREAS, HYD_DISTRICTS, HYD_ZONES, hydAreaOf } from "../hydareas.js";
import { defaultPackGroups, loadPacks, packGroups, packsFor, PAY_PACKS, planPrice } from "./revenue.js";
import { recomputeRating } from "./reviews.js";
import { DAY, PLANS, STATUSES, TRIAL_DAYS, bad, cityKey, denied, maskEmail, maskPhone, ms, needUuid, normEmail, notFound, precondition, startOfDayIST, str, isDataImage, indianPhone, ALWAYS_ON_DAYS, ALWAYS_ON_REMIND_DAYS } from "../util.js";
import { locateShop } from "../geocode.js";
import { enqueue } from "../queue.js";

function staff(ctx, { superOnly = false } = {}) {
  const u = needUser(ctx);
  if (u.role === "admin") return { id: u.id, role: "admin", regions: null, canSee: () => true };
  if (u.role === "moderator" && !superOnly) {
    const regions = u.regions || [], cities = u.area_cities || [], pins = u.area_pincodes || [];
    // place = { state, city, pincode }; a missing city or pincode (e.g. a city total) isn't used to narrow
    const canSee = (place) => {
      const p = typeof place === "string" ? { state: place } : place || {};
      if (!regions.includes(p.state)) return false;
      if (cities.length && p.city != null && !cities.includes(cityKey(p.city))) return false;
      if (pins.length && p.pincode != null && !pins.includes(String(p.pincode))) return false;
      return true;
    };
    return { id: u.id, role: "moderator", regions, cities, pincodes: pins, canSee };
  }
  throw denied(superOnly ? "Super admins only" : "Admins only");
}
const superAdmin = (ctx) => staff(ctx, { superOnly: true });
const ACTIVE_SUB = "s.status IN ('active', 'cancelled') AND s.current_period_end > now()";

// Area and category filter shared by the admin lists: ?state=&city=&pincode=&category=
// Returns a SQL condition on the businesses table (alias b) plus its parameters, numbered from `start`.
function bizFilter(query, start = 1) {
  const f = { state: str(query.state, 60) || null, city: str(query.city, 80) || null, pincode: (String(query.pincode || "").replace(/\D/g, "").slice(0, 6)) || null, category: str(query.category, 30) || null };
  const where = [], params = [];
  // each "?" in a condition is the same parameter
  const add = (sql, v) => { params.push(v); where.push(sql.replaceAll("?", "$" + (start + params.length - 1))); };
  if (f.state) add("b.state = ?", f.state);
  if (f.city) add("b.city_key = ?", cityKey(f.city));
  if (f.pincode) add("b.pincode = ?", f.pincode);
  if (f.category) add("(b.category = ? OR ? = ANY(b.categories))", f.category);
  return { sql: where.length ? where.join(" AND ") : "TRUE", params, f };
}

export function adminRoutes(r) {
  r.get("/api/admin/stats", async (ctx) => {
    const me = staff(ctx);
    const free = await freeMode();
    // partner-side numbers follow the area / category filter; users, support and complaints are for all of India
    const bf = bizFilter(ctx.query || {});
    const t = await rone(`WITH b AS (SELECT * FROM businesses b WHERE ${bf.sql}) SELECT
      (SELECT count(*) FROM users)::int AS users,
      (SELECT count(*) FROM b)::int AS partners,
      (SELECT count(*) FROM b WHERE status = 'verified')::int AS verified,
      (SELECT count(*) FROM b WHERE status = 'pending')::int AS pending,
      (SELECT count(*) FROM b WHERE (lat IS NULL OR lng IS NULL) AND status IN ('pending', 'verified'))::int AS no_map,
      (SELECT count(*) FROM b WHERE status = 'suspended')::int AS suspended,
      (SELECT count(*) FROM subscriptions s WHERE plan = 'customer' AND ${ACTIVE_SUB})::int AS customers,
      (SELECT count(*) FROM subscriptions s JOIN b ON b.id = s.user_id WHERE s.plan = 'owner' AND ${ACTIVE_SUB})::int AS owners,
      (SELECT count(*) FROM subscriptions s JOIN b ON b.id = s.user_id WHERE s.plan = 'owner' AND ${ACTIVE_SUB} AND s.current_period_end < now() + interval '3 days')::int AS owners_ending,
      (SELECT count(*) FROM users u WHERE u.role = 'user' AND NOT EXISTS (SELECT 1 FROM businesses x WHERE x.id = u.id))::int AS customers_registered,
      (SELECT count(*) FROM users u WHERE u.role = 'user' AND u.created_at >= $${bf.params.length + 1} AND NOT EXISTS (SELECT 1 FROM businesses x WHERE x.id = u.id))::int AS customers_today,
      (SELECT count(*) FROM leads l JOIN b ON b.id = l.owner_id WHERE l.created_at > now() - interval '30 days')::int AS leads30,
      (SELECT count(*) FROM reports r WHERE r.status = 'open' AND (r.business_id IS NULL OR r.business_id IN (SELECT id FROM b)))::int AS open_reports,
      ((SELECT count(*) FROM offer_archive a JOIN b ON b.id = a.owner_id) + (SELECT coalesce(sum(pm.offers), 0) FROM partner_months pm JOIN b ON b.id = pm.owner_id))::int AS archived,
      (SELECT count(*) FROM offers o JOIN b ON b.id = o.owner_id WHERE o.status = 'live' AND o.ends_at > now() AND b.status = 'verified')::int AS live,
      (SELECT count(*) FROM offers o JOIN b ON b.id = o.owner_id WHERE o.created_at >= $${bf.params.length + 1})::int AS posted_today,
      (SELECT count(*) FROM b WHERE created_at >= $${bf.params.length + 1})::int AS joined_today,
      (SELECT count(*) FROM grievances WHERE status IN ('open', 'acknowledged'))::int AS open_grievances,
      (SELECT count(*) FROM reviews WHERE status = 'published')::int AS reviews`, [...bf.params, new Date(startOfDayIST())]);

    const cities = (await rmany(
      `SELECT b.city_key AS key, max(b.city) AS name, max(b.state) AS state,
              count(DISTINCT b.id) FILTER (WHERE b.status = 'verified')::int AS verified,
              count(o.id) FILTER (WHERE o.status = 'live' AND o.ends_at > now() AND b.status = 'verified')::int AS live
              , count(DISTINCT b.id)::int AS partners, count(DISTINCT b.id) FILTER (WHERE b.status = 'pending')::int AS pending
       FROM businesses b LEFT JOIN offers o ON o.owner_id = b.id WHERE b.city_key <> '' AND ${bf.sql} GROUP BY b.city_key ORDER BY live DESC, partners DESC LIMIT 300`, bf.params))
      .map((c) => ({ key: c.key, name: c.name, state: c.state, liveOffers: c.live, verifiedBusinesses: c.verified, partners: c.partners, pending: c.pending }))
      .filter((c) => me.canSee({ state: c.state, city: c.name }));
    const impact = await platformImpact();
    const support = await rone("SELECT count(*)::int AS n FROM support_tickets WHERE status = 'open'");
    return {
      role: me.role, regions: me.regions, areaCities: me.cities || [], areaPincodes: me.pincodes || [], freeMode: free, impact, openSupport: support.n, filter: bf.f,
      totals: {
        users: t.users, partners: t.partners, ownersEnding: t.owners_ending, customersRegistered: t.customers_registered, customersToday: t.customers_today, verified: t.verified, pending: t.pending, suspended: t.suspended, customers: t.customers, owners: t.owners,
        noMapPoint: t.no_map, leads30: t.leads30, openReports: t.open_reports, archived: t.archived, reviews: t.reviews, postedToday: t.posted_today, joinedToday: t.joined_today,
        liveOffers: me.role === "admin" ? t.live : cities.reduce((n, c) => n + c.liveOffers, 0), openGrievances: me.role === "admin" ? t.open_grievances : null,
      },
      cities,
    };
  });

  // Users, split into customers (no business) and partners (have a business). ?kind=customers|partners&q=
  const userSel = `SELECT u.*, EXISTS (SELECT 1 FROM user_photos p WHERE p.user_id = u.id) AS has_photo, b.name AS b_name, b.category AS b_category, b.area AS b_area, b.city AS b_city, b.state AS b_state,
                   b.pincode AS b_pincode, b.status AS b_status, b.trial_ends_at AS b_trial,
                   sc.status AS c_status, sc.current_period_end AS c_end, so.status AS o_status, so.current_period_end AS o_end
                   FROM users u LEFT JOIN businesses b ON b.id = u.id
                   LEFT JOIN subscriptions sc ON sc.user_id = u.id AND sc.plan = 'customer'
                   LEFT JOIN subscriptions so ON so.user_id = u.id AND so.plan = 'owner'`;
  const kindWhere = (kind) => (kind === "partners" ? "b.id IS NOT NULL" : kind === "customers" ? "b.id IS NULL AND u.role = 'user'" : "TRUE");
  const findUsers = async (kind, s, limit) => {
    const k = kindWhere(kind);
    if (!s) return many(`${userSel} WHERE ${k} ORDER BY u.created_at DESC LIMIT ${limit}`);
    if (s.includes("@")) return many(`${userSel} WHERE ${k} AND lower(u.email) = $1`, [normEmail(s)]);
    if (/\d{6,}/.test(s.replace(/\D/g, ""))) return many(`${userSel} WHERE ${k} AND u.phone = $1 LIMIT 20`, ["+91" + s.replace(/\D/g, "").slice(-10)]);
    return many(`${userSel} WHERE ${k} AND (lower(u.name) LIKE $1 OR lower(b.name) LIKE $1) ORDER BY u.name LIMIT 50`, ["%" + s.toLowerCase().replace(/[%_\\]/g, "\\$&") + "%"]);
  };
  const sub = (status, end) => (status ? { status, until: ms(end), active: subActive({ status, current_period_end: end }) } : null);
  const userRow = (u, full = false) => ({
    // masked: the full phone and e-mail are shown only through /reveal or the CSV export, both logged
    id: u.id, name: u.name, phone: full ? u.phone : maskPhone(u.phone), email: full ? u.email : maskEmail(u.email), masked: !full, role: u.role, regions: u.regions || [], areaCities: u.area_cities || [], areaPincodes: u.area_pincodes || [],
    phoneVerified: !!u.phone_verified_at, createdAt: ms(u.created_at), lastLoginAt: ms(u.last_login_at), lastLoginDevice: u.last_login_device || "",
    consentVersion: u.consent?.version || null, consentAt: u.consent?.at || null, partnerConsentVersion: u.partner_consent?.version || null, partnerConsentAt: u.partner_consent?.at || null,
    customer: sub(u.c_status, u.c_end), owner: sub(u.o_status, u.o_end),
    business: u.b_name ? { name: u.b_name, category: u.b_category, area: u.b_area, city: u.b_city, state: u.b_state, pincode: u.b_pincode, status: u.b_status, hasPhoto: !!u.has_photo, trialEndsAt: ms(u.b_trial) } : null,
  });
  r.get("/api/admin/users", async (ctx) => {
    superAdmin(ctx);
    const rows = await findUsers(ctx.query.kind, str(ctx.query.q, 80), 500);
    return rows.map((u) => userRow(u));
  });
  // Full list with contact details for the CSV download. Logged (who downloaded which list, and when).
  r.get("/api/admin/users/export", async (ctx) => {
    const me = superAdmin(ctx);
    const kind = ctx.query.kind === "partners" ? "partners" : "customers";
    const rows = await many(`${userSel} WHERE ${kindWhere(kind)} ORDER BY u.created_at DESC LIMIT 20000`);
    audit("admin_export_users", me.id, { kind, count: rows.length });
    return rows.map((u) => userRow(u, true));
  });

  // Checks file storage end to end: save a tiny file, read it back through its link, delete it.
  r.get("/api/admin/storage-check", async (ctx) => { superAdmin(ctx); return storageCheck(); });
  // Storage card in Settings: database size, partner history files in R2, last nightly move (history.js).
  r.get("/api/admin/storage", async (ctx) => { superAdmin(ctx); return storageStats(); });
  // E-mail all partners (super admins): every verified partner with an e-mail gets the same message, one e-mail each
  // (queued, so a slow e-mail service never stops the page). The send must name how many it expects (no surprises).
  const PARTNER_MAIL_SQL = `SELECT u.id, u.name, u.email FROM businesses b JOIN users u ON u.id = b.id
                            WHERE b.status = 'verified' AND u.email IS NOT NULL AND u.email <> '' ORDER BY b.name`;
  r.get("/api/admin/partner-email", async (ctx) => {
    superAdmin(ctx);
    const list = await many(PARTNER_MAIL_SQL);
    return { count: list.length, sample: list.slice(0, 5).map((x) => ({ name: x.name, email: maskEmail(x.email) })) };
  });
  r.post("/api/admin/partner-email", async (ctx) => {
    const me = superAdmin(ctx);
    const subject = str(ctx.body?.subject, 120).trim(), message = String(ctx.body?.message ?? "").trim().slice(0, 4000);
    if (subject.length < 3) throw bad("Write a subject");
    if (message.length < 10) throw bad("Write the message (at least a sentence)");
    const list = await many(PARTNER_MAIL_SQL);
    if (Number(ctx.body?.expect) !== list.length) throw precondition(`The number of partners changed to ${list.length}. Check the preview and send again.`);
    if (!list.length) throw precondition("No verified partners with an e-mail yet");
    for (const x of list) await enqueue("partner_email", { uid: x.id, subject, message });
    audit("admin_partner_email", me.id, { subject, count: list.length });
    return { queued: list.length };
  });

  r.post("/api/admin/storage/move-now", async (ctx) => {
    const me = superAdmin(ctx);
    const res = await moveOldHistory();
    audit("history_moved", me.id, res);
    return storageStats();
  });

  // A user's Terms acceptances with the exact text they accepted (for disputes). Logged.
  // the partner's shop photo (admins only; every view is logged)
  r.get("/api/admin/users/:id/photo", async (ctx) => {
    const me = superAdmin(ctx);
    const id = needUuid(ctx.params.id, "user");
    const row = await one("SELECT data FROM user_photos WHERE user_id = $1", [id]);
    audit("admin_view_photo", me.id, { target: id });
    return { photo: await fileUrl(row?.data, 600) };
  });

  r.get("/api/admin/users/:id/consents", async (ctx) => {
    const me = superAdmin(ctx);
    const id = needUuid(ctx.params.id, "user");
    const u = await one("SELECT id, name, email, phone, created_at FROM users WHERE id = $1", [id]);
    if (!u) throw notFound("User not found");
    const rows = await many(`SELECT l.kind, l.version, l.items, l.user_agent, l.ip, l.read_full, l.at, l.doc_hash, d.text
                             FROM consent_log l LEFT JOIN consent_documents d ON d.hash = l.doc_hash
                             WHERE l.user_id = $1 ORDER BY l.at DESC LIMIT 50`, [id]);
    audit("admin_view_consents", me.id, { target: id });
    return {
      user: { id: u.id, name: u.name, email: u.email || "", phone: u.phone || "", createdAt: ms(u.created_at) },
      consents: rows.map((r) => ({ kind: r.kind, version: r.version, items: r.items || [], device: r.user_agent, ip: r.ip, readFull: r.read_full, at: ms(r.at), hash: r.doc_hash, text: r.text || null })),
    };
  });

  // Show one user's full phone and e-mail. Every reveal is written to the audit log (who, whose, when).
  r.post("/api/admin/users/:id/reveal", async (ctx) => {
    const me = superAdmin(ctx);
    const id = needUuid(ctx.params.id, "user");
    const u = await one("SELECT phone, email FROM users WHERE id = $1", [id]);
    if (!u) throw notFound("User not found");
    audit("admin_reveal_user", me.id, { target: id });
    return { phone: u.phone || "", email: u.email || "" };
  });

  // Admins and area agents, with their areas (full e-mail: they are the LastPick team, not customers).
  r.get("/api/admin/team", async (ctx) => {
    superAdmin(ctx);
    const rows = await many("SELECT id, name, email, role, regions, area_cities, area_pincodes FROM users WHERE role IN ('admin', 'moderator', 'support') ORDER BY role, name");
    return rows.map((u) => ({ id: u.id, name: u.name, email: u.email || "", role: u.role, regions: u.regions || [], areaCities: u.area_cities || [], areaPincodes: u.area_pincodes || [] }));
  });

  // Set someone's role: "user", "moderator" (area agent: states, optionally narrowed to cities and/or pincodes) or "admin".
  r.post("/api/admin/role", async (ctx) => {
    const me = superAdmin(ctx);
    const role = ctx.body.role;
    if (!["user", "moderator", "admin"].includes(role)) throw bad("Unknown role"); // Support Desk in-charges are separate accounts: /api/desk/incharges
    const existing = ctx.body.userId ? null : await one("SELECT role FROM users WHERE lower(email) = $1", [normEmail(ctx.body.email)]);
    if (existing?.role === "support") throw precondition("This is a Support Desk account. Manage it in the Support Desk → Area in-charges");
    const target = ctx.body.userId
      ? await one("SELECT id FROM users WHERE id = $1", [needUuid(ctx.body.userId, "user")])
      : await one("SELECT id FROM users WHERE lower(email) = $1", [normEmail(ctx.body.email)]);
    if (!target) throw notFound("No such user");
    if (target.id === me.id && role !== "admin") throw precondition("You can't remove your own admin access");
    const list = (v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []);
    const agent = role === "moderator";
    const regions = agent ? list(ctx.body.regions).map((x) => str(x, 60)).filter(Boolean) : [];
    const cities = agent ? [...new Set(list(ctx.body.cities).map((x) => cityKey(str(x, 60))).filter(Boolean))].slice(0, 50) : [];
    const pincodes = agent ? [...new Set(list(ctx.body.pincodes).map((x) => String(x).replace(/\D/g, "")))].filter((x) => /^[1-9]\d{5}$/.test(x)).slice(0, 200) : [];
    if (agent && !regions.length) throw bad("Pick at least one state for the area agent");
    // changing a role signs that person out everywhere, so the new role applies at once
    await q("UPDATE users SET role = $2, regions = $3, area_cities = $4, area_pincodes = $5, token_version = token_version + 1 WHERE id = $1",
      [target.id, role, regions, cities, pincodes]);
    audit("admin_role", me.id, { target: target.id, role, regions, cities, pincodes });
  });

  // Registrations by pincode (partners), optionally for one category. Customers don't give a pincode, so only totals.
  // Every state, city and pincode that has a partner: fills the admin's area filter (moderators: their area only)
  r.get("/api/admin/areas", async (ctx) => {
    const me = staff(ctx);
    const rows = await many(`SELECT b.state, max(b.city) AS city, b.city_key, b.pincode, max(b.area) AS area, count(*)::int AS n
                             FROM businesses b WHERE b.state <> '' GROUP BY b.state, b.city_key, b.pincode ORDER BY b.state, 2, b.pincode LIMIT 5000`);
    const seen = rows.filter((x) => me.canSee({ state: x.state, city: x.city, pincode: x.pincode || null }));
    const states = [...new Set(seen.map((x) => x.state))];
    const cities = [...new Map(seen.filter((x) => x.city_key).map((x) => [x.state + "|" + x.city_key, { state: x.state, city: x.city }])).values()];
    const pincodes = seen.filter((x) => x.pincode).map((x) => ({ pincode: x.pincode, area: x.area, city: x.city, state: x.state, partners: x.n }));
    return { states, cities, pincodes };
  });

  r.get("/api/admin/pincodes", async (ctx) => {
    const me = staff(ctx);
    const bf = bizFilter({ ...ctx.query, pincode: "" }, 2);
    const rows = await many(
      `SELECT b.pincode, max(b.area) AS area, max(b.city) AS city, max(b.state) AS state, count(*)::int AS partners,
              count(*) FILTER (WHERE b.status = 'verified')::int AS verified,
              count(*) FILTER (WHERE b.status = 'pending')::int AS pending,
              count(*) FILTER (WHERE b.created_at >= $1)::int AS today,
              (SELECT count(*) FROM offers o WHERE o.owner_id = ANY(array_agg(b.id)) AND o.status = 'live' AND o.ends_at > now())::int AS live,
              (SELECT count(*) FROM subscriptions s WHERE s.user_id = ANY(array_agg(b.id)) AND s.plan = 'owner' AND ${ACTIVE_SUB})::int AS subs,
              (SELECT count(*) FROM subscriptions s WHERE s.user_id = ANY(array_agg(b.id)) AND s.plan = 'owner' AND ${ACTIVE_SUB} AND s.current_period_end < now() + interval '3 days')::int AS ending
       FROM businesses b
       WHERE b.pincode <> '' AND ${bf.sql}
       GROUP BY b.pincode ORDER BY partners DESC, b.pincode LIMIT 500`, [new Date(startOfDayIST()), ...bf.params]);
    const customers = await one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE created_at >= $1)::int AS today FROM users u WHERE role = 'user' AND NOT EXISTS (SELECT 1 FROM businesses b WHERE b.id = u.id)`, [new Date(startOfDayIST())]);
    return { pincodes: rows.filter((x) => me.canSee({ state: x.state, city: x.city, pincode: x.pincode })), customers: me.role === "admin" ? customers : null };
  });

  // ---------- every partner offer, by area (Dec 2026) ----------
  // ?state=&city=&pincode=&category= (the admin filter bar), ?status=live|upcoming|hidden|all, ?q= shop or offer name.
  // live: customers see it now · upcoming: a repeat waiting for its next day ("Starts again") · hidden: the partner's
  // busy switch is on. Area in-charges see only their area.
  r.get("/api/admin/offers", async (ctx) => {
    const me = staff(ctx);
    const status = ["live", "upcoming", "hidden", "all"].includes(ctx.query.status) ? ctx.query.status : "all";
    const s = str(ctx.query.q, 80).toLowerCase();
    const bf = bizFilter(ctx.query || {}, 2);
    const rows = await many(
      `SELECT o.id, o.title, o.category, o.status, o.ends_at, o.starts_at, o.created_at, o.views, o.repeat_days, o.repeat_day, o.items,
              b.id AS b_id, b.name AS b_name, b.area, b.city, b.state, b.pincode, b.hidden_until, b.calls_off,
              (SELECT count(*) FROM leads l WHERE l.offer_id = o.id)::int AS leads
       FROM offers o JOIN businesses b ON b.id = o.owner_id
       WHERE o.status IN ('live', 'scheduled') AND o.ends_at > now()
         AND ($1::text = '' OR lower(o.title) LIKE '%' || $1 || '%' OR lower(b.name) LIKE '%' || $1 || '%')
         AND ${bf.sql}
       ORDER BY b.state, b.city, b.name, o.ends_at LIMIT 1000`, [s.replace(/[%_\\]/g, ""), ...bf.params]);
    const now = Date.now();
    return rows.filter((r) => me.canSee({ state: r.state, city: r.city, pincode: r.pincode })).map((r) => {
      const hidden = r.hidden_until && ms(r.hidden_until) > now;
      const state = hidden ? "hidden" : r.status === "scheduled" ? "upcoming" : "live";
      return { id: r.id, title: r.title, category: r.category, state, endsAt: ms(r.ends_at), startsAt: r.starts_at ? ms(r.starts_at) : null, createdAt: ms(r.created_at),
        views: r.views, leads: r.leads, repeat: r.repeat_days > 1 ? { day: r.repeat_day, days: r.repeat_days } : null, photos: (r.items || []).filter((x) => x?.ph).length,
        business: { id: r.b_id, name: r.b_name, area: r.area, city: r.city, state: r.state, pincode: r.pincode, callsOff: !!r.calls_off, hiddenUntil: hidden ? ms(r.hidden_until) : null } };
    }).filter((o) => status === "all" || o.state === status);
  });

  r.get("/api/admin/businesses", async (ctx) => {
    const me = staff(ctx);
    const status = STATUSES.includes(ctx.query.status) ? ctx.query.status : null;
    // ?q= business or owner name, or phone; ?plan=active|expiring|none; plus the area / category filter
    const s = str(ctx.query.q, 80).toLowerCase();
    const digits = s.replace(/\D/g, "");
    const plan = ["active", "expiring", "none"].includes(ctx.query.plan) ? ctx.query.plan : null;
    const noMap = ctx.query.map === "missing"; // shops without a map point (customers near them can't see their offers)
    const viaApp = ctx.query.via === "app"; // registered in the Partner app (Google Play): the team completes their registration
    const bf = bizFilter(ctx.query || {}, 5);
    const rows = await many(
      `SELECT b.*, c.phone, u.name AS owner_name, (SELECT count(*) FROM business_contacts c2 WHERE c2.phone = c.phone)::int AS same_phone,
              s.status AS s_status, s.current_period_end AS s_end,
              (SELECT count(*) FROM offers o WHERE o.owner_id = b.id AND o.status = 'live' AND o.ends_at > now())::int AS live,
              ((SELECT count(*) FROM offer_archive a WHERE a.owner_id = b.id) + (SELECT coalesce(sum(pm.offers), 0) FROM partner_months pm WHERE pm.owner_id = b.id))::int AS past
       FROM businesses b JOIN users u ON u.id = b.id LEFT JOIN business_contacts c ON c.business_id = b.id
       LEFT JOIN subscriptions s ON s.user_id = b.id AND s.plan = 'owner'
       WHERE ($1::text IS NULL OR b.status = $1)
         AND ($2::text = '' OR lower(b.name) LIKE $3 OR lower(u.name) LIKE $3 OR ($4::text <> '' AND length($4) >= 6 AND c.phone LIKE '%' || $4 || '%'))
         AND ${bf.sql}
       ORDER BY b.created_at DESC LIMIT 500`, [status, s, "%" + s.replace(/[%_\\]/g, "\\$&") + "%", digits, ...bf.params]);
    const now = Date.now();
    const planOf = (b) => {
      const end = subActive({ status: b.s_status, current_period_end: b.s_end }) ? ms(b.s_end) : null;
      return !end ? "none" : end - now < 3 * DAY ? "expiring" : "active";
    };
    return rows.filter((b) => me.canSee({ state: b.state, city: b.city, pincode: b.pincode })).filter((b) => !viaApp || b.via_app).filter((b) => !noMap || b.lat == null || b.lng == null).filter((b) => !plan || planOf(b) === plan || (plan === "active" && planOf(b) === "expiring")).map((b) => {
      const flags = [];
      if (b.lat == null || b.lng == null) flags.push("No map point · customers can't see its offers");
      if (b.report_count >= 2) flags.push(`Reported ${b.report_count}×`);
      if (b.same_phone > 1) flags.push("Same phone as another business");
      if (Date.now() - ms(b.created_at) < 2 * DAY) flags.push("New in last 48 h");
      if (b.categories_changed_at && Date.now() - ms(b.categories_changed_at) < 7 * DAY) flags.push("Changed categories this week");
      if (b.via_app && (b.status !== "verified" || planOf(b) === "none")) flags.push("Registered in app · contact to complete");
      return {
        id: b.id, name: b.name, ownerName: b.owner_name || "", pincode: b.pincode, liveOffers: b.live, pastOffers: b.past, plan: planOf(b), category: b.category, categories: b.categories?.length ? b.categories : [b.category],
        rating: b.rating_count ? { avg: Number(b.rating_avg), count: b.rating_count } : null, address: b.address, area: b.area, city: b.city, state: b.state,
        lat: b.lat, lng: b.lng, noMapPoint: b.lat == null || b.lng == null, status: b.status, statusNote: b.status_note, reportCount: b.report_count, createdAt: ms(b.created_at), phone: maskPhone(b.phone), masked: true, flags,
        viaApp: b.via_app === true, trialEndsAt: ms(b.trial_ends_at), planUntil: subActive({ status: b.s_status, current_period_end: b.s_end }) ? ms(b.s_end) : null,
      };
    });
  });

  // ---------- map point (customers within 30 km of the shop see its offers; without one, nobody near it does) ----------
  // Look the address up again (once, when the admin presses the button).
  r.post("/api/admin/businesses/:id/locate", async (ctx) => {
    const me = staff(ctx);
    const id = needUuid(ctx.params.id, "business");
    const b = await one("SELECT address, area, city, state, pincode FROM businesses WHERE id = $1", [id]);
    if (!b) throw notFound("Business not found");
    if (!me.canSee(b)) throw denied("This business is outside your area");
    const pt = await locateShop(b);
    if (!pt) throw precondition("The map service couldn't find this address right now. Try again in a minute, or paste the shop's Google Maps link.");
    await q("UPDATE businesses SET lat = $2, lng = $3, updated_at = now() WHERE id = $1", [id, pt.lat, pt.lng]);
    clearCache("feed:"); clearCache("cities:");
    audit("admin_map_point", me.id, { businessId: id, how: "lookup", exact: pt.exact });
    return { lat: pt.lat, lng: pt.lng, exact: pt.exact };
  });
  // Set the exact spot (from the shop's Google Maps link, read on the admin's device, or typed numbers).
  r.post("/api/admin/businesses/:id/map-point", async (ctx) => {
    const me = staff(ctx);
    const id = needUuid(ctx.params.id, "business");
    const lat = Number(ctx.body?.lat), lng = Number(ctx.body?.lng);
    // inside India (roughly), so a swapped or mistyped number is caught
    if (!(lat >= 6 && lat <= 37.6 && lng >= 68 && lng <= 97.5)) throw bad("That point isn't in India. Check the link or the numbers (latitude first, then longitude).");
    const b = await one("SELECT state, city, pincode FROM businesses WHERE id = $1", [id]);
    if (!b) throw notFound("Business not found");
    if (!me.canSee(b)) throw denied("This business is outside your area");
    await q("UPDATE businesses SET lat = $2, lng = $3, updated_at = now() WHERE id = $1", [id, lat, lng]);
    clearCache("feed:"); clearCache("cities:");
    audit("admin_map_point", me.id, { businessId: id, how: "manual" });
    return { lat, lng };
  });

  // Full business phone (to call and verify). Area agents only for businesses in their area; logged.
  r.post("/api/admin/businesses/:id/reveal", async (ctx) => {
    const me = staff(ctx);
    const id = needUuid(ctx.params.id, "business");
    const b = await one("SELECT b.state, b.city, b.pincode, c.phone FROM businesses b LEFT JOIN business_contacts c ON c.business_id = b.id WHERE b.id = $1", [id]);
    if (!b) throw notFound("Business not found");
    if (!me.canSee(b)) throw denied("This business is outside your area");
    audit("admin_reveal_business", me.id, { target: id });
    return { phone: b.phone || "" };
  });

  r.post("/api/admin/businesses/:id/status", async (ctx) => {
    const me = staff(ctx);
    const id = needUuid(ctx.params.id, "business");
    const status = ctx.body.status;
    if (!STATUSES.includes(status)) throw bad("Unknown status");
    const b = await one("SELECT state, city, pincode, name, status, lat, lng FROM businesses WHERE id = $1", [id]);
    if (!b) throw notFound("Business not found");
    if (!me.canSee(b)) throw denied("This business is outside your area");
    // a verified shop without a map point is invisible to customers near it: set the point first
    if (status === "verified" && (b.lat == null || b.lng == null)) throw precondition("This shop has no map point, so customers near it won't see its offers. Set its map point first (Find location again, or paste its Google Maps link).");
    const note = str(ctx.body.note, 300);
    // No automatic free days at verification: while Free mode is on every verified partner posts; otherwise a plan
    // (or extra days an admin gives by hand) is needed.
    await q(`UPDATE businesses SET status = $2, status_note = $3, reviewed_by = $4, reviewed_at = now()
             WHERE id = $1`, [id, status, note, me.id]);
    clearCache("feed:"); clearCache("cities:");
    audit("admin_business_status", me.id, { businessId: id, status });
    // tell the partner (only when the status really changes)
    if (status !== b.status && status !== "pending") {
      const after = await one("SELECT trial_ends_at FROM businesses WHERE id = $1", [id]);
      await notify(id, "business_" + status, { business: b.name, note, trialEnds: after?.trial_ends_at });
    }
  });

  // Super admins: replace one of a category's 5 Home photos (stored in R2 under a new key, so phones fetch it).
  r.post("/api/admin/category-photo", async (ctx) => {
    const me = superAdmin(ctx);
    const { category, slot, photo } = ctx.body || {};
    if (!CATEGORY_PHOTO_IDS.includes(category)) throw bad("Pick a category");
    // slot 1-5: the Home tile photos; slot "offer": the one common picture shown on every offer of the category
    const n = slot === "offer" ? "offer" : Number(slot);
    if (n !== "offer" && !(n >= 1 && n <= 5)) throw bad("Pick photo 1 to 5");
    if (n === "offer" && ["bus", "ads", "pets", "rentals", "food", "bakery", "icecream"].includes(category)) throw bad("This category doesn't use a single offer picture");
    if (!isDataImage(photo, 400_000)) throw bad("Choose a JPEG, PNG or WebP photo");
    if (!R2_ON) throw precondition("Photo storage (R2) isn't set up");
    const ext = /^data:image\/webp/.test(photo) ? "webp" : /^data:image\/png/.test(photo) ? "png" : "jpg";
    const ref = await saveFile(`categories/${category}-${n}-${newKey("v", ext)}`, photo);
    const map = { ...(await getSetting("category_photos", {})) };
    const old = map[`${category}-${n}`];
    map[`${category}-${n}`] = ref.slice(3);
    await setSetting("category_photos", map, me.id);
    if (old) await deleteFile("r2:" + old).catch(() => {});
    audit("admin_category_photo", me.id, { category, slot: n });
    return { ok: true };
  });

  // Super admins: change a partner's category (partners can't). Their live offers end; the reason is logged.
  // Super admins: correct a partner's details (shop name, about, address, area, city, state, pincode, contact number).
  // Only the fields sent change; every change is logged with the old and new value and the reason.
  r.post("/api/admin/businesses/:id/details", async (ctx) => {
    const me = superAdmin(ctx);
    const id = needUuid(ctx.params.id, "business");
    const reason = str(ctx.body?.reason, 300);
    if (reason.length < 3) throw bad("Write the reason (kept in the log)");
    const b = await one("SELECT b.name, b.about, b.address, b.area, b.city, b.state, b.pincode, c.phone FROM businesses b LEFT JOIN business_contacts c ON c.business_id = b.id WHERE b.id = $1", [id]);
    if (!b) throw notFound("Business not found");
    const limits = { name: 120, about: 1000, address: 300, area: 100, city: 80, state: 60, pincode: 6 };
    const set = {}, changes = {};
    for (const k of Object.keys(limits)) {
      if (ctx.body?.[k] == null) continue;
      const v = str(ctx.body[k], limits[k]);
      if (k === "name" && v.length < 2) throw bad("Shop name is too short");
      if (k === "pincode" && !/^\d{6}$/.test(v)) throw bad("Pincode must be 6 digits");
      if ((b[k] || "") !== v) { set[k] = v; changes[k] = { from: b[k] || "", to: v }; }
    }
    let phone = null;
    if (ctx.body?.phone != null) {
      phone = indianPhone(ctx.body.phone);
      if (!phone) throw bad("Enter a valid 10-digit Indian mobile number");
      if (phone !== b.phone) changes.phone = { from: maskPhone(b.phone || ""), to: maskPhone(phone) }; else phone = null;
    }
    if (!Object.keys(changes).length) return { changed: [] };
    await tx(async (c) => {
      const keys = Object.keys(set);
      if (keys.length) {
        const cols = keys.map((k, i) => `${k} = $${i + 2}`);
        if (set.city != null) { cols.push(`city_key = $${keys.length + 2}`); }
        await c.query(`UPDATE businesses SET ${cols.join(", ")}, updated_at = now() WHERE id = $1`, [id, ...keys.map((k) => set[k]), ...(set.city != null ? [cityKey(set.city)] : [])]);
      }
      if (phone) await c.query(`INSERT INTO business_contacts (business_id, phone, whatsapp) VALUES ($1, $2, true) ON CONFLICT (business_id) DO UPDATE SET phone = $2, updated_at = now()`, [id, phone]);
    });
    // a new pincode or address moves the shop's map point too (customers within 30 km of the shop see its offers)
    if (["pincode", "address", "area", "city"].some((k) => k in set)) {
      const nb = await one("SELECT address, area, city, state, pincode FROM businesses WHERE id = $1", [id]);
      const pt = await locateShop(nb);
      if (pt) { await q("UPDATE businesses SET lat = $2, lng = $3 WHERE id = $1", [id, pt.lat, pt.lng]); changes.mapPoint = { exact: pt.exact }; }
      else changes.mapPoint = { notFound: true }; // the admin panel says so: set the point by hand
    }
    clearCache("feed:"); clearCache("cities:");
    await audit("admin_details_changed", me.id, { businessId: id, changes, reason });
    return { changed: Object.keys(changes), mapPointNotFound: !!changes.mapPoint?.notFound };
  });

  // Partners' requests to change their locked shop details. The team changes the details above, then closes the request.
  r.get("/api/admin/change-requests", async (ctx) => {
    const me = staff(ctx);
    const status = ["open", "done", "rejected"].includes(ctx.query?.status) ? ctx.query.status : "open";
    const rows = await many(`SELECT r.*, b.name AS business_name, b.city, b.state,
        CASE r.field WHEN 'name' THEN b.name WHEN 'address' THEN concat_ws(', ', b.address, b.area, b.city, b.pincode) WHEN 'area' THEN b.area WHEN 'phone' THEN k.phone ELSE NULL END AS current_value
      FROM business_change_requests r JOIN businesses b ON b.id = r.business_id LEFT JOIN business_contacts k ON k.business_id = b.id
      WHERE r.status = $1 ORDER BY r.created_at ${status === "open" ? "ASC" : "DESC"} LIMIT 200`, [status]);
    return rows.filter((x) => me.canSee(x)).map(mapChangeRequest);
  });
  r.post("/api/admin/change-requests/:id/resolve", async (ctx) => {
    const me = superAdmin(ctx);
    const id = needUuid(ctx.params.id, "request");
    const status = ctx.body?.status === "done" ? "done" : ctx.body?.status === "rejected" ? "rejected" : null;
    if (!status) throw bad("Choose done or rejected");
    const note = str(ctx.body?.note, 300);
    if (status === "rejected" && note.length < 3) throw bad("Write why it was rejected (sent to the partner)");
    const row = (await q("UPDATE business_change_requests SET status = $2, note = $3, decided_by = $4, decided_at = now() WHERE id = $1 AND status = 'open' RETURNING *", [id, status, note, me.id])).rows[0];
    if (!row) throw notFound("This request is already closed");
    await audit("change_request_" + status, me.id, { requestId: id, businessId: row.business_id, field: row.field, note });
    const what = { name: "shop name", phone: "contact number", address: "shop address", area: "area", other: "shop details" }[row.field];
    await notify(row.business_id, "change_request_done", { done: status === "done", what, note });
    return mapChangeRequest(row);
  });

  r.post("/api/admin/businesses/:id/category", async (ctx) => {
    const me = superAdmin(ctx);
    const id = needUuid(ctx.params.id, "business");
    const category = ctx.body?.category;
    if (!CATEGORY_IDS.includes(category)) throw bad("Pick a category");
    const reason = str(ctx.body?.reason, 300);
    if (reason.length < 3) throw bad("Write the reason (kept in the log)");
    const b = await one("SELECT name, category, categories FROM businesses WHERE id = $1", [id]);
    if (!b) throw notFound("Business not found");
    // a new category often comes with a new shop name (e.g. "Sri Sai Sweets" becomes "Sri Durga Travels")
    const newName = str(ctx.body?.name, 120);
    if (ctx.body?.name != null && newName.length < 2) throw bad("Shop name is too short");
    if (b.category === category && b.categories.length === 1 && (!newName || newName === b.name)) return { category, endedOffers: 0 };
    let ended = 0;
    await tx(async (c) => {
      await c.query("UPDATE businesses SET category = $2, categories = $3, name = coalesce(nullif($4, ''), name), categories_changed_at = now(), updated_at = now() WHERE id = $1", [id, category, [category], newName]);
      ended = (await c.query("UPDATE offers SET status = 'ended' WHERE owner_id = $1 AND status = 'live'", [id])).rowCount;
    });
    clearCache("feed:"); clearCache("cities:");
    audit("admin_category_changed", me.id, { businessId: id, from: b.category, to: category, ...(newName && newName !== b.name ? { nameFrom: b.name, nameTo: newName } : {}), reason, endedOffers: ended });
    await recomputeRating(id); // reviews from the old category stop counting
    return { category, endedOffers: ended, name: newName || b.name };
  });

  // ---------- Add shop (30 Dec 2026): the LastPick team adds real shops and their offers itself ----------
  // A shop added here gets an account with no password or e-mail, so nobody can log in to it; the owner can take it
  // over later (the team adds their e-mail; they set a password with "Forgot password"). It is verified at once.
  const shopOut = (b) => ({ id: b.id, name: b.name, category: b.category, address: b.address, area: b.area, city: b.city, state: b.state, pincode: b.pincode,
    district: b.district || null, hydArea: b.hyd_area || null, phone: b.phone || "", lat: b.lat, lng: b.lng,
    instagram: b.instagram || "", youtube: b.youtube || "", mapsUrl: b.maps_url || "", hours: b.hours || null, liveOffers: b.live || 0, askStillOn: b.ask || 0, addedByTeam: !!b.added_by, createdAt: ms(b.created_at) });
  r.get("/api/admin/districts", async (ctx) => { staff(ctx); return DISTRICTS.map(({ key, name, state }) => ({ key, name, state })); });
  r.get("/api/admin/shops", async (ctx) => {
    const me = staff(ctx);
    const d = str(ctx.query.district, 60);
    const rows = await many(`SELECT b.*, c.phone, (SELECT count(*) FROM offers o WHERE o.owner_id = b.id AND o.status = 'live' AND o.ends_at > now())::int AS live,
                                    (SELECT count(*) FROM offers o WHERE o.owner_id = b.id AND o.status = 'live' AND o.ends_at > now() AND o.always_on
                                       AND o.confirmed_at < now() - make_interval(days => ${ALWAYS_ON_REMIND_DAYS}))::int AS ask
                             FROM businesses b LEFT JOIN business_contacts c ON c.business_id = b.id
                             WHERE b.added_by IS NOT NULL ${d === GREATER_HYD ? "AND (b.hyd_area IS NOT NULL OR b.district = ANY($1))" : d ? "AND b.district = $1" : ""} ORDER BY b.created_at DESC LIMIT 500`, d === GREATER_HYD ? [HYD_DISTRICTS] : d ? [d] : []);
    return rows.filter((b) => me.canSee({ state: b.state, city: b.city })).map(shopOut);
  });
  // the shop's details, checked the same way when it is added and when it is edited (31 Dec 2026: links, map, hours)
  const shopFields = async (d, me) => {
    const name = str(d.name, 80), category = str(d.category, 30), address = str(d.address, 200), area = str(d.area, 80), city = str(d.city, 60);
    const extra = await hydAreasExtra();
    const hydArea = str(d.hydArea, 60) || hydAreaOf(area, extra) || hydAreaOf(city, extra);
    if (hydArea && ![...HYD_AREAS, ...extra].some((a) => a.key === hydArea)) throw bad("Pick a Hyderabad area from the list");
    const district = str(d.district, 60) || districtOfTown(city) || (hydArea ? "hyderabad" : "");
    const dist = DISTRICTS.find((x) => x.key === district);
    const pincode = String(d.pincode || "").replace(/\D/g, "");
    const phone = indianPhone(d.phone);
    if (name.length < 2) throw bad("Enter the shop name");
    if (!CATEGORY_IDS.includes(category)) throw bad("Pick a category");
    if (!dist) throw bad("Pick the district");
    if (!city) throw bad("Enter the town");
    if (pincode.length !== 6) throw bad("Enter a 6-digit pincode");
    if (!phone) throw bad("Enter the shop's 10-digit mobile number");
    const instagram = socialLink("instagram", d.instagram), youtube = socialLink("youtube", d.youtube);
    if (instagram == null) throw bad("That isn't an Instagram page link. Paste the page link or @name.");
    if (youtube == null) throw bad("That isn't a YouTube channel link. Paste the channel link or @name.");
    const mapsUrl = str(d.mapsUrl, 300);
    let lat = d.lat == null || d.lat === "" ? null : Number(d.lat), lng = d.lng == null || d.lng === "" ? null : Number(d.lng);
    if (lat == null && mapsUrl) ({ lat, lng } = await resolveMapLink(mapsUrl));
    if ((lat != null || lng != null) && !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) throw bad("The map location isn't right");
    const hours = cleanHours(d.hours);
    if (!me.canSee({ state: dist.state, city })) throw denied("This district isn't in your area");
    return { name, category, address, area, city, pincode, phone, dist, lat, lng, instagram, youtube, mapsUrl: mapsUrl || null, hours,
      hydArea: HYD_DISTRICTS.includes(dist.key) ? hydArea || null : null };
  };
  const shopRow = (id) => one("SELECT b.*, c.phone FROM businesses b LEFT JOIN business_contacts c ON c.business_id = b.id WHERE b.id = $1", [id]);
  r.post("/api/admin/shops", async (ctx) => {
    const me = staff(ctx);
    const f = await shopFields(ctx.body || {}, me);
    const id = await tx(async (c) => {
      const u = (await c.query("INSERT INTO users (name, role) VALUES ($1, 'user') RETURNING id", [f.name])).rows[0];
      await c.query(`INSERT INTO businesses (id, name, category, categories, address, area, city, state, city_key, pincode, lat, lng, district, hyd_area, instagram, youtube, maps_url, hours, status, added_by, reviewed_by, reviewed_at)
                     VALUES ($1, $2, $3, ARRAY[$3], $4, $5, $6, $7, $8, $9, $10, $11, $12, $14, $15, $16, $17, $18, 'verified', $13, $13, now())`,
        [u.id, f.name, f.category, f.address, f.area, f.city, f.dist.state, cityKey(f.city), f.pincode, f.lat, f.lng, f.dist.key, me.id, f.hydArea, f.instagram, f.youtube, f.mapsUrl, f.hours && JSON.stringify(f.hours)]);
      await c.query("INSERT INTO business_contacts (business_id, phone, whatsapp) VALUES ($1, $2, false)", [u.id, f.phone]);
      return u.id;
    });
    audit("shop_added_by_team", me.id, { businessId: id, district: f.dist.key, category: f.category });
    clearCache("feed:"); clearCache("cities:"); clearCache("districts:");
    return shopOut(await shopRow(id));
  });
  // Edit shop (team-added shops): every detail; a new category ends its live offers (they were posted for the old one)
  r.put("/api/admin/shops/:id", async (ctx) => {
    const { me, id } = await teamShop(ctx);
    const old = await shopRow(id);
    const f = await shopFields({ ...ctx.body, category: ctx.body?.category || old.category }, me);
    let ended = 0;
    await tx(async (c) => {
      await c.query(`UPDATE businesses SET name = $2, category = $3, categories = ARRAY[$3], address = $4, area = $5, city = $6, state = $7, city_key = $8, pincode = $9,
                       lat = $10, lng = $11, district = $12, hyd_area = $13, instagram = $14, youtube = $15, maps_url = $16, hours = $17, updated_at = now() WHERE id = $1`,
        [id, f.name, f.category, f.address, f.area, f.city, f.dist.state, cityKey(f.city), f.pincode, f.lat, f.lng, f.dist.key, f.hydArea, f.instagram, f.youtube, f.mapsUrl, f.hours && JSON.stringify(f.hours)]);
      await c.query("UPDATE business_contacts SET phone = $2 WHERE business_id = $1", [id, f.phone]);
      await c.query("UPDATE users SET name = $2 WHERE id = $1", [id, f.name]);
      if (f.category !== old.category) ended = (await c.query("UPDATE offers SET status = 'ended' WHERE owner_id = $1 AND status = 'live'", [id])).rowCount;
    });
    audit("shop_edited_by_team", me.id, { businessId: id, ...(f.category !== old.category ? { categoryFrom: old.category, categoryTo: f.category, endedOffers: ended } : {}) });
    clearCache("feed:"); clearCache("cities:"); clearCache("districts:");
    return { ...shopOut(await shopRow(id)), endedOffers: ended };
  });
  // Delete shop (team-added shops, never a partner's own account): the shop, its offers and everything of it go
  r.del("/api/admin/shops/:id", async (ctx) => {
    const { me, id } = await teamShop(ctx);
    const b = await one("SELECT name FROM businesses WHERE id = $1", [id]);
    const offers = (await one("SELECT count(*)::int AS n FROM offers WHERE owner_id = $1", [id])).n;
    await q("DELETE FROM users WHERE id = $1 AND email IS NULL AND password_hash IS NULL", [id]);
    audit("shop_deleted_by_team", me.id, { businessId: id, name: b?.name, offers });
    clearCache("feed:"); clearCache("cities:"); clearCache("districts:");
    return { ok: true, offers };
  });
  // a team shop's offers (live first), and End offer
  r.get("/api/admin/shops/:id/offers", async (ctx) => {
    const { id } = await teamShop(ctx);
    const rows = await many(`SELECT id, title, category, status, ends_at, always_on, created_at, photo_thumb, items FROM offers WHERE owner_id = $1
                             ORDER BY (status = 'live' AND ends_at > now()) DESC, created_at DESC LIMIT 200`, [id]);
    return rows.map((o) => ({ id: o.id, title: o.title, category: o.category, live: o.status === "live" && new Date(o.ends_at) > new Date(), status: o.status,
      endsAt: ms(o.ends_at), alwaysOn: !!o.always_on, createdAt: ms(o.created_at), photoUrl: offerPhotoUrl(o.photo_thumb), video: (o.items || []).some((x) => x?.vd) }));
  });
  r.post("/api/admin/shops/:id/offers/:offerId/end", async (ctx) => {
    const { me, id } = await teamShop(ctx);
    const o = await one("UPDATE offers SET status = 'ended', ends_at = LEAST(ends_at, now()) WHERE id = $1 AND owner_id = $2 AND status IN ('live', 'scheduled') RETURNING id", [needUuid(ctx.params.offerId, "offer"), id]);
    if (!o) throw notFound("This offer has already ended");
    audit("offer_ended_by_team", me.id, { businessId: id, offerId: o.id });
    clearCache("feed:"); clearCache("districts:");
    return { ok: true };
  });
  // a team shop's offer video (up to 45 seconds), in the same 3 steps as the partner app
  r.post("/api/admin/shops/:id/offer-video", async (ctx) => { const { id } = await teamShop(ctx); await teamVideoOk(); return videoStart(id, ctx.body, { team: true }); });
  r.post("/api/admin/shops/:id/offer-video/data", async (ctx) => { const { id } = await teamShop(ctx); return videoData(id, ctx.body, { team: true }); });
  r.post("/api/admin/shops/:id/offer-video/done", async (ctx) => { const { id } = await teamShop(ctx); return videoDone(id, ctx.body, { team: true }); });
  // any shop's district (partners' too): the team fixes the ones a town name couldn't fill in
  r.post("/api/admin/shops/:id/district", async (ctx) => {
    const me = staff(ctx);
    const b = await one("SELECT id, state, city FROM businesses WHERE id = $1", [needUuid(ctx.params.id, "shop")]);
    if (!b || !me.canSee(b)) throw notFound("Shop not found");
    const key = ctx.body?.district == null || ctx.body.district === "" ? null : str(ctx.body.district, 60);
    if (key && !DISTRICT_KEYS.has(key)) throw bad("Pick a district");
    await q("UPDATE businesses SET district = $2, updated_at = now() WHERE id = $1", [b.id, key]);
    audit("shop_district_set", me.id, { businessId: b.id, district: key });
    clearCache("feed:"); clearCache("districts:");
    return { ok: true, district: key };
  });
  // a team-added shop: its photos and offers, with the same checks and daily limit as a partner's own posts
  const teamVideoOk = async () => { if (!(await offerVideosOn())) throw precondition("Videos are switched off (Settings → Offer videos). Turn them on to add videos."); };
  const teamShop = async (ctx) => {
    const me = staff(ctx);
    const b = await one("SELECT id, state, city, added_by FROM businesses WHERE id = $1", [needUuid(ctx.params.id, "shop")]);
    if (!b || !me.canSee(b)) throw notFound("Shop not found");
    if (!b.added_by) throw precondition("This shop posts its own offers in the Partner app");
    return { me, id: b.id };
  };
  // any shop's Hyderabad area (31 Dec 2026); "" clears it
  r.post("/api/admin/shops/:id/hyd-area", async (ctx) => {
    const me = staff(ctx);
    const b = await one("SELECT id, state, city FROM businesses WHERE id = $1", [needUuid(ctx.params.id, "shop")]);
    if (!b || !me.canSee(b)) throw notFound("Shop not found");
    const key = ctx.body?.area ? str(ctx.body.area, 60) : null;
    if (key && ![...HYD_AREAS, ...(await hydAreasExtra())].some((a) => a.key === key)) throw bad("Pick a Hyderabad area from the list");
    await q("UPDATE businesses SET hyd_area = $2, updated_at = now() WHERE id = $1", [b.id, key]);
    audit("shop_hyd_area_set", me.id, { businessId: b.id, area: key });
    clearCache("feed:"); clearCache("districts:");
    return { ok: true, hydArea: key };
  });
  // a new Hyderabad area the list doesn't have (staff); it shows in the customer drop-down right away
  r.post("/api/admin/hyd-areas", async (ctx) => {
    const me = staff(ctx);
    const name = str(ctx.body?.name, 60).replace(/\s+/g, " ").trim(), zone = str(ctx.body?.zone, 40);
    if (name.length < 3) throw bad("Enter the area's name");
    if (!HYD_ZONES.includes(zone)) throw bad("Pick the zone");
    const key = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const extra = await hydAreasExtra();
    if ([...HYD_AREAS, ...extra].some((a) => a.key === key)) throw bad(`${name} is already in the list`);
    await setSetting("hyd_areas_extra", [...extra, { key, name, zone }], me.id);
    audit("hyd_area_added", me.id, { key, zone });
    clearCache("districts:");
    return { key, name, zone };
  });
  r.post("/api/admin/shops/:id/offer-photo", async (ctx) => { const { id } = await teamShop(ctx); return saveOfferPhoto(id, ctx.body || {}); });
  // a team shop's offers with no end time, 30 days on: the team says they're still on (37 more days)
  r.post("/api/admin/shops/:id/still-on", async (ctx) => {
    const { me, id } = await teamShop(ctx);
    const rows = await many(`UPDATE offers SET confirmed_at = now(), reminded_at = NULL, ends_at = now() + make_interval(days => ${ALWAYS_ON_DAYS})
                              WHERE owner_id = $1 AND always_on AND status = 'live' AND ends_at > now() RETURNING id`, [id]);
    audit("offers_still_on", me.id, { businessId: id, offers: rows.length });
    clearCache("feed:");
    return { ok: true, offers: rows.length };
  });
  r.post("/api/admin/shops/:id/offers", async (ctx) => {
    const { me, id } = await teamShop(ctx);
    const u = { id };
    const r0 = await postOffer(u, await partnerForPosting(u), ctx.body || {}, { by: me.id });
    clearCache("districts:");
    return r0;
  });

  // Super admins: app switches (one device at a time for customers).
  const settingsNow = async () => ({ singleDevice: await singleDeviceOn(), mapsOn: await mapsOn(), freeMode: await freeMode(), customerPass: await customerPassOn(), maintenance: await maintenanceSetting(), notices: await noticesSetting(), servedStates: await servedStatesNow(),
    partnerAppSignup: await partnerAppSignupOn(), customerLogin: await customerLoginOn(), categoriesOff: await categoriesOff(), googleClientId: await googleClientId(), myPhotos: await myPhotosOn(), offerVideos: await offerVideosOn(), playBilling: await playBillingOn(), playBillingReady: googlePlayOn(),
    plans: (await loadPacks(), packGroups()), planDefaults: defaultPackGroups() });
  r.get("/api/admin/settings", async (ctx) => { staff(ctx); return settingsNow(); });
  // What partners name their offers and items, most used first (last 30 days): shows what to add to the dropdowns
  r.get("/api/admin/offer-names", async (ctx) => {
    superAdmin(ctx);
    // live offers keep their items as a list; archived ones as one line "Kaju katli 400>200; Samosa 60>40"
    const rows = await many(`SELECT category, name, count(DISTINCT owner_id)::int AS partners, count(*)::int AS times FROM (
        SELECT o.owner_id, o.category, lower(trim(x->>'n')) AS name FROM offers o, jsonb_array_elements(COALESCE(o.items, '[]'::jsonb)) x
          WHERE o.created_at > now() - interval '30 days'
        UNION ALL
        SELECT a.owner_id, a.category, lower(trim(regexp_replace(part, '\\s+[0-9.]+>[0-9.]+.*$', ''))) FROM offer_archive a, regexp_split_to_table(a.items, ';\\s*') part
          WHERE a.created_at > now() - interval '30 days' AND a.items <> ''
      ) t WHERE category <> 'bus' AND name <> '' GROUP BY 1, 2 ORDER BY partners DESC, times DESC LIMIT 300`);
    return rows;
  });

  r.post("/api/admin/settings", async (ctx) => {
    const me = superAdmin(ctx);
    const { singleDevice, mapsOn: maps, freeMode: free, customerPass, maintenance, offerLists, partnerAppSignup, playBilling, plans, notices, servedStates, myPhotos, offerVideos, customerLogin, categoryOff } = ctx.body || {};
    // Sign in with Google's web client ID (31 Dec 2026): { googleClientId: "….apps.googleusercontent.com" } or "" to stop it
    if (ctx.body && "googleClientId" in ctx.body) {
      const v = String(ctx.body.googleClientId || "").trim();
      if (v && !/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(v)) throw bad("That isn't a Google client ID. It ends in .apps.googleusercontent.com");
      await setSetting("google_client_id", v, me.id);
      audit("setting_changed", me.id, { googleClientId: v ? "set" : "removed" });
      return settingsNow();
    }
    // one category on/off (31 Dec 2026): { categoryOff: { id, off } }
    if (categoryOff && typeof categoryOff === "object") {
      const id = str(categoryOff.id, 30);
      if (!CATEGORY_IDS.includes(id)) throw bad("Unknown category");
      const now = await categoriesOff();
      const next = categoryOff.off === true ? [...new Set([...now, id])] : now.filter((x) => x !== id);
      await setSetting("categories_off", next, me.id);
      audit("setting_changed", me.id, { categoryOff: id, off: categoryOff.off === true });
      clearCache("feed:"); clearCache("districts:");
      return settingsNow();
    }
    // Customer sign-in on/off (Dec 2026): its own switch, read by the apps from /api/config
    if (typeof customerLogin === "boolean") {
      await setSetting("customer_login", customerLogin, me.id);
      audit("setting_changed", me.id, { customerLogin });
      return settingsNow();
    }
    // My photos / offer videos: their own switches (the apps pick them up from /api/config within seconds)
    if (typeof myPhotos === "boolean" || typeof offerVideos === "boolean") {
      if (typeof myPhotos === "boolean") await setSetting("my_photos", myPhotos, me.id);
      if (typeof offerVideos === "boolean") await setSetting("offer_videos", offerVideos, me.id);
      audit("setting_changed", me.id, { myPhotos, offerVideos });
      return settingsNow();
    }
    // Admin → Settings → App notices: "update available" per app, and a message strip at the top of the apps
    // which states new partners can register in ([] = all of India)
    if (Array.isArray(servedStates)) {
      const list = servedStates.map((x) => str(x, 60)).filter(Boolean).slice(0, 40);
      await setSetting("served_states", list, me.id);
      audit("served_states_changed", me.id, { states: list });
    }
    if (Array.isArray(servedStates) && !(notices && typeof notices === "object")) return settingsNow();
    if (notices && typeof notices === "object") {
      await setNotices(notices, me.id);
      audit("notices_changed", me.id, notices);
      return settingsNow();
    }
    // Admin → Plans: packs per group (shops, rooms = hotels and bus, ads, rentals). null resets to the defaults.
    if (plans !== undefined) {
      if (plans === null) await setSetting("plan_packs", null, me.id);
      else {
        if (typeof plans !== "object" || Array.isArray(plans)) throw bad("Plans must be a list per group.");
        const clean = {};
        for (const g of ["shops", "rooms", "ads", "rentals"]) {
          const list = plans[g];
          if (list == null) continue;
          if (!Array.isArray(list) || list.length < 1 || list.length > 6) throw bad(`${g}: add 1 to 6 packs.`);
          const out = list.map((p) => ({ days: Math.round(Number(p?.days)), price: Math.round(Number(p?.price)) }));
          if (out.some((p) => !(p.days >= 1 && p.days <= 365) || !(p.price >= 1 && p.price <= 100000))) throw bad(`${g}: days must be 1–365 and price ₹1–₹1,00,000.`);
          if (new Set(out.map((p) => p.days)).size !== out.length) throw bad(`${g}: each pack needs different days.`);
          clean[g] = out.sort((a, b) => a.days - b.days);
        }
        await setSetting("plan_packs", clean, me.id);
      }
      audit("plans_changed", me.id, { plans });
      if (typeof singleDevice !== "boolean" && typeof free !== "boolean" && typeof customerPass !== "boolean" && typeof partnerAppSignup !== "boolean" && typeof playBilling !== "boolean" && !maintenance && offerLists === undefined) return settingsNow();
    }
    if (offerLists && typeof offerLists === "object") {
      // dropdown lists for posting (offer names, items, brands, festivals): stored whole, read by the apps from /api/config
      if (JSON.stringify(offerLists).length > 200000) throw bad("The lists are too long");
      await setSetting("offer_lists", offerLists, me.id);
      audit("offer_lists_changed", me.id, {});
      return { ...(await settingsNow()), offerLists };
    }
    if (typeof singleDevice !== "boolean" && typeof free !== "boolean" && typeof customerPass !== "boolean" && typeof partnerAppSignup !== "boolean" && typeof playBilling !== "boolean" && typeof maps !== "boolean" && !maintenance) throw bad("Say which switch to turn on or off");
    if (typeof partnerAppSignup === "boolean") await setSetting("partner_app_signup", partnerAppSignup, me.id);
    if (typeof playBilling === "boolean") {
      if (playBilling && !googlePlayOn()) throw precondition("Google Play payments aren't set up on the server yet (service account missing)");
      await setSetting("play_billing", playBilling, me.id);
    }
    if (typeof customerPass === "boolean") await setSetting("customer_pass", customerPass, me.id);
    if (maintenance && typeof maintenance === "object") { await setMaintenance(maintenance, me.id); audit("maintenance_changed", me.id, maintenance); }
    if (typeof singleDevice === "boolean") await setSetting("single_device", singleDevice, me.id);
    if (typeof maps === "boolean") await setSetting("maps_on", maps, me.id);
    if (typeof free === "boolean") await setFreeMode(free, me.id);
    audit("setting_changed", me.id, { singleDevice, mapsOn: maps, freeMode: free, customerPass, partnerAppSignup, playBilling });
    return settingsNow();
  });

  // Super admins: unlock Business Pro (1/3/6/12 months), give extra days, or end both.
  r.post("/api/admin/businesses/:id/plan", async (ctx) => {
    const me = superAdmin(ctx);
    const id = needUuid(ctx.params.id, "business");
    const b = await one("SELECT status, trial_ends_at, category FROM businesses WHERE id = $1", [id]);
    if (!b) throw notFound("Business not found");
    const action = ctx.body.action;
    if (action === "unlock") {
      const months = Number(ctx.body.months);
      if (![1, 3, 6, 12].includes(months)) throw bad("Pick 1, 3, 6 or 12 months");
      await grantPlan(id, "owner", months, me.id);
      await planEmail(id, "owner", months);
    } else if (action === "pack") {
      // a pack paid outside the app (UPI, cash), added to the current end date: the partner's own packs
      // (Business Pro 5/15/30 days, bus agencies 15/30, local ads 1/5/15/30)
      await loadPacks();
      const packs = packsFor("owner", b.category);
      const pack = packs.find((p) => p.days === Number(ctx.body.days));
      if (!pack) throw bad(`Pick ${packs.map((p) => p.days).join(", ")} days`);
      await grantDays(id, "owner", pack.days, pack.price, me.id);
      const s2 = await one("SELECT current_period_end FROM subscriptions WHERE user_id = $1 AND plan = 'owner'", [id]);
      await notify(id, "plan_active", { planName: PLAN_NAMES.owner, days: pack.days, amount: pack.price, until: s2?.current_period_end });
    } else if (action === "extendTrial") {
      const days = Number(ctx.body.days);
      if (!(Number.isInteger(days) && days >= 1 && days <= 365)) throw bad("Give 1 to 365 extra days");
      const t = await one(`UPDATE businesses SET trial_started_at = CASE WHEN trial_ends_at IS NULL OR trial_ends_at <= now() THEN now() ELSE trial_started_at END,
        trial_ends_at = greatest(now(), coalesce(trial_ends_at, now())) + make_interval(days => $2) WHERE id = $1 RETURNING trial_ends_at`, [id, days]);
      await notify(id, "trial_extended", { until: t.trial_ends_at });
    } else if (action === "end") {
      await q("UPDATE subscriptions SET status = 'expired', current_period_end = now(), updated_at = now() WHERE user_id = $1 AND plan = 'owner'", [id]);
      await q("UPDATE businesses SET trial_ends_at = now() WHERE id = $1", [id]);
      await notify(id, "plan_ended", { planName: PLAN_NAMES.owner });
    } else throw bad("Unknown action");
    clearCache("feed:"); clearCache("cities:");
    audit("admin_business_plan", me.id, { businessId: id, action, months: ctx.body.months || null, days: ctx.body.days || null });
    const after = await one(`SELECT b.trial_ends_at, s.status, s.current_period_end FROM businesses b
                             LEFT JOIN subscriptions s ON s.user_id = b.id AND s.plan = 'owner' WHERE b.id = $1`, [id]);
    return { planUntil: subActive(after) ? ms(after.current_period_end) : null, trialEndsAt: ms(after?.trial_ends_at) };
  });

  // Activate or extend a plan by e-mail (e.g. a payment collected outside the app). months = 0 ends it.
  r.post("/api/admin/plans", async (ctx) => {
    const me = superAdmin(ctx);
    const plan = ctx.body.plan;
    const months = Math.max(0, Math.min(24, Number(ctx.body.months) || 0));
    if (!PLANS.includes(plan)) throw bad("Unknown plan");
    const existing = ctx.body.userId ? null : await one("SELECT role FROM users WHERE lower(email) = $1", [normEmail(ctx.body.email)]);
    if (existing?.role === "support") throw precondition("This is a Support Desk account. Manage it in the Support Desk → Area in-charges");
    const target = ctx.body.userId
      ? await one("SELECT id FROM users WHERE id = $1", [needUuid(ctx.body.userId, "user")])
      : await one("SELECT id FROM users WHERE lower(email) = $1", [normEmail(ctx.body.email)]);
    if (!target) throw notFound(ctx.body.userId ? "User not found" : "No user with that email");
    if (months > 0) { await grantPlan(target.id, plan, months, me.id); await planEmail(target.id, plan, months); }
    else {
      await q("UPDATE subscriptions SET status = 'expired', current_period_end = now(), updated_at = now() WHERE user_id = $1 AND plan = $2", [target.id, plan]);
      await notify(target.id, "plan_ended", { planName: PLAN_NAMES[plan] });
    }
    clearCache("feed:");
    audit("admin_plan", me.id, { target: target.id, plan, months });
  });

  r.get("/api/admin/reports", async (ctx) => {
    const me = staff(ctx);
    const rows = await many(
      `SELECT r.*, o.title AS o_title, o.status AS o_status, ob.name AS ob_name, ob.city AS ob_city, coalesce(ob.pincode, rb.pincode) AS pin,
              rv.name AS rv_name, rv.rating AS rv_rating, rv.text AS rv_text, rv.status AS rv_status, rb.name AS rb_name
       FROM reports r LEFT JOIN offers o ON o.id = r.offer_id LEFT JOIN businesses ob ON ob.id = o.owner_id
       LEFT JOIN reviews rv ON rv.id = r.review_id LEFT JOIN businesses rb ON rb.id = rv.business_id
       WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 200`);
    return rows.filter((x) => me.canSee({ state: x.state, city: x.city || null, pincode: x.pin })).map((x) => ({
      id: x.id, type: x.type, reason: x.reason, details: x.details, status: x.status, createdAt: ms(x.created_at), city: x.city, state: x.state,
      offer: x.o_title ? { id: x.offer_id, title: x.o_title, status: x.o_status, business: { name: x.ob_name || "", city: x.ob_city || "" } } : null,
      review: x.rv_name ? { id: x.review_id, name: x.rv_name, rating: x.rv_rating, text: x.rv_text, status: x.rv_status, businessName: x.rb_name || "" } : null,
    }));
  });

  r.post("/api/admin/reports/:id/resolve", async (ctx) => {
    const me = staff(ctx);
    const id = needUuid(ctx.params.id, "report");
    const status = ctx.body.status;
    if (!["dismissed", "actioned"].includes(status)) throw bad("Unknown status");
    const rep = await one(`SELECT r.*, (SELECT pincode FROM businesses WHERE id = coalesce(r.business_id, (SELECT owner_id FROM offers WHERE id = r.offer_id))) AS pin
                           FROM reports r WHERE r.id = $1`, [id]);
    if (!rep) throw notFound("Report not found");
    if (!me.canSee({ state: rep.state, city: rep.city || null, pincode: rep.pin })) throw denied("This report is outside your area");
    if (ctx.body.removeOffer && rep.offer_id) { await q("UPDATE offers SET status = 'removed' WHERE id = $1", [rep.offer_id]); clearCache("feed:"); }
    if (ctx.body.removeOffer && rep.review_id) {
      await q("UPDATE reviews SET status = 'hidden', hidden_by = $2 WHERE id = $1", [rep.review_id, me.id]);
      if (rep.business_id) await recomputeRating(rep.business_id);
    }
    await q("UPDATE reports SET status = $2, resolved_by = $3, resolved_at = now() WHERE id = $1", [id, status, me.id]);
    audit("admin_report", me.id, { reportId: id, status, removed: !!ctx.body.removeOffer });
  });

  // Free launch mode on/off. Offer visibility is worked out live from plans, so nothing needs re-syncing.
  // The free launch mode was removed: there is no free version.
  r.post("/api/admin/config", async (ctx) => {
    superAdmin(ctx);
    throw precondition("There is no free version. Activate plans in Admin → Plans after the customer pays.");
  });


  r.get("/api/admin/grievances", async (ctx) => {
    superAdmin(ctx);
    const status = ["open", "acknowledged", "resolved", "rejected"].includes(ctx.query.status) ? ctx.query.status : "open";
    const rows = await many("SELECT * FROM grievances WHERE status = $1 ORDER BY created_at DESC LIMIT 200", [status]);
    return rows.map((g) => ({
      id: g.ticket, ticket: g.ticket, userId: g.user_id, email: g.email, type: g.type, subject: g.subject, details: g.details, status: g.status,
      reply: g.reply, createdAt: new Date(g.created_at).toISOString(), updatedAt: new Date(g.updated_at).toISOString(),
      ackDue: new Date(g.ack_due).toISOString(), resolveDue: new Date(g.resolve_due).toISOString(),
    }));
  });

  r.post("/api/admin/grievances/:ticket", async (ctx) => {
    const me = superAdmin(ctx);
    const status = ctx.body.status;
    if (!["acknowledged", "resolved", "rejected"].includes(status)) throw bad("Unknown status");
    const r2 = await q("UPDATE grievances SET status = $2, reply = $3, handled_by = $4, updated_at = now() WHERE ticket = $1",
      [str(ctx.params.ticket, 40), status, str(ctx.body.reply, 2000), me.id]);
    if (!r2.rowCount) throw notFound("Ticket not found");
    audit("admin_grievance", me.id, { ticket: ctx.params.ticket, status });
  });
}

// payment receipt e-mail after a plan is activated or extended
async function planEmail(userId, plan, months) {
  const s = await one("SELECT current_period_end FROM subscriptions WHERE user_id = $1 AND plan = $2", [userId, plan]);
  await notify(userId, "plan_active", { planName: PLAN_NAMES[plan], months, amount: planPrice(plan, months), until: s?.current_period_end });
}

// Adds days to a plan (a pack paid outside the app) and records the sale.
async function grantDays(userId, plan, days, amount, by) {
  await q("INSERT INTO plan_sales (user_id, plan, months, amount, source, created_by) VALUES ($1, $2, 1, $3, 'manual', $4)", [userId, plan, amount, by]);
  await addPlanDays(q, { userId, plan, days, provider: "manual", by });
}

async function grantPlan(userId, plan, months, by) {
  // record the sale (a plan activated by an admin = paid outside the app, e.g. UPI)
  await q("INSERT INTO plan_sales (user_id, plan, months, amount, source, created_by) VALUES ($1, $2, $3, $4, 'manual', $5)",
    [userId, plan, months, planPrice(plan, months), by]);
  await q(
    `INSERT INTO subscriptions (user_id, plan, provider, status, months, current_period_end, granted_by)
     VALUES ($1, $2, 'manual', 'active', $3, now() + make_interval(days => $3 * 30), $4)
     ON CONFLICT (user_id, plan) DO UPDATE SET provider = 'manual', status = 'active', months = $3, granted_by = $4, updated_at = now(),
       current_period_end = (CASE WHEN subscriptions.status IN ('active', 'cancelled') AND subscriptions.current_period_end > now()
                                  THEN subscriptions.current_period_end ELSE now() END) + make_interval(days => $3 * 30)`,
    [userId, plan, months, by]);
}
