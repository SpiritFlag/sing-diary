import "server-only";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { attachDatabasePool } from "@vercel/functions";
import { databaseTarget } from "@/lib/config";
import * as schema from "./schema";
import { measurePool } from "./metrics";

const globalDb = globalThis as typeof globalThis & { singDiaryPool?: Pool };

export function getDb() {
  // Validate even when the global pool already exists. No build-time connection.
  const { connectionString } = databaseTarget(process.env);
  if (globalDb.singDiaryPool && globalDb.singDiaryPool.options.connectionString !== connectionString) {
    throw new Error("DB 연결 설정이 바뀌었습니다. 이전 연결을 재사용하지 않도록 서버를 재시작하세요.");
  }
  if (!globalDb.singDiaryPool) {
    const pool = measurePool(new Pool({ connectionString, max: 5, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 10_000 }));
    pool.on("error", () => console.error("Sing Diary DB idle connection error"));
    attachDatabasePool(pool);
    globalDb.singDiaryPool = pool;
  }
  return drizzle({ client: globalDb.singDiaryPool, schema });
}

export type DiaryDb = ReturnType<typeof getDb>;
export type DiaryWriter = Pick<DiaryDb, "select" | "insert" | "update" | "transaction" | "execute">;
export type DiaryQuery = Pick<DiaryDb, "select" | "insert" | "update">;
