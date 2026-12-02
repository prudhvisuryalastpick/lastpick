-- A review belongs to the shop AND the category it was given in: if a shop's category is changed (only support can),
-- reviews from its old category stop counting in its rating and list (they are kept, not deleted).
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '';
UPDATE reviews r SET category = COALESCE(
  (SELECT cc.offer->>'category' FROM customer_contacts cc WHERE cc.customer_id = r.customer_id AND cc.business_id = r.business_id AND cc.offer ? 'category' ORDER BY cc.at DESC LIMIT 1),
  (SELECT o.category FROM leads l JOIN offers o ON o.id = l.offer_id WHERE l.customer_id = r.customer_id AND l.owner_id = r.business_id LIMIT 1),
  (SELECT a.category FROM leads l JOIN offer_archive a ON a.id = l.offer_id WHERE l.customer_id = r.customer_id AND l.owner_id = r.business_id LIMIT 1),
  (SELECT b.category FROM businesses b WHERE b.id = r.business_id), '') WHERE r.category = '';
UPDATE businesses b SET rating_count = s.n, rating_avg = s.avg FROM (
  SELECT b2.id, count(r.id)::int AS n, round(avg(r.rating)::numeric, 1) AS avg FROM businesses b2
  LEFT JOIN reviews r ON r.business_id = b2.id AND r.status = 'published' AND r.category = b2.category GROUP BY b2.id) s WHERE s.id = b.id;
