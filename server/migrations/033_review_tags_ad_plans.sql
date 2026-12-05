-- Reviews: quick tags the customer taps ("Genuine offer", "Picked up the call", ...), shown with counts on the shop.
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';
-- Local ads run one ad for the whole plan. For free days given by an admin, this is when they started
-- (a paid pack has subscriptions.period_start), so one ad per plan can be checked.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS trial_started_at timestamptz;
UPDATE businesses SET trial_started_at = created_at WHERE trial_ends_at IS NOT NULL AND trial_started_at IS NULL;
