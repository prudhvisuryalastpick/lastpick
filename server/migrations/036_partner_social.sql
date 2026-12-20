-- Partners can add an Instagram page and a YouTube channel, and choose to hide their phone number
-- (customers then contact them on Instagram / YouTube). 20 Dec 2026.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS instagram text;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS youtube text;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS hide_phone boolean NOT NULL DEFAULT false;
