"use client";

import Link from "next/link";
import { FileCode2, Link2, Wrench, X } from "lucide-react";
import { useI18n } from "@/components/I18nProvider";
import { fmt } from "@/lib/i18n/locale";

export type AddToolChoice = "link" | "html";

/**
 * "+ Add a tool": three ways in. A link or an HTML file goes live right away (the department does it);
 * anything that needs intranet data goes to the intranet team as a tool request.
 */
export default function AddToolChooser({ department, departmentName, onChoose, onClose }: {
  department: string;
  departmentName: string;
  onChoose: (c: AddToolChoice) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const s = t.addTool;
  const card = "flex h-full flex-col gap-2 rounded-xl border border-gray-200 bg-white p-4 text-left shadow-sm transition-all hover:border-[#009f67] hover:shadow-md";
  const icon = "flex h-9 w-9 items-center justify-center rounded-lg bg-[#e6f6f0] text-[#00704a]";
  return (
    <div className="rounded-xl border border-[#9fdcc5] bg-[#f7fcfa] p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="font-black text-gray-900">{fmt(s.title, { dept: departmentName })}</h3>
        <button type="button" onClick={onClose} aria-label={t.common.cancel} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100"><X className="h-5 w-5" /></button>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <button type="button" onClick={() => onChoose("link")} className={card}>
          <span className={icon}><Link2 className="h-5 w-5" /></span>
          <span className="font-bold text-gray-900">{s.linkTitle}</span>
          <span className="text-sm text-gray-500">{s.linkText}</span>
        </button>
        <button type="button" onClick={() => onChoose("html")} className={card}>
          <span className={icon}><FileCode2 className="h-5 w-5" /></span>
          <span className="font-bold text-gray-900">{s.htmlTitle}</span>
          <span className="text-sm text-gray-500">{s.htmlText}</span>
        </button>
        <Link href={`/tool-requests/new?dept=${department}`} className={card}>
          <span className={icon}><Wrench className="h-5 w-5" /></span>
          <span className="font-bold text-gray-900">{s.requestTitle}</span>
          <span className="text-sm text-gray-500">{s.requestText}</span>
        </Link>
      </div>
      <p className="mt-3 text-xs text-gray-500">{s.notSure}</p>
    </div>
  );
}
