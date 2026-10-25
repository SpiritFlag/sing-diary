import "server-only";
import { ZodError } from "zod";
import { authenticatedOwner } from "./auth";
import { getDb, type DiaryDb } from "./db";
import { DiaryError } from "./errors";
import { emptyMetrics, requestMetrics, timingHeader } from "./metrics";

export const queryInput = (request: Request) => Object.fromEntries(new URL(request.url).searchParams);

export async function jsonBody(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new DiaryError("JSON_REQUIRED", 415, "JSON 형식으로 요청하세요.");
  const reader = request.body?.getReader();
  if (!reader) throw new DiaryError("INVALID_JSON", 400, "요청 본문이 필요합니다.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16_384) {
        await reader.cancel();
        throw new DiaryError("BODY_TOO_LARGE", 413, "요청 본문이 너무 큽니다.");
      }
      chunks.push(value);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { throw new DiaryError("INVALID_JSON", 400, "올바른 JSON을 입력하세요."); }
  } finally { reader.releaseLock(); }
}

export async function api(request: Request, action: (db: DiaryDb, ownerId: string) => Promise<{ data: unknown; status?: number }>): Promise<Response> {
  if (process.env.SING_DIARY_METRICS === "1" && !requestMetrics.getStore()) return requestMetrics.run(emptyMetrics(), () => api(request, action));
  const metrics = requestMetrics.getStore(), started = performance.now();
  const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie" };
  try {
    const authStarted = performance.now();
    const ownerId = await authenticatedOwner();
    if (metrics) metrics.auth = performance.now() - authStarted;
    if (!ownerId) throw new DiaryError("UNAUTHENTICATED", 401, "로그인이 필요합니다.");
    if (!["GET", "HEAD"].includes(request.method)) {
      const origin = request.headers.get("origin");
      if (origin && origin !== new URL(request.url).origin) throw new DiaryError("ORIGIN_MISMATCH", 403, "다른 사이트에서 보낸 저장 요청입니다.");
    }
    const result = await action(getDb(), ownerId);
    if (!metrics) return Response.json(result.data, { status: result.status ?? 200, headers });
    const responseStarted = performance.now(), serialized = JSON.stringify(result.data);
    metrics.bytes = Buffer.byteLength(serialized);
    metrics.response = performance.now() - responseStarted;
    metrics.total = performance.now() - started;
    return new Response(serialized, { status: result.status ?? 200, headers: { ...headers, "Content-Type": "application/json", "Server-Timing": timingHeader(metrics), "X-Diary-Queries": String(metrics.queries), "X-Diary-Bytes": String(metrics.bytes) } });
  } catch (error) {
    if (error instanceof DiaryError) return Response.json({ error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } }, { status: error.status, headers });
    if (error instanceof ZodError) return Response.json({ error: { code: "INVALID_INPUT", message: "입력을 확인하세요.", fields: error.issues.map(issue => ({ path: issue.path.join("."), message: issue.message })) } }, { status: 422, headers });
    const cause = error && typeof error === "object" && "cause" in error ? error.cause : error;
    if (cause && typeof cause === "object" && "code" in cause && cause.code === "23505") return Response.json({ error: { code: "SONG_NUMBER_EXISTS", message: "이 브랜드의 곡 번호가 이미 등록되어 있습니다." } }, { status: 409, headers });
    console.error("Sing Diary API failed");
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "저장 여부를 확인한 뒤 다시 시도하세요." } }, { status: 500, headers });
  }
}
