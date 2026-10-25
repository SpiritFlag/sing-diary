import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { migrationTarget } from "../src/lib/migration-target.ts";

const target = process.argv[2];
const config = migrationTarget(process.env, target);
const pool = new Pool({ connectionString: config.connectionString, max: 1, connectionTimeoutMillis: 10_000 });
try {
  const result = await pool.query("select current_database() as name");
  if (result.rows[0].name !== config.database) throw new Error("실제 DB 이름 불일치");
  await migrate(drizzle({ client: pool }), { migrationsFolder: "./drizzle" });
  console.log(`Migration complete: ${target} / ${config.database}`);
} catch {
  console.error("마이그레이션 실패. 승인된 대상과 스키마를 확인하세요. 비밀정보 포함 가능성이 있는 원본 오류는 출력하지 않습니다.");
  process.exitCode = 1;
} finally { await pool.end(); }
