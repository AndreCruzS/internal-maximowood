import { createSign } from "node:crypto";

/**
 * Read-only Google Drive access with a service account (a "robot" Google user). Share an SOP folder with the
 * account's email (Viewer) and the intranet can list it and import its documents.
 *
 * Env: GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_SERVICE_ACCOUNT_KEY (the JSON key's private_key; "\n" escapes are fine).
 */

const SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const API = "https://www.googleapis.com/drive/v3";
const FOLDER = "application/vnd.google-apps.folder";
const GOOGLE_DOC = "application/vnd.google-apps.document";
const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const IMAGES = ["image/png", "image/jpeg", "image/webp"];
/** Downloaded as they are (Google Docs are exported to PDF). */
const DIRECT = [PDF, DOCX, ...IMAGES];
const MAX_BYTES = 30 * 1024 * 1024;

export const driveConfigured = () => Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_SERVICE_ACCOUNT_KEY);
export const driveAccountEmail = () => process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL ?? null;

/** The folder id from a Drive folder link (or a bare id). */
export function folderIdFromUrl(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/folders\/([\w-]{10,})/) ?? s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1];
  return /^[\w-]{10,}$/.test(s) ? s : null;
}

let cached: { token: string; expires: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.expires > Date.now() + 60_000) return cached.token;
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL!;
  const key = process.env.GOOGLE_SERVICE_ACCOUNT_KEY!.replace(/\\n/g, "\n");
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: email, scope: SCOPE, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(key, "base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
  });
  if (!res.ok) throw new Error(`Google sign-in failed (${res.status})`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: j.access_token, expires: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

async function drive(path: string, params: Record<string, string> = {}): Promise<Response> {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries({ supportsAllDrives: "true", ...params })) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { authorization: `Bearer ${await accessToken()}` } });
  if (res.status === 404) throw new DriveError("not_found");
  if (!res.ok) throw new Error(`Google Drive error ${res.status}`);
  return res;
}

export class DriveError extends Error {
  constructor(public code: "not_found") { super(code); }
}

export type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  /** Folder path inside the shared folder ("" = top level). */
  path: string;
  url: string;
  modifiedTime: string;
  /** Google Docs, PDFs, Word (.docx) and images can be imported; other types are listed but skipped. */
  importable: boolean;
};

type RawFile = { id: string; name: string; mimeType: string; webViewLink: string; modifiedTime: string; shortcutDetails?: { targetId: string; targetMimeType: string } };

/** Every file in the folder and its subfolders (up to `depth` levels), sorted by path then name. */
export async function listFolder(folderId: string, depth = 3): Promise<{ name: string; files: DriveFile[] }> {
  const meta = (await (await drive(`/files/${folderId}`, { fields: "id, name, mimeType" })).json()) as { name: string; mimeType: string };
  if (meta.mimeType !== FOLDER) throw new DriveError("not_found");
  const files: DriveFile[] = [];
  const walk = async (id: string, path: string, level: number) => {
    let pageToken: string | undefined;
    do {
      const res = await drive("/files", {
        q: `'${id}' in parents and trashed = false`,
        fields: "nextPageToken, files(id, name, mimeType, webViewLink, modifiedTime, shortcutDetails)",
        pageSize: "200",
        includeItemsFromAllDrives: "true",
        ...(pageToken ? { pageToken } : {}),
      });
      const j = (await res.json()) as { files: RawFile[]; nextPageToken?: string };
      for (const f of j.files) {
        const type = f.shortcutDetails?.targetMimeType ?? f.mimeType;
        const fid = f.shortcutDetails?.targetId ?? f.id;
        if (type === FOLDER) {
          if (level < depth) await walk(fid, path ? `${path} / ${f.name}` : f.name, level + 1);
          continue;
        }
        files.push({ id: fid, name: f.name, mimeType: type, path, url: f.webViewLink, modifiedTime: f.modifiedTime, importable: type === GOOGLE_DOC || DIRECT.includes(type) });
      }
      pageToken = j.nextPageToken;
    } while (pageToken);
  };
  await walk(folderId, "", 1);
  files.sort((a, b) => a.path.localeCompare(b.path) || a.name.localeCompare(b.name));
  return { name: meta.name, files };
}

/** A file's bytes for import: Google Docs exported as PDF; PDFs, Word files and images as they are. */
export async function fileForImport(fileId: string): Promise<{ bytes: Buffer; mediaType: string; name: string; url: string }> {
  const meta = (await (await drive(`/files/${fileId}`, { fields: "id, name, mimeType, webViewLink, size" })).json()) as RawFile & { size?: string };
  if (meta.size && Number(meta.size) > MAX_BYTES) throw new Error(`"${meta.name}" is over 30 MB.`);
  let res: Response;
  let mediaType = meta.mimeType;
  if (meta.mimeType === GOOGLE_DOC) { res = await drive(`/files/${fileId}/export`, { mimeType: PDF }); mediaType = PDF; }
  else if (DIRECT.includes(meta.mimeType)) res = await drive(`/files/${fileId}`, { alt: "media" });
  else throw new Error(`"${meta.name}" isn't a Google Doc, PDF, Word file or image.`);
  return { bytes: Buffer.from(await res.arrayBuffer()), mediaType, name: meta.name, url: meta.webViewLink };
}
