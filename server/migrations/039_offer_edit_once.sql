-- One edit a day per post (Dec 2026): the India-time day the offer was last edited. A normal post lives one day, so it
-- can be edited once; a repeat offer can be edited once on each of its days (the change carries to the days after).
ALTER TABLE offers ADD COLUMN IF NOT EXISTS edited_on date;
