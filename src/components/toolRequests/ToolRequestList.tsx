"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Plus } from "lucide-react";
import { useI18n } from "@/components/I18nProvider";
import { deptName } from "@/lib/i18n/text";
import { OPEN_STATUSES, type ToolRequestStatus, type Urgency } from "@/lib/toolRequests";
import StatusBadge from "@/components/toolRequests/StatusBadge";

export type ToolRequestSummary = {
  id: string; title: string; department_id: string; status: ToolRequestStatus; urgency: Urgency; due_date: string | null;
  created_at: string; requester: string | null; files: number;
};

const FILTERS = ["open", "live", "declined", "all"] as const;

/** The queue (admins see every request; others their own and their departments'). */
export default function ToolRequestList({ requests, isAdmin }: { requests: ToolRequestSummary[]; isAdmin: boolean }) {
  const { t, tag } = useI18n();
  const s = t.toolRequests;
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("open");
  const shown = requests.filter(r =>
    filter === "all" ? true : filter === "open" ? OPEN_STATUSES.includes(r.status) : r.status === filter,
  );
  const count = (f: (typeof FILTERS)[number]) => requests.filter(r => (f === "all" ? true : f === "open" ? OPEN_STATUSES.includes(r.status) : r.status === f)).length;
  const date = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString(tag, { month: "short", day: "numeric" });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-gray-900">{s.title}</h1>
          <p className="text-gray-500">{isAdmin ? s.subtitle : s.mine}</p>
        </div>
        <Link href="/tool-requests/new" className="flex h-9 items-center gap-1.5 rounded-lg bg-[#009f67] px-4 text-sm font-bold text-white"><Plus className="h-4 w-4" /> {s.new}</Link>
      </div>
      <div className="flex gap-1 rounded-lg bg-gray-100 p-1 text-sm font-bold sm:w-fit">
        {FILTERS.map(f => (
          <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
            className={`flex-1 rounded-md px-3 py-1.5 ${filter === f ? "bg-white text-[#00704a] shadow-sm" : "text-gray-500"}`}>
            {s.filters[f]} <span className="text-gray-400">{count(f)}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 bg-white px-5 py-6 text-sm text-gray-500">{s.empty}</p>
      ) : (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          {shown.map(r => (
            <li key={r.id}>
              <Link href={`/tool-requests/${r.id}`} className="group flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-bold text-gray-900 group-hover:text-[#00704a]">{r.title}</span>
                    <StatusBadge status={r.status} />
                    {r.urgency === "high" && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">{s.urgency.high}</span>}
                  </span>
                  <span className="block truncate text-xs text-gray-500">
                    {deptName(t, r.department_id)}{r.requester ? ` · ${r.requester}` : ""} · {date(r.created_at)}
                    {r.due_date ? ` · ${s.fields.due}: ${date(r.due_date)}` : ""}{r.files ? ` · 📎 ${r.files}` : ""}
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
