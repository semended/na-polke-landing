// A fresh PostgreSQL instance in memory for this Playwright run.
process.env.DATABASE_PATH = "memory://";
delete process.env.DATABASE_URL;
Object.assign(process.env, {
  PORT: "4180",
  HOST: "127.0.0.1",
  CORS_ORIGINS: "http://127.0.0.1:4173",
  NA_POLKE_STAFF_PASSWORD: "stage4-test-staff",
  NA_POLKE_ANNA_PASSWORD: "stage4-test-anna",
  NA_POLKE_IVAN_PASSWORD: "stage4-test-ivan",
});
await import("../../backend/server.mjs");
