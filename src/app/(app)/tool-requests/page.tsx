import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isAdminUser } from "@/lib/admin";
import ToolRequestList, { type ToolRequestSummary } from "@/components/toolRequests/ToolRequestList";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tool requests · GMX Group Intranet" };

type Row = Omit<ToolRequestSummary, "requester" | "files"> & { requester_person_id: string | null; tool_request_files: { count: number }[] };

/** The tool request queue: intranet admins see all; everyone else their own and their departments' (RLS). */
export default async function ToolRequestsPage() {
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect("/login");
  const isAdmin = isAdminUser(user);
  const db = (isAdmin && getSupabaseAdmin()) || supabase;
  const [{ data }, people] = await Promise.all([
    db.from("tool_requests")
      .select("id, title, department_id, status, urgency, due_date, created_at, requester_person_id, tool_request_files(count)")
      .order("created_at", { ascending: false }),
    supabase.from("people").select("id, full_name"),
  ]);
  const names = new Map(((people.data as { id: string; full_name: string }[] | null) ?? []).map(p => [p.id, p.full_name]));
  const requests: ToolRequestSummary[] = ((data as unknown as Row[] | null) ?? []).map(({ requester_person_id, tool_request_files, ...r }) => ({
    ...r,
    requester: requester_person_id ? names.get(requester_person_id) ?? null : null,
    files: tool_request_files?.[0]?.count ?? 0,
  }));
  return <ToolRequestList requests={requests} isAdmin={isAdmin} />;
}
