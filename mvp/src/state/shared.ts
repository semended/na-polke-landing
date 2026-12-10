import { createAction } from "@reduxjs/toolkit";
import type { Cart, Checkout, Order, Product, Session } from "../domain";
import { readTab, type CheckoutDraft } from "../storage";

export const initialTab = readTab();
export const switchSession = createAction<Session>("session/switched");

export const restoreCheckout = createAction<CheckoutDraft>("checkout/restored");
export const expireSession = createAction("session/expired");

export interface CatalogState {
  items: Product[];
  status: "idle" | "loading" | "succeeded" | "failed";
  error: string | null;
}

export interface OrdersState {
  items: Order[];
  status: "idle" | "loading" | "failed";
  error: string | null;
  confirmation: string | null;
  requestId?: string;
  checkoutChanged?: boolean;
}

export interface RootState {
  inventory: Product[];
  session: Session;
  cart: Cart;
  catalog: CatalogState;
  orders: OrdersState;
  draft: Checkout;
}

export type ThunkConfig = { state: RootState; rejectValue: string };

export function tabState(state: RootState) {
  return {
    cart: state.cart,
    draft: state.draft,
    session: state.session,
    confirmation: state.orders.confirmation,
  };
}
