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
import { IG_SLIDES_MAX, MIN_LEFT_MIN, OFFER_SIG_SQL, captionFor, captionGroup, dropItems, dropSlides, hashDistance, igAutopostOn, itemState, pageFor, whenText } from "../instagram.js";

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
const offerWhen = (row) => whenText({ category: row.category, endsAt: row.ends_at, startsAt: row.starts_at, repeatDays: row.repeat_days, repeatDay: row.repeat_day, dailyStartMin: row.daily_start_min, dailyEndMin: row.daily_end_min });
const offerVideo = (row) => { const raw = row.items || [], vd = raw.find((x) => x?.vd)?.vd; return vd?.k === "up" && /\.mp4$/i.test(vd.u || "") && raw.length === 1 ? vd.u : null; };
const MAX_GROUP = IG_SLIDES_MAX - 1; // the last picture is the shop card
// an offer that is already in an Instagram post (sent, waiting or up), alone or with others
const inPost = async (ownerId, id) => one(`SELECT id, status FROM ig_posts WHERE owner_id = $1 AND (item_id = $2 OR items @> $3::jsonb)
                                           AND status NOT IN ('skipped', 'expired', 'failed', 'rejected')`, [ownerId, id, JSON.stringify([{ id }])]);
const todayPost = (ownerId, pageId) => one(`SELECT title FROM ig_posts WHERE owner_id = $1 AND page_id = $2 AND ig_day = (now() AT TIME ZONE 'Asia/Kolkata')::date AND status NOT IN ('skipped', 'expired', 'failed', 'rejected')`, [ownerId, pageId]);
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
    const today = await todayPost(u.id, g.id);
    return { available: true, page: { name: g.name, username: g.username || "" }, approve: g.approve, postedToday: today ? today.title : null };
  });

  // the shop's recent Instagram posts (shown on each offer in My offers: on Instagram / waiting / not posted and why)
  r.get("/api/owner/ig/posts", async (ctx) => {
    const u = needUser(ctx);
    const rows = await many(`SELECT source, item_id, items, status, reject_reason, error, permalink FROM ig_posts WHERE owner_id = $1 AND created_at > now() - interval '20 days' AND status <> 'uploading'
                             ORDER BY created_at DESC LIMIT 100`, [u.id]);
    const reasonOf = (x) => (x.status === "rejected" ? x.reject_reason || "" : x.status === "skipped" || x.status === "expired" || x.status === "failed" ? x.error || "" : "");
    const out = [];
    for (const x of rows) {
      if (!(x.items || []).length) { out.push({ source: x.source, id: x.item_id, status: x.status, permalink: x.permalink || null, reason: reasonOf(x) }); continue; }
      // a several-offers post: each offer, and the one the team left out says why
      const n = x.items.filter((i) => !i.dropped).length;
      for (const i of x.items) out.push(i.dropped ? { source: "offer", id: i.id, status: "rejected", permalink: null, reason: i.dropped }
        : { source: "offer", id: i.id, status: x.status, permalink: x.permalink || null, reason: reasonOf(x), together: n });
    }
    return out;
  });

  // "Post on Instagram" in My offers (Dec 2026): today's offers the shop can put on Instagram, grouped by timing
  // (offers go together only with the same date and time). Each says why not, when it can't go.
  r.get("/api/owner/ig/picker", async (ctx) => {
    const u = needUser(ctx);
    if (!(await igAutopostOn())) return { available: false };
    const rows = await many(`SELECT o.*, b.status AS b_status FROM offers o JOIN businesses b ON b.id = o.owner_id
                             WHERE o.owner_id = $1 AND o.status IN ('live', 'scheduled') AND o.ends_at > now() ORDER BY o.ends_at, o.created_at`, [u.id]);
    let page = null, today = null;
    const offers = [];
    for (const o of rows) {
      const g = await pageFor(u.id, o.category);
      if (!g) continue;
      page ||= g;
      let why = "";
      if ((await itemState("offer", o.id)).gone) why = `Less than ${MIN_LEFT_MIN} minutes left`;
      else if (await inPost(u.id, o.id)) why = "Already sent to Instagram";
      offers.push({ id: o.id, title: o.title, category: o.category, when: offerWhen(o), page: g.id, video: !!offerVideo(o), why });
    }
    if (!page) { const g = await pageFor(u.id, (await one(`SELECT category FROM businesses WHERE id = $1`, [u.id]))?.category); if (!g) return { available: false }; page = g; }
    today = await todayPost(u.id, page.id);
    return { available: true, page: { name: page.name, username: page.username || "" }, approve: page.approve, postedToday: today ? today.title : null, max: MAX_GROUP, offers };
  });

  // start a post with the offers the partner picked (same timing, same page): the app then sends each picture
  r.post("/api/owner/ig/group", async (ctx) => {
    const u = needUser(ctx);
    if (!(await igAutopostOn())) throw precondition("Instagram posting is off right now");
    const ids = [...new Set((Array.isArray(ctx.body?.ids) ? ctx.body.ids : []).map(String))];
    if (!ids.length) throw bad("Pick at least one offer");
    if (ids.length > MAX_GROUP) throw bad(`Up to ${MAX_GROUP} offers in one post`);
    const total = Number(ctx.body?.total);
    if (!Number.isInteger(total) || total < 1 || total > IG_SLIDES_MAX) throw bad("Wrong picture count");
    const rows = [];
    for (const id of ids) {
      const it = await ownItem(u, "offer", id);
      if ((await itemState("offer", id)).gone) throw precondition(`"${it.row.title}" has less than ${MIN_LEFT_MIN} minutes left or isn't showing, so it can't go on Instagram`);
      if (await inPost(u.id, id)) throw precondition(`"${it.row.title}" was already sent to Instagram`);
      rows.push(it.row);
    }
    const when = offerWhen(rows[0]);
    if (rows.some((r0) => offerWhen(r0) !== when)) throw bad("Only offers with the same date and time can go in one post");
    const pages = [];
    for (const r0 of rows) pages.push(await pageFor(u.id, r0.category));
    if (!pages[0]) throw precondition("There's no LastPick Instagram page for your town yet");
    if (pages.some((g) => g?.id !== pages[0].id)) throw bad("These offers go to different LastPick Instagram pages");
    // an earlier try that didn't go up (skipped, failed…) doesn't stand in the way
    await q(`DELETE FROM ig_posts WHERE source = 'offer' AND item_id = $1 AND status IN ('skipped', 'expired', 'failed', 'rejected', 'uploading') AND owner_id = $2`, [rows[0].id, u.id]);
    const items = rows.map((r0) => ({ id: r0.id, title: str(r0.title || "", 120), category: r0.category, video: !!offerVideo(r0), dropped: null, closing: null }));
    try {
      const p = await one(`INSERT INTO ig_posts (source, item_id, owner_id, page_id, title, slides_expected, slide_refs, items) VALUES ('offer', $1, $2, $3, $4, $5, array_fill(''::text, ARRAY[$5::int]), $6) RETURNING id`,
        [rows[0].id, u.id, pages[0].id, items.length > 1 ? `${items.length} offers` : items[0].title, total, JSON.stringify(items)]);
      return { id: p.id, total };
    } catch (e) {
      if (e.code === "23505") throw precondition("Your shop already has an Instagram post today: one post a day per shop. Your offers are live in the app as usual.");
      throw e;
    }
  });
  const ownGroup = async (u, id) => {
    const p = await one(`SELECT x.*, g.approve FROM ig_posts x JOIN ig_pages g ON g.id = x.page_id WHERE x.id = $1 AND x.owner_id = $2 AND jsonb_array_length(x.items) > 0`, [String(id).match(/^[0-9a-f-]{36}$/i) ? id : null, u.id]);
    if (!p) throw notFound("Post not found");
    if (p.status !== "uploading") throw precondition("This post was already sent");
    return p;
  };
  // one picture of the post; a video offer's place holds its own video ({ video: offer id })
  r.post("/api/owner/ig/group/:id/slide", async (ctx) => {
    const u = needUser(ctx);
    const p = await ownGroup(u, ctx.params.id);
    const index = Number(ctx.body?.index);
    if (!Number.isInteger(index) || index < 0 || index >= p.slides_expected) throw bad("Wrong picture number");
    let ref;
    if (ctx.body?.video) {
      const x = p.items.find((i) => i.id === String(ctx.body.video));
      if (!x) throw bad("That offer isn't in this post");
      const vref = offerVideo((await ownItem(u, "offer", x.id)).row);
      if (!vref) throw bad("That offer has no video");
      ref = "vd:" + vref;
    } else {
      const slide = String(ctx.body?.slide || "");
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(slide) || slide.length > SLIDE_MAX) throw bad("That picture couldn't be used");
      ref = await saveFile(`ig/${p.id}/` + newKey(`slide${index}`, "jpg"), slide);
    }
    const old = p.slide_refs[index];
    await q(`UPDATE ig_posts SET slide_refs[$2] = $3 WHERE id = $1`, [p.id, index + 1, ref]);
    if (old) await dropSlides([old]);
    return { ok: true, index };
  });
  // all pictures sent: { offers: { id: { lines, at: [picture numbers], photoHash } } }
  r.post("/api/owner/ig/group/:id/done", async (ctx) => {
    const u = needUser(ctx);
    const p = await ownGroup(u, ctx.params.id);
    if (p.slide_refs.some((x) => !x)) throw precondition("Some pictures are missing. Please try again.");
    const info = ctx.body?.offers && typeof ctx.body.offers === "object" ? ctx.body.offers : {};
    const items = [], rows = [];
    for (const x of p.items) {
      const it = await ownItem(u, "offer", x.id), i = info[x.id] || {};
      const lines = (Array.isArray(i.lines) ? i.lines : []).slice(0, 20).map((l) => str(l, 140).replace(/\s+/g, " ").trim()).filter(Boolean);
      if (lines.some((l) => NO_CONTACT.test(l)) || NO_CONTACT.test(it.row.title || "")) throw bad("No phone numbers or e-mail addresses on Instagram");
      const at = (Array.isArray(i.at) ? i.at : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < p.slides_expected);
      const photoRef = it.row.photo_ref || (it.row.items || []).find((y) => y?.ph?.f)?.ph?.f || null;
      const photoHash = /^[0-9a-f]{16}$/.test(String(i.photoHash || "")) ? i.photoHash : null;
      const sig = (await one(`SELECT ${OFFER_SIG_SQL} AS s FROM offers o WHERE o.id = $1`, [x.id]))?.s || null;
      items.push({ ...x, title: str(it.row.title || "", 120), lines, at, photoRef, photoHash, sig, categoryLabel: CATEGORY_LABELS[it.category] || "" });
      rows.push(it.row);
    }
    // the same photo as one of this shop's posts in the last 7 days: that offer is left out (the rest still go)
    const recent = await many(`SELECT photo_ref, photo_hash, items, created_at FROM ig_posts WHERE owner_id = $1 AND id <> $2 AND created_at > now() - interval '7 days'
                               AND status IN ('waiting', 'queued', 'posting', 'posted')`, [u.id, p.id]);
    const seen = recent.flatMap((r0) => [{ ref: r0.photo_ref, hash: r0.photo_hash, at: r0.created_at }, ...(r0.items || []).map((y) => ({ ref: y.photoRef, hash: y.photoHash, at: r0.created_at }))]);
    const skipped = [];
    for (const x of items) {
      if (x.video) continue;
      const same = seen.find((y) => (x.photoRef && y.ref === x.photoRef) || (x.photoHash && y.hash && hashDistance(x.photoHash, y.hash) <= 6));
      if (same) { x.dropped = `Same photo as your Instagram post on ${new Date(same.at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}`; skipped.push({ id: x.id, title: x.title, reason: x.dropped }); }
    }
    const first = rows[0];
    const meta = { shop: shopOf(first), when: offerWhen(first), categoryLabel: CATEGORY_LABELS[first.category] || "" };
    const plannedEnd = new Date(new Date(first.ends_at).getTime() + Math.max(0, (first.repeat_days || 1) - (first.repeat_day || 1)) * 86400000);
    await q(`UPDATE ig_posts SET items = $2, meta = $3, planned_end = $4, category = $5 WHERE id = $1`, [p.id, JSON.stringify(items), JSON.stringify(meta), plannedEnd, first.category]);
    let np = { ...p, items, meta };
    if (skipped.length) {
      np = await dropItems(np, skipped.map((x) => x.id), skipped[0].reason);
      if (!np) return { status: "skipped", skipped, reason: `${skipped[0].reason}. Use a new photo to go on Instagram; your offers are live in the app as usual.` };
    }
    const left = np.items.filter((x) => !x.dropped);
    // one video alone goes up as a reel (more people see reels); several offers: one swipe post
    const reel = left.length === 1 && left[0].video;
    const vref = reel ? np.slide_refs.find((r0) => String(r0).startsWith("vd:")) : null;
    const kind = reel ? "reel" : np.slide_refs.length > 1 ? "carousel" : "photo";
    const caption = captionGroup(meta, left);
    const trusted = (await one(`SELECT ig_trusted FROM businesses WHERE id = $1`, [u.id]))?.ig_trusted === true;
    const status = p.approve || !trusted ? "waiting" : "queued";
    // a reel needs a cover picture: the video's own place is taken out, the rest stay as they are
    const slides = reel ? np.slide_refs.filter((r0) => !String(r0).startsWith("vd:")) : np.slide_refs;
    await q(`UPDATE ig_posts SET status = $2, kind = $3, caption = $4, video_ref = $5, slide_refs = $6, photo_ref = $7, photo_hash = $8, offer_sig = $9 WHERE id = $1`,
      [p.id, status, kind, caption, reel ? vref.slice(3) : null, slides, left[0].photoRef || null, left[0].photoHash || null, left[0].sig || null]);
    if (status === "queued") await enqueue("ig_publish", { postId: p.id }, { maxAttempts: 3 });
    return { status: status === "waiting" ? "waiting" : "sending", skipped, reason: skipped.length ? `${skipped.map((x) => x.title).join(", ")}: ${skipped[0].reason}, so ${skipped.length === 1 ? "it is" : "they are"} left out.` : "" };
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
    if (it.source === "offer") { const g0 = await inPost(u.id, it.row.id); if (g0 && !(await one(`SELECT 1 FROM ig_posts WHERE id = $1 AND item_id = $2 AND jsonb_array_length(items) = 0`, [g0.id, it.row.id]))) throw precondition("This offer was already sent to Instagram"); }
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
      const recent = await many(`SELECT photo_ref, photo_hash, items, created_at FROM ig_posts WHERE owner_id = $1 AND id <> $2 AND created_at > now() - interval '7 days'
                                 AND status IN ('waiting', 'queued', 'posting', 'posted')`, [u.id, p.id]);
      const seen = recent.flatMap((x) => [x, ...(x.items || []).filter((y) => !y.video).map((y) => ({ photo_ref: y.photoRef, photo_hash: y.photoHash, created_at: x.created_at }))]);
      const same = seen.find((x) => (photoRef && x.photo_ref === photoRef) || (photoHash && x.photo_hash && hashDistance(photoHash, x.photo_hash) <= 6));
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
