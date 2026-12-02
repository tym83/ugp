import { getCurrentUser } from "@/lib/auth/session";
import { callMatch } from "@/lib/telegram/call";
import { rateLimit } from "@/lib/rate-limit";
import { z } from "zod";
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  if (!rateLimit(`match-call:${user.id}`, { limit: 60, windowMs: 60_000 }).ok) return new Response(null, { status: 429 });
  const parsed = z.object({ matchId: z.string().min(1).max(100) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  // JSON plus Fetch Metadata prevents cross-site form submissions and works behind a proxy.
  if (!request.headers.get("content-type")?.startsWith("application/json") || request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  try {
    await callMatch(parsed.data.matchId, user);
    return Response.json({ ok: true });
  } catch { return new Response(null, { status: 409 }); }
}
