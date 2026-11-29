import { expect, test } from "@playwright/test";
import { mockDiary, pastVisit, uuid } from "./diary-fixture";

test("filtered long list → middle song → saved score → same row/filter and parent position", async ({ page }) => {
  const fixture = await mockDiary(page);
  await page.goto("/visits?q=봄&month=2026-10");
  await page.getByRole("button", { name: "이전 방문 더 보기" }).click();
  const visit = page.locator(`#visit-${pastVisit}`);
  await visit.scrollIntoViewIfNeeded();
  const visitOffset = (await visit.boundingBox())!.y;
  await visit.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/visits/${pastVisit}`));
  await page.getByLabel("오늘 부를 기기").selectOption("TJ");
  await page.getByRole("button", { name: "그날의 노래 더 보기" }).click();
  const row = page.locator(`#entry-${uuid(1_044)}`);
  await row.scrollIntoViewIfNeeded();
  const offset = (await row.boundingBox())!.y;
  const pastQueries = () => fixture.calls.filter(c => c.method === "GET" && (c.path.startsWith(`/api/visits/${pastVisit}`) || c.path.startsWith("/api/visits?"))).length;
  const before = pastQueries();
  await row.getByRole("button", { name: "오늘 선곡" }).click();
  await expect(page).toHaveURL(/\/entries\/.*\/score/);
  const returnKey = new URL(page.url()).searchParams.get("returnKey");
  await expect(page.getByText("번호 미입력", { exact: true })).toBeVisible();
  await expect(page.getByText("TJ", { exact: true })).toBeVisible();
  expect(fixture.calls.filter(c => c.method === "POST" && c.path === "/api/visits")).toMatchObject([{ body: { defaultBrand: "TJ" } }]);
  await expect(page.getByLabel("이번 곡 점수")).not.toBeFocused();
  await page.getByLabel("이번 곡 점수").fill("98");
  await page.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/visits/${pastVisit}\\?from=`));
  await expect.poll(async () => Math.abs((await row.boundingBox())!.y - offset)).toBeLessThanOrEqual(8);
  expect(await page.evaluate(() => history.state.singDiaryOrigin)).toBe(returnKey);
  await expect(row.getByRole("button", { name: "오늘 선곡" })).toBeFocused();
  await expect(page.getByTestId("today-summary")).toHaveText("1곡 · 미채점 0곡");
  expect(pastQueries()).toBe(before);
  console.log(JSON.stringify({ entryOffsetError: Math.abs((await row.boundingBox())!.y - offset), pastReadsBefore: before, pastReadsAfter: pastQueries() }));
  expect([...fixture.selected.values()][0]).toMatchObject({ brand: "TJ", score: "98", revision: 1 });
  await page.getByRole("link", { name: "← 방문 목록" }).click();
  await expect(page).toHaveURL(/\/visits\?q=.*&month=2026-10$/);
  await expect(page.getByLabel("노래·가수·장소")).toHaveValue("봄");
  await expect.poll(async () => Math.abs((await visit.boundingBox())!.y - visitOffset)).toBeLessThanOrEqual(8);
  expect(pastQueries()).toBe(before);
  console.log(JSON.stringify({ visitOffsetError: Math.abs((await visit.boundingBox())!.y - visitOffset) }));
});

test("refresh during waiting restores only the checkpoint page after query cache loss", async ({ page }) => {
  const fixture = await mockDiary(page, { hasToday: true });
  await page.goto(`/visits/${pastVisit}?from=%2Fvisits%3Fq%3Dspring`);
  await page.getByRole("button", { name: "그날의 노래 더 보기" }).click();
  const row = page.locator(`#entry-${uuid(1_044)}`);
  await row.scrollIntoViewIfNeeded();
  await row.getByRole("button", { name: "오늘 선곡" }).click();
  await expect(page.getByLabel("이번 곡 점수")).toBeVisible();
  await page.reload();
  await page.getByLabel("이번 곡 점수").fill("98.765");
  const beforeReturn = fixture.calls.length;
  await page.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
  await expect(row).toBeVisible();
  const reads = fixture.calls.slice(beforeReturn).filter(c => c.method === "GET" && c.path.startsWith(`/api/visits/${pastVisit}`));
  expect(reads).toHaveLength(1);
  expect(reads[0].path).toContain("cursor=30");
  await expect(page.getByText("이전에 보던 곡 구간부터 표시했어요.")).toBeVisible();
  await page.getByRole("button", { name: "처음부터 보기", exact: true }).click();
  await expect(page.locator(`#entry-${uuid(1_000)}`)).toBeVisible();
});

test("later input retains an unscored server entry and today's cached list updates", async ({ page }) => {
  const fixture = await mockDiary(page, { hasToday: true });
  await page.goto("/today");
  await expect(page.getByRole("heading", { name: "첫 번째 노래를 기다려요" })).toBeVisible();
  await page.getByRole("link", { name: "지난 기록에서 고르기", exact: true }).click();
  await page.getByRole("button", { name: "이전 방문 더 보기" }).click();
  await page.locator(`#visit-${pastVisit}`).getByRole("link").click();
  await page.locator(`#entry-${uuid(1_003)}`).getByRole("button", { name: "오늘 선곡" }).click();
  await expect(page.getByLabel("이번 곡 점수")).toBeVisible();
  await page.getByRole("button", { name: "나중에 입력하고 돌아가기" }).click();
  await expect(page.getByTestId("today-summary")).toHaveText("1곡 · 미채점 1곡");
  expect([...fixture.selected.values()][0].score).toBeNull();
  await page.getByRole("navigation", { name: "기록장 메뉴" }).getByRole("link", { name: "오늘의 기록" }).click();
  await expect(page.getByRole("button", { name: "점수 입력", exact: true })).toBeVisible();
  expect(fixture.calls.filter(c => c.method === "POST" && c.path === "/api/visits")).toHaveLength(0);
});

test("later input preserves pending entry and reopening an existing score never clears it", async ({ page }) => {
  const fixture = await mockDiary(page, { alreadyScored: true });
  await page.goto(`/visits/${pastVisit}`);
  const row = page.locator(`#entry-${uuid(1_001)}`);
  await row.getByRole("button", { name: "오늘 선곡" }).click();
  await expect(page.getByLabel("이번 곡 점수")).toHaveValue("97.321");
  await expect(page.getByText("기존 선곡이에요. 점수만 확인하거나 바꿀 수 있어요.")).toBeVisible();
  await page.getByRole("button", { name: "나중에 입력하고 돌아가기" }).click();
  await expect(page).toHaveURL(`/visits/${pastVisit}`);
  expect([...fixture.selected.values()][0].score).toBe("97.321");
  await row.getByRole("button", { name: "오늘 선곡" }).click();
  await expect(page.getByLabel("이번 곡 점수")).toHaveValue("97.321");
  expect(fixture.selected.size).toBe(1);
});

test("direct score URL uses a validated internal fallback and never opens the keyboard automatically", async ({ page }) => {
  await mockDiary(page);
  await page.goto(`/entries/${uuid(9_999)}/score?returnTo=https://other.example`);
  await expect(page.getByLabel("이번 곡 점수")).toBeVisible();
  await expect(page.getByLabel("이번 곡 점수")).not.toBeFocused();
  await page.getByRole("button", { name: "나중에 입력하고 돌아가기" }).click();
  await expect(page).toHaveURL("/today");
  await expect(page.getByRole("button", { name: "점수 입력", exact: true })).toBeVisible();
});

test("lost score response keeps the draft until server confirmation succeeds", async ({ page }) => {
  const fixture = await mockDiary(page, { lostScoreResponse: true });
  await page.goto(`/visits/${pastVisit}`);
  await page.locator(`#entry-${uuid(1_002)}`).getByRole("button", { name: "오늘 선곡" }).click();
  await page.getByLabel("이번 곡 점수").fill("98.765");
  await page.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
  await expect(page.getByRole("button", { name: "저장 상태 확인", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/score/);
  await expect(page.getByLabel("이번 곡 점수")).toHaveValue("98.765");
  await page.getByRole("button", { name: "저장 상태 확인", exact: true }).click();
  await expect(page).toHaveURL(`/visits/${pastVisit}`);
  expect(fixture.calls.filter(c => c.method === "PATCH")).toHaveLength(1);
  expect([...fixture.selected.values()][0].score).toBe("98.765");
});

test("a TJ visit started today keeps TJ when choosing a song from a past KY visit", async ({ page }) => {
  const fixture = await mockDiary(page);
  await page.goto("/today");
  await expect(page.getByRole("heading", { name: "오늘의 첫 방문을 시작해요" })).toBeVisible();
  await page.getByRole("combobox", { name: "기기", exact: true }).selectOption("TJ");
  await page.getByRole("button", { name: "오늘 방문 시작", exact: true }).click();
  await expect(page.getByRole("heading", { name: "첫 번째 노래를 기다려요" })).toBeVisible();
  await page.getByRole("link", { name: "지난 기록에서 고르기", exact: true }).click();
  await page.getByRole("button", { name: "이전 방문 더 보기" }).click();
  await page.locator(`#visit-${pastVisit}`).getByRole("link").click();
  const row = page.locator(`#entry-${uuid(1_003)}`);
  await expect(row).toContainText("KY");
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await row.getByRole("button", { name: "오늘 선곡" }).click();
  await expect(page.getByText("TJ", { exact: true })).toBeVisible();
  await expect(page.getByLabel("이번 곡 점수")).toHaveAttribute("inputmode", "numeric");
  await page.getByRole("button", { name: "나중에 입력하고 돌아가기" }).click();
  await expect(row.getByRole("button", { name: "오늘 선곡" })).toBeFocused();
  await expect(page.getByRole("combobox")).toHaveCount(0);
  expect([...fixture.selected.values()]).toMatchObject([{ brand: "TJ" }]);
  expect(fixture.calls.filter(c => c.method === "POST" && c.path === "/api/visits")).toHaveLength(1);
});
