import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { fetchProducts, useAppDispatch, useAppSelector } from "../store";
import { fetchOrders } from "../state/orders";

export function ShopData({ children }: { children: ReactNode }) {
  const session = useAppSelector((s) => s.session);
  return <SessionData key={session}>{children}</SessionData>;
}

function SessionData({ children }: { children: ReactNode }) {
  const dispatch = useAppDispatch();
  const { pathname } = useLocation();
  const status = useAppSelector((s) => s.catalog.status);
  const [hasCatalog, setHasCatalog] = useState(false);
  const error = useAppSelector((s) => s.catalog.error);
  const needsOrders = pathname.startsWith("/orders") || pathname === "/staff";
  const [loaded, setLoaded] = useState("");
  const [orderError, setOrderError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (status === "succeeded") setHasCatalog(true);
  }, [status]);
  useEffect(() => {
    const request = dispatch(fetchProducts({}));
    return () => request.abort();
  }, [dispatch, attempt]);
  useEffect(() => {
    if (!needsOrders) return;
    let current = true;
    setOrderError("");
    const load = dispatch(fetchOrders());
    load
      .unwrap()
      .then(() => {
        if (current) setLoaded(pathname);
      })
      .catch((e) => {
        if (current) setOrderError(e.message || "Заказы не загрузились.");
      });
    return () => {
      current = false;
      load.abort();
    };
  }, [dispatch, pathname, needsOrders, attempt]);
  useEffect(() => {
    if (pathname !== "/checkout" && pathname !== "/staff") return;
    const refresh = () => retry((i) => i + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [pathname]);
  const ready =
    (hasCatalog || status === "succeeded") &&
    (!needsOrders || loaded === pathname);
  const failure = (status === "failed" && error) || (needsOrders && orderError);
  return (
    <>
      {failure && (
        <section className="empty" role="alert">
          <h1>
            {ready ? "Не удалось обновить данные" : "Данные не загрузились"}
          </h1>
          <p>{failure}</p>
          <button className="btn" onClick={() => retry((i) => i + 1)}>
            Повторить загрузку
          </button>
        </section>
      )}
      {ready
        ? children
        : !failure && (
            <div className="loading" role="status">
              <span className="spinner" />
              Загружаем магазин…
            </div>
          )}
    </>
  );
}
