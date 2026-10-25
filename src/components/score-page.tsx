"use client";

import { useLayoutEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, diaryApi, type Entry, type SavedScore } from "@/lib/diary-api";
import { validScoreForBrand } from "@/lib/diary-contract";
import { canReturnBack, clearDraft, markScoreHistory, readCheckpoint, readDraft, safeReturnUrl, writeDraft } from "@/lib/return-checkpoint";
import { updateEntryCache, updateEntryLists } from "./diary-query";
import { DiaryErrorView } from "./diary-shared";
import { useOperation } from "./use-operation";

export function ScorePage({ entryId }: { entryId: string }) {
  const params = useSearchParams();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["entry", entryId], queryFn: async ({ signal }) => {
    const entry = await diaryApi<Entry>(`/api/entries/${entryId}`, { signal });
    updateEntryLists(client, entry);
    return entry;
  }, staleTime: 0, refetchOnMount: "always", retry: false });
  const returnKey = params.get("returnKey");
  useLayoutEffect(() => { window.scrollTo(0, 0); if (returnKey) markScoreHistory(returnKey); }, [returnKey]);
  if (query.isPending) return <main id="main" className="score-page"><p role="status" className="loading">저장된 선곡을 확인하고 있어요.</p></main>;
  if (query.isError) return <main id="main" className="score-page"><DiaryErrorView error={query.error} retry={() => void query.refetch()} /><a href="/today" className="button">오늘 기록으로</a></main>;
  if (query.isFetching) return <main id="main" className="score-page"><p role="status" className="loading">최신 점수를 확인하고 있어요.</p></main>;
  return <ScoreEditor key={entryId} entry={query.data} returnKey={returnKey} returnTo={params.get("returnTo")} existing={params.get("existing") === "1"} />;
}

type Phase = "editing" | "saving" | "error" | "confirm" | "checking" | "conflict" | "auth";
function ScoreEditor({ entry, returnKey, returnTo, existing }: { entry: Entry; returnKey: string | null; returnTo: string | null; existing: boolean }) {
  const router = useRouter(), client = useQueryClient();
  const scope = useOperation();
  const [initial] = useState(() => readDraft(entry.id));
  const [value, setValue] = useState(initial?.value ?? entry.score ?? "");
  const [revision, setRevision] = useState(initial?.revision ?? entry.revision);
  const [phase, setPhase] = useState<Phase>(initial?.pending ? "confirm" : initial && initial.revision !== entry.revision ? "conflict" : "editing");
  const [message, setMessage] = useState(initial?.pending ? "저장 응답을 확인하지 못한 초안이 있어요. 서버 기록부터 확인해 주세요." : initial && initial.revision !== entry.revision ? "초안 이후 기록이 바뀌었어요. 최신 점수를 확인해 주세요." : "");
  const [current, setCurrent] = useState<Entry>(entry);
  const busy = phase === "saving" || phase === "checking";
  const checkpoint = readCheckpoint(returnKey);
  function goBack() {
    const url = checkpoint?.url ?? safeReturnUrl(returnTo);
    if (checkpoint && canReturnBack(checkpoint.key)) router.back();
    else router.replace(url, { scroll: false });
  }
  function finish(saved: SavedScore) {
    updateEntryCache(client, { ...entry, ...saved.entry }, saved.todaySummary);
    clearDraft(entry.id);
    goBack();
  }
  async function save() {
    if (busy || phase === "confirm" || phase === "conflict" || phase === "auth") return;
    if (!value || !validScoreForBrand(value, entry.brand)) { setMessage(entry.brand === "TJ" ? "0~100 사이의 정수 점수를 입력해 주세요." : "0~100 사이, 소수 셋째 자리까지 입력해 주세요."); setPhase("error"); return; }
    setPhase("saving"); setMessage(""); writeDraft(entry.id, { value, revision, pending: true });
    const operation = scope.begin();
    try {
      const result = await diaryApi<SavedScore>(`/api/entries/${entry.id}/score`, { method: "PATCH", signal: operation.signal, body: JSON.stringify({ score: value, revision }) });
      if (operation.current()) finish(result);
    }
    catch (error) {
      if (!operation.current()) return;
      if (error instanceof ApiError && error.status === 409) {
        if (error.details?.current) setCurrent(error.details.current);
        setPhase("conflict"); setMessage("다른 요청이 먼저 저장됐어요. 내 초안은 남겨 뒀어요.");
        writeDraft(entry.id, { value, revision, pending: false });
      } else if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        setPhase(error.status === 401 ? "auth" : "error"); setMessage(error.message); writeDraft(entry.id, { value, revision, pending: false });
      } else { setPhase("confirm"); setMessage("응답을 확인하지 못했어요. 초안은 남겨 뒀으니 서버의 저장 상태를 먼저 확인해 주세요."); }
    }
    finally { operation.done(); }
  }
  async function checkSaved() {
    const operation = scope.begin();
    setPhase("checking");
    try {
      const latest = await diaryApi<Entry>(`/api/entries/${entry.id}`, { signal: operation.signal });
      if (!operation.current()) return;
      setCurrent(latest);
      if (value && validScoreForBrand(value, entry.brand) && latest.revision === revision + 1 && latest.score !== null && Number(latest.score) === Number(value)) {
        const summary = await diaryApi<SavedScore["todaySummary"]>("/api/today", { signal: operation.signal });
        if (operation.current()) finish({ entry: latest, todaySummary: summary });
      } else if (latest.revision === revision) { setPhase("error"); setMessage("아직 저장되지 않았어요. 초안을 확인하고 다시 저장해 주세요."); writeDraft(entry.id, { value, revision, pending: false }); }
      else { setPhase("conflict"); setMessage("서버 기록이 바뀌었어요. 최신 점수와 초안을 비교해 주세요."); }
    } catch (error) { if (operation.current()) { setPhase(error instanceof ApiError && error.status === 401 ? "auth" : "confirm"); setMessage(error instanceof ApiError && error.status === 401 ? error.message : "아직 저장 상태를 확인할 수 없어요. 초안은 그대로 있어요."); } }
    finally { operation.done(); }
  }
  return <main id="main" className="score-page"><div className="score-top"><span className="score-page-label">점수 기록</span><span className="brand-badge">{entry.brand}</span></div>
    <section className="score-song"><h1>{entry.title}</h1>{entry.artist && <p className="score-artist">{entry.artist}</p>}<div className="karaoke-number"><span>노래 번호</span><strong>{entry.number || "번호 미입력"}</strong></div><p className="score-help">{existing ? "기존 선곡이에요. 점수만 확인하거나 바꿀 수 있어요." : "선곡은 저장됐어요."}</p></section>
    <form className="score-form" onSubmit={event => { event.preventDefault(); void save(); }}>
      <label htmlFor="score-input">점수<span>{entry.brand === "KY" ? "소수 셋째 자리까지" : "정수 점수"}</span></label>
      <input id="score-input" aria-label="이번 곡 점수" inputMode={entry.brand === "KY" ? "decimal" : "numeric"} type="text" autoComplete="off" maxLength={8} placeholder={entry.brand === "KY" ? "98.765" : "98"} value={value} disabled={busy || phase === "confirm" || phase === "conflict" || phase === "auth"} onChange={event => { setValue(event.target.value); setPhase("editing"); setMessage(""); writeDraft(entry.id, { value: event.target.value, revision, pending: false }); }} aria-describedby="score-feedback" />
      <div id="score-feedback" role="status" className={`score-feedback ${message ? "notice" : ""}`}>{phase === "saving" ? "점수를 저장하고 있어요…" : phase === "checking" ? "서버 기록을 확인하고 있어요…" : message}</div>
      {phase === "confirm" && <button type="button" className="button button-outline" onClick={() => void checkSaved()}>저장 상태 확인</button>}
      {phase === "auth" && <Link href="/sign-in" className="button button-outline">다시 로그인</Link>}
      {phase === "conflict" && <div className="conflict-panel"><p>서버 점수: <strong>{current.score === null ? "미채점" : `${current.score}점`}</strong><br />내 초안: <strong>{value || "미입력"}</strong></p><button type="button" className="button button-outline" onClick={() => { setRevision(current.revision); setPhase("editing"); setMessage("최신 기록을 기준으로 초안을 검토한 뒤 저장해 주세요."); writeDraft(entry.id, { value, revision: current.revision, pending: false }); }}>최신 기록 기준으로 검토</button></div>}
      <div className="score-actions"><button className="button score-save" disabled={busy || phase === "confirm" || phase === "conflict" || phase === "auth"}>{phase === "saving" ? "저장 중…" : "저장하고 돌아가기"}</button><button type="button" className="text-button" aria-label="나중에 입력하고 돌아가기" disabled={busy} onClick={goBack}>나중에 입력</button></div>
    </form>
  </main>;
}
