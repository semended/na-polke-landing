import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { fetchProducts, useAppDispatch, useAppSelector } from "../store";
import { fetchOrders } from "../state/orders";

export function ShopData({ children }: { children: ReactNode }) {
  const dispatch = useAppDispatch();
  const { pathname } = useLocation();
  const session = useAppSelector((s) => s.session);
  const status = useAppSelector((s) => s.catalog.status);
  const hasInventory = useAppSelector((s) => s.inventory.length > 0);
  const error = useAppSelector((s) => s.catalog.error);
  const needsOrders = pathname.startsWith("/orders") || pathname === "/staff";
  const [loaded, setLoaded] = useState("");
  const [orderError, setOrderError] = useState("");
  const [attempt, retry] = useState(0);
  const scope = session + pathname;
  useEffect(() => {
    const request = dispatch(fetchProducts({}));
    return () => request.abort();
  }, [dispatch, session]);
  useEffect(() => {
    if (!needsOrders) return;
    let current = true;
    setLoaded("");
    setOrderError("");
    const load = dispatch(fetchOrders());
    load
      .unwrap()
      .then(() => {
        if (current) setLoaded(scope);
      })
      .catch((e) => {
        if (current) setOrderError(e.message || "Заказы не загрузились.");
      });
    return () => {
      current = false;
      load.abort();
    };
  }, [dispatch, scope, needsOrders, attempt]);
  useEffect(() => {
    if (pathname !== "/checkout" && pathname !== "/staff") return;
    const refresh = () => {
      void dispatch(fetchProducts({}));
      if (needsOrders) retry((i) => i + 1);
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [dispatch, pathname, needsOrders]);
  if (status === "failed" || (needsOrders && orderError))
    return (
      <section className="empty" role="alert">
        <h1>Данные не загрузились</h1>
        <p>{error || orderError}</p>
        <button
          className="btn"
          onClick={() => {
            void dispatch(fetchProducts({}));
            retry((i) => i + 1);
          }}
        >
          Повторить загрузку
        </button>
      </section>
    );
  if (
    status === "idle" ||
    (status === "loading" && !hasInventory) ||
    (needsOrders && loaded !== scope)
  )
    return (
      <div className="loading" role="status">
        <span className="spinner" />
        Загружаем магазин…
      </div>
    );
  return children;
}
