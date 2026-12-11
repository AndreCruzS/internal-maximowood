import type { Metadata } from "next";
import { FEEDBACK_KINDS, feedbackPage, type FeedbackKind } from "@/lib/feedback";
import FeedbackForm from "@/components/feedback/FeedbackForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Send feedback · GMX Group Intranet" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** ?from=<intranet path> fills in the page it's about; ?kind=problem|idea|other picks the type. */
export default async function NewFeedbackPage({ searchParams }: { searchParams: Promise<{ from?: string | string[]; kind?: string | string[] }> }) {
  const q = await searchParams;
  const kind = one(q.kind);
  return (
    <FeedbackForm
      page={feedbackPage(one(q.from))}
      kind={(FEEDBACK_KINDS as readonly string[]).includes(kind ?? "") ? (kind as FeedbackKind) : null}
    />
  );
}
