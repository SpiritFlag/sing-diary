import { z } from "zod";

const placeSchema = z.object({
  url: z.string().max(2_000), anchor: z.string().max(100), offset: z.number().finite(), scrollY: z.number().finite().nonnegative(),
  cursor: z.string().max(300).nullable(),
  position: z.number().int().positive().optional(),
});
const checkpointSchema = placeSchema.extend({ key: z.uuid(), version: z.literal(1) });
export type Place = z.infer<typeof placeSchema>;
export type Checkpoint = z.infer<typeof checkpointSchema>;
const liveReturns = new Set<string>();
const placeKey = (url: string) => `sing-diary:place:${url}`;
const checkpointKey = (key: string) => `sing-diary:return:${key}`;

export function safeReturnUrl(value: string | null | undefined, fallback = "/today") {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  try {
    const url = new URL(value, "https://sing-diary.invalid");
    if (url.origin !== "https://sing-diary.invalid" || !/^\/(?:today|stats|visits(?:\/[0-9a-f-]{36})?|songs(?:\/[0-9a-f-]{36}(?:\/history)?)?)$/.test(url.pathname)) return fallback;
    return url.pathname + url.search;
  } catch { return fallback; }
}

function read<T>(key: string, schema: z.ZodType<T>): T | null {
  try { return schema.parse(JSON.parse(sessionStorage.getItem(key) ?? "null")); } catch { return null; }
}
function write(key: string, value: unknown) {
  try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage may be unavailable. Server records still survive. */ }
}
export function savedPlace(url: string): Place | null {
  const place = read(placeKey(url), placeSchema);
  return place && safeReturnUrl(place.url, "") === url ? place : null;
}
export function forgetPlace(url: string) { try { sessionStorage.removeItem(placeKey(url)); } catch {} }
export function capturePlace(url: string, anchor: string, cursor: string | null): Place {
  const node = document.getElementById(anchor);
  const position = Number(node?.dataset.returnPosition);
  const place = { url: safeReturnUrl(url), anchor, offset: node?.getBoundingClientRect().top ?? 0, scrollY: window.scrollY, cursor, ...(Number.isInteger(position) && position > 0 ? { position } : {}) };
  write(placeKey(place.url), place);
  return place;
}
export function beginRoundtrip(place: Place) {
  const checkpoint: Checkpoint = { ...place, version: 1, key: crypto.randomUUID() };
  write(checkpointKey(checkpoint.key), checkpoint);
  liveReturns.add(checkpoint.key);
  history.replaceState({ ...history.state, singDiaryOrigin: checkpoint.key }, "");
  return checkpoint;
}
export function readCheckpoint(key: string | null) {
  if (!key || !z.uuid().safeParse(key).success) return null;
  const checkpoint = read(checkpointKey(key), checkpointSchema);
  return checkpoint && safeReturnUrl(checkpoint.url, "") ? checkpoint : null;
}
export function markScoreHistory(key: string) {
  if (liveReturns.has(key)) history.replaceState({ ...history.state, singDiaryScore: key }, "");
}
export function canReturnBack(key: string) {
  return liveReturns.has(key) && history.state?.singDiaryScore === key;
}

const draftSchema = z.object({ value: z.string().max(20), revision: z.number().int().nonnegative(), pending: z.boolean() });
export type ScoreDraft = z.infer<typeof draftSchema>;
const draftKey = (id: string) => `sing-diary:draft:${id}`;
export const readDraft = (id: string) => read(draftKey(id), draftSchema);
export const writeDraft = (id: string, draft: ScoreDraft) => write(draftKey(id), draft);
export function clearDraft(id: string) { try { sessionStorage.removeItem(draftKey(id)); } catch {} }
