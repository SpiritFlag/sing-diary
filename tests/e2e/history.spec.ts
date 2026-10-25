import { expect, test, type Page } from "@playwright/test";
import { mockDiary, pastVisit, uuid } from "./diary-fixture";

async function mockHistory(page: Page) {
  const diary = await mockDiary(page, { hasToday: true });
  const calls: string[] = [];
  const range = (period: string) => ({ period, from: period === "all" ? null : "2026-07-28", to: "2026-10-25" });
  const day = (ago: number) => new Date(Date.parse("2026-10-25T00:00:00Z") - ago * 86400000).toISOString().slice(0, 10);
  await page.route("**/api/songs/*", async route => {
    const id = new URL(route.request().url()).pathname.split("/")[3], source = diary.pastEntries.find(e => e.songId === id)!;
    return route.fulfill({ json: { id, displayTitle: source.title, artist: source.artist, memo: null, variants: (["KY", "TJ"] as const).map(brand => ({ brand, title: null, number: source.number, support: "unknown" })) } });
  });
  await page.route("**/api/stats**", async route => {
    const params = new URL(route.request().url()).searchParams, brand = params.get("brand") ?? "KY", sort = params.get("sort") ?? "frequent";
    calls.push(`/api/stats?${params}`);
    const ids = sort === "frequent" ? [0, 1] : [1, 0];
    return route.fulfill({ json: { range: range(params.get("period") ?? "90"), brand, sort, minimumScoreSamples: 3, limit: 20, items: brand === "TJ" ? [] : ids.map(i => ({ songId: diary.pastEntries[i].songId, title: diary.pastEntries[i].title, artist: "합성 가수", total: i === 0 ? 10 : 3, scored: i === 0 ? 5 : 3, average: i === 0 ? "80.000" : "99.000", best: "100.000", lastVisit: day(1), lastScore: "98.765", lastScoredDate: day(1) })) } });
  });
  await page.route("**/api/songs/*/history**", async route => {
    const url = new URL(route.request().url()), brand = url.searchParams.get("brand") ?? "KY", songId = url.pathname.split("/")[3], source = diary.pastEntries.find(e => e.songId === songId)!;
    calls.push(url.pathname + url.search);
    const selected = [...diary.selected.values()].filter(e => e.songId === songId && e.brand === brand).map(e => ({ id: e.id, visitId: e.visitId, visitDate: "2026-10-25", place: "오늘 합성", brand, score: e.score }));
    const records = brand === "TJ" ? [] : [...selected, ...Array.from({ length: 25 }, (_, i) => ({ id: uuid(5000 + i), visitId: pastVisit, visitDate: day(i + 1), place: `합성 방문 ${i}`, brand, score: i === 1 ? null : i === 2 ? "0.000" : "98.765" }))];
    const offset = Number(url.searchParams.get("cursor") ?? 0);
    return route.fulfill({ json: { song: { id: songId, displayTitle: source.title, artist: source.artist, variants: (["KY", "TJ"] as const).map(b => ({ brand: b, number: source.number, title: null, support: "unknown" })) }, brand, range: range(url.searchParams.get("period") ?? "90"), summary: [{ brand: "KY", total: 25 + selected.length, scored: 24 + selected.length, average: "94.000", best: "98.765", lastVisit: day(1), lastScore: selected[0]?.score ?? "98.765", lastScoredDate: selected.length ? day(0) : day(1) }], items: records.slice(offset, offset + 20), nextCursor: offset + 20 < records.length ? String(offset + 20) : null } });
  });
  return { diary, calls };
}

test("rankings show period, device and sample criteria and retain rank position after history", async ({ page }) => {
  await mockHistory(page);
  await page.goto("/stats");
  await expect(page.getByRole("heading", { name: "KY · 자주 부른 곡" })).toBeVisible();
  await expect(page.getByText(/미채점을 포함한 선곡 횟수 순/)).toBeVisible();
  const first = page.locator(".ranking-list li").first();
  await expect(first).toContainText("봄의 합성 노래 1");
  await page.getByRole("combobox", { name: "순위 기준" }).selectOption("score");
  await page.getByRole("combobox", { name: "기간", exact: true }).selectOption("all");
  await page.getByRole("button", { name: "적용", exact: true }).click();
  await expect(page.getByText(/채점 3회 이상인 곡만/)).toBeVisible();
  await expect(page.getByText(/전체 기록 · 2026-10-25까지/)).toBeVisible();
  await expect(first).toContainText("봄의 합성 노래 2");
  await first.getByRole("link").click();
  await expect(page.getByRole("heading", { name: "봄의 합성 노래 2", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "KY 집계" })).toContainText("채점 표본");
  await expect(page.getByRole("region", { name: "TJ 집계" })).toContainText("0회");
  await expect(page.getByRole("img", { name: "KY 점수 추이" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("0.000점");
  await expect(page.getByRole("table")).toContainText("미채점");
  const historyUrl = page.url();
  for (let i = 0; i < 2; i++) {
    await page.getByRole("link", { name: "곡 정보 수정", exact: true }).click();
    await expect(page.getByRole("heading", { name: "곡 정보 정리" })).toBeVisible();
    await page.getByRole("link", { name: "점수 이력 보기", exact: true }).click();
    await expect(page).toHaveURL(historyUrl);
    await expect(page.getByRole("table")).toBeVisible();
  }
  await page.getByRole("link", { name: "← 이전 목록" }).click();
  await expect(first.getByRole("link")).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("history pages stay bounded and score save restores the original row after a new entry arrives", async ({ page }) => {
  const { diary, calls } = await mockHistory(page);
  const url = `/songs/${diary.pastEntries[0].songId}/history?brand=KY&period=90`;
  await page.goto(url);
  await expect(page.locator("tbody tr")).toHaveCount(20);
  const row = page.locator(`#history-${uuid(5004)}`), button = row.getByRole("button", { name: "오늘 선곡" });
  await row.scrollIntoViewIfNeeded(); const offset = (await row.boundingBox())!.y;
  await button.click(); await page.getByLabel("이번 곡 점수").fill("97.654");
  await page.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByRole("region", { name: "KY 집계" })).toContainText("26회");
  await expect(button).toBeFocused();
  await expect.poll(async () => Math.abs((await row.boundingBox())!.y - offset)).toBeLessThanOrEqual(8);
  expect([...diary.selected.values()][0].score).toBe("97.654");
  await page.getByRole("link", { name: "이전 기록 20개" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(6);
  expect(calls.some(c => c.includes("cursor=20"))).toBe(true);
});

test("unscored/empty device history and authentication failures remain readable", async ({ page }) => {
  const { diary } = await mockHistory(page);
  await page.goto(`/songs/${diary.pastEntries[0].songId}/history?brand=TJ&period=all`);
  await expect(page.getByRole("heading", { name: "이 기간의 TJ 기록이 없어요" })).toBeVisible();
  await expect(page.getByText("이 구간에는 채점한 기록이 없어 그래프를 그리지 않았어요.")).toBeVisible();
  await page.goto("/stats?brand=TJ&sort=score&period=all");
  await expect(page.getByRole("heading", { name: "채점 표본이 충분한 곡이 없어요" })).toBeVisible();
  await page.route("**/api/stats**", route => route.fulfill({ status: 401, json: { error: { code: "UNAUTHENTICATED", message: "로그인이 필요합니다." } } }));
  await page.reload();
  await expect(page.getByRole("link", { name: "로그인하기" })).toBeVisible();
});
