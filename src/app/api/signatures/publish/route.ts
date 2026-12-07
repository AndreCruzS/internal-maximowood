import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { checkSignature, ensureSignatureStorage, logPublish, photoAllowedFor, saveFiles, SignatureError } from "@/server/signatureHub";

export const dynamic = "force-dynamic";

// ── POST — anyone signed in publishes their own signature images ─────────────
export async function POST(request: Request) {
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return NextResponse.json({ error: "Please sign in again.", code: "auth" }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin || !(await ensureSignatureStorage(admin))) {
    return NextResponse.json({ error: "Signature storage isn't set up on the server yet.", code: "not-configured" }, { status: 503 });
  }

  try {
    const sig = checkSignature(await request.json().catch(() => ({})));
    if (sig.withPhoto && !(await photoAllowedFor(admin, user.id))) {
      throw new SignatureError("photo-not-allowed", "Your account can't use a profile photo. Click “Use brand image”, then Get my signature again.", 403);
    }
    // Logged before saving (private log; 10 per hour), so a failed save can be retried within the limit.
    try {
      await logPublish(admin, user.id, sig.dir, sig.withPhoto);
    } catch (e) {
      if (e instanceof SignatureError) throw e;
      console.error("signature publish log:", e instanceof Error ? e.message : e);
      throw new SignatureError("storage", "Couldn't publish right now. Please try again in a moment.", 502);
    }
    await saveFiles(admin, sig.files, { overwrite: false });   // keeps tiles already there: a retry completes the folder
    return NextResponse.json({ ok: true, path: sig.dir });
  } catch (e) {
    if (e instanceof SignatureError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    throw e;
  }
}
