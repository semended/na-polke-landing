import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { fail } from "./shop.mjs";

const digest = (value) => createHash("sha256").update(value).digest();
const roles = new Set(["guest", "anna", "ivan", "staff"]);
export async function login(db, body, env) {
  const profile = body?.profile;
  if (!roles.has(profile)) fail(400, "Выберите профиль.");
  if (profile !== "guest") {
    const password = env("NA_POLKE_" + profile.toUpperCase() + "_PASSWORD");
    if (!password) fail(503, "Вход для этого профиля ещё не настроен.");
    if (
      typeof body.password !== "string" ||
      !timingSafeEqual(digest(body.password), digest(password))
    )
      fail(401, "Неверный пароль.");
  }
  const token = randomBytes(32).toString("hex");
  await db.rows("DELETE FROM na_polke.sessions WHERE expires <= $1", [
    Date.now(),
  ]);
  await db.rows("INSERT INTO na_polke.sessions VALUES ($1,$2,$3)", [
    digest(token).toString("hex"),
    profile,
    Date.now() + 86400000,
  ]);
  return { profile, token };
}

export async function identify(db, header) {
  if (!header) return null;
  if (!/^Bearer [a-f0-9]{64}$/.test(header))
    fail(401, "Войдите в профиль ещё раз.");
  const hash = digest(header.slice(7)).toString("hex");
  const [row] = await db.rows(
    "SELECT profile FROM na_polke.sessions WHERE digest=$1 AND expires>$2",
    [hash, Date.now()],
  );
  if (!row) fail(401, "Сеанс завершён. Войдите ещё раз.");
  return {
    profile: row.profile,
    digest: hash,
    owner: row.profile === "guest" ? hash : row.profile,
  };
}
