"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { diaryApi, type SongHistory as History } from "@/lib/diary-api";
import { safeReturnUrl } from "@/lib/return-checkpoint";
import { useRestorePlace } from "./diary-query";
import { DiaryErrorView, displayScore } from "./diary-shared";
import { useSongSelection } from "./song-selection";
import { RangeNote, ScoreTrend } from "./history-shared";

export function SongHistory({ songId }: { songId: string }) {
  const params = useSearchParams(), url = `/songs/${songId}/history` + (params.size ? `?${params}` : "");
  return <HistoryView key={url} songId={songId} url={url} />;
}
function HistoryView({ songId, url }: { songId: string; url: string }) {
  const params = useSearchParams(), router = useRouter(), selection = useSongSelection(url);
  const brand = params.get("brand") === "TJ" ? "TJ" : "KY", period = params.get("period") ?? "90", cursor = params.get("cursor") ?? "";
  const query = useQuery({ queryKey: ["songHistory", songId, brand, period, cursor], queryFn: ({ signal }) => diaryApi<History>(`/api/songs/${songId}/history?${new URLSearchParams({ brand, period, ...(cursor ? { cursor } : {}) })}`, { signal }), retry: false });
  useRestorePlace(url, !!query.data, query.dataUpdatedAt);
  const data = query.data, from = safeReturnUrl(params.get("from"), "/songs"), variant = data?.song.variants.find(v => v.brand === brand);
  const title = variant?.title || data?.song.displayTitle || variant?.number || "곡 이력";
  function pageUrl(nextCursor?: string) { const next = new URLSearchParams({ brand, period, from }); if (nextCursor) next.set("cursor", nextCursor); return `/songs/${songId}/history?${next}`; }
  return <main id="main" className="diary-main"><Link href={from} scroll={false} className="back-link">← 이전 목록</Link>
    <div className="page-heading"><p className="eyebrow">SONG HISTORY</p><h1>{data ? title : "곡 이력"}</h1><p>{data?.song.artist || "가수 미입력"}</p><Link href={`/songs/${songId}?from=${encodeURIComponent(url)}`} className="text-button">곡 정보 수정</Link></div>
    <form className="filter-form" aria-label="곡 이력 필터" onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); router.push(`/songs/${songId}/history?${new URLSearchParams({ brand: String(form.get("brand")), period: String(form.get("period")), from })}`); }}>
      <label>기기<select name="brand" defaultValue={brand}><option value="KY">KY</option><option value="TJ">TJ</option></select></label><label>기간<select name="period" defaultValue={period}><option value="90">최근 90일</option><option value="365">최근 1년</option><option value="all">전체</option></select></label><button className="button">적용</button>
    </form>
    {query.isPending && <p role="status">곡 이력을 읽고 있어요.</p>}{query.isError && <DiaryErrorView error={query.error} retry={() => void query.refetch()} />}
    {data && <><RangeNote range={data.range} /><p className="stats-explanation">TJ와 KY는 따로 집계해요. 평균은 미채점을 빼고, 0점을 포함해요.</p>
      <div className="brand-stats">{(["KY", "TJ"] as const).map(b => { const row = data.summary.find(s => s.brand === b); return <section key={b} aria-label={`${b} 집계`} className="stat-card"><h2>{b}</h2><dl>
        <div><dt>선곡 횟수</dt><dd>{row?.total ?? 0}회</dd></div><div><dt>채점 표본</dt><dd>{row?.scored ?? 0}회</dd></div><div><dt>평균 점수</dt><dd>{row?.average == null ? "없음" : `${row.average}점`}</dd></div><div><dt>최고 점수</dt><dd>{row?.best == null ? "없음" : `${row.best}점`}</dd></div>
        <div><dt>최근 선곡</dt><dd>{row?.lastVisit ?? "없음"}</dd></div><div><dt>최근 채점</dt><dd>{row?.lastScore == null ? "없음" : `${row.lastScore}점 · ${row.lastScoredDate}`}</dd></div>
      </dl></section>; })}</div>
      <h2 className="section-title">{brand} 방문별 점수</h2><ScoreTrend brand={brand} items={data.items} />
      {selection.error && <DiaryErrorView error={selection.error} />}{selection.todayError && <DiaryErrorView error={selection.todayError} />}
      {!data.items.length ? <div className="empty-panel"><h2>이 기간의 {brand} 기록이 없어요</h2><Link href="/songs" className="button">내 곡에서 선곡하기</Link></div> : <div className="history-table-wrap"><table className="history-table"><caption>{brand} 방문별 점수 목록 · 최근 방문 순</caption><thead><tr><th scope="col">방문</th><th scope="col">점수</th><th scope="col">다시 부르기</th></tr></thead><tbody>{data.items.map(item => <tr key={item.id} id={`history-${item.id}`} tabIndex={-1}><td><Link href={`/visits/${item.visitId}?from=${encodeURIComponent(url)}`}>{item.visitDate}</Link><small>{item.place || "장소 미입력"}</small></td><td>{displayScore(item.score)}</td><td><button className="button button-small" data-return-focus disabled={selection.pending || !selection.ready || variant?.support === "unsupported"} onClick={() => void selection.choose(brand, { songId }, `history-${item.id}`, null)}>{selection.pending ? "저장 중…" : variant?.support === "unsupported" ? "미지원" : "오늘 선곡"}</button></td></tr>)}</tbody></table></div>}
      <div className="history-pagination">{cursor && <Link href={pageUrl()} className="text-button">최근 기록부터</Link>}{data.nextCursor && <Link href={pageUrl(data.nextCursor)} className="button button-outline">이전 기록 20개</Link>}</div>
    </>}
  </main>;
}
