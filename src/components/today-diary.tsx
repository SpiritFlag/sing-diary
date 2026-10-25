"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { diaryApi, type EntryPage, type Summary, type Visit } from "@/lib/diary-api";
import { seoulDate, type Brand } from "@/lib/diary-contract";
import { beginRoundtrip, capturePlace, savedPlace } from "@/lib/return-checkpoint";
import { useDiaryPages, useRestorePlace, useToday } from "./diary-query";
import { DiaryErrorView, displayScore } from "./diary-shared";
import { useOperation } from "./use-operation";
import { NumberRegistration, useSongSelection } from "./song-selection";

export function TodayDiary() {
  const today = useToday(), client = useQueryClient();
  const selection = useSongSelection("/today");
  const scope = useOperation();
  const [brand, setBrand] = useState<Brand>("KY"), [place, setPlace] = useState(""), [creating, setCreating] = useState(false), [error, setError] = useState<Error | null>(null);
  async function start() {
    const operation = scope.begin();
    setCreating(true); setError(null);
    try {
      const result = await diaryApi<{ visit: Visit }>("/api/visits", { method: "POST", signal: operation.signal, body: JSON.stringify({ defaultBrand: brand, place }) });
      if (!operation.current()) return;
      const summary = await diaryApi<Summary>("/api/today", { signal: operation.signal });
      if (!operation.current()) return;
      client.setQueryData(["today"], summary.visitId ? summary : { visitId: result.visit.id, visitDate: result.visit.visitDate, total: 0, scored: 0, pending: 0 });
    } catch (failure) { if (operation.current()) setError(failure instanceof Error ? failure : new Error("오늘 방문을 만들지 못했어요.")); } finally { if (operation.current()) setCreating(false); operation.done(); }
  }
  return <main id="main" className="diary-main"><div className="page-heading"><p className="eyebrow">TODAY’S VOICE</p><h1>오늘의 기록</h1><p>{today.data?.visitDate ?? seoulDate()} · 한 곡씩, 차곡차곡.</p></div>
    {today.isPending && <p role="status">오늘 기록을 확인하고 있어요.</p>}{today.isError && <DiaryErrorView error={today.error} retry={() => void today.refetch()} />}{error && <DiaryErrorView error={error} />}
    {today.data && <><div className="today-counts" data-testid="today-summary"><strong>{today.data.total}<small>오늘 부른 곡</small></strong><strong>{today.data.pending}<small>점수 입력 대기</small></strong></div>
      {!today.data.visitId ? <section className="empty-panel"><h2>오늘의 첫 방문을 시작해요</h2><p>먼저 방문을 만들거나, 지난 기록에서 바로 선곡할 수 있어요.</p><div className="selection-settings"><label>기기<select value={brand} onChange={e => setBrand(e.target.value as Brand)}><option value="KY">KY</option><option value="TJ">TJ</option></select></label><label>장소 (선택)<input value={place} onChange={e => setPlace(e.target.value)} maxLength={200} /></label></div><button className="button" disabled={creating} onClick={() => void start()}>{creating ? "방문 저장 중…" : "오늘 방문 시작"}</button><Link href="/visits" className="text-button">지난 기록에서 선곡</Link></section>
        : <TodayEntries visitId={today.data.visitId} />}<details className="quick-record" open={savedPlace("/today")?.anchor === "number-registration" || undefined}><summary>새 곡 번호로 기록하기</summary><NumberRegistration selection={selection} /></details></>}
  </main>;
}
function TodayEntries({ visitId }: { visitId: string }) {
  const router = useRouter();
  const query = useDiaryPages<EntryPage>(["visitEntries", visitId], `/api/visits/${visitId}?limit=30`, "/today");
  useRestorePlace("/today", !!query.data);
  return <><div className="list-caption"><span>{query.data?.pages[0].visit.place || "나의 노래방"}</span><Link href="/visits">지난 기록에서 선곡 ↗</Link></div>
    {query.isPending && <p role="status">오늘의 노래를 펼치고 있어요.</p>}{query.isError && <DiaryErrorView error={query.error} retry={() => void query.refetch()} />}
    {query.data && !query.data.pages.some(page => page.items.length) && <div className="empty-panel"><h2>첫 번째 노래를 기다려요</h2><Link href="/visits" className="button">지난 기록에서 고르기</Link></div>}
    <ol className="song-list">{query.data?.pages.flatMap((page, index) => page.items.map(entry => <li className="song-row" id={`entry-${entry.id}`} data-return-position={entry.position} key={entry.id} tabIndex={-1}><span className="song-position">{String(entry.position).padStart(2, "0")}</span><div className="song-info"><Link href={`/songs/${entry.songId}/history?${new URLSearchParams({ brand: entry.brand, from: "/today" })}`} scroll={false} onClick={() => capturePlace("/today", `entry-${entry.id}`, query.data.pageParams[index] as string | null)}><strong>{entry.title}</strong></Link><span>{entry.artist || "가수 미입력"}</span><small>{entry.brand} {entry.number || "번호 미입력"} · {displayScore(entry.score)}</small></div><button data-return-focus className="button button-small" onClick={() => {
      const checkpoint = beginRoundtrip(capturePlace("/today", `entry-${entry.id}`, query.data.pageParams[index] as string | null));
      router.push(`/entries/${entry.id}/score?returnKey=${checkpoint.key}&returnTo=/today`);
    }}>{entry.score === null ? "점수 입력" : "점수 수정"}</button></li>))}</ol>
    {query.hasNextPage && <button className="button button-outline load-more" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>오늘의 노래 더 보기</button>}
  </>;
}
