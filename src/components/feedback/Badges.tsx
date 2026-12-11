"use client";

import { Bug, Lightbulb, MessageCircleQuestion } from "lucide-react";
import { useI18n } from "@/components/I18nProvider";
import type { FeedbackKind, FeedbackStatus } from "@/lib/feedback";

export const KIND_ICON: Record<FeedbackKind, typeof Bug> = { problem: Bug, idea: Lightbulb, other: MessageCircleQuestion };

const STATUS_STYLE: Record<FeedbackStatus, string> = {
  new: "bg-blue-50 text-blue-800",
  in_progress: "bg-violet-50 text-violet-800",
  done: "bg-[#e6f6f0] text-[#00704a]",
  wont_do: "bg-gray-100 text-gray-600",
};

export function StatusBadge({ status }: { status: FeedbackStatus }) {
  const { t } = useI18n();
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_STYLE[status]}`}>{t.feedback.status[status]}</span>;
}

const KIND_STYLE: Record<FeedbackKind, string> = {
  problem: "text-red-700",
  idea: "text-amber-700",
  other: "text-gray-600",
};

export function KindLabel({ kind }: { kind: FeedbackKind }) {
  const { t } = useI18n();
  const Icon = KIND_ICON[kind];
  return <span className={`inline-flex items-center gap-1 text-xs font-bold ${KIND_STYLE[kind]}`}><Icon className="h-3.5 w-3.5" /> {t.feedback.kinds[kind]}</span>;
}
