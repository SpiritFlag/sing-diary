import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { databaseTarget } from "@/lib/config";
import { seoulDate } from "@/lib/diary-contract";
import { songHistory, songRankings } from "@/server/history";
import * as schema from "@/server/schema";

const owner = `test:history:${randomUUID()}`, stranger = `test:history:${randomUUID()}`;
const target = databaseTarget(process.env, "test"), pool = new Pool({ connectionString: target.connectionString, max: 5 });
const db = drizzle({ client: pool, schema });
const songs = [randomUUID(), randomUUID(), randomUUID()];
const day = (ago: number) => new Date(Date.parse(`${seoulDate()}T00:00:00Z`) - ago * 86_400_000).toISOString().slice(0, 10);
let activeOwner: string | null = owner;
vi.mock("@/server/auth", () => ({ authenticatedOwner: async () => activeOwner }));
vi.mock("@/server/db", () => ({ getDb: () => db }));

beforeAll(async () => {
  expect((await pool.query("select current_database() as name")).rows[0].name).toBe("sing_diary_test");
  const rows = [
    ...[[1, null], [2, "0"], [3, "90.123"], [4, "99.999"], [90, "100"], [400, "10"], [-1, "100"]].map(([ago, score]) => ({ songId: songs[0], brand: "KY" as const, ago: Number(ago), score: score as string | null })),
    { songId: songs[0], brand: "TJ" as const, ago: 5, score: "100" }, { songId: songs[0], brand: "TJ" as const, ago: 6, score: "80" },
    ...[2, 3].map(ago => ({ songId: songs[1], brand: "KY" as const, ago, score: "100" })),
    ...[5, 6, 7].map(ago => ({ songId: songs[2], brand: "KY" as const, ago, score: "98" })),
  ];
  const visits = new Map([...new Set(rows.map(r => r.ago))].map(ago => [ago, randomUUID()])), positions = new Map<number, number>();
  await db.transaction(async tx => {
    await tx.insert(schema.songs).values(songs.map((id, i) => ({ id, ownerId: owner, displayTitle: `합성 이력 곡 ${i}` })));
    await tx.insert(schema.songVariants).values(songs.flatMap(songId => (["KY", "TJ"] as const).map(brand => ({ ownerId: owner, songId, brand }))));
    await tx.insert(schema.visits).values([...visits].map(([ago, id]) => ({ id, ownerId: owner, visitDate: day(ago), defaultBrand: "KY" as const, place: `합성 ${ago}일 전`, lastPosition: rows.filter(row => row.ago === ago).length })));
    await tx.insert(schema.entries).values(rows.map(row => { const position = (positions.get(row.ago) ?? 0) + 1; positions.set(row.ago, position); return { ownerId: owner, visitId: visits.get(row.ago)!, songId: row.songId, brand: row.brand, score: row.score, position }; }));
  });
});
afterAll(async () => {
  try { await db.transaction(async tx => {
    await tx.delete(schema.entries).where(eq(schema.entries.ownerId, owner));
    await tx.delete(schema.songVariants).where(eq(schema.songVariants.ownerId, owner));
    await tx.delete(schema.songs).where(eq(schema.songs.ownerId, owner));
    await tx.delete(schema.visits).where(eq(schema.visits.ownerId, owner));
  }); } finally { await pool.end(); }
});

it("uses visit dates, separates devices and counts null/zero correctly", async () => {
  const result = await songHistory(db, owner, songs[0], { brand: "KY", period: "90", limit: 2 });
  expect(result.range).toMatchObject({ from: day(89), to: day(0) });
  expect(result.summary).toEqual(expect.arrayContaining([
    expect.objectContaining({ brand: "KY", total: 4, scored: 3, average: "63.374", best: "99.999", lastVisit: day(1), lastScore: "0.000", lastScoredDate: day(2) }),
    expect.objectContaining({ brand: "TJ", total: 2, scored: 2, average: "90.000", best: "100", lastScore: "100", lastScoredDate: day(5) }),
  ]));
  expect(result.items.map(r => r.score)).toEqual([null, "0.000"]);
  const second = await songHistory(db, owner, songs[0], { brand: "KY", period: "90", limit: 2, cursor: result.nextCursor });
  expect(second.items.map(r => r.score)).toEqual(["90.123", "99.999"]);
  expect(second.nextCursor).toBeNull();
  const tj = await songHistory(db, owner, songs[0], { brand: "TJ" }); expect(tj.items.map(r => r.score)).toEqual(["100", "80"]);
  const all = await songHistory(db, owner, songs[0], { period: "all" });
  expect(all.summary.find(r => r.brand === "KY")).toMatchObject({ total: 6, scored: 5, average: "60.024" });
  expect(all.items.every(r => r.visitDate <= day(0))).toBe(true);
  const year = await songHistory(db, owner, songs[0], { period: "365" });
  expect(year.summary.find(r => r.brand === "KY")).toMatchObject({ total: 5, scored: 4, average: "72.531" });
});

it("distinguishes frequency from scored averages with a visible three-sample threshold", async () => {
  const frequent = await songRankings(db, owner, { sort: "frequent", brand: "KY" });
  expect(frequent.items.map(r => r.songId)).toEqual([songs[0], songs[2], songs[1]]);
  expect(frequent.items[0]).toMatchObject({ total: 4, scored: 3, average: "63.374" });
  const score = await songRankings(db, owner, { sort: "score", brand: "KY" });
  expect(score.minimumScoreSamples).toBe(3);
  expect(score.items.map(r => r.songId)).toEqual([songs[2], songs[0]]);
  expect(score.items[0].average).toBe("98.000");
  expect((await songRankings(db, owner, { sort: "score", brand: "TJ" })).items).toHaveLength(0);
  expect((await songRankings(db, owner, { limit: 1 })).items).toHaveLength(1);
  expect((await songRankings(db, stranger, {})).items).toHaveLength(0);
  await expect(songHistory(db, stranger, songs[0], {})).rejects.toMatchObject({ code: "SONG_NOT_FOUND" });
  await expect(songHistory(db, owner, songs[0], { cursor: "broken" })).rejects.toMatchObject({ code: "INVALID_CURSOR" });
  await expect(songRankings(db, owner, { period: "forever" })).rejects.toBeDefined();
});

it("enforces authentication, ownership, strict inputs and private caching at the HTTP boundary", async () => {
  const historyApi = await import("@/app/api/songs/[id]/history/route"), statsApi = await import("@/app/api/stats/route");
  const req = (path: string) => new Request(`http://localhost:3000${path}`), ctx = { params: Promise.resolve({ id: songs[0] }) };
  activeOwner = null;
  expect((await historyApi.GET(req("/api/songs/id/history"), ctx)).status).toBe(401);
  expect((await statsApi.GET(req("/api/stats"))).status).toBe(401);
  activeOwner = stranger;
  expect((await historyApi.GET(req("/api/songs/id/history"), ctx)).status).toBe(404);
  expect((await (await statsApi.GET(req("/api/stats"))).json()).items).toHaveLength(0);
  activeOwner = owner;
  const response = await historyApi.GET(req("/api/songs/id/history?brand=TJ"), ctx);
  expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect((await response.json()).items.map((r: { brand: string }) => r.brand)).toEqual(["TJ", "TJ"]);
  expect((await statsApi.GET(req("/api/stats?ownerId=forged"))).status).toBe(422);
  expect((await statsApi.GET(req("/api/stats?limit=999"))).status).toBe(422);
});
