/**
 * /api/profile: the caller's saved profile for form prefill. The caller is identified by an httpOnly cookie holding
 * a random token; only an HMAC of it is stored. GET reads, PUT saves (consent required), DELETE erases.
 * SameSite=Lax keeps the cookie off cross-site PUT/DELETE, so another site cannot write or erase a profile.
 */
import {
  deleteProfile,
  encryptionKey,
  isOwnerToken,
  loadProfile,
  newOwnerToken,
  OWNER_COOKIE,
  ownerKey,
  profileSchema,
  saveProfile,
  saveSchema,
} from "@/server/profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4_000;
const ONE_YEAR_S = 60 * 60 * 24 * 365;
const NO_STORE = { "Cache-Control": "no-store" };

const error = (status: number, code: string, message: string, headers: HeadersInit = {}) =>
  Response.json({ error: { code, message } }, { status, headers: { ...NO_STORE, ...headers } });

function tokenFrom(request: Request): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === OWNER_COOKIE) {
      const value = rest.join("=");
      return isOwnerToken(value) ? value : null;
    }
  }
  return null;
}

function cookie(value: string, maxAge: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${OWNER_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

const unavailable = () => error(503, "profile_unavailable", "Saved profiles are not configured on this server");

export async function GET(request: Request) {
  const key = encryptionKey();
  if (!key) return unavailable();
  const token = tokenFrom(request);
  const saved = token ? await loadProfile(ownerKey(token, key), key) : null;
  if (!saved) return error(404, "not_found", "No saved profile");
  return Response.json({ profile: saved.fields, consented_at: saved.consentedAt }, { headers: NO_STORE });
}

export async function PUT(request: Request) {
  const key = encryptionKey();
  if (!key) return unavailable();
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) {
    return error(415, "invalid_request", "Send JSON");
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return error(413, "invalid_request", "Body too large");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return error(422, "invalid_request", "Invalid request");
  }
  const body = saveSchema.safeParse(json);
  if (!body.success) {
    const missingConsent = body.error.issues.some((issue) => issue.path[0] === "consent");
    return missingConsent
      ? error(400, "consent_required", "Saving needs your permission")
      : error(422, "invalid_request", "Invalid request");
  }
  const fields = profileSchema.parse(body.data); // drops the consent flag: it is recorded as consented_at, not as a field
  const existing = tokenFrom(request);
  const token = existing ?? newOwnerToken();
  await saveProfile(ownerKey(token, key), fields, key);
  return Response.json(
    { saved: true },
    { headers: { ...NO_STORE, ...(existing ? {} : { "Set-Cookie": cookie(token, ONE_YEAR_S) }) } },
  );
}

export async function DELETE(request: Request) {
  const key = encryptionKey();
  if (!key) return unavailable();
  const token = tokenFrom(request);
  if (token) await deleteProfile(ownerKey(token, key));
  return new Response(null, { status: 204, headers: { ...NO_STORE, "Set-Cookie": cookie("", 0) } });
}
