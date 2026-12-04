"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileCode2, Upload } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";
import { useI18n } from "@/components/I18nProvider";
import { useMe } from "@/components/MeProvider";
import { COMPANIES } from "@/lib/intranet";
import { fmt } from "@/lib/i18n/locale";
import { HTML_TOOL_BUCKET, MAX_HTML_TOOL_BYTES, htmlToolPath, htmlToolUrl, localReferences, looksLikeHtml } from "@/lib/htmlTools";
import type { LinkRow } from "@/components/resources/ResourceList";

const field = "h-9 w-full rounded-lg border border-gray-300 bg-white px-2.5 text-sm outline-none focus:border-[#009f67]";
const label = "mb-1 block text-xs font-bold text-gray-500";

/** Add or edit an uploaded HTML tool (a link of kind web_app with html_path). Its department stays fixed: the file lives in that department's folder. */
export default function HtmlToolForm({ link, department, onDone }: { link: (Partial<LinkRow> & { html_path?: string | null }) | null; department: string; onDone: () => void }) {
  const { t } = useI18n();
  const s = t.addTool;
  const me = useMe();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [d, setD] = useState({
    title: link?.title ?? "", description: link?.description ?? "", company_id: link?.company_id ?? "", visibility: link?.visibility ?? "everyone",
  });
  const set = (p: Partial<typeof d>) => setD(x => ({ ...x, ...p }));

  const pick = async (f: File) => {
    if (f.size > MAX_HTML_TOOL_BYTES) return toast.error(s.tooBig);
    const text = await f.text();
    if (!looksLikeHtml(text)) return toast.error(s.notHtml);
    const refs = localReferences(text);
    if (refs.length) toast.warning(fmt(s.localRefs, { files: refs.join(", ") }), { duration: 10000 });
    setFile(f);
    if (!d.title.trim()) {
      const named = /<title>([^<]{1,80})<\/title>/i.exec(text)?.[1]?.trim();
      set({ title: named || f.name.replace(/\.html?$/i, "") });
    }
  };

  const save = async () => {
    const supabase = getSupabase();
    if (!supabase) return;
    if (!d.title.trim()) return toast.error(s.needTitle);
    if (!link?.id && !file) return toast.error(s.needFile);
    setBusy(true);
    const id = link?.id ?? crypto.randomUUID();
    const path = link?.html_path ?? htmlToolPath(department, id);
    if (file) {
      const up = await supabase.storage.from(HTML_TOOL_BUCKET).upload(path, file, { contentType: "text/html", upsert: !!link?.id });
      if (up.error) { setBusy(false); return toast.error(up.error.message); }
    }
    const row = {
      title: d.title.trim(), description: d.description.trim(), company_id: d.company_id || null,
      visibility: d.visibility, kind: "web_app", department_id: department,
    };
    const { error } = link?.id
      ? await supabase.from("links").update(row).eq("id", link.id)
      : await supabase.from("links").insert({
          ...row, id, url: htmlToolUrl(department, id), html_path: path, owner_id: me.userId, reviewed_at: new Date().toISOString().slice(0, 10),
        });
    if (error && !link?.id) await supabase.storage.from(HTML_TOOL_BUCKET).remove([path]);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(link?.id ? t.common.saved : s.uploaded);
    onDone();
    router.refresh();
  };

  return (
    <div className="grid gap-3 rounded-xl border border-[#9fdcc5] bg-[#f7fcfa] p-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="sm:col-span-2 lg:col-span-3">
        <label className={label}>{link?.id ? s.replaceFile : s.file}</label>
        <input ref={input} type="file" accept=".html,.htm,text/html" className="hidden"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pick(f); }} />
        <button type="button" onClick={() => input.current?.click()} disabled={busy}
          className="flex w-full items-center gap-3 rounded-lg border-2 border-dashed border-gray-300 bg-white px-4 py-3 text-left text-sm font-bold text-gray-600 hover:border-[#009f67] hover:text-[#00704a]">
          {file ? <FileCode2 className="h-5 w-5 shrink-0 text-[#00704a]" /> : <Upload className="h-5 w-5 shrink-0" />}
          <span className="min-w-0 truncate">{file ? file.name : s.chooseFile}</span>
        </button>
        <p className="mt-1 text-xs text-gray-500">{s.fileHint} {s.saves}</p>
      </div>
      <div className="sm:col-span-2 lg:col-span-1"><label className={label}>{t.resources.formTitle}</label><input value={d.title} onChange={e => set({ title: e.target.value })} className={field} /></div>
      <div className="sm:col-span-2"><label className={label}>{t.resources.description}</label><input value={d.description} onChange={e => set({ description: e.target.value })} className={field} /></div>
      <div><label className={label}>{t.resources.company}</label>
        <select value={d.company_id} onChange={e => set({ company_id: e.target.value })} className={field}><option value="">{t.resources.allCompanies}</option>{COMPANIES.filter(c => c.id !== "gmx").map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <div><label className={label}>{t.resources.visibility}</label>
        <select value={d.visibility} onChange={e => set({ visibility: e.target.value as LinkRow["visibility"] })} className={field}>
          <option value="everyone">{t.resources.everyone}</option><option value="department">{t.resources.departmentOnly}</option></select></div>
      <div className="flex items-end justify-end gap-2">
        <button type="button" onClick={onDone} disabled={busy} className="h-9 rounded-lg border border-gray-300 px-3 text-sm font-bold text-gray-700">{t.common.cancel}</button>
        <button type="button" onClick={save} disabled={busy} className="h-9 rounded-lg bg-[#009f67] px-4 text-sm font-bold text-white disabled:opacity-50">{busy ? s.saving : t.common.save}</button>
      </div>
    </div>
  );
}
