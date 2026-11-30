import { config } from "@/server/config";
import { coverage } from "@/server/coverage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { last_crawl_at } = await coverage();
  return Response.json({ status: "ok", provider: config().provider, last_crawl_at });
}
