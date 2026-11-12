"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileText, FolderOpen, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";
import { useI18n } from "@/components/I18nProvider";
import { fmt } from "@/lib/i18n/locale";
import { IMPORT_TYPES, MAX_IMPORT_IMAGE_BYTES, MAX_SOURCE_BYTES, PLAYBOOK_SOURCE_BUCKET, importExt } from "@/lib/playbooks";

type DriveFile = { id: string; name: string; path: string; url: string; importable: boolean; playbookId: string | null };

const field = "h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm outline-none focus:border-[#009f67]";

/** Import a file (PDF, Word, image), or documents from a shared Google Drive folder, as draft playbooks (see /api/playbooks/import). */
export default function ImportDialog({ department, onClose }: { department: string; onClose: () => void }) {
  const { t } = useI18n();
  const s = t.playbooks.importDoc;
  const router = useRouter();
  const [tab, setTab] = useState<"pdf" | "drive">("pdf");
  const [busy, setBusy] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Drive
  const [folder, setFolder] = useState("");
  const [listing, setListing] = useState<{ name: string; files: DriveFile[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const importFile = async (file: File) => {
    const ext = importExt(file.name);
    const type = IMPORT_TYPES[ext];
    if (!type) return toast.error(s.notPdf);
    if (file.size > MAX_SOURCE_BYTES) return toast.error(s.tooBig);
    if (type.startsWith("image/") && file.size > MAX_IMPORT_IMAGE_BYTES) return toast.error(s.imageTooBig);
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy(fmt(s.reading, { name: file.name }));
    const path = `${department}/${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from(PLAYBOOK_SOURCE_BUCKET).upload(path, file, { contentType: type });
    if (up.error) { setBusy(null); return toast.error(fmt(s.failed, { error: up.error.message })); }
    const res = await fetch("/api/playbooks/import", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ department, path, name: file.name }),
    });
    const j = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    setBusy(null);
    if (!res.ok || !j.id) return toast.error(fmt(s.failed, { error: j.error ?? res.statusText }));
    router.push(`/playbooks/${j.id}/edit`);
  };

  const list = async () => {
    setProblem(null); setListing(null); setPicked([]);
    setBusy("…");
    const res = await fetch(`/api/playbooks/import/drive?department=${encodeURIComponent(department)}&folder=${encodeURIComponent(folder)}`);
    const j = (await res.json().catch(() => ({}))) as { name?: string; files?: DriveFile[]; error?: string; shareWith?: string; setup?: boolean };
    setBusy(null);
    if (res.ok && j.files) {
      setListing({ name: j.name ?? "", files: j.files });
      setPicked(j.files.filter(f => f.importable && !f.playbookId).map(f => f.id));
    } else setProblem(j.setup ? s.notConnected : j.shareWith ? fmt(s.shareWith, { email: j.shareWith }) : (j.error ?? res.statusText));
  };

  const importDrive = async () => {
    if (!listing) return;
    const todo = listing.files.filter(f => picked.includes(f.id));
    let ok = 0;
    for (const [i, f] of todo.entries()) {
      setBusy(fmt(s.importing, { i: i + 1, n: todo.length, name: f.name }));
      const res = await fetch("/api/playbooks/import/drive", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ department, fileId: f.id }),
      });
      const j = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (res.ok && j.id) {
        ok++;
        setListing(l => l && { ...l, files: l.files.map(x => (x.id === f.id ? { ...x, playbookId: j.id! } : x)) });
        setPicked(p => p.filter(x => x !== f.id));
      } else toast.error(`${f.name}: ${j.error ?? res.statusText}`);
    }
    setBusy(null);
    if (ok) { toast.success(fmt(s.finished, { n: ok })); router.refresh(); }
  };

  const toggle = (id: string) => setPicked(x => (x.includes(id) ? x.filter(y => y !== id) : [...x, id]));
  const importable = listing?.files.filter(f => f.importable && !f.playbookId) ?? [];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={() => !busy && onClose()}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={s.title}
        className="flex h-full w-full max-w-lg flex-col overflow-y-auto bg-white shadow-xl sm:m-4 sm:h-auto sm:max-h-[calc(100vh-2rem)] sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
          <h2 className="text-lg font-black">{s.title}</h2>
          <button type="button" onClick={onClose} disabled={!!busy} aria-label="Close" className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-40"><X className="h-5 w-5" /></button>
        </div>
        <div className="space-y-4 px-6 py-5">
          <p className="text-sm text-gray-600">{s.intro}</p>
          <div className="flex gap-1 rounded-lg bg-gray-100 p-1 text-sm font-bold">
            {(["pdf", "drive"] as const).map(x => (
              <button key={x} type="button" onClick={() => setTab(x)} disabled={!!busy}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 ${tab === x ? "bg-white text-[#00704a] shadow-sm" : "text-gray-500"}`}>
                {x === "pdf" ? <FileText className="h-4 w-4" /> : <FolderOpen className="h-4 w-4" />} {x === "pdf" ? s.pdfTab : s.driveTab}
              </button>
            ))}
          </div>

          {tab === "pdf" ? (
            <div>
              <input ref={fileInput} type="file" accept={Object.keys(IMPORT_TYPES).map(x => `.${x}`).join(",")} className="hidden"
                onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importFile(f); }} />
              <button type="button" onClick={() => fileInput.current?.click()} disabled={!!busy}
                className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-gray-300 px-4 py-8 text-sm font-bold text-gray-600 hover:border-[#009f67] hover:text-[#00704a] disabled:opacity-60">
                <Upload className="h-6 w-6" /> {s.choosePdf}
                <span className="text-xs font-normal text-gray-400">{s.pdfHint}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-gray-500">{s.folderLink}</span>
                <div className="flex gap-2">
                  <input className={field} value={folder} onChange={e => setFolder(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" disabled={!!busy} />
                  <button type="button" onClick={list} disabled={!!busy || !folder.trim()} className="h-10 shrink-0 rounded-lg border border-gray-300 px-3 text-sm font-bold text-gray-700 disabled:opacity-50">{s.list}</button>
                </div>
                <span className="mt-1 block text-xs text-gray-400">{s.folderHint}</span>
              </label>
              {problem && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{problem}</p>}
              {listing && (
                listing.files.length === 0 ? <p className="text-sm text-gray-500">{s.noFiles}</p> : (
                  <div className="rounded-xl border border-gray-200">
                    <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2 text-xs font-bold text-gray-500">
                      <span className="truncate">{listing.name}</span>
                      {importable.length > 0 && (
                        <button type="button" disabled={!!busy} onClick={() => setPicked(picked.length === importable.length ? [] : importable.map(f => f.id))} className="text-[#00704a]">{s.selectAll}</button>
                      )}
                    </div>
                    <ul className="max-h-80 divide-y divide-gray-100 overflow-y-auto">
                      {listing.files.map(f => (
                        <li key={f.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                          {f.playbookId ? <CheckCircle2 className="h-4 w-4 shrink-0 text-[#009f67]" />
                            : <input type="checkbox" checked={picked.includes(f.id)} disabled={!f.importable || !!busy} onChange={() => toggle(f.id)} className="h-4 w-4 shrink-0 accent-[#009f67]" />}
                          <span className="min-w-0 flex-1">
                            <a href={f.url} target="_blank" rel="noopener noreferrer" className={`block truncate hover:underline ${f.importable ? "" : "text-gray-400"}`}>{f.name}</a>
                            {f.path && <span className="block truncate text-xs text-gray-400">{f.path}</span>}
                          </span>
                          {f.playbookId ? <Link href={`/playbooks/${f.playbookId}/edit`} className="shrink-0 text-xs font-bold text-[#00704a]">{s.open}</Link>
                            : !f.importable && <span className="shrink-0 text-xs text-gray-400">{s.notSupported}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              )}
              {listing && importable.length > 0 && (
                <button type="button" onClick={importDrive} disabled={!!busy || picked.length === 0}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#009f67] px-5 text-sm font-bold text-white disabled:opacity-50">
                  {fmt(s.importN, { n: picked.length })}
                </button>
              )}
            </div>
          )}

          {busy && busy !== "…" && (
            <p className="flex items-center gap-2 rounded-lg bg-[#e6f6f0] px-3 py-2 text-sm text-[#00704a]"><Loader2 className="h-4 w-4 shrink-0 animate-spin" /> {busy}</p>
          )}
        </div>
      </div>
    </div>
  );
}
