import { api } from "@/server/http";
import { visitSummary } from "@/server/diary-reads";
export const runtime = "nodejs";
export async function GET(request: Request) {
  return api(request, async (db, owner) => ({ data: await visitSummary(db, owner) }));
}
