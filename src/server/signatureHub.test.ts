import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  checkSharedFiles, checkSignature, DEFAULT_PHOTO_RULES, ensureSignatureStorage, imageSize, logPublish, photoAllowedByRules,
  isSignatureAdmin, readPhotoRules, SIGNATURE_TILES, SignatureError, writePhotoRules,
} from "./signatureHub";

/** Just enough of a PNG / JPEG for the size check (signature + header with the dimensions). */
function png(w: number, h: number) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "latin1");
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}
function jpeg(w: number, h: number) {
  return Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 0, 0, 0, 0, 0, 0, 0, 0]);
}
const b64 = (b: Buffer) => b.toString("base64");
const tiles = (withPhoto: boolean) =>
  Object.entries(SIGNATURE_TILES)
    .filter(([n]) => withPhoto || n !== "profile.jpg")
    .map(([name, s]) => ({ name, b64: b64(s.type === "image/png" ? png(s.w, s.h) : jpeg(s.w, s.h)) }));
const errCode = (fn: () => unknown) => { try { fn(); } catch (e) { return e instanceof SignatureError ? e.code : "other"; } return null; };

describe("imageSize", () => {
  it("reads PNG and JPEG headers", () => {
    expect(imageSize(png(622, 276), "image/png")).toEqual({ w: 622, h: 276 });
    expect(imageSize(jpeg(284, 276), "image/jpeg")).toEqual({ w: 284, h: 276 });
    expect(imageSize(Buffer.from("<script>"), "image/png")).toBeNull();
  });
});

describe("checkSignature (a person's own signature)", () => {
  const ok = { brand: "gmx", folder: "ana-teste-20261207-150820" };
  it("accepts the 6 tiles, or 7 with the photo", () => {
    expect(checkSignature({ ...ok, files: tiles(false) }).files.map(f => f.path)).toContain("signatures/gmx/ana-teste-20261207-150820/contact.png");
    expect(checkSignature({ ...ok, files: tiles(true) }).withPhoto).toBe(true);
  });
  it("refuses other brands, folders, file names and sizes", () => {
    expect(errCode(() => checkSignature({ ...ok, brand: "acme", files: tiles(false) }))).toBe("bad-request");
    expect(errCode(() => checkSignature({ ...ok, folder: "../settings", files: tiles(false) }))).toBe("bad-request");
    const renamed = tiles(false).map(f => (f.name === "contact.png" ? { ...f, name: "evil.html" } : f));
    expect(errCode(() => checkSignature({ ...ok, files: renamed }))).toBe("bad-request");
    const wrongSize = tiles(false).map(f => (f.name === "contact.png" ? { ...f, b64: b64(png(1000, 1000)) } : f));
    expect(errCode(() => checkSignature({ ...ok, files: wrongSize }))).toBe("bad-request");
    expect(errCode(() => checkSignature({ ...ok, files: tiles(false).slice(1) }))).toBe("bad-request");
  });
});

describe("checkSharedFiles (managers)", () => {
  const json = (o: unknown) => b64(Buffer.from(JSON.stringify(o)));
  it("accepts the hub's shared files", () => {
    const out = checkSharedFiles([
      { path: "campaigns/maximo/banner.jpg", b64: b64(jpeg(1650, 264)) },
      { path: "designs/lumber/20261207-144721/template.html", b64: b64(Buffer.from("<table></table>")) },
      { path: "designs/lumber/20261207-144721/logo.png", b64: b64(png(80, 80)) },
      { path: "settings.json", b64: json({ version: 1 }) },
      { path: "campaigns/manifest.json", b64: json({ brands: {} }) },
    ]);
    expect(out.map(f => f.cacheControl)).toEqual(["300", "31536000", "31536000", "0", "0"]);
    expect(out[1].contentType).toBe("text/plain");   // designs are never served as a web page
  });
  it("refuses web pages and files the hub no longer uses", () => {
    expect(errCode(() => checkSharedFiles([{ path: "go/gmx/index.html", b64: b64(Buffer.from("<script>")) }]))).toBe("bad-request");
    expect(errCode(() => checkSharedFiles([{ path: "README.md", b64: b64(Buffer.from("x")) }]))).toBe("bad-request");
  });
  it("refuses anything else", () => {
    expect(errCode(() => checkSharedFiles([{ path: "signatures/gmx/x/contact.png", b64: b64(png(622, 276)) }]))).toBe("bad-request");
    expect(errCode(() => checkSharedFiles([{ path: "../../avatars/x.png", b64: b64(png(1, 1)) }]))).toBe("bad-request");
    expect(errCode(() => checkSharedFiles([{ path: "campaigns/acme/banner.jpg", b64: b64(jpeg(1, 1)) }]))).toBe("bad-request");
    expect(errCode(() => checkSharedFiles([{ path: "settings.json", b64: b64(Buffer.from("not json")) }]))).toBe("bad-request");
    expect(errCode(() => checkSharedFiles([{ path: "campaigns/gmx/banner.jpg", b64: b64(Buffer.from("<html>")) }]))).toBe("bad-request");
  });
});

describe("photo rules (no database: a JSON file in the private bucket)", () => {
  it("lets Sales use a photo by default, and listed people", () => {
    expect(photoAllowedByRules(DEFAULT_PHOTO_RULES, "p1", ["commercial"])).toBe(true);
    expect(photoAllowedByRules(DEFAULT_PHOTO_RULES, "p1", ["marketing", null])).toBe(false);
    expect(photoAllowedByRules({ departments: [], people: ["p1"] }, "p1", [])).toBe(true);
  });
});

/** A tiny in-memory stand-in for the Supabase client's storage (buckets + files). */
function fakeAdmin(existing: Record<string, boolean> = {}) {
  const buckets = new Map(Object.entries(existing)), files = new Map<string, string>();
  const storage = {
    getBucket: async (id: string) => (buckets.has(id) ? { data: { id, public: buckets.get(id) }, error: null } : { data: null, error: { message: "Bucket not found" } }),
    createBucket: async (id: string, o: { public: boolean }) => { buckets.set(id, o.public); return { data: { name: id }, error: null }; },
    from: (b: string) => ({
      download: async (p: string) => (files.has(`${b}/${p}`) ? { data: new Blob([files.get(`${b}/${p}`)!]), error: null } : { data: null, error: { message: "Object not found", status: 400 } }),
      upload: async (p: string, body: Buffer) => { files.set(`${b}/${p}`, body.toString()); return { error: null }; },
    }),
  };
  return { admin: { storage } as unknown as SupabaseClient, buckets, files };
}

describe("storage set-up and publish log", () => {
  it("creates the public and the private bucket", async () => {
    const f = fakeAdmin();
    expect(await ensureSignatureStorage(f.admin)).toBe(true);
    expect(Object.fromEntries(f.buckets)).toEqual({ signatures: true, "signatures-private": false });
  });
  it("limits each person to 10 publishes an hour", async () => {
    const f = fakeAdmin({ signatures: true, "signatures-private": false });
    for (let i = 0; i < 10; i++) await logPublish(f.admin, "u1", `signatures/gmx/x-${i}/`, false);
    await expect(logPublish(f.admin, "u1", "signatures/gmx/x-10/", false)).rejects.toMatchObject({ code: "rate" });
    await expect(logPublish(f.admin, "u2", "signatures/gmx/y/", false)).resolves.toBeUndefined();
  });
  it("reads the default rules until an admin saves some, then the saved ones", async () => {
    const f = fakeAdmin({ signatures: true, "signatures-private": false });
    expect(await readPhotoRules(f.admin)).toEqual(DEFAULT_PHOTO_RULES);
    await writePhotoRules(f.admin, { departments: ["marketing"], people: [] });
    expect((await readPhotoRules(f.admin)).departments).toEqual(["marketing"]);
  });
});

describe("signature hub admins (fixed list)", () => {
  it("only the four people, by any of their company addresses", () => {
    expect(isSignatureAdmin({ email: "Anna.Miguel@gmxgroup.com" })).toBe(true);
    expect(isSignatureAdmin({ email: "gabrielatraya@gmxgroup.com" })).toBe(true);
    expect(isSignatureAdmin({ email: "fernando@gmxgroup.com" })).toBe(true);
    expect(isSignatureAdmin({ email: "marcello.peruzzo@gmxgroup.com" })).toBe(true);
    expect(isSignatureAdmin({ email: "someone.from.marketing@gmxgroup.com" })).toBe(false);
    expect(isSignatureAdmin({ email: "" })).toBe(false);
    expect(isSignatureAdmin(null)).toBe(false);
  });
});
