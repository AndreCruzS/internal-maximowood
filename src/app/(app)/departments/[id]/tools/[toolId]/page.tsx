import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { departmentById } from "@/lib/intranet";
import { getSupabaseServer } from "@/lib/supabase/server";
import HtmlToolView from "@/components/department/HtmlToolView";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; toolId: string }> };
type ToolRow = { id: string; title: string; description: string; department_id: string; company_id: string | null; html_path: string | null };

async function loadTool(id: string, toolId: string) {
  if (!departmentById(id) || !/^[0-9a-f-]{36}$/i.test(toolId)) return null;
  const supabase = await getSupabaseServer();
  if (!supabase) return null;
  // RLS: department-only tools stay inside their department. Before migration 0046 there's no html_path: not found.
  const { data } = await supabase.from("links").select("id, title, description, department_id, company_id, html_path").eq("id", toolId).maybeSingle();
  const tool = data as ToolRow | null;
  return tool && tool.html_path && tool.department_id === id ? tool : null;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id, toolId } = await params;
  const tool = await loadTool(id, toolId);
  return { title: tool ? `${tool.title} · GMX Group Intranet` : "GMX Group Intranet" };
}

/** An uploaded HTML tool, running sandboxed inside the intranet (see /api/tools/[id]/html). */
export default async function HtmlToolPage({ params }: Params) {
  const { id, toolId } = await params;
  const tool = await loadTool(id, toolId);
  if (!tool) notFound();
  return <HtmlToolView tool={{ id: tool.id, title: tool.title, description: tool.description, department: id }} />;
}
