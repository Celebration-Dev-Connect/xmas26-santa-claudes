// One database for local and deployed:
//   • Deployed: the Launchpad sets DATABASE_URL to your team's own Postgres database.
//   • On your laptop: no DATABASE_URL, so it uses PGlite, real Postgres running inside Node and
//     saved in ./.data (nothing to install). Set DATABASE_URL yourself to use any other Postgres.

import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import pg from "pg";
import * as schema from "./schema.ts";

export type Db = ReturnType<typeof drizzlePglite<typeof schema>>;

const CREATE_TABLES = sql`
  CREATE TABLE IF NOT EXISTS entries (
    id serial PRIMARY KEY,
    name text NOT NULL,
    message text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`;

function postgresPool(url: string): pg.Pool {
  // The Launchpad's database requires TLS. Its certificate isn't in Node's default list, and the
  // connection never leaves AWS's private network, so encrypt without verifying the certificate.
  const parsed = new URL(url);
  const needsTls = parsed.searchParams.get("sslmode") === "require";
  parsed.searchParams.delete("sslmode");
  return new pg.Pool({
    connectionString: parsed.toString(),
    ssl: needsTls ? { rejectUnauthorized: false } : undefined,
    max: 5,
  });
}

/** Open the database and make sure the tables exist. `dataDir` is for tests. */
export async function openDb(
  databaseUrl = process.env.DATABASE_URL,
  dataDir = "./.data/pglite",
): Promise<{ db: Db; kind: "postgres" | "local"; close: () => Promise<void> }> {
  if (databaseUrl) {
    const pool = postgresPool(databaseUrl);
    const db = drizzlePg(pool, { schema }) as unknown as Db;
    await db.execute(CREATE_TABLES);
    return { db, kind: "postgres", close: () => pool.end() };
  }
  if (!dataDir.includes("://")) mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzlePglite(client, { schema });
  await db.execute(CREATE_TABLES);
  return { db, kind: "local", close: () => client.close() };
}
