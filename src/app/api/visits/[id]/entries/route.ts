import { api, jsonBody, queryInput } from "@/server/http";
import { listEntries, selectSong } from "@/server/entries";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, context: Context) {
  return api(request, async (db, owner) => ({ data: await listEntries(db, owner, (await context.params).id, queryInput(request)) }));
}
export async function POST(request: Request, context: Context) {
  return api(request, async (db, owner) => {
    const data = await selectSong(db, owner, (await context.params).id, await jsonBody(request));
    return { data, status: data.created ? 201 : 200 };
  });
}
