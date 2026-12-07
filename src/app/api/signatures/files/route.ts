import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { canManageSignatures, checkSharedFiles, ensureSignatureStorage, saveFiles, SignatureError } from "@/server/signatureHub";

export const dynamic = "force-dynamic";

// ── POST — a manager publishes shared signature files (banners, links, designs) ──
export async function POST(request: Request) {
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return NextResponse.json({ error: "Please sign in again.", code: "auth" }, { status: 401 });
  if (!(await canManageSignatures(supabase, user))) {
    return NextResponse.json({ error: "Only intranet admins and Marketing can do this.", code: "forbidden" }, { status: 403 });
  }
  const admin = getSupabaseAdmin();
  if (!admin || !(await ensureSignatureStorage(admin))) return NextResponse.json({ error: "Signature storage isn't set up on the server yet.", code: "not-configured" }, { status: 503 });

  try {
    const body = await request.json().catch(() => ({}));
    const files = checkSharedFiles(body.files);
    await saveFiles(admin, files, { overwrite: true });
    console.log(`signatures: ${user.email} published ${files.length} shared file(s): ${String(body.message ?? "").slice(0, 120)}`);
    return NextResponse.json({ ok: true, saved: files.map(f => f.path) });
  } catch (e) {
    if (e instanceof SignatureError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    throw e;
  }
}
