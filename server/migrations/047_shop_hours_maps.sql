-- Shop details the team fills in (31 Dec 2026): working hours and a Google Maps link.
-- hours: {"open":"09:00","close":"22:00","closed":[0]} (days 0 = Sunday … 6 = Saturday) or {"allDay":true}; null = not given.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS hours jsonb;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS maps_url text;
