"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { diaryApi, type Entry, type EntryPage, type Song } from "@/lib/diary-api";
import type { InfiniteData } from "@tanstack/react-query";
import type { Brand } from "@/lib/diary-contract";
import { safeReturnUrl } from "@/lib/return-checkpoint";
import { useOperation } from "./use-operation";
import { DiaryErrorView } from "./diary-shared";

type Field = "displayTitle" | "artist" | "memo" | "title" | "number" | "support";
export function SongDetail({ songId }: { songId: string }) {
  const params = useSearchParams(), client = useQueryClient();
  const from = safeReturnUrl(params.get("from"), "/songs");
  const historyUrl = from.startsWith(`/songs/${songId}/history`) ? from : `/songs/${songId}/history?from=${encodeURIComponent(from)}`;
  const query = useQuery({ queryKey: ["song", songId], queryFn: ({ signal }) => diaryApi<Song>(`/api/songs/${songId}`, { signal }), retry: false });
  function updated(response: Song, field: Field, brand?: Brand) {
    // Merge only the acknowledged field; a slower response must not revert a different saved field.
    const song = client.setQueryData<Song>(["song", response.id], current => {
      if (!current) return response;
      if (!brand) return { ...current, [field]: response[field as "displayTitle" | "artist" | "memo"] };
      const incoming = response.variants.find(v => v.brand === brand)!;
      return { ...current, variants: current.variants.map(v => v.brand === brand ? { ...v, [field]: incoming[field as "title" | "number" | "support"], ...(field === "number" ? { support: incoming.support } : {}) } : v) };
    })!;
    // Edits may change search/filter membership. Re-enter from the saved cursor with one bounded page.
    client.removeQueries({ queryKey: ["songs"] });
    client.removeQueries({ queryKey: ["songHistory", song.id] });
    void client.invalidateQueries({ queryKey: ["stats"], refetchType: "none" });
    const patchEntry = (entry: Entry) => {
      if (entry.songId !== song.id) return entry;
      const variant = song.variants.find(v => v.brand === entry.brand);
      return { ...entry, title: variant?.title || song.displayTitle || variant?.number || "제목 미입력", artist: song.artist, number: variant?.number ?? null, support: variant?.support ?? "unknown" };
    };
    client.setQueriesData<Entry>({ queryKey: ["entry"] }, old => old ? patchEntry(old) : old);
    client.setQueriesData<InfiniteData<EntryPage, string | null>>({ queryKey: ["visitEntries"] }, old => old ? { ...old, pages: old.pages.map(page => ({ ...page, items: page.items.map(patchEntry) })) } : old);
  }
  return <main id="main" className="diary-main"><Link href={safeReturnUrl(params.get("from"), "/songs")} className="back-link" scroll={false}>← 내 곡으로</Link>
    <div className="page-heading"><p className="eyebrow">SONG DETAILS</p><h1>곡 정보 정리</h1><p>한 항목씩 저장해요. 실패한 입력은 그 칸에 그대로 남아요.</p></div>
    {query.isPending && <p role="status">곡 정보를 읽고 있어요.</p>}{query.isError && <DiaryErrorView error={query.error} retry={() => void query.refetch()} />}
    {query.data && <Link href={historyUrl} className="button button-outline">점수 이력 보기</Link>}
    {query.data && <section className="song-editor" aria-label="곡 정보 편집">
      <EditField songId={songId} field="displayTitle" label="공통 제목" initial={query.data.displayTitle} updated={updated} />
      <EditField songId={songId} field="artist" label="가수" initial={query.data.artist} updated={updated} />
      <EditField songId={songId} field="memo" label="메모" initial={query.data.memo} updated={updated} />
      {query.data.variants.map(variant => <fieldset key={variant.brand}><legend>{variant.brand} 정보</legend>
        <EditField songId={songId} field="title" brand={variant.brand} label={`${variant.brand} 제목`} initial={variant.title} updated={updated} />
        <EditField songId={songId} field="number" brand={variant.brand} label={`${variant.brand} 번호`} initial={variant.number} updated={updated} />
        <EditField songId={songId} field="support" brand={variant.brand} label={`${variant.brand} 지원 여부`} initial={variant.support} updated={updated} />
      </fieldset>)}
    </section>}
  </main>;
}

function EditField({ songId, field, brand, label, initial, updated }: { songId: string; field: Field; brand?: Brand; label: string; initial: string | null; updated: (song: Song, field: Field, brand?: Brand) => void }) {
  const [draft, setValue] = useState<string | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const savedValue = initial ?? "", value = draft ?? savedValue;
  const scope = useOperation();
  async function save() {
    if (busy) return;
    const operation = scope.begin(); setBusy(true); setMessage("");
    try {
      const result = await diaryApi<Song>(`/api/songs/${songId}`, { method: "PATCH", signal: operation.signal, body: JSON.stringify({ field, ...(brand ? { brand } : {}), value: value.trim() || null }) });
      if (!operation.current()) return;
      setValue(null); setMessage("저장했어요."); updated(result, field, brand);
    } catch (error) { if (operation.current()) setMessage(error instanceof Error ? error.message : "저장하지 못했어요. 입력은 그대로 있어요."); }
    finally { if (operation.current()) setBusy(false); operation.done(); }
  }
  return <form className="field-editor" onSubmit={e => { e.preventDefault(); void save(); }}>
    <label>{label}{field === "support" ? <select value={value} onChange={e => setValue(e.target.value)} disabled={busy}><option value="unknown">모름</option><option value="available">지원</option><option value="unsupported">미지원</option></select> : <input value={value} onChange={e => setValue(e.target.value)} inputMode={field === "number" ? "numeric" : "text"} maxLength={field === "number" ? 8 : field === "memo" ? 2000 : field === "artist" ? 200 : 300} disabled={busy} />}</label>
    <button className="button button-small" disabled={busy || value === savedValue} aria-label={`${label} 저장`}>{busy ? "저장 중…" : "저장"}</button>{message && <p role="status">{message}</p>}
  </form>;
}
