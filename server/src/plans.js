// Plans: customers need a Customer Pass to see businesses' numbers, and businesses need Business Pro to post.
// Free launch mode (admin switch, app_settings "free_mode"): while on, every customer can see numbers and every
// VERIFIED business can post, with no payment. Off by default; switched off again when live payments start.
import { CUSTOMER_PASS } from "./config.js";
import { one } from "./db.js";
import { getSetting, setSetting } from "./settings.js";

// Customers use LastPick for free unless the admin switches the Customer Pass on (Admin → Settings → Customer plan;
// app_settings "customer_pass"). The CUSTOMER_PASS=on server setting is only the starting value.
export async function customerPassOn() { return (await getSetting("customer_pass", CUSTOMER_PASS)) === true; }
export async function customersFree() { return !(await customerPassOn()); }

export async function freeMode() { return (await getSetting("free_mode", false)) === true; }
export async function setFreeMode(on, by) { await setSetting("free_mode", !!on, by); }

export const subActive = (s) => !!s && ["active", "cancelled"].includes(s.status) && s.current_period_end && new Date(s.current_period_end) > new Date();

// SQL: is this business's Business Pro (free month or paid plan) active? $free is the freeMode flag.
// (a shop the LastPick team added itself, Admin → Add shop, Dec 2026, needs no plan: added_by is set)
export const OWNER_ACTIVE_SQL = (b, free) => `(${free} OR ${b}.added_by IS NOT NULL OR ${b}.trial_ends_at > now() OR EXISTS (
  SELECT 1 FROM subscriptions s WHERE s.user_id = ${b}.id AND s.plan = 'owner'
  AND s.status IN ('active', 'cancelled') AND s.current_period_end > now()))`;

// Is this user's plan active? (trial_ends_at is only set when an admin gives someone extra days by hand.)
export async function planActive(uid, plan) {
  if (plan === "customer" && (await customersFree())) return true;
  if (await freeMode()) {
    if (plan === "customer") return true;
    const b = await one("SELECT status FROM businesses WHERE id = $1", [uid]);
    return b?.status === "verified";
  }
  const r = plan === "customer"
    ? await one(`SELECT (u.trial_ends_at > now()) AS trial, s.status, s.current_period_end FROM users u
                 LEFT JOIN subscriptions s ON s.user_id = u.id AND s.plan = 'customer' WHERE u.id = $1`, [uid])
    : await one(`SELECT (b.status = 'verified' AND b.trial_ends_at > now()) AS trial, s.status, s.current_period_end FROM businesses b
                 LEFT JOIN subscriptions s ON s.user_id = b.id AND s.plan = 'owner' WHERE b.id = $1`, [uid]);
  return !!r && (r.trial || subActive(r));
}

// Local ads: one ad runs for the whole plan. The plan window is the paid pack (subscription) and/or free days an
// admin gave; free launch mode does not count for local ads. Returns { start, end } as Dates, or null.
export async function ownerPlanWindow(uid) {
  const r = await one(`SELECT b.status, b.trial_ends_at, coalesce(b.trial_started_at, b.created_at) AS trial_start,
      s.status AS sstatus, s.current_period_end, coalesce(s.period_start, s.updated_at) AS period_start
    FROM businesses b LEFT JOIN subscriptions s ON s.user_id = b.id AND s.plan = 'owner' WHERE b.id = $1`, [uid]);
  if (!r) return null;
  const now = new Date();
  const sub = ["active", "cancelled"].includes(r.sstatus) && r.current_period_end && new Date(r.current_period_end) > now;
  const trial = r.status === "verified" && r.trial_ends_at && new Date(r.trial_ends_at) > now;
  if (!sub && !trial) return null;
  const ends = [sub && new Date(r.current_period_end), trial && new Date(r.trial_ends_at)].filter(Boolean);
  const starts = [sub && new Date(r.period_start), trial && new Date(r.trial_start)].filter(Boolean);
  return { start: new Date(Math.min(...starts)), end: new Date(Math.max(...ends)) };
}
// SQL: the end of a business's plan (paid pack or admin free days), NULL when none is running
export const PLAN_END_SQL = (b) => `GREATEST(
  (SELECT s.current_period_end FROM subscriptions s WHERE s.user_id = ${b}.id AND s.plan = 'owner' AND s.status IN ('active', 'cancelled') AND s.current_period_end > now()),
  CASE WHEN ${b}.status = 'verified' AND ${b}.trial_ends_at > now() THEN ${b}.trial_ends_at END)`;
