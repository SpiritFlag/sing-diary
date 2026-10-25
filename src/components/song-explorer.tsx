"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { SongPage } from "@/lib/diary-api";
import type { Brand } from "@/lib/diary-contract";
import { capturePlace, savedPlace } from "@/lib/return-checkpoint";
import { useDiaryPages, useRestorePlace } from "./diary-query";
import { DiaryErrorView } from "./diary-shared";
import { NumberRegistration, useSongSelection } from "./song-selection";

const supportLabel = { unknown: "지원 여부 모름", available: "지원", unsupported: "미지원" };
export function SongExplorer() {
  const params = useSearchParams(), url = "/songs" + (params.size ? `?${params}` : "");
  return <SongResults key={url} url={url} q={params.get("q") ?? ""} brand={params.get("brand") === "TJ" ? "TJ" : "KY"} missing={params.get("missing") ?? "all"} />;
}
function SongResults({ url, q, brand, missing }: { url: string; q: string; brand: Brand; missing: string }) {
  const router = useRouter(), selection = useSongSelection(url);
  const [registering, setRegistering] = useState(() => savedPlace(url)?.anchor === "number-registration");
  const query = useDiaryPages<SongPage>(["songs", q, brand, missing], "/api/songs?" + new URLSearchParams({ q, brand, missing, limit: "20" }), url);
  useRestorePlace(url, !!query.data);
  return <main id="main" className="diary-main"><div className="page-heading"><p className="eyebrow">MY SONGS</p><h1>내 곡</h1><p>제목·가수·TJ/KY 번호로 찾고, 모르는 정보는 천천히 채워요.</p></div>
    <form className="filter-form" aria-label="내 곡 검색" onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget), params = new URLSearchParams(); for (const key of ["q", "brand", "missing"]) { const value = String(data.get(key) ?? "").trim(); if (value) params.set(key, value); } router.push(`/songs?${params}`); }}>
      <label>제목·가수·번호<input name="q" defaultValue={q} maxLength={100} /></label><label>기기<select name="brand" defaultValue={brand}><option value="KY">KY</option><option value="TJ">TJ</option></select></label>
      <label>정보 필터<select name="missing" defaultValue={missing}><option value="all">전체 곡</option><option value="title">제목 미입력</option><option value="artist">가수 미입력</option><option value="number">선택 기기 번호 없음</option><option value="unknown">선택 기기 지원 여부 모름</option><option value="unsupported">선택 기기 미지원</option></select></label><button className="button">찾기</button>
    </form>
    <div className="list-caption"><span>{brand}로 오늘 선곡</span><button className="text-button" aria-expanded={registering} onClick={() => setRegistering(!registering)}>번호로 새 곡 기록</button></div>
    {registering && <NumberRegistration selection={selection} />}
    {!registering && selection.error && <DiaryErrorView error={selection.error} />}{!registering && selection.todayError && <DiaryErrorView error={selection.todayError} />}
    {query.isPending && <p role="status">내 곡을 찾고 있어요.</p>}{query.isError && <DiaryErrorView error={query.error} retry={() => void query.refetch()} />}
    {query.recoveredWindow && <p className="notice">이전에 보던 구간이에요. <button className="text-button" onClick={query.restart}>처음부터 보기</button></p>}
    {query.data && !query.data.pages.some(page => page.items.length) && <div className="empty-panel"><h2>찾는 곡이 없어요</h2><button className="button" onClick={() => setRegistering(true)}>번호로 첫 곡 기록</button></div>}
    <ul className="song-list">{query.data?.pages.flatMap((page, index) => page.items.map(song => { const variant = song.variants.find(v => v.brand === brand); return <li className="song-row" key={song.id} id={`song-${song.id}`} tabIndex={-1}>
      <div className="song-info"><Link href={`/songs/${song.id}?from=${encodeURIComponent(url)}`} scroll={false} onClick={() => capturePlace(url, `song-${song.id}`, query.data.pageParams[index] as string | null)}><strong>{variant?.title || song.displayTitle || variant?.number || "제목 미입력"}</strong></Link><span>{song.artist || "가수 미입력"}</span><small>{brand} {variant?.number || "번호 미입력"} · {supportLabel[variant?.support ?? "unknown"]}</small></div>
      <div className="song-actions"><Link href={`/songs/${song.id}/history?${new URLSearchParams({ brand, from: url })}`} scroll={false} onClick={() => capturePlace(url, `song-${song.id}`, query.data.pageParams[index] as string | null)}>점수 이력</Link><button className="button button-small" data-return-focus disabled={selection.pending || !selection.ready || variant?.support === "unsupported"} onClick={() => void selection.choose(brand, { songId: song.id }, `song-${song.id}`, query.data.pageParams[index] as string | null)}>{selection.pending ? "저장 중…" : variant?.support === "unsupported" ? "미지원" : "오늘 선곡"}</button></div>
    </li>; }))}</ul>
    {query.hasNextPage && <button className="button button-outline load-more" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>내 곡 더 보기</button>}
  </main>;
}
