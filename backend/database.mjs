import postgres from "postgres";
import { products } from "../mvp/src/products.ts";

// The HTTP layer uses the same parameterized queries on both PostgreSQL engines.
export function connect(url) {
  const sql = postgres(url, { max: 1, prepare: false });
  const wrap = (connection) => ({
    rows: (query, args = []) => connection.unsafe(query, args),
  });
  return {
    ...wrap(sql),
    transaction: (work) => sql.begin((tx) => work(wrap(tx))),
  };
}

export async function seed(db) {
  await db.transaction(async (tx) => {
    const inserted = await tx.rows(
      "INSERT INTO na_polke.settings VALUES ('catalog-v1') ON CONFLICT DO NOTHING RETURNING key",
    );
    if (!inserted.length) return;
    await tx.rows(
      `INSERT INTO na_polke.products (id,data)
      SELECT p->>'id',p FROM jsonb_array_elements($1::text::jsonb) AS p`,
      [JSON.stringify(products)],
    );
  });
}
