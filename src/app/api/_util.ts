import { NextResponse } from "next/server";

/** Turns thrown errors into a clear JSON message instead of a stack trace. */
export function handle<A extends unknown[]>(fn: (...a: A) => Promise<unknown>) {
  return async (...a: A) => {
    try {
      return NextResponse.json((await fn(...a)) ?? { ok: true }, { headers: { "cache-control": "no-store" } });
    } catch (e) {
      console.error(e);
      const msg = e instanceof Error ? e.message : String(e);
      return NextResponse.json({ error: msg }, { status: /not found/.test(msg) ? 404 : 400 });
    }
  };
}

export const UUID = /^[0-9a-f-]{36}$/i;
export function uuid(v: unknown, what: string) {
  if (typeof v !== "string" || !UUID.test(v)) throw new Error(`${what} must be an id`);
  return v;
}
