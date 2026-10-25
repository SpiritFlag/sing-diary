import { afterEach, describe, expect, it, vi } from "vitest";

const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({ auth }));
import { GET } from "@/app/api/me/route";

afterEach(() => vi.unstubAllEnvs());
function configureClerk() {
  vi.stubEnv("SING_DIARY_ENV", "test");
  vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "pk_test_synthetic");
  vi.stubEnv("CLERK_SECRET_KEY", "sk_test_synthetic");
}

describe("server owner boundary (Clerk adapter mocked)", () => {
  it("denies unauthenticated API requests", async () => {
    configureClerk();
    auth.mockResolvedValue({ userId: null });
    const response = await GET();
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("UNAUTHENTICATED");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("returns the owner from the verified Clerk session", async () => {
    configureClerk();
    auth.mockResolvedValue({ userId: "user_synthetic_a" });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ownerId: "user_synthetic_a" });
  });
  it("fails closed without keys and does not auto-provision Clerk", async () => {
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "");
    vi.stubEnv("CLERK_SECRET_KEY", "");
    expect((await GET()).status).toBe(401);
    expect(auth).not.toHaveBeenCalled();
  });
});
