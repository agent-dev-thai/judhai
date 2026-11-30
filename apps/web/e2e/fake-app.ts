/**
 * Starts this checkout's app on a free port with the fake provider and an empty index, so tests
 * that depend on server behavior do not depend on whatever server happens to run on :3000 (which
 * usually reads the repo `.env`: a real model and a crawled index).
 *
 * - Database `bkk_test_e2e` on `TEST_DATABASE_SERVER` (default postgresql://bkk:bkk@localhost:5433),
 *   created and emptied here. The server suite uses `bkk_test_web`, so the two never collide.
 * - Its own build directory (`NEXT_DIST_DIR=.next/e2e`), so it runs beside a `next dev` already
 *   using `.next`.
 * - `/api/health` must report the fake provider before any test runs.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";

import { Client } from "pg";

const APP_DIR = path.join(import.meta.dirname, "..");
const SERVER = process.env.TEST_DATABASE_SERVER ?? "postgresql://bkk:bkk@localhost:5433";
const DATABASE = "bkk_test_e2e";

export type FakeApp = { url: string; stop(): Promise<void> };

async function emptyDatabase(): Promise<string> {
  const admin = new Client({ connectionString: `${SERVER}/postgres` });
  await admin.connect();
  try {
    const exists = await admin.query("select 1 from pg_database where datname = $1", [DATABASE]);
    if (!exists.rowCount) {
      await admin.query(`create database ${DATABASE}`);
    }
  } finally {
    await admin.end();
  }
  const url = `${SERVER}/${DATABASE}`;
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(readFileSync(path.join(APP_DIR, "../../infra/schema.sql"), "utf8"));
    await client.query(
      "truncate chunks, documents, pages, domain_candidates, domains, cases, reports, feedback, meta, usage_daily cascade",
    );
  } finally {
    await client.end();
  }
  return url;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("no port"))));
    });
  });
}

async function waitForFakeProvider(
  url: string,
  child: ChildProcess,
  output: () => string,
  timeoutMs: number,
  spawnError: () => Error | undefined,
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const failed = spawnError();
    if (failed) {
      throw failed;
    }
    if (child.exitCode !== null) {
      throw new Error(`the e2e app exited with code ${child.exitCode}:\n${output()}`);
    }
    try {
      const response = await fetch(`${url}/api/health`);
      if (response.ok) {
        const { provider } = (await response.json()) as { provider?: string };
        if (provider !== "fake") {
          throw new Error(`the e2e app reports provider ${String(provider)}, expected fake`);
        }
        return;
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("the e2e app")) throw error;
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`the e2e app did not become healthy within ${timeoutMs} ms:\n${output()}`);
}

export async function startFakeApp(timeoutMs = 120_000): Promise<FakeApp> {
  const databaseUrl = await emptyDatabase();
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const child = spawn(path.join(APP_DIR, "node_modules/.bin/next"), ["dev", "--port", String(port), "--hostname", "127.0.0.1"], {
    cwd: APP_DIR,
    // The environment wins over the repo `.env` that next.config.ts loads.
    env: {
      ...process.env,
      NODE_ENV: "development",
      NEXT_DIST_DIR: ".next/e2e",
      NEXT_TELEMETRY_DISABLED: "1",
      // Every setting src/server/config.ts reads, pinned, so nothing comes from the repo `.env`.
      LLM_PROVIDER: "fake",
      OPENAI_API_KEY: "",
      // Not empty: @ai-sdk/openai reads it when the module loads and rejects an empty string.
      OPENAI_BASE_URL: "https://api.openai.com/v1",
      OPENROUTER_API_KEY: "",
      LLM_MODEL_ID: "",
      LLM_FAST_MODEL_ID: "",
      EMBEDDING_MODEL_ID: "",
      EMBEDDING_DIM: "1024",
      DATABASE_URL: databaseUrl,
      STALE_DAYS: "30",
      SIMILARITY_THRESHOLD: "0.35",
      HYBRID_SEARCH: "true",
      INTENT_MIN_CONFIDENCE: "0.6",
      RATE_LIMIT_PER_MIN: "1000",
      DAILY_CHAT_LIMIT: "0",
      GENERAL_ANSWERS: "on",
      PAXA_API_KEY: "",
      PAXA_PUBLIC_OUTPUT: "off",
      PAXA_CONCURRENCY: "1",
      TTS_VOICE: "baitoey",
      VOICE_SIGNING_SECRET: "e2e-voice-signing-secret",
    },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let log = "";
  const keep = (chunk: Buffer) => {
    log = (log + chunk.toString()).slice(-4000);
  };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  let spawnError: Error | undefined;
  child.on("error", (error) => {
    spawnError = new Error(`the e2e app could not start ${path.join(APP_DIR, "node_modules/.bin/next")}: ${error.message}`);
  });

  /** Signals the whole group: `next dev` runs its server in a child process. */
  const signal = (name: NodeJS.Signals) => {
    if (child.pid === undefined) return;
    try {
      process.kill(-child.pid, name);
    } catch {
      child.kill(name);
    }
  };
  // The child is detached (its own process group), so a Ctrl+C in the terminal never reaches it, and
  // vitest's SIGINT/SIGTERM handler calls process.exit() without running global teardown. Exit
  // handlers still run, so the group is killed here; otherwise `next dev` would keep the `.next/e2e`
  // lock and the next run would fail.
  const onExit = () => signal("SIGKILL");
  process.once("exit", onExit);

  const stop = async () => {
    process.off("exit", onExit);
    if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return;
    const exited = new Promise<boolean>((resolve) => child.once("exit", () => resolve(true)));
    signal("SIGTERM");
    const graceful = await Promise.race([exited, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 10_000))]);
    if (!graceful) {
      signal("SIGKILL");
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5_000))]);
    }
  };

  try {
    await waitForFakeProvider(url, child, () => spawnError?.message ?? log, timeoutMs, () => spawnError);
  } catch (error) {
    await stop();
    throw error;
  }
  return { url, stop };
}
