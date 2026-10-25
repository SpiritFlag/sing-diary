import { beforeEach, expect, it } from "vitest";
import { beginRoundtrip, canReturnBack, capturePlace, clearDraft, markScoreHistory, readCheckpoint, readDraft, safeReturnUrl, savedPlace, writeDraft } from "@/lib/return-checkpoint";
import { reconcileAccount } from "@/lib/account-storage";

beforeEach(() => { sessionStorage.clear(); history.replaceState({}, ""); document.body.innerHTML = '<div id="entry-example" tabindex="-1">곡 행</div>'; });
it("accepts only diary-internal return destinations", () => {
  for (const url of ["https://other.example", "//other.example", "javascript:alert(1)", "/\\other.example", "/sign-in", "/visits/invalid-id"]) expect(safeReturnUrl(url)).toBe("/today");
  expect(safeReturnUrl("/visits?q=봄&month=2026-10")).toBe("/visits?q=%EB%B4%84&month=2026-10");
  expect(safeReturnUrl("/today")).toBe("/today");
  expect(safeReturnUrl("/songs?q=12345&brand=KY")).toBe("/songs?q=12345&brand=KY");
  expect(safeReturnUrl("/songs/export")).toBe("/today");
  expect(safeReturnUrl("/stats?brand=TJ")).toBe("/stats?brand=TJ");
  expect(safeReturnUrl("/songs/00000000-0000-4000-8000-000000000001/history?brand=KY")).toContain("/history?brand=KY");
  expect(safeReturnUrl("/songs/not-an-id/history")).toBe("/today");
});
it("stores only navigation coordinates and recognizes a same-document score history", () => {
  const place = capturePlace("/visits", "entry-example", "cursor-page-2");
  expect(savedPlace("/visits")).toMatchObject({ anchor: "entry-example", cursor: "cursor-page-2" });
  const checkpoint = beginRoundtrip(place);
  expect(readCheckpoint(checkpoint.key)).toEqual(checkpoint);
  expect(canReturnBack(checkpoint.key)).toBe(false);
  markScoreHistory(checkpoint.key);
  expect(canReturnBack(checkpoint.key)).toBe(true);
  expect(readCheckpoint("bad-key")).toBeNull();
});
it("preserves pending drafts and clears checkpoints/drafts on account change", () => {
  reconcileAccount(sessionStorage, "account-a");
  const checkpoint = beginRoundtrip(capturePlace("/today", "entry-example", null));
  writeDraft("entry-id", { value: "98.765", revision: 4, pending: true });
  expect(readDraft("entry-id")).toEqual({ value: "98.765", revision: 4, pending: true });
  reconcileAccount(sessionStorage, "account-b");
  expect(readDraft("entry-id")).toBeNull();
  expect(readCheckpoint(checkpoint.key)).toBeNull();
  writeDraft("entry-id", { value: "0", revision: 0, pending: false });
  clearDraft("entry-id"); expect(readDraft("entry-id")).toBeNull();
});
