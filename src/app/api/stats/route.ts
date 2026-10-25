import { api, queryInput } from "@/server/http";
import { songRankings } from "@/server/history";
export const runtime = "nodejs";
export async function GET(request: Request) {
  return api(request, async (db, owner) => ({ data: await songRankings(db, owner, queryInput(request)) }));
}
