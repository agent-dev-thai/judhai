/** One Postgres pool per server process. The index is written by the Python ingestion, read here. */
import { Pool, type QueryResultRow } from "pg";

import { config } from "@/server/config";

// Kept on globalThis so development hot reloads do not open a new pool each time.
const holder = globalThis as { bkkPool?: Pool; bkkPoolUrl?: string };

export function pool(): Pool {
  const url = config().databaseUrl;
  if (!holder.bkkPool || holder.bkkPoolUrl !== url) {
    void holder.bkkPool?.end();
    holder.bkkPool = new Pool({ connectionString: url, max: 5 });
    holder.bkkPoolUrl = url;
  }
  return holder.bkkPool;
}

export async function query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await pool().query<T>(text, params)).rows;
}

/** A pgvector literal for a query parameter cast with `::vector`. */
export function vectorLiteral(values: number[]): string {
  return `[${values.join(",")}]`;
}
