import "server-only";
import { and, asc, desc, eq, gte, lt, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { dateSchema, idSchema, type Brand } from "@/lib/diary-contract";
import { historyPeriod, historyQuerySchema, minimumScoreSamples, rankingQuerySchema } from "@/lib/history-contract";
import type { DiaryDb } from "./db";
import { entries, songs, songVariants, visits } from "./schema";
import { cursorFor, parseCursor } from "./diary-reads";
import { getSong } from "./songs";

const totals = {
  total: sql<number>`count(*)::int`, scored: sql<number>`count(${entries.score})::int`,
  average: sql<string | null>`round(avg(${entries.score}), 3)::text`,
  best: sql<string | null>`max(${entries.score})::text`,
  lastVisit: sql<string>`max(${visits.visitDate})::text`,
  lastScore: sql<string | null>`(array_agg(${entries.score} order by ${visits.visitDate} desc, ${entries.id} desc) filter (where ${entries.score} is not null))[1]::text`,
  lastScoredDate: sql<string | null>`(array_agg(${visits.visitDate} order by ${visits.visitDate} desc, ${entries.id} desc) filter (where ${entries.score} is not null))[1]::text`,
};
const scoreFor = (score: string | null, brand: Brand) => score === null ? null : brand === "TJ" ? score.split(".")[0] : score;
function periodWhere(ownerId: string, range: ReturnType<typeof historyPeriod>) {
  return and(eq(entries.ownerId, ownerId), lte(visits.visitDate, range.to), range.from ? gte(visits.visitDate, range.from) : undefined);
}
const visitJoin = (ownerId: string) => and(eq(visits.id, entries.visitId), eq(visits.ownerId, ownerId));

export async function songHistory(db: DiaryDb, ownerId: string, songId: string, input: unknown) {
  idSchema.parse(songId);
  const page = historyQuerySchema.parse(input), range = historyPeriod(page.period);
  const cursor = parseCursor(page.cursor, z.strictObject({ date: dateSchema, id: idSchema }));
  const { memo: _memo, ...song } = await getSong(db, ownerId, songId);
  void _memo;
  const base = and(periodWhere(ownerId, range), eq(entries.songId, songId));
  const summary = await db.select({ brand: entries.brand, ...totals }).from(entries).innerJoin(visits, visitJoin(ownerId))
    .where(base).groupBy(entries.brand).orderBy(asc(entries.brand));
  const items = await db.select({ id: entries.id, visitId: entries.visitId, visitDate: visits.visitDate, place: visits.place, brand: entries.brand, score: entries.score })
    .from(entries).innerJoin(visits, visitJoin(ownerId)).where(and(base, eq(entries.brand, page.brand), cursor ? or(lt(visits.visitDate, cursor.date), and(eq(visits.visitDate, cursor.date), lt(entries.id, cursor.id))) : undefined))
    .orderBy(desc(visits.visitDate), desc(entries.id)).limit(page.limit + 1);
  const more = items.length > page.limit;
  if (more) items.pop();
  return { song, range, brand: page.brand, summary: summary.map(row => ({ ...row, best: scoreFor(row.best, row.brand), lastScore: scoreFor(row.lastScore, row.brand) })), items: items.map(row => ({ ...row, score: scoreFor(row.score, row.brand) })), nextCursor: more ? cursorFor({ date: items.at(-1)!.visitDate, id: items.at(-1)!.id }) : null };
}

export async function songRankings(db: DiaryDb, ownerId: string, input: unknown) {
  const page = rankingQuerySchema.parse(input), range = historyPeriod(page.period);
  const items = await db.select({ songId: entries.songId, title: sql<string>`coalesce(${songVariants.title}, ${songs.displayTitle}, ${songVariants.number}, '제목 미입력')`, artist: songs.artist, ...totals })
    .from(entries).innerJoin(visits, visitJoin(ownerId)).innerJoin(songs, and(eq(songs.id, entries.songId), eq(songs.ownerId, ownerId)))
    .leftJoin(songVariants, and(eq(songVariants.songId, entries.songId), eq(songVariants.ownerId, ownerId), eq(songVariants.brand, page.brand)))
    .where(and(periodWhere(ownerId, range), eq(entries.brand, page.brand)))
    .groupBy(entries.songId, songs.displayTitle, songs.artist, songVariants.title, songVariants.number)
    .having(page.sort === "score" ? sql`count(${entries.score}) >= ${minimumScoreSamples}` : undefined)
    .orderBy(...(page.sort === "score" ? [desc(sql`avg(${entries.score})`), desc(sql`count(${entries.score})`)] : [desc(sql`count(*)`), desc(sql`max(${visits.visitDate})`)]), desc(entries.songId)).limit(page.limit);
  return { range, brand: page.brand, sort: page.sort, minimumScoreSamples, limit: page.limit, items: items.map(row => ({ ...row, best: scoreFor(row.best, page.brand), lastScore: scoreFor(row.lastScore, page.brand) })) };
}
