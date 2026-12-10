import { afterEach, expect, it, vi } from "vitest";
import { openSession, request, getSessionToken } from "../api";
import {
  addItem,
  fetchProducts,
  store,
  switchSession,
  updateDraft,
} from "../store";
import { emptyDraft, readTab } from "../storage";
import { loginProfile } from "./orders";
import { products } from "../products";

const draft = { name: "Анна", phone: "+79000000000", comment: "После шести" };

afterEach(() => {
  store.dispatch(switchSession("guest"));
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it("возвращает прерванное оформление только после повторного входа владельца", async () => {
  store.dispatch(switchSession("anna"));
  sessionStorage.setItem("na-polke:api-token", "old");
  store.dispatch(fetchProducts.fulfilled([products[0]], "catalog", {}));
  store.dispatch(addItem(products[0].id));
  store.dispatch(updateDraft(draft));

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options: RequestInit) => {
      if (url.endsWith("/orders"))
        return Response.json({ error: "Сеанс истёк" }, { status: 401 });
      if (options.method === "DELETE")
        return new Response(null, { status: 204 });
      const { profile } = JSON.parse(String(options.body));
      return Response.json({ profile, token: "test-token-" + profile });
    }),
  );

  await expect(request("/orders")).rejects.toThrow("Сеанс истёк");
  expect(store.getState()).toMatchObject({
    session: "guest",
    cart: {},
    draft: emptyDraft,
  });
  expect(readTab().draft).toEqual(emptyDraft);
  await store
    .dispatch(loginProfile({ profile: "ivan", password: "demo" }))
    .unwrap();
  expect(store.getState().draft).toEqual(emptyDraft);
  await store
    .dispatch(loginProfile({ profile: "anna", password: "demo" }))
    .unwrap();
  expect(readTab()).toMatchObject({
    session: "anna",
    cart: { [products[0].id]: 1 },
    draft,
  });
});

it("запоздалый ответ гостевого входа не заменяет новый профиль", async () => {
  let finishGuest!: (response: Response) => void;
  const guest = new Promise<Response>((resolve) => {
    finishGuest = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockReturnValueOnce(guest)
      .mockResolvedValueOnce(
        Response.json({ profile: "anna", token: "current" }),
      ),
  );
  const first = openSession("guest");
  await openSession("anna", "demo");
  finishGuest(Response.json({ profile: "guest", token: "stale" }));
  await expect(first).rejects.toThrow("Выбран другой профиль");
  expect(getSessionToken()).toBe("current");
});
