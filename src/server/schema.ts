import { sql } from "drizzle-orm";
import { pgTable, pgEnum, uuid, text, date, timestamp, integer, numeric, unique, uniqueIndex, index, check, foreignKey, primaryKey } from "drizzle-orm/pg-core";

export const brand = pgEnum("brand", ["TJ", "KY"]);
export const support = pgEnum("song_support", ["unknown", "available", "unsupported"]);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const visits = pgTable("visits", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  visitDate: date("visit_date", { mode: "string" }).notNull(),
  place: text("place").notNull().default(""),
  defaultBrand: brand("default_brand").notNull(),
  lastPosition: integer("last_position").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [
  unique("visits_owner_date_unique").on(t.ownerId, t.visitDate),
  unique("visits_owner_id_unique").on(t.ownerId, t.id),
  index("visits_owner_date_idx").on(t.ownerId, t.visitDate.desc(), t.id.desc()),
  check("visits_position_check", sql`${t.lastPosition} >= 0`),
]);

export const songs = pgTable("songs", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  displayTitle: text("display_title"),
  artist: text("artist"),
  memo: text("memo"),
  createdAt: createdAt(),
}, (t) => [unique("songs_owner_id_unique").on(t.ownerId, t.id)]);

export const songVariants = pgTable("song_variants", {
  songId: uuid("song_id").notNull(),
  ownerId: text("owner_id").notNull(),
  brand: brand("brand").notNull(),
  title: text("title"),
  number: text("number"),
  support: support("support").notNull().default("unknown"),
}, (t) => [
  primaryKey({ columns: [t.songId, t.brand] }),
  foreignKey({ name: "variants_owner_song_fk", columns: [t.ownerId, t.songId], foreignColumns: [songs.ownerId, songs.id] }),
  uniqueIndex("variants_owner_brand_number_unique").on(t.ownerId, t.brand, t.number).where(sql`${t.number} is not null`),
  check("variants_number_check", sql`${t.number} is null or (${t.number} ~ '^[1-9][0-9]{0,7}$' and ${t.support} = 'available')`),
]);

export const entries = pgTable("entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  visitId: uuid("visit_id").notNull(),
  songId: uuid("song_id").notNull(),
  brand: brand("brand").notNull(),
  position: integer("position").notNull(),
  score: numeric("score", { precision: 6, scale: 3 }),
  revision: integer("revision").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [
  foreignKey({ name: "entries_owner_visit_fk", columns: [t.ownerId, t.visitId], foreignColumns: [visits.ownerId, visits.id] }),
  foreignKey({ name: "entries_owner_song_fk", columns: [t.ownerId, t.songId], foreignColumns: [songs.ownerId, songs.id] }),
  unique("entries_visit_song_unique").on(t.visitId, t.songId),
  unique("entries_visit_position_unique").on(t.visitId, t.position),
  check("entries_position_check", sql`${t.position} > 0`),
  check("entries_revision_check", sql`${t.revision} >= 0`),
  check("entries_score_range_check", sql`${t.score} is null or (${t.score} >= 0 and ${t.score} <= 100)`),
  check("entries_tj_precision_check", sql`${t.brand} <> 'TJ' or ${t.score} is null or ${t.score} = trunc(${t.score})`),
  index("entries_song_history_idx").on(t.ownerId, t.songId, t.brand, t.createdAt),
]);
