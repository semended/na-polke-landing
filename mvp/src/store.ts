import {
  combineReducers,
  configureStore,
  createSlice,
  type Middleware,
  type PayloadAction,
  type UnknownAction,
} from "@reduxjs/toolkit";
import { useDispatch, useSelector } from "react-redux";
import { canBuy, cartTotal, type Checkout, type Session } from "./domain";
import { emptyDraft, suspendCheckout, writeTab } from "./storage";
import { catalogReducer, inventoryReducer } from "./state/catalog";
import { forgetOrderAttempt, ordersReducer, submitOrder } from "./state/orders";
import {
  initialTab,
  restoreCheckout,
  expireSession,
  switchSession,
  tabState,
  type RootState,
} from "./state/shared";

export {
  catalogReducer,
  fetchProducts,
  saveProduct,
  selectPublicProducts,
} from "./state/catalog";
export {
  selectAccessibleOrder,
  selectVisibleOrders,
  submitOrder,
} from "./state/orders";
export { switchSession, type RootState } from "./state/shared";

const cartSlice = createSlice({
  name: "cart",
  initialState: initialTab.cart,
  reducers: {
    addItem(state, { payload: id }: PayloadAction<string>) {
      state[id] = Math.min(99, (state[id] ?? 0) + 1);
    },
    decreaseItem(state, { payload: id }: PayloadAction<string>) {
      if (state[id] > 1) state[id]--;
      else delete state[id];
    },
    removeItem(state, { payload: id }: PayloadAction<string>) {
      delete state[id];
    },
  },
  extraReducers: (builder) =>
    builder
      .addCase(restoreCheckout, (_, action) => action.payload.cart)
      .addCase(switchSession, () => ({})),
});

export const { addItem, decreaseItem, removeItem } = cartSlice.actions;

const draftSlice = createSlice({
  name: "draft",
  initialState: initialTab.draft,
  reducers: {
    updateDraft: (_, action: PayloadAction<Checkout>) => action.payload,
  },
  extraReducers: (builder) =>
    builder
      .addCase(restoreCheckout, (_, action) => action.payload.draft)
      .addCase(switchSession, () => emptyDraft),
});

export const { updateDraft } = draftSlice.actions;
export const cartReducer = cartSlice.reducer;

const reducers = combineReducers({
  cart: cartReducer,
  catalog: catalogReducer,
  orders: ordersReducer,
  draft: draftSlice.reducer,
  inventory: inventoryReducer,
  session: (state: Session = initialTab.session, action: UnknownAction) =>
    switchSession.match(action) ? action.payload : state,
});

const rootReducer = (
  state: RootState | undefined,
  action: UnknownAction,
): RootState => {
  if (state && expireSession.match(action)) {
    const guest = reducers(state, switchSession("guest"));
    return state.session === "guest"
      ? { ...guest, cart: state.cart, draft: state.draft }
      : guest;
  }
  if (state && switchSession.match(action) && action.payload === state.session)
    return state;
  if (state && submitOrder.fulfilled.match(action)) {
    if (state.orders.requestId !== action.meta.requestId) return state;
    const completed = reducers(state, action);
    if (state.cart !== action.meta.cart || state.draft !== action.meta.draft)
      return {
        ...completed,
        orders: { ...completed.orders, checkoutChanged: true },
      };
    return {
      ...completed,
      cart: {},
      draft: emptyDraft,
      orders: { ...completed.orders, checkoutChanged: false },
    };
  }
  if (state && addItem.match(action)) {
    const product = state.inventory.find((item) => item.id === action.payload);
    if (!product || !canBuy(product)) return state;
  }
  return reducers(state, action);
};

const persistTab: Middleware<object, RootState> =
  (api) => (next) => (action) => {
    const before = api.getState();
    const result = next(action);
    const after = api.getState();
    if (
      before.cart !== after.cart ||
      before.draft !== after.draft ||
      before.session !== after.session ||
      before.orders.confirmation !== after.orders.confirmation
    ) {
      try {
        writeTab(tabState(after));
        if (submitOrder.fulfilled.match(action))
          forgetOrderAttempt(action.meta.attempt);
      } catch {
        window.dispatchEvent(new Event("storage-unavailable"));
      }
    }
    return result;
  };

export const store = configureStore({
  reducer: rootReducer,
  middleware: (defaults) => defaults().concat(persistTab),
});
window.addEventListener("session-expired", () => {
  const state = store.getState();
  suspendCheckout(state.session, state);
  store.dispatch(expireSession());
});

export type AppDispatch = typeof store.dispatch;
export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();

export const selectCount = (state: RootState) =>
  Object.values(state.cart).reduce((sum, count) => sum + count, 0);
export const selectTotal = (state: RootState) =>
  cartTotal(state.cart, state.inventory);

export const selectHasUnavailableItem = (state: RootState) =>
  Object.keys(state.cart).some((id) => {
    const p = state.inventory.find((product) => product.id === id);
    return !p || !canBuy(p);
  });
