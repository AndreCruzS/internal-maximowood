/**
 * Email Signature hub — the intranet is its back end.
 *
 * E-mail signatures load their images from a fixed public address, so they live in a PUBLIC
 * Supabase Storage bucket ("signatures"). Nobody writes to it from the browser: the hub (in an
 * iframe on /signatures) sends files to /api/signatures/*, and these checks decide what may be
 * saved. Writes use the service role.
 *
 *  - Signature hub admins (a fixed list, SIGNATURE_HUB_ADMINS below) publish the shared files:
 *    banners, brand images, social links (settings.json) and HTML designs, and set the photo rules.
 *  - Everyone signed in publishes their own signature images: exactly the hub's tiles at their
 *    exact pixel sizes, in a new folder, so the bucket can't be used to host arbitrary files.
 *  - Profile photo: only people the photo rules allow (by department, Sales by default, or by
 *    person).
 *
 * No database migration: the app creates its two storage buckets itself (service role) the first
 * time they're needed. The public one holds what signatures show; the PRIVATE one
 * ("signatures-private") holds the photo rules (photo-access.json) and each person's publish log
 * (publishes/<user id>.json, also the hourly limit).
 *
 * Same file rules as the Apps Script publisher this replaces (Signature-HubV2/apps-script/Code.gs).
 */
import type { SupabaseClient, User } from "@supabase/supabase-js";

const SIGNATURE_BUCKET = "signatures";
const PRIVATE_BUCKET = "signatures-private";
export const SIGNATURE_BRANDS = ["maximo", "gmx", "lumber"] as const;
export type SignatureBrand = (typeof SIGNATURE_BRANDS)[number];

/** Public address of the bucket (what signatures point at); null when Supabase isn't configured. */
export function signaturePublicBase(): string | null {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  return url ? `${url.replace(/\/+$/, "")}/storage/v1/object/public/${SIGNATURE_BUCKET}/` : null;
}

/**
 * The ONLY signature hub admins (banners, links, designs, photo rules). Deliberately a fixed list,
 * not intranet admins or a department: decided 2026-12-07. Each person's company addresses (the
 * dotted and undotted forms are the same Google account). Change it with a pull request.
 */
export const SIGNATURE_HUB_ADMINS: Record<string, string[]> = {
  "Marcello Peruzzo": ["marcello.peruzzo@gmxgroup.com", "marcelloperuzzo@gmxgroup.com", "partner@gmxgroup.com"],
  "Anna Miguel": ["anna.miguel@gmxgroup.com", "annamiguel@gmxgroup.com"],
  "Gabriela Traya": ["gabriela.traya@gmxgroup.com", "gabrielatraya@gmxgroup.com"],
  "Fernando Louzada": ["fernando@gmxgroup.com"],
};
const ADMIN_EMAILS = new Set(Object.values(SIGNATURE_HUB_ADMINS).flat().map(e => e.toLowerCase()));

export function isSignatureAdmin(user: Pick<User, "email"> | null | undefined): boolean {
  const email = user?.email?.trim().toLowerCase();
  return !!email && ADMIN_EMAILS.has(email);
}

// ── Buckets (created by the app, no migration) ────────────────────────────────

const BUCKETS = [
  { id: SIGNATURE_BUCKET, public: true, fileSizeLimit: 3 * 1024 * 1024, allowedMimeTypes: ["image/png", "image/jpeg", "image/gif", "application/json", "text/plain"] },
  { id: PRIVATE_BUCKET, public: false, fileSizeLimit: 1024 * 1024, allowedMimeTypes: ["application/json"] },
];
let storageReady: Promise<boolean> | null = null;

/**
 * Makes sure both buckets exist (once per server instance). False when they can't be created, or
 * when a bucket with that name exists with the wrong visibility (never exposes the private one).
 */
export function ensureSignatureStorage(admin: SupabaseClient): Promise<boolean> {
  storageReady ??= (async () => {
    for (const b of BUCKETS) {
      const found = await admin.storage.getBucket(b.id);
      if (found.data) {
        if (found.data.public !== b.public) throw new Error(`bucket ${b.id} exists but is ${found.data.public ? "public" : "private"}`);
        continue;
      }
      const made = await admin.storage.createBucket(b.id, { public: b.public, fileSizeLimit: b.fileSizeLimit, allowedMimeTypes: b.allowedMimeTypes });
      if (made.error && !/exist/i.test(made.error.message)) throw made.error;
    }
    return true;
  })().catch(e => {
    console.error("signature storage set-up:", e instanceof Error ? e.message : e);
    storageReady = null;   // try again on the next request
    return false;
  });
  return storageReady;
}

async function readPrivateJSON<T>(admin: SupabaseClient, path: string): Promise<T | null> {
  const { data, error } = await admin.storage.from(PRIVATE_BUCKET).download(path);
  if (error) {
    const status = Number((error as { status?: number; statusCode?: string | number }).status ?? (error as { statusCode?: string | number }).statusCode);
    if (status === 400 || status === 404 || /not.?found/i.test(error.message)) return null;   // not written yet
    throw error;
  }
  return JSON.parse(await data.text()) as T;
}

async function writePrivateJSON(admin: SupabaseClient, path: string, value: unknown) {
  const { error } = await admin.storage.from(PRIVATE_BUCKET).upload(path, Buffer.from(JSON.stringify(value, null, 2)), {
    contentType: "application/json",
    cacheControl: "0",
    upsert: true,
  });
  if (error) throw error;
}

// ── Photo rules ────────────────────────────────────────────────────────────────

export type PhotoRules = { departments: string[]; people: string[]; updatedBy?: string; updatedAt?: string };
/** Until an admin saves rules: Sales (the "commercial" department) can use a photo. */
export const DEFAULT_PHOTO_RULES: PhotoRules = { departments: ["commercial"], people: [] };
const PHOTO_RULES_PATH = "photo-access.json";

export async function readPhotoRules(admin: SupabaseClient): Promise<PhotoRules> {
  const saved = await readPrivateJSON<PhotoRules>(admin, PHOTO_RULES_PATH);
  if (!saved) return DEFAULT_PHOTO_RULES;
  return { ...saved, departments: Array.isArray(saved.departments) ? saved.departments : [], people: Array.isArray(saved.people) ? saved.people : [] };
}

export async function writePhotoRules(admin: SupabaseClient, rules: PhotoRules) {
  await writePrivateJSON(admin, PHOTO_RULES_PATH, rules);
}

/** The rule itself: the person, or one of their departments, is on the list. */
export function photoAllowedByRules(rules: PhotoRules, personId: string, departments: (string | null)[]): boolean {
  return rules.people.includes(personId) || departments.some(d => !!d && rules.departments.includes(d));
}

/** May this person put their own photo in the signature? Fails closed (no photo) on any error. */
export async function photoAllowedFor(admin: SupabaseClient, userId: string): Promise<boolean> {
  try {
    const [person, rules] = await Promise.all([
      admin.from("people").select("id, positions(department_id)").eq("user_id", userId).maybeSingle(),
      readPhotoRules(admin),
    ]);
    if (person.error || !person.data) return false;
    const p = person.data as { id: string; positions: { department_id: string | null }[] | null };
    return photoAllowedByRules(rules, p.id, (p.positions ?? []).map(x => x.department_id));
  } catch (e) {
    console.error("signature photo rules:", e instanceof Error ? e.message : e);
    return false;
  }
}

// ── Publish log (private; also the hourly limit) ──────────────────────────────

export const MAX_PUBLISHES_PER_PERSON_HOUR = 10;
type PublishLog = { entries: { at: string; path: string; photo: boolean }[] };

/** Logs a publish before it's saved, so every attempt counts; throws "rate" past the hourly limit. */
export async function logPublish(admin: SupabaseClient, userId: string, path: string, photo: boolean) {
  const file = `publishes/${userId}.json`;
  const log = (await readPrivateJSON<PublishLog>(admin, file)) ?? { entries: [] };
  const hourAgo = Date.now() - 3600_000;
  if (log.entries.filter(e => Date.parse(e.at) > hourAgo).length >= MAX_PUBLISHES_PER_PERSON_HOUR) {
    throw new SignatureError("rate", "You have published many signatures this hour. Please try again later.", 429);
  }
  log.entries = [...log.entries, { at: new Date().toISOString(), path, photo }].slice(-100);
  await writePrivateJSON(admin, file, log);
}

// ── Shared files (managers) ────────────────────────────────────────────────────

const B = "(maximo|gmx|lumber)";
const VER = "[A-Za-z0-9-]{6,40}";
/** Every path a manager may write, and how long browsers / Gmail may cache it. */
const SHARED_FILES: { re: RegExp; cache: string }[] = [
  { re: /^settings\.json$/, cache: "0" },
  { re: /^campaigns\/manifest\.json$/, cache: "0" },
  { re: new RegExp(`^campaigns/${B}/banner\\.jpg$`), cache: "300" },        // fixed address every signature shows
  { re: new RegExp(`^campaigns/${B}/(archive|source)/${VER}\\.jpg$`), cache: "31536000" },
  { re: new RegExp(`^defaults/${B}/profile\\.jpg$`), cache: "300" },
  { re: /^designs\/manifest\.json$/, cache: "0" },
  { re: new RegExp(`^designs/${B}/${VER}/(template\\.html|[a-z0-9-]{1,60}\\.(png|jpg|gif))$`), cache: "31536000" },
];
/** Under Vercel's ~4.5 MB request limit once base64-encoded (the hub sends one file per request when it's this big). */
const MAX_SHARED_FILE_BYTES = 3 * 1024 * 1024;

/** Designs are stored as plain text: the bucket never serves a web page. The hub reads and cleans them itself. */
function contentTypeOf(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase();
  return ext === "json" ? "application/json" : ext === "png" ? "image/png" : ext === "jpg" ? "image/jpeg"
    : ext === "gif" ? "image/gif" : "text/plain";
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
  if (bytes.length > max) throw new SignatureError("bad-request", `${name} is too large (3 MB at most).`);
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
const PHOTO_TILE = "profile.jpg";
const MAX_TILE_BYTES = 200 * 1024;   // the real tiles are 1–60 KB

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
  return { dir, files, withPhoto: seen.has(PHOTO_TILE) };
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

/**
 * Saves files in order (callers put manifests last, so they only point at files already saved).
 * A person's signature is never overwritten: a tile that is already there is kept and the rest
 * are still saved, so retrying after a failure halfway completes the folder.
 */
export async function saveFiles(admin: SupabaseClient, files: CheckedFile[], { overwrite }: { overwrite: boolean }) {
  for (const f of files) {
    const { error } = await admin.storage.from(SIGNATURE_BUCKET).upload(f.path, f.bytes, {
      contentType: f.contentType,
      cacheControl: f.cacheControl,
      upsert: overwrite,
    });
    if (!error) continue;
    const status = Number((error as { statusCode?: string | number }).statusCode);
    if (!overwrite && (status === 409 || /exists/i.test(error.message))) continue;
    console.error("signature storage:", f.path, error.message);
    throw new SignatureError("storage", "Couldn't save the files. Please try again in a moment.", 502);
  }
}
