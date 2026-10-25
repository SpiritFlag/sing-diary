import { describe, expect, it } from "vitest";
import { clerkConfigured, databaseTarget } from "@/lib/config";

const env = {
  DATABASE_URL: "postgresql://user:synthetic@ep-synthetic-pooler.ap-southeast-1.aws.neon.tech/sing_diary?sslmode=require",
  DATABASE_ALLOWED_HOST: "ep-synthetic-pooler.ap-southeast-1.aws.neon.tech",
  DATABASE_ALLOWED_NAME: "sing_diary",
};

describe("development resource boundaries", () => {
  it("accepts only the explicitly approved database", () => {
    expect(databaseTarget(env).database).toBe("sing_diary");
    expect(() => databaseTarget({ ...env, DATABASE_ALLOWED_HOST: "ep-other.neon.tech" })).toThrow("허용");
    expect(() => databaseTarget({ ...env, DATABASE_ALLOWED_NAME: "legacy" })).toThrow("허용");
    expect(() => databaseTarget({ ...env, DATABASE_ALLOWED_HOST: "" })).toThrow("허용");
  });
  it("requires pooled TLS for remote app traffic", () => {
    expect(() => databaseTarget({ ...env, DATABASE_URL: env.DATABASE_URL.replace("sslmode=require", "sslmode=disable") })).toThrow("TLS");
    expect(() => databaseTarget({ ...env, DATABASE_URL: env.DATABASE_URL.replace("-pooler", ""), DATABASE_ALLOWED_HOST: env.DATABASE_ALLOWED_HOST.replace("-pooler", "") })).toThrow("pooled");
  });
  it("never falls back from test DB to app DB", () => {
    expect(() => databaseTarget(env, "test")).toThrow("TEST_DATABASE_URL");
    expect(() => databaseTarget({ ...env, TEST_DATABASE_URL: env.DATABASE_URL, TEST_DATABASE_ALLOWED_HOST: env.DATABASE_ALLOWED_HOST, TEST_DATABASE_ALLOWED_NAME: "sing_diary" }, "test")).toThrow("독립 DB");
  });
  it("does not leak credentials in malformed URL errors", () => {
    expect(() => databaseTarget({ ...env, DATABASE_URL: "not-a-url:synthetic-secret" })).toThrow("PostgreSQL");
    try { databaseTarget({ ...env, DATABASE_URL: "bad-secret" }); } catch (error) { expect(String(error)).not.toContain("bad-secret"); }
  });
  it("rejects live Clerk keys in development and partial configuration", () => {
    expect(clerkConfigured({})).toBe(false);
    expect(() => clerkConfigured({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_synthetic" })).toThrow("함께");
    expect(() => clerkConfigured({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_synthetic", CLERK_SECRET_KEY: "sk_live_synthetic" })).toThrow("환경");
    expect(clerkConfigured({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_synthetic", CLERK_SECRET_KEY: "sk_test_synthetic" })).toBe(true);
  });
});
