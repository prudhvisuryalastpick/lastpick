-- Dec 2026
-- 1. "Busy" switch: a partner hides all their offers until this time (NULL = showing). Far future = until they turn it on.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS hidden_until timestamptz;
-- 2. Ask before repeating again: History keeps how a repeat ran, and the partner's answer (repeat / stop)
ALTER TABLE offer_archive ADD COLUMN IF NOT EXISTS repeat_days int;
ALTER TABLE offer_archive ADD COLUMN IF NOT EXISTS daily_start_min int;
ALTER TABLE offer_archive ADD COLUMN IF NOT EXISTS daily_end_min int;
ALTER TABLE offer_archive ADD COLUMN IF NOT EXISTS renew text;
-- 3. "Customers can call me" switch: a partner can hide their number any time (calls_off = true); offers stay live
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS calls_off boolean NOT NULL DEFAULT false;
