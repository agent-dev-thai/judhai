/**
 * Saved profile for form prefill. Rows are keyed by an HMAC of a random owner token (web cookie) or of the LINE
 * user id, and the fields are AES-256-GCM encrypted, so a database dump alone shows neither who nor what.
 * Hackathon scope: consent is a recorded checkbox; the PDPA review is still to do (see infra/schema.sql).
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

import { z } from "zod";

import { isDemoDistrict } from "@/lib/demo-cases";
import { config } from "@/server/config";
import { query } from "@/server/db";

export const CONSENT_VERSION = "2026-11-hackathon-v1";
export const OWNER_COOKIE = "jh_pid";

/** What is saved. The national ID is the last 4 digits only: enough to recognise a form, useless to steal. */
export const profileSchema = z.object({
  full_name: z.string().trim().min(1).max(120),
  birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  phone: z.string().regex(/^0\d{8,9}$/),
  national_id_last4: z.string().regex(/^\d{4}$/),
  district: z.string().max(40).refine(isDemoDistrict, "unknown district"),
  address: z.string().trim().min(1).max(300),
});
export type ProfileFields = z.infer<typeof profileSchema>;

/** The PUT body: the fields plus an explicit yes to saving them. */
export const saveSchema = profileSchema.extend({ consent: z.literal(true) }).strict();

/** The 32-byte key, or null when PROFILE_ENC_KEY is unset or malformed (the routes then answer 503). */
export function encryptionKey(): Buffer | null {
  const raw = config().profileEncKey;
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

export function newOwnerToken(): string {
  return randomBytes(32).toString("base64url");
}

export const isOwnerToken = (value: string) => /^[A-Za-z0-9_-]{43}$/.test(value);

/** The row key for an owner: HMAC(key, "owner:" + token). The token itself is never stored. */
export function ownerKey(token: string, key: Buffer): string {
  return createHmac("sha256", key).update(`owner:${token}`).digest("hex");
}

/** iv (12) | tag (16) | ciphertext. The owner key is bound in as AAD, so a row copied to another owner fails to decrypt. */
export function encryptFields(fields: ProfileFields, owner: string, key: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(owner));
  const body = Buffer.concat([cipher.update(JSON.stringify(fields), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

/** The fields, or null if the blob is damaged, was written for another owner, or no longer matches the schema. */
export function decryptFields(blob: Buffer, owner: string, key: Buffer): ProfileFields | null {
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, blob.subarray(0, 12));
    decipher.setAAD(Buffer.from(owner));
    decipher.setAuthTag(blob.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]).toString("utf8");
    const parsed = profileSchema.safeParse(JSON.parse(plain));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export type SavedProfile = { fields: ProfileFields; consentedAt: string };

export async function saveProfile(owner: string, fields: ProfileFields, key: Buffer): Promise<void> {
  await query(
    `insert into profiles (owner_key, fields_enc, consented_at, consent_version)
     values ($1, $2, now(), $3)
     on conflict (owner_key) do update
       set fields_enc = excluded.fields_enc, consented_at = now(), consent_version = excluded.consent_version, updated_at = now()`,
    [owner, encryptFields(fields, owner, key), CONSENT_VERSION],
  );
}

export async function loadProfile(owner: string, key: Buffer): Promise<SavedProfile | null> {
  const rows = await query<{ fields_enc: Buffer; consented_at: Date }>(
    "select fields_enc, consented_at from profiles where owner_key = $1",
    [owner],
  );
  const row = rows[0];
  if (!row) return null;
  const fields = decryptFields(row.fields_enc, owner, key);
  return fields ? { fields, consentedAt: row.consented_at.toISOString() } : null;
}

export async function deleteProfile(owner: string): Promise<void> {
  await query("delete from profiles where owner_key = $1", [owner]);
}
