import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { DEPARTMENTS, departmentById } from "@/lib/intranet";
import { getSupabaseServer } from "@/lib/supabase/server";
import { isAdminUser } from "@/lib/admin";
import { getDict } from "@/lib/i18n/server";
import { deptName } from "@/lib/i18n/text";
import { loadLinks } from "@/server/links";
import { selectPlaybooks, canEditDepartment, type Playbook } from "@/server/playbooks";
import DepartmentView, { type TeamMember } from "@/components/DepartmentView";
import type { Editor } from "@/components/department/EditorsPanel";
import type { Faq } from "@/components/help/FaqList";

export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return DEPARTMENTS.map(d => ({ id: d.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const { t } = await getDict();
  return { title: departmentById(id) ? `${deptName(t, id)} · GMX Group Intranet` : "GMX Group Intranet" };
}

type Pos = { id: string; title: string; team: string | null; sort: number; people: { id: string; full_name: string; photo_url: string | null; active: boolean; user_id: string | null } | null };
type EditorRow = { person_id: string; can_choose: boolean };

export default async function DepartmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const dept = departmentById(id);
  if (!dept) notFound();
  const supabase = await getSupabaseServer();
  if (!supabase) notFound();
  const user = (await supabase.auth.getUser()).data.user;
  const [{ links, owners }, faqs, playbooks, positions, names, canEdit, editorRows, canChoose] = await Promise.all([
    loadLinks(supabase, id),
    supabase.from("faqs").select("id, department_id, question, answer, language, sort").eq("department_id", id),
    selectPlaybooks(cols => supabase.from("playbooks").select(cols).eq("department_id", id).order("updated_at", { ascending: false })),
    supabase.from("positions").select("id, title, team, sort, people(id, full_name, photo_url, active, user_id)").eq("department_id", id).order("sort"),
    supabase.from("people").select("id, full_name, active").order("full_name"),
    canEditDepartment(supabase, id, isAdminUser(user)),
    // Page editors (0044); before that migration both come back empty / false.
    supabase.from("department_editors").select("person_id, can_choose").eq("department_id", id),
    supabase.rpc("can_choose_editors", { dept: id }),
  ]);
  const everyone = (names.data as { id: string; full_name: string; active: boolean }[] | null) ?? [];
  const nameOf = new Map(everyone.map(p => [p.id, p.full_name]));
  const editors: Editor[] = ((editorRows.data as EditorRow[] | null) ?? [])
    .filter(e => nameOf.has(e.person_id))
    .map(e => ({ personId: e.person_id, name: nameOf.get(e.person_id)!, canChoose: e.can_choose }))
    .sort((a, b) => Number(b.canChoose) - Number(a.canChoose) || a.name.localeCompare(b.name));

  // One row per person (someone can hold several positions in the same department).
  const team: TeamMember[] = [];
  for (const p of (positions.data as unknown as Pos[] | null) ?? []) {
    if (!p.people || !p.people.active) continue;
    const existing = team.find(m => m.personId === p.people!.id);
    if (existing) existing.titles.push(p.title);
    else team.push({ personId: p.people.id, name: p.people.full_name, photo: p.people.photo_url, titles: [p.title], team: p.team, signedIn: !!p.people.user_id });
  }

  return (
    <DepartmentView
      id={dept.id}
      links={links}
      owners={owners}
      faqs={(faqs.data as Faq[] | null) ?? []}
      playbooks={(playbooks.data as Playbook[] | null) ?? []}
      peopleNames={Object.fromEntries(everyone.map(p => [p.id, p.full_name]))}
      team={team}
      canEdit={canEdit}
      editors={editors}
      canChooseEditors={canChoose.data === true}
      directory={everyone.filter(p => p.active).map(p => ({ id: p.id, name: p.full_name }))}
    />
  );
}
