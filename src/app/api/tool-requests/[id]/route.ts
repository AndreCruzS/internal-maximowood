import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { TOOL_REQUEST_COLUMNS, TOOL_REQUEST_STATUSES, type ToolRequest } from "@/lib/toolRequests";
import { notifyStatus } from "@/server/toolRequests";

export const dynamic = "force-dynamic";

const Body = z.object({
  status: z.enum(TOOL_REQUEST_STATUSES),
  admin_note: z.string().max(4000).default(""),
  live_url: z.string().trim().max(2000).regex(/^(https?:\/\/|\/[^/\\])/i, "Use a full https:// link or an intranet path like /travel").nullable().or(z.literal("").transform(() => null)),
});

/** Admins move a request along (status, a note for the requester, the live link). The requester gets an email. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const check = await requireAdmin();
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  const body = parsed.data;
  if (body.status === "live" && !body.live_url) return NextResponse.json({ error: "Add the tool's link before marking it live." }, { status: 400 });
  if ((body.status === "needs_info" || body.status === "declined") && !body.admin_note.trim())
    return NextResponse.json({ error: "Write a note so the requester knows why." }, { status: 400 });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Server is missing SUPABASE_SERVICE_ROLE_KEY" }, { status: 500 });
  const { data: before } = await admin.from("tool_requests").select("status").eq("id", id).maybeSingle();
  if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { data, error } = await admin.from("tool_requests").update(body).eq("id", id).select(TOOL_REQUEST_COLUMNS).single();
  if (error || !data) return NextResponse.json({ error: error?.message ?? "Couldn't save" }, { status: 500 });

  const r = data as unknown as ToolRequest;
  const emails = (before as { status: string }).status !== r.status
    ? await notifyStatus(admin, r, check.user.id, request.nextUrl.origin).catch(() => [])
    : [];
  return NextResponse.json({ ok: true, emails });
}
