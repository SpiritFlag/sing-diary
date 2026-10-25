import { beforeEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ Pool: vi.fn(), attach: vi.fn(), drizzle: vi.fn() }));
vi.mock("pg", () => ({ Pool: mock.Pool }));
vi.mock("@vercel/functions", () => ({ attachDatabasePool: mock.attach }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: mock.drizzle }));

beforeEach(() => {
  vi.resetModules();
  delete (globalThis as typeof globalThis & { singDiaryPool?: unknown }).singDiaryPool;
  vi.stubEnv("DATABASE_URL", "postgresql://synthetic:secret@ep-synthetic-pooler.ap-southeast-1.aws.neon.tech/sing_diary?sslmode=verify-full");
  vi.stubEnv("DATABASE_ALLOWED_HOST", "ep-synthetic-pooler.ap-southeast-1.aws.neon.tech");
  vi.stubEnv("DATABASE_ALLOWED_NAME", "sing_diary");
  mock.Pool.mockImplementation(function (options) { return { on: vi.fn(), options }; });
});

it("opens no pool at import and attaches a single lazy pool across calls", async () => {
  const { getDb } = await import("@/server/db");
  expect(mock.Pool).not.toHaveBeenCalled();
  getDb(); getDb();
  expect(mock.Pool).toHaveBeenCalledTimes(1);
  expect(mock.attach).toHaveBeenCalledTimes(1);
  expect(mock.drizzle).toHaveBeenCalledTimes(2);
  vi.unstubAllEnvs();
});

it("refuses an unapproved host before opening a connection", async () => {
  vi.stubEnv("DATABASE_ALLOWED_HOST", "ep-other.neon.tech");
  const { getDb } = await import("@/server/db");
  expect(() => getDb()).toThrow("허용");
  expect(mock.Pool).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
});

it("never reuses a previous DB pool after the configured target changes", async () => {
  const { getDb } = await import("@/server/db");
  getDb();
  vi.stubEnv("DATABASE_URL", "postgresql://synthetic:secret@ep-synthetic-pooler.ap-southeast-1.aws.neon.tech/other_database?sslmode=verify-full");
  vi.stubEnv("DATABASE_ALLOWED_NAME", "other_database");
  expect(() => getDb()).toThrow("이전 연결을 재사용하지 않도록");
  expect(mock.Pool).toHaveBeenCalledTimes(1);
  vi.unstubAllEnvs();
});
