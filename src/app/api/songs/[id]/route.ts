import { api } from "@/server/http";
import { getSong } from "@/server/songs";
export const runtime = "nodejs";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(request, async (db, owner) => ({ data: await getSong(db, owner, (await context.params).id) }));
}
