import { api, jsonBody } from "@/server/http";
import { saveScore } from "@/server/entries";
export const runtime = "nodejs";
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(request, async (db, owner) => ({ data: await saveScore(db, owner, (await context.params).id, await jsonBody(request)) }));
}
