-- Tidy-up from the Supabase advisors after moving to the Pro plan (Dec 2026).
-- Safe and quick: no data changes.
-- 1. Fixed search_path on the IST day-end helper (security advisor: function_search_path_mutable).
ALTER FUNCTION public.lp_ist_day_end(timestamp with time zone) SET search_path = public, pg_temp;
-- 2. Two identical indexes on support_tickets: keep one.
DROP INDEX IF EXISTS support_tickets_desk_idx;
-- 3. Indexes for foreign keys (faster deletes of users/offers, faster joins).
CREATE INDEX IF NOT EXISTS banners_offer_idx ON banners (offer_id);
CREATE INDEX IF NOT EXISTS callbacks_done_by_idx ON callbacks (done_by);
CREATE INDEX IF NOT EXISTS customer_contacts_business_idx ON customer_contacts (business_id);
CREATE INDEX IF NOT EXISTS payments_listing_idx ON payments (listing_id);
CREATE INDEX IF NOT EXISTS plan_sales_user_idx ON plan_sales (user_id);
CREATE INDEX IF NOT EXISTS reports_reporter_idx ON reports (reporter_id);
