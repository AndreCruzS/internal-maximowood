import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { loadFeedback, notifySubmitted } from "@/server/feedback";

export const dynamic = "force-dynamic";

/** Called by the sender's browser after sending a report (and its files): emails the intranet team once. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const loaded = await loadFeedback(supabase, id);
  if (!loaded || loaded.feedback.submitted_by !== user.id || loaded.feedback.status !== "new")
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ ok: true, emails: [] });
  const emails = await notifySubmitted(admin, loaded, user.id, request.nextUrl.origin).catch(() => []);
  return NextResponse.json({ ok: true, emails });
}
