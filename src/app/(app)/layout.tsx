import { redirect } from "next/navigation";
import AppShell from "@/components/AppShell";
import ErrorBoundary from "@/components/ErrorBoundary";
import { getSupabaseServer } from "@/lib/supabase/server";
import { checkAccess } from "@/server/access";

export default async function AppGroupLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // First sign-in: the welcome questionnaire comes before the portal.
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (supabase && user) {
    // Sessions from before HR switched the W2-only check on end here too.
    if (!(await checkAccess(user)).ok) redirect("/auth/no-access");
    await supabase.rpc("ensure_my_profile");
    const { data, error } = await supabase.from("profiles").select("onboarded_at").eq("user_id", user.id).maybeSingle();
    // Fails open (e.g. before the 0007 migration) so the portal never locks people out.
    if (!error && data && !data.onboarded_at) redirect("/welcome");
    // Everyone needs a direct superior on the org chart (0045); fails open before that migration.
    if (!error && data?.onboarded_at) {
      const missing = await supabase.rpc("my_superior_missing");
      if (!missing.error && missing.data === true) redirect("/welcome/superior");
    }
  }
  return (
    <ErrorBoundary>
      <AppShell>{children}</AppShell>
    </ErrorBoundary>
  );
}
