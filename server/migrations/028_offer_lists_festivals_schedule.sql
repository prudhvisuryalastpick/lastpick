-- Festival tag and scheduled start for offers ("scheduled" offers go live at starts_at, from the 5-minute timer)
ALTER TABLE offers ADD COLUMN IF NOT EXISTS festival text;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS starts_at timestamptz;
ALTER TABLE offers DROP CONSTRAINT IF EXISTS offers_status_check;
ALTER TABLE offers ADD CONSTRAINT offers_status_check CHECK (status IN ('live', 'scheduled', 'ended', 'removed'));
CREATE INDEX IF NOT EXISTS offers_scheduled_idx ON offers (starts_at) WHERE status = 'scheduled';
