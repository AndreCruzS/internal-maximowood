import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  canManageSignatures, checkSignature, photoListed, saveFiles, SignatureError,
  MAX_PUBLISHES_PER_HOUR, MAX_PUBLISHES_PER_PERSON_HOUR,
} from "@/server/signatureHub";

export const dynamic = "force-dynamic";

// ── POST — anyone signed in publishes their own signature images ─────────────
export async function POST(request: Request) {
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return NextResponse.json({ error: "Please sign in again.", code: "auth" }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Signature storage isn't set up on the server yet.", code: "not-configured" }, { status: 503 });

  try {
    const sig = checkSignature(await request.json().catch(() => ({})));
    if (sig.withPhoto && !photoListed(user.email) && !(await canManageSignatures(supabase, user))) {
      throw new SignatureError("photo-not-allowed", "Your account can't use a profile photo. Click “Use brand image”, then Get my signature again.", 403);
    }

    // Hourly limits, from the private publish log (service role only; also records who published what).
    const hourAgo = new Date(Date.now() - 3600_000).toISOString();
    const [mine, everyone] = await Promise.all([
      admin.from("signature_publishes").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", hourAgo),
      admin.from("signature_publishes").select("id", { count: "exact", head: true }).gte("created_at", hourAgo),
    ]);
    if (mine.error || everyone.error) {
      console.error("signature_publishes:", mine.error?.message ?? everyone.error?.message);
      throw new SignatureError("not-configured", "Signature publishing isn't set up on the server yet.", 503);
    }
    if ((mine.count ?? 0) >= MAX_PUBLISHES_PER_PERSON_HOUR) throw new SignatureError("rate", "You have published many signatures this hour. Please try again later.", 429);
    if ((everyone.count ?? 0) >= MAX_PUBLISHES_PER_HOUR) throw new SignatureError("rate", "Too many signatures were published this hour. Please try again later.", 429);

    await saveFiles(admin, sig.files, { overwrite: false });   // a new folder every time: never replaces anything
    await admin.from("signature_publishes").insert({ user_id: user.id, email: user.email ?? "", path: sig.dir, with_photo: sig.withPhoto });
    return NextResponse.json({ ok: true, path: sig.dir });
  } catch (e) {
    if (e instanceof SignatureError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    throw e;
  }
}
