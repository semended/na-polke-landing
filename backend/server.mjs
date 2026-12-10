import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { createApi } from "./api.mjs";
import { connect, seed } from "./database.mjs";

const local = process.env.DATABASE_URL
  ? null
  : new PGlite(process.env.DATABASE_PATH || "./data");
const rows =
  (connection) =>
  async (query, args = []) =>
    (await connection.query(query, args)).rows;
const db = local
  ? {
      rows: rows(local),
      transaction: (work) =>
        local.transaction((tx) => work({ rows: rows(tx) })),
    }
  : connect(process.env.DATABASE_URL);
if (local) {
  const migrations = [
    "202612090001_shop.sql",
    "202612100001_product_photos.sql",
  ];
  for (const file of migrations) {
    const url = new URL("../supabase/migrations/" + file, import.meta.url);
    await local.exec(await readFile(url, "utf8"));
  }
}
await seed(db);
const env = (name) => process.env[name];
const app = new Hono().route("/api", createApi(db, env));
const site = fileURLToPath(
  new URL("../mvp/.pages/na-polke-landing/", import.meta.url),
);
app.use("/*", serveStatic({ root: site }));
const server = serve({
  fetch: app.fetch,
  hostname: process.env.HOST || "127.0.0.1",
  port: Number(process.env.PORT || 8080),
});
process.on("SIGTERM", () =>
  server.close(async () => {
    await local?.close();
    process.exit(0);
  }),
);
