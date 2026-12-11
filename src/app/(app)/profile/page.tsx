import { redirect } from "next/navigation";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { OPEN_STATUSES } from "@/lib/toolRequests";
import { OPEN_FEEDBACK } from "@/lib/feedback";
import { isAdminUser } from "@/lib/admin";
import Profile from "@/components/Profile";
import { PROFILE_COLUMNS } from "@/lib/profile";
import { selectCompat } from "@/server/compat";
import type { PlaybookTodo } from "@/server/intranet";

export const dynamic = "force-dynamic";

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { tab } = await searchParams;
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!user) redirect("/login");

  const isAdmin = isAdminUser(user);
  const { data: person } = await selectCompat(
    cols => supabase!.from("people").select(`${cols}, positions(department_id, sort)`).eq("user_id", user.id).maybeSingle(),
    PROFILE_COLUMNS,
    "id, full_name, photo_url, phone, slack_id, languages, office, birth_month, birth_day, start_date, skills",
  );
  // What's been sent to me to read (SOPs, policies, documents), with who sent it.
  const [todos, people] = await Promise.all([supabase!.rpc("my_playbook_todos"), supabase!.from("people").select("id, full_name")]);
  // Admins: the tool request queue (before migration 0046 the table is missing: no card).
  // …and open feedback (before migration 0061 the table is missing: no card).
  const adminDb = isAdmin ? getSupabaseAdmin() : null;
  const [queue, feedbackQueue] = adminDb
    ? await Promise.all([
        adminDb.from("tool_requests").select("status").in("status", OPEN_STATUSES),
        adminDb.from("feedback").select("status, kind").in("status", OPEN_FEEDBACK),
      ])
    : [null, null];
  const toolRequests = queue && !queue.error
    ? { open: (queue.data ?? []).length, fresh: ((queue.data ?? []) as { status: string }[]).filter(r => r.status === "new").length }
    : null;
  const openFeedback = (feedbackQueue && !feedbackQueue.error ? feedbackQueue.data ?? [] : null) as { status: string; kind: string }[] | null;
  const feedback = openFeedback
    ? { open: openFeedback.length, fresh: openFeedback.filter(r => r.status === "new").length, problems: openFeedback.filter(r => r.kind === "problem").length }
    : null;
  const names = Object.fromEntries(((people.data as { id: string; full_name: string }[] | null) ?? []).map(p => [p.id, p.full_name]));
  const positions = ((person as { positions?: { department_id: string | null; sort: number }[] } | null)?.positions ?? []).sort((a, b) => a.sort - b.sort);

  return (
    <Profile
      initialTab={isAdmin && tab === "admin" ? "admin" : "profile"}
      person={person ?? null}
      department={positions[0]?.department_id ?? null}
      todos={(todos.data as PlaybookTodo[] | null) ?? []}
      names={names}
      toolRequests={toolRequests}
      feedback={feedback}
      account={{
        id: user.id,
        email: user.email ?? "",
        name: (user.user_metadata?.name as string | undefined) ?? "",
        createdAt: user.created_at,
        lastSignInAt: user.last_sign_in_at ?? null,
        isAdmin,
      }}
    />
  );
}
