import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { FEEDBACK_COLUMNS, FEEDBACK_STATUSES, type Feedback } from "@/lib/feedback";
import { notifyStatus } from "@/server/feedback";

export const dynamic = "force-dynamic";

const Body = z.object({
  status: z.enum(FEEDBACK_STATUSES),
  admin_note: z.string().max(4000).default(""),
});

/** Admins move a report along (status and a reply). The person who sent it gets an email. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const check = await requireAdmin();
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  const body = { ...parsed.data, admin_note: parsed.data.admin_note.trim() };
  if (body.status === "wont_do" && !body.admin_note)
    return NextResponse.json({ error: "Write a note so they know why." }, { status: 400 });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Server is missing SUPABASE_SERVICE_ROLE_KEY" }, { status: 500 });
  const { data: before } = await admin.from("feedback").select("status").eq("id", id).maybeSingle();
  if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { data, error } = await admin.from("feedback").update(body).eq("id", id).select(FEEDBACK_COLUMNS).single();
  if (error || !data) return NextResponse.json({ error: error?.message ?? "Couldn't save" }, { status: 500 });

  const f = data as unknown as Feedback;
  const emails = (before as { status: string }).status !== f.status
    ? await notifyStatus(admin, f, check.user.id, request.nextUrl.origin).catch(() => [])
    : [];
  return NextResponse.json({ ok: true, emails });
}
