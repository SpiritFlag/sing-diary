import { expect, test, type Page } from "@playwright/test";
import { mockDiary, todayVisit, uuid } from "./diary-fixture";

async function songFixture(page: Page, options: { loseNumberResponse?: boolean } = {}) {
  const diary = await mockDiary(page, { hasToday: true });
  const songs = diary.pastEntries.map(entry => ({ id: entry.songId, displayTitle: entry.title, artist: entry.artist as string | null, memo: null as string | null, variants: (["TJ", "KY"] as const).map(brand => ({ brand, title: null as string | null, number: brand === "KY" ? entry.number : null, support: "unknown" })) }));
  let failNumber = true, loseNumber = options.loseNumberResponse ?? false, reads = 0;
  await page.route("**/api/songs**", async route => {
    const url = new URL(route.request().url()), id = url.pathname.split("/")[3];
    if (id) {
      const song = songs.find(s => s.id === id)!;
      if (route.request().method() === "PATCH") {
        const patch = route.request().postDataJSON();
        if (patch.field === "number" && failNumber) { failNumber = false; return route.fulfill({ status: 409, json: { error: { code: "SONG_NUMBER_EXISTS", message: "이 브랜드의 곡 번호가 이미 등록되어 있습니다." } } }); }
        if (patch.brand) { const variant = song.variants.find(v => v.brand === patch.brand)!; Object.assign(variant, { [patch.field]: patch.value }, patch.field === "number" && patch.value ? { support: "available" } : {}); }
        else Object.assign(song, { [patch.field]: patch.value });
      }
      return route.fulfill({ json: song });
    }
    const q = url.searchParams.get("q") ?? "", offset = Number(url.searchParams.get("cursor") ?? 0), limit = Number(url.searchParams.get("limit") ?? 20);
    reads++;
    const matches = songs.filter(s => !q || JSON.stringify(s).includes(q));
    return route.fulfill({ json: { items: matches.slice(offset, offset + limit), nextCursor: offset + limit < matches.length ? String(offset + limit) : null } });
  });
  await page.route("**/api/visits/*/entries/number", async route => {
    const { brand, number } = route.request().postDataJSON();
    let song = songs.find(s => s.variants.some(v => v.brand === brand && v.number === number));
    if (!song) { song = { id: uuid(8000), displayTitle: "", artist: null, memo: null, variants: (["TJ", "KY"] as const).map(b => ({ brand: b, title: null, number: b === brand ? number : null, support: b === brand ? "available" : "unknown" })) }; songs.push(song); }
    const existing = diary.selected.get(song.id), entry = existing ?? { id: uuid(8001), songId: song.id, visitId: todayVisit, brand, position: diary.selected.size + 1, title: number, artist: null, number, support: "available", revision: 0, score: null };
    diary.selected.set(song.id, entry);
    if (loseNumber) { loseNumber = false; return route.abort("failed"); }
    return route.fulfill({ json: { entry, entryId: entry.id, created: !existing, revision: entry.revision, summary: diary.today(), todaySummary: diary.today() } });
  });
  return { diary, songs, reads: () => reads };
}

test("new number → score → identical filtered search and registration anchor, including refresh", async ({ page }) => {
  const { diary, songs } = await songFixture(page);
  const url = "/songs?q=98765&brand=KY&missing=all";
  await page.goto(url);
  await page.getByRole("button", { name: "번호로 새 곡 기록" }).click();
  await page.getByRole("textbox", { name: "곡 번호", exact: true }).fill("00098765");
  await page.getByRole("button", { name: "등록하고 점수 입력" }).click();
  await expect(page.getByLabel("이번 곡 점수")).toBeVisible();
  await expect(page.getByRole("heading", { name: "98765" })).toBeVisible();
  await page.reload();
  await page.getByLabel("이번 곡 점수").fill("98.765");
  await page.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByRole("button", { name: "등록하고 점수 입력" })).toBeFocused();
  expect(diary.selected.size).toBe(1);
  expect([...diary.selected.values()][0].score).toBe("98.765");
  expect(songs.filter(s => s.id === uuid(8000))).toHaveLength(1);
});

test("new number response loss reuses the same song and pending entry", async ({ page }) => {
  const { diary, songs } = await songFixture(page, { loseNumberResponse: true });
  await page.goto("/songs");
  await page.getByRole("button", { name: "번호로 새 곡 기록" }).click();
  await page.getByRole("textbox", { name: "곡 번호", exact: true }).fill("98765");
  await page.getByRole("button", { name: "등록하고 점수 입력" }).click();
  await expect(page.getByText("Failed to fetch", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "곡 번호", exact: true })).toHaveValue("98765");
  await page.getByRole("button", { name: "등록하고 점수 입력" }).click();
  await expect(page.getByLabel("이번 곡 점수")).toBeVisible();
  expect(diary.selected.size).toBe(1); expect(songs.filter(s => s.id === uuid(8000))).toHaveLength(1);
});

test("long song search returns to its original row and query without refetching the past list", async ({ page }) => {
  const fixture = await songFixture(page);
  const url = "/songs?q=봄&brand=KY&missing=all";
  await page.goto(url);
  await page.getByRole("button", { name: "내 곡 더 보기" }).click();
  const row = page.locator(`#song-${uuid(2034)}`), button = row.getByRole("button", { name: "오늘 선곡" });
  await row.scrollIntoViewIfNeeded(); const offset = (await row.boundingBox())!.y, reads = fixture.reads();
  await button.click(); await page.getByLabel("이번 곡 점수").fill("97.654");
  await page.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
  await expect(page).toHaveURL(url); await expect(button).toBeFocused();
  expect(Math.abs((await row.boundingBox())!.y - offset)).toBeLessThanOrEqual(8);
  expect(fixture.reads()).toBe(reads);
});

test("failed number edit preserves its draft while a different field saves successfully", async ({ page }) => {
  const { songs } = await songFixture(page);
  await page.goto("/songs");
  await page.getByRole("link", { name: songs[0].displayTitle, exact: true }).click();
  await page.getByRole("textbox", { name: "KY 번호", exact: true }).fill("12345");
  await page.getByRole("button", { name: "KY 번호 저장", exact: true }).click();
  await expect(page.getByText("이 브랜드의 곡 번호가 이미 등록되어 있습니다.", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "가수", exact: true }).fill("성공한 가수");
  await page.getByRole("button", { name: "가수 저장", exact: true }).click();
  await expect(page.getByRole("button", { name: "가수 저장", exact: true })).toBeDisabled();
  await expect(page.getByRole("textbox", { name: "KY 번호", exact: true })).toHaveValue("12345");
  expect(songs[0].artist).toBe("성공한 가수");
  await page.getByRole("button", { name: "KY 번호 저장", exact: true }).click();
  await expect(page.getByRole("button", { name: "KY 번호 저장", exact: true })).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "KY 지원 여부", exact: true })).toHaveValue("available");
  await page.getByRole("link", { name: "← 내 곡으로" }).click();
  await expect(page.locator(`#song-${songs[0].id}`).getByText("성공한 가수", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: songs[0].displayTitle, exact: true }).click();
  await expect(page.getByRole("heading", { name: "곡 정보 정리" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "가수", exact: true })).toHaveValue("성공한 가수");
  await expect(page.getByRole("textbox", { name: "KY 번호", exact: true })).toHaveValue("12345");
});
