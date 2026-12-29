// Instagram district pages (Dec 2026). What partners post in the app also goes to LastPick's own Instagram page
// for their town, looking the same as in the customer app:
// 1. after a partner posts an offer (or a rental listing), the Partner app makes the post pictures ("slides": the
//    offer as customers see it, then each item photo) and uploads them (routes/igpartner.js);
// 2. if the page has "Approve before posting" ON, an admin approves it in the admin panel; OFF: it goes at once;
// 3. a job publishes it with Meta's Instagram API: one picture, a carousel, or a reel for an uploaded MP4 clip.
// One post per shop per page per day. Off until the super admin switches on "ig_autopost". Offers never change.
import crypto from "node:crypto";
import { Buffer } from "node:buffer";
import { PRODUCTION } from "./config.js";
import { many, one, q } from "./db.js";
import { log } from "./log.js";
import { enqueue, onJob, schedule } from "./queue.js";
import { getSetting } from "./settings.js";
import { sendEmail } from "./mail.js";
import { R2_ON, deleteFile, signedUrl } from "./storage.js";

const env = { ...process.env, ...(globalThis.__LP_ENV || {}) };
export const IG_API_ROOT = (env.IG_API_BASE || "https://graph.instagram.com").replace(/\/+$/, "");
// Meta gives two kinds of keys: "Instagram login" keys (IG…, graph.instagram.com) and, for apps made from 2026 with
// "Unified login", Facebook keys (EAA…, graph.facebook.com). Both publish to the same Instagram account the same way.
export const FB_API_ROOT = (env.IG_FB_API_BASE || "https://graph.facebook.com").replace(/\/+$/, "");
export const keyKind = (token) => (/^EA/.test(String(token || "")) ? "facebook" : "instagram");
export const IG_VERSION = env.IG_API_VERSION || "v23.0";
export const IG_DAILY_MAX = 95; // Meta allows 100 API posts per page in 24 hours; a small margin for retries
export const IG_SLIDES_MAX = 10; // Instagram carousels hold up to 10 pictures
const REEL_CHECKS = 40; // a reel is checked every 30 s while Instagram processes it: up to 20 minutes
// Background jobs run every 5 minutes, so a video used to wait 5 minutes per check. Each run now looks a few
// times, 10 s apart (30 s in all: the other jobs of the run wait meanwhile), before handing over to the next run (Dec 2026).
const IN_RUN_LOOKS = 4, IN_RUN_GAP_MS = Number(env.IG_WAIT_MS ?? 10000);
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function statusOf(id, fields, token, done) {
  let st;
  for (let i = 0; i < IN_RUN_LOOKS; i++) {
    st = await igCall("GET", `/${id}`, { fields }, token);
    if (done(st) || i === IN_RUN_LOOKS - 1) return st;
    await pause(IN_RUN_GAP_MS);
  }
  return st;
}

export const igAutopostOn = async () => (await getSetting("ig_autopost", false)) === true;

// ---- the page's access key, kept encrypted ----
const keyBytes = () => {
  const secret = env.IG_TOKEN_SECRET || env.JWT_SECRET || (PRODUCTION ? "" : "dev-only-secret-change-me");
  if (!secret) throw new Error("IG_TOKEN_SECRET is not set");
  return crypto.createHash("sha256").update("lastpick-ig:" + secret).digest();
};
export function sealToken(token) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", keyBytes(), iv);
  const ct = Buffer.concat([c.update(String(token), "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), ct.toString("base64")].join(":");
}
export function openToken(sealed) {
  const [v, iv, tag, ct] = String(sealed || "").split(":");
  if (v !== "v1") return null;
  const d = crypto.createDecipheriv("aes-256-gcm", keyBytes(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64")), d.final()]).toString("utf8");
}

// ---- Instagram API ----
export class IgError extends Error {
  constructor(message, { status = 0, code = null, retry = false } = {}) { super(message); this.status = status; this.code = code; this.retry = retry; }
}
async function igCall(method, path, params, token, { versioned = true } = {}) {
  const root = keyKind(token) === "facebook" ? FB_API_ROOT : IG_API_ROOT;
  const url = new URL(`${root}${versioned ? "/" + IG_VERSION : ""}${path}`);
  const body = new URLSearchParams({ ...params, access_token: token });
  let res;
  try {
    res = method === "GET" ? await fetch(url + "?" + body, { signal: AbortSignal.timeout(20000) })
      : await fetch(url, { method, body, headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(30000) });
  } catch (e) { throw new IgError(`Instagram couldn't be reached (${e.message})`, { retry: true }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const e = data.error || {};
    // 4 / 17 / 32 / 613: rate limits; 1 / 2: Instagram's own temporary errors
    const retry = res.status >= 500 || [1, 2, 4, 17, 32, 613].includes(e.code);
    throw new IgError(e.error_user_msg || e.message || `Instagram error ${res.status}`, { status: res.status, code: e.code ?? null, retry });
  }
  return data;
}
// which Instagram account a key is for: { user_id, username }. A Facebook key names it by the account ID Meta shows
// next to the account (optional: else the key's own account, or the Instagram account of its Facebook Page)
export async function igWhoAmI(token, accountId = "") {
  if (keyKind(token) === "instagram") return igCall("GET", "/me", { fields: "user_id,username" }, token);
  if (accountId) { const a = await igCall("GET", `/${accountId}`, { fields: "id,username" }, token); return { user_id: a.id, username: a.username || "" }; }
  const me = await igCall("GET", "/me", { fields: "id,username,name" }, token);
  if (me.username) return { user_id: me.id, username: me.username };
  const pages = await igCall("GET", "/me/accounts", { fields: "instagram_business_account{id,username}" }, token).catch(() => ({ data: [] }));
  const ig = (pages.data || []).map((x) => x.instagram_business_account).find(Boolean);
  if (ig) return { user_id: ig.id, username: ig.username || "" };
  throw new IgError("This key doesn't say which Instagram account it is for. Also fill in the Instagram account ID (the number Meta shows under the account name).");
}
export const igRefresh = (token) => igCall("GET", "/refresh_access_token", { grant_type: "ig_refresh_token" }, token, { versioned: false });

// A link Instagram can download the file from (it fetches the file itself). Files live in Cloudflare R2.
export function mediaLink(ref) {
  if (typeof ref === "string" && ref.startsWith("r2:") && R2_ON) return signedUrl(ref.slice(3), 6 * 3600);
  if (!PRODUCTION && typeof ref === "string") return `${env.IG_TEST_MEDIA_BASE || "http://localhost/test-media"}/${encodeURIComponent(ref)}`; // tests only
  throw new IgError("Photos and videos must be in file storage (R2) to post on Instagram");
}

// ---- which page a shop's post goes to ----
// the page that lists the shop's town (and, when the page is split by category, the category); otherwise a page
// marked "other towns" in the same state, then any other-towns page.
export async function pageFor(ownerId, category) {
  return one(
    `SELECT p.* FROM businesses b JOIN ig_pages p ON p.active AND p.token_enc IS NOT NULL AND p.ig_user_id IS NOT NULL
       AND (cardinality(p.categories) = 0 OR $2 = ANY(p.categories))
       AND (b.city_key = ANY(p.towns) OR p.catch_all)
     WHERE b.id = $1
     ORDER BY (b.city_key = ANY(p.towns)) DESC, (p.state = b.state) DESC, cardinality(p.categories) DESC, p.created_at LIMIT 1`, [ownerId, category]);
}

// Is the offer / listing still showing to customers? (live now, or a repeat or scheduled offer that starts later)
// (not yet posted: it must still have 30 minutes left, or the post would be out of date by the time people see it)
export const MIN_LEFT_MIN = 30;
export async function itemState(source, id) {
  if (source === "rental") {
    const l = await one(`SELECT status, ends_at FROM rental_listings WHERE id = $1`, [id]);
    return !l || l.status !== "live" || (l.ends_at && new Date(l.ends_at) <= new Date()) ? { gone: true } : { live: true };
  }
  const o = await one(`SELECT o.status, o.starts_at, o.ends_at, b.status AS b_status, b.hidden_until FROM offers o JOIN businesses b ON b.id = o.owner_id WHERE o.id = $1`, [id]);
  if (!o || !["live", "scheduled"].includes(o.status) || new Date(o.ends_at) <= new Date(Date.now() + MIN_LEFT_MIN * 60000) || o.b_status !== "verified") return { gone: true };
  if (o.hidden_until && new Date(o.hidden_until) > new Date()) return { gone: true }; // the shop's busy switch is on
  if (o.status === "scheduled" && o.starts_at && new Date(o.starts_at) > new Date()) return { startsAt: new Date(o.starts_at) };
  return { live: true };
}

// ---- the post text: what the customer app shows, in words (never a phone number or e-mail) ----
const IST = { timeZone: "Asia/Kolkata" };
// "9 PM", "9:30 PM" (short, so the time fits on the picture)
const clock = (d) => new Date(d).toLocaleTimeString("en-US", { ...IST, hour: "numeric", minute: "2-digit", hour12: true }).replace(":00 ", " ");
const dateText = (d) => new Date(d).toLocaleDateString("en-IN", { ...IST, day: "numeric", month: "short" });
const minClock = (m) => clock(new Date(Date.UTC(2020, 0, 1, 0, m) - 5.5 * 3600000));
const tag = (s) => String(s || "").replace(/[^A-Za-z0-9]+/g, "");
export const handleOf = (instagram) => String(instagram || "").match(/instagram\.com\/([A-Za-z0-9._]{1,30})/i)?.[1] || String(instagram || "").match(/^@?([A-Za-z0-9._]{1,30})$/)?.[1] || "";
// with the date, so a post seen days later still makes sense:
// "⏰ Mon, 28 Dec · till 9:00 PM" · "⏰ Mon, 28 Dec · 5:00 PM – 9:00 PM" · "🔁 Every day, 28 Dec – 4 Jan · 5:00 PM – 9:00 PM"
const dayDate = (d) => new Date(d).toLocaleDateString("en-IN", { ...IST, weekday: "short", day: "numeric", month: "short" });
export function whenText(o, now = Date.now()) {
  if (o.repeatDays > 1 && o.dailyStartMin != null && o.dailyEndMin != null) {
    const first = new Date(new Date(o.endsAt).getTime() - ((o.repeatDay || 1) - 1) * 86400000);
    const last = new Date(new Date(o.endsAt).getTime() + (o.repeatDays - (o.repeatDay || 1)) * 86400000);
    // salons are closed on Tuesday: their repeat offers skip it
    return `🔁 Every day${o.category === "beauty" ? " except Tue" : ""}, ${dateText(first)} – ${dateText(last)} · ${minClock(o.dailyStartMin)} – ${minClock(o.dailyEndMin)}`;
  }
  const starts = o.startsAt && new Date(o.startsAt).getTime() > now;
  return `⏰ ${dayDate(o.endsAt)} · ${starts ? `${clock(o.startsAt)} – ${clock(o.endsAt)}` : `till ${clock(o.endsAt)}`}`;
}
// on every post (Dec 2026): where to see more. Android has the app; iPhone users use the website.
export const DOWNLOAD_LINE = "📲 For more details, download the LastPick app on Android (Google Play) or open customer.lastpick.in on iPhone";
export function captionFor(d) {
  const handle = handleOf(d.shop.instagram);
  const place = [d.shop.area, d.shop.city].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(", ");
  const items = (d.lines || []).slice(0, 8).map((x) => `• ${x}`);
  if ((d.lines || []).length > 8) items.push(`• +${d.lines.length - 8} more in the LastPick app`);
  const contact = d.shop.phoneHidden && handle ? `💬 Message @${handle} on Instagram\n${DOWNLOAD_LINE}` : DOWNLOAD_LINE;
  const out = [
    `✨ ${d.title}${d.festival ? ` · ${d.festival} offer` : ""}`,
    `🏪 ${d.shop.name}${handle ? ` (@${handle})` : ""} · Verified partner${d.shop.rating ? ` · ★ ${d.shop.rating.avg}` : ""}`,
    ...(place ? [`📍 ${place}`] : []),
    ...(d.when ? [d.when] : []),
    ...(items.length ? ["", ...items] : []),
    "", contact,
    "ℹ️ Check it's still on in the LastPick app before you go.",
    "", ["#LastPick", d.shop.city ? `#${tag(d.shop.city)}` : "", d.categoryLabel ? `#${tag(d.categoryLabel)}Offers` : "", "#LocalOffers", "#SupportLocal"].filter(Boolean).join(" "),
  ];
  return out.join("\n").slice(0, 2200);
}
// several offers of one shop with the same timing, in one post (one date and time, then each offer)
const NUM = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
export function captionGroup(meta, items) {
  if (items.length === 1) return captionFor({ title: items[0].title, festival: null, shop: meta.shop, when: meta.when, lines: items[0].lines || [], categoryLabel: items[0].categoryLabel || meta.categoryLabel });
  const handle = handleOf(meta.shop.instagram);
  const place = [meta.shop.area, meta.shop.city].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(", ");
  const list = [];
  items.forEach((it, i) => {
    list.push(`${NUM[i] || "•"} ${it.title}`);
    for (const l of (it.lines || []).slice(0, 3)) list.push(`   • ${l}`);
  });
  const tags = [...new Set(items.map((x) => x.categoryLabel).filter(Boolean))].slice(0, 3).map((x) => `#${tag(x)}Offers`);
  const out = [
    `✨ ${items.length} offers at ${meta.shop.name}`,
    `🏪 ${meta.shop.name}${handle ? ` (@${handle})` : ""} · Verified partner${meta.shop.rating ? ` · ★ ${meta.shop.rating.avg}` : ""}`,
    ...(place ? [`📍 ${place}`] : []),
    ...(meta.when ? [meta.when] : []),
    "", ...list,
    "", ...(meta.shop.phoneHidden && handle ? [`💬 Message @${handle} on Instagram`] : []), DOWNLOAD_LINE,
    "ℹ️ Check it's still on in the LastPick app before you go.",
    "", ["#LastPick", meta.shop.city ? `#${tag(meta.shop.city)}` : "", ...tags, "#LocalOffers", "#SupportLocal"].filter(Boolean).join(" "),
  ];
  return out.join("\n").slice(0, 2200);
}

// ---- publishing ----
async function setPost(id, fields) {
  const keys = Object.keys(fields);
  await q(`UPDATE ig_posts SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} WHERE id = $1`, [id, ...keys.map((k) => fields[k])]);
}
// (a "vd:" entry is the partner's own video inside a several-offers post: it stays theirs)
export const dropSlides = async (refs) => { for (const r of refs || []) if (r && !String(r).startsWith("vd:")) await deleteFile(r).catch(() => {}); };
export const liveItems = (p) => (p.items || []).filter((x) => !x.dropped);

// take offers out of a several-offers post before it goes up (the team dropped one, or it ended / was stopped first):
// their pictures go, the post text is written again. Returns the post's new state (or null when nothing is left).
export async function dropItems(p, ids, reason) {
  const items = (p.items || []).map((x) => (ids.includes(x.id) && !x.dropped ? { ...x, dropped: reason } : x));
  const keep = new Set(), gone = [];
  for (const x of items) for (const i of x.at || []) { if (x.dropped) gone.push(i); else keep.add(i); }
  const slides = (p.slide_refs || []).filter((r, i) => !gone.includes(i) || keep.has(i));
  const dropped = (p.slide_refs || []).filter((r, i) => gone.includes(i) && !keep.has(i));
  // slide numbers move up
  let n = 0; const map = {};
  (p.slide_refs || []).forEach((r, i) => { if (!gone.includes(i) || keep.has(i)) map[i] = n++; });
  const fixed = items.map((x) => (x.dropped ? x : { ...x, at: (x.at || []).map((i) => map[i]).filter((i) => i != null) }));
  const left = fixed.filter((x) => !x.dropped);
  await dropSlides(dropped);
  if (!left.length) {
    await q(`UPDATE ig_posts SET items = $2, slide_refs = '{}', status = 'rejected', reject_reason = $3 WHERE id = $1`, [p.id, JSON.stringify(fixed), reason]);
    return null;
  }
  const caption = p.meta ? captionGroup(p.meta, left) : p.caption;
  const kind = slides.length > 1 ? "carousel" : "photo";
  const r = await one(`UPDATE ig_posts SET items = $2, slide_refs = $3, caption = $4, kind = $5, title = $6, item_id = $7, slides_expected = $8 WHERE id = $1 RETURNING *`,
    [p.id, JSON.stringify(fixed), slides, caption, kind, left.length > 1 ? `${left.length} offers` : left[0].title, left[0].id, slides.length]);
  return r;
}
// a several-offers post: is each offer still on? (all must have the same timing, so they normally end together)
async function groupState(p) {
  const left = liveItems(p), gone = [];
  let startsAt = null;
  for (const x of left) {
    const st = await itemState("offer", x.id);
    if (st.gone) gone.push(x.id);
    else if (st.startsAt) startsAt = st.startsAt;
  }
  return { gone, all: gone.length === left.length, startsAt };
}

export async function publishPost(postId) {
  const p = await one(`SELECT x.*, g.ig_user_id, g.token_enc, g.active AS page_active FROM ig_posts x JOIN ig_pages g ON g.id = x.page_id WHERE x.id = $1`, [postId]);
  if (!p || !["queued", "posting"].includes(p.status)) return { skipped: true };
  if (!p.page_active || !p.ig_user_id || !p.token_enc) { await setPost(p.id, { status: "failed", error: "The Instagram page is switched off or not connected" }); return { failed: true }; }
  const token = openToken(p.token_enc);
  try {
    if (!p.container_id) {
      // the offer must still be showing; a repeat or scheduled offer is posted when it goes live
      const st = (p.items || []).length ? await groupState(p) : await itemState(p.source, p.item_id);
      if (st.gone === true || st.all) { await setPost(p.id, { status: "expired", slide_refs: [], error: "The offer ended or was hidden before it was posted" }); await dropSlides(p.slide_refs); return { expired: true }; }
      if (st.gone?.length && !p.children) { // some offers of the post ended or were stopped before it went up: they're left out
        const np = await dropItems(p, st.gone, "It ended before the post went up");
        if (!np) return { expired: true };
        Object.assign(p, np);
      }
      if (st.startsAt) { await enqueue("ig_publish", { postId }, { delaySec: Math.ceil((st.startsAt - Date.now()) / 1000) + 60 }); return { waiting: "starts later" }; }
      const used = await one(`SELECT count(*)::int AS n FROM ig_posts WHERE page_id = $1 AND posted_at > now() - interval '24 hours'`, [p.page_id]);
      if (used.n >= IG_DAILY_MAX) { await setPost(p.id, { status: "failed", slide_refs: [], error: "This page reached Instagram's limit of 100 posts in 24 hours" }); await dropSlides(p.slide_refs); return { failed: true }; }
      let c;
      if (p.kind === "reel") {
        c = await igCall("POST", `/${p.ig_user_id}/media`, { media_type: "REELS", video_url: mediaLink(p.video_ref), cover_url: mediaLink(p.slide_refs[0]), caption: p.caption, share_to_feed: "true" }, token);
      } else if (p.slide_refs.length > 1) {
        // a carousel: pictures, and in a several-offers post the partners' videos too (Instagram processes those first)
        let kids = p.children;
        if (!kids?.length) {
          kids = [];
          for (const ref of p.slide_refs.slice(0, IG_SLIDES_MAX)) {
            const video = String(ref).startsWith("vd:");
            kids.push((await igCall("POST", `/${p.ig_user_id}/media`, video ? { media_type: "VIDEO", video_url: mediaLink(ref.slice(3)), is_carousel_item: "true" }
              : { image_url: mediaLink(ref), is_carousel_item: "true" }, token)).id);
          }
          await setPost(p.id, { children: kids, tries: 0 });
          p.tries = 0;
        }
        if (p.slide_refs.some((r) => String(r).startsWith("vd:"))) {
          for (const k of kids) {
            const ks = await statusOf(k, "status_code", token, (x) => !x.status_code || x.status_code !== "IN_PROGRESS");
            if (ks.status_code === "ERROR" || ks.status_code === "EXPIRED") { await setPost(p.id, { status: "failed", error: "Instagram couldn't use one of the videos" }); return { failed: true }; }
            if (ks.status_code && ks.status_code !== "FINISHED") {
              if (p.tries + 1 >= REEL_CHECKS) { await setPost(p.id, { status: "failed", error: "Instagram took too long to process the video" }); return { failed: true }; }
              await setPost(p.id, { tries: p.tries + 1 });
              await enqueue("ig_publish", { postId }, { delaySec: 30 });
              return { processing: true };
            }
          }
        }
        c = await igCall("POST", `/${p.ig_user_id}/media`, { media_type: "CAROUSEL", children: kids.join(","), caption: p.caption }, token);
      } else {
        c = await igCall("POST", `/${p.ig_user_id}/media`, { image_url: mediaLink(p.slide_refs[0]), caption: p.caption }, token);
      }
      await setPost(p.id, { container_id: c.id, status: "posting", tries: 0 });
      p.container_id = c.id; p.tries = 0;
    }
    // pictures are usually ready at once; reels take a while to process
    const st = await statusOf(p.container_id, "status_code,status", token, (x) => x.status_code !== "IN_PROGRESS" && (x.status_code || p.kind !== "reel"));
    if (st.status_code === "IN_PROGRESS" || (!st.status_code && p.kind === "reel")) {
      if (p.tries + 1 >= REEL_CHECKS) { await setPost(p.id, { status: "failed", error: "Instagram took too long to process the video" }); return { failed: true }; }
      await setPost(p.id, { tries: p.tries + 1 });
      await enqueue("ig_publish", { postId }, { delaySec: 30 });
      return { processing: true };
    }
    if (st.status_code === "ERROR" || st.status_code === "EXPIRED") {
      await setPost(p.id, { status: "failed", error: `Instagram couldn't use the ${p.kind === "reel" ? "video" : "pictures"} (${st.status || st.status_code})` });
      return { failed: true };
    }
    const m = await igCall("POST", `/${p.ig_user_id}/media_publish`, { creation_id: p.container_id }, token);
    let permalink = null;
    try { permalink = (await igCall("GET", `/${m.id}`, { fields: "permalink" }, token)).permalink || null; } catch { /* the post is up anyway */ }
    await setPost(p.id, { status: "posted", media_id: m.id, permalink, posted_at: new Date(), error: null, slide_refs: [] });
    // Instagram keeps its own copy: the pictures made for it are no longer needed (the partner's clip stays theirs)
    await dropSlides(p.slide_refs);
    return { posted: true };
  } catch (e) {
    if (e instanceof IgError && isKeyError(e)) await keyBroken(p.page_id, e.message);
    if (e instanceof IgError && e.retry && p.tries < 6) {
      await setPost(p.id, { tries: p.tries + 1, error: e.message });
      await enqueue("ig_publish", { postId }, { delaySec: 120 * (p.tries + 1) });
      return { retry: true };
    }
    await setPost(p.id, { status: "failed", error: String(e.message).slice(0, 500) });
    log.warn("instagram post failed", { postId, error: e.message });
    return { failed: true };
  }
}

// Every 5 minutes: posts whose offer ended (or was hidden) before they went up are dropped; uploads the Partner app
// never finished (phone closed, no internet) are dropped after 2 hours. Their pictures are deleted.
export async function tidyPosts() {
  const rows = await many(`SELECT id, source, item_id, status, slide_refs, items, created_at FROM ig_posts WHERE status IN ('uploading', 'waiting')`);
  let expired = 0;
  for (const r of rows) {
    const stale = r.status === "uploading" && new Date(r.created_at) < new Date(Date.now() - 2 * 3600000);
    if (!stale && !((r.items || []).length ? (await groupState(r)).all : (await itemState(r.source, r.item_id)).gone)) continue;
    await setPost(r.id, { status: "expired", slide_refs: [], error: stale ? "The pictures didn't finish uploading" : "The offer ended or was hidden before it was posted" });
    await dropSlides(r.slide_refs);
    expired++;
  }
  return { expired };
}

// Instagram keys last 60 days; each is refreshed once it is a week old (needs the key to be at least a day old)
export async function refreshTokens() {
  const pages = await many(`SELECT id, token_enc FROM ig_pages WHERE active AND token_enc IS NOT NULL AND token_set_at < now() - interval '7 days'`);
  let refreshed = 0;
  for (const g of pages) {
    if (keyKind(openToken(g.token_enc)) !== "instagram") continue; // Facebook (Unified login) keys: Meta keeps them, no refresh here
    try {
      const r = await igRefresh(openToken(g.token_enc));
      if (r.access_token) { await q(`UPDATE ig_pages SET token_enc = $2, token_set_at = now() WHERE id = $1`, [g.id, sealToken(r.access_token)]); refreshed++; }
    } catch (e) { log.warn("instagram key refresh failed", { page: g.id, error: e.message }); }
  }
  return { refreshed };
}

// ---- the page's key stopped working (expired, password changed, Meta security check) ----
// 190 = the key is invalid or expired; 10 / 200 = a permission was taken away
const isKeyError = (e) => [190, 10, 200].includes(e.code) || /access token/i.test(e.message || "");
export async function keyBroken(pageId, message) {
  const g = await one(`UPDATE ig_pages SET key_error = $2, key_error_at = now() WHERE id = $1 RETURNING name, username, key_alerted_at`, [pageId, String(message || "").slice(0, 300)]);
  if (!g || (g.key_alerted_at && new Date(g.key_alerted_at) > new Date(Date.now() - 86400000))) return;
  await q(`UPDATE ig_pages SET key_alerted_at = now() WHERE id = $1`, [pageId]);
  const to = (await getSetting("ops_alert_email", null)) || env.OPS_ALERT_EMAIL;
  if (to) await sendEmail(to, `LastPick: reconnect the Instagram page ${g.name}`,
    `Instagram stopped accepting the key for ${g.name}${g.username ? ` (@${g.username})` : ""}, so its posts can't go up.\n\n` +
    `Instagram said: ${message}\n\nMake a new key on developers.facebook.com (your LastPick app → Instagram → Generate token) and paste it in Admin → Instagram → Pages → Edit.`).catch(() => {});
}

// ---- comments on our own posts ----
const when = (d) => `${new Date(d).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" })} at ${new Date(d).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })}`;
export const CLOSING_TEXT = {
  ended: (at) => `✅ This offer ended on ${when(at)}. See today's offers at customer.lastpick.in`,
  stopped: (at) => `⏹️ The shop stopped this offer early, on ${when(at)}. See today's offers at customer.lastpick.in`,
  removed: () => `❌ This offer is no longer available. See today's offers at customer.lastpick.in`,
  closed: () => `✅ This place is no longer available. See more at customer.lastpick.in`,
  updated: (at) => `✏️ Updated on ${when(at)}: see the latest prices and times at customer.lastpick.in`,
};
const REPLY_TEXT = "🙏 Thanks! See this offer, prices and the shop's number at customer.lastpick.in";
async function postComment(p, text) {
  const token = openToken(p.token_enc);
  try {
    const c = await igCall("POST", `/${p.media_id}/comments`, { message: text }, token);
    await q(`UPDATE ig_posts SET comments = comments || $2::jsonb WHERE id = $1`, [p.id, JSON.stringify([{ id: c.id || null, text, at: new Date().toISOString() }])]);
    return true;
  } catch (e) {
    if (e instanceof IgError && isKeyError(e)) await keyBroken(p.page_id, e.message);
    log.warn("instagram comment failed", { post: p.id, error: e.message });
    return false;
  }
}

// a several-offers post: what each offer says when it alone stops (the post gets one "ended" comment at the end)
export const ITEM_TEXT = {
  stopped: (t, at) => `⏹️ ${t}: the shop stopped this offer early, on ${when(at)}`,
  removed: (t) => `❌ ${t} is no longer available`,
  updated: (t, at) => `✏️ ${t}: updated on ${when(at)}. See the latest prices at customer.lastpick.in`,
  allEnded: (at) => `✅ These offers ended on ${when(at)}. See today's offers at customer.lastpick.in`,
};

// how the offer looks now, to spot an edit after posting (a repeat offer's daily move doesn't count)
export const OFFER_SIG_SQL = `md5(coalesce(o.title, '') || coalesce(o.items::text, '') || coalesce(o.daily_end_min::text, '') || CASE WHEN o.repeat_days > 1 THEN '' ELSE coalesce(o.ends_at::text, '') END)`;

// Every 5 minutes: each posted offer that has ended gets its closing comment (ended / stopped early / removed);
// a live one that was edited gets "Updated on …". Removed ones also go to the admin's "Needs removal" list.
export async function closingComments() {
  const rows = await many(
    `SELECT x.*, g.token_enc, g.active AS page_active,
            o.status AS o_status, o.ends_at AS o_ends, ${OFFER_SIG_SQL} AS o_sig,
            a.status AS a_status, a.ends_at AS a_ends,
            l.status AS l_status, l.closed_reason AS l_reason, l.ends_at AS l_ends,
            b.status AS b_status
     FROM ig_posts x JOIN ig_pages g ON g.id = x.page_id
     LEFT JOIN offers o ON x.source = 'offer' AND o.id = x.item_id
     LEFT JOIN offer_archive a ON x.source = 'offer' AND a.id = x.item_id
     LEFT JOIN rental_listings l ON x.source = 'rental' AND l.id = x.item_id
     LEFT JOIN businesses b ON b.id = x.owner_id
     WHERE x.status = 'posted' AND x.media_id IS NOT NULL AND x.closing IS NULL AND x.posted_at > now() - interval '45 days'
       AND g.active AND g.token_enc IS NOT NULL AND g.key_error IS NULL
     ORDER BY x.posted_at LIMIT 60`);
  let commented = 0;
  for (const p of rows) {
    if ((p.items || []).length) { commented += await groupClosing(p); continue; }
    let closing = null, at = null;
    const shopGone = p.b_status && p.b_status !== "verified";
    if (p.source === "rental") {
      if (p.l_status === "removed" || !p.l_status || shopGone) closing = "removed";
      else if (p.l_status === "closed") closing = "closed";
      else if (p.l_status === "expired" || (p.l_ends && new Date(p.l_ends) <= new Date())) { closing = "ended"; at = p.l_ends; }
    } else if (p.o_status && ["live", "scheduled"].includes(p.o_status) && new Date(p.o_ends) > new Date() && !shopGone) {
      // still on: an edit after posting gets one "Updated" comment
      if (p.offer_sig && p.o_sig && p.o_sig !== p.offer_sig) {
        if (await postComment(p, CLOSING_TEXT.updated(new Date()))) { await q(`UPDATE ig_posts SET offer_sig = $2 WHERE id = $1`, [p.id, p.o_sig]); commented++; }
      }
      continue;
    } else if (p.o_status === "removed" || p.a_status === "removed" || shopGone) {
      closing = "removed";
    } else {
      // "End now" only marks the offer ended (its end time stays); once archived, its end is when it really stopped
      const now = Date.now(), planned = p.planned_end ? new Date(p.planned_end).getTime() : null;
      const endAt = p.o_status ? Math.min(new Date(p.o_ends).getTime(), now) : p.a_ends ? new Date(p.a_ends).getTime() : (planned || now);
      if (planned && endAt < planned - 15 * 60000) { closing = "stopped"; at = new Date(endAt); }
      else { closing = "ended"; at = new Date(planned && planned < now ? planned : endAt); }
    }
    if (!closing) continue;
    if (await postComment(p, CLOSING_TEXT[closing](at || new Date()))) {
      await q(`UPDATE ig_posts SET closing = $2, needs_removal = $3 WHERE id = $1`, [p.id, closing, closing === "removed"]);
      commented++;
    }
  }
  return { commented };
}

// one offer of a several-offers post: still on (maybe edited), or how it ended
async function offerNow(id, plannedEnd, sig) {
  const o = await one(`SELECT o.status, o.ends_at, ${OFFER_SIG_SQL} AS sig, b.status AS b_status FROM offers o LEFT JOIN businesses b ON b.id = o.owner_id WHERE o.id = $1`, [id]);
  const a = o ? null : await one(`SELECT status, ends_at FROM offer_archive WHERE id = $1`, [id]);
  const shopGone = o?.b_status && o.b_status !== "verified";
  if (o && ["live", "scheduled"].includes(o.status) && new Date(o.ends_at) > new Date() && !shopGone) return { live: true, edited: !!(sig && o.sig && o.sig !== sig), sig: o.sig };
  if (o?.status === "removed" || a?.status === "removed" || shopGone) return { closing: "removed" };
  const now = Date.now(), planned = plannedEnd ? new Date(plannedEnd).getTime() : null;
  const endAt = o ? Math.min(new Date(o.ends_at).getTime(), now) : a?.ends_at ? new Date(a.ends_at).getTime() : (planned || now);
  if (planned && endAt < planned - 15 * 60000) return { closing: "stopped", at: new Date(endAt) };
  return { closing: "ended", at: new Date(planned && planned < now ? planned : endAt) };
}
async function groupClosing(p) {
  const items = p.items.map((x) => ({ ...x }));
  const left = items.filter((x) => !x.dropped);
  let n = 0, changed = false;
  for (const x of left) {
    if (x.closing) continue;
    const st = await offerNow(x.id, p.planned_end, x.sig);
    if (st.live) {
      if (st.edited && await postComment(p, ITEM_TEXT.updated(x.title, new Date()))) { x.sig = st.sig; changed = true; n++; }
      continue;
    }
    if (st.closing === "ended") { x.closing = "ended"; x.endedAt = st.at; changed = true; continue; } // said once for all, below
    if (await postComment(p, st.closing === "removed" ? ITEM_TEXT.removed(x.title) : ITEM_TEXT.stopped(x.title, st.at))) { x.closing = st.closing; changed = true; n++; }
  }
  const done = left.every((x) => x.closing);
  let closing = null;
  if (done) {
    const ended = left.filter((x) => x.closing === "ended");
    if (ended.length) {
      const at = ended.map((x) => new Date(x.endedAt).getTime()).sort((a, b) => b - a)[0];
      if (await postComment(p, ended.length === left.length && left.length > 1 ? ITEM_TEXT.allEnded(at) : left.length === 1 ? CLOSING_TEXT.ended(at) : ITEM_TEXT.allEnded(at))) { closing = "ended"; n++; }
    } else closing = left.every((x) => x.closing === "removed") ? "removed" : "stopped";
  }
  if (changed || closing) await q(`UPDATE ig_posts SET items = $2, closing = COALESCE($3, closing), needs_removal = needs_removal OR $4 WHERE id = $1`,
    [p.id, JSON.stringify(items), closing, closing === "removed"]);
  return n;
}

// Every 10 minutes: people's comments on our recent posts get one reply pointing to customer.lastpick.in
export async function replyToComments() {
  const posts = await many(
    `SELECT x.id, x.media_id, x.page_id, g.token_enc, g.username FROM ig_posts x JOIN ig_pages g ON g.id = x.page_id
     WHERE x.status = 'posted' AND x.media_id IS NOT NULL AND x.posted_at > now() - interval '14 days'
       AND g.active AND g.token_enc IS NOT NULL AND g.key_error IS NULL ORDER BY x.posted_at DESC LIMIT 100`);
  let replied = 0;
  for (const p of posts) {
    if (replied >= 50) break;
    const token = openToken(p.token_enc);
    let list;
    try { list = (await igCall("GET", `/${p.media_id}/comments`, { fields: "id,text,username" }, token)).data || []; }
    catch (e) { if (e instanceof IgError && isKeyError(e)) await keyBroken(p.page_id, e.message); continue; }
    for (const c of list) {
      if (!c?.id || (p.username && c.username === p.username)) continue; // our own comments
      const fresh = await one(`INSERT INTO ig_replies (comment_id, post_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING comment_id`, [String(c.id), p.id]);
      if (!fresh) continue;
      try { await igCall("POST", `/${c.id}/replies`, { message: REPLY_TEXT }, token); replied++; }
      catch (e) { await q(`DELETE FROM ig_replies WHERE comment_id = $1`, [String(c.id)]); log.warn("instagram reply failed", { comment: c.id, error: e.message }); }
    }
  }
  return { replied };
}

// ---- same photo within 7 days: a small fingerprint of the picture (8 × 8 grey, 64 bits as 16 hex) ----
export function hashDistance(a, b) {
  if (!/^[0-9a-f]{16}$/.test(a || "") || !/^[0-9a-f]{16}$/.test(b || "")) return 64;
  let x = BigInt("0x" + a) ^ BigInt("0x" + b), n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}

export function registerInstagramJobs() {
  schedule("ig-tidy", { every: 300000 }, async () => tidyPosts());
  schedule("ig-refresh-keys", { dailyIST: "03:40" }, async () => refreshTokens());
  schedule("ig-closing", { every: 300000 }, async () => closingComments());
  schedule("ig-replies", { every: 600000 }, async () => replyToComments());
  onJob("ig_publish", async ({ postId }) => publishPost(postId));
}
