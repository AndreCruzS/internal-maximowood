"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileCode2, Paperclip, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";
import { useI18n } from "@/components/I18nProvider";
import { useMe } from "@/components/MeProvider";
import { COMPANIES, DEPARTMENTS } from "@/lib/intranet";
import { fmt } from "@/lib/i18n/locale";
import { deptName } from "@/lib/i18n/text";
import {
  DATA_NEEDS, MAX_REQUEST_FILE_BYTES, TOOL_REQUEST_BUCKET, URGENCIES, safeFileName,
  type ToolRequest, type ToolRequestFile, type Urgency,
} from "@/lib/toolRequests";

const field = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#009f67]";
const label = "mb-1 block text-sm font-bold text-gray-800";

type Draft = Pick<ToolRequest, "title" | "department_id" | "company_id" | "problem" | "users" | "frequency" | "steps" | "inputs" | "outputs" | "data_needs" | "approvals" | "notifications" | "existing_links" | "success" | "urgency" | "due_date" | "prototype_link_id">;
const TEXT_FIELDS = ["title", "problem", "users", "frequency", "steps", "inputs", "outputs", "approvals", "notifications", "existing_links", "success"] as const;

/**
 * The guided request: the questions we'd otherwise ask in a meeting, with examples. Sends the request,
 * uploads its files, then emails the intranet team.
 */
export default function ToolRequestForm({ request, files = [], department, prototype }: {
  /** Editing a request that's new or was sent back. */
  request?: ToolRequest;
  files?: ToolRequestFile[];
  department: string | null;
  /** The uploaded HTML tool it starts from (?from=). */
  prototype: { id: string; title: string } | null;
}) {
  const { t } = useI18n();
  const s = t.toolRequests;
  const f = s.fields;
  const me = useMe();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [d, setD] = useState<Draft>({
    title: request?.title ?? "", department_id: request?.department_id ?? department ?? me.homeDepartment ?? "", company_id: request?.company_id ?? null,
    problem: request?.problem ?? "", users: request?.users ?? "", frequency: request?.frequency ?? "", steps: request?.steps ?? "",
    inputs: request?.inputs ?? "", outputs: request?.outputs ?? "", data_needs: request?.data_needs ?? [], approvals: request?.approvals ?? "",
    notifications: request?.notifications ?? "", existing_links: request?.existing_links ?? "", success: request?.success ?? "",
    urgency: request?.urgency ?? "normal", due_date: request?.due_date ?? null, prototype_link_id: request?.prototype_link_id ?? prototype?.id ?? null,
  });
  const set = (p: Partial<Draft>) => setD(x => ({ ...x, ...p }));
  const toggleNeed = (n: string) => set({ data_needs: d.data_needs.includes(n) ? d.data_needs.filter(x => x !== n) : [...d.data_needs, n] });

  const addFiles = (list: FileList | null) => {
    const ok = [...(list ?? [])].filter(file => {
      if (file.size <= MAX_REQUEST_FILE_BYTES) return true;
      toast.error(fmt(s.fileTooBig, { name: file.name }));
      return false;
    });
    setNewFiles(x => [...x, ...ok]);
  };

  const submit = async () => {
    const supabase = getSupabase();
    if (!supabase) return;
    if (!d.title.trim() || !d.problem.trim() || !d.steps.trim() || !d.department_id) return toast.error(s.required);
    setBusy(s.sending);
    const row = {
      ...d,
      ...Object.fromEntries(TEXT_FIELDS.map(k => [k, d[k].trim()])),
      company_id: d.company_id || null,
      due_date: d.due_date || null,
      status: "new" as const,
    };
    let id = request?.id;
    if (id) {
      const { error } = await supabase.from("tool_requests").update(row).eq("id", id);
      if (error) { setBusy(null); return toast.error(error.message); }
    } else {
      const { data, error } = await supabase.from("tool_requests").insert({ ...row, requester_person_id: me.personId }).select("id").single();
      if (error || !data) { setBusy(null); return toast.error(error?.message ?? "…"); }
      id = (data as { id: string }).id;
    }

    for (const fileId of removed) {
      const file = files.find(x => x.id === fileId);
      if (!file) continue;
      await supabase.from("tool_request_files").delete().eq("id", fileId);
      await supabase.storage.from(TOOL_REQUEST_BUCKET).remove([file.path]);
    }
    for (const file of newFiles) {
      setBusy(`${s.sending} ${file.name}`);
      const path = `${id}/${crypto.randomUUID().slice(0, 8)}-${safeFileName(file.name)}`;
      const up = await supabase.storage.from(TOOL_REQUEST_BUCKET).upload(path, file, { contentType: file.type || "application/octet-stream" });
      const saved = up.error ? up : await supabase.from("tool_request_files").insert({ request_id: id, path, file_name: file.name, size: file.size, content_type: file.type });
      if (saved.error) toast.error(fmt(s.uploadFailed, { name: file.name, error: saved.error.message }));
    }

    await fetch(`/api/tool-requests/${id}/notify`, { method: "POST" }).catch(() => null);
    setBusy(null);
    toast.success(s.sent);
    router.push(`/tool-requests/${id}`);
    router.refresh();
  };

  const area = (key: (typeof TEXT_FIELDS)[number], title: string, placeholder: string, rows = 3, required = false) => (
    <div>
      <label className={label} htmlFor={`tr-${key}`}>{title}{required && <span className="text-red-600"> *</span>}</label>
      <textarea id={`tr-${key}`} rows={rows} value={d[key]} onChange={e => set({ [key]: e.target.value } as Partial<Draft>)} placeholder={placeholder} className={field} />
    </div>
  );
  const keptFiles = files.filter(x => !removed.includes(x.id));
  const step = "space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm";
  const stepTitle = "text-xs font-black uppercase tracking-wider text-[#00704a]";

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-black text-gray-900">{request ? s.editTitle : s.newTitle}</h1>
        <p className="mt-1 text-gray-500">{s.newIntro}</p>
      </div>

      {request?.status === "needs_info" && request.admin_note && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-bold">{s.noteFromTeam}</p>
          <p className="mt-1 whitespace-pre-line">{request.admin_note}</p>
        </div>
      )}

      <section className={step}>
        <p className={stepTitle}>1 · {s.steps.what}</p>
        <div>
          <label className={label} htmlFor="tr-title">{f.title}<span className="text-red-600"> *</span></label>
          <input id="tr-title" value={d.title} onChange={e => set({ title: e.target.value })} placeholder={f.titlePh} className={field} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="tr-dept">{f.department}<span className="text-red-600"> *</span></label>
            <select id="tr-dept" value={d.department_id} onChange={e => set({ department_id: e.target.value })} className={field}>
              <option value="" disabled>—</option>
              {DEPARTMENTS.map(x => <option key={x.id} value={x.id}>{deptName(t, x.id)}</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="tr-brand">{f.brand}</label>
            <select id="tr-brand" value={d.company_id ?? ""} onChange={e => set({ company_id: e.target.value || null })} className={field}>
              <option value="">{t.resources.allCompanies}</option>
              {COMPANIES.filter(c => c.id !== "gmx").map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        </div>
        {d.prototype_link_id && prototype && (
          <p className="flex items-center gap-2 rounded-lg bg-[#e6f6f0] px-3 py-2 text-sm text-[#00704a]">
            <FileCode2 className="h-4 w-4 shrink-0" /> <span className="font-bold">{f.prototype}:</span> {prototype.title}
            <button type="button" onClick={() => set({ prototype_link_id: null })} aria-label={t.common.delete} className="ml-auto rounded p-0.5 hover:bg-white"><X className="h-4 w-4" /></button>
          </p>
        )}
        {area("problem", f.problem, f.problemPh, 3, true)}
        <div className="grid gap-4 sm:grid-cols-2">
          {area("users", f.users, f.usersPh, 2)}
          {area("frequency", f.frequency, f.frequencyPh, 2)}
        </div>
      </section>

      <section className={step}>
        <p className={stepTitle}>2 · {s.steps.how}</p>
        {area("steps", f.steps, f.stepsPh, 5, true)}
        <div className="grid gap-4 sm:grid-cols-2">
          {area("inputs", f.inputs, f.inputsPh, 3)}
          {area("outputs", f.outputs, f.outputsPh, 3)}
        </div>
      </section>

      <section className={step}>
        <p className={stepTitle}>3 · {s.steps.needs}</p>
        <div>
          <p className={label}>{f.needs}</p>
          <p className="mb-2 text-xs text-gray-500">{f.needsHint}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {DATA_NEEDS.map(n => (
              <label key={n} className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${d.data_needs.includes(n) ? "border-[#009f67] bg-[#f7fcfa]" : "border-gray-200"}`}>
                <input type="checkbox" checked={d.data_needs.includes(n)} onChange={() => toggleNeed(n)} className="mt-0.5 accent-[#009f67]" />
                <span>{s.needs[n]}</span>
              </label>
            ))}
          </div>
          {d.data_needs.length === 0 && (
            <p className="mt-3 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-sm text-blue-900">
              {s.noNeeds}{" "}
              {d.department_id && <Link href={`/departments/${d.department_id}#tools`} className="font-bold underline">{s.uploadInstead}</Link>}
            </p>
          )}
        </div>
        {d.data_needs.includes("approvals") && area("approvals", f.approvals, f.approvalsPh, 2)}
        {(d.data_needs.includes("emails") || d.data_needs.includes("approvals")) && area("notifications", f.notifications, f.notificationsPh, 2)}
      </section>

      <section className={step}>
        <p className={stepTitle}>4 · {s.steps.examples}</p>
        {area("existing_links", f.existing, f.existingPh, 3)}
        <div>
          <p className={label}>{f.files}</p>
          <p className="mb-2 text-xs text-gray-500">{f.filesHint}</p>
          <input ref={input} type="file" multiple className="hidden" onChange={e => { addFiles(e.target.files); e.target.value = ""; }} />
          {(keptFiles.length > 0 || newFiles.length > 0) && (
            <ul className="mb-2 divide-y divide-gray-100 rounded-lg border border-gray-200">
              {keptFiles.map(x => (
                <li key={x.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <Paperclip className="h-4 w-4 shrink-0 text-gray-400" /> <span className="min-w-0 flex-1 truncate">{x.file_name}</span>
                  <button type="button" onClick={() => setRemoved(r => [...r, x.id])} aria-label={t.common.delete} className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
              {newFiles.map((x, i) => (
                <li key={`${x.name}-${i}`} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <Paperclip className="h-4 w-4 shrink-0 text-[#00704a]" /> <span className="min-w-0 flex-1 truncate">{x.name}</span>
                  <button type="button" onClick={() => setNewFiles(list => list.filter((_, j) => j !== i))} aria-label={t.common.delete} className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" onClick={() => input.current?.click()} className="flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-bold text-gray-700 hover:border-[#009f67] hover:text-[#00704a]">
            <Paperclip className="h-4 w-4" /> {f.addFiles}
          </button>
        </div>
        {area("success", f.success, f.successPh, 2)}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="tr-urgency">{f.urgency}</label>
            <select id="tr-urgency" value={d.urgency} onChange={e => set({ urgency: e.target.value as Urgency })} className={field}>
              {URGENCIES.map(u => <option key={u} value={u}>{s.urgency[u]}</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="tr-due">{f.due}</label>
            <input id="tr-due" type="date" value={d.due_date ?? ""} min={new Date().toISOString().slice(0, 10)} onChange={e => set({ due_date: e.target.value || null })} className={field} />
          </div>
        </div>
      </section>

      <div className="flex items-center justify-end gap-2">
        {busy && <span className="mr-auto truncate text-sm text-gray-500">{busy}</span>}
        <button type="button" onClick={() => router.back()} disabled={!!busy} className="h-10 rounded-lg border border-gray-300 px-4 text-sm font-bold text-gray-700">{t.common.cancel}</button>
        <button type="button" onClick={submit} disabled={!!busy} className="h-10 rounded-lg bg-[#009f67] px-5 text-sm font-bold text-white disabled:opacity-50">{request ? s.resubmit : s.submit}</button>
      </div>
    </div>
  );
}
