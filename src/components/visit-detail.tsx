"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { diaryApi, type EntryPage, type Selection, type Visit } from "@/lib/diary-api";
import { beginRoundtrip, capturePlace, safeReturnUrl } from "@/lib/return-checkpoint";
import { seoulDate, type Brand } from "@/lib/diary-contract";
import { useOperation } from "./use-operation";
import { useDiaryPages, useRestorePlace, useToday, updateEntryCache } from "./diary-query";
import { DiaryErrorView, displayScore, TodaySummary } from "./diary-shared";

export function VisitDetail({ visitId }: { visitId: string }) {
  const params = useSearchParams();
  const url = `/visits/${visitId}` + (params.size ? `?${params}` : "");
  return <Detail key={url} visitId={visitId} url={url} from={safeReturnUrl(params.get("from"), "/visits")} />;
}
function Detail({ visitId, url, from }: { visitId: string; url: string; from: string }) {
  const router = useRouter(), client = useQueryClient(), today = useToday();
  const scope = useOperation();
  const query = useDiaryPages<EntryPage>(["visitEntries", visitId], `/api/visits/${visitId}?limit=30`, url);
  const [defaultBrand, setDefaultBrand] = useState<Brand>("KY"), [place, setPlace] = useState("");
  const [pendingSong, setPendingSong] = useState<string | null>(null), [error, setError] = useState<Error | null>(null);
  useRestorePlace(url, !!query.data);
  const visit = query.data?.pages[0].visit;
  async function choose(songId: string, anchor: string, cursor: string | null) {
    if (pendingSong || !today.data) return;
    const operation = scope.begin();
    setPendingSong(songId); setError(null);
    try {
      let visitId: string | null = today.data.visitId;
      if (today.data.visitDate !== seoulDate()) {
        const refreshed = await today.refetch({ throwOnError: true });
        visitId = refreshed.data?.visitId ?? null;
        if (!operation.current() || !visitId) return;
      }
      const checkpoint = beginRoundtrip(capturePlace(url, anchor, cursor));
      const target = visitId ?? (await diaryApi<{ visit: Visit }>("/api/visits", { method: "POST", signal: operation.signal, body: JSON.stringify({ defaultBrand, place }) })).visit.id;
      if (!operation.current()) return;
      const result = await diaryApi<Selection>(`/api/visits/${target}/entries`, { method: "POST", signal: operation.signal, body: JSON.stringify({ songId }) });
      if (!operation.current()) return;
      updateEntryCache(client, result.entry, result.todaySummary);
      router.push(`/entries/${result.entryId}/score?returnKey=${checkpoint.key}&returnTo=${encodeURIComponent(url)}${result.created ? "" : "&existing=1"}`);
    } catch (failure) { if (operation.current()) setError(failure instanceof Error ? failure : new Error("선곡을 저장하지 못했어요. 같은 곡을 다시 선택하면 저장 여부를 확인해요.")); }
    finally { if (operation.current()) setPendingSong(null); operation.done(); }
  }
  return <main id="main" className="diary-main"><Link href={from} scroll={false} className="back-link">← 방문 목록</Link><TodaySummary />
    <div className="page-heading"><p className="eyebrow">THAT DAY, THOSE SONGS</p><h1>{visit?.visitDate ?? "방문 기록"}</h1><p>{visit?.place || "나의 노래방"} · 그날의 목소리에서 다시 골라요.</p></div>
    {today.data?.visitId === null && <section className="selection-settings" aria-label="오늘 선곡 설정">
      <label>오늘 부를 기기<select value={defaultBrand} onChange={event => setDefaultBrand(event.target.value as Brand)} disabled={!!pendingSong}><option value="KY">KY</option><option value="TJ">TJ</option></select></label>
      <label>오늘 장소 (선택)<input value={place} onChange={event => setPlace(event.target.value)} disabled={!!pendingSong} maxLength={200} placeholder="첫 선곡과 함께 오늘 방문을 만들어요" /></label>
    </section>}
    {error && <DiaryErrorView error={error} />}{today.isError && <DiaryErrorView error={today.error} retry={() => void today.refetch()} />}
    {query.isPending && <p role="status" className="loading">그날의 노래를 불러오고 있어요.</p>}
    {query.isError && <DiaryErrorView error={query.error} retry={() => void query.refetch()} />}
    {query.recoveredWindow && <p className="notice">이전에 보던 곡 구간부터 표시했어요. <button className="text-button" onClick={query.restart}>처음부터 보기</button></p>}
    {query.data && !query.data.pages.some(page => page.items.length) && <div className="empty-panel"><h2>아직 부른 곡이 없어요</h2><p>다른 방문에서 오늘 부를 노래를 찾아보세요.</p><Link href="/visits" className="button">지난 방문 찾기</Link></div>}
    <ol className="song-list">{query.data?.pages.flatMap((page, index) => page.items.map(entry => <li className="song-row" key={entry.id} id={`entry-${entry.id}`} data-return-position={entry.position} tabIndex={-1}>
      <span className="song-position">{String(entry.position).padStart(2, "0")}</span><div className="song-info"><Link href={`/songs/${entry.songId}/history?${new URLSearchParams({ brand: entry.brand, from: url })}`} scroll={false} onClick={() => capturePlace(url, `entry-${entry.id}`, query.data.pageParams[index] as string | null)}><strong>{entry.title}</strong></Link><span>{entry.artist || "가수 미입력"}</span><small>{entry.brand} {entry.number || "번호 미입력"} · {displayScore(entry.score)}</small></div>
      <button data-return-focus className="button button-small" disabled={!!pendingSong || !today.data} onClick={() => void choose(entry.songId, `entry-${entry.id}`, query.data.pageParams[index] as string | null)}>{pendingSong === entry.songId ? "선곡 저장 중…" : "오늘 선곡"}</button>
    </li>))}</ol>
    {query.hasNextPage && <button className="button button-outline load-more" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "불러오는 중…" : "그날의 노래 더 보기"}</button>}
  </main>;
}
