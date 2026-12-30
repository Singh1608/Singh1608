// The database. Anything with `query(sql, params) -> { rows }` works, which is
// how the tests run the same SQL on an in-process Postgres.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

let shared = null;

export async function openDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is not set");
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
  // An idle connection dropped by the server must not crash the process.
  pool.on("error", (err) => console.error("database connection dropped:", err.message));
  return { query: (sql, params) => pool.query(sql, params), close: () => pool.end() };
}

// One pool per function instance, reused between requests.
export async function sharedDb() {
  shared ||= openDb();
  try { return await shared; } catch (err) { shared = null; throw err; }
}

export async function migrate(db) {
  const sql = readFileSync(fileURLToPath(new URL("./schema.sql", import.meta.url)), "utf8");
  // One statement at a time, because the parameterised protocol takes only one.
  const bare = sql.replace(/--.*$/gm, "");
  for (const statement of bare.split(";").map((s) => s.trim()).filter(Boolean)) await db.query(statement);
}
