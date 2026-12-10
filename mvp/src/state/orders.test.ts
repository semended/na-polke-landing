import { describe, it, expect } from "vitest";
import { ordersReducer, submitOrder } from "./orders";
import { switchSession } from "./shared";
import { products } from "../products";
const customer = { name: "Анна", phone: "+79000000000", comment: "" };
const order = {
  owner: "anna" as const,
  id: "IMP-TEST",
  createdAt: "2026-12-09",
  customer,
  items: [{ product: products[0], quantity: 2 }],
  total: 458,
};
describe("Состояние отправки заказа", () => {
  it("показывает ошибку и позволяет повторить отправку", () => {
    const saving = ordersReducer(
      undefined,
      submitOrder.pending("first", customer),
    );
    expect(saving.status).toBe("loading");
    const failed = ordersReducer(
      saving,
      submitOrder.rejected(null, "first", customer, "Цена изменилась"),
    );
    expect(failed.error).toBe("Цена изменилась");
    const retry = ordersReducer(
      failed,
      submitOrder.pending("second", customer),
    );
    const saved = ordersReducer(
      retry,
      submitOrder.fulfilled(order, "second", customer, {
        cart: {},
        draft: customer,
        attempt: { storageKey: "test", key: "second" },
      }),
    );
    expect(saved.confirmation).toBe(order.id);
    expect(saved.items).toEqual([order]);
    expect(saved.error).toBeNull();
    expect(ordersReducer(saved, switchSession("ivan")).items).toEqual([]);
  });
});
