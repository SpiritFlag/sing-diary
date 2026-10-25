import "server-only";
import { and, desc, eq, exists, ilike, lt, or } from "drizzle-orm";
import { createSongSchema, idSchema, pageSchema } from "@/lib/diary-contract";
import type { DiaryDb } from "./db";
import { songs, songVariants } from "./schema";
import { notFound } from "./errors";
import { cursorFor, parseCursor, searchPattern } from "./diary-reads";

const fields = { id: songs.id, displayTitle: songs.displayTitle, artist: songs.artist, memo: songs.memo };

export async function createSong(db: DiaryDb, ownerId: string, input: unknown) {
  const { variants, ...data } = createSongSchema.parse(input);
  return db.transaction(async tx => {
    const [song] = await tx.insert(songs).values({ ...data, ownerId }).returning(fields);
    const allVariants = await tx.insert(songVariants).values((["TJ", "KY"] as const).map(brand => {
      const variant = variants.find(v => v.brand === brand);
      return { ...variant, songId: song.id, ownerId, brand };
    })).returning({ brand: songVariants.brand, title: songVariants.title, number: songVariants.number, support: songVariants.support });
    return { ...song, variants: allVariants };
  });
}

export async function getSong(db: DiaryDb, ownerId: string, songId: string) {
  idSchema.parse(songId);
  const [song] = await db.select(fields).from(songs).where(and(eq(songs.id, songId), eq(songs.ownerId, ownerId)));
  if (!song) return notFound("SONG");
  const variants = await db.select({ brand: songVariants.brand, title: songVariants.title, number: songVariants.number, support: songVariants.support })
    .from(songVariants).where(and(eq(songVariants.songId, songId), eq(songVariants.ownerId, ownerId)));
  return { ...song, variants };
}

export async function listSongs(db: DiaryDb, ownerId: string, input: unknown) {
  const page = pageSchema.omit({ month: true }).parse(input);
  const cursor = parseCursor(page.cursor, idSchema);
  const variantMatch = db.select({ songId: songVariants.songId }).from(songVariants).where(and(eq(songVariants.ownerId, ownerId), eq(songVariants.songId, songs.id), or(ilike(songVariants.title, searchPattern(page.q)), ilike(songVariants.number, searchPattern(page.q)))));
  const items = await db.select({ id: songs.id, displayTitle: songs.displayTitle, artist: songs.artist }).from(songs).where(and(
    eq(songs.ownerId, ownerId), cursor ? lt(songs.id, cursor) : undefined,
    page.q ? or(ilike(songs.displayTitle, searchPattern(page.q)), ilike(songs.artist, searchPattern(page.q)), exists(variantMatch)) : undefined,
  )).orderBy(desc(songs.id)).limit(page.limit + 1);
  const hasMore = items.length > page.limit;
  if (hasMore) items.pop();
  return { items, nextCursor: hasMore ? cursorFor(items.at(-1)!.id) : null };
}
