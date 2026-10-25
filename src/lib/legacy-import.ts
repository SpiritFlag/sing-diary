import { z } from "zod";
import { brandSchema, dateSchema, idSchema, numberSchema, validScoreForBrand } from "./diary-contract.ts";

const time = z.string().refine(v => Number.isFinite(Date.parse(v)));
const text = z.string().nullable();
export const legacySnapshotSchema = z.object({
  version: z.literal(1), source: z.object({ project: z.literal("fragrant-bird-18488589"), branch: z.literal("br-shiny-math-azrrzpcv"), database: z.literal("neondb") }), exportedAt: time,
  songs: z.array(z.object({ id: idSchema, owner_id: z.string().min(1), title: text, artist: text, memo: text, created_at: time, updated_at: time })),
  numbers: z.array(z.object({ song_id: idSchema, brand: brandSchema, number: text, status: z.enum(["AVAILABLE", "UNSUPPORTED"]) })),
  sessions: z.array(z.object({ id: idSchema, owner_id: z.string().min(1), visit_date: dateSchema, venue: z.string(), brand: brandSchema, is_public: z.boolean(), closed_at: time.nullable(), created_at: time })),
  entries: z.array(z.object({ id: idSchema, session_id: idSchema, song_id: idSchema, position: z.number().int().positive(), score: text, created_at: time })),
});
export type LegacySnapshot = z.infer<typeof legacySnapshotSchema>;
const fail = (kind: string): never => { throw new Error(`Legacy import preflight: ${kind}`); };
function unique(keys: string[], kind: string) { if (new Set(keys).size !== keys.length) fail(kind); }

export function planLegacyImport(input: unknown, ownerMap: Record<string, string>) {
  const source = legacySnapshotSchema.parse(input);
  const owner = (old: string) => ownerMap[old] || fail("missing approved owner mapping");
  const sourceSongs = new Map(source.songs.map(s => [s.id, s]));
  const sessions = new Map(source.sessions.map(s => [s.id, s]));
  unique(source.songs.map(s => s.id), "duplicate song id"); unique(source.sessions.map(s => s.id), "duplicate visit id"); unique(source.entries.map(s => s.id), "duplicate entry id");
  unique(source.sessions.map(s => JSON.stringify([owner(s.owner_id), s.visit_date])), "multiple visits on one owner/date");
  unique(source.entries.map(e => JSON.stringify([e.session_id, e.song_id])), "repeated song in one visit");
  unique(source.entries.map(e => JSON.stringify([e.session_id, e.position])), "duplicate entry position");
  unique(source.numbers.map(n => JSON.stringify([n.song_id, n.brand])), "duplicate variant");
  for (const n of source.numbers) {
    if (!sourceSongs.has(n.song_id)) fail("orphan variant");
    if ((n.status === "AVAILABLE") !== (n.number !== null)) fail("inconsistent number support");
  }
  const songs = source.songs.map(s => ({ id: s.id, ownerId: owner(s.owner_id), displayTitle: null, artist: s.artist, memo: s.memo, createdAt: new Date(s.created_at) }));
  const variants = source.songs.flatMap(s => (["TJ", "KY"] as const).map(brand => {
    const n = source.numbers.find(v => v.song_id === s.id && v.brand === brand);
    return { songId: s.id, ownerId: owner(s.owner_id), brand, title: brand === "TJ" ? s.title : null, number: n?.number === null || !n ? null : numberSchema.parse(n.number), support: n ? n.status === "AVAILABLE" ? "available" as const : "unsupported" as const : "unknown" as const };
  }));
  unique(variants.filter(v => v.number !== null).map(v => JSON.stringify([v.ownerId, v.brand, v.number])), "duplicate normalized number");
  const entries = source.entries.map(e => {
    const session = sessions.get(e.session_id), song = sourceSongs.get(e.song_id);
    if (!session || !song) return fail("orphan entry");
    if (session.owner_id !== song.owner_id) fail("cross-owner entry");
    const score = e.score === null ? null : session.brand === "TJ" && /^\d+\.0+$/.test(e.score) ? e.score.split(".")[0] : e.score;
    if (!validScoreForBrand(score, session.brand)) fail("score incompatible with visit brand");
    return { id: e.id, ownerId: owner(session.owner_id), visitId: session.id, songId: e.song_id, brand: session.brand, position: e.position, score, revision: 0, createdAt: new Date(e.created_at) };
  });
  const visits = source.sessions.map(s => ({ id: s.id, ownerId: owner(s.owner_id), visitDate: s.visit_date, place: s.venue, defaultBrand: s.brand, lastPosition: Math.max(0, ...entries.filter(e => e.visitId === s.id).map(e => e.position)), createdAt: new Date(s.created_at) }));
  return { songs, variants, visits, entries };
}
