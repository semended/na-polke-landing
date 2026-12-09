import {
  createAsyncThunk,
  createSelector,
  createSlice,
} from "@reduxjs/toolkit";
import { validateCheckout, type Order, type Checkout } from "../domain";
import { request, openSession, hasToken, ApiError } from "../api";
import { fetchProducts } from "./catalog";
import { initialTab, switchSession } from "./shared";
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
    return profile;
  },
);

let pendingReceipt: { basket: string; key: string } | undefined;
export const submitOrder = createAsyncThunk<Order, Checkout, ThunkConfig>(
  "orders/submit",
  async (customer, { getState, dispatch, rejectWithValue }) => {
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
      if (!hasToken()) await openSession("guest");
      const basket = JSON.stringify([state.session, body]);
      if (pendingReceipt?.basket !== basket)
        pendingReceipt = { basket, key: crypto.randomUUID() };
      const order = await request<Order>("/orders", "POST", body, {
        "Idempotency-Key": pendingReceipt.key,
      });
      pendingReceipt = undefined;
      return order;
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
        state.items.unshift(action.payload);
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
