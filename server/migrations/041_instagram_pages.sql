-- Instagram district pages (Dec 2026): what partners post in the app also goes to LastPick's own Instagram page for
-- their town. Switched off until the super admin turns on "ig_autopost". Nothing here changes how offers work.
--
-- One row per Instagram page. towns = businesses.city_key values it covers; categories = which categories (empty: all),
-- so a busy town can be split into two pages; catch_all = it also gets towns that have no page of their own.
-- approve = an admin approves each post first (ON for a new page); OFF = partner posts go up by themselves.
-- The page's access key is kept encrypted (AES-GCM, key from IG_TOKEN_SECRET).
CREATE TABLE IF NOT EXISTS ig_pages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,                      -- shown in the admin panel, e.g. "LastPick Nandyal"
  state         text NOT NULL DEFAULT '',
  towns         text[] NOT NULL DEFAULT '{}',
  categories    text[] NOT NULL DEFAULT '{}',
  catch_all     boolean NOT NULL DEFAULT false,
  approve       boolean NOT NULL DEFAULT true,
  ig_user_id    text,                               -- filled in from Instagram when the key is checked
  username      text,
  token_enc     text,
  token_set_at  timestamptz,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- One row per offer (or rental listing) sent to Instagram. The partner app makes the post pictures ("slides": the
-- offer as customers see it, then each item photo) and uploads them; then:
-- uploading → waiting (page needs an admin's OK) → queued → posting → posted | failed;
-- or skipped (admin said no) / expired (the offer ended or was hidden first).
-- One post per shop per page per day (India date): the shop's first offer of the day.
CREATE TABLE IF NOT EXISTS ig_posts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source          text NOT NULL DEFAULT 'offer',    -- offer | rental
  item_id         uuid NOT NULL,                    -- no foreign key: ended offers leave the offers table, this row stays
  owner_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  page_id         uuid NOT NULL REFERENCES ig_pages(id) ON DELETE CASCADE,
  ig_day          date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,
  status          text NOT NULL DEFAULT 'uploading',
  kind            text,                             -- photo | carousel | reel
  title           text,
  caption         text,
  slide_refs      text[] NOT NULL DEFAULT '{}',
  slides_expected int NOT NULL DEFAULT 0,
  video_ref       text,                             -- the partner's uploaded MP4 clip, for a reel
  container_id    text,
  media_id        text,
  permalink       text,
  error           text,
  tries           int NOT NULL DEFAULT 0,
  approved_by     uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  approved_at     timestamptz,
  posted_at       timestamptz,
  UNIQUE (source, item_id)
);
CREATE INDEX IF NOT EXISTS ig_posts_status_idx ON ig_posts (status, created_at);
CREATE INDEX IF NOT EXISTS ig_posts_page_idx ON ig_posts (page_id, posted_at);
CREATE UNIQUE INDEX IF NOT EXISTS ig_posts_shop_day_idx ON ig_posts (owner_id, page_id, ig_day) WHERE status NOT IN ('skipped', 'expired', 'failed');
