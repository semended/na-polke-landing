import type { Session } from "./domain";

const base = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");
const publicKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const tokenKey = "na-polke:api-token";

// Image requests use the public gateway key. They never need a shopper session.
export async function fetchProductPhoto(hash: string, signal: AbortSignal) {
  const response = await fetch(base + "/photos/" + encodeURIComponent(hash), {
    headers: publicKey ? { apikey: publicKey } : undefined,
    signal,
  });
  if (!response.ok) throw new Error("Не удалось загрузить фото.");
  return response.blob();
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function getSessionToken() {
  return sessionStorage.getItem(tokenKey);
}

export function hasToken() {
  return Boolean(getSessionToken());
}

export async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
  extra?: HeadersInit,
): Promise<T> {
  const token = getSessionToken();
  const headers = new Headers(extra);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (publicKey) headers.set("apikey", publicKey);
  if (token)
    headers.set(
      publicKey ? "X-Shop-Session" : "Authorization",
      "Bearer " + token,
    );
  let response: Response;
  try {
    response = await fetch(base + path, {
      method,
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error(
      "Не удалось связаться с магазином. Проверьте соединение и попробуйте ещё раз.",
    );
  }
  if (!response.ok) {
    const details = await response.json().catch(() => null);
    if (
      response.status === 401 &&
      token &&
      path !== "/session" &&
      sessionStorage.getItem(tokenKey) === token
    ) {
      sessionStorage.removeItem(tokenKey);
      window.dispatchEvent(new Event("session-expired"));
    }
    throw new ApiError(
      response.status,
      details?.error || "Магазин не смог выполнить запрос.",
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

let sessionChange = 0;

export async function openSession(profile: Session, password = "") {
  const change = ++sessionChange;
  function assertCurrent() {
    if (change !== sessionChange) throw new Error("Выбран другой профиль.");
  }
  const session = await request<{ token: string; profile: Session }>(
    "/session",
    "POST",
    { profile, password },
  );
  assertCurrent();
  if (hasToken())
    await request("/session", "DELETE").catch((error) => {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    });
  assertCurrent();
  sessionStorage.setItem(tokenKey, session.token);
  return session.profile;
}
