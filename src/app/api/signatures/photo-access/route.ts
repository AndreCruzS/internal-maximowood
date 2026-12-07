import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isIntranetAdmin } from "@/server/signatureHub";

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
  if (!admin) return { error: NextResponse.json({ error: "Signature storage isn't set up on the server yet.", code: "not-configured" }, { status: 503 }) };
  return { user, admin };
}

// ── GET — the rules, plus the departments and people to choose from ──────────
export async function GET() {
  const g = await gate();
  if ("error" in g) return g.error;
  const [rules, departments, people] = await Promise.all([
    g.admin.from("signature_photo_access").select("department_id, person_id"),
    g.admin.from("departments").select("id, name").order("sort"),
    g.admin.from("people").select("id, full_name").eq("active", true).order("full_name"),
  ]);
  const error = rules.error ?? departments.error ?? people.error;
  if (error) return NextResponse.json({ error: error.message, code: "error" }, { status: 502 });
  return NextResponse.json({
    departments: departments.data,
    people: (people.data ?? []).map(p => ({ id: p.id, name: p.full_name })),
    allowed: {
      departments: (rules.data ?? []).map(r => r.department_id).filter(Boolean),
      people: (rules.data ?? []).map(r => r.person_id).filter(Boolean),
    },
  });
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
  if (people.some(id => !/^[0-9a-f-]{36}$/i.test(id))) {
    return NextResponse.json({ error: "Invalid person.", code: "bad-request" }, { status: 400 });
  }
  // One transaction (migration 0046): an unknown department or person fails it and changes nothing.
  const { error } = await g.admin.rpc("set_signature_photo_access", { depts: departments, persons: people, by_user: g.user.id });
  if (error) {
    console.error("set_signature_photo_access:", error.message);
    return NextResponse.json({ error: "Couldn't save. Some departments or people may no longer exist: reload and try again.", code: "error" }, { status: 400 });
  }
  console.log(`signatures: ${g.user.email} set photo access: ${departments.length} department(s), ${people.length} person(s)`);
  return NextResponse.json({ ok: true });
}
