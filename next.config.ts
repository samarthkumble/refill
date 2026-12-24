import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite ships WebAssembly and the Postgres driver opens sockets: load both from node_modules at runtime.
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
  // the schema is read from disk at runtime (PGlite) so it must ship with the functions
  outputFileTracingIncludes: { "/**": ["./db/schema.sql", "./eval/triage.jsonl", "./eval/triage-holdout.jsonl", "./eval/triage-global.jsonl", "./eval/room/days.json", "./eval/room/dev.json", "./eval/room/notes.json", "./eval/room/notes-fresh.json", "./eval/room/notes-fresh2.json"] },
};

export default nextConfig;
