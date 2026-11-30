import { afterEach, describe, expect, it } from "vitest";

import { DELETE, GET, PUT } from "@/app/api/profile/route";
import { query } from "@/server/db";
import { decryptFields, encryptFields, encryptionKey, newOwnerToken, ownerKey } from "@/server/profile";

const FIELDS = {
  full_name: "สมชาย ใจดี",
  birth_date: "1955-04-02",
  phone: "0812345678",
  national_id_last4: "1234",
  district: "bangrak",
  address: "99 ถนนสีลม บางรัก กรุงเทพฯ",
};

const put = (body: unknown, cookie?: string) =>
  PUT(
    new Request("http://x/api/profile", {
      method: "PUT",
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    }),
  );
const withCookie = (method: "GET" | "DELETE", cookie?: string) =>
  new Request("http://x/api/profile", { method, headers: cookie ? { cookie } : {} });
const cookieFrom = (response: Response) => (response.headers.get("set-cookie") ?? "").split(";")[0];

const savedKey = process.env.PROFILE_ENC_KEY;
afterEach(() => {
  process.env.PROFILE_ENC_KEY = savedKey;
});

describe("encryption", () => {
  const key = encryptionKey()!;

  it("round-trips and is bound to its owner", () => {
    const blob = encryptFields(FIELDS, "owner-a", key);
    expect(decryptFields(blob, "owner-a", key)).toEqual(FIELDS);
    expect(decryptFields(blob, "owner-b", key)).toBeNull();
  });

  it("rejects a flipped byte and a different key", () => {
    const blob = encryptFields(FIELDS, "o", key);
    const tampered = Buffer.from(blob);
    tampered[tampered.length - 1] ^= 1;
    expect(decryptFields(tampered, "o", key)).toBeNull();
    expect(decryptFields(blob, "o", Buffer.alloc(32, 9))).toBeNull();
  });

  it("derives a stable hex owner key that hides the token", () => {
    const token = newOwnerToken();
    expect(ownerKey(token, key)).toMatch(/^[0-9a-f]{64}$/);
    expect(ownerKey(token, key)).toBe(ownerKey(token, key));
    expect(ownerKey(token, key)).not.toContain(token);
    expect(ownerKey(newOwnerToken(), key)).not.toBe(ownerKey(token, key));
  });
});

describe("/api/profile", () => {
  it("refuses to save without consent, and saves nothing", async () => {
    expect((await put({ ...FIELDS })).status).toBe(400);
    expect((await put({ ...FIELDS, consent: false })).status).toBe(400);
    expect(await query("select 1 from profiles")).toHaveLength(0);
  });

  it("rejects bad fields and unknown fields", async () => {
    expect((await put({ ...FIELDS, consent: true, phone: "12" })).status).toBe(422);
    expect((await put({ ...FIELDS, consent: true, district: "atlantis" })).status).toBe(422);
    expect((await put({ ...FIELDS, consent: true, national_id: "1234567890123" })).status).toBe(422);
  });

  it("saves, reads back with the cookie, and stores nothing readable", async () => {
    const saved = await put({ ...FIELDS, consent: true });
    expect(saved.status).toBe(200);
    const setCookie = saved.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);

    const read = await GET(withCookie("GET", cookieFrom(saved)));
    expect(read.status).toBe(200);
    expect((await read.json()).profile).toEqual(FIELDS);

    const rows = await query<{ owner_key: string; fields_enc: Buffer }>("select owner_key, fields_enc from profiles");
    expect(rows).toHaveLength(1);
    const raw = rows[0].fields_enc.toString("utf8");
    expect(raw).not.toContain("0812345678");
    expect(raw).not.toContain("bangrak");
    expect(rows[0].owner_key).not.toContain(cookieFrom(saved).split("=")[1]);
  });

  it("updates in place when the same cookie saves again", async () => {
    const first = await put({ ...FIELDS, consent: true });
    const cookie = cookieFrom(first);
    const second = await put({ ...FIELDS, consent: true, address: "ที่อยู่ใหม่" }, cookie);
    expect(second.headers.get("set-cookie")).toBeNull();
    expect(await query("select 1 from profiles")).toHaveLength(1);
    expect((await (await GET(withCookie("GET", cookie))).json()).profile.address).toBe("ที่อยู่ใหม่");
  });

  it("does not show one owner's profile to another, or to no one", async () => {
    await put({ ...FIELDS, consent: true });
    expect((await GET(withCookie("GET"))).status).toBe(404);
    expect((await GET(withCookie("GET", `jh_pid=${newOwnerToken()}`))).status).toBe(404);
    expect((await GET(withCookie("GET", "jh_pid=not-a-token"))).status).toBe(404);
  });

  it("deletes on request, and a second delete is harmless", async () => {
    const cookie = cookieFrom(await put({ ...FIELDS, consent: true }));
    const gone = await DELETE(withCookie("DELETE", cookie));
    expect(gone.status).toBe(204);
    expect(gone.headers.get("set-cookie")).toMatch(/Max-Age=0/);
    expect(await query("select 1 from profiles")).toHaveLength(0);
    expect((await GET(withCookie("GET", cookie))).status).toBe(404);
    expect((await DELETE(withCookie("DELETE", cookie))).status).toBe(204);
  });

  it("answers 503 on every method when no key is configured", async () => {
    process.env.PROFILE_ENC_KEY = "";
    expect((await put({ ...FIELDS, consent: true })).status).toBe(503);
    expect((await GET(withCookie("GET"))).status).toBe(503);
    expect((await DELETE(withCookie("DELETE"))).status).toBe(503);
  });

  it("answers 503 for a key of the wrong length instead of encrypting weakly", async () => {
    process.env.PROFILE_ENC_KEY = Buffer.alloc(16, 1).toString("base64");
    expect((await put({ ...FIELDS, consent: true })).status).toBe(503);
  });
});
