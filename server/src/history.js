// Partner history: the database keeps only the last 30 days of one-line offer records (offer_archive).
// Every night, records older than that are added to a compressed file per partner per month in R2
// (history/<partner id>/<YYYY-MM>.csv.gz, Infrequent Access set by the bucket's lifecycle rule) and deleted from
// the database. partner_months keeps the monthly totals (offers, views, calls) and where the file is.
// Safe order: write the file, check it, and only then delete the rows. If anything fails, nothing is deleted.
// Files older than 12 months are deleted (the privacy page promises 1 year).
import { Buffer } from "node:buffer";
import { gunzipSync, gzipSync } from "node:zlib";
import { many, one, q, tx } from "./db.js";
import { log } from "./log.js";
import { getSetting, setSetting } from "./settings.js";
import { deleteFile, readFile, saveFile, storedSize } from "./storage.js";

export const HISTORY_DB_DAYS = 30;
export const HISTORY_FILE_MONTHS = 12;
const HEADER = "Date,Shop,Category,Offer,Items (actual>offer),Views,Calls,Status";
const MONTH_SQL = "to_char(ends_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM')";

const cell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const line = (r) => [new Date(r.ends_at).toISOString().slice(0, 10), r.business_name, r.category, r.title, r.items, r.views, r.leads, r.status].map(cell).join(",");
const monthsAgo = (n, now = new Date()) => {
  const d = new Date(now.getTime() + 5.5 * 3600000); // India time
  const m = d.getUTCFullYear() * 12 + d.getUTCMonth() - n;
  return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`;
};

async function readLines(fileKey) {
  if (!fileKey) return [];
  const bytes = await readFile(fileKey);
  if (!bytes) throw new Error(`history file missing: ${fileKey}`); // never overwrite a file we couldn't read
  return gunzipSync(bytes).toString("utf8").split("\n").slice(1).filter(Boolean);
}

// Move one partner's records of one month (older than 30 days) into its file.
async function moveGroup(ownerId, month, cutoff) {
  const rows = await many(
    `SELECT id, business_name, category, title, items, views, leads, status, ends_at FROM offer_archive
     WHERE owner_id = $1 AND ${MONTH_SQL} = $2 AND ends_at < $3 ORDER BY ends_at`, [ownerId, month, cutoff]);
  if (!rows.length) return 0;
  const cur = await one("SELECT file_key FROM partner_months WHERE owner_id = $1 AND month = $2", [ownerId, month]);
  const lines = [...(await readLines(cur?.file_key)), ...rows.map(line)];
  const gz = gzipSync(Buffer.from([HEADER, ...lines].join("\n") + "\n", "utf8"));
  const ref = await saveFile(`history/${ownerId}/${month}.csv.gz`, "data:application/gzip;base64," + gz.toString("base64"));
  if ((await storedSize(ref)) !== gz.length) throw new Error(`history file check failed: ${ref}`);
  await tx(async (c) => {
    await c.query(
      `INSERT INTO partner_months (owner_id, month, offers, views, leads, file_key, bytes, moved_at) VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       ON CONFLICT (owner_id, month) DO UPDATE SET offers = partner_months.offers + EXCLUDED.offers, views = partner_months.views + EXCLUDED.views,
         leads = partner_months.leads + EXCLUDED.leads, file_key = EXCLUDED.file_key, bytes = EXCLUDED.bytes, moved_at = now()`,
      [ownerId, month, rows.length, rows.reduce((s, r) => s + (r.views || 0), 0), rows.reduce((s, r) => s + (r.leads || 0), 0), ref, gz.length]);
    await c.query("DELETE FROM offer_archive WHERE id = ANY($1::uuid[])", [rows.map((r) => r.id)]);
  });
  return rows.length;
}

// Nightly: move records older than 30 days, then delete files older than 12 months. Result kept for the admin panel.
export async function moveOldHistory(now = new Date()) {
  const cutoff = new Date(now.getTime() - HISTORY_DB_DAYS * 86400000);
  const groups = await many(`SELECT DISTINCT owner_id, ${MONTH_SQL} AS month FROM offer_archive WHERE ends_at < $1 LIMIT 2000`, [cutoff]);
  let moved = 0, failed = 0, lastError = null;
  for (const g of groups) {
    try { moved += await moveGroup(g.owner_id, g.month, cutoff); }
    catch (e) { failed++; lastError = e.message; log.error("history move failed", { owner: g.owner_id, month: g.month, error: e.message }); }
  }
  let filesDeleted = 0;
  const old = await many("SELECT owner_id, month, file_key FROM partner_months WHERE month < $1 AND file_key IS NOT NULL LIMIT 2000", [monthsAgo(HISTORY_FILE_MONTHS, now)]);
  for (const f of old) {
    try { await deleteFile(f.file_key); await q("UPDATE partner_months SET file_key = NULL, bytes = 0 WHERE owner_id = $1 AND month = $2", [f.owner_id, f.month]); filesDeleted++; }
    catch (e) { failed++; lastError = e.message; }
  }
  const result = { at: Date.now(), groups: groups.length, moved, filesDeleted, failed, lastError };
  await setSetting("history_move", result, null);
  return result;
}

// A partner's older history (months before the last 30 days) as one CSV file Excel opens.
export async function olderHistoryCsv(ownerId, months) {
  const n = Math.min(12, Math.max(1, Number(months) || 1));
  const list = await many("SELECT month, file_key FROM partner_months WHERE owner_id = $1 AND month >= $2 AND file_key IS NOT NULL ORDER BY month DESC",
    [ownerId, monthsAgo(n)]);
  const lines = [];
  for (const m of list) lines.push(...(await readLines(m.file_key)).reverse());
  return { months: list.map((m) => m.month), rows: lines.length, csv: "﻿" + [HEADER, ...lines].join("\r\n") + "\r\n" };
}

// Totals from moved months, added to what's still in offer_archive (partner stats and admin counts).
export const movedTotals = (ownerId) => one("SELECT coalesce(sum(offers), 0)::int AS offers, coalesce(sum(views), 0)::int AS views, coalesce(sum(leads), 0)::int AS leads FROM partner_months WHERE owner_id = $1", [ownerId]);

// For Admin → Settings: how big the database is, what's in R2, and the last move.
export async function storageStats() {
  const [db, live, arch, files] = await Promise.all([
    one("SELECT pg_database_size(current_database())::bigint AS bytes"),
    one("SELECT count(*)::int AS n FROM offers"),
    one("SELECT count(*)::int AS n FROM offer_archive"),
    one("SELECT count(*) FILTER (WHERE file_key IS NOT NULL)::int AS files, coalesce(sum(bytes), 0)::bigint AS bytes, coalesce(sum(offers), 0)::int AS rows FROM partner_months"),
  ]);
  return {
    dbBytes: Number(db.bytes), liveOffers: live.n, recentRecords: arch.n,
    archiveFiles: files.files, archiveBytes: Number(files.bytes), archivedRecords: files.rows,
    lastMove: await getSetting("history_move", null), dbDays: HISTORY_DB_DAYS, fileMonths: HISTORY_FILE_MONTHS,
  };
}

// When an account is deleted, its history files go too (the rows go with the account).
export async function deleteHistoryFiles(ownerId) {
  for (const f of await many("SELECT file_key FROM partner_months WHERE owner_id = $1 AND file_key IS NOT NULL", [ownerId])) await deleteFile(f.file_key).catch(() => {});
}
