/** Browser calls to `/api/profile`. The cookie that identifies the owner is httpOnly, so it travels without any code here. */
import type { ApiProfile } from "@/lib/onboard";

export type LoadResult =
  | { kind: "none" }
  | { kind: "saved"; profile: ApiProfile; consentedAt: string }
  | { kind: "unavailable" };

/** 200 = saved, 404 = nothing saved yet, 503 = storage not configured. Anything else throws so the page can offer a retry. */
export async function loadProfile(): Promise<LoadResult> {
  const response = await fetch("/api/profile", { cache: "no-store" });
  if (response.status === 404) return { kind: "none" };
  if (response.status === 503) return { kind: "unavailable" };
  if (!response.ok) throw new Error(`profile load failed: ${response.status}`);
  const body = (await response.json()) as { profile: ApiProfile; consented_at: string };
  return { kind: "saved", profile: body.profile, consentedAt: body.consented_at };
}

export type SaveResult = "saved" | "unavailable" | "failed";

export async function saveProfile(profile: ApiProfile): Promise<SaveResult> {
  try {
    const response = await fetch("/api/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...profile, consent: true }),
    });
    if (response.ok) return "saved";
    return response.status === 503 ? "unavailable" : "failed";
  } catch {
    return "failed";
  }
}

export async function deleteProfile(): Promise<"deleted" | "unavailable" | "failed"> {
  try {
    const response = await fetch("/api/profile", { method: "DELETE" });
    if (response.status === 503) return "unavailable";
    return response.ok ? "deleted" : "failed";
  } catch {
    return "failed";
  }
}
