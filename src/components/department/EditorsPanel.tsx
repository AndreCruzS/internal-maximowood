"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PenLine, Search, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";
import { useI18n } from "@/components/I18nProvider";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmt } from "@/lib/i18n/locale";

export type Editor = { personId: string; name: string; canChoose: boolean };

/**
 * Who edits a department page: people on the department, chosen to add tools, documents and FAQs (0044).
 * Admins, partners and C-levels, and the department's directors choose them (0047; the database checks both).
 */
export default function EditorsPanel({ department, departmentName, editors, canChoose, directory, teamIds }: {
  department: string;
  departmentName: string;
  editors: Editor[];
  canChoose: boolean;
  /** Everyone active in the people directory. */
  directory: { id: string; name: string }[];
  /** People on this department's team: the only ones who can be its editors. */
  teamIds: string[];
}) {
  const { t } = useI18n();
  const d = t.department;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

  const chosen = useMemo(() => new Set(editors.map(e => e.personId)), [editors]);
  const candidates = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const team = new Set(teamIds);
    return directory
      .filter(p => team.has(p.id) && !chosen.has(p.id) && terms.every(term => p.name.toLowerCase().includes(term)))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 8);
  }, [directory, chosen, q, teamIds]);

  if (!canChoose && editors.length === 0) return null;

  const run = async (op: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    const { error } = await op();
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t.common.saved);
    router.refresh();
  };
  const table = () => getSupabase()!.from("department_editors");
  const add = (personId: string) => run(() => table().insert({ department_id: department, person_id: personId }));
  const remove = (e: Editor) => run(() => table().delete().eq("department_id", department).eq("person_id", e.personId));

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm">
      <PenLine className="h-4 w-4 text-[#00704a]" />
      <span className="font-bold text-gray-700">{d.editors}</span>
      {editors.length === 0 ? (
        <span className="text-gray-500">{d.noEditors}</span>
      ) : (
        editors.map(e => (
          <span key={e.personId} className="rounded-full bg-[#e6f6f0] px-2.5 py-0.5 text-xs font-bold text-[#00704a]">{e.name}</span>
        ))
      )}
      {canChoose && (
        <button type="button" onClick={() => setOpen(true)} className="ml-auto flex h-8 items-center gap-1.5 rounded-lg border border-gray-300 px-3 text-xs font-bold text-gray-700 hover:border-[#009f67] hover:text-[#00704a]">
          <UserPlus className="h-3.5 w-3.5" /> {d.chooseEditors}
        </button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{fmt(d.editorsTitle, { dept: departmentName })}</DialogTitle>
            <DialogDescription>{d.editorsIntro}</DialogDescription>
          </DialogHeader>

          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
            {editors.length === 0 && <li className="px-3 py-3 text-sm text-gray-500">{d.noEditors}</li>}
            {editors.map(e => (
              <li key={e.personId} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-bold text-gray-900">{e.name}</span>
                <button type="button" disabled={busy} onClick={() => remove(e)} aria-label={fmt(d.removeEditor, { name: e.name })} className="rounded p-1 text-gray-300 hover:bg-red-50 hover:text-red-600">
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>

          <div>
            <label htmlFor="editor-search" className="mb-1 block text-xs font-bold text-gray-500">{d.addEditor}</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input id="editor-search" value={q} onChange={e => setQ(e.target.value)} placeholder={d.searchPeople} className="h-9 w-full rounded-lg border border-gray-300 bg-white pl-8 pr-2.5 text-sm outline-none focus:border-[#009f67]" />
            </div>
            <ul className="mt-2 space-y-1">
              {candidates.length === 0 && <li className="px-2.5 py-1.5 text-sm text-gray-500">{teamIds.length ? d.noMatch : d.noTeam}</li>}
              {candidates.map(p => (
                <li key={p.id}>
                  <button type="button" disabled={busy} onClick={() => add(p.id)} className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-[#f7fcfa] disabled:opacity-50">
                    <span className="truncate">{p.name}</span>
                    <span className="text-xs font-bold text-[#00704a]">+ {d.add}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
