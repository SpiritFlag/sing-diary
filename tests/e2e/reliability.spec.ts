import { expect, test } from "@playwright/test";
import { mockDiary, pastVisit, uuid } from "./diary-fixture";

test("a selection response loss retries idempotently instead of making another entry", async ({ page }) => {
  const fixture = await mockDiary(page, { lostSelectionResponse: true });
  await page.goto(`/visits/${pastVisit}`);
  const choose = page.locator(`#entry-${uuid(1_001)}`).getByRole("button", { name: "오늘 선곡" });
  await choose.click();
  await expect(page.getByRole("alert").filter({ hasText: "Failed to fetch" })).toBeVisible();
  expect(fixture.selected.size).toBe(1);
  await choose.click();
  await expect(page.getByLabel("이번 곡 점수")).toBeVisible();
  expect(fixture.selected.size).toBe(1);
  expect([...fixture.selected.values()][0].score).toBeNull();
});

test("pre-write selection failure leaves navigation and database state unchanged", async ({ page }) => {
  const fixture = await mockDiary(page, { failSelection: true });
  await page.goto(`/visits/${pastVisit}`);
  const choose = page.locator(`#entry-${uuid(1_002)}`).getByRole("button", { name: "오늘 선곡" });
  await choose.click();
  await expect(page.getByRole("alert").filter({ hasText: "Failed to fetch" })).toBeVisible();
  await expect(page).toHaveURL(`/visits/${pastVisit}`);
  expect(fixture.selected.size).toBe(0);
  await choose.click();
  await expect(page.getByLabel("이번 곡 점수")).toBeVisible();
  expect(fixture.selected.size).toBe(1);
});

test("pre-write score failure preserves a draft through refresh and checks before retrying", async ({ page }) => {
  const fixture = await mockDiary(page, { failScore: true });
  await page.goto(`/entries/${uuid(9_990)}/score`);
  await page.getByLabel("이번 곡 점수").fill("97.654");
  await page.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
  await expect(page.getByRole("button", { name: "저장 상태 확인", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("이번 곡 점수")).toHaveValue("97.654");
  await expect(page.getByRole("button", { name: "저장하고 돌아가기", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "저장 상태 확인", exact: true }).click();
  await expect(page.getByText("아직 저장되지 않았어요. 초안을 확인하고 다시 저장해 주세요.")).toBeVisible();
  expect([...fixture.selected.values()][0].score).toBeNull();
  await page.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
  await expect(page).toHaveURL("/today");
  expect([...fixture.selected.values()][0].score).toBe("97.654");
});

test("two tabs preserve the losing draft and require explicit review before overwriting", async ({ context, page }) => {
  const fixture = await mockDiary(context);
  const url = `/entries/${uuid(9_991)}/score`;
  await page.goto(url);
  const other = await context.newPage(); await other.goto(url);
  await page.getByLabel("이번 곡 점수").fill("91.111");
  await other.getByLabel("이번 곡 점수").fill("99.999");
  await page.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
  await expect(page).toHaveURL("/today");
  await other.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
  await expect(other.getByRole("button", { name: "최신 기록 기준으로 검토" })).toBeVisible();
  await expect(other.getByLabel("이번 곡 점수")).toHaveValue("99.999");
  expect([...fixture.selected.values()][0].score).toBe("91.111");
  await other.getByRole("button", { name: "최신 기록 기준으로 검토" }).click();
  await other.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
  await expect(other).toHaveURL("/today");
  expect([...fixture.selected.values()][0]).toMatchObject({ score: "99.999", revision: 2 });
  await other.close();
});

test("401 retains the draft, disables repeated writes and offers sign-in", async ({ page }) => {
  const fixture = await mockDiary(page);
  await page.goto(`/entries/${uuid(9_992)}/score`);
  await page.getByLabel("이번 곡 점수").fill("98.765");
  fixture.setAuthenticated(false);
  await page.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
  await expect(page.getByRole("link", { name: "다시 로그인" })).toBeVisible();
  await expect(page.getByRole("button", { name: "저장하고 돌아가기", exact: true })).toBeDisabled();
  await expect(page.getByLabel("이번 곡 점수")).toHaveValue("98.765");
  expect([...fixture.selected.values()][0].score).toBeNull();
  expect(await page.evaluate(() => sessionStorage.getItem(`sing-diary:draft:00000000-0000-4000-8000-000000009992`))).toContain("98.765");
});

test("deleted source anchor restores a nearby row after refresh", async ({ page }) => {
  const fixture = await mockDiary(page);
  await page.goto(`/visits/${pastVisit}`);
  await page.getByRole("button", { name: "그날의 노래 더 보기" }).click();
  const original = page.locator(`#entry-${uuid(1_044)}`);
  await original.scrollIntoViewIfNeeded();
  const offset = (await original.boundingBox())!.y;
  await original.getByRole("button", { name: "오늘 선곡" }).click();
  await expect(page.getByLabel("이번 곡 점수")).toBeVisible();
  fixture.pastEntries.splice(44, 1);
  await page.reload();
  await page.getByRole("button", { name: "나중에 입력하고 돌아가기" }).click();
  const nearby = page.locator(`#entry-${uuid(1_043)}`);
  await expect(nearby.getByRole("button", { name: "오늘 선곡" })).toBeFocused();
  expect(Math.abs((await nearby.boundingBox())!.y - offset)).toBeLessThanOrEqual(8);
});

test("35-minute simulated wait collects the inactive cache and restores by cursor without autofocus", async ({ page }) => {
  const fixture = await mockDiary(page);
  await page.clock.install();
  await page.goto(`/visits/${pastVisit}`);
  await page.getByRole("button", { name: "그날의 노래 더 보기" }).click();
  await page.locator(`#entry-${uuid(1_044)}`).getByRole("button", { name: "오늘 선곡" }).click();
  await expect(page.getByLabel("이번 곡 점수")).toBeVisible();
  await page.clock.fastForward(35 * 60_000);
  await expect(page.getByLabel("이번 곡 점수")).not.toBeFocused();
  const before = fixture.calls.length;
  await page.getByRole("button", { name: "나중에 입력하고 돌아가기" }).click();
  await expect(page.locator(`#entry-${uuid(1_044)}`)).toBeVisible();
  expect(fixture.calls.slice(before).some(c => c.path.includes("cursor=30"))).toBe(true);
});
