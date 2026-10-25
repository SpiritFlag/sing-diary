import { expect, it } from "vitest";
import { planLegacyImport, type LegacySnapshot } from "@/lib/legacy-import";

const song = "00000000-0000-4000-8000-000000000001", visit = "00000000-0000-4000-8000-000000000002", entry = "00000000-0000-4000-8000-000000000003";
const time = "2026-08-22 12:00:00.123456+00";
const snapshot = (): LegacySnapshot => ({ version: 1, source: { project: "fragrant-bird-18488589", branch: "br-shiny-math-azrrzpcv", database: "neondb" }, exportedAt: "2026-10-25T00:00:00Z", songs: [{ id: song, owner_id: "old-owner", title: "TJ 전용 제목", artist: "가수", memo: "기존 메모\n그대로", created_at: time, updated_at: time }], numbers: [{ song_id: song, brand: "TJ", number: "0012345", status: "AVAILABLE" }], sessions: [{ id: visit, owner_id: "old-owner", visit_date: "2026-08-22", venue: "이전 장소", brand: "TJ", is_public: false, closed_at: time, created_at: time }], entries: [{ id: entry, session_id: visit, song_id: song, position: 4, score: "98.00", created_at: time }] });
const mapping = { "old-owner": "user_synthetic_target" };

it("moves titles only to TJ and preserves ids, notes, order, device and approved owner", () => {
  const plan = planLegacyImport(snapshot(), mapping);
  expect(plan.songs[0]).toMatchObject({ id: song, displayTitle: null, artist: "가수", memo: "기존 메모\n그대로", ownerId: "user_synthetic_target" });
  expect(plan.variants).toEqual([expect.objectContaining({ brand: "TJ", title: "TJ 전용 제목", number: "12345", support: "available" }), expect.objectContaining({ brand: "KY", title: null, number: null, support: "unknown" })]);
  expect(plan.entries[0]).toMatchObject({ id: entry, visitId: visit, songId: song, position: 4, score: "98", brand: "TJ", revision: 0 });
  expect(plan.visits[0]).toMatchObject({ id: visit, visitDate: "2026-08-22", place: "이전 장소", lastPosition: 4 });
});
it("preserves null/zero/KY decimals and explicit unsupported values", () => {
  const source = snapshot(); source.sessions[0].brand = "KY"; source.entries[0].score = "89.15";
  source.numbers.push({ song_id: song, brand: "KY", number: null, status: "UNSUPPORTED" });
  expect(planLegacyImport(source, mapping).entries[0].score).toBe("89.15");
  expect(planLegacyImport(source, mapping).variants[1]).toMatchObject({ title: null, support: "unsupported" });
  source.entries[0].score = null; expect(planLegacyImport(source, mapping).entries[0].score).toBeNull();
  source.entries[0].score = "0.00"; expect(planLegacyImport(source, mapping).entries[0].score).toBe("0.00");
});
it("rejects unmapped owners and incompatible records instead of silently dropping or merging them", () => {
  expect(() => planLegacyImport(snapshot(), {})).toThrow("owner mapping");
  const fractional = snapshot(); fractional.entries[0].score = "98.50"; expect(() => planLegacyImport(fractional, mapping)).toThrow("score incompatible");
  const duplicate = snapshot(); duplicate.entries.push({ ...duplicate.entries[0], id: "00000000-0000-4000-8000-000000000004" }); expect(() => planLegacyImport(duplicate, mapping)).toThrow("repeated song");
  const crossOwner = snapshot(); crossOwner.songs[0].owner_id = "someone-else"; expect(() => planLegacyImport(crossOwner, { ...mapping, "someone-else": "user_other" })).toThrow("cross-owner");
});
