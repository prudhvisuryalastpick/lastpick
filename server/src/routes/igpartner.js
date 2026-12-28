// Partner app side of the Instagram district pages (Dec 2026), see ../instagram.js. After a partner posts an offer
// (or publishes a rental listing) with "Also post on LastPick Instagram" on, the app:
// 1. GET  /api/owner/ig                      — is there a page for this shop (and has the shop posted there today)?
// 2. GET  /api/owner/ig/:source/:id          — the offer as customers see it, with its photos (to draw the pictures)
// 3. POST /api/owner/ig/:source/:id/slide    — each picture it made (JPEG, 1080 × 1350), one per request
// 4. POST /api/owner/ig/:source/:id/done     — all pictures sent: it waits for an admin's OK, or goes up at once.
// None of this changes the offer itself; if any step fails, the offer is live exactly as before.
import { Buffer } from "node:buffer";
import { needUser } from "../auth.js";
import { many, one, q } from "../db.js";
import { freeMode } from "../plans.js";
import { enqueue } from "../queue.js";
import { mapOffer, offerSelect } from "../shared.js";
import { newKey, readFile, saveFile } from "../storage.js";
import { bad, notFound, precondition, str } from "../util.js";
import { IG_SLIDES_MAX, MIN_LEFT_MIN, OFFER_SIG_SQL, captionFor, dropSlides, hashDistance, igAutopostOn, itemState, pageFor, whenText } from "../instagram.js";

const SOURCES = ["offer", "rental"];
const SLIDE_MAX = 560000; // one picture as the app sends it (requests are capped at 600 KB)
const CATEGORY_LABELS = { food: "Food", bakery: "Bakery", icecream: "IceCream", stay: "Hotel", beauty: "Salon", makeup: "Makeup", photography: "Photography",
  fashion: "Fashion", appliances: "Electronics", bus: "Travel", rentals: "Rentals", ads: "Discounts", pets: "PetCare" };
const NO_CONTACT = /(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/i;

const dataUrl = async (ref) => {
  if (!ref) return null;
  const b = await readFile(ref);
  return b ? `data:image/${/\.webp$/i.test(ref) ? "webp" : "jpeg"};base64,${Buffer.from(b).toString("base64")}` : null;
};

// the shop's own offer or listing (with what the server keeps about it), or 404
async function ownItem(u, source, id) {
  if (!SOURCES.includes(source) || !/^[0-9a-f-]{36}$/i.test(String(id))) throw notFound("Offer not found");
  if (source === "rental") {
    const l = await one(`SELECT l.*, b.name AS b_name, b.area AS b_area, b.city AS b_city, b.state AS b_state, b.instagram AS b_instagram, b.hide_phone AS b_hide_phone,
                                b.rating_avg::float8 AS b_rating_avg, b.rating_count AS b_rating_count
                         FROM rental_listings l JOIN businesses b ON b.id = l.owner_id WHERE l.id = $1 AND l.owner_id = $2`, [id, u.id]);
    if (!l) throw notFound("Listing not found");
    return { source, row: l, category: "rentals" };
  }
  const r = await one(`SELECT ${offerSelect(await freeMode())}, o.photo_ref, o.daily_start_min, o.daily_end_min FROM offers o JOIN businesses b ON b.id = o.owner_id WHERE o.id = $1 AND o.owner_id = $2`, [id, u.id]);
  if (!r) throw notFound("Offer not found");
  return { source, row: r, category: r.category };
}
const shopOf = (row) => ({ name: row.b_name, area: row.b_area || "", city: row.b_city || "", state: row.b_state || "", instagram: row.b_instagram || "",
  phoneHidden: row.b_hide_phone === true, rating: row.b_rating_count ? { avg: Number(row.b_rating_avg), count: row.b_rating_count } : null });

export function instagramPartnerRoutes(r) {
  // Is there a LastPick Instagram page for this shop? (the post screen shows its switch only when there is)
  r.get("/api/owner/ig", async (ctx) => {
    const u = needUser(ctx);
    const b = await one(`SELECT category FROM businesses WHERE id = $1`, [u.id]);
    if (!b || !(await igAutopostOn())) return { available: false };
    const g = await pageFor(u.id, ctx.query.category || b.category);
    if (!g) return { available: false };
    const today = await one(`SELECT title FROM ig_posts WHERE owner_id = $1 AND page_id = $2 AND ig_day = (now() AT TIME ZONE 'Asia/Kolkata')::date AND status NOT IN ('skipped', 'expired', 'failed')`, [u.id, g.id]);
    return { available: true, page: { name: g.name, username: g.username || "" }, approve: g.approve, postedToday: today ? today.title : null };
  });

  // the shop's recent Instagram posts (shown on each offer in My offers: on Instagram / waiting / not posted and why)
  r.get("/api/owner/ig/posts", async (ctx) => {
    const u = needUser(ctx);
    const rows = await many(`SELECT source, item_id, status, reject_reason, error, permalink FROM ig_posts WHERE owner_id = $1 AND created_at > now() - interval '20 days' AND status <> 'uploading'
                             ORDER BY created_at DESC LIMIT 100`, [u.id]);
    return rows.map((x) => ({ source: x.source, id: x.item_id, status: x.status, permalink: x.permalink || null,
      reason: x.status === "rejected" ? x.reject_reason || "" : x.status === "skipped" || x.status === "expired" || x.status === "failed" ? x.error || "" : "" }));
  });

  // the offer as customers see it (the same mapping the customer app uses), with its photos as data, to draw
  r.get("/api/owner/ig/:source/:id", async (ctx) => {
    const u = needUser(ctx);
    const it = await ownItem(u, ctx.params.source, ctx.params.id);
    if (it.source === "rental") {
      const l = it.row;
      const media = (await q(`SELECT kind, key FROM rental_media WHERE listing_id = $1 AND ready ORDER BY kind, position`, [l.id])).rows;
      const photos = [];
      for (const m of media.filter((x) => x.kind === "photo").slice(0, IG_SLIDES_MAX)) photos.push(await dataUrl("r2:" + m.key));
      return { source: "rental", listing: { id: l.id, kind: l.kind, type: l.type, furnishing: l.furnishing, tenant: l.tenant, rent: l.rent, deposit: l.deposit, size: l.size,
        dayPass: l.day_pass, minLease: l.min_lease, availableFrom: l.available_from, hours: l.hours, about: l.about, amenities: l.amenities || [], area: l.area, city: l.city },
        shop: shopOf(l), photos: photos.filter(Boolean) };
    }
    const o = mapOffer(it.row);
    const raw = it.row.items || [];
    const hero = await dataUrl(it.row.photo_ref || raw.find((x) => x?.ph?.f)?.ph?.f);
    const itemPhotos = [];
    for (const x of raw) itemPhotos.push(x?.ph?.f && itemPhotos.filter(Boolean).length < IG_SLIDES_MAX - 1 ? await dataUrl(x.ph.f) : null);
    const vd = raw.find((x) => x?.vd)?.vd;
    return { source: "offer", offer: { ...o, dailyStartMin: it.row.daily_start_min, dailyEndMin: it.row.daily_end_min,
        when: whenText({ category: it.category, endsAt: o.endsAt, startsAt: o.startsAt, repeatDays: it.row.repeat_days, repeatDay: it.row.repeat_day, dailyStartMin: it.row.daily_start_min, dailyEndMin: it.row.daily_end_min }) },
      shop: shopOf(it.row), hero, itemPhotos,
      video: vd ? { reel: vd.k === "up" && /\.mp4$/i.test(vd.u || "") && raw.length === 1 } : null };
  });

  // one post picture; the first one starts the Instagram post for this offer
  r.post("/api/owner/ig/:source/:id/slide", async (ctx) => {
    const u = needUser(ctx);
    const it = await ownItem(u, ctx.params.source, ctx.params.id);
    const index = Number(ctx.body?.index), total = Number(ctx.body?.total);
    if (!Number.isInteger(total) || total < 1 || total > IG_SLIDES_MAX || !Number.isInteger(index) || index < 0 || index >= total) throw bad("Wrong picture number");
    const slide = String(ctx.body?.slide || "");
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(slide) || slide.length > SLIDE_MAX) throw bad("That picture couldn't be used");
    if (!(await igAutopostOn())) throw precondition("Instagram posting is off right now");
    if ((await itemState(it.source, it.row.id)).gone) throw precondition(it.source === "offer" && new Date(it.row.ends_at) < new Date(Date.now() + MIN_LEFT_MIN * 60000)
      ? `Less than ${MIN_LEFT_MIN} minutes left, so this offer isn't posted on Instagram. It's live in the app as usual.`
      : "This offer isn't showing to customers, so it isn't posted on Instagram");
    const g = await pageFor(u.id, it.category);
    if (!g) throw precondition("There's no LastPick Instagram page for your town yet");
    let p = await one(`SELECT * FROM ig_posts WHERE source = $1 AND item_id = $2`, [it.source, it.row.id]);
    if (p && p.status !== "uploading") throw precondition(p.status === "posted" ? "This offer is already on Instagram. Instagram posts can't be changed, so a comment says it was updated." : "This offer was already sent to Instagram");
    if (!p) {
      try {
        p = await one(`INSERT INTO ig_posts (source, item_id, owner_id, page_id, title, slides_expected, slide_refs) VALUES ($1, $2, $3, $4, $5, $6, array_fill(''::text, ARRAY[$6::int])) RETURNING *`,
          [it.source, it.row.id, u.id, g.id, str(it.row.title || it.row.type || "", 120), total]);
      } catch (e) {
        if (e.code === "23505") throw precondition("Your shop already has an Instagram post today: one post a day per shop. Your offer is live in the app as usual.");
        throw e;
      }
    }
    if (p.slides_expected !== total) throw bad("Wrong picture count");
    const ref = await saveFile(`ig/${p.id}/` + newKey(`slide${index}`, "jpg"), slide);
    const old = p.slide_refs[index];
    await q(`UPDATE ig_posts SET slide_refs[$2] = $3 WHERE id = $1`, [p.id, index + 1, ref]);
    if (old) await dropSlides([old]);
    return { ok: true, index };
  });

  // all pictures sent: the post waits for the admin's OK (page setting) or goes to Instagram at once
  r.post("/api/owner/ig/:source/:id/done", async (ctx) => {
    const u = needUser(ctx);
    const it = await ownItem(u, ctx.params.source, ctx.params.id);
    const p = await one(`SELECT x.*, g.approve FROM ig_posts x JOIN ig_pages g ON g.id = x.page_id WHERE x.source = $1 AND x.item_id = $2 AND x.owner_id = $3`, [it.source, it.row.id, u.id]);
    if (!p || p.status !== "uploading") throw precondition("Send the pictures first");
    if (p.slide_refs.some((x) => !x)) throw precondition("Some pictures are missing. Please try again.");
    // item lines as the app shows them ("Silk saree ₹3,000 → ₹2,100 (30% off)"): made by the app, checked here
    const lines = (Array.isArray(ctx.body?.lines) ? ctx.body.lines : []).slice(0, 20).map((x) => str(x, 140).replace(/\s+/g, " ").trim()).filter(Boolean);
    const title = it.source === "rental" ? str(ctx.body?.title, 100).trim() || "To let" : it.row.title;
    if (lines.some((x) => NO_CONTACT.test(x)) || NO_CONTACT.test(title)) throw bad("No phone numbers or e-mail addresses on Instagram");
    const shop = shopOf(it.row);
    const when = it.source === "rental" ? "" : whenText({ category: it.category, endsAt: it.row.ends_at, startsAt: it.row.starts_at, repeatDays: it.row.repeat_days, repeatDay: it.row.repeat_day, dailyStartMin: it.row.daily_start_min, dailyEndMin: it.row.daily_end_min });
    const caption = captionFor({ title, festival: it.row.festival || null, shop, when, lines, categoryLabel: CATEGORY_LABELS[it.category] });
    const vd = it.source === "offer" ? (it.row.items || []).find((x) => x?.vd)?.vd : null;
    const reel = ctx.body?.asReel !== false && vd?.k === "up" && /\.mp4$/i.test(vd.u || "") && (it.row.items || []).length === 1;
    const kind = reel ? "reel" : p.slide_refs.length > 1 ? "carousel" : "photo";
    // the same photo as one of this shop's Instagram posts in the last 7 days isn't posted again
    const photoRef = it.source === "offer" ? it.row.photo_ref || (it.row.items || []).find((x) => x?.ph?.f)?.ph?.f || null : null;
    const photoHash = /^[0-9a-f]{16}$/.test(String(ctx.body?.photoHash || "")) ? ctx.body.photoHash : null;
    if (photoRef || photoHash) {
      const recent = await many(`SELECT photo_ref, photo_hash, created_at FROM ig_posts WHERE owner_id = $1 AND id <> $2 AND created_at > now() - interval '7 days'
                                 AND status IN ('waiting', 'queued', 'posting', 'posted')`, [u.id, p.id]);
      const same = recent.find((x) => (photoRef && x.photo_ref === photoRef) || (photoHash && x.photo_hash && hashDistance(photoHash, x.photo_hash) <= 6));
      if (same) {
        const day = new Date(same.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
        await q(`UPDATE ig_posts SET status = 'skipped', slide_refs = '{}', error = $2, photo_ref = $3, photo_hash = $4 WHERE id = $1`, [p.id, `Same photo as your Instagram post on ${day}`, photoRef, photoHash]);
        await dropSlides(p.slide_refs);
        return { status: "skipped", reason: `Same photo as your Instagram post on ${day}. Use a new photo to go on Instagram; your offer is live in the app as usual.` };
      }
    }
    // a page with "Approve before posting" OFF posts trusted shops by themselves; everyone else waits for the team
    const trusted = (await one(`SELECT ig_trusted FROM businesses WHERE id = $1`, [u.id]))?.ig_trusted === true;
    const status = p.approve || !trusted ? "waiting" : "queued";
    const plannedEnd = it.source === "rental" ? it.row.ends_at
      : new Date(new Date(it.row.ends_at).getTime() + Math.max(0, (it.row.repeat_days || 1) - (it.row.repeat_day || 1)) * 86400000);
    const sig = it.source === "offer" ? (await one(`SELECT ${OFFER_SIG_SQL} AS s FROM offers o WHERE o.id = $1`, [it.row.id]))?.s || null : null;
    await q(`UPDATE ig_posts SET status = $2, kind = $3, caption = $4, video_ref = $5, title = $6, category = $7, photo_ref = $8, photo_hash = $9, planned_end = $10, offer_sig = $11 WHERE id = $1`,
      [p.id, status, kind, caption, reel ? vd.u : null, str(title, 120), it.category, photoRef, photoHash, plannedEnd, sig]);
    if (status === "queued") await enqueue("ig_publish", { postId: p.id }, { maxAttempts: 3 });
    return { status: status === "waiting" ? "waiting" : "sending", page: { id: p.page_id } };
  });
}
