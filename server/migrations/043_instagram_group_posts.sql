-- Instagram district pages, part 3 (Dec 2026): one Instagram post can carry several of a shop's offers.
-- The partner picks them in My offers ("Post on Instagram"); only offers with the same timing go together, so the
-- post has one date and time. Still one post a day per shop. items: the offers in the post, in order:
--   [{ "id", "title", "category", "lines": [...], "at": [slide numbers], "video": bool, "photoRef", "photoHash",
--      "sig", "dropped": reason | null, "closing": ended | stopped | removed | null }]
-- meta: what the post text is made from (shop, when), so it can be written again when the team drops one offer.
-- children: the carousel's pictures and videos at Instagram (videos are checked until Instagram has processed them).
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS items jsonb NOT NULL DEFAULT '[]';
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS meta jsonb;
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS children text[];
CREATE INDEX IF NOT EXISTS ig_posts_items_idx ON ig_posts USING gin (items jsonb_path_ops);
