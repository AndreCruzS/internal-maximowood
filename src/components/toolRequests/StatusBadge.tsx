"use client";

import { useI18n } from "@/components/I18nProvider";
import type { ToolRequestStatus } from "@/lib/toolRequests";

const STYLE: Record<ToolRequestStatus, string> = {
  new: "bg-blue-50 text-blue-800",
  needs_info: "bg-amber-50 text-amber-800",
  accepted: "bg-gray-100 text-gray-700",
  building: "bg-violet-50 text-violet-800",
  live: "bg-[#e6f6f0] text-[#00704a]",
  declined: "bg-red-50 text-red-700",
};

export default function StatusBadge({ status }: { status: ToolRequestStatus }) {
  const { t } = useI18n();
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${STYLE[status]}`}>{t.toolRequests.status[status]}</span>;
}
