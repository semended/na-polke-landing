import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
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
