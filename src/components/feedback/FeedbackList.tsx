"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, MessageSquareWarning, Plus } from "lucide-react";
import { useI18n } from "@/components/I18nProvider";
import { FEEDBACK_KINDS, OPEN_FEEDBACK, type FeedbackKind, type FeedbackStatus } from "@/lib/feedback";
import { KindLabel, StatusBadge } from "@/components/feedback/Badges";

export type FeedbackSummary = {
  id: string; kind: FeedbackKind; title: string; page: string; status: FeedbackStatus; created_at: string;
  submitter: string | null; files: number;
};

const FILTERS = ["open", "done", "all"] as const;
type Filter = (typeof FILTERS)[number];
const inFilter = (f: Filter, s: FeedbackStatus) => (f === "all" ? true : f === "open" ? OPEN_FEEDBACK.includes(s) : !OPEN_FEEDBACK.includes(s));

/** The reports: admins see everyone's, with a filter by kind; everyone else their own. */
export default function FeedbackList({ reports, isAdmin }: { reports: FeedbackSummary[]; isAdmin: boolean }) {
  const { t, tag } = useI18n();
  const s = t.feedback;
  const [filter, setFilter] = useState<Filter>("open");
  const [kind, setKind] = useState<FeedbackKind | "all">("all");
  const ofKind = reports.filter(r => kind === "all" || r.kind === kind);
  const shown = ofKind.filter(r => inFilter(filter, r.status));
  const date = (d: string) => new Date(d).toLocaleDateString(tag, { month: "short", day: "numeric" });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-gray-900">{s.title}</h1>
          <p className="text-gray-500">{isAdmin ? s.subtitleAdmin : s.subtitle}</p>
        </div>
        <Link href="/feedback/new" className="flex h-9 items-center gap-1.5 rounded-lg bg-[#009f67] px-4 text-sm font-bold text-white"><Plus className="h-4 w-4" /> {s.new}</Link>
      </div>

      {reports.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <div className="flex gap-1 rounded-lg bg-gray-100 p-1 text-sm font-bold">
            {FILTERS.map(f => (
              <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
                className={`rounded-md px-3 py-1.5 ${filter === f ? "bg-white text-[#00704a] shadow-sm" : "text-gray-500"}`}>
                {s.filters[f]} <span className="text-gray-400">{ofKind.filter(r => inFilter(f, r.status)).length}</span>
              </button>
            ))}
          </div>
          {isAdmin && (
            <select value={kind} onChange={e => setKind(e.target.value as FeedbackKind | "all")} aria-label={s.fields.kind}
              className="rounded-lg border border-gray-300 bg-white px-3 text-sm font-bold text-gray-700 outline-none focus:border-[#009f67]">
              <option value="all">{t.common.all}</option>
              {FEEDBACK_KINDS.map(k => <option key={k} value={k}>{s.kinds[k]}</option>)}
            </select>
          )}
        </div>
      )}

      {reports.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-gray-300 bg-white px-5 py-10 text-center">
          <MessageSquareWarning className="h-8 w-8 text-[#009f67]" />
          <p className="max-w-md text-sm text-gray-500">{s.emptyMine}</p>
          <Link href="/feedback/new" className="rounded-lg bg-[#009f67] px-4 py-2 text-sm font-bold text-white">{s.new}</Link>
        </div>
      ) : shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 bg-white px-5 py-6 text-sm text-gray-500">{s.empty}</p>
      ) : (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          {shown.map(r => (
            <li key={r.id}>
              <Link href={`/feedback/${r.id}`} className="group flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-bold text-gray-900 group-hover:text-[#00704a]">{r.title}</span>
                    <StatusBadge status={r.status} />
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-gray-500">
                    <KindLabel kind={r.kind} />
                    <span className="truncate">
                      {r.submitter ? `${r.submitter} · ` : ""}{date(r.created_at)}{r.page ? ` · ${r.page}` : ""}{r.files ? ` · 📎 ${r.files}` : ""}
                    </span>
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-gray-300 group-hover:text-gray-500" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
