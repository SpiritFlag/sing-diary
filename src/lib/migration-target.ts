import { appEnvironment, databaseTarget } from "./config.ts";

// Non-secret endpoint identity of the NEW project, never the legacy project.
const approvedEndpoint = "ep-orange-waterfall-aohzug0o.c-2.ap-southeast-1.aws.neon.tech";
const approvedProductionEndpoint = "ep-tiny-credit-aoi2ift4.c-2.ap-southeast-1.aws.neon.tech";
export function migrationTarget(env: Record<string, string | undefined>, target: string | undefined) {
  if (target !== "test" && target !== "development" && target !== "production") throw new Error("명시적으로 test, development 또는 production 대상을 선택하세요.");
  if ((appEnvironment(env) === "production") !== (target === "production")) throw new Error("운영 환경과 명시적 마이그레이션 대상이 일치해야 합니다.");
  const config = databaseTarget(env, target === "test" ? "test" : "app");
  const url = new URL(config.connectionString);
  url.hostname = url.hostname.replace("-pooler.", ".");
  const expectedHost = target === "production" ? approvedProductionEndpoint : approvedEndpoint;
  const expectedName = target === "production" ? "sing_diary_production" : target === "test" ? "sing_diary_test" : "sing_diary";
  if (url.hostname !== expectedHost || config.database !== expectedName) throw new Error("신규 Sing Diary 프로젝트의 대상별 승인 endpoint/DB만 허용합니다.");
  return { ...config, connectionString: url.toString() };
}
