-- Gym and Other are removed: Local ads covers them. Their partners, live offers and history move to Local ads.
UPDATE businesses SET category = 'ads' WHERE category IN ('gym', 'other');
UPDATE businesses SET categories = (SELECT coalesce(array_agg(DISTINCT CASE WHEN x IN ('gym', 'other') THEN 'ads' ELSE x END), '{}') FROM unnest(categories) x)
  WHERE categories && ARRAY['gym', 'other'];
UPDATE offers SET category = 'ads' WHERE category IN ('gym', 'other');
UPDATE offer_archive SET category = 'ads' WHERE category IN ('gym', 'other');

-- Partner history: only the last 30 days stay in offer_archive. Older records are compressed into one file per
-- partner per month in R2 (history/<partner id>/<YYYY-MM>.csv.gz) and deleted here. This table keeps one tiny row
-- per partner per month: the totals (so stats never need R2) and where the file is.
CREATE TABLE IF NOT EXISTS partner_months (
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  month      text NOT NULL,                 -- 'YYYY-MM' (India time)
  offers     int NOT NULL DEFAULT 0,
  views      int NOT NULL DEFAULT 0,
  leads      int NOT NULL DEFAULT 0,
  file_key   text,                          -- R2 key of the compressed file; null once the file is deleted (after 1 year)
  bytes      int NOT NULL DEFAULT 0,
  moved_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, month)
);
CREATE INDEX IF NOT EXISTS partner_months_month_idx ON partner_months (month);
CREATE INDEX IF NOT EXISTS offer_archive_ends_idx ON offer_archive (ends_at);
