import { api } from "@/server/http";
import { getEntry } from "@/server/entries";
export const runtime = "nodejs";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(request, async (db, owner) => ({ data: await getEntry(db, owner, (await context.params).id) }));
}
