// Files a person uploaded (shop photo, rental photos and videos, support ticket photos) live in R2 with only a
// reference in the database. When an account is deleted, the rows go with it (cascade), so the files are deleted
// here first. A nightly pass also removes files whose account, listing or ticket no longer exists.
import { many } from "./db.js";
import { deleteFile, listKeys } from "./storage.js";

const refOf = (key) => (key.startsWith("db:") || key.startsWith("r2:") ? key : "r2:" + key);

export async function deleteUserFiles(uid) {
  const refs = [
    ...(await many("SELECT data AS ref FROM user_photos WHERE user_id = $1 AND data IS NOT NULL", [uid])).map((r) => r.ref),
    ...(await many("SELECT m.key AS ref FROM rental_media m JOIN rental_listings l ON l.id = m.listing_id WHERE l.owner_id = $1", [uid])).map((r) => refOf(r.ref)),
    ...(await many(`SELECT unnest(m.photos) AS ref FROM support_messages m JOIN support_tickets t ON t.id = m.ticket_id WHERE t.user_id = $1`, [uid])).map((r) => r.ref),
  ];
  let deleted = 0;
  for (const ref of refs) { try { await deleteFile(ref); deleted++; } catch { /* a missing file is fine */ } }
  return deleted;
}

// shops/<user id>/…, rentals/<listing id>/…, tickets/<ticket id>/…: delete files whose owner row is gone
const GROUPS = [
  { prefix: "shops/", table: "users" },
  { prefix: "rentals/", table: "rental_listings" },
  { prefix: "tickets/", table: "support_tickets" },
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function cleanOrphanFiles({ maxPages = 20 } = {}) {
  const result = { checked: 0, deleted: 0 };
  for (const g of GROUPS) {
    let token = "", pages = 0;
    do {
      const { keys, next } = await listKeys(g.prefix, token);
      token = next; pages++;
      result.checked += keys.length;
      const ids = [...new Set(keys.map((k) => k.slice(g.prefix.length).split("/")[0]).filter((id) => UUID.test(id)))];
      if (!ids.length) continue;
      const alive = new Set((await many(`SELECT id::text FROM ${g.table} WHERE id = ANY($1::uuid[])`, [ids])).map((r) => r.id));
      for (const k of keys) {
        const id = k.slice(g.prefix.length).split("/")[0];
        if (UUID.test(id) && !alive.has(id)) { try { await deleteFile("r2:" + k); result.deleted++; } catch { /* retried next night */ } }
      }
    } while (token && pages < maxPages);
  }
  return result;
}
