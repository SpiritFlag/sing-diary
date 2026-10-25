import { api, queryInput } from "@/server/http";
import { listEntries } from "@/server/entries";
export const runtime = "nodejs";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(request, async (db, owner) => ({ data: await listEntries(db, owner, (await context.params).id, queryInput(request)) }));
}
