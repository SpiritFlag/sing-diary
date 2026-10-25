import { expect, test } from "@playwright/test";

test("mobile app shell renders without overflow or browser errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("오늘의 한 곡이");
  await expect(page.getByRole("heading", { name: "첫 번째 노래를 기다려요" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test("API rejects anonymous and forged owner requests without a redirect", async ({ request }) => {
  const result = await request.get("/api/me?ownerId=user_forged", { headers: { "x-user-id": "user_forged" } });
  expect(result.status()).toBe(401);
  expect((await result.json()).error.code).toBe("UNAUTHENTICATED");
  expect(result.headers()["cache-control"]).toBe("private, no-store");
});

test("sign-in without configured keys shows a recoverable setup screen", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "로그인 연결을 준비하고 있어요" })).toBeVisible();
  await page.getByRole("link", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL("/");
});
