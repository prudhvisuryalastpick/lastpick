// Database load alert (runs inside Supabase, from the 5-minute timer; no GitHub minutes).
// Reads CPU and RAM from Supabase's own metrics and the connection count from Postgres, and e-mails the owner:
//   warning: busiest of CPU / RAM / connections at 70% or more for 30 minutes → "plan an upgrade tonight" (at most once a day)
//   urgent:  85% or more for 10 minutes → "upgrade now" (at most once every 6 hours)
// Nothing is switched off automatically: a short spike only means a few slow seconds, never a closed app.
// Automatic upgrade (Dec 2026, owner's choice): when CPU or RAM stays at 85%+ for 10 minutes, the database is moved up
// one size (Micro → Small → Medium → Large) through the Supabase Management API, at most once a day and never past
// app_settings "auto_scale".max (default Large). Needs the DB_AUTOSCALE_TOKEN secret (a Supabase access token the owner
// creates). The change pauses the app for about 2 minutes and raises the bill; it never scales back down by itself.
// Where to send: app_settings "ops_alert_email", else OPS_ALERT_EMAIL. Current size: app_settings "db_size" (e.g. "Micro").
import { one } from "./db.js";
import { log } from "./log.js";
import { sendEmail, mailProvider } from "./mail.js";
import { getSetting, setSetting } from "./settings.js";

const env = { ...process.env, ...(globalThis.__LP_ENV || {}) };
const KEY = "load_watch";
export const WARN = 70, URGENT = 85;
const WARN_FOR = 30 * 60000, URGENT_FOR = 10 * 60000;
const WARN_EVERY = 24 * 3600000, URGENT_EVERY = 6 * 3600000;
const SIZES = ["Nano", "Micro", "Small", "Medium", "Large", "XL", "2XL", "4XL", "8XL", "12XL", "16XL"];

// Prometheus text → { name: [{ labels, value }] } for the few lines we need
export function parseMetrics(text) {
  const out = {};
  for (const line of String(text).split("\n")) {
    const m = /^(node_cpu_seconds_total|node_memory_MemAvailable_bytes|node_memory_MemTotal_bytes)(\{[^}]*\})?\s+([0-9.eE+-]+)/.exec(line);
    if (!m) continue;
    (out[m[1]] ||= []).push({ labels: m[2] || "", value: Number(m[3]) });
  }
  return out;
}
export function cpuTotals(metrics) {
  let total = 0, idle = 0;
  for (const r of metrics.node_cpu_seconds_total || []) { total += r.value; if (/mode="(idle|iowait)"/.test(r.labels)) idle += r.value; }
  return { total, idle };
}
// ---- automatic upgrade ----
const VARIANT = { Micro: "ci_micro", Small: "ci_small", Medium: "ci_medium", Large: "ci_large", XL: "ci_xlarge", "2XL": "ci_2xlarge", "4XL": "ci_4xlarge" };
const SIZE_OF = Object.fromEntries(Object.entries(VARIANT).map(([k, v]) => [v, k]));
const AUTO_EVERY = 24 * 3600000;
export const AUTO_DEFAULT = { on: true, max: "Large" };
// the next size up, or null when already at the limit (pure, tested)
export function nextSize(size, max = AUTO_DEFAULT.max) {
  const i = SIZES.indexOf(size), m = SIZES.indexOf(max);
  if (i < 0 || m < 0) return null;
  const next = SIZES[Math.max(i + 1, SIZES.indexOf("Small"))]; // Nano counts as Micro: the first step is Small
  return next && SIZES.indexOf(next) <= m && VARIANT[next] ? next : null;
}
const projectRef = () => (env.SUPABASE_URL || "").replace(/^https?:\/\//, "").split(".")[0];
// returns { from, to } when the database was upgraded, { skipped } or { error } otherwise
export async function autoUpgrade(state, { fetchFn = fetch, now = Date.now() } = {}) {
  const token = env.DB_AUTOSCALE_TOKEN, ref = projectRef();
  const cfg = { ...AUTO_DEFAULT, ...((await getSetting("auto_scale", null)) || {}) };
  if (!token || !ref) return { skipped: "no token" };
  if (!cfg.on) return { skipped: "switched off" };
  if (state.autoAt && now - state.autoAt < AUTO_EVERY) return { skipped: "upgraded in the last 24 hours" };
  const api = `https://api.supabase.com/v1/projects/${ref}/billing/addons`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  try {
    const cur = await fetchFn(api, { headers, signal: AbortSignal.timeout(15000) });
    if (!cur.ok) throw new Error(`reading the size: ${cur.status}`);
    const list = await cur.json();
    const ci = (list.selected_addons || []).find((a) => a.type === "compute_instance");
    const from = SIZE_OF[ci?.variant?.id] || (await getSetting("db_size", null)) || "Micro";
    const to = nextSize(from, cfg.max);
    if (!to) return { skipped: `already at the limit (${from})` };
    state.autoAt = now; // one try a day, even if it fails
    const res = await fetchFn(api, { method: "PATCH", headers, body: JSON.stringify({ addon_type: "compute_instance", addon_variant: VARIANT[to] }), signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`upgrading: ${res.status} ${(await res.text()).slice(0, 200)}`);
    await setSetting("db_size", to, null);
    return { from, to };
  } catch (e) { return { error: e.message }; }
}

const pct = (n) => Math.max(0, Math.min(100, Math.round(n)));

async function readMetrics() {
  const url = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null; // not on Supabase (local or tests)
  const res = await fetch(`${url.replace(/\/$/, "")}/customer/v1/privileged/metrics`, {
    headers: { Authorization: "Basic " + btoa(`service_role:${key}`) }, signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`metrics ${res.status}`);
  return parseMetrics(await res.text());
}

// one reading: { cpu, ram, conns } in %, any of them null when unknown
async function reading(state) {
  const c = await one("SELECT (SELECT count(*) FROM pg_stat_activity)::int AS used, current_setting('max_connections')::int AS max");
  const r = { cpu: null, ram: null, conns: pct((c.used / c.max) * 100) };
  try {
    const m = await readMetrics();
    if (m) {
      const t = cpuTotals(m);
      const prev = state.cpuSample;
      if (prev && t.total > prev.total) r.cpu = pct((1 - (t.idle - prev.idle) / (t.total - prev.total)) * 100);
      state.cpuSample = { total: t.total, idle: t.idle };
      const avail = m.node_memory_MemAvailable_bytes?.[0]?.value, tot = m.node_memory_MemTotal_bytes?.[0]?.value;
      if (avail != null && tot) r.ram = pct((1 - avail / tot) * 100);
    }
  } catch (e) { if (!state.metricsErrAt || Date.now() - state.metricsErrAt > 24 * 3600000) { log.warn("load watch: metrics unavailable", { error: e.message }); state.metricsErrAt = Date.now(); } }
  return r;
}

// decide what to send, from the readings so far (pure, so it can be tested)
export function decide(state, r, now = Date.now()) {
  const top = Math.max(r.cpu ?? 0, r.ram ?? 0, r.conns ?? 0);
  state.over70Since = top >= WARN ? state.over70Since || now : null;
  state.over85Since = top >= URGENT ? state.over85Since || now : null;
  if (state.over85Since && now - state.over85Since >= URGENT_FOR && (!state.urgentAt || now - state.urgentAt >= URGENT_EVERY)) { state.urgentAt = now; return "urgent"; }
  if (state.over70Since && now - state.over70Since >= WARN_FOR && (!state.warnAt || now - state.warnAt >= WARN_EVERY)) { state.warnAt = now; return "warn"; }
  return null;
}

function message(level, r, size = "") {
  const next = SIZES[SIZES.indexOf(size) + 1];
  const line = `CPU ${r.cpu ?? "?"}% · RAM ${r.ram ?? "?"}% · connections ${r.conns ?? "?"}%`;
  const dash = "https://supabase.com/dashboard/project/wgdhcseugaqbbmnkgnxv/settings/compute-and-disk";
  return level === "urgent"
    ? { subject: "🔴 LastPick: database is overloaded, upgrade now",
        text: `The LastPick database has been above ${URGENT}% for over 10 minutes.\n\n${line}\n\nUsers may find the app slow. Upgrade the database to the next size${next ? ` (${next})` : ""} now: tell Claude "upgrade", or do it here (about 2 minutes of downtime; switch on Maintenance in the admin panel first):\n${dash}\n\nYou'll get this at most once every 6 hours while it lasts.` }
    : { subject: "🟡 LastPick: database is getting busy, plan an upgrade",
        text: `The LastPick database has been above ${WARN}% for over 30 minutes.\n\n${line}\n\nUsers don't notice anything yet. Plan an upgrade to the next size${next ? ` (${next})` : ""} tonight, after 11 PM (about 2 minutes of downtime):\n${dash}\n\nYou'll get this at most once a day while it lasts.` };
}

export async function watchLoad() {
  const state = (await getSetting(KEY, null)) || {};
  const r = await reading(state);
  const level = decide(state, r);
  // CPU or RAM overloaded (not just many idle connections): move up one size by itself
  const auto = level === "urgent" && Math.max(r.cpu ?? 0, r.ram ?? 0) >= URGENT ? await autoUpgrade(state) : null;
  await setSetting(KEY, { ...state, last: { ...r, at: Date.now() } }, null);
  if (auto?.to || auto?.error) {
    const to = (await getSetting("ops_alert_email", null)) || env.OPS_ALERT_EMAIL;
    const line = `CPU ${r.cpu ?? "?"}% · RAM ${r.ram ?? "?"}% · connections ${r.conns ?? "?"}%`;
    const m = auto.to
      ? { subject: `🟢 LastPick: database upgraded automatically to ${auto.to}`,
          text: `The LastPick database was above ${URGENT}% for over 10 minutes (${line}), so it was moved up from ${auto.from} to ${auto.to} automatically.\n\nThe app may have paused for about 2 minutes while it switched. Your Supabase bill now counts ${auto.to} hours from this moment (billed by the hour). It won't go back down by itself: to lower it later, change the size in Supabase → Project Settings → Compute.\n\nThe next automatic step can happen after 24 hours, up to the limit set in the admin panel.` }
      : { subject: "🔴 LastPick: automatic database upgrade failed, upgrade now",
          text: `The LastPick database has been above ${URGENT}% for over 10 minutes (${line}). The automatic upgrade did not work (${auto.error}).\n\nUpgrade it by hand in Supabase → Project Settings → Compute (about 2 minutes of downtime).` };
    if (to && mailProvider()) { try { await sendEmail(to, m.subject, m.text); } catch (e) { log.error("auto-upgrade e-mail failed", { error: e.message }); } }
    log.warn("database auto-upgrade", { ...auto, ...r });
    return r;
  }
  if (level) {
    const to = (await getSetting("ops_alert_email", null)) || env.OPS_ALERT_EMAIL;
    if (to && mailProvider()) {
      const m = message(level, r, (await getSetting("db_size", null)) || env.DB_SIZE || "");
      try { await sendEmail(to, m.subject, m.text); } catch (e) { log.error("load alert e-mail failed", { error: e.message }); }
    }
    log.warn("database load alert", { level, ...r });
  }
  return r;
}

// test e-mail: INSERT INTO jobs (type) VALUES ('load_alert_test'); in the SQL editor sends one sample alert
export async function sendTestAlert() {
  const to = (await getSetting("ops_alert_email", null)) || env.OPS_ALERT_EMAIL;
  if (!to || !mailProvider()) throw new Error("No alert e-mail address or e-mail isn't set up");
  const last = (await getSetting(KEY, null))?.last || {};
  await sendEmail(to, "✅ LastPick: test of the database load alert",
    `This is a test. Alerts for the LastPick database come to this address.\n\nLatest reading: CPU ${last.cpu ?? "?"}% · RAM ${last.ram ?? "?"}% · connections ${last.conns ?? "?"}%\n\nYou'll get a 🟡 e-mail at ${WARN}% for 30 minutes and a 🔴 e-mail at ${URGENT}% for 10 minutes.`);
}
