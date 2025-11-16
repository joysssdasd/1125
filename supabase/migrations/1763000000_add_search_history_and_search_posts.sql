-- Migration: add_search_history_and_search_posts
-- Created at: 1763000000

CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE posts
  ADD COLUMN IF NOT EXISTS search_vector tsvector GENERATED ALWAYS AS (
    setweight(
      coalesce(to_tsvector('simple', title), to_tsvector('simple', '')),
      'A'
    ) ||
    setweight(
      coalesce(to_tsvector('simple', keywords), to_tsvector('simple', '')),
      'B'
    )
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_posts_search_vector ON posts USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS idx_posts_title_trgm ON posts USING GIN (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_posts_keywords_trgm ON posts USING GIN (keywords gin_trgm_ops);

CREATE TABLE IF NOT EXISTS search_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  keyword text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, keyword)
);

ALTER TABLE search_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow all for service role and anon" ON search_history
FOR ALL USING (auth.role() IN ('anon', 'service_role', 'authenticated'));

CREATE INDEX IF NOT EXISTS idx_search_history_user_created
  ON search_history(user_id, created_at DESC);

CREATE OR REPLACE FUNCTION search_posts(
  input_query text DEFAULT NULL,
  input_trade_type integer DEFAULT NULL,
  input_limit integer DEFAULT 50,
  cursor_before timestamptz DEFAULT NULL
)
RETURNS SETOF posts
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  sanitized_query text := NULLIF(trim(input_query), '');
  ts_query tsquery;
  limit_value integer := LEAST(GREATEST(COALESCE(input_limit, 50), 1), 500);
BEGIN
  IF sanitized_query IS NOT NULL THEN
    ts_query := websearch_to_tsquery('simple', sanitized_query);
  END IF;

  RETURN QUERY
  SELECT p.*
  FROM posts p
  WHERE p.status = 1
    AND (input_trade_type IS NULL OR p.trade_type = input_trade_type)
    AND (cursor_before IS NULL OR p.created_at < cursor_before)
    AND (
      ts_query IS NULL
      OR p.search_vector @@ ts_query
      OR p.title ILIKE '%' || sanitized_query || '%'
      OR p.keywords ILIKE '%' || sanitized_query || '%'
    )
  ORDER BY
    CASE WHEN ts_query IS NULL THEN 0 ELSE ts_rank(p.search_vector, ts_query) END DESC,
    p.created_at DESC
  LIMIT limit_value;
END;
$$;

GRANT EXECUTE ON FUNCTION search_posts(text, integer, integer, timestamptz)
  TO anon, authenticated, service_role;
