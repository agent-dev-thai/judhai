/**
 * Development-only: the same recording to Paxa batch STT and OpenAI transcriptions in parallel.
 * Audio and transcripts are never stored or logged; only ids, timings and error types are.
 */
import { config } from "@/server/config";
import { PAXA_STT_MODEL, paxaTranscribe } from "@/server/speech/stt-paxa";
import { THAI_KEYWORDS } from "@/server/speech/stt-session";

export const dynamic = "force-dynamic";

const MAX_BYTES = 2 * 1024 * 1024;
const OPENAI_MODELS = ["gpt-transcribe", "gpt-4o-transcribe", "gpt-4o-mini-transcribe"];
const TIMEOUT_MS = 30_000;

type Result = { text: string; ms: number; model: string; error?: string };

function extFor(type: string): string {
  if (type.includes("webm")) return "webm";
  if (type.includes("mp4") || type.includes("m4a")) return "m4a";
  if (type.includes("ogg")) return "ogg";
  if (type.includes("wav")) return "wav";
  if (type.includes("mpeg") || type.includes("mp3")) return "mp3";
  return "webm";
}

async function failure(res: Response): Promise<string> {
  let detail = "";
  try {
    const body = (await res.json()) as { title?: unknown; detail?: unknown; error?: { code?: unknown; message?: unknown } };
    const code = body.title ?? body.error?.code;
    const msg = body.detail ?? body.error?.message;
    detail = [code, msg].filter((v) => typeof v === "string").join(": ");
  } catch {
    /* no body */
  }
  const label = res.status === 429 ? "429 rate limited" : String(res.status);
  return detail ? `${label} (${detail.slice(0, 200)})` : label;
}

async function timed(model: string, run: () => Promise<string>): Promise<Result> {
  const started = performance.now();
  try {
    const text = await run();
    return { text, ms: Math.round(performance.now() - started), model };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    return { text: "", ms: Math.round(performance.now() - started), model, error: message };
  }
}

export async function POST(request: Request): Promise<Response> {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "bad form" }, { status: 400 });
  }
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) return Response.json({ error: "audio missing" }, { status: 400 });
  if (audio.size > MAX_BYTES) return Response.json({ error: "audio over 2 MB" }, { status: 413 });

  const requested = String(form.get("openaiModel") ?? "gpt-transcribe");
  const openaiModel = OPENAI_MODELS.includes(requested) ? requested : "gpt-transcribe";
  const keywords = form.get("keywords") === "on";
  const cfg = config();
  const file = `clip.${extFor(audio.type)}`;
  const bytes = await audio.arrayBuffer();
  const id = Math.random().toString(36).slice(2, 8);

  const paxa = timed(PAXA_STT_MODEL, async () => {
    if (!cfg.paxaApiKey) throw new Error("PAXA_API_KEY not set");
    return paxaTranscribe(new Blob([bytes], { type: audio.type }), { locale: "th", keywords });
  });

  const openai = timed(openaiModel, async () => {
    if (!cfg.openaiApiKey) throw new Error("OPENAI_API_KEY not set");
    const body = new FormData();
    body.set("file", new Blob([bytes], { type: audio.type }), file);
    body.set("model", openaiModel);
    body.set("language", "th");
    if (keywords) {
      if (openaiModel === "gpt-transcribe") body.set("keywords", JSON.stringify(THAI_KEYWORDS));
      else body.set("prompt", `คำที่อาจพูดถึง: ${THAI_KEYWORDS.join(", ")}`);
    }
    const res = await fetch(`${cfg.openaiBaseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.openaiApiKey}` },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(await failure(res));
    const json = (await res.json()) as { text?: unknown };
    return typeof json.text === "string" ? json.text : "";
  });

  const [p, o] = await Promise.all([paxa, openai]);
  console.log(`[stt-compare ${id}] bytes=${audio.size} paxa=${p.ms}ms${p.error ? ` err=${p.error.slice(0, 20)}` : ""} openai=${o.ms}ms${o.error ? ` err=${o.error.slice(0, 20)}` : ""}`);
  return Response.json({ paxa: p, openai: o });
}
