import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isAdminUser } from "@/lib/admin";
import { loadToolRequest } from "@/server/toolRequests";
import ToolRequestDetail from "@/components/toolRequests/ToolRequestDetail";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tool request · GMX Group Intranet" };

export default async function ToolRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect("/login");
  const isAdmin = isAdminUser(user);
  const loaded = await loadToolRequest((isAdmin && getSupabaseAdmin()) || supabase, id);
  if (!loaded) notFound();
  return (
    <ToolRequestDetail
      request={loaded.request}
      files={loaded.files}
      requesterName={loaded.requesterName}
      prototype={loaded.prototype && { id: loaded.prototype.id, title: loaded.prototype.title, url: loaded.prototype.url }}
      isAdmin={isAdmin}
      isRequester={loaded.request.requested_by === user.id}
    />
  );
}
