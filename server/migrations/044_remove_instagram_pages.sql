-- Instagram district pages removed (Dec 2026): Instagram's API access was blocked, so the feature is taken out.
-- Its tables go, with the stored (sealed) page keys; posts already on Instagram stay there. The shops' own Instagram
-- links on their profiles (businesses.instagram) are a separate feature and stay.
DROP TABLE IF EXISTS ig_replies;
DROP TABLE IF EXISTS ig_posts;
DROP TABLE IF EXISTS ig_pages;
ALTER TABLE businesses DROP COLUMN IF EXISTS ig_trusted;
DELETE FROM app_settings WHERE key = 'ig_autopost';
DELETE FROM jobs WHERE type = 'ig_publish' AND done_at IS NULL;
DELETE FROM schedule_runs WHERE name LIKE 'ig-%';
