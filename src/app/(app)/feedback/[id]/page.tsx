import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isAdminUser } from "@/lib/admin";
import { loadFeedback } from "@/server/feedback";
import FeedbackDetail from "@/components/feedback/FeedbackDetail";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Feedback · GMX Group Intranet" };

export default async function FeedbackReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect("/login");
  const isAdmin = isAdminUser(user);
  const loaded = await loadFeedback((isAdmin && getSupabaseAdmin()) || supabase, id);
  if (!loaded) notFound();
  return (
    <FeedbackDetail
      feedback={loaded.feedback}
      files={loaded.files}
      submitterName={loaded.submitterName}
      isAdmin={isAdmin}
      isSubmitter={loaded.feedback.submitted_by === user.id}
    />
  );
}
