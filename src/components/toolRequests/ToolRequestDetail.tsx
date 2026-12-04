"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Copy, Download, FileCode2, Paperclip, Pencil, Terminal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";
import { useI18n } from "@/components/I18nProvider";
import { companyName, type CompanyId } from "@/lib/intranet";
import { fmt } from "@/lib/i18n/locale";
import { deptName } from "@/lib/i18n/text";
import { sendJson } from "@/lib/api";
import { TOOL_REQUEST_BUCKET, TOOL_REQUEST_STATUSES, type DataNeed, type ToolRequest, type ToolRequestFile, type ToolRequestStatus } from "@/lib/toolRequests";
import StatusBadge from "@/components/toolRequests/StatusBadge";

/** One request: what was asked, its files, and (for the intranet team) status, note, live link and the build brief. */
export default function ToolRequestDetail({ request: r, files, requesterName, prototype, isAdmin, isRequester }: {
  request: ToolRequest;
  files: ToolRequestFile[];
  requesterName: string | null;
  prototype: { id: string; title: string; url: string } | null;
  isAdmin: boolean;
  isRequester: boolean;
}) {
  const { t, tag } = useI18n();
  const s = t.toolRequests;
  const f = s.fields;
  const router = useRouter();
  const editable = isRequester && (r.status === "new" || r.status === "needs_info");

  const withdraw = async () => {
    const supabase = getSupabase();
    if (!supabase || !window.confirm(s.withdrawConfirm)) return;
    if (files.length) await supabase.storage.from(TOOL_REQUEST_BUCKET).remove(files.map(x => x.path));
    const { error } = await supabase.from("tool_requests").delete().eq("id", r.id);
    if (error) return toast.error(error.message);
    router.push("/tool-requests");
    router.refresh();
  };

  const answers: [string, string][] = [
    [f.problem, r.problem], [f.users, r.users], [f.frequency, r.frequency], [f.steps, r.steps],
    [f.inputs, r.inputs], [f.outputs, r.outputs],
    [f.needs, r.data_needs.map(n => s.needs[n as DataNeed] ?? n).join("\n")],
    [f.approvals, r.approvals], [f.notifications, r.notifications], [f.existing, r.existing_links], [f.success, r.success],
    [f.urgency, s.urgency[r.urgency] + (r.due_date ? ` · ${new Date(`${r.due_date}T12:00:00`).toLocaleDateString(tag, { month: "short", day: "numeric", year: "numeric" })}` : "")],
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/tool-requests" className="flex items-center gap-1.5 text-sm font-bold text-[#00704a] hover:underline"><ArrowLeft className="h-4 w-4" /> {s.title}</Link>

      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-black text-gray-900">{r.title}</h1>
            <StatusBadge status={r.status} />
          </div>
          <p className="mt-1 text-sm text-gray-500">
            {deptName(t, r.department_id)}{r.company_id ? ` · ${companyName(r.company_id as CompanyId)}` : ""} ·{" "}
            {fmt(s.requestedBy, { name: requesterName ?? "—", date: new Date(r.created_at).toLocaleDateString(tag, { month: "short", day: "numeric", year: "numeric" }) })}
          </p>
        </div>
        {editable && (
          <div className="flex gap-2">
            <Link href={`/tool-requests/${r.id}/edit`} className="flex h-9 items-center gap-1.5 rounded-lg bg-[#009f67] px-4 text-sm font-bold text-white"><Pencil className="h-4 w-4" /> {s.edit}</Link>
            {r.status === "new" && (
              <button type="button" onClick={withdraw} className="flex h-9 items-center gap-1.5 rounded-lg border border-gray-300 px-3 text-sm font-bold text-gray-600 hover:border-red-300 hover:text-red-600"><Trash2 className="h-4 w-4" /> {s.withdraw}</button>
            )}
          </div>
        )}
      </div>

      {(r.admin_note || (r.status === "live" && r.live_url)) && (
        <div className={`rounded-xl border p-4 text-sm ${r.status === "needs_info" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-[#9fdcc5] bg-[#f7fcfa] text-gray-800"}`}>
          {r.admin_note && (<><p className="font-bold">{s.noteFromTeam}</p><p className="mt-1 whitespace-pre-line">{r.admin_note}</p></>)}
          {r.status === "live" && r.live_url && (
            <a href={r.live_url} {...(r.live_url.startsWith("/") ? {} : { target: "_blank", rel: "noopener noreferrer" })} className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#009f67] px-4 py-2 font-bold text-white">
              {s.liveAt} <ArrowUpRight className="h-4 w-4" />
            </a>
          )}
        </div>
      )}

      {isAdmin && <AdminPanel request={r} />}

      <section className="rounded-xl border border-gray-200 bg-white shadow-sm">
        <h2 className="border-b border-gray-100 px-5 py-3 font-black text-gray-900">{s.answers}</h2>
        <dl className="divide-y divide-gray-100">
          {prototype && (
            <div className="grid gap-1 px-5 py-3 sm:grid-cols-[14rem_1fr]">
              <dt className="text-sm font-bold text-gray-500">{f.prototype}</dt>
              <dd><Link href={prototype.url} className="inline-flex items-center gap-1.5 text-sm font-bold text-[#00704a] hover:underline"><FileCode2 className="h-4 w-4" /> {prototype.title}</Link></dd>
            </div>
          )}
          {answers.filter(([, v]) => v.trim()).map(([k, v]) => (
            <div key={k} className="grid gap-1 px-5 py-3 sm:grid-cols-[14rem_1fr]">
              <dt className="text-sm font-bold text-gray-500">{k}</dt>
              <dd className="whitespace-pre-line break-words text-sm text-gray-900">{v}</dd>
            </div>
          ))}
          <div className="grid gap-1 px-5 py-3 sm:grid-cols-[14rem_1fr]">
            <dt className="text-sm font-bold text-gray-500">{f.files}</dt>
            <dd className="text-sm">
              {files.length === 0 ? <span className="text-gray-400">{s.noFiles}</span> : (
                <ul className="space-y-1">
                  {files.map(x => (
                    <li key={x.id}><a href={`/api/tool-requests/files/${x.id}`} className="inline-flex items-center gap-1.5 font-bold text-[#00704a] hover:underline"><Paperclip className="h-4 w-4" /> {x.file_name}</a></li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}

function AdminPanel({ request: r }: { request: ToolRequest }) {
  const { t } = useI18n();
  const s = t.toolRequests.admin;
  const router = useRouter();
  const [status, setStatus] = useState<ToolRequestStatus>(r.status);
  const [note, setNote] = useState(r.admin_note);
  const [liveUrl, setLiveUrl] = useState(r.live_url ?? "");
  const [busy, setBusy] = useState(false);
  const command = `npm run tool-request -- ${r.id}`;
  const field = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#009f67]";

  const save = async () => {
    setBusy(true);
    try {
      await sendJson(`/api/tool-requests/${r.id}`, "PATCH", { status, admin_note: note, live_url: liveUrl });
      toast.success(s.saved);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  // A promise goes to the clipboard as a ClipboardItem, so Safari still counts the click (the text arrives later).
  const copy = async (text: string | Promise<string>) => {
    try {
      if (typeof text === "string") await navigator.clipboard.writeText(text);
      else if (typeof ClipboardItem !== "undefined")
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then(x => new Blob([x], { type: "text/plain" })) })]);
      else await navigator.clipboard.writeText(await text);
      toast.success(s.copied);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };
  const brief = () => fetch(`/api/tool-requests/${r.id}/brief`).then(res => (res.ok ? res.text() : Promise.reject(new Error(res.statusText))));

  return (
    <section className="space-y-4 rounded-xl border-2 border-[#009f67] bg-white p-5 shadow-sm">
      <h2 className="font-black text-gray-900">{s.title}</h2>
      <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <div>
          <label className="mb-1 block text-xs font-bold text-gray-500" htmlFor="tr-status">{s.status}</label>
          <select id="tr-status" value={status} onChange={e => setStatus(e.target.value as ToolRequestStatus)} className={field}>
            {TOOL_REQUEST_STATUSES.map(x => <option key={x} value={x}>{t.toolRequests.status[x]}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-gray-500" htmlFor="tr-live">{s.liveUrl}</label>
          <input id="tr-live" value={liveUrl} onChange={e => setLiveUrl(e.target.value)} placeholder={s.liveUrlPh} className={field} />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-bold text-gray-500" htmlFor="tr-note">{s.note}</label>
          <textarea id="tr-note" rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder={s.notePh} className={field} />
        </div>
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={save} disabled={busy} className="h-9 rounded-lg bg-[#009f67] px-4 text-sm font-bold text-white disabled:opacity-50">{s.save}</button>
      </div>

      <div className="space-y-2 border-t border-gray-100 pt-4">
        <p className="text-sm font-bold text-gray-900">{s.brief}</p>
        <p className="text-sm text-gray-500">{s.briefHint}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => copy(brief())} className="flex h-9 items-center gap-1.5 rounded-lg border border-gray-300 px-3 text-sm font-bold text-gray-700 hover:border-[#009f67] hover:text-[#00704a]"><Copy className="h-4 w-4" /> {s.copyBrief}</button>
          <a href={`/api/tool-requests/${r.id}/brief?download=1`} className="flex h-9 items-center gap-1.5 rounded-lg border border-gray-300 px-3 text-sm font-bold text-gray-700 hover:border-[#009f67] hover:text-[#00704a]"><Download className="h-4 w-4" /> {s.downloadBrief}</a>
        </div>
        <p className="pt-2 text-sm text-gray-500">{s.pull}</p>
        <div className="flex items-center gap-2 rounded-lg bg-gray-900 px-3 py-2 font-mono text-xs text-gray-100">
          <Terminal className="h-4 w-4 shrink-0 text-gray-400" /> <span className="min-w-0 flex-1 truncate">{command}</span>
          <button type="button" onClick={() => copy(command)} aria-label={s.copyCommand} className="rounded p-1 text-gray-400 hover:bg-gray-700 hover:text-white"><Copy className="h-4 w-4" /></button>
        </div>
      </div>
    </section>
  );
}
