import { Hono } from "hono";
import { createApi } from "../../../backend/api.mjs";
import { connect, seed } from "../../../backend/database.mjs";

const db = connect(Deno.env.get("SUPABASE_DB_URL")!);
const app = new Hono().route(
  "/na-polke-api",
  createApi(db, (name: string) => Deno.env.get(name)),
);
let ready: Promise<unknown> | undefined;
Deno.serve(async (request) => {
  try {
    ready ??= seed(db);
    await ready;
    return await app.fetch(request);
  } catch {
    ready = undefined;
    return Response.json(
      { error: "База данных магазина недоступна." },
      { status: 503 },
    );
  }
});
