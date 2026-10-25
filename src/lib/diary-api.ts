import type { getEntry, listEntries, saveScore, selectSong } from "@/server/entries";
import type { createVisit, listVisits } from "@/server/visits";
import type { visitSummary } from "@/server/diary-reads";
import type { getSong, listSongs } from "@/server/songs";
import type { songHistory, songRankings } from "@/server/history";
export type SongHistory = Awaited<ReturnType<typeof songHistory>>;
export type SongRankings = Awaited<ReturnType<typeof songRankings>>;
export type Song = Awaited<ReturnType<typeof getSong>>;
export type SongPage = Awaited<ReturnType<typeof listSongs>>;

export type Visit = Awaited<ReturnType<typeof createVisit>>["visit"];
export type VisitPage = Awaited<ReturnType<typeof listVisits>>;
export type Entry = Awaited<ReturnType<typeof getEntry>>;
export type EntryPage = Awaited<ReturnType<typeof listEntries>>;
export type Summary = Awaited<ReturnType<typeof visitSummary>>;
export type Selection = Awaited<ReturnType<typeof selectSong>>;
export type SavedScore = Awaited<ReturnType<typeof saveScore>>;

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: { current?: Entry }) { super(message); }
}
export async function diaryApi<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { ...options, headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers } });
  let data;
  try { data = await response.json(); } catch { throw new ApiError(response.status, "INVALID_RESPONSE", "응답을 확인하지 못했어요. 저장 상태를 먼저 확인해 주세요."); }
  if (!response.ok) throw new ApiError(response.status, data.error?.code ?? "REQUEST_FAILED", data.error?.message ?? "요청에 실패했어요.", data.error?.details);
  return data as T;
}
