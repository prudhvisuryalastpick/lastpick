// App notices: the bell beside the Instagram icon (customer and partner apps, website and Android, logged in).
// Stored in app_settings "app_notices":
//   update:   { customer: { latest, at }, partner: { latest, at } }
//             latest = the newest version on the Play Store, as on the Play Console ("1.0.57", "2.0.0", "2.1.3"). Set by
//             an admin after uploading a new AAB (or by the Android workflow: POST /api/release, RELEASE_TOKEN).
//             Phones with an older build see "New version available on Play Store" in the bell until they update.
//   messages: [{ id, text, apps: ["customer", "partner"], from, until, at }]
//             messages an admin writes (Admin → Settings → App notices), shown in the bell between from and until.
import { cached, clearCache } from "./cache.js";
import { getSetting, setSetting } from "./settings.js";
import { HttpError } from "./util.js";

const KEY = "app_notices";
const APPS = ["customer", "partner"];
const MAX_MESSAGES = 20;
const bad = (m) => new HttpError(400, m, "invalid-argument");
const toMs = (v) => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : NaN);
// A version as on the Play Console: 1 to 4 numbers with dots ("1.0.57", "2.0.0", "2.1"); a leading "v" is dropped.
// Anything else → null.
export function versionOf(v) {
  const s = String(v ?? "").trim().replace(/^v/i, "");
  return /^\d{1,6}(\.\d{1,6}){0,3}$/.test(s) ? s.split(".").map(Number).join(".") : null;
}
// Compares number by number: 2.0.0 > 1.0.60 > 1.0.9; 1.0 = 1.0.0. Returns -1, 0 or 1.
export function compareVersions(a, b) {
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

export async function noticesSetting() {
  const s = (await getSetting(KEY, null)) || {};
  const u = s.update || {};
  const app = (a) => ({ latest: versionOf(u[a]?.latest), at: u[a]?.at ?? null });
  const messages = (Array.isArray(s.messages) ? s.messages : []).filter((m) => m && m.id && m.text)
    .map((m) => ({ id: String(m.id), text: String(m.text), apps: Array.isArray(m.apps) ? m.apps.filter((a) => APPS.includes(a)) : APPS, from: m.from ?? null, until: m.until ?? null, at: m.at ?? null }));
  return { update: { customer: app("customer"), partner: app("partner") }, messages };
}

// what the apps get in /api/config: the messages showing now, newest first
export function noticesState(s, now = Date.now()) {
  const messages = s.messages.filter((m) => (m.from == null || now >= m.from) && (m.until == null || now < m.until))
    .sort((a, b) => (b.at || 0) - (a.at || 0)).map((m) => ({ id: m.id, text: m.text, apps: m.apps, at: m.at }));
  return { update: s.update, messages };
}

export async function noticesNow() {
  return cached("notices", 5000, async () => noticesState(await noticesSetting()));
}

async function save(next, by) {
  await setSetting(KEY, next, by);
  clearCache("notices");
  return next;
}

// Admin → Settings → App notices.
//   { update: { customer: { latest }, partner: { latest } } }
//   { addMessage: { text, apps, from, until } }  |  { removeMessage: id }
export async function setNotices(body, by) {
  const next = await noticesSetting();
  if (body.update && typeof body.update === "object") {
    for (const a of APPS) {
      const v = body.update[a];
      if (!v || typeof v !== "object") continue;
      if ("latest" in v) {
        const n = v.latest === null || v.latest === "" ? null : versionOf(v.latest);
        if (n === null && v.latest !== null && v.latest !== "") throw bad("Latest version: type it as on the Play Console, e.g. 1.0.57 or 2.0.0");
        if (n !== next.update[a].latest) next.update[a].at = Date.now();
        next.update[a].latest = n;
      }
    }
  }
  if (body.addMessage && typeof body.addMessage === "object") {
    const m = body.addMessage;
    const text = String(m.text || "").trim().slice(0, 300);
    const apps = Array.isArray(m.apps) ? m.apps.filter((a) => APPS.includes(a)) : APPS;
    const from = toMs(m.from), until = toMs(m.until);
    if (!text) throw bad("Type the message first");
    if (!apps.length) throw bad("Pick at least one app");
    if (Number.isNaN(from) || Number.isNaN(until)) throw bad("Please pick valid times");
    if (from != null && until != null && until <= from) throw bad("\"Until\" must be after \"From\"");
    // ended messages make room first
    next.messages = next.messages.filter((x) => x.until == null || x.until > Date.now());
    if (next.messages.length >= MAX_MESSAGES) throw bad(`Up to ${MAX_MESSAGES} messages. Remove an old one first.`);
    next.messages.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, apps, from, until, at: Date.now() });
  }
  if (body.removeMessage != null) next.messages = next.messages.filter((x) => x.id !== String(body.removeMessage));
  return save(next, by);
}

// The Android workflow, right after it uploads a new AAB to the Play Store: { app: "customer" | "partner", version }.
// Only ever moves forward (a re-run of an older build changes nothing).
export async function releaseUploaded(app, version) {
  if (!APPS.includes(app)) throw bad("app must be customer or partner");
  const n = versionOf(version);
  if (!n) throw bad("version must look like 1.0.57 or 2.0.0");
  const next = await noticesSetting();
  if (next.update[app].latest != null && compareVersions(next.update[app].latest, n) >= 0) return { app, latest: next.update[app].latest, changed: false };
  next.update[app] = { ...next.update[app], latest: n, at: Date.now() };
  await save(next, null);
  return { app, latest: n, changed: true };
}
