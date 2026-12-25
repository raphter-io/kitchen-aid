-- Up Migration
-- What cleans the kitchen is not food, and must stand out: it gets a category of its own.
UPDATE starter_categories SET name = 'Emballages' WHERE name = 'Emballages et entretien';
INSERT INTO starter_categories (position, name) VALUES (11, 'Entretien');

-- Kitchens that are already open. A category that was renamed or is in use keeps its name.
UPDATE categories c SET name = 'Emballages'
WHERE c.name = 'Emballages et entretien' AND c.archived_at IS NULL
  AND NOT EXISTS (SELECT FROM items i WHERE i.category_id = c.id)
  AND NOT EXISTS (
    SELECT FROM categories other
    WHERE other.establishment_id = c.establishment_id AND other.archived_at IS NULL
      AND lower(other.name) = 'emballages'
  );
INSERT INTO categories (establishment_id, name, position)
SELECT establishment_id, 'Entretien', max(position) + 1 FROM categories
GROUP BY establishment_id
HAVING NOT bool_or(archived_at IS NULL AND lower(name) = 'entretien');

-- Down Migration
-- Only the list for new kitchens: the categories of the others may be in use by now.
DELETE FROM starter_categories WHERE name = 'Entretien';
UPDATE starter_categories SET name = 'Emballages et entretien' WHERE name = 'Emballages';
