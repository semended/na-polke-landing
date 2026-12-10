import { Link } from "react-router-dom";
import { useAppSelector } from "../store";

export function ChangedCheckoutNotice() {
  const id = useAppSelector((state) =>
    state.orders.checkoutChanged ? state.orders.confirmation : null,
  );
  if (!id) return null;
  return (
    <p role="status">
      <Link className="backlink" to={`/orders/${id}`}>
        Заказ № {id} оформлен.
      </Link>{" "}
      Корзина изменилась во время отправки. Проверьте её перед следующим
      заказом.
    </p>
  );
}
