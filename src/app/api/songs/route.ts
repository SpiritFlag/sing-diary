import { api, jsonBody, queryInput } from "@/server/http";
import { createSong, listSongs } from "@/server/songs";
export const runtime = "nodejs";
export async function GET(request: Request) {
  return api(request, async (db, owner) => ({ data: await listSongs(db, owner, queryInput(request)) }));
}
export async function POST(request: Request) {
  return api(request, async (db, owner) => ({ data: await createSong(db, owner, await jsonBody(request)), status: 201 }));
}
