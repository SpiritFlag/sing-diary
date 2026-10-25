import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { and, eq, inArray, sql } from "drizzle-orm";
import { databaseTarget } from "@/lib/config";
import { seoulDate } from "@/lib/diary-contract";
import * as schema from "@/server/schema";
import { createVisit, getVisit, listVisits } from "@/server/visits";
import { createSong, editSong, getSong, listSongs } from "@/server/songs";
import { getEntry, listEntries, registerNumber, saveScore, selectSong } from "@/server/entries";
import { visitSummary } from "@/server/diary-reads";

const target = databaseTarget(process.env, "test");
const pool = new Pool({ connectionString: target.connectionString, max: 12, connectionTimeoutMillis: 10_000 });
const db = drizzle({ client: pool, schema });
const owners = new Set<string>();
let activeOwner: string | null = null;
vi.doMock("@/server/auth", () => ({ authenticatedOwner: async () => activeOwner }));
vi.doMock("@/server/db", () => ({ getDb: () => db }));
const owner = () => { const id = `test:sd02:${randomUUID()}`; owners.add(id); return id; };
const visitFor = async (id: string, date = "2026-10-25", brand: "TJ" | "KY" = "KY") => (await createVisit(db, id, { visitDate: date, defaultBrand: brand })).visit;
const songFor = (id: string, displayTitle = "합성 노래") => createSong(db, id, { displayTitle });

beforeAll(async () => {
  const actual = await pool.query("select current_database() as name");
  expect(actual.rows[0].name).toBe("sing_diary_test");
});
afterAll(async () => {
  try {
    // Delete only this run's explicitly created synthetic owners, in the test DB.
    // Never truncate tables, drop schemas, or touch another test/user's rows.
    if (owners.size) {
      const ids = [...owners];
      await db.transaction(async tx => {
        await tx.delete(schema.entries).where(inArray(schema.entries.ownerId, ids));
        await tx.delete(schema.songVariants).where(inArray(schema.songVariants.ownerId, ids));
        await tx.delete(schema.songs).where(inArray(schema.songs.ownerId, ids));
        await tx.delete(schema.visits).where(inArray(schema.visits.ownerId, ids));
      });
    }
  } finally { await pool.end(); }
});

describe("real PostgreSQL data contract", () => {
  it("registers normalized numbers atomically and converges retries across visits", async () => {
    const a = owner(), visit = await visitFor(a), other = await visitFor(a, "2026-10-24");
    const responses = await Promise.all(Array.from({ length: 4 }, (_, i) => registerNumber(db, a, i % 2 ? other.id : visit.id, { brand: "KY", number: "00012345" })));
    expect(new Set(responses.map(r => r.entry.songId)).size).toBe(1);
    expect(new Set(responses.map(r => r.entryId)).size).toBe(2);
    const first = responses[0];
    await saveScore(db, a, first.entryId, { revision: 0, score: "98.765" });
    const retry = await registerNumber(db, a, visit.id, { brand: "KY", number: "12345" });
    expect(retry).toMatchObject({ created: false, entry: { score: "98.765", revision: 1 } });
    expect((await getSong(db, a, first.entry.songId)).variants).toEqual(expect.arrayContaining([expect.objectContaining({ brand: "KY", number: "12345", support: "available" }), expect.objectContaining({ brand: "TJ", number: null, support: "unknown" })]));
    expect((await listSongs(db, a, {})).items).toHaveLength(1);
    const tj = await registerNumber(db, a, visit.id, { brand: "TJ", number: "12345" });
    expect(tj.entry.songId).not.toBe(first.entry.songId);
    const b = owner();
    await expect(registerNumber(db, b, visit.id, { brand: "KY", number: "12345" })).rejects.toMatchObject({ code: "VISIT_NOT_FOUND" });
    expect((await listSongs(db, b, {})).items).toHaveLength(0);
  });

  it("rolls back a brand-number collision and preserves independently saved metadata", async () => {
    const a = owner(), visit = await visitFor(a);
    const first = await registerNumber(db, a, visit.id, { brand: "KY", number: "45678" });
    const second = await createSong(db, a, { displayTitle: "다른 곡" });
    await Promise.all([editSong(db, a, second.id, { field: "artist", value: "저장한 가수" }), editSong(db, a, second.id, { field: "title", brand: "TJ", value: "TJ 전용 제목" })]);
    await expect(editSong(db, a, second.id, { field: "number", brand: "KY", value: "0045678" })).rejects.toBeDefined();
    const current = await getSong(db, a, second.id);
    expect(current.artist).toBe("저장한 가수");
    expect(current.variants.find(v => v.brand === "TJ")?.title).toBe("TJ 전용 제목");
    expect(current.variants.find(v => v.brand === "KY")).toMatchObject({ number: null, support: "unknown" });
    await expect(editSong(db, a, first.entry.songId, { field: "support", brand: "KY", value: "unsupported" })).rejects.toMatchObject({ code: "NUMBER_SUPPORT_CONFLICT" });
    const b = owner(); await expect(editSong(db, b, second.id, { field: "artist", value: "다른 계정" })).rejects.toMatchObject({ code: "SONG_NOT_FOUND" });
    await editSong(db, a, second.id, { field: "support", brand: "KY", value: "unsupported" });
    await expect(selectSong(db, a, visit.id, { songId: second.id, brand: "KY" })).rejects.toMatchObject({ code: "SONG_UNSUPPORTED" });
  });

  it("rolls back the new song and both variants when the entry insert fails", async () => {
    const a = owner(), visit = await visitFor(a);
    await db.update(schema.visits).set({ lastPosition: 2147483647 }).where(and(eq(schema.visits.id, visit.id), eq(schema.visits.ownerId, a)));
    await expect(registerNumber(db, a, visit.id, { brand: "KY", number: "12345678" })).rejects.toBeDefined();
    expect((await listSongs(db, a, {})).items).toHaveLength(0);
    expect((await db.select().from(schema.songVariants).where(eq(schema.songVariants.ownerId, a)))).toHaveLength(0);
    expect((await listEntries(db, a, visit.id, {})).items).toHaveLength(0);
  });

  it("searches both brand titles, artist and normalized numbers and filters missing fields", async () => {
    const a = owner(), blank = await createSong(db, a, { variants: [{ brand: "KY", number: "76543", support: "available" }] });
    await editSong(db, a, blank.id, { field: "title", brand: "TJ", value: "TJ 별칭" });
    await editSong(db, a, blank.id, { field: "artist", value: "내 가수" });
    for (const q of ["TJ 별칭", "내 가수", "0076543"]) expect((await listSongs(db, a, { q })).items.map(s => s.id)).toContain(blank.id);
    expect((await listSongs(db, a, { brand: "KY", missing: "title" })).items.map(s => s.id)).toContain(blank.id);
    expect((await listSongs(db, a, { brand: "TJ", missing: "title" })).items).toHaveLength(0);
    expect((await listSongs(db, a, { brand: "KY", missing: "number" })).items).toHaveLength(0);
    expect((await listSongs(db, a, { brand: "TJ", missing: "unknown" })).items).toHaveLength(1);
    expect((await listSongs(db, a, { missing: "artist" })).items).toHaveLength(0);
    await editSong(db, a, blank.id, { field: "support", brand: "TJ", value: "unsupported" });
    expect((await listSongs(db, a, { brand: "TJ", missing: "unsupported" })).items).toHaveLength(1);
    const stranger = owner(); expect((await listSongs(db, stranger, { q: "76543" })).items).toHaveLength(0);
  });
  it("converges concurrent same-day visit creation without replacing metadata", async () => {
    const a = owner();
    const first = await createVisit(db, a, { visitDate: "2026-10-25", place: "처음 장소", defaultBrand: "KY" });
    const responses = await Promise.all(Array.from({ length: 8 }, () => createVisit(db, a, { visitDate: "2026-10-25", place: "재시도", defaultBrand: "TJ" })));
    expect(new Set(responses.map(r => r.visit.id))).toEqual(new Set([first.visit.id]));
    expect(responses.every(r => !r.created && r.visit.place === "처음 장소" && r.visit.defaultBrand === "KY")).toBe(true);
    const b = owner();
    expect((await visitFor(b)).id).not.toBe(first.visit.id);
    const fresh = owner();
    const simultaneous = await Promise.all(Array.from({ length: 8 }, () => createVisit(db, fresh, { defaultBrand: "TJ" })));
    expect(new Set(simultaneous.map(r => r.visit.id)).size).toBe(1);
    expect(simultaneous.filter(r => r.created)).toHaveLength(1);
    expect(simultaneous[0].visit.visitDate).toBe(seoulDate());
  });

  it("converges concurrent song selections and preserves an already saved score/brand", async () => {
    const a = owner(), visit = await visitFor(a), song = await songFor(a);
    const responses = await Promise.all(Array.from({ length: 8 }, () => selectSong(db, a, visit.id, { songId: song.id })));
    expect(new Set(responses.map(r => r.entryId)).size).toBe(1);
    expect(responses.filter(r => r.created)).toHaveLength(1);
    expect(responses[0].entry.score).toBeNull();
    const saved = await saveScore(db, a, responses[0].entryId, { score: "98.765", revision: 0 });
    await db.update(schema.songVariants).set({ support: "unsupported" }).where(and(eq(schema.songVariants.songId, song.id), eq(schema.songVariants.brand, "KY")));
    const retry = await selectSong(db, a, visit.id, { songId: song.id, brand: "TJ" });
    expect(retry.created).toBe(false);
    expect(retry.entry).toEqual(saved.entry);
    expect(retry.entry.brand).toBe("KY");
    expect(retry.summary).toMatchObject({ total: 1, scored: 1, pending: 0 });
  });

  it("serializes concurrent different-song appends without duplicate positions", async () => {
    const a = owner(), visit = await visitFor(a);
    const songs = await Promise.all(Array.from({ length: 8 }, (_, i) => songFor(a, `동시 곡 ${i}`)));
    const selected = await Promise.all(songs.map(song => selectSong(db, a, visit.id, { songId: song.id })));
    expect(selected.map(r => r.entry.position).sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect((await listEntries(db, a, visit.id, {})).items).toHaveLength(8);
    expect(await visitSummary(db, a, visit.visitDate)).toMatchObject({ total: 8, scored: 0, pending: 8 });
  });

  it("rejects stale revisions and allows only one of two competing score writes", async () => {
    const a = owner(), visit = await visitFor(a), song = await songFor(a);
    const selected = await selectSong(db, a, visit.id, { songId: song.id });
    const result = await Promise.allSettled([saveScore(db, a, selected.entryId, { score: "91.234", revision: 0 }), saveScore(db, a, selected.entryId, { score: "99.876", revision: 0 })]);
    expect(result.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const failure = result.find(r => r.status === "rejected") as PromiseRejectedResult;
    expect(failure.reason).toMatchObject({ code: "REVISION_CONFLICT", status: 409 });
    const current = await getEntry(db, a, selected.entryId);
    expect(current.revision).toBe(1);
    await expect(saveScore(db, a, selected.entryId, { score: "0", revision: 0 })).rejects.toMatchObject({ code: "REVISION_CONFLICT", details: { current: { score: current.score, revision: 1 } } });
    expect((await getEntry(db, a, selected.entryId)).score).toBe(current.score);
  });

  it("isolates every read/write and enforces owner composite FKs independently of API checks", async () => {
    const a = owner(), b = owner(), va = await visitFor(a), vb = await visitFor(b), sa = await songFor(a), sb = await songFor(b);
    const e = await selectSong(db, a, va.id, { songId: sa.id });
    await expect(getVisit(db, b, va.id)).rejects.toMatchObject({ code: "VISIT_NOT_FOUND" });
    await expect(getSong(db, b, sa.id)).rejects.toMatchObject({ code: "SONG_NOT_FOUND" });
    await expect(getEntry(db, b, e.entryId)).rejects.toMatchObject({ code: "ENTRY_NOT_FOUND" });
    await expect(listEntries(db, b, va.id, {})).rejects.toMatchObject({ code: "VISIT_NOT_FOUND" });
    await expect(selectSong(db, b, va.id, { songId: sb.id })).rejects.toMatchObject({ code: "VISIT_NOT_FOUND" });
    await expect(selectSong(db, b, vb.id, { songId: sa.id })).rejects.toMatchObject({ code: "SONG_NOT_FOUND" });
    await expect(saveScore(db, b, e.entryId, { score: "100", revision: 0 })).rejects.toMatchObject({ code: "ENTRY_NOT_FOUND" });
    expect((await listSongs(db, b, {})).items.map(s => s.id)).toEqual([sb.id]);
    expect((await listVisits(db, b, {})).items.map(v => v.id)).toEqual([vb.id]);
    expect(await visitSummary(db, b, va.visitDate)).toMatchObject({ total: 0, scored: 0 });
    await expect(pool.query("insert into entries(owner_id,visit_id,song_id,brand,position) values($1,$2,$3,'KY',2)", [b, va.id, sb.id])).rejects.toMatchObject({ code: "23503" });
    await expect(pool.query("insert into entries(owner_id,visit_id,song_id,brand,position) values($1,$2,$3,'KY',1)", [b, vb.id, sa.id])).rejects.toMatchObject({ code: "23503" });
    await expect(pool.query("update song_variants set owner_id=$1 where song_id=$2 and brand='KY'", [b, sa.id])).rejects.toMatchObject({ code: "23503" });
  });

  it("round-trips null, zero, 100 and exact KY decimals as strings", async () => {
    const a = owner(), visit = await visitFor(a, seoulDate()), song = await songFor(a);
    const e = await selectSong(db, a, visit.id, { songId: song.id });
    let revision = 0;
    for (const [score, expected] of [[null, null], ["0", "0.000"], ["100", "100.000"], ["98.765", "98.765"], ["0.001", "0.001"]]) {
      const saved = await saveScore(db, a, e.entryId, { score, revision: revision++ });
      expect(saved.entry.score).toBe(expected);
      expect(saved.todaySummary.scored).toBe(score === null ? 0 : 1);
    }
    const rows = await pool.query("select score::text as score from entries where id=$1", [e.entryId]);
    expect(rows.rows[0].score).toBe("0.001");
  });

  it("rejects invalid score input before PostgreSQL can round or coerce it", async () => {
    const a = owner(), visit = await visitFor(a), song = await songFor(a);
    const e = await selectSong(db, a, visit.id, { songId: song.id });
    for (const score of ["98.7654", "101", "100.001", "-1", "NaN", "1e2", " 99", "", 98.765]) await expect(saveScore(db, a, e.entryId, { score, revision: 0 })).rejects.toBeDefined();
    expect(await getEntry(db, a, e.entryId)).toMatchObject({ score: null, revision: 0 });
    await expect(pool.query("update entries set score=100.001 where id=$1", [e.entryId])).rejects.toMatchObject({ code: "23514" });
    await expect(pool.query("update entries set score='NaN'::numeric where id=$1", [e.entryId])).rejects.toMatchObject({ code: "23514" });
  });

  it("requires TJ integer strings at the API and database constraint boundaries", async () => {
    const a = owner(), visit = await visitFor(a, "2026-10-25", "TJ"), song = await songFor(a);
    const e = await selectSong(db, a, visit.id, { songId: song.id });
    for (const score of ["98.765", "98.000"]) await expect(saveScore(db, a, e.entryId, { score, revision: 0 })).rejects.toMatchObject({ code: "INVALID_SCORE" });
    expect((await saveScore(db, a, e.entryId, { score: "0", revision: 0 })).entry.score).toBe("0");
    expect((await saveScore(db, a, e.entryId, { score: "100", revision: 1 })).entry.score).toBe("100");
    await expect(pool.query("update entries set score=98.765 where id=$1", [e.entryId])).rejects.toMatchObject({ code: "23514" });
  });

  it("allows unknown/missing numbers, blocks explicit unsupported and does not consume a position", async () => {
    const a = owner(), visit = await visitFor(a);
    const unsupported = await createSong(db, a, { variants: [{ brand: "KY", support: "unsupported" }] });
    await expect(selectSong(db, a, visit.id, { songId: unsupported.id })).rejects.toMatchObject({ code: "SONG_UNSUPPORTED" });
    const unknown = await songFor(a);
    expect((await selectSong(db, a, visit.id, { songId: unknown.id })).entry.position).toBe(1);
    const availableMissing = await createSong(db, a, { variants: [{ brand: "KY", support: "available" }] });
    expect((await selectSong(db, a, visit.id, { songId: availableMissing.id })).entry.position).toBe(2);
  });

  it("preserves entry brand/date but displays current master metadata", async () => {
    const a = owner(), visit = await visitFor(a, "2026-10-24");
    const song = await createSong(db, a, { displayTitle: "공통 제목", variants: [{ brand: "KY", title: "KY 제목" }, { brand: "TJ", title: "TJ 제목" }] });
    const e = await selectSong(db, a, visit.id, { songId: song.id });
    expect((await getEntry(db, a, e.entryId)).title).toBe("KY 제목");
    await db.update(schema.songVariants).set({ title: "현재 KY 제목" }).where(and(eq(schema.songVariants.songId, song.id), eq(schema.songVariants.brand, "KY")));
    await db.update(schema.visits).set({ defaultBrand: "TJ" }).where(eq(schema.visits.id, visit.id));
    expect(await getEntry(db, a, e.entryId)).toMatchObject({ visitId: visit.id, brand: "KY", title: "현재 KY 제목" });
    await saveScore(db, a, e.entryId, { score: "98.765", revision: 0 });
    expect((await getVisit(db, a, visit.id)).visitDate).toBe("2026-10-24");
  });

  it("normalizes per-brand number uniqueness and rolls back the entire duplicate song transaction", async () => {
    const a = owner();
    await createSong(db, a, { displayTitle: "원곡", variants: [{ brand: "KY", number: "00123", support: "available" }] });
    await expect(createSong(db, a, { displayTitle: "중복 곡", variants: [{ brand: "KY", number: "123", support: "available" }] })).rejects.toBeDefined();
    expect((await listSongs(db, a, {})).items).toHaveLength(1);
    expect((await listSongs(db, a, { q: "중복 곡" })).items).toHaveLength(0);
    await createSong(db, a, { variants: [{ brand: "TJ", number: "123", support: "available" }] });
    await createSong(db, owner(), { variants: [{ brand: "KY", number: "123", support: "available" }] });
    expect((await listSongs(db, a, { q: "123" })).items).toHaveLength(2);
  });

  it("supports bounded stable cursors and literal search over owner-scoped current titles", async () => {
    const a = owner();
    const visited = await Promise.all(["2026-09-30", "2026-10-01", "2026-10-02"].map(date => visitFor(a, date)));
    const song = await createSong(db, a, { displayTitle: "100%_합성", artist: "테스트 가수", variants: [{ brand: "KY", title: "브랜드 제목" }] });
    await selectSong(db, a, visited[2].id, { songId: song.id });
    const first = await listVisits(db, a, { month: "2026-10", limit: 1 });
    expect(first.items[0].visitDate).toBe("2026-10-02");
    expect(first.nextCursor).not.toBeNull();
    const next = await listVisits(db, a, { month: "2026-10", limit: 1, cursor: first.nextCursor });
    expect(next.items[0].visitDate).toBe("2026-10-01");
    expect(next.nextCursor).toBeNull();
    expect((await listVisits(db, a, { q: "브랜드 제목" })).items.map(v => v.id)).toEqual([visited[2].id]);
    expect((await listSongs(db, a, { q: "%_" })).items.map(s => s.id)).toEqual([song.id]);
    await expect(listVisits(db, a, { cursor: "not-a-cursor" })).rejects.toMatchObject({ code: "INVALID_CURSOR" });
    await expect(listVisits(db, a, { limit: 51 })).rejects.toBeDefined();
    const song2 = await songFor(a, "둘째 합성");
    await selectSong(db, a, visited[2].id, { songId: song2.id });
    const entries1 = await listEntries(db, a, visited[2].id, { limit: 1 });
    const entries2 = await listEntries(db, a, visited[2].id, { limit: 1, cursor: entries1.nextCursor });
    expect(entries1.items[0].position).toBe(1);
    expect(entries2.items[0].position).toBe(2);
    expect(entries2.nextCursor).toBeNull();
    const songs1 = await listSongs(db, a, { limit: 1 });
    const songs2 = await listSongs(db, a, { limit: 1, cursor: songs1.nextCursor });
    expect(songs1.items[0].id).not.toBe(songs2.items[0].id);
  });

  it("enforces duplicate entry/position and invalid revision constraints directly", async () => {
    const a = owner(), visit = await visitFor(a), song = await songFor(a), song2 = await songFor(a);
    const e = await selectSong(db, a, visit.id, { songId: song.id });
    await expect(pool.query("insert into entries(owner_id,visit_id,song_id,brand,position) values($1,$2,$3,'KY',2)", [a, visit.id, song.id])).rejects.toMatchObject({ code: "23505" });
    await expect(pool.query("insert into entries(owner_id,visit_id,song_id,brand,position) values($1,$2,$3,'KY',1)", [a, visit.id, song2.id])).rejects.toMatchObject({ code: "23505" });
    await expect(pool.query("update entries set revision=-1 where id=$1", [e.entryId])).rejects.toMatchObject({ code: "23514" });
    expect((await db.execute(sql`select count(*)::int as count from entries where owner_id = ${a}`)).rows[0].count).toBe(1);
  });

  it("runs the actual HTTP handlers through create/select/score/retry/conflict against isolated Postgres", async () => {
    const visitsApi = await import("@/app/api/visits/route");
    const songsApi = await import("@/app/api/songs/route");
    const selectApi = await import("@/app/api/visits/[id]/entries/route");
    const scoreApi = await import("@/app/api/entries/[id]/score/route");
    const entryApi = await import("@/app/api/entries/[id]/route");
    const todayApi = await import("@/app/api/today/route");
    const request = (path: string, method: string, body?: unknown) => new Request(`http://localhost:3000${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    activeOwner = null;
    expect((await visitsApi.GET(request("/api/visits", "GET"))).status).toBe(401);
    activeOwner = owner();
    const visitResponse = await visitsApi.POST(request("/api/visits", "POST", { defaultBrand: "KY" }));
    expect(visitResponse.status).toBe(201);
    const visit = (await visitResponse.json()).visit;
    const songResponse = await songsApi.POST(request("/api/songs", "POST", { displayTitle: "HTTP 합성 곡" }));
    expect(songResponse.status).toBe(201);
    const song = await songResponse.json();
    const selectedResponse = await selectApi.POST(request(`/api/visits/${visit.id}/entries`, "POST", { songId: song.id }), { params: Promise.resolve({ id: visit.id }) });
    expect(selectedResponse.status).toBe(201);
    const selected = await selectedResponse.json();
    expect(selected).toMatchObject({ revision: 0, entry: { score: null }, todaySummary: { total: 1, pending: 1 } });
    const context = { params: Promise.resolve({ id: selected.entryId }) };
    const score = await scoreApi.PATCH(request(`/api/entries/${selected.entryId}/score`, "PATCH", { score: "98.765", revision: 0 }), context);
    expect(score.status).toBe(200);
    expect(await score.json()).toMatchObject({ entry: { score: "98.765", revision: 1 }, todaySummary: { scored: 1, pending: 0 } });
    const retry = await selectApi.POST(request(`/api/visits/${visit.id}/entries`, "POST", { songId: song.id }), { params: Promise.resolve({ id: visit.id }) });
    expect(retry.status).toBe(200);
    expect(await retry.json()).toMatchObject({ entryId: selected.entryId, entry: { score: "98.765", revision: 1 } });
    const stale = await scoreApi.PATCH(request(`/api/entries/${selected.entryId}/score`, "PATCH", { score: "0", revision: 0 }), context);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: { code: "REVISION_CONFLICT", details: { current: { revision: 1, score: "98.765" } } } });
    expect(await (await todayApi.GET(request("/api/today", "GET"))).json()).toMatchObject({ total: 1, scored: 1 });
    const forged = await visitsApi.POST(request("/api/visits", "POST", { defaultBrand: "TJ", ownerId: "forged" }));
    expect(forged.status).toBe(422);
    activeOwner = owner();
    expect((await entryApi.GET(request(`/api/entries/${selected.entryId}`, "GET"), context)).status).toBe(404);
    activeOwner = null;
  });

  it("serves number registration, field edits and missing filters through authenticated HTTP handlers", async () => {
    const numberApi = await import("@/app/api/visits/[id]/entries/number/route"), songApi = await import("@/app/api/songs/[id]/route"), songsApi = await import("@/app/api/songs/route");
    const a = owner(), visit = await visitFor(a), context = { params: Promise.resolve({ id: visit.id }) };
    const request = (path: string, method: string, body?: unknown) => new Request(`http://localhost:3000${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const path = `/api/visits/${visit.id}/entries/number`;
    activeOwner = null;
    expect((await numberApi.POST(request(path, "POST", { brand: "KY", number: "12345" }), context)).status).toBe(401);
    activeOwner = a;
    const created = await numberApi.POST(request(path, "POST", { brand: "KY", number: "0012345" }), context);
    expect(created.status).toBe(201); const result = await created.json();
    const retry = await numberApi.POST(request(path, "POST", { brand: "KY", number: "12345" }), context);
    expect(retry.status).toBe(200); expect((await retry.json()).entryId).toBe(result.entryId);
    const songContext = { params: Promise.resolve({ id: result.entry.songId }) }, songPath = `/api/songs/${result.entry.songId}`;
    const edited = await songApi.PATCH(request(songPath, "PATCH", { field: "displayTitle", value: "HTTP 번호 곡" }), songContext);
    expect(edited.status).toBe(200); expect((await edited.json()).displayTitle).toBe("HTTP 번호 곡");
    const filtered = await songsApi.GET(request("/api/songs?brand=TJ&missing=unknown&q=HTTP", "GET"));
    expect((await filtered.json()).items.map((s: { id: string }) => s.id)).toContain(result.entry.songId);
    expect((await songApi.PATCH(request(songPath, "PATCH", { field: "artist", value: "불법 추가 필드", ownerId: "forged" }), songContext)).status).toBe(422);
    activeOwner = owner();
    expect((await songApi.PATCH(request(songPath, "PATCH", { field: "artist", value: "다른 계정" }), songContext)).status).toBe(404);
    activeOwner = null;
  });
});
