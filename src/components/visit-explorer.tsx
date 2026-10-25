"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { capturePlace } from "@/lib/return-checkpoint";
import type { VisitPage } from "@/lib/diary-api";
import { useDiaryPages, useRestorePlace } from "./diary-query";
import { DiaryErrorView, TodaySummary } from "./diary-shared";

export function VisitExplorer() {
  const params = useSearchParams();
  const url = "/visits" + (params.size ? `?${params}` : "");
  return <VisitResults key={url} url={url} q={params.get("q") ?? ""} month={params.get("month") ?? ""} />;
}
function VisitResults({ url, q, month }: { url: string; q: string; month: string }) {
  const router = useRouter();
  const query = useDiaryPages<VisitPage>(["visits", q, month], "/api/visits?" + new URLSearchParams({ q, ...(month ? { month } : {}), limit: "20" }), url);
  useRestorePlace(url, !!query.data);
  return <main id="main" className="diary-main"><TodaySummary />
    <div className="page-heading"><p className="eyebrow">MY VISITS</p><h1>그날 불렀던 노래</h1><p>지난 기록에서 오늘의 한 곡을 찾아요.</p></div>
    <form className="filter-form" aria-label="방문 검색" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget), next = new URLSearchParams();
      const search = String(data.get("q") ?? "").trim(), period = String(data.get("month") ?? "");
      if (search) next.set("q", search);
      if (period) next.set("month", period);
      router.push("/visits" + (next.size ? `?${next}` : ""));
    }}><label>노래·가수·장소<input name="q" defaultValue={q} placeholder="다시 부르고 싶은 노래" maxLength={100} /></label><label>방문 월<input type="month" name="month" defaultValue={month} /></label><button className="button">찾기</button></form>
    <div className="list-caption"><span>최근 방문 순</span><Link href="/today">오늘 기록하기 ↗</Link></div>
    {query.recoveredWindow && <p className="notice">이전에 보던 구간부터 표시했어요. <button className="text-button" onClick={query.restart}>처음부터 보기</button></p>}
    {query.isPending && <p role="status" className="loading">방문 기록을 펼치고 있어요.</p>}
    {query.isError && <DiaryErrorView error={query.error} retry={() => void query.refetch()} />}
    {query.data && !query.data.pages.some(page => page.items.length) && <div className="empty-panel"><h2>아직 찾은 방문이 없어요</h2><p>검색 조건을 바꾸거나 오늘의 첫 기록을 시작해 보세요.</p><Link href="/today" className="button">오늘의 기록</Link></div>}
    <div className="visit-list">{query.data?.pages.flatMap((page, index) => page.items.map(visit => <article className="visit-card" id={`visit-${visit.id}`} key={visit.id} tabIndex={-1}>
      <Link data-return-focus href={`/visits/${visit.id}?from=${encodeURIComponent(url)}`} scroll={false} onClick={() => capturePlace(url, `visit-${visit.id}`, query.data.pageParams[index] as string | null)}>
        <span className="visit-date">{visit.visitDate.slice(5).replace("-", ".")}<small>{visit.visitDate.slice(0, 4)}</small></span><span className="visit-info"><strong>{visit.place || "나의 노래방"}</strong><span>{visit.defaultBrand} · 노래 기록 펼치기</span></span><span aria-hidden="true">↗</span>
      </Link></article>))}</div>
    {query.hasNextPage && <button className="button button-outline load-more" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "불러오는 중…" : "이전 방문 더 보기"}</button>}
  </main>;
}
