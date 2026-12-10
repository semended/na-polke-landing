CREATE TABLE IF NOT EXISTS na_polke.product_photos (
  hash text PRIMARY KEY CHECK (hash ~ '^[0-9a-f]{64}$'),
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 225280)
);
ALTER TABLE na_polke.product_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON na_polke.product_photos FROM PUBLIC;
