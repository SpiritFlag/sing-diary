import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { DiaryQuery } from "./db";
import { entries, songs, songVariants, visits } from "./schema";
import { DiaryError } from "./errors";
import { seoulDate } from "@/lib/diary-contract";

export function parseCursor<T>(raw: string | undefined, schema: z.ZodType<T>): T | undefined {
  if (!raw) return undefined;
  try { return schema.parse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8"))); }
  catch { throw new DiaryError("INVALID_CURSOR", 400, "목록 위치가 올바르지 않습니다."); }
}
export const cursorFor = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
export const searchPattern = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

export function entryDto(entry: typeof entries.$inferSelect) {
  const { ownerId: _ownerId, createdAt: _createdAt, ...rest } = entry;
  void _ownerId; void _createdAt;
  return { ...rest, score: entry.score === null ? null : entry.brand === "TJ" ? entry.score.split(".")[0] : entry.score };
}

export async function entryView(db: DiaryQuery, ownerId: string, entryId: string) {
  const [row] = await db.select({ entry: entries, displayTitle: songs.displayTitle, artist: songs.artist, title: songVariants.title, number: songVariants.number, support: songVariants.support })
    .from(entries).innerJoin(songs, and(eq(songs.id, entries.songId), eq(songs.ownerId, ownerId)))
    .leftJoin(songVariants, and(eq(songVariants.songId, entries.songId), eq(songVariants.brand, entries.brand), eq(songVariants.ownerId, ownerId)))
    .where(and(eq(entries.id, entryId), eq(entries.ownerId, ownerId)));
  if (!row) return undefined;
  return { ...entryDto(row.entry), title: row.title || row.displayTitle || row.number || "제목 미입력", artist: row.artist, number: row.number, support: row.support ?? "unknown" };
}

export async function visitSummary(db: DiaryQuery, ownerId: string, visitDate = seoulDate()) {
  const [row] = await db.select({
    visitId: visits.id, visitDate: visits.visitDate,
    total: sql<number>`count(${entries.id})::int`,
    scored: sql<number>`count(${entries.id}) filter (where ${entries.score} is not null)::int`,
    pending: sql<number>`count(${entries.id}) filter (where ${entries.id} is not null and ${entries.score} is null)::int`,
  }).from(visits).leftJoin(entries, and(eq(entries.visitId, visits.id), eq(entries.ownerId, ownerId)))
    .where(and(eq(visits.ownerId, ownerId), eq(visits.visitDate, visitDate))).groupBy(visits.id);
  return row ?? { visitId: null, visitDate, total: 0, scored: 0, pending: 0 };
}
