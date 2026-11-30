import { allowRequest, chatRequestSchema, chatResponse, dailyLimitResponse } from "@/server/chat";
import { takeDailySlot } from "@/server/usage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const body = chatRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json({ error: { code: "invalid_request", message: "Invalid request" } }, { status: 422 });
  }
  const client = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allowRequest(client)) {
    return Response.json({ error: { code: "rate_limited", message: "Too many requests" } }, { status: 429 });
  }
  if (!(await takeDailySlot())) {
    return dailyLimitResponse(body.data.locale, body.data.voice);
  }
  return chatResponse(body.data, request.signal);
}
