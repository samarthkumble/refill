import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The small database surface the app uses, so the same SQL runs on Postgres (production) and PGlite (local, tests). */
export interface Db {
  q<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}

const SCHEMA = () => readFileSync(join(process.cwd(), "db", "schema.sql"), "utf8");

/** Postgres via the `postgres` driver. Supabase's transaction pooler needs prepared statements off. */
export async function postgresDb(url: string, max = 5): Promise<Db> {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { max, prepare: false, idle_timeout: 20, onnotice: () => {} });
  type Conn = { unsafe: (t: string, p: never[]) => Promise<unknown>; begin?: (fn: (t: Conn) => Promise<unknown>) => Promise<unknown> };
  const wrap = (s: Conn, inTx: boolean): Db => ({
    q: async (text, params = []) => (await s.unsafe(text, params as never[])) as never,
    tx: async (fn) => (inTx || !s.begin ? fn(wrap(s, true)) : ((await s.begin((t) => fn(wrap(t, true)))) as never)),
  });
  return Object.assign(wrap(sql as unknown as Conn, false), { end: () => sql.end() });
}

/** In-process Postgres (WebAssembly). Used when DATABASE_URL is not set, so the app runs with no setup at all. */
export async function pgliteDb(): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { btree_gist } = await import("@electric-sql/pglite/contrib/btree_gist");
  const pg = new PGlite({ extensions: { btree_gist } });
  await pg.exec(SCHEMA());
  type Q = { query: (t: string, p?: unknown[]) => Promise<{ rows: unknown[] }> };
  const wrap = (c: Q, inTx: boolean): Db => ({
    q: async (text, params = []) => (await c.query(text, params)).rows as never,
    tx: async (fn) => (inTx ? fn(wrap(c, true)) : pg.transaction((t) => fn(wrap(t as Q, true)))),
  });
  return wrap(pg as unknown as Q, false);
}

const g = globalThis as unknown as { __refillDb?: Promise<Db> };

/** The app's database: Postgres when DATABASE_URL is set, otherwise an in-memory PGlite (schema applied). */
export function db(): Promise<Db> {
  g.__refillDb ??= process.env.DATABASE_URL ? postgresDb(process.env.DATABASE_URL) : pgliteDb();
  return g.__refillDb;
}

/** Runs the schema on a Postgres database (used by the setup script; Supabase gets it as a migration). */
export async function applySchema(d: Db) {
  await d.q(SCHEMA());
}

export function must<T>(row: T | undefined, what: string): T {
  if (!row) throw new Error(`${what} not found`);
  return row;
}
