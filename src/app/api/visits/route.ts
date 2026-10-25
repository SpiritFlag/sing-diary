import { api, jsonBody, queryInput } from "@/server/http";
import { createVisit, listVisits } from "@/server/visits";
export const runtime = "nodejs";
export async function GET(request: Request) {
  return api(request, async (db, owner) => ({ data: await listVisits(db, owner, queryInput(request)) }));
}
export async function POST(request: Request) {
  return api(request, async (db, owner) => {
    const data = await createVisit(db, owner, await jsonBody(request));
    return { data, status: data.created ? 201 : 200 };
  });
}
