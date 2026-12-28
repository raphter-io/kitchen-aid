-- Up Migration

-- The words to look for, without a final "s" or "x": people say "lasagnes" for an item called
-- "Lasagne". Words of one or two letters ("de", "l") only count when there is nothing else.
CREATE FUNCTION search_words(wanted text) RETURNS text[] LANGUAGE sql STABLE
  RETURN (
    SELECT coalesce(array_agg(word) FILTER (WHERE length(word) > 2), array_agg(word),
      ARRAY[name_key(wanted)])
    FROM (
      SELECT CASE WHEN length(part) > 3 THEN regexp_replace(part, '[sx]$', '') ELSE part END AS word
      FROM regexp_split_to_table(name_key(wanted), '[\s''’-]+') part
      WHERE part <> ''
    ) words
  );

-- Whether a name has every word, in any order. Whatever contains the text as typed matches too.
CREATE FUNCTION name_matches(wanted text, name text) RETURNS boolean LANGUAGE sql STABLE
  RETURN (SELECT bool_and(position(word IN name_key(name)) > 0) FROM unnest(search_words(wanted)) word);

-- Down Migration
DROP FUNCTION name_matches(text, text);
DROP FUNCTION search_words(text);
