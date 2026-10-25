import { describe, expect, it } from "vitest";
import { createSongSchema, dateSchema, scoreSchema, seoulDate, validScoreForBrand } from "@/lib/diary-contract";

describe("score and date policy", () => {
  it("uses Seoul calendar dates at midnight without a browser timezone", () => {
    expect(seoulDate(new Date("2026-10-25T14:59:59Z"))).toBe("2026-10-25");
    expect(seoulDate(new Date("2026-10-25T15:00:00Z"))).toBe("2026-10-26");
    expect(dateSchema.safeParse("2024-02-29").success).toBe(true);
    for (const value of ["2026-02-29", "2026-04-31", "0000-01-01", "2026-1-01"]) expect(dateSchema.safeParse(value).success).toBe(false);
  });
  it("accepts null and exact decimal strings but not JSON numbers or silent rounding", () => {
    for (const value of [null, "0", "100", "98.765", "0.001", "100.000"]) expect(validScoreForBrand(value, "KY")).toBe(true);
    for (const value of ["-1", "+1", "101", "100.001", "98.7654", "1e2", "NaN", " 98", "98.", ".5", "01", ""]) expect(validScoreForBrand(value, "KY")).toBe(false);
    for (const score of [0, 98.765, undefined]) expect(scoreSchema.safeParse({ score, revision: 0 }).success).toBe(false);
    expect(validScoreForBrand("98", "TJ")).toBe(true);
    expect(validScoreForBrand("98.000", "TJ")).toBe(false);
    expect(validScoreForBrand("98.765", "TJ")).toBe(false);
  });
  it("normalizes numbers and distinguishes unknown/unsupported/missing numbers", () => {
    const song = createSongSchema.parse({ variants: [{ brand: "TJ", number: " 001234 ", support: "available" }] });
    expect(song.variants[0].number).toBe("1234");
    expect(createSongSchema.safeParse({ variants: [{ brand: "KY", support: "available" }] }).success).toBe(true);
    expect(createSongSchema.safeParse({ variants: [{ brand: "TJ", number: "123", support: "unsupported" }] }).success).toBe(false);
    expect(createSongSchema.safeParse({ variants: [{ brand: "TJ" }, { brand: "TJ" }] }).success).toBe(false);
    expect(createSongSchema.safeParse({ ownerId: "forged-owner" }).success).toBe(false);
  });
});
