import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createOrder, fail, productById, saveProduct } from "./shop.mjs";
import { identify, login } from "./session.mjs";
import { photoHashPattern, photoMime, maxPhotoBytes } from "./photos.mjs";

export function createApi(db, env) {
  const api = new Hono();
  const origins = (env("CORS_ORIGINS") || "").split(",").map((s) => s.trim());
  api.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Origin");
    const origin = c.req.header("Origin");
    if (
      origin &&
      origin !== new URL(c.req.url).origin &&
      !origins.includes(origin)
    )
      fail(403, "Источник запроса не разрешён.");
    if (origin) c.header("Access-Control-Allow-Origin", origin);
    if (c.req.method === "OPTIONS") {
      c.header("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
      c.header(
        "Access-Control-Allow-Headers",
        "Authorization,Content-Type,Idempotency-Key,apikey,X-Shop-Session",
      );
      return c.body(null, 204);
    }
    await next();
  });
  const limit = (maxSize) =>
    bodyLimit({
      maxSize,
      onError: (c) => c.json({ error: "Слишком большой запрос." }, 413),
    });
  const normalBodyLimit = limit(65536);
  const productBodyLimit = limit(65536 + 4 * Math.ceil(maxPhotoBytes / 3));
  const allowPhotoUpload = (c, next) => {
    c.set("bodyLimit", productBodyLimit);
    return next();
  };
  api.post("/products", allowPhotoUpload);
  api.put("/products/:id", allowPhotoUpload);
  api.use("*", (c, next) => (c.get("bodyLimit") ?? normalBodyLimit)(c, next));
  api.get("/health", async (c) => {
    await db.rows("SELECT 1 FROM na_polke.settings LIMIT 1");
    return c.json({ status: "ok" });
  });
  api.get("/photos/:hash", async (c) => {
    const hash = c.req.param("hash");
    if (!photoHashPattern.test(hash)) fail(404, "Фото не найдено.");
    const [photo] = await db.rows(
      "SELECT data FROM na_polke.product_photos WHERE hash=$1",
      [hash],
    );
    if (!photo) fail(404, "Фото не найдено.");
    const mime = photoMime(photo.data);
    if (!mime) fail(404, "Фото не найдено.");
    c.header("Content-Type", mime);
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Cache-Control", "public, max-age=31536000, immutable");
    return c.body(photo.data);
  });
  api.post("/session", async (c) =>
    c.json(await login(db, await c.req.json(), env), 201),
  );
  api.use("*", async (c, next) => {
    const token =
      c.req.header("X-Shop-Session") ?? c.req.header("Authorization");
    c.set("session", await identify(db, token));
    await next();
  });
  api.delete("/session", async (c) => {
    const session = c.get("session");
    if (session)
      await db.rows("DELETE FROM na_polke.sessions WHERE digest=$1", [
        session.digest,
      ]);
    return c.body(null, 204);
  });
  api.get("/products", async (c) => {
    const staff = c.get("session")?.profile === "staff";
    const rows = await db.rows(
      "SELECT data FROM na_polke.products WHERE $1 OR NOT COALESCE((data->>'archived')::boolean,false) ORDER BY position",
      [staff],
    );
    return c.json(rows.map((r) => r.data));
  });
  api.get("/products/:id", async (c) => {
    const p = await productById(db, c.req.param("id"));
    if (!p || (p.archived && c.get("session")?.profile !== "staff"))
      fail(404, "Товар не найден.");
    return c.json(p);
  });
  api.use("/products/*", async (c, next) => {
    const session = c.get("session");
    if (!session) fail(401, "Войдите в профиль сотрудника.");
    if (session.profile !== "staff")
      fail(403, "Изменять товары может только сотрудник.");
    await next();
  });
  api.post("/products", async (c) => {
    const body = await c.req.json();
    return c.json(await db.transaction((tx) => saveProduct(tx, body)), 201);
  });
  api.put("/products/:id", async (c) => {
    const body = await c.req.json();
    return c.json(
      await db.transaction((tx) =>
        saveProduct(tx, body, c.req.param("id"), body?.original),
      ),
    );
  });
  api.delete("/products/:id", async (c) => {
    const id = c.req.param("id");
    const archived = new URL(c.req.url).searchParams.get("archived");
    if (archived !== null && archived !== "true")
      fail(400, "Для удаления из архива укажите archived=true.");
    const deleted = await db.rows(
      `DELETE FROM na_polke.products
       WHERE id=$1 AND (NOT $2::boolean OR (data->>'archived')::boolean)
       RETURNING id`,
      [id, archived === "true"],
    );
    if (!deleted.length) {
      if (archived && (await productById(db, id)))
        fail(409, "Товар уже восстановлен из архива и остался в каталоге.");
      fail(404, "Товар не найден.");
    }
    return c.body(null, 204);
  });
  api.use("/orders/*", async (c, next) => {
    if (!c.get("session")) fail(401, "Для заказа нужен сеанс магазина.");
    await next();
  });
  api.get("/orders", async (c) => {
    const { profile, owner } = c.get("session");
    const rows = await db.rows(
      "SELECT data FROM na_polke.orders WHERE $1 OR owner=$2 ORDER BY position DESC",
      [profile === "staff", owner],
    );
    return c.json(rows.map((r) => r.data));
  });
  api.get("/orders/:id", async (c) => {
    const { profile, owner } = c.get("session");
    const [row] = await db.rows(
      "SELECT data FROM na_polke.orders WHERE id=$1 AND ($2 OR owner=$3)",
      [c.req.param("id"), profile === "staff", owner],
    );
    if (!row) fail(404, "Заказ не найден.");
    return c.json(row.data);
  });
  api.post("/orders", async (c) =>
    c.json(
      await createOrder(
        db,
        c.get("session"),
        await c.req.json(),
        c.req.header("Idempotency-Key"),
      ),
      201,
    ),
  );
  api.onError((error, c) => {
    if (error instanceof SyntaxError)
      return c.json({ error: "Некорректный JSON." }, 400);
    if (error.code === "23505")
      return c.json({ error: "Такая запись уже существует." }, 409);
    if (!error.status)
      console.error("Database request failed", error.code || error.name);
    return c.json(
      { error: error.status ? error.message : "Не удалось выполнить запрос." },
      error.status || 500,
    );
  });
  return api;
}
