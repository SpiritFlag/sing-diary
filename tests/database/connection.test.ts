import { describe, expect, it } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { databaseTarget } from "@/lib/config";

// A missing connection must FAIL the explicit test:db command, never silently skip.
describe("isolated PostgreSQL connection", () => {
  it("connects with pg + Drizzle to the approved test DB and rolls back", async () => {
    const target = databaseTarget(process.env, "test");
    const pool = new Pool({ connectionString: target.connectionString, max: 1, connectionTimeoutMillis: 10_000 });
    try {
      const db = drizzle({ client: pool });
      const result = await db.execute(sql`select current_database() as name`);
      expect(result.rows[0].name).toBe(target.database);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("CREATE TEMP TABLE foundation_probe (score numeric(6,3)) ON COMMIT DROP");
        await client.query("INSERT INTO foundation_probe VALUES ($1)", ["98.765"]);
        const stored = await client.query("SELECT score FROM foundation_probe");
        expect(stored.rows[0].score).toBe("98.765");
      } finally { await client.query("ROLLBACK"); client.release(); }
    } finally { await pool.end(); }
  });
});
