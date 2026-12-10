import {
  createAsyncThunk,
  createSelector,
  createSlice,
} from "@reduxjs/toolkit";
import {
  validateCheckout,
  type Cart,
  type Order,
  type Checkout,
} from "../domain";
import {
  request,
  openSession,
  hasToken,
  getSessionToken,
  ApiError,
} from "../api";
import { fetchProducts } from "./catalog";
import { readSuspendedCheckout, clearSuspendedCheckout } from "../storage";
import { initialTab, restoreCheckout, switchSession } from "./shared";
import type { OrdersState, RootState, ThunkConfig } from "./shared";

export const fetchOrders = createAsyncThunk<Order[], void, ThunkConfig>(
  "orders/fetch",
  async () => (hasToken() ? request<Order[]>("/orders") : []),
);

export const loginProfile = createAsyncThunk(
  "session/login",
  async (
    input: { profile: RootState["session"]; password: string },
    { dispatch },
  ) => {
    const profile = await openSession(input.profile, input.password);
    dispatch(switchSession(profile));
    const saved = readSuspendedCheckout(profile);
    if (saved) {
      dispatch(restoreCheckout(saved));
      clearSuspendedCheckout(profile);
    }
    return profile;
  },
);

type OrderAttempt = { storageKey: string; key: string };
type SubmissionMeta = { cart: Cart; draft: Checkout; attempt: OrderAttempt };

async function orderAttempt(
  owner: string,
  basket: string,
): Promise<OrderAttempt> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([owner, basket])),
  );
  const fingerprint = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const storageKey = "na-polke:pending-order:" + fingerprint;
  try {
    const existing = sessionStorage.getItem(storageKey);
    if (existing) return { storageKey, key: existing };
    const key = crypto.randomUUID();
    sessionStorage.setItem(storageKey, key);
    return { storageKey, key };
  } catch {
    throw new Error(
      "Разрешите сохранение данных в этой вкладке, чтобы безопасно отправить заказ повторно.",
    );
  }
}

export function forgetOrderAttempt({ storageKey, key }: OrderAttempt) {
  if (sessionStorage.getItem(storageKey) === key)
    sessionStorage.removeItem(storageKey);
}

export const submitOrder = createAsyncThunk<
  Order,
  Checkout,
  ThunkConfig & { fulfilledMeta: SubmissionMeta }
>(
  "orders/submit",
  async (
    customer,
    { getState, dispatch, requestId, rejectWithValue, fulfillWithValue },
  ) => {
    const state = getState();
    if (Object.keys(validateCheckout(customer)).length)
      return rejectWithValue("Проверьте контактные данные.");
    const items = Object.entries(state.cart).map(([id, quantity]) => ({
      id,
      quantity,
      price: state.inventory.find((p) => p.id === id)?.price,
    }));
    if (!items.length) return rejectWithValue("В корзине пока нет товаров.");
    if (items.some((item) => item.price === undefined))
      return rejectWithValue("Проверьте наличие товаров.");
    const body = { customer, items };
    try {
      if (!hasToken() && state.session === "guest") await openSession("guest");
      const token = getSessionToken();
      if (!token) return rejectWithValue("Войдите в профиль ещё раз.");
      const owner = state.session === "guest" ? token : state.session;
      const basket = JSON.stringify([
        customer.name,
        customer.phone,
        customer.comment,
        [...items].sort((a, b) => a.id.localeCompare(b.id)),
      ]);
      const attempt = await orderAttempt(owner, basket);
      if (
        getState().orders.requestId !== requestId ||
        getSessionToken() !== token
      )
        return rejectWithValue("Сеанс изменился. Проверьте корзину.");
      const order = await request<Order>("/orders", "POST", body, {
        "Idempotency-Key": attempt.key,
      });
      return fulfillWithValue(order, {
        cart: state.cart,
        draft: state.draft,
        attempt,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409)
        await dispatch(fetchProducts({}));
      return rejectWithValue(
        error instanceof Error ? error.message : "Не удалось сохранить заказ.",
      );
    }
  },
  { condition: (_, { getState }) => getState().orders.status !== "loading" },
);

const ordersSlice = createSlice({
  name: "orders",
  initialState: {
    items: [],
    confirmation: initialTab.confirmation,
    status: "idle",
    error: null,
  } as OrdersState,
  reducers: {},
  extraReducers: (builder) =>
    builder
      .addCase(fetchOrders.fulfilled, (state, action) => {
        state.items = action.payload;
      })
      .addCase(switchSession, (state) => {
        state.items = [];
        delete state.checkoutChanged;
        state.confirmation = null;
        state.status = "idle";
        state.error = null;
        delete state.requestId;
      })
      .addCase(submitOrder.pending, (state, action) => {
        state.status = "loading";
        state.error = null;
        state.requestId = action.meta.requestId;
      })
      .addCase(submitOrder.fulfilled, (state, action) => {
        if (state.requestId !== action.meta.requestId) return;
        state.items = [
          action.payload,
          ...state.items.filter((order) => order.id !== action.payload.id),
        ];
        state.status = "idle";
        state.confirmation = action.payload.id;
        delete state.requestId;
      })
      .addCase(submitOrder.rejected, (state, action) => {
        if (state.requestId !== action.meta.requestId) return;
        state.status = "failed";
        state.error = action.payload || "Не удалось сохранить заказ.";
        delete state.requestId;
      }),
});

export const selectVisibleOrders = createSelector(
  (state: RootState) => state.orders.items,
  (state: RootState) => state.session,
  (orders, session) => {
    if (session === "staff") return orders;
    if (session === "guest") return [];
    return orders.filter((order) => order.owner === session);
  },
);

export function selectAccessibleOrder(state: RootState, id?: string) {
  if (state.session === "guest" && id === state.orders.confirmation) {
    return state.orders.items.find(
      (order) => order.id === id && order.owner === "guest",
    );
  }
  return selectVisibleOrders(state).find((order) => order.id === id);
}

export const ordersReducer = ordersSlice.reducer;
