// Admin panel: Instagram district pages, and the partners' posts waiting for an OK or already sent (Dec 2026).
// See ../instagram.js. Super admins manage the pages, the on/off switch and each page's "Approve before posting".
// Area in-charges approve or skip posts from their own area.
import { needUser } from "../auth.js";
import { many, one, q } from "../db.js";
import { enqueue } from "../queue.js";
import { getSetting, setSetting } from "../settings.js";
import { audit } from "../shared.js";
import { fileUrl } from "../storage.js";
import { bad, cityKey, denied, ms, needUuid, notFound, precondition, str } from "../util.js";
import { IgError, dropItems, dropSlides, igAutopostOn, igWhoAmI, sealToken } from "../instagram.js";

function staffOf(ctx) {
  const u = needUser(ctx);
  if (u.role === "admin") return { id: u.id, admin: true, canSee: () => true };
  if (u.role === "moderator") {
    const regions = u.regions || [], cities = u.area_cities || [], pins = u.area_pincodes || [];
    return { id: u.id, admin: false, canSee: (p) => regions.includes(p.state) && (!cities.length || cities.includes(cityKey(p.city))) && (!pins.length || pins.includes(String(p.pincode))) };
  }
  throw denied("Admins only");
}
const superOnly = (ctx) => { const s = staffOf(ctx); if (!s.admin) throw denied("Super admins only"); return s; };

const STATUSES = ["waiting", "queued", "posting", "posted", "failed", "skipped", "expired", "rejected"];

const pageOut = (g, used = 0) => ({ id: g.id, name: g.name, state: g.state, towns: g.towns || [], categories: g.categories || [], catchAll: !!g.catch_all, approve: g.approve !== false, active: !!g.active,
  connected: !!(g.token_enc && g.ig_user_id), username: g.username || "", keySetAt: g.token_set_at ? ms(g.token_set_at) : null, postedToday: used,
  keyError: g.key_error || null, keyErrorAt: g.key_error_at ? ms(g.key_error_at) : null });

const POST_SQL = `SELECT x.*, g.name AS page_name, g.username AS page_user, b.name AS shop, b.area, b.city, b.state, b.pincode, b.ig_trusted,
       CASE WHEN x.source = 'rental' THEN (SELECT l.status = 'live' FROM rental_listings l WHERE l.id = x.item_id)
            ELSE (SELECT o.status IN ('live', 'scheduled') AND o.ends_at > now() FROM offers o WHERE o.id = x.item_id) END AS showing
     FROM ig_posts x JOIN ig_pages g ON g.id = x.page_id LEFT JOIN businesses b ON b.id = x.owner_id`;
const postRow = (id) => one(`${POST_SQL} WHERE x.id = $1`, [id]);
const postOut = (r) => ({
  id: r.id, status: r.status, kind: r.kind, source: r.source, title: r.title || "", slides: (r.slide_refs || []).filter(Boolean).length,
  page: { id: r.page_id, name: r.page_name, username: r.page_user || "" },
  shop: { id: r.owner_id, name: r.shop || "", area: r.area || "", city: r.city || "", state: r.state || "", trusted: r.ig_trusted === true }, showing: !!r.showing,
  rejectReason: r.reject_reason || null, closing: r.closing || null, comments: (r.comments || []).length, needsRemoval: !!r.needs_removal && !r.removal_done_at,
  caption: r.caption || "", error: r.error || null, permalink: r.permalink || null,
  // a several-offers post: each offer and its pictures (the team can leave one out before approving)
  items: (r.items || []).map((x) => ({ id: x.id, title: x.title || "", category: x.category || "", video: !!x.video, slides: x.at || [], dropped: x.dropped || null, closing: x.closing || null })),
  createdAt: ms(r.created_at), approvedAt: r.approved_at ? ms(r.approved_at) : null, postedAt: r.posted_at ? ms(r.posted_at) : null,
});

export function instagramAdminRoutes(r) {
  r.get("/api/admin/ig/settings", async (ctx) => {
    staffOf(ctx);
    const pages = await one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE active AND token_enc IS NOT NULL AND key_error IS NULL)::int AS connected,
                                    count(*) FILTER (WHERE key_error IS NOT NULL)::int AS broken FROM ig_pages`);
    const removal = await one(`SELECT count(*)::int AS n FROM ig_posts WHERE needs_removal AND removal_done_at IS NULL`);
    const waiting = await one(`SELECT count(*)::int AS n FROM ig_posts WHERE status = 'waiting'`);
    return { on: await igAutopostOn(), pages: pages.n, connected: pages.connected, broken: pages.broken, waiting: waiting.n, needsRemoval: removal.n };
  });
  r.post("/api/admin/ig/settings", async (ctx) => {
    const me = superOnly(ctx);
    if (typeof ctx.body?.on !== "boolean") throw bad("Say on or off");
    const was = await igAutopostOn();
    await setSetting("ig_autopost", ctx.body.on, me.id);
    // only offers posted after the switch goes on are picked up (no flood of old offers)
    if (ctx.body.on && !was) await setSetting("ig_autopost_since", new Date().toISOString(), me.id);
    audit("ig_autopost", me.id, { on: ctx.body.on });
    return { on: ctx.body.on };
  });

  // towns that have partners, to choose what each page covers
  r.get("/api/admin/ig/towns", async (ctx) => {
    superOnly(ctx);
    const rows = await many(`SELECT b.state, max(b.city) AS city, b.city_key, count(*)::int AS partners FROM businesses b
                             WHERE b.city_key <> '' GROUP BY b.state, b.city_key ORDER BY b.state, 2 LIMIT 3000`);
    const pages = await many(`SELECT id, name, towns FROM ig_pages`);
    return rows.map((t) => ({ state: t.state, city: t.city, key: t.city_key, partners: t.partners, page: pages.find((g) => (g.towns || []).includes(t.city_key))?.name || null }));
  });

  r.get("/api/admin/ig/pages", async (ctx) => {
    superOnly(ctx);
    const rows = await many(`SELECT g.*, (SELECT count(*) FROM ig_posts x WHERE x.page_id = g.id AND x.posted_at > now() - interval '24 hours')::int AS used FROM ig_pages g ORDER BY g.state, g.name`);
    return rows.map((g) => pageOut(g, g.used));
  });

  async function readPage(ctx, old = null) {
    const b = ctx.body || {};
    const name = b.name === undefined && old ? old.name : str(b.name, 80).trim();
    if (!name) throw bad("Give the page a name, like LastPick Guntur");
    const towns = b.towns === undefined && old ? old.towns : [...new Set((Array.isArray(b.towns) ? b.towns : String(b.towns || "").split(",")).map((t) => cityKey(t)).filter(Boolean))].slice(0, 200);
    const fields = { name, state: b.state === undefined && old ? old.state : str(b.state, 60).trim(), towns,
      catch_all: b.catchAll === undefined && old ? old.catch_all : b.catchAll === true, active: b.active === undefined && old ? old.active : b.active !== false,
      // a new page starts with "Approve before posting" ON
      approve: b.approve === undefined ? (old ? old.approve : true) : b.approve !== false,
      categories: b.categories === undefined && old ? old.categories : [...new Set((Array.isArray(b.categories) ? b.categories : []).map((c) => str(c, 30)).filter(Boolean))].slice(0, 20) };
    const token = String(b.token || "").trim();
    if (token) {
      if (!/^[A-Za-z0-9._|-]{20,1200}$/.test(token)) throw bad("That doesn't look like an access key. Copy it again from Meta, with no spaces.");
      const accountId = String(b.accountId || "").replace(/\D/g, "").slice(0, 30);
      let me;
      try { me = await igWhoAmI(token, accountId); } catch (e) { throw bad(`Instagram didn't accept this key: ${e instanceof IgError ? e.message : "try again"}`); }
      Object.assign(fields, { ig_user_id: String(me.user_id || me.id || ""), username: me.username || "", token_enc: sealToken(token), token_set_at: new Date(), key_error: null, key_error_at: null, key_alerted_at: null });
      if (!fields.ig_user_id) throw bad("Instagram didn't say which account this key is for");
    }
    return fields;
  }
  r.post("/api/admin/ig/pages", async (ctx) => {
    const me = superOnly(ctx);
    const f = await readPage(ctx);
    const keys = Object.keys(f);
    const g = await one(`INSERT INTO ig_pages (${keys.join(", ")}) VALUES (${keys.map((_, i) => "$" + (i + 1)).join(", ")}) RETURNING *`, keys.map((k) => f[k]));
    audit("ig_page_add", me.id, { page: g.id, name: g.name, towns: g.towns, connected: !!f.token_enc });
    return pageOut(g);
  });
  r.patch("/api/admin/ig/pages/:id", async (ctx) => {
    const me = superOnly(ctx);
    const old = await one(`SELECT * FROM ig_pages WHERE id = $1`, [needUuid(ctx.params.id, "page")]);
    if (!old) throw notFound("Page not found");
    const f = await readPage(ctx, old);
    const keys = Object.keys(f);
    const g = await one(`UPDATE ig_pages SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} WHERE id = $1 RETURNING *`, [old.id, ...keys.map((k) => f[k])]);
    audit("ig_page_edit", me.id, { page: g.id, newKey: !!ctx.body?.token, towns: g.towns, active: g.active, approve: g.approve });
    return pageOut(g);
  });
  r.del("/api/admin/ig/pages/:id", async (ctx) => {
    const me = superOnly(ctx);
    const id = needUuid(ctx.params.id, "page");
    const sent = await one(`SELECT count(*)::int AS n FROM ig_posts WHERE page_id = $1 AND status IN ('queued', 'posting')`, [id]);
    if (sent.n) throw precondition("Posts are being sent to this page right now. Try again in a few minutes.");
    const r0 = await q(`DELETE FROM ig_pages WHERE id = $1`, [id]);
    if (!r0.rowCount) throw notFound("Page not found");
    audit("ig_page_delete", me.id, { page: id });
    return { ok: true };
  });

  // ---- the posts list ----
  r.get("/api/admin/ig/posts", async (ctx) => {
    const me = staffOf(ctx);
    const status = STATUSES.includes(ctx.query.status) ? ctx.query.status : ctx.query.status === "all" ? null : "waiting";
    const rows = await many(`${POST_SQL} WHERE x.status <> 'uploading' AND ($1::text IS NULL OR x.status = $1 OR ($1 = 'queued' AND x.status = 'posting'))
                             ORDER BY x.created_at DESC LIMIT 300`, [status]);
    return rows.filter((x) => me.canSee({ state: x.state, city: x.city, pincode: x.pincode })).map(postOut);
  });

  // the pictures the partner app made for a post (to look at before approving)
  r.get("/api/admin/ig/posts/:id/slides", async (ctx) => {
    const me = staffOf(ctx);
    const x = await postRow(needUuid(ctx.params.id, "post"));
    if (!x || !me.canSee(x)) throw notFound("Post not found");
    // a several-offers post can hold a partner's own video ("vd:…"): shown as a video
    const out = [], videos = [];
    for (const ref of (x.slide_refs || []).filter(Boolean)) {
      const video = String(ref).startsWith("vd:");
      const u0 = await fileUrl(video ? ref.slice(3) : ref, 3600);
      if (!u0) continue;
      if (video) videos.push(out.length);
      out.push(u0);
    }
    return { slides: out, videos };
  });

  // approve a waiting post (the text can be corrected); a failed one can be sent again while its pictures are kept
  r.post("/api/admin/ig/posts/:id/approve", async (ctx) => {
    const me = staffOf(ctx);
    const x = await postRow(needUuid(ctx.params.id, "post"));
    if (!x || !me.canSee(x)) throw notFound("Post not found");
    if (!["waiting", "failed"].includes(x.status)) throw precondition(`This post is already ${x.status}`);
    if (!x.showing) throw precondition("This offer has ended or is hidden, so it isn't posted");
    if (!(x.slide_refs || []).filter(Boolean).length) throw precondition("Its pictures are gone. The partner can post the offer again tomorrow.");
    const caption = ctx.body?.caption == null ? x.caption : String(ctx.body.caption).replace(/\r/g, "").trim().slice(0, 2200);
    if (!caption) throw bad("Write the post text");
    if (/(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/i.test(caption)) throw bad("No phone numbers or e-mail addresses in the post text");
    await q(`UPDATE ig_posts SET status = 'queued', caption = $2, container_id = NULL, error = NULL, tries = 0, approved_by = $3, approved_at = now() WHERE id = $1`, [x.id, caption, me.id]);
    await enqueue("ig_publish", { postId: x.id }, { maxAttempts: 3 });
    audit("ig_post_approve", me.id, { post: x.id, item: x.item_id, page: x.page_id });
    return postOut(await postRow(x.id));
  });

  r.post("/api/admin/ig/posts/:id/skip", async (ctx) => {
    const me = staffOf(ctx);
    const x = await postRow(needUuid(ctx.params.id, "post"));
    if (!x || !me.canSee(x)) throw notFound("Post not found");
    if (!["waiting", "failed"].includes(x.status)) throw precondition(`This post is already ${x.status}`);
    await q(`UPDATE ig_posts SET status = 'skipped', slide_refs = '{}', approved_by = $2, approved_at = now() WHERE id = $1`, [x.id, me.id]);
    await dropSlides(x.slide_refs);
    audit("ig_post_skip", me.id, { post: x.id, item: x.item_id });
    return postOut(await postRow(x.id));
  });

  // reject a waiting post with a reason the partner sees on the offer ("Not posted on Instagram: …")
  r.post("/api/admin/ig/posts/:id/reject", async (ctx) => {
    const me = staffOf(ctx);
    const x = await postRow(needUuid(ctx.params.id, "post"));
    if (!x || !me.canSee(x)) throw notFound("Post not found");
    if (!["waiting", "failed"].includes(x.status)) throw precondition(`This post is already ${x.status}`);
    const reason = str(ctx.body?.reason, 200).trim();
    if (!reason) throw bad("Write the reason the partner will see");
    await q(`UPDATE ig_posts SET status = 'rejected', reject_reason = $3, slide_refs = '{}', approved_by = $2, approved_at = now() WHERE id = $1`, [x.id, me.id, reason]);
    await dropSlides(x.slide_refs);
    audit("ig_post_reject", me.id, { post: x.id, item: x.item_id, reason });
    return postOut(await postRow(x.id));
  });

  // leave one offer out of a waiting several-offers post, with the reason the partner sees on that offer
  r.post("/api/admin/ig/posts/:id/drop", async (ctx) => {
    const me = staffOf(ctx);
    const x = await postRow(needUuid(ctx.params.id, "post"));
    if (!x || !me.canSee(x)) throw notFound("Post not found");
    if (x.status !== "waiting") throw precondition(`This post is already ${x.status}`);
    const item = (x.items || []).find((i) => i.id === String(ctx.body?.itemId || ""));
    if (!item || item.dropped) throw notFound("That offer isn't in this post");
    const reason = str(ctx.body?.reason, 200).trim();
    if (!reason) throw bad("Write the reason the partner will see");
    const left = await dropItems(x, [item.id], reason);
    audit("ig_post_drop", me.id, { post: x.id, item: item.id, reason });
    return { ...postOut(await postRow(x.id)), empty: !left };
  });

  // a trusted shop posts by itself on pages with "Approve before posting" OFF (new shops always wait for the team)
  r.post("/api/admin/ig/trust", async (ctx) => {
    const me = staffOf(ctx);
    const id = needUuid(ctx.body?.businessId, "shop");
    const b = await one(`SELECT id, state, city, pincode FROM businesses WHERE id = $1`, [id]);
    if (!b || !me.canSee(b)) throw notFound("Shop not found");
    const trusted = ctx.body?.trusted === true;
    await q(`UPDATE businesses SET ig_trusted = $2 WHERE id = $1`, [id, trusted]);
    audit("ig_trust", me.id, { business: id, trusted });
    return { trusted };
  });

  // posts whose offer was removed by the team (or the shop was suspended): delete them in the Instagram app, then tick
  r.get("/api/admin/ig/removal", async (ctx) => {
    const me = staffOf(ctx);
    const rows = await many(`${POST_SQL} WHERE x.needs_removal AND x.removal_done_at IS NULL ORDER BY x.posted_at DESC LIMIT 200`);
    return rows.filter((x) => me.canSee({ state: x.state, city: x.city, pincode: x.pincode })).map(postOut);
  });
  r.post("/api/admin/ig/posts/:id/removed", async (ctx) => {
    const me = staffOf(ctx);
    const x = await postRow(needUuid(ctx.params.id, "post"));
    if (!x || !me.canSee(x)) throw notFound("Post not found");
    await q(`UPDATE ig_posts SET removal_done_at = now() WHERE id = $1`, [x.id]);
    audit("ig_post_removed", me.id, { post: x.id });
    return { ok: true };
  });

  // how many posts are waiting (for the badge in the side menu)
  r.get("/api/admin/ig/count", async (ctx) => {
    const me = staffOf(ctx);
    const rows = await many(`SELECT b.state, b.city, b.pincode FROM ig_posts x JOIN businesses b ON b.id = x.owner_id WHERE x.status = 'waiting'`);
    return { waiting: rows.filter((x) => me.canSee(x)).length, on: (await getSetting("ig_autopost", false)) === true };
  });
}
