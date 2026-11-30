import { z } from "zod";

import { listDomains } from "@/server/coverage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  q: z.string().max(80).default(""),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  locale: z.enum(["th", "en"]).default("th"),
});

export async function GET(request: Request) {
  const params = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!params.success) {
    return Response.json({ error: { code: "invalid_request", message: "Invalid request" } }, { status: 422 });
  }
  return Response.json(await listDomains(params.data));
}
