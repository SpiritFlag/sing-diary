import { z } from "zod";

type Env = Record<string, string | undefined>;

export function appEnvironment(env: Env) {
  return z.enum(["development", "test", "production"]).parse(env.SING_DIARY_ENV ?? "development");
}

export function clerkConfigured(env: Env) {
  const publicKey = env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim();
  const secretKey = env.CLERK_SECRET_KEY?.trim();
  if (!publicKey && !secretKey) return false;
  if (!publicKey || !secretKey) throw new Error("Clerk 키 두 개를 함께 설정해야 합니다.");
  const production = appEnvironment(env) === "production";
  if (!publicKey.startsWith(production ? "pk_live_" : "pk_test_") ||
      !secretKey.startsWith(production ? "sk_live_" : "sk_test_")) {
    throw new Error("Clerk 키와 SING_DIARY_ENV 환경이 일치하지 않습니다.");
  }
  return true;
}

// Pin non-production connections to an explicitly approved host AND database.
// Never include the URL (which contains a password) in an error message.
export function databaseTarget(env: Env, target: "app" | "test" = "app") {
  const prefix = target === "test" ? "TEST_DATABASE" : "DATABASE";
  const raw = env[`${prefix}_URL`]?.trim();
  if (!raw) throw new Error(`${prefix}_URL 설정이 필요합니다.`);
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("올바른 PostgreSQL URL이 필요합니다."); }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("PostgreSQL 연결만 허용합니다.");
  }
  const name = decodeURIComponent(url.pathname.slice(1));
  const host = env[`${prefix}_ALLOWED_HOST`]?.trim();
  const allowedName = env[`${prefix}_ALLOWED_NAME`]?.trim();
  if (!host || !allowedName || url.hostname !== host || name !== allowedName) {
    throw new Error(`${prefix} 허용 호스트/DB 이름과 연결 대상이 다릅니다.`);
  }
  if (target === "test" && !/(^|[_-])test([_-]|$)/i.test(name)) {
    throw new Error("통합 테스트는 test 이름의 독립 DB에서만 실행합니다.");
  }
  if (target === "test" && env.DATABASE_URL) {
    let appUrl: URL;
    try { appUrl = new URL(env.DATABASE_URL); } catch { throw new Error("앱 DB URL 설정을 확인하세요."); }
    // Neon pooled/direct hosts identify the same endpoint.
    const normalize = (value: string) => value.replace("-pooler.", ".");
    if (normalize(appUrl.hostname) === normalize(url.hostname) && appUrl.pathname === url.pathname) {
      throw new Error("앱 DB와 테스트 DB는 분리해야 합니다.");
    }
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!local && (!url.hostname.endsWith(".neon.tech") ||
      !["require", "verify-full"].includes(url.searchParams.get("sslmode") ?? ""))) {
    throw new Error("원격 DB는 TLS가 설정된 Neon 연결이어야 합니다.");
  }
  if (target === "app" && !local && !url.hostname.includes("-pooler.")) {
    throw new Error("앱에는 Neon pooled 연결을 사용하세요.");
  }
  return { connectionString: raw, host: url.hostname, database: name };
}
