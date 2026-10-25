import "server-only";
import { and, desc, eq, exists, ilike, lt, or, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { brandSchema, createSongSchema, editSongSchema, idSchema, numberSchema, pageSchema, variantSchema } from "@/lib/diary-contract";
import type { DiaryDb, DiaryWriter, DiaryQuery } from "./db";
import { songs, songVariants } from "./schema";
import { DiaryError, notFound } from "./errors";
import { cursorFor, parseCursor, searchPattern } from "./diary-reads";

const fields = { id: songs.id, displayTitle: songs.displayTitle, artist: songs.artist, memo: songs.memo };

export async function createSong(db: DiaryWriter, ownerId: string, input: unknown) {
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

export async function getSong(db: DiaryQuery, ownerId: string, songId: string) {
  idSchema.parse(songId);
  const [song] = await db.select(fields).from(songs).where(and(eq(songs.id, songId), eq(songs.ownerId, ownerId)));
  if (!song) return notFound("SONG");
  const variants = await db.select({ brand: songVariants.brand, title: songVariants.title, number: songVariants.number, support: songVariants.support })
    .from(songVariants).where(and(eq(songVariants.songId, songId), eq(songVariants.ownerId, ownerId)));
  return { ...song, variants };
}

export async function listSongs(db: DiaryDb, ownerId: string, input: unknown) {
  const page = pageSchema.omit({ month: true }).extend({ brand: brandSchema.default("KY"), missing: z.enum(["all", "title", "artist", "number", "unknown", "unsupported"]).default("all") }).parse(input);
  const cursor = parseCursor(page.cursor, idSchema);
  const normalized = numberSchema.safeParse(page.q);
  const variantMatch = db.select({ songId: songVariants.songId }).from(songVariants).where(and(eq(songVariants.ownerId, ownerId), eq(songVariants.songId, songs.id), or(ilike(songVariants.title, searchPattern(page.q)), ilike(songVariants.number, searchPattern(normalized.success ? normalized.data : page.q)))));
  const items = await db.select({ id: songs.id, displayTitle: songs.displayTitle, artist: songs.artist }).from(songs).where(and(
    eq(songs.ownerId, ownerId), cursor ? lt(songs.id, cursor) : undefined,
    page.missing === "artist" ? isNull(songs.artist) : undefined,
    page.missing === "title" ? and(isNull(songs.displayTitle), exists(db.select({ id: songVariants.songId }).from(songVariants).where(and(eq(songVariants.songId, songs.id), eq(songVariants.ownerId, ownerId), eq(songVariants.brand, page.brand), isNull(songVariants.title))))) : undefined,
    ["number", "unknown", "unsupported"].includes(page.missing) ? exists(db.select({ id: songVariants.songId }).from(songVariants).where(and(eq(songVariants.songId, songs.id), eq(songVariants.ownerId, ownerId), eq(songVariants.brand, page.brand), page.missing === "number" ? isNull(songVariants.number) : eq(songVariants.support, page.missing as "unknown" | "unsupported")))) : undefined,
    page.q ? or(ilike(songs.displayTitle, searchPattern(page.q)), ilike(songs.artist, searchPattern(page.q)), exists(variantMatch)) : undefined,
  )).orderBy(desc(songs.id)).limit(page.limit + 1);
  const hasMore = items.length > page.limit;
  if (hasMore) items.pop();
  const variants = items.length ? await db.select({ songId: songVariants.songId, brand: songVariants.brand, title: songVariants.title, number: songVariants.number, support: songVariants.support }).from(songVariants).where(and(eq(songVariants.ownerId, ownerId), inArray(songVariants.songId, items.map(item => item.id)))) : [];
  return { items: items.map(item => ({ ...item, variants: variants.filter(v => v.songId === item.id) })), nextCursor: hasMore ? cursorFor(items.at(-1)!.id) : null };
}

// A patch names one field. A failure cannot roll back another field's successful write.
export async function editSong(db: DiaryDb, ownerId: string, songId: string, input: unknown) {
  idSchema.parse(songId);
  const patch = editSongSchema.parse(input);
  await db.transaction(async tx => {
    const [song] = await tx.select({ id: songs.id }).from(songs).where(and(eq(songs.id, songId), eq(songs.ownerId, ownerId))).for("update");
    if (!song) return notFound("SONG");
    if (!("brand" in patch)) {
      await tx.update(songs).set({ [patch.field]: patch.value }).where(and(eq(songs.id, songId), eq(songs.ownerId, ownerId)));
    } else {
      const [current] = await tx.select().from(songVariants).where(and(eq(songVariants.songId, songId), eq(songVariants.ownerId, ownerId), eq(songVariants.brand, patch.brand))).for("update");
      if (!current) return notFound("SONG");
      if (patch.field === "support" && patch.value !== "available" && current.number) throw new DiaryError("NUMBER_SUPPORT_CONFLICT", 422, "번호를 먼저 비운 뒤 지원 상태를 바꿔 주세요.");
      const next = variantSchema.parse({ brand: patch.brand, title: current.title, number: current.number, support: current.support, [patch.field]: patch.value, ...(patch.field === "number" && patch.value ? { support: "available" } : {}) });
      await tx.update(songVariants).set({ title: next.title, number: next.number, support: next.support }).where(and(eq(songVariants.songId, songId), eq(songVariants.ownerId, ownerId), eq(songVariants.brand, patch.brand)));
    }
  });
  return getSong(db, ownerId, songId);
}
