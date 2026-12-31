-- Greater Hyderabad areas (31 Dec 2026): a shop in Hyderabad, Ranga Reddy or Medchal-Malkajgiri can have an area
-- (server/src/hydareas.js; the team adds more in Admin). Customers pick "Greater Hyderabad" or one area.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS hyd_area text;
CREATE INDEX IF NOT EXISTS businesses_hyd_area_idx ON businesses (hyd_area) WHERE hyd_area IS NOT NULL;
