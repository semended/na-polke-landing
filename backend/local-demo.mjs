import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
// Fixed classroom accounts are available only on the loopback demo server.
process.env.HOST = "127.0.0.1";
delete process.env.DATABASE_URL;
process.env.DATABASE_PATH = fileURLToPath(
  new URL("./data/demo", import.meta.url),
);
process.env.CORS_ORIGINS = "http://127.0.0.1:5173,http://localhost:5173";
for (const role of ["staff", "anna", "ivan"]) {
  process.env["NA_POLKE_" + role.toUpperCase() + "_PASSWORD"] = "demo-" + role;
}
await mkdir(process.env.DATABASE_PATH, { recursive: true });
await import("./server.mjs");
