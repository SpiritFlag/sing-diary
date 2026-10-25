import { api, jsonBody } from "@/server/http";
import { editSong, getSong } from "@/server/songs";
export const runtime = "nodejs";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(request, async (db, owner) => ({ data: await getSong(db, owner, (await context.params).id) }));
}
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(request, async (db, owner) => ({ data: await editSong(db, owner, (await context.params).id, await jsonBody(request)) }));
}
