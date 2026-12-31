// Background jobs and scheduled upkeep.
import { many, q, tx } from "./db.js";
import { onJob, schedule } from "./queue.js";
import { recomputeRating } from "./routes/reviews.js";
import { ALWAYS_ON_DAYS, ALWAYS_ON_REMIND_DAYS, ALWAYS_OPEN, RETENTION, isNight } from "./util.js";
import { expireRentals } from "./routes/rentals.js";
import { deleteHistoryFiles, moveOldHistory } from "./history.js";
import { sendTestAlert, watchLoad } from "./loadwatch.js";
import { clearCache } from "./cache.js";
import { PLAN_END_SQL } from "./plans.js";
import { cleanOrphanFiles, deleteUserFiles, offerPhotoInUse } from "./userfiles.js";
import { deleteFile } from "./storage.js";
import { sendEmail } from "./mail.js";
import { getSetting } from "./settings.js";

// A repeating offer (up to 7 days, one post) whose day has ended goes on to its next day: scheduled, back live at its
// daily start time ("start-scheduled" job), ending at the same time. The partner's "End now" ends it for good.
// Dec 2026: salons are closed on Tuesday, so a salon's repeat offer skips Tuesday (Monday → Wednesday; the day isn't counted)
const NEXT_DAY = `(interval '1 day' * CASE WHEN category = 'beauty'
    AND extract(isodow FROM date_trunc('day', ends_at AT TIME ZONE 'Asia/Kolkata') + interval '1 day') = 2 THEN 2 ELSE 1 END)`;
export const ROLL_REPEATS_SQL = `UPDATE offers SET status = 'scheduled', repeat_left = repeat_left - 1, repeat_day = repeat_day + 1,
         starts_at = ((date_trunc('day', ends_at AT TIME ZONE 'Asia/Kolkata') + ${NEXT_DAY} + make_interval(mins => daily_start_min)) AT TIME ZONE 'Asia/Kolkata'),
         ends_at   = ((date_trunc('day', ends_at AT TIME ZONE 'Asia/Kolkata') + ${NEXT_DAY} + make_interval(mins => daily_end_min)) AT TIME ZONE 'Asia/Kolkata')
       WHERE status = 'live' AND ends_at <= now() AND repeat_left > 0 AND daily_start_min IS NOT NULL AND daily_end_min IS NOT NULL`;
export async function rollRepeats(c = { query: q }) {
  return (await c.query(ROLL_REPEATS_SQL)).rowCount;
}

// Ended offers leave the live offers table at once: they are copied to offer_archive (the partner's History, with
// views and lead counts) and deleted. Customers never see old offers; leads keep their own copy of the offer title.
export async function archiveEnded() {
  return tx(async (c) => {
    await rollRepeats(c);
    const r = await c.query(
      `WITH old AS (DELETE FROM offers o WHERE o.ends_at <= now() OR o.status NOT IN ('live', 'scheduled') RETURNING o.*)
       INSERT INTO offer_archive (id, owner_id, business_name, city, state, city_key, title, category, emoji, orig_price, price, views, leads, status, created_at, ends_at, items, item_photos, repeat_day, repeat_days, daily_start_min, daily_end_min, always_on)
       SELECT old.id, old.owner_id, b.name, b.city, b.state, b.city_key, old.title, old.category, old.emoji, old.orig_price, old.price, old.views,
              (SELECT count(*) FROM leads l WHERE l.offer_id = old.id), old.status, old.created_at, least(old.ends_at, now()),
              coalesce((SELECT string_agg(CASE WHEN i ? 'a' THEN (i->>'n') || ' ' || (i->>'a') || '>' || (i->>'p') ELSE (i->>'n') || ' (photo)' END, '; ') FROM jsonb_array_elements(old.items) i), ''),
              (SELECT jsonb_agg(jsonb_build_object('n', i->>'n', 'c', i->'ph'->>'c', 'f', i->'ph'->>'f')) FROM jsonb_array_elements(old.items) i WHERE i ? 'ph'),
              old.repeat_day, old.repeat_days, old.daily_start_min, old.daily_end_min, old.always_on
       FROM old JOIN businesses b ON b.id = old.owner_id
       ON CONFLICT (id) DO NOTHING`);
    return r.rowCount;
  });
}

// Offer photos are kept 7 days after the offer ends (so "Post again" can reuse them), then deleted. A file is only
// deleted when no live offer and no archive row from the last 7 days still uses it (a re-posted offer shares the files).
export const OFFER_PHOTO_DAYS = 7;
export async function dropOldOfferPhotos() {
  const ago = "now() - make_interval(days => $1)";
  const old = await many(
    `SELECT DISTINCT unnest(ARRAY[x->>'c', x->>'f']) AS ref FROM offer_archive a, jsonb_array_elements(a.item_photos) x
     WHERE a.item_photos IS NOT NULL AND a.ends_at < ${ago}`, [OFFER_PHOTO_DAYS]);
  await q(`UPDATE offer_archive SET item_photos = NULL WHERE item_photos IS NOT NULL AND ends_at < ${ago}`, [OFFER_PHOTO_DAYS]);
  let deleted = 0;
  for (const { ref } of old) {
    if (!ref || (await offerPhotoInUse(ref))) continue;
    await deleteFile(ref).catch(() => {});
    deleted++;
  }
  return { photosDeleted: deleted };
}

// Offers with no end time (Dec 2026): after ALWAYS_ON_REMIND_DAYS the shop is asked once, by e-mail and in My offers,
// whether the offer is still on. A yes (My offers → Still on) keeps it ALWAYS_ON_DAYS more; no answer: it ends then.
export async function stillOnReminders() {
  const rows = await many(`UPDATE offers o SET reminded_at = now() FROM users u
      WHERE u.id = o.owner_id AND o.always_on AND o.status = 'live' AND o.reminded_at IS NULL
        AND o.confirmed_at < now() - make_interval(days => $1)
      RETURNING o.id, o.title, o.ends_at, u.email, u.name`, [ALWAYS_ON_REMIND_DAYS]);
  let mailed = 0;
  for (const r of rows) {
    if (!r.email) continue;
    const until = new Date(r.ends_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
    await sendEmail(r.email, `Is your offer "${r.title}" still on?`,
      `Hello${r.name ? " " + r.name : ""},\n\nYour LastPick offer "${r.title}" has been live for ${ALWAYS_ON_REMIND_DAYS} days with no end time. ` +
      `If it's still on, open My offers in the LastPick Partner app and tap "Still on" to keep it for ${ALWAYS_ON_DAYS} more days. ` +
      `If you don't, it ends by itself on ${until}.\n\nLastPick`).then(() => mailed++, () => {});
  }
  return { asked: rows.length, mailed };
}

export function registerJobs() {
  // Every 5 minutes: database load (CPU, RAM, connections); e-mails the owner at 70% for 30 min or 85% for 10 min.
  schedule("load-watch", { every: 300000 }, async () => watchLoad());
  // Every 5 minutes: scheduled offers whose start time has come go live (those already past their end just end)
  schedule("start-scheduled", { every: 300000 }, async () => {
    const ended = await q("UPDATE offers SET status = 'ended' WHERE status = 'scheduled' AND ends_at <= now()");
    // created_at = now() puts it at the top of the feed again (a repeat day doesn't use a post: only repeat_day 1 counts)
    const live = await q("UPDATE offers SET status = 'live', created_at = now() WHERE status = 'scheduled' AND starts_at <= now()");
    if (live.rowCount) clearCache("feed:");
    return { live: live.rowCount, ended: ended.rowCount };
  });
  onJob("load_alert_test", async () => sendTestAlert());
  // test one e-mail sender on its own, e.g. the backup:
  // INSERT INTO jobs (type, payload) VALUES ('mail_test', '{"provider":"zeptomail"}');  (goes to the ops alert e-mail)
  onJob("mail_test", async ({ provider = "zeptomail", to } = {}) => {
    const dest = to || (await getSetting("ops_alert_email", null)) || process.env.OPS_ALERT_EMAIL;
    if (!dest) throw new Error("no address to send the test to");
    await sendEmail(dest, `✅ LastPick: test e-mail through ${provider}`,
      `This test e-mail was sent through ${provider} only. If you're reading it, ${provider} works for LastPick's e-mails.`, { only: provider, delays: [] });
    return { sent: provider, to: dest };
  });

  // Removes everything left of a deleted account (its login already stopped working).
  // one e-mail of an "E-mail all partners" send (Admin → Settings); a partner who deleted the account is skipped
  onJob("partner_email", async ({ uid, subject, message }) => {
    const u = (await many("SELECT name, email FROM users WHERE id = $1 AND email IS NOT NULL AND email <> ''", [uid]))[0];
    if (!u) return;
    const hi = (u.name || "").split(" ")[0] || "there";
    await sendEmail(u.email, subject, `Hi ${hi},\n\n${message}\n\nQuestions? Just reply to this e-mail or write to support@lastpick.in.\n\nTeam LastPick\nToday's deals near you`);
  });
  onJob("purge_user", async ({ uid }) => {
    const reviewed = await many("SELECT DISTINCT business_id FROM reviews WHERE customer_id = $1", [uid]);
    await deleteHistoryFiles(uid); // compressed history files in R2 (the rows go with the account)
    await deleteUserFiles(uid);    // shop photo, rental photos and videos, support ticket photos in R2
    await q("DELETE FROM users WHERE id = $1", [uid]); // cascades: business, offers, photos, leads, contacts, reviews, plans
    await q("DELETE FROM rate_limits WHERE key = $1", [uid]);
    for (const r of reviewed) await recomputeRating(r.business_id);
  });

  // Hourly: plans whose paid period ended are marked expired.
  schedule("expire-plans", { every: 3600000 }, async () => {
    const r = await q("UPDATE subscriptions SET status = 'expired', updated_at = now() WHERE status IN ('active', 'cancelled') AND current_period_end < now()");
    return { expired: r.rowCount };
  });

  // Every 5 minutes: close offers whose time is up, even if the partner forgets, and wipe them from the live list.
  // After 11 PM (India time) every offer except hotels and local ads (24x7) is closed, whatever end time it had.
  schedule("close-offers", { every: 300000 }, async () => {
    // local ads follow their plan: a top-up extends the live ad, an ended plan ends it
    await q(`UPDATE offers o SET ends_at = greatest(coalesce(${PLAN_END_SQL("b")}, now()), now())
             FROM businesses b WHERE b.id = o.owner_id AND o.category = 'ads' AND o.status = 'live' AND 'plan-ad' = ANY(o.flags)
               AND o.ends_at > now() AND o.ends_at IS DISTINCT FROM coalesce(${PLAN_END_SQL("b")}, now())`);
    const repeated = await rollRepeats(); // repeating offers go on to their next day first
    const timeUp = await q("UPDATE offers SET status = 'ended' WHERE status = 'live' AND ends_at <= now()");
    // the closing hour comes from BUSINESS_HOURS (11 PM to 4 AM by default), same rule as the rest of the app
    const night = isNight() ? await q(`UPDATE offers SET status = 'ended', ends_at = least(ends_at, now())
                           WHERE status = 'live' AND NOT (category = ANY($1::text[]))`, [ALWAYS_OPEN]) : { rowCount: 0 };
    return { repeated, timeUp: timeUp.rowCount, closedAt11pm: night.rowCount, archived: await archiveEnded() };
  });

  schedule("still-on-reminders", { every: 3600000 }, () => stillOnReminders());

  // Every 10 minutes: full photos of offers that just ended are deleted (thumbnails stay until the offer is archived).
  // tickets answered by the team with no reply for 3 days close themselves (the customer can still reply to reopen)
  schedule("close-quiet-tickets", { every: 3600000 }, async () => {
    await q(`UPDATE support_tickets SET status = 'closed', resolved_by = 'auto', resolved_at = now()
             WHERE status = 'answered' AND updated_at < now() - interval '3 days'`);
  });

  // rentals: end listings whose days ran out; delete their photos and video 7 days after they ended
  schedule("expire-rentals", { every: 600000 }, async () => { await expireRentals(); });

  // offer photos: kept 7 days after the offer ended (for "Post again"), then deleted from R2
  schedule("drop-ended-photos", { every: 600000 }, async () => {
    await q("DELETE FROM offer_photos p USING offers o WHERE p.offer_id = o.id AND (o.ends_at < now() OR o.status NOT IN ('live', 'scheduled'))"); // old in-database photos
    return dropOldOfferPhotos();
  });

  // Nightly, 02:30 India time: archive anything left over, move partner history older than 7 days to R2, then
  // delete old activity (DPDP retention). The 365-day delete below only catches records that couldn't be moved.
  schedule("nightly-cleanup", { dailyIST: "02:30" }, async () => {
    const archived = await archiveEnded();
    const del = async (sql, days) => (await q(sql, [days])).rowCount;
    const ago = "now() - make_interval(days => $1)";
    // partner records older than 7 days: compressed into monthly files in R2, then removed here (history.js)
    const history = await moveOldHistory().catch((e) => ({ failed: 1, lastError: e.message }));
    // files in R2 whose account, listing or ticket no longer exists (e.g. deleted before this clean-up existed)
    const orphans = await cleanOrphanFiles().catch((e) => ({ failed: 1, lastError: e.message }));
    return {
      archived, history, orphans,
      archiveDeleted: await del(`DELETE FROM offer_archive WHERE ends_at < ${ago}`, RETENTION.archiveDays),
      leadsDeleted: await del(`DELETE FROM leads WHERE created_at < ${ago}`, RETENTION.leadsDays),
      contactsDeleted: await del(`DELETE FROM customer_contacts WHERE at < ${ago}`, RETENTION.contactsDays),
      reportsDeleted: await del(`DELETE FROM reports WHERE status <> 'open' AND created_at < ${ago}`, RETENTION.reportsDays),
      auditDeleted: await del(`DELETE FROM audit_log WHERE at < ${ago}`, RETENTION.auditDays),
      consentDeleted: await del(`DELETE FROM consent_log c WHERE at < ${ago} AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = c.user_id)`, RETENTION.auditDays),
      deletedAccountsDeleted: await del(`DELETE FROM deleted_accounts WHERE deleted_at < ${ago}`, RETENTION.auditDays),
      grievancesDeleted: await del(`DELETE FROM grievances WHERE status IN ('resolved', 'rejected') AND updated_at < ${ago}`, RETENTION.closedGrievanceDays),
      ratesDeleted: await del(`DELETE FROM rate_limits WHERE window_start < ${ago}`, 2),
      jobsDeleted: await del(`DELETE FROM jobs WHERE done_at < ${ago}`, 14),
    };
  });
}
