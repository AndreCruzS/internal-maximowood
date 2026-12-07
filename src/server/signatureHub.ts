/**
 * Email Signature hub — the intranet is its back end.
 *
 * E-mail signatures load their images from a fixed public address, so they live in a PUBLIC
 * Supabase Storage bucket ("signatures"). Nobody writes to it from the browser: the hub (in an
 * iframe on /signatures) sends files to /api/signatures/*, and these checks decide what may be
 * saved. Writes use the service role.
 *
 *  - Managers (intranet admins and Marketing) publish the shared files: banners, banner links,
 *    brand images, social links (settings.json) and HTML designs.
 *  - Everyone signed in publishes their own signature images: one new folder per publish, with
 *    exactly the hub's tiles at their exact pixel sizes, so the bucket can't be used to host
 *    arbitrary files. A profile photo only for people on SIGNATURE_PHOTO_EMAILS (and managers).
 *
 * Same rules as the Apps Script publisher this replaces (Signature-HubV2/apps-script/Code.gs).
 */
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isAdminUser } from "@/lib/admin";

export const SIGNATURE_BUCKET = "signatures";
export const SIGNATURE_BRANDS = ["maximo", "gmx", "lumber"] as const;
export type SignatureBrand = (typeof SIGNATURE_BRANDS)[number];

/** Public address of the bucket (what signatures point at); null when Supabase isn't configured. */
export function signaturePublicBase(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return url ? `${url.replace(/\/+$/, "")}/storage/v1/object/public/${SIGNATURE_BUCKET}/` : null;
}

/** Who may publish the shared files: intranet admins (env list or role) and the Marketing team. */
export async function canManageSignatures(supabase: SupabaseClient, user: User): Promise<boolean> {
  if (isAdminUser(user)) return true;
  const [admin, marketing] = await Promise.all([supabase.rpc("is_admin"), supabase.rpc("in_department", { dept: "marketing" })]);
  return admin.data === true || marketing.data === true;
}

/** Profile photo in the signature: SIGNATURE_PHOTO_EMAILS (comma-separated) and managers. */
export function photoListed(email: string | null | undefined): boolean {
  const list = (process.env.SIGNATURE_PHOTO_EMAILS ?? "").split(/[\s,;]+/).map(e => e.trim().toLowerCase()).filter(Boolean);
  return !!email && list.includes(email.toLowerCase());
}

// ── Shared files (managers) ────────────────────────────────────────────────────

const B = "(maximo|gmx|lumber)";
const VER = "[A-Za-z0-9-]{6,40}";
/** Every path a manager may write, and how long browsers / Gmail may cache it. */
const SHARED_FILES: { re: RegExp; cache: string }[] = [
  { re: /^settings\.json$/, cache: "0" },
  { re: /^README\.md$/, cache: "300" },
  { re: /^campaigns\/manifest\.json$/, cache: "0" },
  { re: new RegExp(`^campaigns/${B}/banner\\.jpg$`), cache: "300" },        // fixed address every signature shows
  { re: new RegExp(`^campaigns/${B}/(archive|source)/${VER}\\.jpg$`), cache: "31536000" },
  { re: new RegExp(`^go/${B}/index\\.html$`), cache: "300" },
  { re: new RegExp(`^defaults/${B}/profile\\.jpg$`), cache: "300" },
  { re: /^designs\/manifest\.json$/, cache: "0" },
  { re: new RegExp(`^designs/${B}/${VER}/(template\\.html|[a-z0-9-]{1,60}\\.(png|jpg|gif))$`), cache: "31536000" },
];
export const MAX_SHARED_FILE_BYTES = 5 * 1024 * 1024;

export function contentTypeOf(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase();
  return ext === "json" ? "application/json" : ext === "png" ? "image/png" : ext === "jpg" ? "image/jpeg"
    : ext === "gif" ? "image/gif" : ext === "html" ? "text/html" : ext === "md" ? "text/markdown" : "application/octet-stream";
}

export type CheckedFile = { path: string; bytes: Buffer; contentType: string; cacheControl: string };
export class SignatureError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

function decode(b64: unknown, name: string, max: number): Buffer {
  if (typeof b64 !== "string" || b64.length > max * 1.4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) {
    throw new SignatureError("bad-request", `${name} is not valid data.`);
  }
  const bytes = Buffer.from(b64, "base64");
  if (bytes.length > max) throw new SignatureError("bad-request", `${name} is too large.`);
  return bytes;
}

/** Checks a manager's batch of shared files → what to save. */
export function checkSharedFiles(files: unknown): CheckedFile[] {
  if (!Array.isArray(files) || files.length === 0 || files.length > 40) throw new SignatureError("bad-request", "Send between 1 and 40 files.");
  const seen = new Set<string>();
  return files.map(f => {
    const path = typeof f?.path === "string" ? f.path : "";
    const rule = SHARED_FILES.find(r => r.re.test(path));
    if (!rule || seen.has(path)) throw new SignatureError("bad-request", `Not a signature hub file: ${path.slice(0, 120)}`);
    seen.add(path);
    const bytes = decode(f.b64, path, MAX_SHARED_FILE_BYTES);
    const contentType = contentTypeOf(path);
    if (contentType === "application/json") {
      try { JSON.parse(bytes.toString("utf8")); } catch { throw new SignatureError("bad-request", `${path} is not valid JSON.`); }
    }
    if (contentType.startsWith("image/") && !imageSize(bytes, contentType)) throw new SignatureError("bad-request", `${path} is not a valid image.`);
    return { path, bytes, contentType, cacheControl: rule.cache };
  });
}

// ── A person's own signature ───────────────────────────────────────────────────

/** The hub's tiles at 2× and their exact sizes (layout in the hub: SIG_W, HEADER_H, BAR_COLS…). */
export const SIGNATURE_TILES: Record<string, { type: "image/png" | "image/jpeg"; w: number; h: number }> = {
  "contact.png": { type: "image/png", w: 622, h: 276 },
  "profile.jpg": { type: "image/jpeg", w: 284, h: 276 },
  "adspace.png": { type: "image/png", w: 194, h: 276 },
  "bar-main.png": { type: "image/png", w: 970, h: 48 },
  "bar-linkedin.png": { type: "image/png", w: 44, h: 48 },
  "bar-instagram.png": { type: "image/png", w: 36, h: 48 },
  "bar-facebook.png": { type: "image/png", w: 50, h: 48 },
};
export const PHOTO_TILE = "profile.jpg";
export const MAX_TILE_BYTES = 200 * 1024;   // the real tiles are 1–60 KB
export const MAX_PUBLISHES_PER_PERSON_HOUR = 10;
export const MAX_PUBLISHES_PER_HOUR = 120;

export function checkSignature(body: { brand?: unknown; folder?: unknown; files?: unknown }) {
  const brand = body.brand as SignatureBrand;
  if (!SIGNATURE_BRANDS.includes(brand)) throw new SignatureError("bad-request", "Unknown brand.");
  const folder = typeof body.folder === "string" ? body.folder : "";
  if (folder.length > 90 || !/^[a-z0-9]+(?:-[a-z0-9]+)*-\d{8}-\d{6}$/.test(folder)) throw new SignatureError("bad-request", "Invalid signature folder name.");
  const list = Array.isArray(body.files) ? body.files : [];
  const all = Object.keys(SIGNATURE_TILES), required = all.filter(n => n !== PHOTO_TILE);
  if (list.length !== all.length && list.length !== required.length) {
    throw new SignatureError("bad-request", `A signature must have ${required.length} or ${all.length} images.`);
  }
  const seen = new Set<string>();
  const dir = `signatures/${brand}/${folder}/`;
  const files: CheckedFile[] = list.map(f => {
    const name = typeof f?.name === "string" ? f.name : "";
    const spec = SIGNATURE_TILES[name];
    if (!spec || seen.has(name)) throw new SignatureError("bad-request", `Unexpected file: ${name.slice(0, 60)}`);
    seen.add(name);
    const bytes = decode(f.b64, name, MAX_TILE_BYTES);
    const size = imageSize(bytes, spec.type);
    if (!size) throw new SignatureError("bad-request", `${name} is not a valid image.`);
    // exact tile size: only real signature tiles get in, not arbitrary pictures
    if (size.w !== spec.w || size.h !== spec.h) throw new SignatureError("bad-request", `${name} has the wrong size (${size.w}×${size.h}).`);
    return { path: dir + name, bytes, contentType: spec.type, cacheControl: "31536000" };
  });
  for (const n of required) if (!seen.has(n)) throw new SignatureError("bad-request", `Missing file: ${n}`);
  return { brand, folder, dir, files, withPhoto: seen.has(PHOTO_TILE) };
}

// ── image headers ──────────────────────────────────────────────────────────────

export function imageSize(b: Buffer, type: string): { w: number; h: number } | null {
  if (type === "image/png") {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (b.length < 24 || sig.some((v, i) => b[i] !== v) || b.toString("latin1", 12, 16) !== "IHDR") return null;
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  }
  if (type === "image/jpeg") {
    if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      if (m === 0xd9 || m === 0xda) return null;
      i += 2 + b.readUInt16BE(i + 2);
    }
    return null;
  }
  if (type === "image/gif") {
    const h = b.toString("latin1", 0, 6);
    return b.length >= 10 && (h === "GIF87a" || h === "GIF89a") ? { w: b.readUInt16LE(6), h: b.readUInt16LE(8) } : null;
  }
  return null;
}

// ── storage ────────────────────────────────────────────────────────────────────

/** Saves files in order (callers put manifests last, so they only point at files already saved). */
export async function saveFiles(admin: SupabaseClient, files: CheckedFile[], { overwrite }: { overwrite: boolean }) {
  for (const f of files) {
    const { error } = await admin.storage.from(SIGNATURE_BUCKET).upload(f.path, f.bytes, {
      contentType: f.contentType,
      cacheControl: f.cacheControl,
      upsert: overwrite,
    });
    if (error) {
      const status = Number((error as { statusCode?: string | number }).statusCode);
      if (!overwrite && (status === 409 || /exists/i.test(error.message))) {
        throw new SignatureError("exists", "That signature was already published. Click “Get my signature” again to make a new one.", 409);
      }
      console.error("signature storage:", f.path, error.message);
      throw new SignatureError("storage", "Couldn't save the files. Please try again in a moment.", 502);
    }
  }
}
