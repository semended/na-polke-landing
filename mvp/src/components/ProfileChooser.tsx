import { useState } from "react";
import type { Session } from "../domain";
import { profileNames } from "../profileOptions";
import "../styles/staff.css";

export function ProfileChooser({
  session,
  onChoose,
}: {
  session: Session;
  onChoose: (profile: Session, password: string) => void | Promise<void>;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function enter(profile: Session) {
    if (profile !== "guest" && !password) {
      setError("Введите пароль выбранного профиля.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onChoose(profile, password);
      setPassword("");
    } catch (e) {
      setError(
        typeof e === "object" && e && "message" in e
          ? String(e.message)
          : "Не удалось войти.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Вход в магазин</h1>
          <p>
            Выберите свой профиль и введите пароль. Для гостевого заказа вход не
            нужен.
          </p>
        </div>
      </div>
      <section className="work-panel profile-panel">
        <h2>Сейчас вы — {profileNames[session]}</h2>
        <p>
          Покупатели видят свои заказы. Сотрудник видит заявки магазина и может
          обновлять каталог.
        </p>
        <label className="field">
          Пароль
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="work-actions" aria-label="Профили магазина">
          <button
            className="btn secondary"
            disabled={busy}
            onClick={() => enter("anna")}
          >
            Войти как Анна
          </button>
          <button
            className="btn secondary"
            disabled={busy}
            onClick={() => enter("ivan")}
          >
            Войти как Иван
          </button>
          <button
            className="btn"
            disabled={busy}
            onClick={() => enter("staff")}
          >
            Войти как сотрудник
          </button>
        </div>
        <button
          className="work-link"
          disabled={busy}
          onClick={() => enter("guest")}
        >
          {session === "guest" ? "Продолжить как гость" : "Выйти из профиля"}
        </button>
      </section>
    </>
  );
}
