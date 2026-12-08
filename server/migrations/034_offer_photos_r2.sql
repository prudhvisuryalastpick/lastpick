-- Item photos for Fashion, Home appliances and Local ads: each item of an offer may have one photo, kept as two small
-- files in R2 (card ~480 px, full ~900 px). The item holds the two references (items[].ph = { c, f }); the offer keeps
-- its first item's photo too (photo_thumb / photo_ref) for the offer card. History keeps the references for 7 days
-- (item_photos = [{ n, c, f }]) so "Post again" can reuse them, then the files are deleted.
ALTER TABLE offers ADD COLUMN IF NOT EXISTS photo_ref text;
ALTER TABLE offer_archive ADD COLUMN IF NOT EXISTS item_photos jsonb;
