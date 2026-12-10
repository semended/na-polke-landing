import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const serverFile = fileURLToPath(new URL("../server.mjs", import.meta.url));
const passwords = {
  staff: "stage4-test-staff",
  anna: "stage4-test-anna",
  ivan: "stage4-test-ivan",
};
let directory, port, server;

async function startServer() {
  server = spawn(process.execPath, [serverFile], {
    env: {
      ...process.env,
      DATABASE_URL: "",
      NA_POLKE_STAFF_PASSWORD: passwords.staff,
      NA_POLKE_ANNA_PASSWORD: passwords.anna,
      NA_POLKE_IVAN_PASSWORD: passwords.ivan,
      HOST: "127.0.0.1",
      PORT: String(port),
      DATABASE_PATH: join(directory, "postgres"),
      STAFF_PASSWORD: passwords.staff,
      ANNA_PASSWORD: passwords.anna,
      IVAN_PASSWORD: passwords.ivan,
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null || server.signalCode !== null) {
      throw new Error("Сервер завершился до ответа /api/health");
    }
    const health = await request("GET", "/health").catch(() => null);
    if (health?.status === 200) return;
    await delay(100);
  }
  throw new Error("Сервер не ответил на /api/health");
}

async function stopServer() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, "exit");
  server.kill();
  await exited;
}

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "na-polke-api-"));
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  await startServer();
});

after(async () => {
  await stopServer();
  if (directory) await rm(directory, { recursive: true, force: true });
});

function request(method, path, body, token) {
  const headers = {};
  if (token) headers.Authorization = "Bearer " + token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(`http://127.0.0.1:${port}/api${path}`, {
    method,
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(3000),
  });
}

async function login(profile) {
  const response = await request("POST", "/session", {
    profile,
    password: passwords[profile],
  });
  assert.ok(response.ok, "Вход " + profile + ": " + response.status);
  const session = await response.json();
  assert.ok(session.token);
  return session.token;
}

function product(id) {
  return {
    id,
    name: "Тестовый шоколад",
    category: "Шоколад",
    size: "90 г",
    price: 157,
    tone: "cream",
    flavor: "",
    description: "",
    available: true,
  };
}

async function read(path, token) {
  const response = await request("GET", path, undefined, token);
  assert.equal(response.status, 200, path);
  return response.json();
}

async function photoFile(relativePath, mime) {
  const bytes = await readFile(new URL(relativePath, import.meta.url));
  const hash = createHash("sha256").update(bytes).digest("hex");
  return {
    bytes,
    hash,
    upload: `data:${mime};base64,${bytes.toString("base64")}`,
  };
}

test("Загрузка, замена PNG, удаление и снимок фото заказа переживают перезапуск", async () => {
  const staff = await login("staff");
  const first = await photoFile(
    "../../mvp/public/products/haribo.webp",
    "image/webp",
  );
  const second = await photoFile("../../assets/fanta.png", "image/png");
  const item = { ...product("photo-chocolate"), imageId: "marabou" };
  const path = "/products/" + item.id;
  const create = await request(
    "POST",
    "/products",
    { ...item, photoUpload: first.upload },
    staff,
  );
  assert.equal(create.status, 201);
  const saved = await create.json();
  assert.equal(saved.photo, first.hash);
  assert.equal(saved.photoUpload, undefined);
  const shared = await request(
    "POST",
    "/products",
    {
      ...product("photo-chocolate-second"),
      photoUpload: first.upload,
    },
    staff,
  );
  assert.equal(shared.status, 201);
  assert.equal((await shared.json()).photo, first.hash);

  const order = await request(
    "POST",
    "/orders",
    {
      customer: { name: "Анна", phone: "+79000000000", comment: "" },
      items: [{ id: item.id, price: item.price, quantity: 1 }],
    },
    await login("anna"),
  );
  assert.equal(order.status, 201);
  const orderPath = "/orders/" + (await order.json()).id;

  const legacyEdit = { ...product(item.id), price: 199 };
  assert.equal((await request("PUT", path, legacyEdit, staff)).status, 200);
  const unchanged = await read(path);
  assert.equal(unchanged.imageId, "marabou");
  assert.equal(unchanged.photo, first.hash);
  const replacement = await request(
    "PUT",
    path,
    {
      ...unchanged,
      original: unchanged,
      photoUpload: second.upload,
    },
    staff,
  );
  assert.equal(replacement.status, 200);
  assert.equal((await replacement.json()).photo, second.hash);
  await stopServer();
  await startServer();
  assert.equal((await read(path)).photo, second.hash);
  for (const [file, mime] of [
    [first, "image/webp"],
    [second, "image/png"],
  ]) {
    const response = await request("GET", "/photos/" + file.hash);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), mime);
    assert.match(
      response.headers.get("cache-control"),
      /public, max-age=31536000, immutable/,
    );
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), file.bytes);
  }
  const current = await read(path);
  const removed = await request(
    "PUT",
    path,
    { ...current, original: current, photo: null },
    staff,
  );
  assert.equal(removed.status, 200);
  assert.equal((await read(path)).photo, null);
  assert.equal(
    (await read(orderPath, staff)).items[0].product.photo,
    first.hash,
  );
  assert.equal((await request("GET", "/photos/" + first.hash)).status, 200);
});

test("Ошибка, конфликт и прерванная загрузка не записывают фото и не меняют карточку", async () => {
  const staff = await login("staff");
  const candidate = await photoFile(
    "../../mvp/public/products/skittles.webp",
    "image/webp",
  );
  const item = product("photo-errors");
  const path = "/products/" + item.id;
  assert.equal((await request("POST", "/products", item, staff)).status, 201);
  const original = await read(path);
  const edited = await request("PUT", path, { ...original, price: 180 }, staff);
  assert.equal(edited.status, 200);
  const current = await edited.json();
  const update = { ...current, photoUpload: candidate.upload };
  const stale = await request("PUT", path, { ...update, original }, staff);
  assert.equal(stale.status, 409);
  for (const token of [undefined, await login("anna")]) {
    assert.equal(
      (await request("PUT", path, update, token)).status,
      token ? 403 : 401,
    );
  }
  const damagedPng = await readFile(new URL("../../assets/fanta.png", import.meta.url));
  damagedPng[damagedPng.length - 1] ^= 1;
  for (const photoUpload of [
    "data:image/webp;base64,bm90LWFuLWltYWdl",
    "data:image/png;base64," + damagedPng.toString("base64"),
    candidate.upload.replace("image/webp", "image/png"),
    "data:image/webp;base64," +
      candidate.bytes.subarray(0, 32).toString("base64"),
    candidate.upload + "!",
  ]) {
    assert.equal(
      (await request("PUT", path, { ...current, photoUpload }, staff)).status,
      400,
    );
  }
  const oversized = Buffer.alloc(220 * 1024 + 1).toString("base64");
  assert.equal(
    (
      await request(
        "PUT",
        path,
        { ...current, photoUpload: "data:image/png;base64," + oversized },
        staff,
      )
    ).status,
    413,
  );
  assert.equal(
    (
      await request("POST", "/session", {
        profile: "guest",
        extra: "x".repeat(65536),
      })
    ).status,
    413,
  );
  assert.equal(
    (await request("PUT", path, { ...current, photo: candidate.hash }, staff))
      .status,
    400,
  );

  const body = JSON.stringify(update);
  const partial = httpRequest(`http://127.0.0.1:${port}/api${path}`, {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + staff,
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
    },
  });
  partial.on("error", () => {});
  await new Promise((resolve, reject) =>
    partial.write(body.slice(0, -5), (error) =>
      error ? reject(error) : resolve(),
    ),
  );
  partial.destroy();
  assert.deepEqual(await read(path), current);
  assert.equal((await request("GET", "/photos/" + candidate.hash)).status, 404);
});

test("Облачный клиент передаёт сеанс магазина отдельно от ключа шлюза", async () => {
  const token = await login("guest");
  const response = await fetch(`http://127.0.0.1:${port}/api/orders`, {
    headers: { apikey: "public-test", "X-Shop-Session": "Bearer " + token },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
});

test("Сотрудник создаёт, читает, обновляет и удаляет товар в общем каталоге", async () => {
  const staff = await login("staff");
  const item = product("crud-chocolate");
  const path = "/products/" + item.id;
  assert.equal((await request("POST", "/products", item, staff)).status, 201);
  const created = await read(path);
  for (const [key, value] of Object.entries(item))
    assert.equal(created[key], value, key);
  const updated = { ...item, name: "Тёмный шоколад", price: 199 };
  assert.ok((await request("PUT", path, updated, staff)).ok);
  const listed = (await read("/products")).find(({ id }) => id === item.id);
  assert.equal(listed?.name, updated.name);
  assert.equal(listed.price, updated.price);
  assert.equal((await request("DELETE", path, undefined, staff)).status, 204);
  assert.equal((await request("GET", path)).status, 404);
  assert.ok(!(await read("/products")).some(({ id }) => id === item.id));
});

test("Удаление из открытого архива сохраняет товар, восстановленный другим сотрудником", async () => {
  const first = await login("staff");
  const second = await login("staff");
  const item = { ...product("restored-chocolate"), archived: true };
  const path = "/products/" + item.id;
  const archiveDelete = path + "?archived=true";
  assert.equal((await request("POST", "/products", item, first)).status, 201);
  const opened = await read(path, first);
  assert.equal(opened.archived, true);
  const restored = { ...opened, archived: false };
  assert.equal((await request("PUT", path, restored, second)).status, 200);

  const stale = await request("DELETE", archiveDelete, undefined, first);
  assert.equal(stale.status, 409);
  assert.match((await stale.json()).error, /восстановлен из архива/);
  assert.equal(
    (await request("DELETE", path + "?archived=false", undefined, first)).status,
    400,
  );
  assert.deepEqual(await read(path), restored);

  assert.equal((await request("PUT", path, opened, second)).status, 200);
  assert.equal(
    (await request("DELETE", archiveDelete, undefined, first)).status,
    204,
  );
  assert.equal(
    (await request("DELETE", archiveDelete, undefined, first)).status,
    404,
  );
});

test("Неверные цена, телефон и количество отклоняются без записи", async () => {
  const staff = await login("staff");
  const guest = await login("guest");
  const item = product("validation-chocolate");
  const invalid = (response) =>
    assert.ok([400, 422].includes(response.status), "HTTP " + response.status);
  invalid(await request("POST", "/products", { ...item, price: -1 }, staff));
  assert.equal((await request("GET", "/products/" + item.id)).status, 404);
  assert.equal((await request("POST", "/products", item, staff)).status, 201);
  const customer = { name: "Анна", phone: "+79000000000", comment: "Тест" };
  const items = [{ id: item.id, price: item.price, quantity: 1 }];
  const before = await read("/orders", staff);
  invalid(
    await request(
      "POST",
      "/orders",
      { customer: { ...customer, phone: "abc" }, items },
      guest,
    ),
  );
  invalid(
    await request(
      "POST",
      "/orders",
      { customer, items: [{ ...items[0], quantity: 0 }] },
      guest,
    ),
  );
  assert.deepEqual(await read("/orders", staff), before);
});

test("Публичный каталог разрешает запись только сотруднику", async () => {
  const badLogin = await request("POST", "/session", {
    profile: "staff",
    password: "incorrect",
  });
  assert.ok([401, 403].includes(badLogin.status));
  const item = product("staff-chocolate");
  const path = "/products/" + item.id;
  const staff = await login("staff");
  assert.equal((await request("POST", "/products", item, staff)).status, 201);
  for (const token of [undefined, await login("guest"), await login("anna")]) {
    const update = { ...item, price: 1 };
    for (const [method, resource, data] of [
      ["POST", "/products", { ...item, id: "unpermitted" }],
      ["PUT", path, update],
      ["DELETE", path, undefined],
    ]) {
      const response = await request(method, resource, data, token);
      assert.ok(
        [401, 403].includes(response.status),
        method + " " + resource + ": " + response.status,
      );
    }
  }
  assert.equal((await read(path)).price, item.price);
  assert.equal((await request("GET", "/products/unpermitted")).status, 404);
});

test("Товар и заказ сохраняются при перезапуске, покупатель видит только свои заказы", async () => {
  const staff = await login("staff");
  const item = product("persistent-chocolate");
  assert.equal((await request("POST", "/products", item, staff)).status, 201);
  const customer = {
    name: "Анна",
    phone: "+79000000000",
    comment: "К открытию",
  };
  const items = [{ id: item.id, price: item.price, quantity: 2 }];
  const created = await request(
    "POST",
    "/orders",
    { customer, items },
    await login("anna"),
  );
  assert.equal(created.status, 201);
  const { id } = await created.json();
  assert.ok(id);
  const path = "/orders/" + encodeURIComponent(id);

  await stopServer();
  await startServer();
  assert.equal((await read("/products/" + item.id)).price, item.price);
  for (const role of ["anna", "staff"]) {
    const token = await login(role);
    assert.ok(
      (await read("/orders", token)).some((order) => order.id === id),
      role,
    );
    const order = await read(path, token);
    assert.equal(order.id, id);
    assert.equal(order.customer.comment, customer.comment);
    assert.equal(order.total, item.price * 2);
  }
  for (const role of ["ivan", "guest"]) {
    const token = await login(role);
    assert.ok(
      !(await read("/orders", token)).some((order) => order.id === id),
      role,
    );
    const denied = await request("GET", path, undefined, token);
    assert.ok([403, 404].includes(denied.status), role + ": " + denied.status);
  }
  const anonymous = await request("GET", path);
  assert.ok([401, 403, 404].includes(anonymous.status));
});
