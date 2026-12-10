import { webcrypto } from "node:crypto";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { Order, Session } from "../domain";
import { products } from "../products";

const product = products[0];
const draft = { name: "Покупатель", phone: "+79990000000", comment: "" };
const roleKey = "na-polke:fullstack:tab";
const tokenKey = "na-polke:api-token";
const order: Order = {
  id: "IMP-1",
  owner: "guest",
  items: [{ product, quantity: 1 }],
  customer: draft,
  createdAt: "2026-12-10T00:00:00.000Z",
  total: product.price,
};

function startTab(session: Session = "guest") {
  sessionStorage.setItem(tokenKey, session + "-session");
  sessionStorage.setItem(
    roleKey,
    JSON.stringify({
      session,
      cart: { [product.id]: 1 },
      draft,
      confirmation: null,
    }),
  );
}

async function loadShop() {
  vi.resetModules();
  const shop = await import("../store");
  await shop.store.dispatch(shop.fetchProducts({})).unwrap();
  return shop;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function mockApi(post: (key: string) => Promise<Response>) {
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    if (path.endsWith("/products"))
      return Promise.resolve(Response.json([product]));
    if (path.endsWith("/orders") && init.method === "POST")
      return post(new Headers(init.headers).get("Idempotency-Key")!);
    throw new Error("Unexpected request: " + path);
  });
}

beforeEach(() => {
  vi.stubGlobal("sessionStorage", jsdom.window.sessionStorage);
  sessionStorage.clear();
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("scrollTo", vi.fn());
  startTab();
});
afterEach(() => vi.unstubAllGlobals());

it("повторяет тот же запрос после потери ответа и перезагрузки вкладки", async () => {
  const keys: string[] = [];
  mockApi(async (key) => {
    keys.push(key);
    if (keys.length === 1) throw new TypeError("response lost after commit");
    return Response.json(order);
  });
  const first = await loadShop();
  await expect(
    first.store.dispatch(first.submitOrder(draft)).unwrap(),
  ).rejects.toBeTruthy();

  const retry = await loadShop();
  await retry.store.dispatch(retry.submitOrder(draft)).unwrap();
  expect(keys[1]).toBe(keys[0]);
  expect(retry.store.getState().orders.confirmation).toBe(order.id);
  expect(JSON.parse(sessionStorage.getItem(roleKey)!).cart).toEqual({});

  retry.store.dispatch(retry.addItem(product.id));
  retry.store.dispatch(retry.updateDraft(draft));
  await retry.store.dispatch(retry.submitOrder(draft)).unwrap();
  expect(keys[2]).not.toBe(keys[0]);
});

it("сохраняет ключ до отправки и удерживает его при сбое записи подтверждения", async () => {
  const keys: string[] = [];
  mockApi(async (key) => {
    keys.push(key);
    return Response.json(order);
  });
  const first = await loadShop();
  const prototype: Storage = jsdom.window.Storage.prototype;
  const setItem = prototype.setItem;
  const write = vi.spyOn(prototype, "setItem");
  write.mockImplementation(function (this: Storage, key, value) {
    if (key.startsWith("na-polke:pending-order:")) throw Error("storage full");
    setItem.call(this, key, value);
  });
  await expect(
    first.store.dispatch(first.submitOrder(draft)).unwrap(),
  ).rejects.toBeTruthy();
  expect(keys).toHaveLength(0);

  write.mockImplementation(function (this: Storage, key, value) {
    if (key === roleKey) throw Error("storage full");
    setItem.call(this, key, value);
  });
  await first.store.dispatch(first.submitOrder(draft)).unwrap();
  write.mockRestore();
  const reloaded = await loadShop();
  await reloaded.store.dispatch(reloaded.submitOrder(draft)).unwrap();
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
});

it.each(["guest", "anna"] as const)(
  "учитывает владельца повтора для %s после замены сеанса",
  async (session) => {
    startTab(session);
    const keys: string[] = [];
    mockApi(async (key) => {
      keys.push(key);
      throw new TypeError("response lost");
    });
    const first = await loadShop();
    await first.store.dispatch(first.submitOrder(draft));
    sessionStorage.setItem(tokenKey, "replacement");
    const second = await loadShop();
    await second.store.dispatch(second.submitOrder(draft));
    expect(keys).toHaveLength(2);
    expect(keys[1] === keys[0]).toBe(session === "anna");
  },
);

it("сохраняет правки корзины и оставляет покупателя на выбранной странице", async () => {
  const response = deferred<Response>();
  const started = deferred<void>();
  mockApi(async () => {
    started.resolve();
    return response.promise;
  });
  const { store } = await loadShop();
  const { default: App } = await import("../App");
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/checkout"]}>
        <App />
      </MemoryRouter>
    </Provider>,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Оформить заказ" }),
  );
  await started.promise;
  fireEvent.click(screen.getByRole("link", { name: /^Корзина,/ }));
  fireEvent.click(
    await screen.findByRole("button", { name: /^Увеличить количество/ }),
  );
  await act(async () => response.resolve(Response.json(order)));
  expect(
    await screen.findByRole("heading", { name: "Ваша корзина" }),
  ).toBeVisible();
  expect(screen.getByText(/Корзина изменилась/)).toBeVisible();
  expect(screen.getByRole("link", { name: /IMP-1/ })).toBeVisible();
  expect(store.getState().cart[product.id]).toBe(2);
  expect(store.getState().draft).toEqual(draft);
  expect(JSON.parse(sessionStorage.getItem(roleKey)!).cart[product.id]).toBe(2);
});

it("запоздалый ответ одного покупателя оставляет корзину и историю другого покупателя без изменений", async () => {
  const response = deferred<Response>();
  const started = deferred<void>();
  mockApi(async () => {
    started.resolve();
    return response.promise;
  });
  const shop = await loadShop();
  const pending = shop.store.dispatch(shop.submitOrder(draft));
  await started.promise;
  shop.store.dispatch(shop.switchSession("ivan"));
  await shop.store.dispatch(shop.fetchProducts({})).unwrap();
  shop.store.dispatch(shop.addItem(product.id));
  response.resolve(Response.json(order));
  await pending;
  expect(shop.store.getState().cart[product.id]).toBe(1);
  expect(shop.store.getState().orders.items).toEqual([]);
  expect(shop.store.getState().orders.confirmation).toBeNull();
});
