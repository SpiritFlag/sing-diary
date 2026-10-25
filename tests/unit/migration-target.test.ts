import { expect, it } from "vitest";
import { migrationTarget } from "@/lib/migration-target";

const host = "ep-orange-waterfall-aohzug0o-pooler.c-2.ap-southeast-1.aws.neon.tech";
const env = { SING_DIARY_ENV: "development", DATABASE_URL: `postgresql://synthetic:secret@${host}/sing_diary?sslmode=verify-full`, DATABASE_ALLOWED_HOST: host, DATABASE_ALLOWED_NAME: "sing_diary" };

it("uses a direct connection only for the approved new development endpoint", () => {
  const target = migrationTarget(env, "development");
  expect(target.database).toBe("sing_diary");
  expect(new URL(target.connectionString).hostname).not.toContain("-pooler");
});
it("rejects another project even if its URL and environment allowlist match each other", () => {
  expect(() => migrationTarget({ ...env, DATABASE_URL: env.DATABASE_URL.replace(host, "ep-other-pooler.neon.tech"), DATABASE_ALLOWED_HOST: "ep-other-pooler.neon.tech" }, "development")).toThrow("신규 Sing Diary");
});
it("rejects production, unspecified targets and unexpected database names", () => {
  expect(() => migrationTarget({ ...env, SING_DIARY_ENV: "production" }, "development")).toThrow("운영");
  expect(() => migrationTarget(env, undefined)).toThrow("명시적으로");
  expect(() => migrationTarget({ ...env, DATABASE_URL: env.DATABASE_URL.replace("/sing_diary?", "/legacy?"), DATABASE_ALLOWED_NAME: "legacy" }, "development")).toThrow("신규 Sing Diary");
});

it("pins an explicit production migration to the new production endpoint and empty database", () => {
  const productionHost = "ep-tiny-credit-aoi2ift4-pooler.c-2.ap-southeast-1.aws.neon.tech";
  const production = { SING_DIARY_ENV: "production", DATABASE_URL: `postgresql://synthetic:secret@${productionHost}/sing_diary_production?sslmode=verify-full`, DATABASE_ALLOWED_HOST: productionHost, DATABASE_ALLOWED_NAME: "sing_diary_production" };
  expect(migrationTarget(production, "production").database).toBe("sing_diary_production");
  expect(() => migrationTarget(production, "development")).toThrow("운영");
  expect(() => migrationTarget(env, "production")).toThrow("운영");
  expect(() => migrationTarget({ ...production, DATABASE_URL: production.DATABASE_URL.replace(productionHost, host), DATABASE_ALLOWED_HOST: host }, "production")).toThrow("신규 Sing Diary");
  expect(() => migrationTarget({ ...production, DATABASE_URL: production.DATABASE_URL.replace("/sing_diary_production?", "/sing_diary?"), DATABASE_ALLOWED_NAME: "sing_diary" }, "production")).toThrow("신규 Sing Diary");
});
