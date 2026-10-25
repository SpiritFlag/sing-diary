"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { diaryApi, type Selection, type Visit } from "@/lib/diary-api";
import { numberSchema, seoulDate, type Brand } from "@/lib/diary-contract";
import { beginRoundtrip, capturePlace } from "@/lib/return-checkpoint";
import { useOperation } from "./use-operation";
import { updateEntryCache, useToday } from "./diary-query";
import { DiaryErrorView } from "./diary-shared";

export function useSongSelection(url: string) {
  const router = useRouter(), client = useQueryClient(), today = useToday(), scope = useOperation();
  const [pending, setPending] = useState(false), [error, setError] = useState<Error | null>(null);
  async function choose(brand: Brand, input: { number: string } | { songId: string }, anchor: string, cursor: string | null) {
    if (pending || !today.data) return;
    const operation = scope.begin(), checkpoint = beginRoundtrip(capturePlace(url, anchor, cursor));
    setPending(true); setError(null);
    try {
      const visitId = today.data.visitDate === seoulDate() ? today.data.visitId : null;
      const target = visitId ?? (await diaryApi<{ visit: Visit }>("/api/visits", { method: "POST", signal: operation.signal, body: JSON.stringify({ defaultBrand: brand }) })).visit.id;
      if (!operation.current()) return;
      const result = await diaryApi<Selection>(`/api/visits/${target}/entries${"number" in input ? "/number" : ""}`, { method: "POST", signal: operation.signal, body: JSON.stringify({ ...input, brand }) });
      if (!operation.current()) return;
      updateEntryCache(client, result.entry, result.todaySummary);
      if ("number" in input) client.removeQueries({ queryKey: ["songs"] });
      router.push(`/entries/${result.entryId}/score?returnKey=${checkpoint.key}&returnTo=${encodeURIComponent(url)}${result.created ? "" : "&existing=1"}`);
    } catch (failure) { if (operation.current()) setError(failure instanceof Error ? failure : new Error("저장 여부를 확인하려면 같은 번호로 다시 시도해 주세요.")); }
    finally { if (operation.current()) setPending(false); operation.done(); }
  }
  return { choose, pending, error, ready: !!today.data, todayError: today.error };
}

export function NumberRegistration({ selection }: { selection: ReturnType<typeof useSongSelection> }) {
  const [brand, setBrand] = useState<Brand>("KY"), [number, setNumber] = useState("");
  const [invalid, setInvalid] = useState("");
  return <section className="number-registration" id="number-registration" tabIndex={-1} aria-label="번호로 곡 등록">
    <h2>번호로 바로 기록</h2><p>제목은 나중에 채워도 돼요. 이미 아는 번호면 기존 곡으로 이어져요.</p>
    <form className="number-form" onSubmit={event => { event.preventDefault(); const parsed = numberSchema.safeParse(number); if (!parsed.success) { setInvalid("1~8자리의 1 이상 곡 번호를 입력해 주세요."); return; } setInvalid(""); void selection.choose(brand, { number: parsed.data }, "number-registration", null); }}>
      <label>등록 기기<select value={brand} disabled={selection.pending} onChange={e => setBrand(e.target.value as Brand)}><option value="KY">KY</option><option value="TJ">TJ</option></select></label>
      <label>곡 번호<input name="number" inputMode="numeric" maxLength={8} value={number} onChange={e => setNumber(e.target.value)} autoComplete="off" disabled={selection.pending} /></label>
      <button data-return-focus className="button" disabled={selection.pending || !selection.ready}>{selection.pending ? "선곡 저장 중…" : "등록하고 점수 입력"}</button>
    </form>{invalid && <p role="alert">{invalid}</p>}{selection.error && <DiaryErrorView error={selection.error} />}{selection.todayError && <DiaryErrorView error={selection.todayError} />}
  </section>;
}
