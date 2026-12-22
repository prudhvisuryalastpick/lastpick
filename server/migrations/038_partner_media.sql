-- My photos & videos (Dec 2026): a partner's saved product photos and videos (up to 30), picked when posting or
-- editing an offer, so they never upload the same thing twice. Each has a name (only the partner sees it), its two
-- photo files (card and full size; for a video, its poster picture) and, for a video, what plays:
-- {"k":"up","u":"r2:offers/<id>/video-…","s":15} (a clip uploaded from the phone) or {"k":"yt"|"ig","id":"…"} (a link).
-- Files used here are kept by the clean-up jobs until the partner deletes them.
CREATE TABLE IF NOT EXISTS partner_media (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       text NOT NULL DEFAULT '',
  card_ref   text NOT NULL,
  full_ref   text NOT NULL,
  video      jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS partner_media_owner_idx ON partner_media (owner_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS partner_media_card_idx ON partner_media (owner_id, card_ref);
