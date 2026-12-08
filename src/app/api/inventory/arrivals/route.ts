import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  ARRIVALS_MAX_BYTES, canUploadArrivals, currentArrivals, previewArrivals, publishArrivals, readArrivalsWorkbook,
} from "@/server/arrivals";

export const dynamic = "force-dynamic";

/** The loads on the way: the newest "Updated Positions" sheet, with what changed since the one before. */
export async function GET() {
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await currentArrivals(supabase, await canUploadArrivals(supabase, user)));
  } catch (e) {
    console.error("[api/inventory/arrivals]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't load arrivals" }, { status: 500 });
  }
}

/**
 * Upload the weekly sheet (multipart: `file`). Without `publish=1` it only reads the file and says what would
 * change (loads, new, ETA moved, no longer listed, rows it couldn't read); with it, the sheet becomes current.
 */
export async function POST(request: NextRequest) {
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await canUploadArrivals(supabase, user))) {
    return NextResponse.json({ error: "Only Logistics, Operations and admins can upload the positions sheet." }, { status: 403 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose the .xls or .xlsx file to upload." }, { status: 400 });
  if (file.size > ARRIVALS_MAX_BYTES) return NextResponse.json({ error: "The file is over 5 MB; is it the positions sheet?" }, { status: 413 });
  if (!/\.(xls|xlsx|xlsm)$/i.test(file.name)) return NextResponse.json({ error: "Upload an Excel file (.xls or .xlsx)." }, { status: 400 });
  const publish = form?.get("publish") === "1";

  let parsed;
  try {
    parsed = readArrivalsWorkbook(Buffer.from(await file.arrayBuffer()));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't read the file." }, { status: 422 });
  }

  try {
    const preview = await previewArrivals(supabase, parsed, file.name);
    if (!publish) return NextResponse.json(preview);

    const admin = getSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Uploads aren't set up here (no service key)." }, { status: 503 });
    const { data: profile } = await supabase.from("profiles").select("full_name").eq("user_id", user.id).maybeSingle();
    const name = (profile as { full_name?: string } | null)?.full_name || (user.user_metadata?.full_name as string | undefined) || user.email || "";
    await publishArrivals(admin, parsed, { fileName: file.name, source: "upload", userId: user.id, userName: name });
    return NextResponse.json({ ...preview, published: true });
  } catch (e) {
    console.error("[api/inventory/arrivals] upload", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Upload failed" }, { status: 500 });
  }
}
