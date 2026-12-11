import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isAdminUser } from "@/lib/admin";
import { FEEDBACK_BUCKET, isPicture } from "@/lib/feedback";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Opens a file sent with feedback through a short-lived signed link. Screenshots (PNG, JPEG, GIF, WebP) open
 * inline so the report can show them; anything else downloads. The sender can open their own files (RLS);
 * intranet admins always can.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Server is missing SUPABASE_SERVICE_ROLE_KEY" }, { status: 500 });
  const { data } = await (isAdminUser(user) ? admin : supabase).from("feedback_files").select("path, file_name, content_type").eq("id", id).maybeSingle();
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const f = data as { path: string; file_name: string; content_type: string };
  const { data: signed, error } = await admin.storage.from(FEEDBACK_BUCKET)
    .createSignedUrl(f.path, 300, isPicture(f.content_type) ? undefined : { download: f.file_name || true });
  if (error || !signed) return NextResponse.json({ error: error?.message ?? "Couldn't open the file" }, { status: 500 });
  return NextResponse.redirect(signed.signedUrl, { headers: { "Cache-Control": "no-store" } });
}
