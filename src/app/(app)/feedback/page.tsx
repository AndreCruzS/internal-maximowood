import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isAdminUser } from "@/lib/admin";
import FeedbackList, { type FeedbackSummary } from "@/components/feedback/FeedbackList";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Feedback · GMX Group Intranet" };

type Row = Omit<FeedbackSummary, "submitter" | "files"> & { submitter_person_id: string | null; feedback_files: { count: number }[] };

/** Feedback: intranet admins see every report; everyone else their own (RLS). */
export default async function FeedbackPage() {
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect("/login");
  const isAdmin = isAdminUser(user);
  const db = (isAdmin && getSupabaseAdmin()) || supabase;
  const [{ data }, people] = await Promise.all([
    db.from("feedback")
      .select("id, kind, title, page, status, created_at, submitter_person_id, feedback_files(count)")
      .order("created_at", { ascending: false }),
    isAdmin ? supabase.from("people").select("id, full_name") : Promise.resolve({ data: [] }),
  ]);
  const names = new Map(((people.data as { id: string; full_name: string }[] | null) ?? []).map(p => [p.id, p.full_name]));
  const reports: FeedbackSummary[] = ((data as unknown as Row[] | null) ?? []).map(({ submitter_person_id, feedback_files, ...r }) => ({
    ...r,
    submitter: submitter_person_id ? names.get(submitter_person_id) ?? null : null,
    files: feedback_files?.[0]?.count ?? 0,
  }));
  return <FeedbackList reports={reports} isAdmin={isAdmin} />;
}
