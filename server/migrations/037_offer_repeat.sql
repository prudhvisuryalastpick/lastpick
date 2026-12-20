-- An offer can repeat for up to 7 days as one post (20 Dec 2026): after each day's end it goes back to 'scheduled'
-- for the next day, live from daily_start_min to daily_end_min (minutes after midnight, India time). repeat_left is
-- the days still to come; repeat_day is today's day number (1 = the day it was posted; only day 1 uses a post).
ALTER TABLE offers ADD COLUMN IF NOT EXISTS repeat_days int NOT NULL DEFAULT 1;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS repeat_left int NOT NULL DEFAULT 0;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS repeat_day int NOT NULL DEFAULT 1;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS daily_start_min int;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS daily_end_min int;
ALTER TABLE offer_archive ADD COLUMN IF NOT EXISTS repeat_day int NOT NULL DEFAULT 1;
