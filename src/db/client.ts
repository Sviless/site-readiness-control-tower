import path from "node:path";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

const migrationsFolder = path.join(process.cwd(), "drizzle");

/** PostgreSQL compiled to WebAssembly: same SQL and migrations as production, nothing to install. */
export async function openLocalDatabase(dataDir?: string): Promise<Database> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const db = drizzle(new PGlite(dataDir), { schema });
  await migrate(db, { migrationsFolder });
  return db as unknown as Database;
}

async function open(): Promise<Database> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { Pool } = await import("pg");
    return drizzle(new Pool({ connectionString: url, max: 5 }), { schema });
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set for this deployment");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(".data", { recursive: true });
  return openLocalDatabase(".data/db");
}

// Kept on globalThis so hot reloads in development reuse one connection.
const store = globalThis as unknown as { __db?: Promise<Database> };

export function getDb(): Promise<Database> {
  store.__db ??= open().catch((error) => {
    store.__db = undefined;
    throw error;
  });
  return store.__db;
}
