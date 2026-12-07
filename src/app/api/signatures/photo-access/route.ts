import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { ensureSignatureStorage, isIntranetAdmin, readPhotoRules, writePhotoRules } from "@/server/signatureHub";

export const dynamic = "force-dynamic";

/** Only intranet admins see or change who may put their own photo in the signature. */
async function gate() {
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return { error: NextResponse.json({ error: "Please sign in again.", code: "auth" }, { status: 401 }) };
  if (!(await isIntranetAdmin(supabase, user))) {
    return { error: NextResponse.json({ error: "Only intranet admins can change who uses a photo.", code: "forbidden" }, { status: 403 }) };
  }
  const admin = getSupabaseAdmin();
  if (!admin || !(await ensureSignatureStorage(admin))) {
    return { error: NextResponse.json({ error: "Signature storage isn't set up on the server yet.", code: "not-configured" }, { status: 503 }) };
  }
  return { user, admin };
}

// ── GET — the rules, plus the departments and people to choose from ──────────
export async function GET() {
  const g = await gate();
  if ("error" in g) return g.error;
  try {
    const [rules, departments, people] = await Promise.all([
      readPhotoRules(g.admin),
      g.admin.from("departments").select("id, name").order("sort"),
      g.admin.from("people").select("id, full_name").eq("active", true).order("full_name"),
    ]);
    const error = departments.error ?? people.error;
    if (error) return NextResponse.json({ error: error.message, code: "error" }, { status: 502 });
    return NextResponse.json({
      departments: departments.data,
      people: (people.data ?? []).map(p => ({ id: p.id, name: p.full_name })),
      allowed: { departments: rules.departments, people: rules.people },
    });
  } catch (e) {
    console.error("signature photo rules:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't load the photo rules.", code: "error" }, { status: 502 });
  }
}

// ── POST — replace the rules: {departments: string[], people: string[]} ───────
export async function POST(request: Request) {
  const g = await gate();
  if ("error" in g) return g.error;
  const body = await request.json().catch(() => ({}));
  const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length <= 64))] : null);
  const departments = ids(body.departments), people = ids(body.people);
  if (!departments || !people || departments.length > 50 || people.length > 500) {
    return NextResponse.json({ error: "Send the departments and people allowed to use a photo.", code: "bad-request" }, { status: 400 });
  }
  // Only departments and people that exist (no stray ids in the rules).
  const [knownDepts, knownPeople] = await Promise.all([
    departments.length ? g.admin.from("departments").select("id").in("id", departments) : Promise.resolve({ data: [], error: null }),
    people.length ? g.admin.from("people").select("id").in("id", people) : Promise.resolve({ data: [], error: null }),
  ]);
  if (knownDepts.error || knownPeople.error || (knownDepts.data?.length ?? 0) !== departments.length || (knownPeople.data?.length ?? 0) !== people.length) {
    return NextResponse.json({ error: "Some departments or people no longer exist. Reload and try again.", code: "bad-request" }, { status: 400 });
  }
  try {
    await writePhotoRules(g.admin, { departments, people, updatedBy: g.user.id, updatedAt: new Date().toISOString() });   // one file: all or nothing
  } catch (e) {
    console.error("signature photo rules:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't save the photo rules. Please try again.", code: "error" }, { status: 502 });
  }
  console.log(`signatures: ${g.user.email} set photo access: ${departments.length} department(s), ${people.length} person(s)`);
  return NextResponse.json({ ok: true });
}
