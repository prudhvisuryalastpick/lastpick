-- Instagram district pages, part 2 (Dec 2026):
-- 1. Each Instagram post gets a closing comment when its offer ends ("This offer ended on …"), is stopped early, is
--    edited ("Updated on …") or is removed by the team (then it's also in the admin's "Needs removal" list).
-- 2. The same photo isn't posted again within 7 days (photo_ref = the same file, photo_hash = a small fingerprint).
-- 3. Admins can reject a post with a reason the partner sees; only "trusted" shops post without approval.
-- 4. A page whose Instagram key stopped working shows "Reconnect" (and the owner gets one e-mail).
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS photo_ref text;
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS photo_hash text;
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS offer_sig text;            -- what the offer looked like when posted (to spot edits)
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS planned_end timestamptz;   -- when it should end (a repeat offer: its last day)
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS closing text;              -- ended | stopped | removed | closed (comment made)
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS comments jsonb NOT NULL DEFAULT '[]';
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS needs_removal boolean NOT NULL DEFAULT false;
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS removal_done_at timestamptz;
ALTER TABLE ig_posts ADD COLUMN IF NOT EXISTS reject_reason text;
DROP INDEX IF EXISTS ig_posts_shop_day_idx;
CREATE UNIQUE INDEX IF NOT EXISTS ig_posts_shop_day_idx ON ig_posts (owner_id, page_id, ig_day) WHERE status NOT IN ('skipped', 'expired', 'failed', 'rejected');
CREATE INDEX IF NOT EXISTS ig_posts_owner_idx ON ig_posts (owner_id, created_at DESC);

ALTER TABLE ig_pages ADD COLUMN IF NOT EXISTS key_error text;
ALTER TABLE ig_pages ADD COLUMN IF NOT EXISTS key_error_at timestamptz;
ALTER TABLE ig_pages ADD COLUMN IF NOT EXISTS key_alerted_at timestamptz;

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS ig_trusted boolean NOT NULL DEFAULT false;

-- comments on our posts that the page already answered ("See this offer at customer.lastpick.in")
CREATE TABLE IF NOT EXISTS ig_replies (
  comment_id text PRIMARY KEY,
  post_id    uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
