import { api, queryInput } from "@/server/http";
import { songHistory } from "@/server/history";
export const runtime = "nodejs";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(request, async (db, owner) => ({ data: await songHistory(db, owner, (await context.params).id, queryInput(request)) }));
}
