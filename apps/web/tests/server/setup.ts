/**
 * Server tests run against a separate database (`bkk_test_web`) with the fake provider. Worktrees that run
 * tests at the same time set `TEST_DATABASE_NAME` so their truncates do not hit each other.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { Client } from "pg";
import { beforeAll, beforeEach } from "vitest";

const SERVER = process.env.TEST_DATABASE_SERVER ?? "postgresql://bkk:bkk@localhost:5433";
const DATABASE = process.env.TEST_DATABASE_NAME ?? "bkk_test_web";

process.env.DATABASE_URL = `${SERVER}/${DATABASE}`;
process.env.LLM_PROVIDER = "fake";
process.env.EMBEDDING_DIM = "1024";
process.env.RATE_LIMIT_PER_MIN = "1000";
process.env.DAILY_CHAT_LIMIT = "0";
process.env.STALE_DAYS = "30";
process.env.PROFILE_ENC_KEY = Buffer.alloc(32, 7).toString("base64"); // fixed test key, not a secret
process.env.SIMILARITY_THRESHOLD = "0.35";

beforeAll(async () => {
  const admin = new Client({ connectionString: `${SERVER}/postgres` });
  await admin.connect();
  const exists = await admin.query("select 1 from pg_database where datname = $1", [DATABASE]);
  if (!exists.rowCount) {
    await admin.query(`create database ${DATABASE}`);
  }
  await admin.end();
  const { pool } = await import("@/server/db");
  await pool().query(readFileSync(path.join(import.meta.dirname, "../../../../infra/schema.sql"), "utf8"));
});

beforeEach(async () => {
  const { pool } = await import("@/server/db");
  await pool().query("truncate chunks, documents, pages, domain_candidates, domains, cases, reports, feedback, meta, usage_daily, line_threads, line_events, profiles cascade");
});
