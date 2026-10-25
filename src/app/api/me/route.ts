import { authenticatedOwner } from "@/server/auth";

export const runtime = "nodejs";

export async function GET() {
  const ownerId = await authenticatedOwner();
  const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie" };
  if (!ownerId) {
    return Response.json({ error: { code: "UNAUTHENTICATED", message: "로그인이 필요합니다." } }, { status: 401, headers });
  }
  return Response.json({ ownerId }, { headers });
}
