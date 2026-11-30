import { coverage } from "@/server/coverage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await coverage());
}
