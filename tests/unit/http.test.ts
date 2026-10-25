import { beforeEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ owner: vi.fn(), db: vi.fn() }));
vi.mock("@/server/auth", () => ({ authenticatedOwner: mock.owner }));
vi.mock("@/server/db", () => ({ getDb: mock.db }));
import { api, jsonBody } from "@/server/http";

beforeEach(() => { mock.owner.mockResolvedValue("user_synthetic"); mock.db.mockReturnValue({}); });
const req = (body: string, headers: Record<string, string> = { "content-type": "application/json" }) => new Request("http://localhost:3000/api/visits", { method: "POST", headers, body });

it("denies anonymous requests before parsing inputs or opening the DB", async () => {
  mock.owner.mockResolvedValue(null);
  const action = vi.fn();
  const response = await api(req("bad json"), action);
  expect(response.status).toBe(401);
  expect(action).not.toHaveBeenCalled();
  expect(mock.db).not.toHaveBeenCalled();
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});

it("blocks cross-origin writes before the action runs", async () => {
  const action = vi.fn();
  const response = await api(req("{}", { "content-type": "application/json", origin: "https://other.example" }), action);
  expect(response.status).toBe(403);
  expect(action).not.toHaveBeenCalled();
  expect(mock.db).not.toHaveBeenCalled();
});

it("returns bounded JSON errors for malformed, oversized and wrong-type bodies", async () => {
  const request = req("{broken");
  expect((await api(request, async () => ({ data: await jsonBody(request) }))).status).toBe(400);
  const large = req(JSON.stringify({ memo: "x".repeat(17_000) }));
  expect((await api(large, async () => ({ data: await jsonBody(large) }))).status).toBe(413);
  const form = req("score=100", { "content-type": "application/x-www-form-urlencoded" });
  expect((await api(form, async () => ({ data: await jsonBody(form) }))).status).toBe(415);
});
