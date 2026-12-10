import type { Cart, Checkout, Session } from "./domain";

const key = "na-polke:fullstack:tab";
export const emptyDraft: Checkout = { name: "", phone: "", comment: "" };

export interface CheckoutDraft {
  cart: Cart;
  draft: Checkout;
}

export interface TabState extends CheckoutDraft {
  session: Session;
  confirmation: string | null;
}

export let storageReadFailed = false;

function parseCheckout(value: {
  cart?: Cart;
  draft?: Partial<Checkout>;
}): CheckoutDraft {
  const cart: Cart = {};
  for (const [id, qty] of Object.entries(value.cart || {})) {
    if (
      /^[a-z0-9][a-z0-9-]*$/.test(id) &&
      !Object.hasOwn(Object.prototype, id) &&
      Number.isInteger(qty) &&
      qty >= 1 &&
      qty <= 99
    )
      cart[id] = qty;
  }
  const draft = value.draft;
  return {
    cart,
    draft:
      draft &&
      typeof draft.name === "string" &&
      typeof draft.phone === "string" &&
      typeof draft.comment === "string"
        ? { name: draft.name, phone: draft.phone, comment: draft.comment }
        : emptyDraft,
  };
}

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
    const checkout = parseCheckout(tab);
    if (
      tab.session !== "guest" &&
      !sessionStorage.getItem("na-polke:api-token")
    ) {
      suspendCheckout(tab.session, checkout);
      return fresh;
    }
    return {
      ...checkout,
      session: tab.session,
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

function suspendedKey(profile: Session) {
  return "na-polke:interrupted-checkout:" + profile;
}

export function suspendCheckout(
  profile: Session,
  { cart, draft }: CheckoutDraft,
) {
  if (profile === "guest") return;
  try {
    sessionStorage.setItem(
      suspendedKey(profile),
      JSON.stringify({ cart, draft }),
    );
  } catch {
    window.dispatchEvent(new Event("storage-unavailable"));
  }
}

export function readSuspendedCheckout(profile: Session): CheckoutDraft | null {
  if (profile === "guest") return null;
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(suspendedKey(profile)) || "null",
    );
    return saved ? parseCheckout(saved) : null;
  } catch {
    return null;
  }
}

export function clearSuspendedCheckout(profile: Session) {
  sessionStorage.removeItem(suspendedKey(profile));
}
