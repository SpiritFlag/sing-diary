import "server-only";
import { and, desc, eq, exists, ilike, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { createVisitSchema, dateSchema, idSchema, pageSchema, seoulDate } from "@/lib/diary-contract";
import type { DiaryDb } from "./db";
import { entries, songs, songVariants, visits } from "./schema";
import { notFound } from "./errors";
import { cursorFor, parseCursor, searchPattern } from "./diary-reads";

const visitFields = { id: visits.id, visitDate: visits.visitDate, place: visits.place, defaultBrand: visits.defaultBrand };

export async function createVisit(db: DiaryDb, ownerId: string, input: unknown) {
  const data = createVisitSchema.parse(input);
  const visitDate = data.visitDate ?? seoulDate();
  const [inserted] = await db.insert(visits).values({ ...data, ownerId, visitDate })
    .onConflictDoNothing({ target: [visits.ownerId, visits.visitDate] }).returning(visitFields);
  if (inserted) return { visit: inserted, created: true };
  const [existing] = await db.select(visitFields).from(visits).where(and(eq(visits.ownerId, ownerId), eq(visits.visitDate, visitDate)));
  return { visit: existing, created: false };
}

export async function getVisit(db: DiaryDb, ownerId: string, visitId: string) {
  idSchema.parse(visitId);
  const [visit] = await db.select(visitFields).from(visits).where(and(eq(visits.id, visitId), eq(visits.ownerId, ownerId)));
  return visit ?? notFound("VISIT");
}

export async function listVisits(db: DiaryDb, ownerId: string, input: unknown) {
  const page = pageSchema.parse(input);
  const cursor = parseCursor(page.cursor, z.object({ date: dateSchema, id: idSchema }));
  const matchingSongs = db.select({ id: entries.id }).from(entries)
    .innerJoin(songs, and(eq(songs.id, entries.songId), eq(songs.ownerId, ownerId)))
    .leftJoin(songVariants, and(eq(songVariants.songId, songs.id), eq(songVariants.ownerId, ownerId)))
    .where(and(eq(entries.ownerId, ownerId), eq(entries.visitId, visits.id), or(ilike(songs.displayTitle, searchPattern(page.q)), ilike(songs.artist, searchPattern(page.q)), ilike(songVariants.title, searchPattern(page.q)), ilike(songVariants.number, searchPattern(page.q)))));
  const items = await db.select(visitFields).from(visits).where(and(
    eq(visits.ownerId, ownerId),
    cursor ? or(lt(visits.visitDate, cursor.date), and(eq(visits.visitDate, cursor.date), lt(visits.id, cursor.id))) : undefined,
    page.month ? sql`${visits.visitDate} >= ${page.month + "-01"}::date and ${visits.visitDate} < (${page.month + "-01"}::date + interval '1 month')` : undefined,
    page.q ? or(ilike(visits.place, searchPattern(page.q)), exists(matchingSongs)) : undefined,
  )).orderBy(desc(visits.visitDate), desc(visits.id)).limit(page.limit + 1);
  const hasMore = items.length > page.limit;
  if (hasMore) items.pop();
  const last = items.at(-1);
  return { items, nextCursor: hasMore && last ? cursorFor({ date: last.visitDate, id: last.id }) : null };
}
