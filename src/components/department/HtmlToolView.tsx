"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Maximize2, Minimize2, RotateCw, ShieldCheck, Wrench } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";
import { useI18n } from "@/components/I18nProvider";
import { useMe } from "@/components/MeProvider";
import StarButton from "@/components/StarButton";
import { fmt } from "@/lib/i18n/locale";
import { deptName } from "@/lib/i18n/text";
import { MAX_TOOL_DATA_BYTES, SANDBOX, TOOL_STORAGE_MESSAGE, cleanToolData, htmlToolUrl } from "@/lib/htmlTools";

/**
 * Runs an uploaded HTML tool in a sandboxed iframe. The tool's localStorage arrives here by postMessage
 * (only from this iframe) and is saved for the signed-in person in tool_storage.
 */
export default function HtmlToolView({ tool }: { tool: { id: string; title: string; description: string; department: string } }) {
  const { t } = useI18n();
  const s = t.htmlTool;
  const me = useMe();
  const frame = useRef<HTMLIFrameElement>(null);
  const [full, setFull] = useState(false);
  const [version, setVersion] = useState(0);
  const dept = deptName(t, tool.department);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pending: Record<string, string> | null = null;
    const save = async () => {
      timer = null;
      const supabase = getSupabase();
      const data = pending;
      pending = null;
      if (!supabase || !data) return;
      const { error } = await supabase.from("tool_storage").upsert({ link_id: tool.id, data, updated_at: new Date().toISOString() });
      if (error) toast.error(fmt(s.saveFailed, { error: error.message }));
    };
    const onMessage = (e: MessageEvent) => {
      // Only our iframe (its origin is "null": sandboxed), only this message.
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const msg = e.data as { type?: unknown; data?: unknown } | null;
      if (!msg || msg.type !== TOOL_STORAGE_MESSAGE) return;
      const data = cleanToolData(msg.data);
      if (!data) return;
      if (new Blob([JSON.stringify(data)]).size > MAX_TOOL_DATA_BYTES) return void toast.error(s.tooMuch);
      pending = data;
      if (timer) clearTimeout(timer);
      timer = setTimeout(save, 1000);
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      if (timer) { clearTimeout(timer); void save(); }
    };
  }, [tool.id, s.saveFailed, s.tooMuch]);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const button = "flex h-9 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-bold text-gray-700 hover:border-[#009f67] hover:text-[#00704a]";

  return (
    <div className={full ? "fixed inset-0 z-50 flex flex-col bg-white" : "space-y-4"}>
      <div className={`flex flex-wrap items-center gap-3 ${full ? "border-b border-gray-200 px-4 py-2" : ""}`}>
        {!full && (
          <Link href={`/departments/${tool.department}#tools`} className="flex items-center gap-1.5 text-sm font-bold text-[#00704a] hover:underline">
            <ArrowLeft className="h-4 w-4" /> {fmt(s.back, { dept })}
          </Link>
        )}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h1 className={`truncate font-black text-gray-900 ${full ? "text-base" : "text-2xl"}`}>{tool.title}</h1>
          <StarButton title={tool.title} href={htmlToolUrl(tool.department, tool.id)} />
        </div>
        <div className="flex flex-wrap gap-2">
          {me.canEditContent(tool.department) && !full && (
            <Link href={`/tool-requests/new?dept=${tool.department}&from=${tool.id}`} title={s.connectHint} className={button}>
              <Wrench className="h-4 w-4" /> {s.connect}
            </Link>
          )}
          <button type="button" onClick={() => setVersion(v => v + 1)} className={button} aria-label={s.reload}><RotateCw className="h-4 w-4" /></button>
          <button type="button" onClick={() => setFull(f => !f)} className={button}>
            {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />} {full ? s.exitFullScreen : s.fullScreen}
          </button>
        </div>
      </div>
      {!full && tool.description && <p className="-mt-2 text-gray-500">{tool.description}</p>}
      <iframe
        key={version}
        ref={frame}
        src={`/api/tools/${tool.id}/html`}
        title={tool.title}
        sandbox={SANDBOX}
        className={full ? "w-full flex-1 border-0" : "h-[calc(100vh-15rem)] min-h-[560px] w-full rounded-xl border border-gray-200 bg-white shadow-sm"}
      />
      {!full && (
        <p className="flex items-center gap-1.5 text-xs text-gray-400"><ShieldCheck className="h-3.5 w-3.5" /> {fmt(s.sandboxNote, { dept })}</p>
      )}
    </div>
  );
}
