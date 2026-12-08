"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";
import { useI18n } from "@/components/I18nProvider";
import { useMe } from "@/components/MeProvider";
import { DEPARTMENTS } from "@/lib/intranet";
import { deptName } from "@/lib/i18n/text";
import { inLanguage } from "@/lib/i18n/translations";

export type Faq = {
  id: string; department_id: string | null; question: string; answer: string; language: string | null; sort: number;
  /** The same question in other languages shares this key (migration 0053). */
  translation_key?: string | null;
  /** Written by Claude from another version (0056); rewritten when that one changes, until a person edits it. */
  auto_translated?: boolean;
};

/** One version per translated question: the reader's language, else Portuguese, English, Spanish. */
export const inMyLanguage = (faqs: Faq[], locale: string): Faq[] => inLanguage(faqs, locale);

const field = "h-9 w-full rounded-lg border border-gray-300 bg-white px-2.5 text-sm outline-none focus:border-[#009f67]";

function FaqForm({ faq, department, onDone }: { faq: Partial<Faq> | null; department?: string; onDone: () => void }) {
  const { t, locale } = useI18n();
  const me = useMe();
  const router = useRouter();
  const [d, setD] = useState({
    question: faq?.question ?? "", answer: faq?.answer ?? "", language: faq?.language ?? locale,
    department_id: faq?.department_id ?? department ?? (me.contentAdmin ? "" : (me.canManage(me.homeDepartment) ? me.homeDepartment : me.editorOf[0] ?? me.homeDepartment) ?? ""),
  });
  const depts = me.contentAdmin ? DEPARTMENTS : DEPARTMENTS.filter(x => me.canEditContent(x.id));
  const save = async () => {
    const supabase = getSupabase();
    if (!supabase || !d.question.trim()) return;
    const row = { question: d.question.trim(), answer: d.answer.trim(), language: d.language || null, department_id: d.department_id || (me.contentAdmin ? null : me.homeDepartment) };
    const { data: saved, error } = faq?.id
      ? await supabase.from("faqs").update(row).eq("id", faq.id).select("id").single()
      : await supabase.from("faqs").insert(row).select("id").single();
    if (error || !saved) return toast.error(error?.message ?? t.common.couldntLoad.replace("{error}", ""));
    // A question in several languages is one question: its other versions move to the same department.
    if (faq?.id && faq.translation_key) {
      const rest = await supabase.from("faqs").update({ department_id: row.department_id }).eq("translation_key", faq.translation_key).neq("id", faq.id);
      if (rest.error) return toast.error(rest.error.message);
    }
    onDone();
    router.refresh();
    // Every question in every language: Claude writes (or updates) the other versions.
    const id = toast.loading(t.faq.translating);
    try {
      const res = await fetch("/api/faqs/translate", {
        method: "POST", headers: { "content-type": "application/json" }, credentials: "include",
        body: JSON.stringify({ id: (saved as { id: string }).id }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? res.statusText);
      toast.success(t.faq.translatedAll, { id });
      router.refresh();
    } catch (e) {
      toast.warning(t.faq.translateLater.replace("{error}", e instanceof Error ? e.message : String(e)), { id, duration: 10000 });
    }
  };
  return (
    <div className="space-y-2 rounded-xl border border-[#9fdcc5] bg-[#f7fcfa] p-4">
      <input value={d.question} onChange={e => setD(x => ({ ...x, question: e.target.value }))} placeholder={t.faq.question} className={field} aria-label={t.faq.question} />
      <textarea value={d.answer} onChange={e => setD(x => ({ ...x, answer: e.target.value }))} placeholder={t.faq.answer} rows={4} className="w-full rounded-lg border border-gray-300 p-2.5 text-sm outline-none focus:border-[#009f67]" aria-label={t.faq.answer} />
      <div className="flex flex-wrap items-center gap-2">
        {!department && (
          <select value={d.department_id} onChange={e => setD(x => ({ ...x, department_id: e.target.value }))} className={`${field} w-auto`} aria-label={t.faq.department}>
            {me.contentAdmin && <option value="">{t.faq.general}</option>}
            {depts.map(x => <option key={x.id} value={x.id}>{deptName(t, x.id)}</option>)}
          </select>
        )}
        {/* No language picker: the server reads the language from the text and writes the other two. */}
        <span className="flex-1 text-xs text-gray-500">{t.faq.autoNote}</span>
        <button type="button" onClick={onDone} className="h-9 rounded-lg border border-gray-300 px-3 text-sm font-bold text-gray-700">{t.common.cancel}</button>
        <button type="button" onClick={save} className="h-9 rounded-lg bg-[#009f67] px-4 text-sm font-bold text-white">{t.common.save}</button>
      </div>
    </div>
  );
}

/** Questions & answers (accordion). On a department page pass `department`; the Help page groups all of them. */
export default function FaqList({ faqs, department, searchable }: { faqs: Faq[]; department?: string; searchable?: boolean }) {
  const { t, locale } = useI18n();
  const me = useMe();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Partial<Faq> | "new" | null>(null);

  const groups = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = inMyLanguage(faqs, locale)
      .filter(f => terms.every(term => `${f.question} ${f.answer}`.toLowerCase().includes(term)))
      .sort((a, b) => a.sort - b.sort || a.question.localeCompare(b.question));
    if (department) return [{ id: department, items: hits }];
    const keys = [null, ...DEPARTMENTS.map(d => d.id)];
    return keys.map(k => ({ id: k, items: hits.filter(f => f.department_id === k) })).filter(g => g.items.length);
  }, [faqs, q, department, locale]);

  const canAdd = department ? me.canEditContent(department) : me.contentAdmin || me.role === "leader" || (me.isAdmin && !!me.homeDepartment) || me.editorOf.length > 0;
  const remove = async (f: Faq) => {
    const supabase = getSupabase();
    if (!supabase || !window.confirm(t.common.confirmDelete)) return;
    // Deleting a translated question deletes every language version (otherwise another version shows up instead).
    const { error } = f.translation_key
      ? await supabase.from("faqs").delete().eq("translation_key", f.translation_key)
      : await supabase.from("faqs").delete().eq("id", f.id);
    if (error) toast.error(error.message);
    else router.refresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {searchable && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder={t.faq.search} className="h-9 w-72 rounded-lg border border-gray-300 bg-white pl-8 pr-2 text-sm" aria-label={t.faq.search} />
          </div>
        )}
        {canAdd && editing === null && (
          <button type="button" onClick={() => setEditing("new")} className={`flex items-center gap-1.5 text-sm font-bold text-[#00704a] hover:underline ${searchable ? "ml-auto" : ""}`}>
            <Plus className="h-4 w-4" /> {t.faq.add}
          </button>
        )}
      </div>
      {editing !== null && <FaqForm faq={editing === "new" ? null : editing} department={department} onDone={() => setEditing(null)} />}
      {groups.length === 0 || groups.every(g => !g.items.length) ? (
        <p className="rounded-xl border border-dashed border-gray-300 bg-white px-5 py-6 text-sm text-gray-500">{t.faq.empty}</p>
      ) : (
        groups.map(g => (
          <section key={g.id ?? "general"}>
            {!department && <h2 className="mb-2 text-xs font-black uppercase tracking-widest text-gray-400">{g.id ? deptName(t, g.id) : t.faq.general}</h2>}
            <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
              {g.items.map(f => (
                <li key={f.id}>
                  <div className="flex items-center">
                    <button type="button" onClick={() => setOpen(o => (o === f.id ? null : f.id))} aria-expanded={open === f.id} className="flex flex-1 items-center gap-3 px-4 py-3 text-left">
                      <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open === f.id ? "" : "-rotate-90"}`} />
                      <span className="font-bold text-gray-900">{f.question}</span>
                    </button>
                    {me.canEditContent(f.department_id) && (
                      <span className="flex pr-2">
                        <button type="button" onClick={() => setEditing(f)} aria-label={t.common.edit} className="rounded p-1 text-gray-300 hover:bg-gray-100 hover:text-gray-600"><Pencil className="h-4 w-4" /></button>
                        <button type="button" onClick={() => remove(f)} aria-label={t.common.delete} className="rounded p-1 text-gray-300 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                      </span>
                    )}
                  </div>
                  {open === f.id && (
                    <div className="px-11 pb-4">
                      <p className="whitespace-pre-line text-sm leading-6 text-gray-700">{f.answer}</p>
                      {f.auto_translated && <p className="mt-2 text-[11px] text-gray-400">{t.faq.autoTranslated}</p>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
