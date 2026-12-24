import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ModelCall, ModelResult } from "./llm";

/** The small database surface the app uses, so the same SQL runs on Postgres (production) and PGlite (local, tests). */
export interface Db {
  q<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  end?: () => Promise<void>;
  /** Only the evaluation sets this: it answers or counts model calls made through this database. */
  model?: <T>(call: Omit<ModelCall<T>, "db">) => Promise<ModelResult<T>>;
}

const SCHEMA = () => readFileSync(join(process.cwd(), "db", "schema.sql"), "utf8");

/** Postgres via the `postgres` driver. Supabase's transaction pooler needs prepared statements off. */
export async function postgresDb(url: string, max = 5): Promise<Db> {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, {
    max, prepare: false, idle_timeout: 20, onnotice: () => {},
    // We pass JSON already stringified (as PGlite expects). The driver's default jsonb serializer would encode it
    // a second time and store a JSON *string*; pass strings through untouched instead.
    types: { jsonb: { to: 3802, from: [114, 3802], serialize: (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x)), parse: (x: string) => JSON.parse(x) } },
  });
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
  return Object.assign(wrap(pg as unknown as Q, false), { end: () => pg.close() });
}

const g = globalThis as unknown as { __refillDb?: Promise<Db> };

/** The app's database: Postgres when DATABASE_URL is set, otherwise an in-memory PGlite (schema applied). */
export function db(): Promise<Db> {
  g.__refillDb ??= (async () => {
    const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
    if (!url) return pgliteDb();
    const d = await postgresDb(url);
    await ensureSchema(d);
    return d;
  })().catch((e) => {
    g.__refillDb = undefined; // let the next request retry instead of caching the failure
    throw e;
  });
  return g.__refillDb;
}

/**
 * Applies the (idempotent) schema when it has changed since the database last saw it: a hash of schema.sql is kept
 * in schema_meta. An advisory lock stops concurrent cold starts from racing each other.
 */
async function ensureSchema(d: Db) {
  const hash = createHash("sha256").update(SCHEMA()).digest("hex").slice(0, 16);
  const current = async (q: Db) => {
    const [t] = await q.q<{ ok: boolean }>("select to_regclass('public.schema_meta') is not null as ok");
    if (!t?.ok) return null;
    const [r] = await q.q<{ hash: string }>("select hash from schema_meta limit 1");
    return r?.hash ?? null;
  };
  if ((await current(d)) === hash) return;
  await d.tx(async (t) => {
    await t.q("select pg_advisory_xact_lock(724001)");
    if ((await current(t)) === hash) return;
    await t.q(SCHEMA());
    await t.q("create table if not exists schema_meta (hash text not null)");
    await t.q("delete from schema_meta");
    await t.q("insert into schema_meta (hash) values ($1)", [hash]);
  });
}

/** Runs the schema on a Postgres database (used by the setup script; Supabase gets it as a migration). */
export async function applySchema(d: Db) {
  await d.q(SCHEMA());
}

export function must<T>(row: T | undefined, what: string): T {
  if (!row) throw new Error(`${what} not found`);
  return row;
}
