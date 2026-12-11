"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Paperclip, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";
import { useI18n } from "@/components/I18nProvider";
import { useMe } from "@/components/MeProvider";
import { KIND_ICON } from "@/components/feedback/Badges";
import { fmt } from "@/lib/i18n/locale";
import { safeFileName } from "@/lib/toolRequests";
import {
  FEEDBACK_BUCKET, FEEDBACK_KINDS, MAX_FEEDBACK_FILES, MAX_FEEDBACK_FILE_BYTES, feedbackPage, isPicture,
  type FeedbackKind,
} from "@/lib/feedback";

const field = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#009f67]";
const label = "mb-1 block text-sm font-bold text-gray-800";

/** A file waiting to be sent, with a preview for screenshots. */
type Pending = { file: File; preview: string | null };

/**
 * Send feedback: what kind, a short title, what happened (or the idea), the page it's about and screenshots
 * (pick, drop or paste them). Sends the report, uploads its files, then emails the intranet team.
 */
export default function FeedbackForm({ page, kind: initialKind }: { page: string; kind: FeedbackKind | null }) {
  const { t } = useI18n();
  const s = t.feedback;
  const me = useMe();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<FeedbackKind | null>(initialKind);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [where, setWhere] = useState(page);
  const [files, setFiles] = useState<Pending[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  // Free the screenshot previews when the form goes away.
  const previews = useRef<string[]>([]);
  useEffect(() => () => previews.current.forEach(URL.revokeObjectURL), []);

  const addFiles = (list: Iterable<File>) => {
    const next: Pending[] = [];
    for (const file of list) {
      if (file.size > MAX_FEEDBACK_FILE_BYTES) { toast.error(fmt(s.fileTooBig, { name: file.name })); continue; }
      const preview = isPicture(file.type) ? URL.createObjectURL(file) : null;
      if (preview) previews.current.push(preview);
      next.push({ file, preview });
    }
    setFiles(x => {
      const all = [...x, ...next];
      if (all.length > MAX_FEEDBACK_FILES) toast.error(fmt(s.tooManyFiles, { n: MAX_FEEDBACK_FILES }));
      return all.slice(0, MAX_FEEDBACK_FILES);
    });
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const pasted = [...e.clipboardData.files];
    if (!pasted.length) return;
    e.preventDefault();
    // Pasted screenshots are all called "image.png": give each its own name.
    addFiles(pasted.map((f, i) => (f.name === "image.png" ? new File([f], `screenshot-${Date.now()}-${i + 1}.png`, { type: f.type }) : f)));
  };

  const submit = async () => {
    const supabase = getSupabase();
    if (!supabase) return;
    if (!kind) return toast.error(s.pickKind);
    if (!title.trim()) return toast.error(s.required);
    setBusy(s.sending);
    const { data, error } = await supabase.from("feedback").insert({
      kind,
      title: title.trim(),
      details: details.trim(),
      page: feedbackPage(where, window.location.origin),
      user_agent: kind === "problem" ? navigator.userAgent.slice(0, 500) : "",
      submitter_person_id: me.personId,
    }).select("id").single();
    if (error || !data) { setBusy(null); return toast.error(error?.message ?? "…"); }
    const id = (data as { id: string }).id;

    for (const { file } of files) {
      setBusy(`${s.sending} ${file.name}`);
      const path = `${id}/${crypto.randomUUID().slice(0, 8)}-${safeFileName(file.name)}`;
      const up = await supabase.storage.from(FEEDBACK_BUCKET).upload(path, file, { contentType: file.type || "application/octet-stream" });
      const saved = up.error ? up : await supabase.from("feedback_files").insert({ feedback_id: id, path, file_name: file.name, size: file.size, content_type: file.type });
      if (saved.error) toast.error(fmt(s.uploadFailed, { name: file.name, error: saved.error.message }));
    }

    await fetch(`/api/feedback/${id}/notify`, { method: "POST" }).catch(() => null);
    setBusy(null);
    toast.success(s.sent);
    router.push(`/feedback/${id}`);
    router.refresh();
  };

  const card = "space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm";
  const ph = kind ? s.placeholders[kind] : s.placeholders.other;

  return (
    <div className="mx-auto max-w-2xl space-y-5" onPaste={onPaste}>
      <div>
        <h1 className="text-2xl font-black text-gray-900">{s.newTitle}</h1>
        <p className="mt-1 text-gray-500">{s.newIntro}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label={s.fields.kind}>
        {FEEDBACK_KINDS.map(k => {
          const Icon = KIND_ICON[k];
          const on = kind === k;
          return (
            <button key={k} type="button" role="radio" aria-checked={on} onClick={() => setKind(k)}
              className={`flex flex-col items-start gap-2 rounded-xl border-2 bg-white p-4 text-left shadow-sm transition-colors ${on ? "border-[#009f67] bg-[#f7fcfa]" : "border-gray-200 hover:border-[#9fdcc5]"}`}>
              <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${on ? "bg-[#009f67] text-white" : "bg-[#e6f6f0] text-[#00704a]"}`}><Icon className="h-5 w-5" /></span>
              <span className="font-black text-gray-900">{s.kinds[k]}</span>
              <span className="text-xs text-gray-500">{s.kindHints[k]}</span>
            </button>
          );
        })}
      </div>

      {kind && (
        <section className={card}>
          <div>
            <label className={label} htmlFor="fb-title">{s.fields.title}<span className="text-red-600"> *</span></label>
            <input id="fb-title" value={title} maxLength={200} onChange={e => setTitle(e.target.value)} placeholder={ph.title} className={field} autoFocus />
          </div>
          <div>
            <label className={label} htmlFor="fb-details">{kind === "problem" ? s.fields.whatHappened : s.fields.details}</label>
            <textarea id="fb-details" rows={6} value={details} maxLength={8000} onChange={e => setDetails(e.target.value)} placeholder={ph.details} className={field} />
          </div>
          <div>
            <label className={label} htmlFor="fb-page">{s.fields.page} <span className="font-normal text-gray-400">({t.common.optional})</span></label>
            <input id="fb-page" value={where} onChange={e => setWhere(e.target.value)} placeholder={s.fields.pagePh} className={field} />
          </div>

          <div>
            <p className={label}>{s.fields.screenshots} <span className="font-normal text-gray-400">({t.common.optional})</span></p>
            <p className="mb-2 text-xs text-gray-500">{fmt(s.fields.screenshotsHint, { n: MAX_FEEDBACK_FILES })}</p>
            <input ref={input} type="file" multiple accept="image/*,video/*,.pdf,.txt,.csv,.xlsx,.docx" className="hidden" onChange={e => { addFiles(e.target.files ?? []); e.target.value = ""; }} />
            {files.length > 0 && (
              <ul className="mb-2 grid gap-2 sm:grid-cols-2">
                {files.map((x, i) => (
                  <li key={`${x.file.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-gray-200 p-2 text-sm">
                    {x.preview
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={x.preview} alt="" className="h-12 w-16 shrink-0 rounded object-cover" />
                      : <Paperclip className="h-4 w-4 shrink-0 text-gray-400" />}
                    <span className="min-w-0 flex-1 truncate">{x.file.name}</span>
                    <button type="button" onClick={() => setFiles(list => list.filter((_, j) => j !== i))} aria-label={t.common.delete} className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" onClick={() => input.current?.click()} disabled={files.length >= MAX_FEEDBACK_FILES}
              onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); addFiles(e.dataTransfer.files); }}
              className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-gray-300 px-3 py-4 text-sm font-bold text-gray-600 hover:border-[#009f67] hover:text-[#00704a] disabled:opacity-50">
              <ImagePlus className="h-5 w-5" /> {s.fields.addScreenshots}
            </button>
          </div>
        </section>
      )}

      <div className="flex items-center justify-end gap-2">
        {busy && <span className="mr-auto truncate text-sm text-gray-500">{busy}</span>}
        <button type="button" onClick={() => router.back()} disabled={!!busy} className="h-10 rounded-lg border border-gray-300 px-4 text-sm font-bold text-gray-700">{t.common.cancel}</button>
        <button type="button" onClick={submit} disabled={!!busy || !kind} className="h-10 rounded-lg bg-[#009f67] px-5 text-sm font-bold text-white disabled:opacity-50">{s.submit}</button>
      </div>
    </div>
  );
}
