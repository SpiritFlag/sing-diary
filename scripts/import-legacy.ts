import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { inArray, sql } from "drizzle-orm";
import { parse } from "dotenv";
import { legacySnapshotSchema, planLegacyImport } from "../src/lib/legacy-import.ts";
import * as schema from "../src/server/schema.ts";

const mode = process.argv[2];
if (mode !== "rehearse" && mode !== "production") throw new Error("Explicit rehearse or production mode required");
const body = await fs.readFile(".local/migration/source-snapshot.json", "utf8");
const hash = createHash("sha256").update(body).digest("hex");
if (hash !== (await fs.readFile(".local/migration/source-snapshot.sha256", "utf8")).trim()) throw new Error("Snapshot integrity failure");
const ownerMap = JSON.parse(await fs.readFile(".local/migration/owner-map.json", "utf8"));
const source = legacySnapshotSchema.parse(JSON.parse(body));
const plan = planLegacyImport(source, ownerMap);
const exactDates = { songs: new Map(source.songs.map(r => [r.id, r.created_at])), visits: new Map(source.sessions.map(r => [r.id, r.created_at])), entries: new Map(source.entries.map(r => [r.id, r.created_at])) };
const micros = (value: string) => BigInt(Date.parse(value)) * 1000n + BigInt((value.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0").slice(3, 6) || "0");
const database = mode === "production" ? "sing_diary_production" : "sing_diary_migration_rehearsal";
const env = parse(await fs.readFile(mode === "production" ? ".local/deployment/database.env" : ".local/migration/rehearsal.env", "utf8"));
const url = new URL(mode === "production" ? env.DATABASE_URL : env.REHEARSAL_DATABASE_URL);
if (url.hostname.replace("-pooler.", ".") !== "ep-tiny-credit-aoi2ift4.c-2.ap-southeast-1.aws.neon.tech" || url.pathname !== `/${database}` || url.searchParams.get("sslmode") !== "verify-full") throw new Error("Unapproved destination");
url.hostname = url.hostname.replace("-pooler.", ".");
const owners = [...new Set(Object.values(ownerMap))] as string[];
if (!owners.length || owners.some(v => typeof v !== "string" || !v.startsWith("user_"))) throw new Error("Approved Universe owners required");
const clerk = parse(await fs.readFile(".local/deployment/production.env", "utf8"));
for (const owner of owners) {
  const r = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(owner)}`, { headers: { Authorization: `Bearer ${clerk.CLERK_SECRET_KEY}` } });
  if (!r.ok) throw new Error("Approved destination owner not found in Universe");
}
const pool = new Pool({ connectionString: url.toString(), max: 1, connectionTimeoutMillis: 10000 });
const db = drizzle({ client: pool, schema });
const canonical = (value: unknown): unknown => {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, k === "score" && v !== null ? Number(v).toFixed(3) : canonical(v)]));
  return value;
};
const encoded = (value: unknown) => JSON.stringify(canonical(value));
try {
  if ((await pool.query("select current_database() as name")).rows[0].name !== database) throw new Error("Destination database mismatch");
  if (mode === "production") {
    const receipt = JSON.parse(await fs.readFile(".local/migration/rehearse-receipt.json", "utf8"));
    if (receipt.snapshotSha256 !== hash || receipt.verified !== true || receipt.planSha256 !== createHash("sha256").update(encoded(plan)).digest("hex")) throw new Error("Verified rehearsal required for this exact plan");
  } else await migrate(db, { migrationsFolder: "./drizzle" });
  const inserted = { songs: 0, variants: 0, visits: 0, entries: 0 };
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('sing-diary-legacy-import-v1',0))`);
    const before = { songs: await tx.select().from(schema.songs), variants: await tx.select().from(schema.songVariants), visits: await tx.select().from(schema.visits), entries: await tx.select().from(schema.entries) };
    for (const key of ["songs", "variants", "visits", "entries"] as const) {
      const expected = plan[key] as unknown as Record<string, unknown>[];
      const current = before[key] as unknown as Record<string, unknown>[];
      const id = (row: Record<string, unknown>) => key === "variants" ? `${row.songId}:${row.brand}` : row.id;
      for (const row of expected) {
        const existing = current.find(r => id(r) === id(row));
        if (existing && encoded(existing) !== encoded(row)) throw new Error(`Existing ${key} collision; no overwrite allowed`);
      }
    }
    for (const visit of plan.visits) if (before.visits.some(v => v.ownerId === visit.ownerId && v.visitDate === visit.visitDate && v.id !== visit.id)) throw new Error("New app already has a visit on a source date; review merge first");
    const freshSongs = plan.songs.filter(row => !before.songs.some(r => r.id === row.id));
    const freshVariants = plan.variants.filter(row => !before.variants.some(r => r.songId === row.songId && r.brand === row.brand));
    const freshVisits = plan.visits.filter(row => !before.visits.some(r => r.id === row.id));
    const freshEntries = plan.entries.filter(row => !before.entries.some(r => r.id === row.id));
    if (freshSongs.length) await tx.insert(schema.songs).values(freshSongs.map(row => ({ ...row, createdAt: sql`${exactDates.songs.get(row.id)}::timestamptz` })));
    if (freshVariants.length) await tx.insert(schema.songVariants).values(freshVariants);
    if (freshVisits.length) await tx.insert(schema.visits).values(freshVisits.map(row => ({ ...row, createdAt: sql`${exactDates.visits.get(row.id)}::timestamptz` })));
    if (freshEntries.length) await tx.insert(schema.entries).values(freshEntries.map(row => ({ ...row, createdAt: sql`${exactDates.entries.get(row.id)}::timestamptz` })));
    Object.assign(inserted, { songs: freshSongs.length, variants: freshVariants.length, visits: freshVisits.length, entries: freshEntries.length });
    const actual = { songs: await tx.select().from(schema.songs).where(inArray(schema.songs.id, plan.songs.map(s => s.id))), variants: await tx.select().from(schema.songVariants).where(inArray(schema.songVariants.songId, plan.songs.map(s => s.id))), visits: await tx.select().from(schema.visits).where(inArray(schema.visits.id, plan.visits.map(v => v.id))), entries: await tx.select().from(schema.entries).where(inArray(schema.entries.id, plan.entries.map(e => e.id))) };
    for (const key of ["songs", "variants", "visits", "entries"] as const) {
      const sort = (rows: unknown[]) => rows.map(encoded).sort();
      if (JSON.stringify(sort(actual[key])) !== JSON.stringify(sort(plan[key]))) throw new Error(`Full ${key} reconciliation failed; transaction rolled back`);
    }
    const precise = {
      songs: await tx.select({ id: schema.songs.id, value: sql<string>`${schema.songs.createdAt}::text` }).from(schema.songs).where(inArray(schema.songs.id, plan.songs.map(s => s.id))),
      visits: await tx.select({ id: schema.visits.id, value: sql<string>`${schema.visits.createdAt}::text` }).from(schema.visits).where(inArray(schema.visits.id, plan.visits.map(s => s.id))),
      entries: await tx.select({ id: schema.entries.id, value: sql<string>`${schema.entries.createdAt}::text` }).from(schema.entries).where(inArray(schema.entries.id, plan.entries.map(s => s.id))),
    };
    for (const key of ["songs", "visits", "entries"] as const) if (precise[key].some(row => micros(row.value) !== micros(exactDates[key].get(row.id)!))) throw new Error("Exact source timestamp reconciliation failed");
    // Preserve every pre-existing row, including records created in the new app.
    const after = { songs: await tx.select().from(schema.songs), variants: await tx.select().from(schema.songVariants), visits: await tx.select().from(schema.visits), entries: await tx.select().from(schema.entries) };
    for (const key of ["songs", "variants", "visits", "entries"] as const) if (!before[key].every(row => after[key].some(other => encoded(other) === encoded(row)))) throw new Error("Pre-existing row changed; transaction rolled back");
  }, { isolationLevel: "serializable" });
  const receipt = { mode, database, snapshotSha256: hash, planSha256: createHash("sha256").update(encoded(plan)).digest("hex"), verified: true, inserted, total: Object.fromEntries(Object.entries(plan).map(([k, rows]) => [k, rows.length])), occurredAt: new Date().toISOString() };
  await fs.writeFile(`.local/migration/${mode}-receipt.json`, JSON.stringify(receipt, null, 2));
  console.log(JSON.stringify(receipt));
} catch {
  console.error("Legacy import failed. No existing rows are overwritten. Check input, collisions and destination; raw data/errors are not printed.");
  process.exitCode = 1;
} finally { await pool.end(); }
