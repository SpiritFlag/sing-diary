"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { diaryApi, type SongRankings } from "@/lib/diary-api";
import { capturePlace } from "@/lib/return-checkpoint";
import { useRestorePlace } from "./diary-query";
import { DiaryErrorView } from "./diary-shared";
import { RangeNote } from "./history-shared";

export function SongRankings() {
  const params = useSearchParams(), url = "/stats" + (params.size ? `?${params}` : "");
  return <RankingView key={url} url={url} />;
}
function RankingView({ url }: { url: string }) {
  const params = useSearchParams(), router = useRouter();
  const brand = params.get("brand") === "TJ" ? "TJ" : "KY", period = params.get("period") ?? "90", sort = params.get("sort") === "score" ? "score" : "frequent";
  const query = useQuery({ queryKey: ["stats", brand, period, sort], queryFn: ({ signal }) => diaryApi<SongRankings>(`/api/stats?${new URLSearchParams({ brand, period, sort })}`, { signal }), retry: false });
  useRestorePlace(url, !!query.data, query.dataUpdatedAt);
  return <main id="main" className="diary-main"><div className="page-heading"><p className="eyebrow">MY SINGING</p><h1>나의 노래 통계</h1><p>자주 부르는 곡과 평균 점수가 높은 곡을 따로 살펴봐요.</p></div>
    <form className="filter-form" aria-label="통계 필터" onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); router.push(`/stats?${new URLSearchParams({ brand: String(form.get("brand")), period: String(form.get("period")), sort: String(form.get("sort")) })}`); }}>
      <label>기기<select name="brand" defaultValue={brand}><option value="KY">KY</option><option value="TJ">TJ</option></select></label><label>기간<select name="period" defaultValue={period}><option value="90">최근 90일</option><option value="365">최근 1년</option><option value="all">전체</option></select></label>
      <label>순위 기준<select name="sort" defaultValue={sort}><option value="frequent">자주 부른 곡</option><option value="score">평균 점수가 높은 곡</option></select></label><button className="button">적용</button>
    </form>
    {query.isPending && <p role="status">노래 통계를 읽고 있어요.</p>}{query.isError && <DiaryErrorView error={query.error} retry={() => void query.refetch()} />}
    {query.data && <><RangeNote range={query.data.range} /><h2 className="section-title">{brand} · {sort === "frequent" ? "자주 부른 곡" : "평균 점수가 높은 곡"}</h2>
      <p className="stats-explanation">{sort === "frequent" ? "미채점을 포함한 선곡 횟수 순이에요. 점수 순위와는 달라요." : `채점 ${query.data.minimumScoreSamples}회 이상인 곡만 평균 점수로 비교해요. 미채점은 제외하고 0점은 포함해요.`} {brand} 기록만 집계 · 상위 {query.data.limit}곡.</p>
      {!query.data.items.length ? <div className="empty-panel"><h2>{sort === "score" ? "채점 표본이 충분한 곡이 없어요" : "이 기간의 기록이 없어요"}</h2><Link href="/songs" className="button">내 곡에서 기록하기</Link></div> : <ol className="song-list ranking-list">{query.data.items.map((item, i) => <li className="song-row" key={item.songId} id={`rank-${item.songId}`} tabIndex={-1}><span className="song-position">{i + 1}</span><div className="song-info"><Link data-return-focus href={`/songs/${item.songId}/history?${new URLSearchParams({ brand, period, from: url })}`} scroll={false} onClick={() => capturePlace(url, `rank-${item.songId}`, null)}><strong>{item.title}</strong></Link><span>{item.artist || "가수 미입력"}</span><small>선곡 {item.total}회 · 채점 {item.scored}회 · 평균 {item.average === null ? "없음" : `${item.average}점`}</small><small>최근 선곡 {item.lastVisit}</small></div><strong className="ranking-value">{sort === "frequent" ? `${item.total}회` : `${item.average}점`}</strong></li>)}</ol>}
    </>}
  </main>;
}
