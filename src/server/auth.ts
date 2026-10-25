import "server-only";
import { auth } from "@clerk/nextjs/server";
import { clerkConfigured } from "@/lib/config";

export async function authenticatedOwner(): Promise<string | null> {
  if (!clerkConfigured(process.env)) return null;
  // Owner always comes from Clerk's verified server session, never request input.
  const { userId } = await auth();
  return userId;
}
