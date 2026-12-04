import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSupabaseServer } from "@/lib/supabase/server";
import { loadToolRequest } from "@/server/toolRequests";
import ToolRequestForm from "@/components/toolRequests/ToolRequestForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Edit tool request · GMX Group Intranet" };

/** The requester fixes or completes their request while it's new or was sent back, then sends it again. */
export default async function EditToolRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect("/login");
  const loaded = await loadToolRequest(supabase, id);
  if (!loaded) notFound();
  const r = loaded.request;
  if (r.requested_by !== user.id || (r.status !== "new" && r.status !== "needs_info")) redirect(`/tool-requests/${id}`);
  return (
    <ToolRequestForm
      request={r}
      files={loaded.files}
      department={r.department_id}
      prototype={loaded.prototype && { id: loaded.prototype.id, title: loaded.prototype.title }}
    />
  );
}
