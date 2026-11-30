"use client";

/**
 * Development-only STT lab: record Thai once, send the same clip to Paxa and OpenAI (via our
 * server), compare transcripts, latency and character error rate against a typed reference.
 */
import { MicIcon, SquareIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const MAX_SECONDS = 30;
const OPENAI_MODELS = ["gpt-transcribe", "gpt-4o-transcribe", "gpt-4o-mini-transcribe"] as const;

type Result = { text: string; ms: number; model: string; error?: string };
type Compare = { paxa: Result; openai: Result };
type Attempt = { n: number; seconds: number; reference: string; result: Compare; keywords: boolean };

/** Characters that count: letters, Thai marks and digits; spaces and punctuation are ignored. */
function normalise(text: string): string[] {
  return Array.from(text.normalize("NFC").replace(/[\s\p{P}\p{S}]/gu, "").toLowerCase());
}

function levenshtein(a: string[], b: string[]): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

function cer(reference: string, hypothesis: string): number | null {
  const ref = normalise(reference);
  if (ref.length === 0) return null;
  return levenshtein(ref, normalise(hypothesis)) / ref.length;
}

const pct = (v: number | null) => (v === null ? "-" : `${(v * 100).toFixed(1)}%`);

function pickMime(): string {
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

export function SttLab() {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [micError, setMicError] = useState("");
  const [model, setModel] = useState<string>(OPENAI_MODELS[0]);
  const [keywords, setKeywords] = useState(false);
  const [reference, setReference] = useState("");
  const [current, setCurrent] = useState<{ blob: Blob; seconds: number } | null>(null);
  const [result, setResult] = useState<Compare | null>(null);
  const [history, setHistory] = useState<Attempt[]>([]);
  const [copied, setCopied] = useState(false);

  const recorder = useRef<MediaRecorder | null>(null);
  const cleanup = useRef<() => void>(() => {});
  const startedAt = useRef(0);

  useEffect(() => () => cleanup.current(), []);

  async function start() {
    setMicError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = pickMime();
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const tick = setInterval(() => {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
        setLevel(Math.min(1, peak / 64));
        const s = (performance.now() - startedAt.current) / 1000;
        setElapsed(s);
        if (s >= MAX_SECONDS) rec.stop();
      }, 80);
      const stop = () => {
        clearInterval(tick);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close();
        setLevel(0);
      };
      cleanup.current = stop;
      rec.onstop = () => {
        stop();
        setRecording(false);
        const seconds = (performance.now() - startedAt.current) / 1000;
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        setCurrent({ blob, seconds });
        void send(blob, seconds);
      };
      recorder.current = rec;
      startedAt.current = performance.now();
      rec.start();
      setRecording(true);
    } catch (e) {
      setMicError(e instanceof Error ? `${e.name}: ${e.message}` : "microphone unavailable");
    }
  }

  async function send(blob: Blob, seconds: number) {
    setBusy(true);
    setResult(null);
    try {
      const form = new FormData();
      form.set("audio", blob, "clip");
      form.set("openaiModel", model);
      if (keywords) form.set("keywords", "on");
      const res = await fetch("/api/dev/stt-compare", { method: "POST", body: form });
      const body = (await res.json()) as Compare & { error?: string };
      if (!res.ok || !body.paxa) {
        const failed = { text: "", ms: 0, model: "-", error: body.error ?? `HTTP ${res.status}` };
        setResult({ paxa: failed, openai: failed });
      } else {
        setResult(body);
        setHistory((h) => [...h, { n: h.length + 1, seconds, reference, result: body, keywords }]);
      }
    } finally {
      setBusy(false);
    }
  }

  const cersFor = (a: Attempt, ref: string) => ({
    paxa: a.result.paxa.error ? null : cer(ref, a.result.paxa.text),
    openai: a.result.openai.error ? null : cer(ref, a.result.openai.text),
  });
  const avg = (key: "paxa" | "openai") => {
    const vals = history.map((a) => cersFor(a, a.reference)[key]).filter((v): v is number => v !== null);
    return vals.length ? vals.reduce((x, y) => x + y, 0) / vals.length : null;
  };

  function markdown(): string {
    const rows = history.map((a) => {
      const c = cersFor(a, a.reference);
      return `| ${a.n} | ${a.seconds.toFixed(1)}s | ${a.reference || "-"} | ${a.result.paxa.error ?? a.result.paxa.text} | ${a.result.paxa.ms} | ${pct(c.paxa)} | ${a.result.openai.error ?? a.result.openai.text} | ${a.result.openai.ms} | ${pct(c.openai)} |`;
    });
    return [
      `STT lab: Paxa paxa-stt-lite-v1-preview vs OpenAI ${model}, keywords ${keywords ? "on" : "off"}`,
      "| # | len | reference | Paxa | ms | CER | OpenAI | ms | CER |",
      "|---|---|---|---|---|---|---|---|---|",
      ...rows,
      `Average CER: Paxa ${pct(avg("paxa"))}, OpenAI ${pct(avg("openai"))}`,
    ].join("\n");
  }

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-5 p-4">
      <h1 className="text-xl font-semibold">STT lab: Paxa vs OpenAI (dev only)</h1>
      <p className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
        Caveat: this compares batch transcription, because the browser cannot reach Paxa&apos;s realtime WebSocket
        directly (it needs an auth header). The app uses realtime, so batch accuracy is a proxy only. Free Paxa plan:
        1 concurrent, 10 requests per minute.
      </p>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          OpenAI model
          <select
            className="rounded-md border bg-background px-2 py-1"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          >
            {OPENAI_MODELS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={keywords} onChange={(e) => setKeywords(e.target.checked)} />
          Thai keywords hint (both providers)
        </label>
      </div>

      <label className="flex flex-col gap-1 text-sm">
        Reference text (what you actually said)
        <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="พิมพ์สิ่งที่พูดจริง" lang="th" />
      </label>

      <div className="flex flex-col items-center gap-3">
        <Button
          size="lg"
          className="h-20 w-20 rounded-full"
          variant={recording ? "destructive" : "default"}
          disabled={busy}
          onClick={() => (recording ? recorder.current?.stop() : void start())}
          aria-label={recording ? "Stop recording" : "Start recording"}
        >
          {recording ? <SquareIcon className="size-8" /> : <MicIcon className="size-8" />}
        </Button>
        <div className="h-2 w-64 overflow-hidden rounded bg-muted">
          <div className="h-full bg-primary transition-[width] duration-75" style={{ width: `${level * 100}%` }} />
        </div>
        <div className="font-mono text-sm">
          {elapsed.toFixed(1)}s / {MAX_SECONDS}s {busy && "· sending…"}
        </div>
        {micError && <p className="text-sm text-destructive">{micError}</p>}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {(["paxa", "openai"] as const).map((key) => {
          const r = result?.[key];
          const c = r && !r.error ? cer(reference, r.text) : null;
          return (
            <section key={key} className="flex min-h-40 flex-col gap-2 rounded-lg border p-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">{key === "paxa" ? "Paxa" : "OpenAI"}</h2>
                {r && <Badge variant="outline">{r.model}</Badge>}
              </div>
              {busy && <p className="text-sm text-muted-foreground">Transcribing…</p>}
              {r?.error ? (
                <p className="text-sm text-destructive">{r.error}</p>
              ) : (
                <p className="text-2xl leading-relaxed" lang="th">
                  {r?.text}
                </p>
              )}
              {r && (
                <p className="mt-auto text-sm text-muted-foreground">
                  {r.ms} ms · CER {pct(c)}
                </p>
              )}
              {r?.error && current && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void send(current.blob, current.seconds)}>
                  Retry
                </Button>
              )}
            </section>
          );
        })}
      </div>

      <div className="flex items-center justify-between">
        <h2 className="font-semibold">History ({history.length})</h2>
        <Button
          size="sm"
          variant="outline"
          disabled={!history.length}
          onClick={() => {
            void navigator.clipboard.writeText(markdown()).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? "Copied" : "Copy results as markdown"}
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="p-1">#</th>
              <th className="p-1">len</th>
              <th className="p-1">Paxa ms</th>
              <th className="p-1">Paxa CER</th>
              <th className="p-1">OpenAI ms</th>
              <th className="p-1">OpenAI CER</th>
            </tr>
          </thead>
          <tbody>
            {history.map((a) => {
              const c = cersFor(a, a.reference);
              return (
                <tr key={a.n} className="border-b">
                  <td className="p-1">{a.n}</td>
                  <td className="p-1">{a.seconds.toFixed(1)}s</td>
                  <td className="p-1">{a.result.paxa.error ? "error" : a.result.paxa.ms}</td>
                  <td className="p-1">{pct(c.paxa)}</td>
                  <td className="p-1">{a.result.openai.error ? "error" : a.result.openai.ms}</td>
                  <td className="p-1">{pct(c.openai)}</td>
                </tr>
              );
            })}
            <tr className="font-semibold">
              <td className="p-1" colSpan={3}>
                Average CER
              </td>
              <td className="p-1">{pct(avg("paxa"))}</td>
              <td className="p-1" />
              <td className="p-1">{pct(avg("openai"))}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </main>
  );
}
