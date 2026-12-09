import type { Cart, Checkout, Session } from "./domain";
const key = "na-polke:fullstack:tab";
export const emptyDraft: Checkout = { name: "", phone: "", comment: "" };
export interface TabState {
  session: Session;
  cart: Cart;
  draft: Checkout;
  confirmation: string | null;
}
export let storageReadFailed = false;
export function readTab(): TabState {
  const fresh: TabState = {
    session: "guest",
    cart: {},
    draft: emptyDraft,
    confirmation: null,
  };
  try {
    const tab = JSON.parse(sessionStorage.getItem(key) || "null");
    if (!tab || !["anna", "ivan", "guest", "staff"].includes(tab.session))
      return fresh;
    if (
      tab.session !== "guest" &&
      !sessionStorage.getItem("na-polke:api-token")
    )
      return fresh;
    const cart: Cart = {};
    for (const [id, qty] of Object.entries(tab.cart || {})) {
      if (
        /^[a-z0-9][a-z0-9-]*$/.test(id) &&
        !Object.hasOwn(Object.prototype, id) &&
        typeof qty === "number" &&
        Number.isInteger(qty) &&
        qty >= 1 &&
        qty <= 99
      )
        cart[id] = qty;
    }
    return {
      session: tab.session,
      cart,
      draft: ["name", "phone", "comment"].every(
        (k) => typeof tab.draft?.[k] === "string",
      )
        ? tab.draft
        : emptyDraft,
      confirmation:
        typeof tab.confirmation === "string" ? tab.confirmation : null,
    };
  } catch {
    storageReadFailed = true;
    return fresh;
  }
}
export function writeTab(tab: TabState) {
  sessionStorage.setItem(key, JSON.stringify(tab));
}
