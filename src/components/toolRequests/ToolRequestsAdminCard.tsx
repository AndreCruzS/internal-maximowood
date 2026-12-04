"use client";

import Link from "next/link";
import { ChevronRight, Wrench } from "lucide-react";
import { useI18n } from "@/components/I18nProvider";
import { plural } from "@/lib/i18n/dictionaries";

/** Profile → Admin: how many tool requests are waiting, and the way to the queue. */
export default function ToolRequestsAdminCard({ open, fresh }: { open: number; fresh: number }) {
  const { t } = useI18n();
  const s = t.toolRequests.adminCard;
  return (
    <Link href="/tool-requests" className="group flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition-all hover:border-[#009f67] hover:shadow-md">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#e6f6f0] text-[#00704a]"><Wrench className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block font-black text-gray-900">{s.title}</span>
        <span className="block text-sm text-gray-500">
          {open ? plural(s, "open", open) : s.none}
          {fresh > 0 && <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-800">{plural(s, "fresh", fresh)}</span>}
        </span>
      </span>
      <span className="flex items-center gap-1 text-sm font-bold text-[#00704a]">{s.view} <ChevronRight className="h-4 w-4" /></span>
    </Link>
  );
}
