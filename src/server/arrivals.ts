import type { SupabaseClient, User } from "@supabase/supabase-js";
import * as XLSX from "xlsx";
import { isAdminUser } from "@/lib/admin";
import {
  diffArrivals, parseArrivalRows,
  type ArrivalLoad, type ArrivalUploadInfo, type ArrivalsPreview, type ArrivalsResponse, type ParsedArrivals,
} from "@/lib/arrivals";
import { canEditDepartment } from "@/server/playbooks";

/**
 * Inventory → Arrivals on the server: read logistics' "Updated Positions" workbook (.xls or .xlsx), compare it
 * with the sheet on file, and publish it. Uploads come from the Arrivals tab today; a mailbox reader can call
 * `publishArrivals` with source "email" later without changing anything else.
 */

export const ARRIVALS_MAX_BYTES = 5 * 1024 * 1024;

/** The first sheet of the workbook that has the SPECIE … ETA header. */
export function readArrivalsWorkbook(bytes: Buffer, today = new Date()): ParsedArrivals {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(bytes, { type: "buffer", cellDates: false, cellFormula: false, cellHTML: false });
  } catch {
    throw new Error("Couldn't open the file. Upload the .xls or .xlsx that logistics sends.");
  }
  let first: unknown = null;
  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    if (!sheet?.["!ref"]) continue;
    const offset = XLSX.utils.decode_range(sheet["!ref"]).s.r; // rows before the used range, so "row N" matches Excel
    const rows = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, { header: 1, raw: true, defval: null, blankrows: true });
    try {
      const parsed = parseArrivalRows([...Array.from({ length: offset }, () => []), ...rows], today);
      return parsed;
    } catch (e) {
      first ??= e;
    }
  }
  throw first instanceof Error ? first : new Error("The workbook has no sheet with loads.");
}

/** Logistics and Operations (team, page editors), content admins and intranet admins. */
export async function canUploadArrivals(supabase: SupabaseClient, user: User): Promise<boolean> {
  if (isAdminUser(user)) return true;
  const [logistics, operations] = await Promise.all([
    canEditDepartment(supabase, "logistics", false),
    supabase.rpc("in_department", { dept: "operations" }),
  ]);
  return logistics || operations.data === true;
}

type UploadRow = {
  id: string; week: number | null; title: string; file_name: string; source: "upload" | "email";
  uploaded_by_name: string; load_count: number; created_at: string;
};
type LoadRow = {
  line: number; load_key: string; specie: string; wood_type: string; profile: string; measure: string; nominal_size: string;
  m3: number | string | null; containers: number | string | null; reference: string; directed_to: string; for_stock: boolean;
  destination: string; etd: string | null; etd_text: string | null; eta: string | null; eta_text: string | null; eta_approx: boolean;
  status: string; status_key: ArrivalLoad["statusKey"]; est_lf: number | string | null;
};

const n = (v: number | string | null) => (v == null ? null : Number(v));
const toInfo = (u: UploadRow): ArrivalUploadInfo => ({
  id: u.id, week: u.week, title: u.title, fileName: u.file_name, source: u.source,
  uploadedByName: u.uploaded_by_name, loadCount: u.load_count, createdAt: u.created_at,
});
const toLoad = (r: LoadRow): ArrivalLoad => ({
  line: r.line, loadKey: r.load_key, specie: r.specie, woodType: r.wood_type, profile: r.profile, measure: r.measure,
  nominalSize: r.nominal_size, m3: n(r.m3), containers: n(r.containers), reference: r.reference, directedTo: r.directed_to,
  forStock: r.for_stock, destination: r.destination, etd: r.etd, etdText: r.etd_text, eta: r.eta, etaText: r.eta_text,
  etaApprox: r.eta_approx, status: r.status, statusKey: r.status_key, estLf: n(r.est_lf),
});
const fromLoad = (uploadId: string, l: ArrivalLoad) => ({
  upload_id: uploadId, line: l.line, load_key: l.loadKey, specie: l.specie, wood_type: l.woodType, profile: l.profile,
  measure: l.measure, nominal_size: l.nominalSize, m3: l.m3, containers: l.containers, reference: l.reference,
  directed_to: l.directedTo, for_stock: l.forStock, destination: l.destination, etd: l.etd, etd_text: l.etdText,
  eta: l.eta, eta_text: l.etaText, eta_approx: l.etaApprox, status: l.status, status_key: l.statusKey, est_lf: l.estLf,
});

async function latestUploads(db: SupabaseClient, limit: number): Promise<UploadRow[]> {
  const { data, error } = await db.from("arrival_uploads")
    .select("id, week, title, file_name, source, uploaded_by_name, load_count, created_at")
    .order("created_at", { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []) as UploadRow[];
}

async function loadsOf(db: SupabaseClient, uploadId: string): Promise<ArrivalLoad[]> {
  const { data, error } = await db.from("arrival_loads").select("*").eq("upload_id", uploadId).order("line");
  if (error) throw new Error(error.message);
  return ((data ?? []) as LoadRow[]).map(toLoad);
}

/** The sheet on file, each load with what changed since the sheet before it. */
export async function currentArrivals(db: SupabaseClient, canUpload: boolean): Promise<ArrivalsResponse> {
  const [cur, prev] = await latestUploads(db, 2);
  if (!cur) return { upload: null, previous: null, loads: [], gone: [], canUpload };
  const [loads, prevLoads] = await Promise.all([loadsOf(db, cur.id), prev ? loadsOf(db, prev.id) : Promise.resolve(null)]);
  const { changes, gone } = diffArrivals(loads, prevLoads);
  return {
    upload: toInfo(cur), previous: prev ? toInfo(prev) : null,
    loads: loads.map(l => ({ ...l, ...changes.get(l.loadKey)! })),
    gone, canUpload,
  };
}

/** What publishing `parsed` would change, compared with the sheet on file. */
export async function previewArrivals(db: SupabaseClient, parsed: ParsedArrivals, fileName: string): Promise<ArrivalsPreview> {
  const [cur] = await latestUploads(db, 1);
  const prevLoads = cur ? await loadsOf(db, cur.id) : null;
  const { changes, gone } = diffArrivals(parsed.loads, prevLoads);
  const stock = parsed.loads.filter(l => l.forStock);
  return {
    week: parsed.week, title: parsed.title, fileName, loads: parsed.loads.length, forStock: stock.length,
    containersForStock: Math.round(stock.reduce((s, l) => s + (l.containers ?? 0), 0) * 10) / 10,
    newLoads: [...changes.values()].filter(c => c.isNew).length,
    etaChanged: [...changes.values()].filter(c => c.etaWas !== null).length,
    gone: gone.length, warnings: parsed.warnings, published: false,
  };
}

/** Save the sheet as the current one. `admin` is the service-role client (there are no write policies). */
export async function publishArrivals(
  admin: SupabaseClient, parsed: ParsedArrivals,
  meta: { fileName: string; source: "upload" | "email"; userId: string | null; userName: string },
): Promise<string> {
  const { data, error } = await admin.from("arrival_uploads").insert({
    week: parsed.week, title: parsed.title.slice(0, 300), file_name: meta.fileName.slice(0, 300), source: meta.source,
    uploaded_by: meta.userId, uploaded_by_name: meta.userName.slice(0, 200), load_count: parsed.loads.length,
  }).select("id").single();
  if (error || !data) throw new Error(error?.message ?? "Couldn't save the upload");
  const id = (data as { id: string }).id;
  const rows = await admin.from("arrival_loads").insert(parsed.loads.map(l => fromLoad(id, l)));
  if (rows.error) {
    await admin.from("arrival_uploads").delete().eq("id", id); // no half-published sheet
    throw new Error(rows.error.message);
  }
  return id;
}
