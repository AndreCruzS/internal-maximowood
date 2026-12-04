import { redirect } from "next/navigation";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getDict } from "@/lib/i18n/server";
import SuperiorPrompt from "@/components/welcome/SuperiorPrompt";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: `${t.welcome.superiorTitle} · GMX Group Intranet` };
}

/** People who signed in before the direct superior was required answer it here, once (0045). */
export default async function SuperiorPage() {
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect("/login");
  const missing = await supabase.rpc("my_superior_missing");
  if (missing.error || missing.data !== true) redirect("/");
  const [people, positions] = await Promise.all([
    supabase.from("people").select("id, full_name, user_id").eq("active", true).order("full_name"),
    supabase.from("positions").select("person_id, title, department_id, sort").order("sort"),
  ]);
  const all = (people.data as { id: string; full_name: string; user_id: string | null }[] | null) ?? [];
  const pos = (positions.data as { person_id: string; title: string; department_id: string | null }[] | null) ?? [];
  const me = all.find(p => p.user_id === user.id);
  const myDepts = new Set(pos.filter(p => p.person_id === me?.id).map(p => p.department_id));
  const choices = all
    .filter(p => p.id !== me?.id && pos.some(x => x.person_id === p.id))
    .map(p => ({
      id: p.id,
      name: p.full_name,
      title: pos.find(x => x.person_id === p.id)?.title ?? "",
      sameDepartment: pos.some(x => x.person_id === p.id && myDepts.has(x.department_id)),
    }));
  return <SuperiorPrompt choices={choices} />;
}
