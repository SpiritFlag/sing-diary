import type { Page, BrowserContext } from "@playwright/test";

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const pastVisit = uuid(1), todayVisit = uuid(2);
export async function mockDiary(page: Page | BrowserContext, options: { hasToday?: boolean; alreadyScored?: boolean; lostScoreResponse?: boolean; lostSelectionResponse?: boolean; failSelection?: boolean; failScore?: boolean } = {}) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const visits = Array.from({ length: 28 }, (_, i) => ({ id: i === 25 ? pastVisit : uuid(10 + i), visitDate: `2026-10-${String(31 - i).padStart(2, "0")}`, place: `합성 봄 노래방 ${i + 1}`, defaultBrand: "KY" }));
  const pastEntries = Array.from({ length: 65 }, (_, i) => ({ id: uuid(1_000 + i), songId: uuid(2_000 + i), visitId: pastVisit, brand: "KY", position: i + 1, score: i % 4 === 0 ? null : "90.123", revision: 0, title: `봄의 합성 노래 ${i + 1}`, artist: "합성 가수", number: i === 44 ? null : String(12_300 + i), support: "unknown" }));
  const selected = new Map<string, Record<string, unknown>>();
  let hasToday = options.hasToday ?? false;
  let loseResponse = options.lostScoreResponse ?? false;
  let loseSelection = options.lostSelectionResponse ?? false, failSelection = options.failSelection ?? false, failScore = options.failScore ?? false, authenticated = true;
  const today = () => ({ visitId: hasToday ? todayVisit : null, visitDate: "2026-10-25", total: selected.size, scored: [...selected.values()].filter(e => e.score !== null).length, pending: [...selected.values()].filter(e => e.score === null).length });
  await page.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    let body: Record<string, unknown> = {};
    if (request.postData()) body = request.postDataJSON();
    calls.push({ method, path: url.pathname + url.search, body });
    const respond = (data: unknown, status = 200) => route.fulfill({ status, json: data });
    if (!authenticated) return respond({ error: { code: "UNAUTHENTICATED", message: "로그인이 필요합니다." } }, 401);
    if (url.pathname === "/api/today") return respond(today());
    if (url.pathname === "/api/visits" && method === "POST") { hasToday = true; return respond({ created: true, visit: { id: todayVisit, visitDate: "2026-10-25", place: "오늘 합성", defaultBrand: body.defaultBrand ?? "KY" } }, 201); }
    if (url.pathname === "/api/visits") {
      const offset = Number(url.searchParams.get("cursor") ?? 0), limit = Number(url.searchParams.get("limit") ?? 20);
      return respond({ items: visits.slice(offset, offset + limit), nextCursor: offset + limit < visits.length ? String(offset + limit) : null });
    }
    if (url.pathname.endsWith("/entries") && method === "POST") {
      if (failSelection) { failSelection = false; return route.abort("failed"); }
      const old = selected.get(String(body.songId));
      const source = pastEntries.find(e => e.songId === body.songId)!;
      if (!source) return respond({ error: { code: "SONG_NOT_FOUND", message: "곡 없음" } }, 404);
      const entry = old ?? { ...source, id: uuid(3_000 + source.position), visitId: todayVisit, position: selected.size + 1, brand: body.brand ?? "KY", score: options.alreadyScored ? "97.321" : null, revision: options.alreadyScored ? 2 : 0 };
      selected.set(String(body.songId), entry); hasToday = true;
      if (loseSelection) { loseSelection = false; return route.abort("failed"); }
      return respond({ entry, entryId: entry.id, revision: entry.revision, created: !old && !options.alreadyScored, summary: today(), todaySummary: today() }, old ? 200 : 201);
    }
    if (/^\/api\/visits\//.test(url.pathname)) {
      const isToday = url.pathname.includes(todayVisit), items = isToday ? [...selected.values()] : pastEntries;
      const offset = Number(url.searchParams.get("cursor") ?? 0), limit = Number(url.searchParams.get("limit") ?? 30);
      return respond({ visit: { id: isToday ? todayVisit : pastVisit, visitDate: isToday ? "2026-10-25" : "2026-10-06", place: isToday ? "오늘 합성" : "합성 봄 노래방 26", defaultBrand: "KY" }, items: items.slice(offset, offset + limit), nextCursor: offset + limit < items.length ? String(offset + limit) : null });
    }
    if (/^\/api\/entries\//.test(url.pathname)) {
      const id = url.pathname.split("/")[3];
      let entry = [...selected.values()].find(e => e.id === id);
      if (!entry) {
        const source = pastEntries[44];
        entry = { ...source, id, visitId: todayVisit, score: null, revision: 0 };
        selected.set(source.songId, entry); hasToday = true;
      }
      if (method === "PATCH") {
        if (failScore) { failScore = false; return route.abort("failed"); }
        if (body.revision !== entry.revision) return respond({ error: { code: "REVISION_CONFLICT", message: "충돌", details: { current: entry } } }, 409);
        entry.score = String(body.score).includes(".") ? String(body.score).padEnd(String(body.score).indexOf(".") + 4, "0") : `${body.score}.000`;
        entry.revision = Number(entry.revision) + 1;
        if (loseResponse) { loseResponse = false; return route.abort("failed"); }
        return respond({ entry, todaySummary: today() });
      }
      return respond(entry);
    }
    return respond({ error: { code: "NOT_FOUND", message: "합성 경로 없음" } }, 404);
  });
  return { calls, selected, today, pastEntries, setAuthenticated: (value: boolean) => { authenticated = value; } };
}
