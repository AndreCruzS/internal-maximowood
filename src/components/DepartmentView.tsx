"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppWindow, FileCode2, Network, Pencil, Plus, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";
import { useMe } from "@/components/MeProvider";
import EditorsPanel, { type Editor } from "@/components/department/EditorsPanel";
import AddToolChooser from "@/components/department/AddToolChooser";
import HtmlToolForm from "@/components/department/HtmlToolForm";
import { HTML_TOOL_BUCKET } from "@/lib/htmlTools";
import { fmt } from "@/lib/i18n/locale";
import { COMPANIES, companyColor, departmentById, toolsFor, type CompanyId, type DepartmentId, type Tool } from "@/lib/intranet";
import { useI18n } from "@/components/I18nProvider";
import { deptDescription, deptName } from "@/lib/i18n/text";
import ToolLink from "@/components/ToolLink";
import ResourceList, { LinkForm, type LinkRow } from "@/components/resources/ResourceList";
import FaqList, { type Faq } from "@/components/help/FaqList";
import PlaybookList from "@/components/playbooks/PlaybookList";
import ImportDialog from "@/components/playbooks/ImportDialog";
import type { Playbook } from "@/lib/playbooks";

export type TeamMember = { personId: string; name: string; photo: string | null; titles: string[]; team: string | null; signedIn: boolean };

function Section({ id, title, action, children }: { id: string; title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-32">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-black text-gray-900">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const initials = (n: string) => n.split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase()).join("");

/** Team-added tools (links of kind "web_app") shown as tool cards. Uploaded HTML tools open in the intranet. */
const linkTool = (l: LinkRow, department: DepartmentId): Tool => ({
  name: l.title,
  description: l.description,
  icon: l.html_path ? FileCode2 : AppWindow,
  href: l.url,
  department,
  company: (l.company_id ?? "gmx") as CompanyId,
  external: !l.url.startsWith("/"),
});

/**
 * A department, Whale-style: Tools (color-coded by brand), Playbooks & documents
 * (SOPs, policies, rules, checklists, guides + linked docs), FAQs, and the team.
 * One brand filter at the top applies to all of it; group-wide items always show.
 */
export default function DepartmentView({ id, links, owners, faqs, playbooks, peopleNames, team, canEdit, editors, canChooseEditors, directory }: {
  id: DepartmentId;
  links: LinkRow[];
  owners: Record<string, string>;
  faqs: Faq[];
  playbooks: Playbook[];
  peopleNames: Record<string, string>;
  team: TeamMember[];
  canEdit: boolean;
  editors: Editor[];
  canChooseEditors: boolean;
  directory: { id: string; name: string }[];
}) {
  const { t } = useI18n();
  const me = useMe();
  const router = useRouter();
  const canEditContent = me.canEditContent(id);
  // "choose" shows the three ways to add a tool; "link" / "html" the form for a new one; a row edits it.
  const [editingTool, setEditingTool] = useState<Partial<LinkRow> | "choose" | "link" | "html" | null>(null);
  const editingRow = typeof editingTool === "object" ? editingTool : null;
  const removeTool = async (l: LinkRow) => {
    const supabase = getSupabase();
    if (!supabase || !window.confirm(t.common.confirmDelete)) return;
    const { error } = await supabase.from("links").delete().eq("id", l.id);
    if (error) return toast.error(error.message);
    if (l.html_path) await supabase.storage.from(HTML_TOOL_BUCKET).remove([l.html_path]);
    router.refresh();
  };
  const signedIn = team.filter(m => m.signedIn).length;
  const Icon = departmentById(id)!.icon;
  const [brand, setBrand] = useState<string>("all");
  const [importing, setImporting] = useState(false);
  const forBrand = (company: string | null) => brand === "all" || !company || company === brand;

  // GMX Group tools are group-wide, so they show under every brand.
  const tools = toolsFor(id).filter(x => forBrand(x.allBrands || x.company === "gmx" ? null : x.company));
  // Tools the team added (links of kind "web_app"): their editors can change or remove them.
  const teamTools = links.filter(l => l.kind === "web_app" && forBrand(l.company_id));
  const docs = links.filter(l => l.kind !== "web_app" && forBrand(l.company_id));
  const books = playbooks.filter(p => forBrand(p.company_id));

  // Brands that actually have something on this page (plus the current choice).
  const brands = COMPANIES.filter(
    c =>
      c.id === brand ||
      toolsFor(id).some(x => !x.allBrands && x.company === c.id) ||
      links.some(l => l.company_id === c.id) ||
      playbooks.some(p => p.company_id === c.id),
  );

  const nav = [
    ["tools", t.department.tools],
    ["playbooks", t.department.playbooks],
    ["faq", t.department.faq],
    ["people", t.department.people],
  ] as const;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl" style={{ background: "rgba(0,159,103,0.1)" }}>
          <Icon className="h-6 w-6 text-[#00704a]" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-black text-gray-900">{deptName(t, id)}</h1>
          <p className="text-gray-500">{deptDescription(t, id)}</p>
        </div>
      </div>

      <EditorsPanel
        department={id}
        departmentName={deptName(t, id)}
        editors={editors}
        canChoose={canChooseEditors}
        directory={directory}
        teamIds={team.map(m => m.personId)}
      />

      <div className="sticky top-16 z-20 -mx-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-gray-200 bg-[#F7F8F7]/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6">
        <nav aria-label={t.department.jump} className="flex gap-4 text-sm font-bold text-gray-500">
          {nav.map(([anchor, label]) => (
            <a key={anchor} href={`#${anchor}`} className="hover:text-[#00704a]">{label}</a>
          ))}
        </nav>
        {brands.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t.department.brandFilter}>
            <button
              type="button"
              onClick={() => setBrand("all")}
              aria-pressed={brand === "all"}
              className={`rounded-full border px-3 py-1 text-xs font-bold ${brand === "all" ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300 bg-white text-gray-600"}`}
            >
              {t.department.allBrands}
            </button>
            {brands.map(c => {
              const on = brand === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setBrand(on ? "all" : c.id)}
                  aria-pressed={on}
                  className="flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold"
                  style={on ? { background: c.color, borderColor: c.color, color: c.onColor } : { borderColor: `${c.color}99`, color: c.ink, background: "#fff" }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: on ? c.onColor : c.color }} /> {c.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <Section
        id="tools"
        title={t.department.tools}
        action={canEditContent && editingTool === null && (
          <button type="button" onClick={() => setEditingTool("choose")} className="flex h-9 items-center gap-1.5 rounded-lg bg-[#009f67] px-4 text-sm font-bold text-white">
            <Plus className="h-4 w-4" /> {t.department.addTool}
          </button>
        )}
      >
        {editingTool !== null && (
          <div className="mb-4">
            {editingTool === "choose" ? (
              <AddToolChooser department={id} departmentName={deptName(t, id)} onChoose={setEditingTool} onClose={() => setEditingTool(null)} />
            ) : editingTool === "html" || editingRow?.html_path ? (
              <HtmlToolForm link={editingRow} department={id} onDone={() => setEditingTool(null)} />
            ) : (
              <LinkForm link={editingRow} defaultDept={id} defaultKind="web_app" onDone={() => setEditingTool(null)} />
            )}
          </div>
        )}
        {tools.length === 0 && teamTools.length === 0 ? (
          <p className="rounded-xl border border-dashed border-gray-300 bg-white px-5 py-6 text-sm text-gray-500">{t.department.noTools}</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {tools.map(tool => <ToolLink key={tool.href} tool={tool} variant="card" />)}
            {teamTools.map(l => (
              <div key={l.id} className="relative">
                <ToolLink tool={linkTool(l, id)} variant="card" />
                {me.canEditContent(l.department_id) && (
                  <span className="absolute bottom-3 right-3 flex gap-0.5 rounded-lg bg-white/90">
                    <button type="button" onClick={() => setEditingTool(l)} aria-label={t.common.edit} className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><Pencil className="h-4 w-4" /></button>
                    <button type="button" onClick={() => removeTool(l)} aria-label={t.common.delete} className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section
        id="playbooks"
        title={t.department.playbooks}
        action={canEdit && (
          <div className="flex gap-2">
            <button type="button" onClick={() => setImporting(true)} className="flex h-9 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 text-sm font-bold text-gray-700 hover:border-[#009f67] hover:text-[#00704a]">
              {t.playbooks.importDoc.button}
            </button>
            <Link href={`/playbooks/new?dept=${id}`} className="flex h-9 items-center gap-1.5 rounded-lg bg-[#009f67] px-4 text-sm font-bold text-white">
              + {t.playbooks.newPlaybook}
            </Link>
          </div>
        )}
      >
        <PlaybookList playbooks={books} peopleNames={peopleNames} canEdit={canEdit} department={id}>
          <ResourceList links={docs} owners={owners} department={id} compact canAssign={canEdit} />
        </PlaybookList>
      </Section>

      {importing && <ImportDialog department={id} onClose={() => setImporting(false)} />}

      <Section id="faq" title={t.department.faq}>
        <FaqList faqs={faqs} department={id} />
      </Section>

      <Section
        id="people"
        title={t.department.people}
        action={
          <span className="flex flex-wrap items-center gap-4">
            {team.length > 0 && (
              <span className={`text-sm font-bold ${signedIn === team.length ? "text-[#00704a]" : "text-amber-700"}`}>
                {fmt(t.department.signedIn, { n: signedIn, total: team.length })}
              </span>
            )}
            <Link href={`/people?dept=${id}`} className="flex items-center gap-1.5 text-sm font-bold text-[#00704a] hover:underline">
              <Network className="h-4 w-4" /> {t.department.openOrgChart}
            </Link>
          </span>
        }
      >
        {team.length === 0 ? (
          <p className="flex items-center gap-2 rounded-xl border border-dashed border-gray-300 bg-white px-4 py-5 text-sm text-gray-500"><Users className="h-4 w-4" /> {t.department.noPeople}</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {team.map(p => (
              <li key={p.personId}>
                <Link href={`/people?person=${p.personId}`} className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm transition-all hover:border-[#009f67] hover:shadow-md">
                  {p.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.photo} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-black text-white" style={{ background: companyColor(null) }}>{initials(p.name)}</span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-gray-900">{p.name}</span>
                    <span className="block truncate text-xs text-gray-500">{p.titles.join(" · ")}{p.team ? ` · ${p.team}` : ""}</span>
                    {!p.signedIn && <span className="mt-0.5 block text-[11px] font-bold text-amber-700">{t.people.notSignedIn}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
