import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { Staff } from "../pages/Staff";
import { Orders } from "../pages/Orders";
import { store, switchSession } from "../store";
import { ShopData } from "./ShopData";

function setup(path: "/staff" | "/orders", initialOrders: object[] = []) {
  const resources = {
    "/api/products": vi.fn(async () => Response.json([])),
    "/api/orders": vi.fn(async () => Response.json(initialOrders)),
  };
  vi.stubGlobal("fetch", (url: keyof typeof resources) => resources[url]());
  sessionStorage.setItem("na-polke:api-token", "test-session");
  store.dispatch(switchSession(path === "/staff" ? "staff" : "anna"));
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <ShopData>{path === "/staff" ? <Staff /> : <Orders />}</ShopData>
      </MemoryRouter>
    </Provider>,
  );
  return resources;
}

function delayedResponse() {
  let finish!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  return { response, finish };
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.removeItem("na-polke:api-token");
});

it.each(["/api/products", "/api/orders"] as const)(
  "сохраняет черновик товара при фоновом запросе %s, ошибке и повторной загрузке",
  async (path) => {
    const api = setup("/staff");
    fireEvent.click(
      await screen.findByRole("button", { name: "Добавить товар" }),
    );
    const name = () => screen.getByRole("textbox", { name: "Название" });
    fireEvent.change(name(), { target: { value: "Новый шоколад" } });

    const refresh = delayedResponse();
    api[path].mockReturnValueOnce(refresh.response);
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(api[path]).toHaveBeenCalledTimes(2));
    expect(name()).toHaveValue("Новый шоколад");

    await act(() =>
      refresh.finish(
        Response.json({ error: "Временно недоступно" }, { status: 503 }),
      ),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Временно недоступно",
    );
    expect(name()).toHaveValue("Новый шоколад");
    fireEvent.click(screen.getByRole("button", { name: "Повторить загрузку" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(api[path]).toHaveBeenCalledTimes(3);
    expect(name()).toHaveValue("Новый шоколад");
  },
);

it("скрывает заказы предыдущего профиля во время загрузки и ошибки нового профиля", async () => {
  const order = (owner: string) => ({
    id: "Заказ " + owner,
    owner,
    items: [],
    total: 0,
    createdAt: "2026-12-01T12:00:00Z",
  });
  const api = setup("/orders", [order("anna")]);
  await screen.findByRole("heading", { name: "Заказ anna" });
  const next = delayedResponse();
  api["/api/orders"].mockReturnValueOnce(next.response);
  act(() => {
    store.dispatch(switchSession("ivan"));
  });
  expect(screen.queryByText("Заказ anna")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("Загружаем");
  await act(() =>
    next.finish(Response.json({ error: "Нет связи" }, { status: 503 })),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Нет связи");
  expect(screen.queryByText("Заказ anna")).toBeNull();
  api["/api/orders"].mockResolvedValueOnce(Response.json([order("ivan")]));
  fireEvent.click(screen.getByRole("button", { name: "Повторить загрузку" }));
  await screen.findByRole("heading", { name: "Заказ ivan" });
  expect(screen.queryByText("Заказ anna")).toBeNull();
});
