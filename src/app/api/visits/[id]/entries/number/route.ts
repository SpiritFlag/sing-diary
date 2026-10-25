import { api, jsonBody } from "@/server/http";
import { registerNumber } from "@/server/entries";
export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(request, async (db, owner) => {
    const result = await registerNumber(db, owner, (await context.params).id, await jsonBody(request));
    return { data: result, status: result.created ? 201 : 200 };
  });
}
