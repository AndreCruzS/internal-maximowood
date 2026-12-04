import type { Metadata } from "next";
import { departmentById } from "@/lib/intranet";
import { getSupabaseServer } from "@/lib/supabase/server";
import ToolRequestForm from "@/components/toolRequests/ToolRequestForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Request a tool · GMX Group Intranet" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** ?dept=<department> preselects it; ?from=<uploaded HTML tool id> starts the request from that tool. */
export default async function NewToolRequestPage({ searchParams }: { searchParams: Promise<{ dept?: string | string[]; from?: string | string[] }> }) {
  const q = await searchParams;
  const dept = one(q.dept);
  const from = one(q.from);
  let prototype: { id: string; title: string } | null = null;
  if (from && /^[0-9a-f-]{36}$/i.test(from)) {
    const supabase = await getSupabaseServer();
    const { data } = supabase ? await supabase.from("links").select("id, title").eq("id", from).maybeSingle() : { data: null };
    prototype = (data as { id: string; title: string } | null) ?? null;
  }
  return <ToolRequestForm department={dept && departmentById(dept) ? dept : null} prototype={prototype} />;
}
