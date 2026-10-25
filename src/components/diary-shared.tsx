"use client";

import Link from "next/link";
import { ApiError } from "@/lib/diary-api";
import { useToday } from "./diary-query";

export function DiaryNav() {
  return <nav className="diary-nav" aria-label="기록장 메뉴"><Link href="/visits">지난 방문</Link><Link href="/today">오늘의 기록</Link><Link href="/songs">내 곡</Link><Link href="/stats">통계</Link></nav>;
}
export function TodaySummary() {
  const today = useToday();
  return <aside className="today-strip" aria-label="오늘 요약"><Link href="/today">오늘의 기록 <span aria-hidden="true">↗</span></Link>{today.data ? <span data-testid="today-summary">{today.data.total}곡 · 미채점 {today.data.pending}곡</span> : <span>{today.isError ? "로그인 후 확인" : "확인 중…"}</span>}</aside>;
}
export function DiaryErrorView({ error, retry }: { error: Error; retry?: () => void }) {
  return <div className="notice notice-error" role="alert"><p>{error.message}</p>{error instanceof ApiError && error.status === 401 ? <Link href="/sign-in" className="button">로그인하기</Link> : retry ? <button className="button button-small" onClick={retry}>다시 시도</button> : null}</div>;
}
export function displayScore(score: string | null) { return score === null ? "미채점" : `${score}점`; }
