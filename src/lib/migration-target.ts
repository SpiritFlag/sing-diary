import { appEnvironment, databaseTarget } from "./config.ts";

// Non-secret endpoint identity of the NEW project, never the legacy project.
const approvedEndpoint = "ep-orange-waterfall-aohzug0o.c-2.ap-southeast-1.aws.neon.tech";
export function migrationTarget(env: Record<string, string | undefined>, target: string | undefined) {
  if (target !== "test" && target !== "development") throw new Error("명시적으로 test 또는 development 대상을 선택하세요.");
  if (appEnvironment(env) === "production") throw new Error("운영 마이그레이션은 이 명령으로 허용하지 않습니다.");
  const config = databaseTarget(env, target === "test" ? "test" : "app");
  const url = new URL(config.connectionString);
  url.hostname = url.hostname.replace("-pooler.", ".");
  if (url.hostname !== approvedEndpoint || config.database !== (target === "test" ? "sing_diary_test" : "sing_diary")) throw new Error("신규 Sing Diary 프로젝트의 승인된 개발/테스트 DB만 허용합니다.");
  return { ...config, connectionString: url.toString() };
}
