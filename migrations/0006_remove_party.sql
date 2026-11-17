-- Political party tagging was removed from the product.
-- The `party` columns on items, social_posts and objectives are no longer read or written; they are left in place so no data is destroyed.

-- Objectives that were scoped to a party would now silently measure all coverage, so remove them. Review before applying.
DELETE FROM objectives WHERE party IS NOT NULL;

-- The "Politics & Government" sector was renamed to "Regulation & Policy".
UPDATE items SET sector = 'Regulation & Policy' WHERE sector = 'Politics & Government';
UPDATE social_posts SET sector = 'Regulation & Policy' WHERE sector = 'Politics & Government';
UPDATE objectives SET sector = 'Regulation & Policy' WHERE sector = 'Politics & Government';
