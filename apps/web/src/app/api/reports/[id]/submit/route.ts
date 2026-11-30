/**
 * POST /api/reports/{id}/submit: simulated submission. Nothing is sent to an agency and nothing is
 * stored; the submitted report is rebuilt from the draft id by the shared sample registry.
 */
import { z } from "zod";

import { submitDemoReport } from "@/lib/demo-cases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  case_ids: z.array(z.string().max(16)).min(1).max(16).optional(),
  locale: z.enum(["th", "en"]).default("th"),
});

const ERRORS = {
  not_found: { status: 404, message: "Report not found" },
  already_submitted: { status: 409, message: "Report already submitted" },
  invalid_cases: { status: 422, message: "Invalid case selection" },
} as const;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!body.success || id.length > 16) {
    return Response.json({ error: { code: "invalid_request", message: "Invalid request" } }, { status: 422 });
  }
  const result = submitDemoReport(id, body.data.case_ids, body.data.locale);
  if ("error" in result) {
    const { status, message } = ERRORS[result.error];
    return Response.json({ error: { code: result.error, message } }, { status });
  }
  return Response.json(result.report);
}
