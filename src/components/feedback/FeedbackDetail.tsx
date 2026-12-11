"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Paperclip, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";
import { useI18n } from "@/components/I18nProvider";
import { fmt } from "@/lib/i18n/locale";
import { sendJson } from "@/lib/api";
import { FEEDBACK_BUCKET, FEEDBACK_STATUSES, isPicture, type Feedback, type FeedbackFile, type FeedbackStatus } from "@/lib/feedback";
import { KindLabel, StatusBadge } from "@/components/feedback/Badges";

/** One report: what was sent, its screenshots, the team's reply, and (for intranet admins) status and reply. */
export default function FeedbackDetail({ feedback: f, files, submitterName, isAdmin, isSubmitter }: {
  feedback: Feedback;
  files: FeedbackFile[];
  submitterName: string | null;
  isAdmin: boolean;
  isSubmitter: boolean;
}) {
  const { t, tag } = useI18n();
  const s = t.feedback;
  const router = useRouter();
  const pictures = files.filter(x => isPicture(x.content_type));
  const others = files.filter(x => !isPicture(x.content_type));

  const withdraw = async () => {
    const supabase = getSupabase();
    if (!supabase || !window.confirm(s.withdrawConfirm)) return;
    if (files.length) await supabase.storage.from(FEEDBACK_BUCKET).remove(files.map(x => x.path));
    const { error } = await supabase.from("feedback").delete().eq("id", f.id);
    if (error) return toast.error(error.message);
    router.push("/feedback");
    router.refresh();
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/feedback" className="flex items-center gap-1.5 text-sm font-bold text-[#00704a] hover:underline"><ArrowLeft className="h-4 w-4" /> {s.title}</Link>

      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-black text-gray-900">{f.title}</h1>
            <StatusBadge status={f.status} />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-gray-500">
            <KindLabel kind={f.kind} />
            <span>{fmt(s.sentBy, { name: submitterName ?? "—", date: new Date(f.created_at).toLocaleDateString(tag, { month: "short", day: "numeric", year: "numeric" }) })}</span>
          </p>
        </div>
        {isSubmitter && f.status === "new" && (
          <button type="button" onClick={withdraw} className="flex h-9 items-center gap-1.5 rounded-lg border border-gray-300 px-3 text-sm font-bold text-gray-600 hover:border-red-300 hover:text-red-600"><Trash2 className="h-4 w-4" /> {s.withdraw}</button>
        )}
      </div>

      {f.admin_note && (
        <div className="rounded-xl border border-[#9fdcc5] bg-[#f7fcfa] p-4 text-sm text-gray-800">
          <p className="font-bold">{s.noteFromTeam}</p>
          <p className="mt-1 whitespace-pre-line">{f.admin_note}</p>
        </div>
      )}

      {isAdmin && <AdminPanel feedback={f} />}

      <section className="rounded-xl border border-gray-200 bg-white shadow-sm">
        <dl className="divide-y divide-gray-100">
          {f.details && (
            <div className="px-5 py-4">
              <dt className="sr-only">{s.fields.details}</dt>
              <dd className="whitespace-pre-line break-words text-sm text-gray-900">{f.details}</dd>
            </div>
          )}
          {f.page && (
            <div className="grid gap-1 px-5 py-3 sm:grid-cols-[10rem_1fr]">
              <dt className="text-sm font-bold text-gray-500">{s.fields.page}</dt>
              <dd><Link href={f.page} className="inline-flex items-center gap-1 break-all text-sm font-bold text-[#00704a] hover:underline">{f.page} <ArrowUpRight className="h-3.5 w-3.5" /></Link></dd>
            </div>
          )}
          {isAdmin && f.user_agent && (
            <div className="grid gap-1 px-5 py-3 sm:grid-cols-[10rem_1fr]">
              <dt className="text-sm font-bold text-gray-500">{s.browser}</dt>
              <dd className="break-words font-mono text-xs text-gray-600">{f.user_agent}</dd>
            </div>
          )}
          {others.length > 0 && (
            <div className="grid gap-1 px-5 py-3 sm:grid-cols-[10rem_1fr]">
              <dt className="text-sm font-bold text-gray-500">{s.files}</dt>
              <dd>
                <ul className="space-y-1">
                  {others.map(x => (
                    <li key={x.id}><a href={`/api/feedback/files/${x.id}`} className="inline-flex items-center gap-1.5 text-sm font-bold text-[#00704a] hover:underline"><Paperclip className="h-4 w-4" /> {x.file_name}</a></li>
                  ))}
                </ul>
              </dd>
            </div>
          )}
        </dl>
        {pictures.length > 0 && (
          <div className="grid gap-3 border-t border-gray-100 p-5 sm:grid-cols-2">
            {pictures.map(x => (
              <a key={x.id} href={`/api/feedback/files/${x.id}`} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-gray-200 hover:border-[#009f67]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/feedback/files/${x.id}`} alt={x.file_name} className="max-h-80 w-full bg-gray-50 object-contain" />
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function AdminPanel({ feedback: f }: { feedback: Feedback }) {
  const { t } = useI18n();
  const s = t.feedback.admin;
  const router = useRouter();
  const [status, setStatus] = useState<FeedbackStatus>(f.status);
  const [note, setNote] = useState(f.admin_note);
  const [busy, setBusy] = useState(false);
  const field = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#009f67]";

  const save = async () => {
    setBusy(true);
    try {
      await sendJson(`/api/feedback/${f.id}`, "PATCH", { status, admin_note: note });
      toast.success(s.saved);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4 rounded-xl border-2 border-[#009f67] bg-white p-5 shadow-sm">
      <h2 className="font-black text-gray-900">{s.title}</h2>
      <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <div>
          <label className="mb-1 block text-xs font-bold text-gray-500" htmlFor="fb-status">{s.status}</label>
          <select id="fb-status" value={status} onChange={e => setStatus(e.target.value as FeedbackStatus)} className={field}>
            {FEEDBACK_STATUSES.map(x => <option key={x} value={x}>{t.feedback.status[x]}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-gray-500" htmlFor="fb-note">{s.note}</label>
          <textarea id="fb-note" rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder={s.notePh} className={field} />
        </div>
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={save} disabled={busy} className="h-9 rounded-lg bg-[#009f67] px-4 text-sm font-bold text-white disabled:opacity-50">{s.save}</button>
      </div>
    </section>
  );
}
