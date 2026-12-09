CREATE SCHEMA IF NOT EXISTS na_polke;
REVOKE ALL ON SCHEMA na_polke FROM PUBLIC;
CREATE TABLE IF NOT EXISTS na_polke.settings (key text PRIMARY KEY);
CREATE TABLE IF NOT EXISTS na_polke.products (
  id text PRIMARY KEY, position bigint GENERATED ALWAYS AS IDENTITY, data jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS na_polke.sessions (
  digest text PRIMARY KEY, profile text NOT NULL, expires bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS na_polke.orders (
  id text PRIMARY KEY, owner text NOT NULL, request_key text,
  position bigint GENERATED ALWAYS AS IDENTITY, data jsonb NOT NULL,
  UNIQUE (owner, request_key)
);
CREATE INDEX IF NOT EXISTS orders_by_owner ON na_polke.orders(owner, position);
