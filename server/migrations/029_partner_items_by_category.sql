-- "My items" are kept per category: a partner whose category changes (or a bus route) must not show up in another
-- category's item list. Existing items take the business's current category; bus routes saved by mistake go.
ALTER TABLE partner_items ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '';
UPDATE partner_items pi SET category = b.category FROM businesses b WHERE b.id = pi.owner_id AND pi.category = '';
DELETE FROM partner_items WHERE category = 'bus' OR name ~* ' to .* [0-9]{1,2}:[0-9]{2} ?(AM|PM)$';
DROP INDEX IF EXISTS partner_items_name_idx;
CREATE UNIQUE INDEX IF NOT EXISTS partner_items_cat_name_idx ON partner_items (owner_id, category, lower(name));
