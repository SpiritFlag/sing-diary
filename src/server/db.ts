import "server-only";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { attachDatabasePool } from "@vercel/functions";
import { databaseTarget } from "@/lib/config";

const globalDb = globalThis as typeof globalThis & { singDiaryPool?: Pool };

export function getDb() {
  // Validate even when the global pool already exists. No build-time connection.
  const { connectionString } = databaseTarget(process.env);
  if (!globalDb.singDiaryPool) {
    const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 10_000 });
    pool.on("error", () => console.error("Sing Diary DB idle connection error"));
    attachDatabasePool(pool);
    globalDb.singDiaryPool = pool;
  }
  return drizzle({ client: globalDb.singDiaryPool });
}
