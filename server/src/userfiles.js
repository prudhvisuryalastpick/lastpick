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
    // My photos (Dec 2026)
    ...(await many("SELECT unnest(ARRAY[card_ref, full_ref]) AS ref FROM partner_media WHERE owner_id = $1", [uid])).map((r) => r.ref),
    // offer photos and videos (live offers and the last 7 days of history)
    ...(await many(`SELECT unnest(ARRAY[i->'ph'->>'c', i->'ph'->>'f', i->'vd'->>'u']) AS ref FROM offers o, jsonb_array_elements(o.items) i WHERE o.owner_id = $1 AND i ? 'ph'
                    UNION SELECT unnest(ARRAY[x->>'c', x->>'f']) FROM offer_archive a, jsonb_array_elements(a.item_photos) x WHERE a.owner_id = $1 AND a.item_photos IS NOT NULL`, [uid])).map((r) => r.ref).filter(Boolean),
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
  { prefix: "offers/", table: "users" },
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
  result.unusedOfferPhotos = await cleanUnusedOfferPhotos({ maxPages });
  return result;
}

// Offer photos picked in the post form but never posted (or whose offer is gone): deleted after a day.
// Keys look like offers/<user id>/card-<base36 time>-<random>.webp
export async function cleanUnusedOfferPhotos({ maxPages = 20 } = {}) {
  let token = "", pages = 0, deleted = 0;
  const dayAgo = Date.now() - 86400000;
  do {
    const { keys, next } = await listKeys("offers/", token);
    token = next; pages++;
    const old = keys.filter((k) => { const t = parseInt(k.split("/").pop().split("-")[1] || "", 36); return t > 0 && t < dayAgo; });
    if (!old.length) continue;
    for (const k of old) {
      const ref = "r2:" + k;
      if (await offerPhotoInUse(ref)) continue;
      try { await deleteFile(ref); deleted++; } catch { /* next night */ }
    }
  } while (token && pages < maxPages);
  return deleted;
}

// is a photo (or video) file still used by a live offer, History from the last 7 days, or My photos?
// (a re-posted offer shares the files; a photo saved in My photos stays until the partner deletes it)
export async function offerPhotoInUse(ref) {
  const r = await many(
    `SELECT 1 FROM offers o WHERE o.photo_thumb = $1 OR o.photo_ref = $1
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(o.items) i WHERE i->'ph'->>'c' = $1 OR i->'ph'->>'f' = $1 OR i->'vd'->>'u' = $1)
     UNION ALL SELECT 1 FROM partner_media m WHERE m.card_ref = $1 OR m.full_ref = $1
     UNION ALL SELECT 1 FROM offer_archive a WHERE a.item_photos IS NOT NULL
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(a.item_photos) x WHERE x->>'c' = $1 OR x->>'f' = $1) LIMIT 1`, [ref]);
  return r.length > 0;
}

