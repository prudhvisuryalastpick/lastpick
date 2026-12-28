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
export async function itemState(source, id) {
  if (source === "rental") {
    const l = await one(`SELECT status, ends_at FROM rental_listings WHERE id = $1`, [id]);
    return !l || l.status !== "live" || (l.ends_at && new Date(l.ends_at) <= new Date()) ? { gone: true } : { live: true };
  }
  const o = await one(`SELECT o.status, o.starts_at, o.ends_at, b.status AS b_status, b.hidden_until FROM offers o JOIN businesses b ON b.id = o.owner_id WHERE o.id = $1`, [id]);
  if (!o || !["live", "scheduled"].includes(o.status) || new Date(o.ends_at) <= new Date(Date.now() + 5 * 60000) || o.b_status !== "verified") return { gone: true };
  if (o.hidden_until && new Date(o.hidden_until) > new Date()) return { gone: true }; // the shop's busy switch is on
  if (o.status === "scheduled" && o.starts_at && new Date(o.starts_at) > new Date()) return { startsAt: new Date(o.starts_at) };
  return { live: true };
}

// ---- the post text: what the customer app shows, in words (never a phone number or e-mail) ----
const IST = { timeZone: "Asia/Kolkata" };
const clock = (d) => new Date(d).toLocaleTimeString("en-US", { ...IST, hour: "numeric", minute: "2-digit", hour12: true });
const dayKey = (d) => new Date(d).toLocaleDateString("en-CA", IST);
const dateText = (d) => new Date(d).toLocaleDateString("en-IN", { ...IST, day: "numeric", month: "short" });
const minClock = (m) => clock(new Date(Date.UTC(2020, 0, 1, 0, m) - 5.5 * 3600000));
const tag = (s) => String(s || "").replace(/[^A-Za-z0-9]+/g, "");
export const handleOf = (instagram) => String(instagram || "").match(/instagram\.com\/([A-Za-z0-9._]{1,30})/i)?.[1] || String(instagram || "").match(/^@?([A-Za-z0-9._]{1,30})$/)?.[1] || "";
// "⏰ Today till 9:00 PM" · "⏰ Today from 5:00 PM till 9:00 PM" · "🔁 Every day till 4 Jan · 5:00 PM – 9:00 PM"
export function whenText(o, now = Date.now()) {
  if (o.repeatDays > 1 && o.dailyStartMin != null && o.dailyEndMin != null) {
    const last = new Date(new Date(o.endsAt).getTime() + (o.repeatDays - (o.repeatDay || 1)) * 86400000);
    return `🔁 Every day till ${dateText(last)} · ${minClock(o.dailyStartMin)} – ${minClock(o.dailyEndMin)}`;
  }
  const start = o.startsAt && new Date(o.startsAt).getTime() > now ? `from ${clock(o.startsAt)} ` : "";
  const today = dayKey(now), end = dayKey(o.endsAt), tomorrow = dayKey(now + 86400000);
  return `⏰ ${end === today ? "Today" : end === tomorrow ? "Tomorrow" : dateText(o.endsAt)} ${start}till ${clock(o.endsAt)}`;
}
export function captionFor(d) {
  const handle = handleOf(d.shop.instagram);
  const place = [d.shop.area, d.shop.city].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(", ");
  const items = (d.lines || []).slice(0, 8).map((x) => `• ${x}`);
  if ((d.lines || []).length > 8) items.push(`• +${d.lines.length - 8} more in the LastPick app`);
  const contact = d.shop.phoneHidden && handle ? `💬 Message @${handle} on Instagram` : "📲 Call this shop from the LastPick app (Play Store: LastPick)";
  const out = [
    `✨ ${d.title}${d.festival ? ` · ${d.festival} offer` : ""}`,
    `🏪 ${d.shop.name}${handle ? ` (@${handle})` : ""} · Verified partner${d.shop.rating ? ` · ★ ${d.shop.rating.avg}` : ""}`,
    ...(place ? [`📍 ${place}`] : []),
    ...(d.when ? [d.when] : []),
    ...(items.length ? ["", ...items] : []),
    "", contact,
    "", ["#LastPick", d.shop.city ? `#${tag(d.shop.city)}` : "", d.categoryLabel ? `#${tag(d.categoryLabel)}Offers` : "", "#LocalOffers", "#SupportLocal"].filter(Boolean).join(" "),
  ];
  return out.join("\n").slice(0, 2200);
}

// ---- publishing ----
async function setPost(id, fields) {
  const keys = Object.keys(fields);
  await q(`UPDATE ig_posts SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} WHERE id = $1`, [id, ...keys.map((k) => fields[k])]);
}
export const dropSlides = async (refs) => { for (const r of refs || []) if (r) await deleteFile(r).catch(() => {}); };

export async function publishPost(postId) {
  const p = await one(`SELECT x.*, g.ig_user_id, g.token_enc, g.active AS page_active FROM ig_posts x JOIN ig_pages g ON g.id = x.page_id WHERE x.id = $1`, [postId]);
  if (!p || !["queued", "posting"].includes(p.status)) return { skipped: true };
  if (!p.page_active || !p.ig_user_id || !p.token_enc) { await setPost(p.id, { status: "failed", error: "The Instagram page is switched off or not connected" }); return { failed: true }; }
  const token = openToken(p.token_enc);
  try {
    if (!p.container_id) {
      // the offer must still be showing; a repeat or scheduled offer is posted when it goes live
      const st = await itemState(p.source, p.item_id);
      if (st.gone) { await setPost(p.id, { status: "expired", slide_refs: [], error: "The offer ended or was hidden before it was posted" }); await dropSlides(p.slide_refs); return { expired: true }; }
      if (st.startsAt) { await enqueue("ig_publish", { postId }, { delaySec: Math.ceil((st.startsAt - Date.now()) / 1000) + 60 }); return { waiting: "starts later" }; }
      const used = await one(`SELECT count(*)::int AS n FROM ig_posts WHERE page_id = $1 AND posted_at > now() - interval '24 hours'`, [p.page_id]);
      if (used.n >= IG_DAILY_MAX) { await setPost(p.id, { status: "failed", slide_refs: [], error: "This page reached Instagram's limit of 100 posts in 24 hours" }); await dropSlides(p.slide_refs); return { failed: true }; }
      let c;
      if (p.kind === "reel") {
        c = await igCall("POST", `/${p.ig_user_id}/media`, { media_type: "REELS", video_url: mediaLink(p.video_ref), cover_url: mediaLink(p.slide_refs[0]), caption: p.caption, share_to_feed: "true" }, token);
      } else if (p.slide_refs.length > 1) {
        const kids = [];
        for (const ref of p.slide_refs.slice(0, IG_SLIDES_MAX)) kids.push((await igCall("POST", `/${p.ig_user_id}/media`, { image_url: mediaLink(ref), is_carousel_item: "true" }, token)).id);
        c = await igCall("POST", `/${p.ig_user_id}/media`, { media_type: "CAROUSEL", children: kids.join(","), caption: p.caption }, token);
      } else {
        c = await igCall("POST", `/${p.ig_user_id}/media`, { image_url: mediaLink(p.slide_refs[0]), caption: p.caption }, token);
      }
      await setPost(p.id, { container_id: c.id, status: "posting", tries: 0 });
      p.container_id = c.id; p.tries = 0;
    }
    // pictures are usually ready at once; reels take a while to process
    const st = await igCall("GET", `/${p.container_id}`, { fields: "status_code,status" }, token);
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
  const rows = await many(`SELECT id, source, item_id, status, slide_refs, created_at FROM ig_posts WHERE status IN ('uploading', 'waiting')`);
  let expired = 0;
  for (const r of rows) {
    const stale = r.status === "uploading" && new Date(r.created_at) < new Date(Date.now() - 2 * 3600000);
    if (!stale && !(await itemState(r.source, r.item_id)).gone) continue;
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

export function registerInstagramJobs() {
  schedule("ig-tidy", { every: 300000 }, async () => tidyPosts());
  schedule("ig-refresh-keys", { dailyIST: "03:40" }, async () => refreshTokens());
  onJob("ig_publish", async ({ postId }) => publishPost(postId));
}
