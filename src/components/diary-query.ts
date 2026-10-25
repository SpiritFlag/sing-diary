"use client";

import { useLayoutEffect, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { diaryApi, type Entry, type EntryPage, type Summary } from "@/lib/diary-api";
import { forgetPlace, savedPlace } from "@/lib/return-checkpoint";

export const useToday = () => useQuery({ queryKey: ["today"], queryFn: ({ signal }) => diaryApi<Summary>("/api/today", { signal }), retry: false });

export function useDiaryPages<T extends { nextCursor: string | null }>(key: string[], path: string, sourceUrl: string) {
  const client = useQueryClient();
  const [start, setStart] = useState(() => client.getQueryData([...key, null]) ? null : savedPlace(sourceUrl)?.cursor ?? null);
  const query = useInfiniteQuery({
    queryKey: [...key, start], initialPageParam: start,
    queryFn: ({ pageParam, signal }) => diaryApi<T>(path + (path.includes("?") ? "&" : "?") + new URLSearchParams(pageParam ? { cursor: pageParam } : {}), { signal }),
    getNextPageParam: page => page.nextCursor ?? undefined,
    staleTime: Infinity, gcTime: 30 * 60_000, retry: false, refetchOnMount: false,
  });
  return { ...query, recoveredWindow: start !== null, restart: () => {
    forgetPlace(sourceUrl);
    client.removeQueries({ queryKey: [...key, null], exact: true });
    setStart(null);
    window.scrollTo(0, 0);
  } };
}

export function useRestorePlace(url: string, ready: boolean, revision?: number) {
  useLayoutEffect(() => {
    if (!ready) return;
    const place = savedPlace(url);
    if (!place) { window.scrollTo(0, 0); return; }
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => {
      const anchor = document.getElementById(place.anchor) ?? (place.position === undefined ? null : [...document.querySelectorAll<HTMLElement>("[data-return-position]")].sort((a, b) => Math.abs(Number(a.dataset.returnPosition) - place.position!) - Math.abs(Number(b.dataset.returnPosition) - place.position!))[0]);
      if (anchor) {
        window.scrollBy(0, anchor.getBoundingClientRect().top - place.offset);
        const focus = anchor.querySelector<HTMLElement>("[data-return-focus]") ?? anchor;
        focus.focus({ preventScroll: true });
      } else window.scrollTo(0, place.anchor.startsWith("entry-") ? 0 : place.scrollY);
    }); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [url, ready, revision]);
}

export function updateEntryCache(client: QueryClient, entry: Partial<Entry> & { id: string; visitId: string }, summary?: Summary) {
  client.setQueryData<Entry>(["entry", entry.id], old => old ? { ...old, ...entry } : undefined);
  updateEntryLists(client, entry);
  if (summary) client.setQueryData(["today"], summary);
  if (entry.songId) void client.invalidateQueries({ queryKey: ["songHistory", entry.songId], refetchType: "none" });
  void client.invalidateQueries({ queryKey: ["stats"], refetchType: "none" });
}
export function updateEntryLists(client: QueryClient, entry: Partial<Entry> & { id: string; visitId: string }) {
  client.setQueriesData<InfiniteData<EntryPage, string | null>>({ queryKey: ["visitEntries", entry.visitId] }, old => old ? {
    ...old, pages: old.pages.map((page, index) => {
      const exists = old.pages.some(p => p.items.some(item => item.id === entry.id));
      const append = !exists && index === old.pages.length - 1 && page.nextCursor === null && typeof entry.title === "string" && typeof entry.position === "number";
      return { ...page, items: append ? [...page.items, entry as Entry] : page.items.map(item => item.id === entry.id ? { ...item, ...entry } : item) };
    }),
  } : undefined);
}
