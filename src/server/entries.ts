import "server-only";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { idSchema, registerNumberSchema, scoreSchema, selectSongSchema, seoulDate, validScoreForBrand } from "@/lib/diary-contract";
import { createSong } from "./songs";
import type { DiaryDb, DiaryWriter } from "./db";
import { entries, songs, songVariants, visits } from "./schema";
import { DiaryError, notFound } from "./errors";
import { cursorFor, entryDto, entryView, parseCursor, visitSummary } from "./diary-reads";
import { getVisit } from "./visits";

export async function getEntry(db: DiaryDb, ownerId: string, entryId: string) {
  idSchema.parse(entryId);
  return await entryView(db, ownerId, entryId) ?? notFound("ENTRY");
}

export async function selectSong(db: DiaryWriter, ownerId: string, visitId: string, input: unknown) {
  idSchema.parse(visitId);
  const data = selectSongSchema.parse(input);
  return db.transaction(async tx => {
    // Serialize appends per visit. A retry checks the existing entry before any write.
    const [visit] = await tx.select().from(visits).where(and(eq(visits.id, visitId), eq(visits.ownerId, ownerId))).for("update");
    if (!visit) return notFound("VISIT");
    const [song] = await tx.select({ id: songs.id }).from(songs).where(and(eq(songs.id, data.songId), eq(songs.ownerId, ownerId)));
    if (!song) return notFound("SONG");
    let [entry] = await tx.select().from(entries).where(and(eq(entries.visitId, visitId), eq(entries.songId, data.songId), eq(entries.ownerId, ownerId)));
    const created = !entry;
    if (!entry) {
      const brand = data.brand ?? visit.defaultBrand;
      const [variant] = await tx.select().from(songVariants).where(and(eq(songVariants.songId, song.id), eq(songVariants.ownerId, ownerId), eq(songVariants.brand, brand)));
      if (variant?.support === "unsupported") throw new DiaryError("SONG_UNSUPPORTED", 422, "이 기기에서 미지원으로 표시한 곡입니다.");
      const position = visit.lastPosition + 1;
      [entry] = await tx.insert(entries).values({ ownerId, visitId, songId: song.id, brand, position }).returning();
      await tx.update(visits).set({ lastPosition: position }).where(and(eq(visits.id, visitId), eq(visits.ownerId, ownerId)));
    }
    const summary = await visitSummary(tx, ownerId, visit.visitDate);
    const todaySummary = visit.visitDate === seoulDate() ? summary : await visitSummary(tx, ownerId);
    return { entry: entryDto(entry), entryId: entry.id, revision: entry.revision, created, summary, todaySummary };
  });
}

export async function saveScore(db: DiaryDb, ownerId: string, entryId: string, input: unknown) {
  idSchema.parse(entryId);
  const data = scoreSchema.parse(input);
  const [existing] = await db.select().from(entries).where(and(eq(entries.id, entryId), eq(entries.ownerId, ownerId)));
  if (!existing) return notFound("ENTRY");
  if (!validScoreForBrand(data.score, existing.brand)) throw new DiaryError("INVALID_SCORE", 422, "TJ는 0~100 정수, KY는 0~100 소수 셋째 자리까지 입력하세요.");
  const [updated] = await db.update(entries).set({ score: data.score, revision: sql`${entries.revision} + 1` })
    .where(and(eq(entries.id, entryId), eq(entries.ownerId, ownerId), eq(entries.revision, data.revision))).returning();
  if (!updated) {
    const current = await getEntry(db, ownerId, entryId);
    throw new DiaryError("REVISION_CONFLICT", 409, "다른 요청이 먼저 저장되었습니다. 현재 기록을 확인하세요.", { current });
  }
  return { entry: entryDto(updated), todaySummary: await visitSummary(db, ownerId) };
}

export async function registerNumber(db: DiaryDb, ownerId: string, visitId: string, input: unknown) {
  idSchema.parse(visitId);
  const data = registerNumberSchema.parse(input);
  return db.transaction(async tx => {
    const [visit] = await tx.select({ id: visits.id }).from(visits).where(and(eq(visits.id, visitId), eq(visits.ownerId, ownerId))).for("update");
    if (!visit) return notFound("VISIT");
    // Serialize this owner's normalized brand/number across visits, including response-loss retries.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify([ownerId, data.brand, data.number])}, 0))`);
    const [known] = await tx.select({ songId: songVariants.songId }).from(songVariants).where(and(eq(songVariants.ownerId, ownerId), eq(songVariants.brand, data.brand), eq(songVariants.number, data.number)));
    const songId = known?.songId ?? (await createSong(tx, ownerId, { variants: [{ ...data, support: "available" }] })).id;
    return selectSong(tx, ownerId, visitId, { songId, brand: data.brand });
  });
}

const entriesPage = z.strictObject({ limit: z.coerce.number().int().min(1).max(50).default(30), cursor: z.string().max(300).optional() });
export async function listEntries(db: DiaryDb, ownerId: string, visitId: string, input: unknown) {
  const visit = await getVisit(db, ownerId, visitId);
  const page = entriesPage.parse(input);
  const cursor = parseCursor(page.cursor, z.number().int().positive());
  const items = await db.select({ entry: entries, displayTitle: songs.displayTitle, artist: songs.artist, title: songVariants.title, number: songVariants.number, support: songVariants.support })
    .from(entries).innerJoin(songs, and(eq(songs.id, entries.songId), eq(songs.ownerId, ownerId)))
    .leftJoin(songVariants, and(eq(songVariants.songId, entries.songId), eq(songVariants.brand, entries.brand), eq(songVariants.ownerId, ownerId)))
    .where(and(eq(entries.ownerId, ownerId), eq(entries.visitId, visitId), cursor ? gt(entries.position, cursor) : undefined))
    .orderBy(asc(entries.position)).limit(page.limit + 1);
  const hasMore = items.length > page.limit;
  if (hasMore) items.pop();
  return { visit, items: items.map(row => ({ ...entryDto(row.entry), title: row.title || row.displayTitle || row.number || "제목 미입력", artist: row.artist, number: row.number, support: row.support ?? "unknown" })), nextCursor: hasMore ? cursorFor(items.at(-1)!.entry.position) : null };
}
